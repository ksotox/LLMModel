using System;
using UnityEngine;

namespace Anthropomorphic.Game.UI
{
    /// <summary>How fast the game runs: the last seconds' average and its slowest frames, and what each processor took (F3).</summary>
    public sealed class FrameReadout
    {
        private const float Refresh = 0.5f;
        private readonly float[] frames = new float[1000];
        private readonly float[] sorted = new float[1000];
        private readonly FrameTiming[] timings = new FrameTiming[1];
        private int next, count;
        private float wait;

        public bool Shown { get; set; }

        /// <summary>Call every frame. The text when it is time for a new one, else null.</summary>
        public string Update(float dt)
        {
            FrameTimingManager.CaptureFrameTimings();
            frames[next] = dt;
            next = (next + 1) % frames.Length;
            count = Math.Min(count + 1, frames.Length);
            wait -= dt;
            if (!Shown || wait > 0) return null;
            wait = Refresh;
            Array.Copy(frames, sorted, count);
            Array.Sort(sorted, 0, count);
            float total = 0;
            for (int i = 0; i < count; i++) total += sorted[i];
            int slowest = Math.Max(1, count / 100);
            float worst = 0;
            for (int i = count - slowest; i < count; i++) worst += sorted[i];
            bool timed = FrameTimingManager.GetLatestTimings(1, timings) > 0;
            string text = $"{count / total:0} fps   1% low {slowest / worst:0} fps\n{Screen.width} × {Screen.height}";
            return timed ? text + $"\nCPU {timings[0].cpuFrameTime:0.0} ms   GPU {timings[0].gpuFrameTime:0.0} ms" : text;
        }
    }
}
