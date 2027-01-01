using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Anthropomorphic.Game.World;
using UnityEngine;
using Random = UnityEngine.Random;

namespace Anthropomorphic.Game.Reef
{
    /// <summary>
    /// What you hear in the Reef: a deep rumble, the surface's wash, the rush of swimming fast, a slow chord, bubbles, far chimes and whales.
    /// The layers and their strengths follow Abyssal Garden's audio.js (MIT, © 2026 Maksymilian Dendura: ThirdPartyNotices.md).
    /// </summary>
    public sealed class ReefSounds
    {
        private readonly AudioSource rumble, wash, rush, chord, once;
        private readonly List<AudioClip> bubbles = new List<AudioClip>(), chimes = new List<AudioClip>(), whales = new List<AudioClip>();
        private readonly List<(Task<float[]> sound, Action<float[]> use)> coming = new List<(Task<float[]>, Action<float[]>)>(); // made on other threads
        private float there, nextBubbles = 1.5f, nextChime = 5, nextWhale = 12;

        public ReefSounds(Transform parent)
        {
            int rate = AudioSettings.outputSampleRate;
            AudioSource Looping(string name, Func<float[]> make)
            {
                var source = Sounds.Source(name, parent);
                source.volume = 0;
                coming.Add((Task.Run(make), sound => Sounds.Loop(source, Sounds.Clip(name, sound, 2, rate))));
                return source;
            }
            void Single(string name, List<AudioClip> to, Func<float[]> make) => coming.Add((Task.Run(make), sound => to.Add(Sounds.Clip(name, sound, 2, rate))));
            rumble = Looping("Rumble", () => SoundMaker.Rushing(rate, 11, 90, 0.5, 71));
            wash = Looping("Wash", () => SoundMaker.Rushing(rate, 9, 420, 0.5, 72));
            rush = Looping("Rush", () => SoundMaker.Rushing(rate, 7, 300, 0.9, 73));
            chord = Looping("Chord", () => SoundMaker.Chord(rate, 20, 73.42, 110, 164.81, 246.94, 369.99));
            once = Sounds.Source("Reef", parent);
            for (int i = 0; i < 6; i++)
            {
                int seed = 400 + i;
                Single("Bubbles", bubbles, () => SoundMaker.Bubbles(rate, seed));
            }
            foreach (int note in new[] { 0, 2, 5, 7, 9, 12, 14, 17, 19 }) Single("Far chime", chimes, () => SoundMaker.FarChime(rate, 440 * Math.Pow(2, note / 12.0)));
            for (int i = 0; i < 4; i++)
            {
                int seed = 600 + i;
                Single("Whale", whales, () => SoundMaker.Whale(rate, seed));
            }
        }

        /// <summary>`here`: whether you are in the Reef. `speed`: metres a second. `depth`: 0 at the surface to 1.</summary>
        public void Update(bool here, double speed, float depth, float dt)
        {
            if (coming.Count > 0 && coming.FindIndex(c => c.sound.IsCompleted) is var made && made >= 0) // (one a frame)
            {
                coming[made].use(coming[made].sound.Result);
                coming.RemoveAt(made);
            }
            there = Mathf.MoveTowards(there, here ? 1 : 0, dt * 0.8f);
            float t = Time.time;
            float near = Mathf.Clamp01(1 - depth);
            rumble.volume = there * (0.34f + 0.1f * Mathf.Sin(t * 0.44f) + 0.07f * Mathf.Sin(t * 0.71f));
            wash.volume = there * (0.13f + 0.3f * near * near) * (1 + 0.3f * Mathf.Sin(t * 0.57f) + 0.25f * Mathf.Sin(t * 0.95f));
            float fast = Mathf.Clamp01((float)speed / 8);
            rush.volume = Mathf.MoveTowards(rush.volume, there * 0.4f * Mathf.Pow(fast, 1.2f), dt * 0.8f);
            rush.pitch = 0.8f + 0.7f * fast;
            chord.volume = there * 0.16f;
            if (!here) return;
            if ((nextBubbles -= dt) < 0)
            {
                Play(bubbles, 0.9f, 1.15f, Random.Range(0.12f, 0.3f));
                nextBubbles = Random.Range(0.8f, 5.5f);
            }
            if ((nextChime -= dt) < 0)
            {
                Play(chimes, 1, 1, Random.Range(0.1f, 0.2f));
                nextChime = Random.Range(2.5f, 9);
            }
            if ((nextWhale -= dt) < 0)
            {
                Play(whales, 0.9f, 1.1f, 0.35f);
                nextWhale = Random.Range(25f, 55);
            }
        }

        private void Play(List<AudioClip> any, float low, float high, float loud)
        {
            if (any.Count == 0) return;
            once.pitch = Random.Range(low, high);
            once.PlayOneShot(any[Random.Range(0, any.Count)], loud);
        }
    }
}
