using System;
using System.Collections.Generic;
using Anthropomorphic.Rules.Movement;

namespace Anthropomorphic.Rules.World
{
    /// <summary>
    /// The Reef: its seabed, and where the big things stand in it, the same every time (the reference: public/js/reef/reefLayout.js, after
    /// Abyssal Garden by Maksymilian Dendura, MIT). Metres, y up, 0 near the seabed.
    /// </summary>
    public sealed class Reef : ISea
    {
        public const double Surface = 14, Edge = 58; // canyon walls rise at the edge
        public const double FieldRadius = 6.2; // a battle's

        public sealed class KelpPlant
        {
            public double X, Z, H, Phase;
            public int Strands;
        }

        public readonly struct Arch
        {
            public readonly double X, Z, Turn, R;

            public Arch(double x, double z, double turn, double r) { X = x; Z = z; Turn = turn; R = r; }
        }

        public static readonly (double X, double Z, double Turn) Wreck = (-22, -18, 0.6);
        public static readonly (double X, double Z) Fluke = (24, 20);
        public static readonly (double X, double Z, double R) Grotto = (-26, 24, 11);
        public static readonly Arch[] Arches = { new Arch(30, -16, 1.1, 6), new Arch(-6, 36, -0.3, 5) };
        private readonly double flat;
        private readonly List<Sphere> obstacles = new List<Sphere>();

        public readonly List<KelpPlant> Kelp = new List<KelpPlant>();
        public readonly List<Sphere> Boulders = new List<Sphere>();

        /// <summary>Open water where Pokémon start.</summary>
        public readonly List<(double X, double Y, double Z)> Spots = new List<(double, double, double)>();

        public IReadOnlyList<Sphere> Obstacles => obstacles;

        public double Top => Surface;

        public double Radius => Edge - 2;

        /// <summary>`battle`: with a flat, open field in the middle.</summary>
        public Reef(bool battle = false) : this(battle ? FieldRadius + 1.5 : 0, battle ? FieldRadius + 2 : 0) { }

        public Reef(double flat, double clear, uint seed = 11)
        {
            this.flat = flat;
            var rng = new Rng(seed);
            (double x, double z) Place(double from, Func<double> further)
            {
                double a = rng.Next() * Math.PI * 2;
                double d = from + further();
                return (Math.Cos(a) * d, Math.Sin(a) * d);
            }
            bool Open(double x, double z, double room) => Maths.Hypot(x, z) > clear + room;
            bool ByKelp(double x, double z, double near) => Kelp.Exists(k => Maths.Hypot(k.X - x, k.Z - z) < near);

            for (int tries = 0; Kelp.Count < 46 && tries < 900; tries++)
            {
                var (x, z) = Place(12, () => Math.Sqrt(rng.Next()) * (Edge - 18));
                if (!Open(x, z, 4) || Maths.Hypot(x - Wreck.X, z - Wreck.Z) < 9 || Maths.Hypot(x - Fluke.X, z - Fluke.Z) < 7 || Maths.Hypot(x - Grotto.X, z - Grotto.Z) < Grotto.R) continue;
                if (Array.Exists(Arches, a => Maths.Hypot(x - a.X, z - a.Z) < a.R + 2) || ByKelp(x, z, 2.4)) continue;
                Kelp.Add(new KelpPlant { X = x, Z = z, H = 7 + rng.Next() * (Surface - 9), Strands = 2 + (int)(rng.Next() * 3), Phase = rng.Next() * Math.PI * 2 });
            }
            // What is solid, as rows of balls: the hull, the whale tail's stem, the arches.
            for (int k = -3; k <= 3; k++) obstacles.Add(new Sphere(Wreck.X + Math.Cos(Wreck.Turn) * k * 1.6, Seabed(Wreck.X, Wreck.Z) + 1.3, Wreck.Z + Math.Sin(Wreck.Turn) * k * 1.6, 1.6));
            for (int k = 0; k < 4; k++) obstacles.Add(new Sphere(Fluke.X, Seabed(Fluke.X, Fluke.Z) + 1 + k * 1.8, Fluke.Z, 1.3 - k * 0.15));
            foreach (var a in Arches)
                for (int k = 0; k <= 10; k++)
                {
                    double t = k / 10.0 * Math.PI;
                    obstacles.Add(new Sphere(a.X + Math.Cos(a.Turn) * Math.Cos(t) * a.R, Seabed(a.X, a.Z) + Math.Sin(t) * a.R, a.Z + Math.Sin(a.Turn) * Math.Cos(t) * a.R, 1.25));
                }
            for (int tries = 0; Boulders.Count < 9 && tries < 400; tries++)
            {
                var (x, z) = Place(14, () => rng.Next() * 30);
                if (!Open(x, z, 6) || ByKelp(x, z, 4)) continue;
                var b = new Sphere(x, Seabed(x, z) + 5 + rng.Next() * 5, z, 1 + rng.Next() * 1.6);
                Boulders.Add(b);
                obstacles.Add(b);
            }
            for (int tries = 0; Spots.Count < 60 && tries < 2000; tries++)
            {
                var (x, z) = Place(6, () => rng.Next() * 30);
                double y = Seabed(x, z) + 1.2 + rng.Next() * 4;
                if (!Open(x, z, 2) || Blocked(x, y, z, 1.2) || ByKelp(x, z, 1.6)) continue;
                Spots.Add((x, y, z));
            }
        }

        public double HeightAt(double x, double z) => flat > 0 ? Seabed(x, z) * Smooth(flat, flat + 4, Maths.Hypot(x, z)) : Seabed(x, z);

        /// <summary>Whether something stands within `pad` metres of a place.</summary>
        public bool Blocked(double x, double y, double z, double pad)
        {
            foreach (var o in obstacles) if (Maths.Hypot(x - o.X, y - o.Y, z - o.Z) < o.R + pad) return true;
            return false;
        }

        /// <summary>Sand dunes, a shallow basin, and the canyon walls.</summary>
        private static double Seabed(double x, double z)
        {
            double h = (Hills(x * 0.06 + 3, z * 0.06 - 1) - 0.45) * 2.4 + Math.Sin(x * 0.18 + z * 0.07) * 0.25;
            double walls = Smooth(Edge - 14, Edge + 6, Maths.Hypot(x, z));
            if (walls > 0) h += walls * (8 + Hills(x * 0.05, z * 0.05) * 9);
            return h - Smooth(26, 0, Maths.Hypot(x - 10, z + 6)) * 1.2;
        }

        private static double Hash(double x, double y)
        {
            double s = Math.Sin(x * 127.1 + y * 311.7) * 43758.5453;
            return s - Math.Floor(s);
        }

        /// <summary>Soft random hills, 0 to 1, a unit from one to the next.</summary>
        public static double Noise(double x, double y)
        {
            double xi = Math.Floor(x);
            double yi = Math.Floor(y);
            double xf = x - xi;
            double yf = y - yi;
            double u = xf * xf * (3 - 2 * xf);
            double v = yf * yf * (3 - 2 * yf);
            return (Hash(xi, yi) * (1 - u) + Hash(xi + 1, yi) * u) * (1 - v) + (Hash(xi, yi + 1) * (1 - u) + Hash(xi + 1, yi + 1) * u) * v;
        }

        private static double Hills(double x, double y) => Noise(x, y) * 0.5 + Noise(x * 2.03, y * 2.03) * 0.27 + Noise(x * 4.1, y * 4.1) * 0.15 + Noise(x * 8.3, y * 8.3) * 0.08;

        /// <summary>0 at `a` to 1 at `b`, easing at both ends; `b` may be the smaller one.</summary>
        public static double Smooth(double a, double b, double x)
        {
            double t = Maths.Clamp01((x - a) / (b - a));
            return t * t * (3 - 2 * t);
        }
    }

    /// <summary>
    /// A school of fish: each keeps near a middle that swims in a loop, turns with the others, and darts away from whoever comes close.
    /// </summary>
    public sealed class FishSchool
    {
        public sealed class Fish
        {
            public double X, Y, Z, Vx, Vy, Vz;
            internal double Ox, Oy, Oz;
        }

        private readonly (double x, double y, double z) home;
        private readonly double speed, loop, phase;
        private (double x, double y, double z) middle;
        public readonly Fish[] All;

        public FishSchool(double x, double y, double z, int count, uint seed, double speed = 0.12, double loop = 10)
        {
            home = middle = (x, y, z);
            this.speed = speed;
            this.loop = loop;
            var rng = new Rng(seed);
            All = new Fish[count];
            for (int i = 0; i < count; i++)
            {
                double ox = (rng.Next() - 0.5) * 3.2;
                double oy = (rng.Next() - 0.5) * 1.4;
                double oz = (rng.Next() - 0.5) * 3.2;
                All[i] = new Fish { Ox = ox, Oy = oy, Oz = oz, X = x + ox, Y = y + oy, Z = z + oz };
            }
            phase = rng.Next() * Math.PI * 2;
        }

        /// <summary>`t`: seconds since the start. `avoid`: whom they dart away from.</summary>
        public void Step(double t, double dt, (double x, double y, double z)? avoid, Reef reef)
        {
            var was = middle;
            middle = (home.x + Math.Cos(t * speed + phase) * loop, home.y + Math.Sin(t * 0.4 + phase) * 1.2, home.z + Math.Sin(t * speed * 1.3 + phase) * loop * 0.7);
            double vx = (middle.x - was.x) / Math.Max(dt, 1e-6);
            double vz = (middle.z - was.z) / Math.Max(dt, 1e-6);
            double turn = Math.Min(1, dt * 3);
            foreach (var f in All)
            {
                double ax = (middle.x + f.Ox - f.X) * 2.2 + vx * 0.3;
                double ay = (middle.y + f.Oy - f.Y) * 2.2;
                double az = (middle.z + f.Oz - f.Z) * 2.2 + vz * 0.3;
                if (avoid is { } who)
                {
                    double dx = f.X - who.x;
                    double dy = f.Y - who.y;
                    double dz = f.Z - who.z;
                    double d = Maths.Hypot(dx, dy, dz);
                    if (d < 3.5 && d > 1e-3)
                    {
                        double k = (3.5 - d) * 9 / d;
                        ax += dx * k;
                        ay += dy * k;
                        az += dz * k;
                    }
                }
                f.Vx += (ax - f.Vx) * turn;
                f.Vy += (ay - f.Vy) * turn;
                f.Vz += (az - f.Vz) * turn;
                double v = Maths.Hypot(f.Vx, f.Vy, f.Vz);
                if (v > 7)
                {
                    f.Vx *= 7 / v;
                    f.Vy *= 7 / v;
                    f.Vz *= 7 / v;
                }
                f.X += f.Vx * dt;
                f.Y += f.Vy * dt;
                f.Z += f.Vz * dt;
                double r = Maths.Hypot(f.X, f.Z);
                if (r > Reef.Edge - 4)
                {
                    f.X *= (Reef.Edge - 4) / r;
                    f.Z *= (Reef.Edge - 4) / r;
                }
                f.Y = Math.Min(Reef.Surface - 0.6, Math.Max(reef.HeightAt(f.X, f.Z) + 0.4, f.Y));
            }
        }
    }
}
