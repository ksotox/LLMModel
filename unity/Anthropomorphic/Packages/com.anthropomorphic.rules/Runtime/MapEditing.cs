using System;
using System.Collections.Generic;

namespace Anthropomorphic.Rules.World
{
    // What changed in the world after an edit of its map: WorldChanges in contracts/openapi.yaml, field for field. The server
    // knows the editing rules (what may stand where); a client only shows what it says.

    public sealed class WorldChanges
    {
        /// <summary>The part of the ground that moved, or null.</summary>
        public GroundPatch Ground;
        public NatureChanges Nature = new NatureChanges();

        /// <summary>These are whole again, or null when they are as they were.</summary>
        public Water[] Waters;
        public PathNetwork Paths;
        public Habitat[] Habitats;
        public Prop[] Props;
    }

    /// <summary>Heights of Width × Depth points from point (I, J) on, row by row, as little-endian floats.</summary>
    public sealed class GroundPatch { public int I, J, Width, Depth; public byte[] Heights = Array.Empty<byte>(); }

    /// <summary>Gone goes first: a piece that only stands higher now is in both.</summary>
    public sealed class NatureChanges { public NaturePlan Gone = new NaturePlan(), Came = new NaturePlan(); }

    /// <summary>What is under the mouse, and how pieces stand (the reference: public/js/sanctuary/mapEdits.js).</summary>
    public static class Pointing
    {
        /// <summary>The nearest multiple of `step`; 0: as it is.</summary>
        public static double OnGrid(double v, double step) => step > 0 ? Math.Floor(v / step + 0.5) * step : v;

        /// <summary>Where a ray first meets the ground (the contract's axes), or null within `max` metres.</summary>
        public static (double x, double z, double distance)? Ground((double x, double y, double z) from, (double x, double y, double z) way, Func<double, double, double> heightAt, double max = 600, double step = 1)
        {
            var (dx, dy, dz) = Straight(way);
            double Above(double t) => from.y + dy * t - heightAt(from.x + dx * t, from.z + dz * t);
            if (Above(0) < 0) return null;
            double before = 0;
            for (double t = step; t <= max; t += step)
            {
                if (Above(t) >= 0)
                {
                    before = t;
                    continue;
                }
                double near = before;
                double far = t;
                for (int i = 0; i < 12; i++)
                {
                    double middle = (near + far) / 2;
                    if (Above(middle) >= 0) near = middle;
                    else far = middle;
                }
                return (from.x + dx * far, from.z + dz * far, far);
            }
            return null;
        }

        /// <summary>The piece whose upright middle passes nearest the ray, the nearest to the camera when several do; or null.</summary>
        public static Piece Piece(NaturePlan plan, (double x, double y, double z) from, (double x, double y, double z) way, double max = 400)
        {
            var (dx, dy, dz) = Straight(way);
            Piece best = null;
            double nearest = double.PositiveInfinity;
            void Look(Piece[] pieces, double tall, double wide)
            {
                foreach (var piece in pieces)
                {
                    double wx = from.x - piece.X;
                    double wy = from.y - piece.Y;
                    double wz = from.z - piece.Z;
                    double along = dx * wx + dy * wy + dz * wz;
                    double flat = 1 - dy * dy;
                    double up = flat > 1e-6 ? (wy - dy * along) / flat : 0;
                    up = Math.Max(0, Math.Min(tall * piece.Scale, up));
                    double t = Math.Max(0, dy * up - along);
                    if (t > max || t >= nearest) continue;
                    if (Maths.Hypot(from.x + dx * t - piece.X, from.y + dy * t - (piece.Y + up), from.z + dz * t - piece.Z) > wide * Math.Max(0.6, piece.Scale)) continue;
                    best = piece;
                    nearest = t;
                }
            }
            Look(plan.Trees, 5, 1.1);
            Look(plan.Rocks, 1.2, 1.3);
            Look(plan.Plants, 0.9, 0.6);
            Look(plan.Stones, 0.25, 0.7);
            return best;
        }

        /// <summary>Which list of a plan a nature model belongs in: trees, plants, rocks or stones.</summary>
        public static string KindOf(string model) =>
            model.StartsWith("Rock_", StringComparison.Ordinal) ? "rocks"
            : model.StartsWith("RockPath", StringComparison.Ordinal) || model.StartsWith("Pebble", StringComparison.Ordinal) ? "stones"
            : model.StartsWith("Bush", StringComparison.Ordinal) || model.StartsWith("Fern", StringComparison.Ordinal) || model.StartsWith("Plant", StringComparison.Ordinal) || model.StartsWith("Mushroom", StringComparison.Ordinal) ? "plants"
            : "trees";

        /// <summary>How far a piece sits into the ground.</summary>
        public static double Sink(string model, double scale) => KindOf(model) switch
        {
            "trees" => 0.2,
            "rocks" => 0.4 * scale,
            "stones" => -0.02,
            _ => model == "Mushroom_Common" ? 0 : 0.05,
        };

        private static (double x, double y, double z) Straight((double x, double y, double z) way)
        {
            double length = Maths.Hypot(way.x, way.y, way.z);
            if (length == 0) length = 1;
            return (way.x / length, way.y / length, way.z / length);
        }
    }

    /// <summary>Undo and redo over whole maps.</summary>
    public sealed class EditHistory<T> where T : class
    {
        private const int Most = 200;
        private readonly List<T> past = new List<T>(), future = new List<T>();

        public EditHistory(T start) => Current = Saved = start;

        public T Current { get; private set; }

        /// <summary>As it was last saved or opened.</summary>
        public T Saved { get; private set; }

        public bool Dirty => !ReferenceEquals(Current, Saved);

        /// <summary>What undoing or redoing would go to, or null.</summary>
        public T Before => past.Count > 0 ? past[past.Count - 1] : null;

        public T After => future.Count > 0 ? future[future.Count - 1] : null;

        /// <summary>`merge`: this goes on with the change before it (a brush stroke), so both are undone together.</summary>
        public void Do(T next, bool merge = false)
        {
            if (!merge || past.Count == 0) past.Add(Current);
            if (past.Count > Most) past.RemoveAt(0);
            future.Clear();
            Current = next;
        }

        public void Undo() => Go(past, future);

        public void Redo() => Go(future, past);

        /// <summary>`next`: as the server kept it.</summary>
        public void MarkSaved(T next = null) => Saved = Current = next ?? Current;

        private void Go(List<T> from, List<T> to)
        {
            if (from.Count == 0) return;
            to.Add(Current);
            Current = from[from.Count - 1];
            from.RemoveAt(from.Count - 1);
        }
    }
}
