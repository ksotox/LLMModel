using System;

namespace Anthropomorphic.Rules
{
    /// <summary>The few sums the rules share, done the way the JavaScript reference does them.</summary>
    public static class Maths
    {
        /// <summary>JavaScript's Math.round: halves go up. (C#'s own rounds halves to the even number.)</summary>
        public static double Round(double v) => Math.Floor(v + 0.5);

        public static double Lerp(double from, double to, double share) => from + (to - from) * share;

        public static double Hypot(double x, double z) => Math.Sqrt(x * x + z * z);

        public static double Hypot(double x, double y, double z) => Math.Sqrt(x * x + y * y + z * z);

        public static double Clamp(double v, double low, double high) => Math.Min(high, Math.Max(low, v));

        public static double Clamp01(double v) => Math.Min(1, Math.Max(0, v));

        /// <summary>How far to turn from one heading to another, the short way round (radians).</summary>
        public static double Turn(double from, double to) => (to - from + Math.PI * 3) % (Math.PI * 2) - Math.PI;
    }

    /// <summary>A small seeded random generator (mulberry32), so a battle can be played again exactly.</summary>
    public sealed class Rng
    {
        private uint state;

        public Rng(uint seed) => state = seed;

        /// <summary>A generator nobody can predict, for real play.</summary>
        public static Rng Unseeded() => new Rng((uint)Guid.NewGuid().GetHashCode());

        /// <summary>The next number, from 0 up to but not including 1.</summary>
        public double Next()
        {
            unchecked
            {
                state += 0x6d2b79f5;
                uint t = state;
                t = (t ^ (t >> 15)) * (t | 1);
                t ^= t + (t ^ (t >> 7)) * (t | 61);
                return (t ^ (t >> 14)) / 4294967296.0;
            }
        }
    }
}
