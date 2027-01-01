using System;
using System.Collections.Generic;
using Anthropomorphic.Rules.Movement;

namespace Anthropomorphic.Rules.World
{
    // The Sanctuary as the server describes it: SanctuaryWorld in contracts/openapi.yaml, field for field (JSON reads straight in).

    public sealed class SanctuaryWorld
    {
        public int MapVersion;
        public GroundInfo Ground = new GroundInfo();
        public Circle Plaza = new Circle();
        public Start Start = new Start();
        public Water[] Waters = Array.Empty<Water>();
        public PathNetwork Paths = new PathNetwork();
        public Habitat[] Habitats = Array.Empty<Habitat>();
        public Prop[] Props = Array.Empty<Prop>();
        public LedgeInfo Ledge;
        public NaturePlan Nature = new NaturePlan();
        public LiftInfo Lift;

        /// <summary>Where you arrive when you travel to a habitat: in front of its sign, on the plaza's side.</summary>
        public (double x, double z) Arrival(Habitat habitat)
        {
            var sign = Array.Find(Props, p => p.Kind == "sign" && p.Habitat == habitat.Id);
            if (sign == null) return (0, 4);
            double d = Maths.Hypot(sign.X, sign.Z);
            if (d == 0) d = 1;
            return (sign.X - sign.X / d * 2.5, sign.Z - sign.Z / d * 2.5);
        }
    }

    public sealed class GroundInfo { public double Size, Min, Max; public int Points; public HeightsFile Heights; }

    public sealed class HeightsFile { public string Url = ""; public int Bytes; }

    public sealed class LiftInfo { public Spot Base = new Spot(), Top = new Spot(); public double PadRadius; }

    public sealed class Spot { public double X, Y, Z; }

    public sealed class Circle { public double X, Z, Radius; }

    public sealed class Start { public double X, Z, Facing; }

    public sealed class Water { public string Id = ""; public double X, Z, Radius, Level; }

    public sealed class PathNetwork { public double HalfWidth; public PathLine[] Lines = Array.Empty<PathLine>(); }

    public sealed class PathLine { public string Id = ""; public double[][] Points = Array.Empty<double[]>(); }

    public sealed class Prop { public string Kind = "", Habitat = "", Name; public double X, Y, Z, Turn, Size = 1; public double? Radius; }

    public sealed class LedgeInfo { public double X, Z, Width, Depth, Turn, Bottom, Top; }

    public sealed class NaturePlan { public Piece[] Trees = Array.Empty<Piece>(), Plants = Array.Empty<Piece>(), Rocks = Array.Empty<Piece>(), Stones = Array.Empty<Piece>(); }

    public sealed class Piece { public string Id, Model = ""; public double X, Y, Z, Scale = 1, Turn; public double? Radius; }

    /// <summary>
    /// The ground, water and solid things to walk among: what the trainer's and the creatures' rules ask about the land.
    /// Everything is in the contract's axes.
    /// </summary>
    public sealed class Land : IGround, ICreatureLand
    {
        private const double Cell = 8; // metres a side of the solid things' lookup
        private const double Body = 0.3; // how far from a trunk or a rock the trainer stops
        private const double SwimDepth = 0.15; // shallower water than this isn't water to anyone

        public readonly SanctuaryWorld World;
        public readonly float[] Heights;
        private readonly double half, step;
        private readonly int points;
        private Habitat warm;
        private readonly Dictionary<(int, int), List<(double x, double z, double r)>> solids = new Dictionary<(int, int), List<(double, double, double)>>();
        private double widest;

        public Land(SanctuaryWorld world, float[] heights)
        {
            World = world;
            Heights = heights;
            points = world.Ground.Points;
            if (points < 2 || heights.Length != points * points) throw new ArgumentException($"Expected {points}² heights, got {heights.Length}");
            half = world.Ground.Size / 2;
            step = world.Ground.Size / (points - 1);
            if (world.Ledge is { } l) Ledge = new Ledge(l.X, l.Z, l.Width, l.Depth, l.Top, l.Turn);
            if (world.Lift is { } way) Lift = new SkiLift((way.Base.X, way.Base.Y, way.Base.Z), (way.Top.X, way.Top.Y, way.Top.Z), HeightAt);
            FindSolids();
        }

        /// <summary>
        /// The map was edited: from here on the land is the new one, for everyone who asks it things. (The lift stays: nothing may
        /// change under it.)
        /// </summary>
        public void Apply(WorldChanges changes)
        {
            if (changes.Ground is { } patch)
            {
                if (patch.I < 0 || patch.J < 0 || patch.I + patch.Width > points || patch.J + patch.Depth > points || patch.Heights.Length != patch.Width * patch.Depth * 4)
                    throw new ArgumentException("The changed ground doesn't fit this land");
                for (int j = 0; j < patch.Depth; j++)
                    Buffer.BlockCopy(patch.Heights, j * patch.Width * 4, Heights, ((patch.J + j) * points + patch.I) * 4, patch.Width * 4);
            }
            var (gone, came) = (changes.Nature.Gone, changes.Nature.Came);
            World.Nature.Trees = Swap(World.Nature.Trees, gone.Trees, came.Trees);
            World.Nature.Plants = Swap(World.Nature.Plants, gone.Plants, came.Plants);
            World.Nature.Rocks = Swap(World.Nature.Rocks, gone.Rocks, came.Rocks);
            World.Nature.Stones = Swap(World.Nature.Stones, gone.Stones, came.Stones);
            World.Waters = changes.Waters ?? World.Waters;
            World.Paths = changes.Paths ?? World.Paths;
            World.Habitats = changes.Habitats ?? World.Habitats;
            World.Props = changes.Props ?? World.Props;
            FindSolids();
        }

        private static Piece[] Swap(Piece[] pieces, Piece[] gone, Piece[] came)
        {
            if (gone.Length + came.Length == 0) return pieces;
            var left = new HashSet<(string, double, double)>();
            foreach (var p in gone) left.Add((p.Model, p.X, p.Z));
            var all = new List<Piece>(pieces.Length + came.Length);
            foreach (var p in pieces) if (!left.Contains((p.Model, p.X, p.Z))) all.Add(p);
            all.AddRange(came);
            return all.ToArray();
        }

        private void FindSolids()
        {
            warm = Array.Find(World.Habitats, h => h.Id == "rocks");
            solids.Clear();
            widest = 0;
            foreach (var t in World.Nature.Trees) AddSolid(t.X, t.Z, t.Radius);
            foreach (var r in World.Nature.Rocks) AddSolid(r.X, r.Z, r.Radius);
            // (The rock you climb onto isn't one you walk round.)
            foreach (var p in World.Props) if (Ledge == null || p.X != Ledge.X || p.Z != Ledge.Z) AddSolid(p.X, p.Z, p.Radius);
            if (Lift == null) return;
            for (int i = 1; i < Lift.Heads.Length - 1; i++) AddSolid(Lift.Heads[i].X, Lift.Heads[i].Z, 0.6);
            foreach (var (x, z) in StationPosts) for (int end = 0; end < 2; end++)
            {
                var head = Lift.Rope(end == 0 ? 0 : Lift.Length);
                double turn = head.Heading + end * Math.PI;
                AddSolid(head.X + Math.Cos(turn) * x + Math.Sin(turn) * z, head.Z - Math.Sin(turn) * x + Math.Cos(turn) * z, 0.35);
            }
        }

        /// <summary>A lift station's posts (x, z from its middle; the line leaves it along +z).</summary>
        public static readonly (double x, double z)[] StationPosts = { (-3.1, -4), (3.1, -4), (-3.1, 2.2), (3.1, 2.2) };

        /// <summary>The ski lift up the mountain, or null.</summary>
        public SkiLift Lift { get; }

        public double Radius => 290;

        public double AirRadius => 300;

        public Ledge Ledge { get; }

        /// <summary>The ground as drawn: two flat triangles a square, split from (i, j+1) to (i+1, j).</summary>
        public double HeightAt(double x, double z)
        {
            double fx = Maths.Clamp((x + half) / step, 0, points - 1 - 1e-9);
            double fz = Maths.Clamp((z + half) / step, 0, points - 1 - 1e-9);
            int i = (int)fx;
            int j = (int)fz;
            double u = fx - i;
            double v = fz - j;
            double right = At(i + 1, j);
            double below = At(i, j + 1);
            if (u + v <= 1)
            {
                double h = At(i, j);
                return h + (right - h) * u + (below - h) * v;
            }
            double far = At(i + 1, j + 1);
            return far + (below - far) * (1 - u) + (right - far) * (1 - v);
        }

        /// <summary>The way up from the ground here (length 1).</summary>
        public (double x, double y, double z) NormalAt(double x, double z)
        {
            double dx = (HeightAt(x + step, z) - HeightAt(x - step, z)) / (2 * step);
            double dz = (HeightAt(x, z + step) - HeightAt(x, z - step)) / (2 * step);
            double n = Maths.Hypot(dx, 1, dz);
            return (-dx / n, 1 / n, -dz / n);
        }

        public double? WaterAt(double x, double z)
        {
            for (int i = 0; i < World.Waters.Length; i++)
            {
                var w = World.Waters[i];
                // (The game's lake isn't round: its radius is an average.)
                double reach = i == 0 ? w.Radius * 1.5 : w.Radius + 0.5;
                if (Maths.Hypot(x - w.X, z - w.Z) < reach && HeightAt(x, z) < w.Level - SwimDepth) return w.Level;
            }
            return null;
        }

        public bool IsSolid(double x, double z) => Solid(x, z, Body);

        /// <summary>Whether a trunk, a rock or a ruin is within `room` metres of (x, z).</summary>
        public bool Solid(double x, double z, double room)
        {
            double reach = widest + room;
            for (int i = CellOf(x - reach); i <= CellOf(x + reach); i++)
                for (int j = CellOf(z - reach); j <= CellOf(z + reach); j++)
                    if (solids.TryGetValue((i, j), out var here))
                        foreach (var (sx, sz, r) in here)
                            if (Maths.Hypot(x - sx, z - sz) < r + room) return true;
            return false;
        }

        /// <summary>Warm air rises over the warm rocks: circle in it to climb.</summary>
        public double LiftAt(double x, double z) => warm == null ? 0 : 1.9 * Math.Max(0, 1 - Maths.Hypot(x - warm.X, z - warm.Z) / 16);

        public bool Blocked(double x, double z, Gait mode)
        {
            bool outside = Maths.Hypot(x, z) > Radius - 5;
            if (mode == Gait.Fly) return outside;
            bool water = WaterAt(x, z) != null;
            return mode == Gait.Swim ? !water : outside || water || Solid(x, z, 0.1);
        }

        /// <summary>How far (x, z) is from the middle of the nearest path.</summary>
        public double PathDistance(double x, double z)
        {
            double best = double.PositiveInfinity;
            foreach (var line in World.Paths.Lines)
                for (int i = 1; i < line.Points.Length; i++)
                {
                    double ax = line.Points[i - 1][0];
                    double az = line.Points[i - 1][1];
                    double bx = line.Points[i][0] - ax;
                    double bz = line.Points[i][1] - az;
                    double length = bx * bx + bz * bz;
                    double t = length > 0 ? Maths.Clamp01(((x - ax) * bx + (z - az) * bz) / length) : 0;
                    best = Math.Min(best, Maths.Hypot(x - ax - bx * t, z - az - bz * t));
                }
            return best;
        }

        private double At(int i, int j) => Heights[j * points + i];

        private static int CellOf(double v) => (int)Math.Floor(v / Cell);

        private void AddSolid(double x, double z, double? radius)
        {
            if (!(radius > 0)) return;
            var key = (CellOf(x), CellOf(z));
            if (!solids.TryGetValue(key, out var here)) solids[key] = here = new List<(double, double, double)>();
            here.Add((x, z, radius.Value));
            widest = Math.Max(widest, radius.Value);
        }
    }
}
