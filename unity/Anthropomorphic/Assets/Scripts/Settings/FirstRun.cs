using System;
using UnityEngine;

namespace Anthropomorphic.Game.Settings
{
    /// <summary>
    /// The first time you play: watches a few seconds and, when this PC can't keep up, makes the picture a step easier, until it can. Once it
    /// runs well, or you choose a picture yourself, it stays as it is.
    /// </summary>
    public sealed class FirstRun
    {
        private const float Settle = 3, Watch = 4, TooSlow = 1 / 48f; // seconds
        private readonly float[] frames = new float[600];
        private readonly GameSettings settings;
        private int count;
        private float time;

        public FirstRun(GameSettings settings) => this.settings = settings;

        /// <summary>Call every frame of playing. True when the picture was changed.</summary>
        public bool Update(float dt)
        {
            if (settings.Settled || Application.isEditor) return false; // (the Editor is slower than the game)
            time += dt;
            if (time < Settle) return false;
            if (count < frames.Length) frames[count++] = dt;
            if (time < Settle + Watch) return false;
            Array.Sort(frames, 0, count);
            bool slow = frames[count / 2] > TooSlow; // (the middle one: models still being loaded make single slow frames)
            time = count = 0;
            bool easier = slow && settings.Easier();
            settings.Settled = !easier;
            settings.Save();
            return easier;
        }
    }
}
