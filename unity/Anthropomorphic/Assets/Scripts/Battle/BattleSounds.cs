using Anthropomorphic.Game.World;
using UnityEngine;

namespace Anthropomorphic.Game.Battle
{
    public enum BattleSound { Out, Swing, Shot, Crackle, Hit, HardHit, Heal, Boost, Dodge, Land, Faint }

    /// <summary>A battle's sounds, and a stadium's crowd. Made once, from numbers (SoundMaker).</summary>
    public sealed class BattleSounds
    {
        private static readonly float[] Loud = { 0.5f, 0.45f, 0.5f, 0.55f, 0.7f, 0.95f, 0.4f, 0.45f, 0.35f, 0.5f, 0.7f };
        private readonly AudioSource once, crowd, cheers, surf;
        private readonly AudioClip[] clips;
        private readonly AudioClip cheer;
        private float quiet;

        public BattleSounds(Transform parent)
        {
            int rate = AudioSettings.outputSampleRate;
            once = Sounds.Source("Battle", parent);
            crowd = Sounds.Source("Crowd", parent);
            cheers = Sounds.Source("Cheers", parent);
            AudioClip Clip(string name, float[] sound) => Sounds.Clip(name, sound, 1, rate);
            clips = new[]
            {
                Clip("Out", SoundMaker.Sweep(rate, 0.45, 300, 2600, 51)), Clip("Swing", SoundMaker.Sweep(rate, 0.24, 500, 1500, 52)), Clip("Shot", SoundMaker.Sweep(rate, 0.5, 2200, 420, 53)),
                Clip("Crackle", SoundMaker.Crackle(rate, 54)), Clip("Hit", SoundMaker.Blow(rate, false, 55)), Clip("Hard hit", SoundMaker.Blow(rate, true, 56)),
                Clip("Heal", SoundMaker.Chime(rate, 523.3, 659.3, 784)), Clip("Boost", SoundMaker.Chime(rate, 392, 523.3, 784, 1046.5)), Clip("Dodge", SoundMaker.Sweep(rate, 0.2, 900, 2400, 57)),
                Clip("Land", SoundMaker.Blow(rate, false, 58)), Clip("Faint", SoundMaker.Chime(rate, 392, 311.1, 233.1)),
            };
            cheer = Sounds.Clip("Cheer", SoundMaker.Crowd(rate, 3.2, true, 61), 2, rate);
            Sounds.Loop(crowd, Sounds.Clip("Crowd", SoundMaker.Crowd(rate, 8, false, 62), 2, rate));
            crowd.volume = 0;
            surf = Sounds.Source("Surf", parent);
            Sounds.Loop(surf, Sounds.Clip("Surf", SoundMaker.Rushing(rate, 9, 620, 0.8, 63), 2, rate));
            surf.volume = 0;
        }

        public void Play(BattleSound sound)
        {
            once.pitch = Random.Range(0.94f, 1.06f);
            once.PlayOneShot(clips[(int)sound], Loud[(int)sound]);
        }

        /// <summary>The crowd cries out, but not at every little thing.</summary>
        public void Cheer(float much)
        {
            if (quiet > 0 || much < 0.3f) return;
            quiet = 1.4f;
            cheers.pitch = Random.Range(0.93f, 1.07f);
            cheers.PlayOneShot(cheer, much * 0.5f);
        }

        /// <summary>`there`: how big the crowd is, 0 for none. `sea`: waves break on the shore.</summary>
        public void Update(float there, bool sea, float dt)
        {
            quiet -= dt;
            crowd.volume = Mathf.MoveTowards(crowd.volume, there * 0.22f, dt * 0.3f);
            float wave = 0.5f + 0.5f * Mathf.Sin(Time.time * 0.7f); // (as they wash up in Water.shader)
            surf.volume = Mathf.MoveTowards(surf.volume, sea ? 0.1f + 0.2f * wave * wave : 0, dt * 0.25f);
            surf.pitch = 0.9f + 0.15f * wave;
        }
    }
}
