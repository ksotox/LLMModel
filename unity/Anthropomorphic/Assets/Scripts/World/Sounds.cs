using Anthropomorphic.Rules;
using Anthropomorphic.Rules.Movement;
using Anthropomorphic.Rules.World;
using UnityEngine;

namespace Anthropomorphic.Game.World
{
    /// <summary>What you hear: wind everywhere, water by the lake, the campfire, birds in the trees round you (crickets at night), and your own steps. M: on or off.</summary>
    public sealed class Sounds
    {
        private const string Setting = "sound";
        private const float Stride = 1.5f; // metres from one step to the next, walking
        private readonly Land land;
        private readonly Transform root;
        private readonly AudioSource wind, water, crickets, steps;
        private readonly AudioSource[] birds = new AudioSource[3];
        private readonly AudioClip[] songs = new AudioClip[10], dry = new AudioClip[5], wet = new AudioClip[3];
        private float nextSong = 3, walked, rush;
        private (double x, double z) was;

        private static float loudness = 0.7f;

        /// <summary>How loud everything is, 0 to 1.</summary>
        public static float Loudness
        {
            get => loudness;
            set
            {
                loudness = value;
                On = On;
            }
        }

        public static bool On
        {
            get => PlayerPrefs.GetInt(Setting, 1) == 1;
            set
            {
                PlayerPrefs.SetInt(Setting, value ? 1 : 0);
                AudioListener.volume = value ? loudness : 0;
            }
        }

        public Sounds(Land land, Transform parent)
        {
            this.land = land;
            root = new GameObject("Sounds").transform;
            root.SetParent(parent, false);
            int rate = AudioSettings.outputSampleRate;
            wind = Source("Wind", Vector3.zero, false);
            Loop(wind, Clip("Wind", SoundMaker.Rushing(rate, 11, 540, 0.4, 1), 2, rate));
            water = Source("Water", Vector3.zero, false);
            Loop(water, Clip("Water", SoundMaker.Rushing(rate, 7, 760, 0.7, 11), 2, rate));
            crickets = Source("Crickets", Vector3.zero, false);
            crickets.volume = 0;
            Loop(crickets, Clip("Crickets", SoundMaker.Crickets(rate, 9, 31), 2, rate));
            steps = Source("Steps", Vector3.zero, false);
            var pit = System.Array.Find(land.World.Props, p => p.Kind == "firePit");
            if (pit != null)
            {
                var fire = Source("Fire", Axes.Point(pit.X, pit.Y + 0.3, pit.Z), true);
                fire.maxDistance = 22;
                fire.volume = 0.5f;
                Loop(fire, Clip("Fire", SoundMaker.Fire(rate, 6, 21), 1, rate));
            }
            for (int i = 0; i < songs.Length; i++) songs[i] = Clip("Bird", SoundMaker.Bird(rate, 100 + i), 1, rate);
            for (int i = 0; i < dry.Length; i++) dry[i] = Clip("Step", SoundMaker.Step(rate, false, 200 + i), 1, rate);
            for (int i = 0; i < wet.Length; i++) wet[i] = Clip("Splash", SoundMaker.Step(rate, true, 300 + i), 1, rate);
            for (int i = 0; i < birds.Length; i++)
            {
                birds[i] = Source("Bird", Vector3.zero, true);
                birds[i].maxDistance = 70;
            }
        }

        /// <summary>`dark`: 0 by day, 1 at night, when the birds sleep and the crickets sing.</summary>
        /// <param name="away">In a stadium: none of the Sanctuary is heard.</param>
        public void Update(Mover trainer, float dark, bool away, float dt)
        {
            if (away)
            {
                wind.volume = water.volume = crickets.volume = 0;
                return;
            }
            // Gusts: the wind's strength and pitch wander, never in step.
            float t = Time.time;
            // (And it rushes past when you go fast.)
            float fast = trainer.Mode == MoveMode.Walk ? 0 : Mathf.Clamp01((float)(Maths.Hypot(trainer.Moving, trainer.Vy) - 6) / 45);
            rush = Mathf.MoveTowards(rush, fast, dt * 0.8f);
            wind.volume = rush * 0.6f + 0.2f + 0.1f * Mathf.Sin(t * 0.314f) + 0.04f * Mathf.Sin(t * 0.81f);
            wind.pitch = 1 + rush * 0.7f + 0.18f * Mathf.Sin(t * 0.195f);
            float near = 0;
            foreach (var w in land.World.Waters) near = Mathf.Max(near, 1 - Mathf.Clamp01((float)(Maths.Hypot(trainer.X - w.X, trainer.Z - w.Z) - w.Radius) / 14));
            water.volume = Mathf.MoveTowards(water.volume, near * 0.32f, dt * 0.5f);

            crickets.volume = Mathf.Clamp01(dark * 1.6f - 0.6f) * 0.11f;

            nextSong -= dt;
            if (nextSong <= 0)
            {
                if (Random.value > dark) Sing(trainer);
                nextSong = Random.Range(2f, 9f);
            }
            Walk(trainer);
        }

        /// <summary>From one of the trees round you.</summary>
        private void Sing(Mover trainer)
        {
            var trees = land.World.Nature.Trees;
            var bird = System.Array.Find(birds, b => !b.isPlaying);
            if (trees.Length == 0 || bird == null) return;
            for (int tries = 0; tries < 24; tries++)
            {
                var tree = trees[Random.Range(0, trees.Length)];
                if (Maths.Hypot(tree.X - trainer.X, tree.Z - trainer.Z) > 50) continue;
                bird.transform.position = Axes.Point(tree.X, tree.Y + 5 * tree.Scale, tree.Z);
                bird.pitch = Random.Range(0.9f, 1.12f);
                bird.PlayOneShot(songs[Random.Range(0, songs.Length)], Random.Range(0.25f, 0.6f));
                return;
            }
        }

        private void Walk(Mover trainer)
        {
            float moved = (float)Maths.Hypot(trainer.X - was.x, trainer.Z - was.z);
            was = (trainer.X, trainer.Z);
            if (trainer.Mode != MoveMode.Walk || trainer.Air || moved > 3)
            {
                walked = Stride * 0.6f; // (landing makes the next step come soon)
                return;
            }
            walked += moved;
            bool runs = trainer.Moving > 5.5;
            if (walked < (runs ? Stride * 1.35f : Stride * 0.62f)) return;
            walked = 0;
            bool splash = land.WaterAt(trainer.X, trainer.Z) is { } level && level > land.HeightAt(trainer.X, trainer.Z) + 0.04;
            var kind = splash ? wet : dry;
            steps.pitch = Random.Range(0.92f, 1.08f);
            steps.PlayOneShot(kind[Random.Range(0, kind.Length)], (runs ? 0.34f : 0.2f) * (splash ? 1.5f : 1));
        }

        private AudioSource Source(string name, Vector3 at, bool there)
        {
            var source = Source(name, root);
            source.transform.position = at;
            source.spatialBlend = there ? 1 : 0;
            return source;
        }

        /// <summary>Something that can sound, everywhere at once.</summary>
        public static AudioSource Source(string name, Transform parent)
        {
            var source = new GameObject(name).AddComponent<AudioSource>();
            source.transform.SetParent(parent, false);
            source.playOnAwake = false;
            source.rolloffMode = AudioRolloffMode.Linear;
            source.minDistance = 1.5f;
            source.dopplerLevel = 0;
            return source;
        }

        public static void Loop(AudioSource source, AudioClip clip)
        {
            source.clip = clip;
            source.loop = true;
            source.Play();
        }

        public static AudioClip Clip(string name, float[] sound, int channels, int rate)
        {
            var clip = AudioClip.Create(name, sound.Length / channels, channels, rate, false);
            clip.SetData(sound, 0);
            return clip;
        }
    }
}
