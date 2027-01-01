using System;
using System.Collections.Generic;

namespace Anthropomorphic.Rules
{
    /// <summary>
    /// Keeps the game smooth by drawing fewer points while the graphics card can't keep up, and more again when it can. Judged once a second,
    /// and slow to change its mind: every change makes the pictures it draws on anew, which is a hitch of its own. After
    /// public/js/battle/perf.js, which has no way to ask how long the graphics card took; here that decides who is to blame.
    /// </summary>
    public sealed class SteadySharpness
    {
        private const int Calm = 4, Tight = 2, Roomy = 5, MostAMinute = 3; // seconds, and changes
        private const double Crawling = 100; // milliseconds: slower than this, help at once
        private readonly Queue<int> changes = new Queue<int>();
        private int second, calm = Calm, tight, roomy, settling;

        /// <summary>How much of the chosen sharpness is used, up to 1.</summary>
        public double Share { get; private set; } = 1;

        /// <summary>What counts as slow and as quick on a screen that shows a picture every `refreshMs`, and how much sharpness may be given up. A fast screen never costs more than a quarter.</summary>
        public static (double slow, double fast, double floor, double target) Targets(double refreshMs)
        {
            double ms = Math.Min(16.7, Math.Max(4, refreshMs));
            if (ms > 14) return (19, 13.5, 0.6, 16.7);
            double slow = Math.Max(8, ms * 1.3);
            return (slow, slow * 0.7, 0.75, ms);
        }

        /// <summary>Something else is shown now: don't judge for a few seconds.</summary>
        public void Settle(int seconds = 3)
        {
            settling = seconds;
            tight = roomy = 0;
        }

        /// <summary>Back to the chosen sharpness.</summary>
        public void Reset()
        {
            Share = 1;
            changes.Clear();
            calm = Calm;
            Settle();
        }

        /// <summary>Call once a second with its average frame, and how long the graphics card took for one (0: not known). True when Share changed.</summary>
        public bool Second(double frameMs, double cardMs, double refreshMs)
        {
            second++;
            calm++;
            if (settling-- > 0) return false;
            settling = 0;
            var (slow, fast, floor, target) = Targets(refreshMs);
            bool known = cardMs > 0;
            double next = Share;
            if (frameMs > slow && (!known || cardMs > frameMs * 0.7)) next = Math.Max(floor, Share * Math.Max(0.7, Math.Min(1, target / frameMs))); // (else the processor is late: fewer points wouldn't help)
            else if (frameMs <= slow && (known ? cardMs : frameMs) < fast) next = Math.Min(1, Share * 1.12);
            // (The last bit up to 1 counts as a change too, or it would never be reached.)
            bool fewer = next < Share * 0.95, more = next > Share * 1.05 || next == 1 && Share < 1;
            tight = fewer ? tight + 1 : 0;
            roomy = more ? roomy + 1 : 0;
            while (changes.Count > 0 && second - changes.Peek() >= 60) changes.Dequeue();
            bool now = frameMs > Crawling ? fewer : calm >= Calm && changes.Count < MostAMinute && (tight >= Tight || roomy >= Roomy);
            if (!now) return false;
            Share = next;
            tight = roomy = calm = 0;
            changes.Enqueue(second);
            return true;
        }
    }
}
