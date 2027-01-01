using Anthropomorphic.Rules;
using UnityEngine;

namespace Anthropomorphic.Game.Settings
{
    /// <summary>While you play, times the frames and the graphics card for SteadySharpness, a second at a time.</summary>
    public sealed class AutoSharpness
    {
        private readonly SteadySharpness rules = new SteadySharpness();
        private readonly FrameTiming[] timing = new FrameTiming[1];
        private float time;
        private double card;
        private int frames, timed;

        /// <summary>How much of the chosen sharpness is used.</summary>
        public float Share => (float)rules.Share;

        /// <summary>Another place, or a pause: what came before doesn't count.</summary>
        public void Settle()
        {
            rules.Settle();
            Again();
        }

        public void Reset()
        {
            rules.Reset();
            Again();
        }

        private void Again()
        {
            time = 0;
            card = 0;
            frames = timed = 0;
        }

        /// <summary>Call every frame, after FrameTimingManager.CaptureFrameTimings. True when Share changed.</summary>
        public bool Update(float dt, GameSettings settings)
        {
            if (dt > 1) return false; // (the PC was asleep, or something was opened)
            time += dt;
            frames++;
            if (FrameTimingManager.GetLatestTimings(1, timing) > 0 && timing[0].gpuFrameTime > 0)
            {
                card += timing[0].gpuFrameTime;
                timed++;
            }
            if (time < 1) return false;
            double screen = Screen.currentResolution.refreshRateRatio.value;
            double wanted = settings.InStep || settings.MostFrames <= 0 ? screen : System.Math.Min(screen, settings.MostFrames);
            bool changed = rules.Second(time * 1000.0 / frames, timed > 0 ? card / timed : 0, 1000 / System.Math.Max(30, wanted));
            Again();
            return changed;
        }
    }
}
