using System;
using Anthropomorphic.Rules;
using UnityEngine;

namespace Anthropomorphic.Game.World
{
    /// <summary>
    /// The shapes of what people left in the Sanctuary, and its palms. Built around their own foot, in Unity's axes. Which pillar stands and
    /// which wall has fallen follows the same draws as the web game (ruins in public/js/battle/world.js, palm in stadiums.js).
    /// </summary>
    public static class Furniture
    {
        private static readonly Quaternion Upright = Quaternion.identity;

        /// <summary>A place given in the contract's axes, as Unity's.</summary>
        private static Vector3 At(double x, double y, double z) => Axes.Point(x, y, z);

        private static Vector3[] Line(Vector3 from, Vector3 to, int steps)
        {
            var line = new Vector3[steps + 1];
            for (int i = 0; i <= steps; i++) line[i] = Vector3.Lerp(from, to, i / (float)steps);
            return line;
        }

        /// <summary>A pillar's stone: a little narrower at both ends, so the joints between stones show.</summary>
        private static void Drum(ShapeBuilder shape, Vector3 foot, Vector3 up, float height, float radius)
        {
            float edge = Mathf.Min(0.05f, height * 0.2f);
            var line = new[] { foot, foot + up * edge, foot + up * (height - edge), foot + up * height };
            shape.Round(line, new[] { radius * 0.92f, radius, radius * 0.985f, radius * 0.9f }, 20);
        }

        /// <summary>A broken pillar with a piece of it fallen beside it, or what is left of a wall. `ground`: how high the land is there, from the foot.</summary>
        public static Mesh Ruin(double x, double z, Func<double, double, float> ground)
        {
            var r = new Rng((uint)(300 + Maths.Round(x + z)));
            var shape = new ShapeBuilder();
            if (r.Next() < 0.55)
            {
                float h = 1.6f + (float)r.Next() * 2.6f;
                var lean = Axes.AboutX((r.Next() - 0.5) * 0.12);
                r.Next();
                lean *= Axes.AboutZ((r.Next() - 0.5) * 0.12);
                float fallen = 1.2f + (float)r.Next();
                double way = r.Next() * Math.PI;
                var up = lean * Vector3.up;
                shape.Box(new Vector3(0, 0.02f, 0), Upright, new Vector3(1.25f, 0.34f, 1.25f), 0.05f);
                int drums = Mathf.Max(2, Mathf.RoundToInt(h / 0.85f));
                for (int i = 0; i < drums; i++)
                {
                    // Each stone has slipped a little over the years.
                    var slip = new Vector3((float)r.Next() - 0.5f, 0, (float)r.Next() - 0.5f) * 0.07f;
                    Drum(shape, up * (0.17f + i * h / drums) + slip, (up + slip * 0.5f).normalized, h / drums, Mathf.Lerp(0.48f, 0.42f, i / (float)drums));
                }
                var along = new Vector3((float)Math.Cos(way), 0, (float)Math.Sin(way));
                var lies = At(1.2, ground(1.2, 0.6) + 0.34, 0.6);
                Drum(shape, lies - along * fallen / 2, along, fallen / 2 - 0.02f, 0.41f);
                Drum(shape, lies + along * 0.03f, (along + Vector3.down * 0.04f).normalized, fallen / 2, 0.4f);
                for (int i = 0; i < 5; i++)
                {
                    double a = r.Next() * Math.PI * 2;
                    double d = 0.8 + r.Next() * 0.9;
                    float size = 0.14f + (float)r.Next() * 0.2f;
                    double cx = Math.Cos(a) * d;
                    double cz = Math.Sin(a) * d;
                    shape.Box(At(cx, ground(cx, cz) + size * 0.25, cz), Quaternion.Euler((float)r.Next() * 30, (float)r.Next() * 360, (float)r.Next() * 30), new Vector3(size * 1.4f, size, size), 0.04f);
                }
                return shape.Build("Pillar");
            }
            for (int row = 0; row < 3; row++)
                for (int col = 0; col < 4 - row; col++)
                {
                    if (r.Next() < 0.2) continue;
                    double bx = col * 0.72 + row * 0.3 + (r.Next() - 0.5) * 0.05;
                    shape.Box(At(bx, 0.2 + row * 0.42, 0), Axes.Facing((r.Next() - 0.5) * 0.1), new Vector3(0.7f, 0.41f, 0.5f), 0.04f);
                }
            return shape.Build("Wall");
        }

        /// <summary>A ring of cut stones round the plaza.</summary>
        public static Mesh PlazaEdge(double radius, Func<double, double, float> ground)
        {
            var r = new Rng(9);
            var shape = new ShapeBuilder();
            double a = 0;
            while (a < Math.PI * 2)
            {
                double length = 0.55 + r.Next() * 0.45;
                double wide = 0.38 + r.Next() * 0.15;
                double tall = 0.22 + r.Next() * 0.2;
                double step = length / radius;
                double middle = a + step / 2;
                double x = Math.Cos(middle) * (radius + wide / 2);
                double z = Math.Sin(middle) * (radius + wide / 2);
                double y = ground(x, z) + tall / 2 - 0.03 + r.Next() * 0.03;
                var turn = Axes.AboutX((r.Next() - 0.5) * 0.08) * Axes.Facing(-middle + Math.PI / 2 + (r.Next() - 0.5) * 0.08) * Axes.AboutZ((r.Next() - 0.5) * 0.06);
                shape.Box(At(x, y, z), turn, new Vector3((float)length, (float)tall, (float)wide), 0.045f);
                a += step + 0.015;
            }
            return shape.Build("Plaza's edge");
        }

        /// <summary>Seven tall stones standing in a circle.</summary>
        public static Mesh StoneRing(double turn, Func<double, double, float> ground)
        {
            var r = new Rng(97);
            var shape = new ShapeBuilder();
            for (int k = 0; k < 7; k++)
            {
                double a = k / 7.0 * Math.PI * 2 + turn;
                float h = 1.3f + (float)r.Next() * 1.1f;
                double x = Math.Cos(a) * 3;
                double z = Math.Sin(a) * 3;
                shape.Box(At(x, ground(x, z) + h / 2 - 0.2, z), Axes.Facing(-a) * Quaternion.Euler((float)r.Next() * 8 - 4, 0, (float)r.Next() * 8 - 4), new Vector3(0.38f, h, 0.62f), 0.09f);
            }
            return shape.Build("Stone ring");
        }

        public static Mesh Post(double lean) => new ShapeBuilder()
            .Round(new[] { new Vector3(0, -0.2f, 0), Axes.AboutZ(lean) * new Vector3(0, 1.2f, 0), Axes.AboutZ(lean) * new Vector3(0, 1.28f, 0) }, new[] { 0.22f, 0.17f, 0.12f }, 12).Build("Post");

        /// <summary>A fallen trunk, lying along z, its cut ends paler (another material: `ends`).</summary>
        public static (Mesh bark, Mesh ends) Log(float length, uint seed)
        {
            var r = new Rng(seed);
            float half = length / 2;
            var line = new Vector3[9];
            var radius = new float[9];
            for (int i = 0; i < 9; i++)
            {
                float t = i / 8f;
                line[i] = new Vector3(Mathf.Sin(t * Mathf.PI) * 0.09f, 0.2f + ((float)r.Next() - 0.5f) * 0.02f, Mathf.Lerp(-half, half, t));
                radius[i] = Mathf.Lerp(0.27f, 0.22f, t) * (0.95f + (float)r.Next() * 0.1f);
            }
            var bark = new ShapeBuilder().Round(line, radius, 14);
            var side = new Vector3(0.75f, 0.45f, 0.2f).normalized; // the stub of a branch
            bark.Round(new[] { line[5], line[5] + side * 0.36f, line[5] + side * 0.5f }, new[] { 0.09f, 0.065f, 0.055f }, 8);
            var ends = new ShapeBuilder()
                .Round(new[] { line[0], line[0] + (line[0] - line[1]).normalized * 0.01f }, new[] { radius[0] * 0.9f, radius[0] * 0.88f }, 14)
                .Round(new[] { line[8], line[8] + (line[8] - line[7]).normalized * 0.01f }, new[] { radius[8] * 0.9f, radius[8] * 0.88f }, 14);
            return (bark.Build("Log"), ends.Build("Log's ends"));
        }

        /// <summary>The wood of a campfire: short logs leaning together.</summary>
        public static Mesh Campfire()
        {
            var shape = new ShapeBuilder();
            for (int k = 0; k < 5; k++)
            {
                float a = (k + 0.3f) / 5 * Mathf.PI * 2;
                var outward = new Vector3(Mathf.Cos(a), 0, Mathf.Sin(a));
                shape.Round(Line(outward * 0.46f + Vector3.up * 0.04f, outward * -0.05f + Vector3.up * 0.42f, 2), new[] { 0.065f, 0.06f, 0.05f }, 8);
            }
            return shape.Build("Campfire");
        }

        /// <summary>A glowing mushroom's stem and cap.</summary>
        public static (Mesh stem, Mesh cap) Mushroom()
        {
            var stem = new ShapeBuilder().Round(new[] { new Vector3(0, -0.05f, 0), new Vector3(0.01f, 0.14f, 0), new Vector3(0, 0.3f, 0) }, new[] { 0.06f, 0.04f, 0.045f }, 10);
            var line = new Vector3[7];
            var radius = new float[7];
            for (int i = 0; i < 7; i++)
            {
                float a = i / 6f * Mathf.PI / 2;
                line[i] = new Vector3(0, 0.27f + Mathf.Sin(a) * 0.14f, 0);
                radius[i] = Mathf.Max(0.004f, Mathf.Cos(a) * 0.17f);
            }
            return (stem.Build("Stem"), new ShapeBuilder().Round(line, radius, 16).Build("Cap"));
        }

        /// <summary>A palm leaning the way of `lean` (radians, in the contract's axes): its ringed trunk and its fronds.</summary>
        public static (Mesh trunk, Mesh fronds) Palm(double height, double lean, uint seed)
        {
            const int rings = 36;
            var r = new Rng(seed);
            float h = (float)height;
            var bend = At(Math.Cos(lean) * height * 0.32, 0, Math.Sin(lean) * height * 0.32);
            var foot = new Vector3(0, -0.3f, 0);
            var knee = bend * 0.2f + Vector3.up * h * 0.55f;
            var top = bend + Vector3.up * h;
            var line = new Vector3[rings + 1];
            var radius = new float[rings + 1];
            for (int i = 0; i <= rings; i++)
            {
                float t = i / (float)rings;
                line[i] = Vector3.Lerp(Vector3.Lerp(foot, knee, t), Vector3.Lerp(knee, top, t), t);
                radius[i] = (0.2f * (1 - 0.5f * t) + 0.1f * Mathf.Exp(-t * 14)) * (i % 2 == 0 ? 1 : 0.93f); // (the scars of old fronds)
            }
            var trunk = new ShapeBuilder().Round(line, radius, 12);
            var fronds = new ShapeBuilder();
            int count = 11 + (int)(r.Next() * 4);
            for (int i = 0; i < count; i++)
            {
                float length = h * (0.62f + (float)r.Next() * 0.16f);
                var turn = Axes.AboutY(i / (double)count * Math.PI * 2 + r.Next() * 0.5) * Axes.AboutZ((r.Next() - 0.3) * 0.45);
                // It arches up a little, then droops; its edges hang lower than its rib.
                fronds.Sheet((u, v) =>
                {
                    float side = (v - 0.5f) * length * 0.3f;
                    return top + turn * new Vector3(-u * length, -u * u * length * 0.55f + u * length * 0.16f - Mathf.Abs(side) * 0.25f, side);
                }, 10, 2, Vector2.one);
            }
            return (trunk.Build("Palm trunk"), fronds.Build("Palm fronds"));
        }

        /// <summary>A rowing boat lying along x: the painted hull, and its bare wood (rim, seats, oars).</summary>
        public static (Mesh hull, Mesh wood) Boat()
        {
            const float half = 1.9f;
            float Beam(float s) => 0.7f * Mathf.Pow(Mathf.Max(0, 1 - s * s), 0.55f);
            float Rim(float s) => 0.06f + 0.24f * s * s;
            Vector3 Hull(float u, float v)
            {
                float s = u * 2 - 1;
                float a = v * Mathf.PI;
                float deep = 0.56f * (1 - 0.4f * s * s);
                float down = Mathf.Pow(Mathf.Max(0, Mathf.Sin(a)), 0.8f);
                return new Vector3(half * s * (1 - 0.07f * down), Mathf.Lerp(Rim(s), -deep, down), Beam(s) * Mathf.Cos(a));
            }
            var hull = new ShapeBuilder().Sheet(Hull, 28, 14, new Vector2(half * 2 * 0.5f, 1), true);
            var wood = new ShapeBuilder();
            foreach (float side in new[] { 0f, 1f })
            {
                var line = new Vector3[25];
                var thick = new float[25];
                for (int i = 0; i < 25; i++)
                {
                    line[i] = Hull(i / 24f, side);
                    thick[i] = 0.036f;
                }
                wood.Round(line, thick, 8);
            }
            foreach (float x in new[] { -0.7f, 0.2f, 1f }) wood.Box(new Vector3(x, -0.1f, 0), Upright, new Vector3(0.26f, 0.045f, Beam(x / half) * 1.78f), 0.012f);
            foreach (float side in new[] { -0.2f, 0.24f })
            {
                var from = new Vector3(-1.15f, 0.02f, side);
                var to = new Vector3(1.05f, 0.06f, side * 1.3f);
                wood.Round(Line(from, to, 1), new[] { 0.026f, 0.022f }, 8);
                wood.Box(to + new Vector3(0.24f, 0, 0), Upright, new Vector3(0.52f, 0.022f, 0.15f), 0.01f);
            }
            return (hull.Build("Boat"), wood.Build("Boat's wood"));
        }

        /// <summary>A pier from the origin along +z, its deck at the origin's height.</summary>
        public static Mesh Pier(float length)
        {
            var r = new Rng(77);
            var shape = new ShapeBuilder();
            float Some(float much) => ((float)r.Next() - 0.5f) * much;
            for (float d = 0; d < length; d += 0.32f) shape.Box(new Vector3(Some(0.05f), Some(0.014f), d), Quaternion.Euler(Some(1.2f), Some(1.6f), 0), new Vector3(1.7f + Some(0.1f), 0.06f, 0.29f), 0.012f);
            foreach (float side in new[] { -0.62f, 0.62f }) shape.Box(new Vector3(side, -0.1f, length / 2 - 0.15f), Upright, new Vector3(0.12f, 0.14f, length), 0.015f);
            for (float d = 0.5f; d < length; d += 2.2f)
                foreach (float side in new[] { -0.84f, 0.84f })
                {
                    float top = d + 2.2f >= length ? 0.72f : 0.28f; // (the last two stand tall, to tie a boat to)
                    shape.Round(new[] { new Vector3(side, -2.2f, d), new Vector3(side, top - 0.05f, d), new Vector3(side, top, d) }, new[] { 0.1f, 0.085f, 0.06f }, 10);
                }
            return shape.Build("Pier");
        }

        /// <summary>A habitat's sign: two posts and a board of three planks, its face towards +z and -z.</summary>
        public static (Mesh board, Mesh posts) Sign()
        {
            var board = new ShapeBuilder();
            for (int i = 0; i < 3; i++) board.Box(new Vector3((i - 1) * 0.012f, 1.265f + i * 0.187f, 0), Quaternion.Euler(0, 0, (i - 1) * 0.35f), new Vector3(1.5f, 0.18f, 0.06f), 0.014f);
            var posts = new ShapeBuilder();
            foreach (float side in new[] { -0.68f, 0.68f })
                posts.Round(new[] { new Vector3(side, -0.25f, -0.085f), new Vector3(side, 1.76f, -0.085f), new Vector3(side, 1.85f, -0.085f) }, new[] { 0.07f, 0.058f, 0.02f }, 9);
            return (board.Build("Sign"), posts.Build("Sign's posts"));
        }
    }
}
