using System;
using System.Collections.Generic;
using System.Linq;

namespace Anthropomorphic.Rules
{
    /// <summary>What a list of frame times says (the reference: public/js/game/frameStats.js, which explains each).</summary>
    public readonly struct FrameStats
    {
        public readonly double Fps, Low1, Worst, P95, P99, Long, Refresh;

        /// <summary>`ms`: the frames' times in milliseconds.</summary>
        public FrameStats(IReadOnlyList<double> ms)
        {
            this = default;
            int n = ms.Count;
            if (n == 0) return;
            var sorted = ms.OrderBy(x => x).ToArray();
            double refresh = sorted[(int)Math.Floor(n * 0.2)];
            int slow = Math.Max(1, (int)Whole(n * 0.01));
            double At(double share) => Tenth(sorted[Math.Min(n - 1, (int)Math.Floor(n * share))]);
            Fps = Whole(n * 1000 / ms.Sum());
            Low1 = Whole(slow * 1000 / sorted.Skip(n - slow).Sum());
            Worst = Tenth(sorted[n - 1]);
            P95 = At(0.95);
            P99 = At(0.99);
            Long = ms.Count(x => x > refresh * 1.5);
            Refresh = Tenth(refresh);
        }

        private static double Whole(double v) => Math.Floor(v + 0.5);

        private static double Tenth(double v) => Whole(v * 10) / 10;
    }

    /// <summary>
    /// The speed check's flight through the Sanctuary, the same in both games: six views stand still for a few seconds each, then
    /// once round the plaza. The reference: public/js/sanctuary/speedCheck.js.
    /// </summary>
    public static class SpeedCheck
    {
        /// <summary>A place: x, z, and metres above the ground (or the water) there.</summary>
        public readonly struct Spot
        {
            public readonly double X, Z, Up;

            public Spot(double x, double z, double up) => (X, Z, Up) = (x, z, up);
        }

        public readonly struct Moment
        {
            /// <summary>Its place in Parts.</summary>
            public readonly int Part;
            public readonly bool Measuring;
            public readonly Spot From, To;

            public Moment(int part, bool measuring, Spot from, Spot to) => (Part, Measuring, From, To) = (part, measuring, from, to);
        }

        private const double Settle = 1.5, Look = 4, Flight = 24, Each = Settle + Look;
        private static readonly (string id, string name, Spot from, Spot to)[] Views =
        {
            ("plaza", "From the plaza to the lake", new Spot(0, 9, 1.9), new Spot(27, -21, 1)),
            ("shore", "The lake shore", new Spot(13, -6, 1.8), new Spot(31, -25, 0.5)),
            ("woods", "Into the woods", new Spot(-20, -3, 1.7), new Spot(-40, -10, 2.5)),
            ("ruins", "The old ruins", new Spot(-7, -12, 1.8), new Spot(-15, -25, 1)),
            ("rocks", "The warm rocks", new Spot(20, 14, 2), new Spot(33, 27, 0.6)),
            ("above", "Over the meadow", new Spot(-6, 52, 16), new Spot(4, -20, 0)),
        };

        /// <summary>Seconds it takes.</summary>
        public static readonly double Length = Views.Length * Each + Settle + Flight;

        /// <summary>What is measured, in order: the views, then the flight.</summary>
        public static readonly (string Id, string Name)[] Parts = Views.Select(v => (v.id, v.name)).Append(("flight", "Once round the plaza")).ToArray();

        /// <summary>Where the camera is `t` seconds in; null when it is over.</summary>
        public static Moment? At(double t)
        {
            if (!(t >= 0) || t >= Length) return null;
            int part = Math.Min(Views.Length, (int)Math.Floor(t / Each));
            double into = t - part * Each;
            if (part < Views.Length) return new Moment(part, into >= Settle, Views[part].from, Views[part].to);
            double a = Math.Max(0, into - Settle) / Flight * Math.PI * 2;
            return new Moment(part, into >= Settle, new Spot(Math.Cos(a) * 15, Math.Sin(a) * 15, 3), new Spot(Math.Cos(a + 0.7) * 30, Math.Sin(a + 0.7) * 30, 2));
        }
    }
}
