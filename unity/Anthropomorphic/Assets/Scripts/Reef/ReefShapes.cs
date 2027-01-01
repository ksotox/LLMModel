using System;
using Anthropomorphic.Game.World;
using Anthropomorphic.Rules;
using UnityEngine;
using Sea = Anthropomorphic.Rules.World.Reef;

namespace Anthropomorphic.Game.Reef
{
    /// <summary>
    /// The shapes of the Reef, made in code: seabed, kelp, rocks, the sunken ship, the stone whale tail, the grotto's corals, mantas and fish.
    /// After Abyssal Garden by Maksymilian Dendura (github.com/Noniv/abyssal-garden); the manta's and the fish's outlines are ported from it:
    /// MIT licence, Copyright (c) 2026 Maksymilian Dendura, notice in ThirdPartyNotices.md.
    /// </summary>
    public static class ReefShapes
    {
        private static readonly Color KelpLow = Shade(0x2c4a20), KelpHigh = Shade(0xa3b545), GrassLow = Shade(0x234a2c), GrassHigh = Shade(0x6fae54);

        private static Color Shade(int hex) => Battle.Arenas.Stadium.Light(hex);

        /// <summary>The ground, a point every `step` metres. Its colours say what it is made of (Reef.shader: _Seabed).</summary>
        public static Mesh Seabed(Sea reef, float step)
        {
            const float half = (float)Sea.Edge + 20;
            int n = Mathf.RoundToInt(half * 2 / step);
            var heights = new float[(n + 1) * (n + 1)];
            for (int i = 0; i <= n; i++) for (int j = 0; j <= n; j++) heights[i * (n + 1) + j] = (float)reef.HeightAt(-half + i * step, -half + j * step);
            var weave = new Weave();
            for (int i = 0; i <= n; i++)
                for (int j = 0; j <= n; j++)
                {
                    double x = -half + i * step;
                    double z = -half + j * step;
                    float y = heights[i * (n + 1) + j];
                    float steep = (Mathf.Abs(heights[Mathf.Min(n, i + 1) * (n + 1) + j] - y) + Mathf.Abs(heights[i * (n + 1) + Mathf.Min(n, j + 1)] - y)) / step;
                    float rock = Mathf.Max(Mathf.Clamp01(steep) * 1.3f, (float)Sea.Smooth(Sea.Edge - 16, Sea.Edge - 4, Maths.Hypot(x, z)));
                    float purple = (float)Sea.Smooth(Sea.Grotto.R, Sea.Grotto.R * 0.4, Maths.Hypot(x - Sea.Grotto.X, z - Sea.Grotto.Z)) * 0.8f;
                    weave.Point(Axes.Point(x, y, z), new Color(Mathf.Clamp01(rock), purple, (float)Sea.Noise(x * 0.9, z * 0.9)));
                }
            for (int i = 0; i < n; i++)
                for (int j = 0; j < n; j++)
                {
                    int a = i * (n + 1) + j;
                    weave.Quad(a, a + n + 1, a + n + 2, a + 1);
                }
            return weave.Build("Seabed");
        }

        /// <summary>One kelp plant round its own foot: stems twisting round each other, with leaves all the way up.</summary>
        public static Mesh Kelp(Sea.KelpPlant plant, Rng rng)
        {
            var weave = new Weave();
            float h = (float)plant.H;
            for (int s = 0; s < plant.Strands; s++)
            {
                float turn = (float)plant.Phase + s / (float)plant.Strands * Mathf.PI * 2;
                Vector3 On(float y) => new Vector3(Mathf.Cos(turn + y * 0.22f), 0, Mathf.Sin(turn + y * 0.22f)) * (0.3f * (1 - y / h * 0.5f)) + Vector3.up * y;
                Stem(weave, On, h);
                for (float y = 0.3f; y < h; y += 0.24f)
                {
                    float way = turn + y * 0.22f + (float)rng.Next() * 2.4f - 1.2f + (Mathf.RoundToInt(y / 0.24f) % 2) * Mathf.PI;
                    float size = (0.75f + 0.6f * (float)rng.Next()) * (1.15f - y / h * 0.4f);
                    var tint = Color.white * (0.75f + 0.5f * (float)rng.Next());
                    weave.Blade(On(y), new Vector3(Mathf.Cos(way), 0, Mathf.Sin(way)), 0.5f + (float)rng.Next() * 0.75f, size, 0.17f + 0.08f * (float)rng.Next(), 5,
                        KelpLow * tint, Color.Lerp(KelpLow, KelpHigh, 0.45f + 0.55f * y / h) * tint, y, (float)rng.Next() * 6);
                }
            }
            return weave.Build("Kelp");
        }

        private static void Stem(Weave weave, Func<float, Vector3> at, float h)
        {
            const int sides = 5;
            int rows = Mathf.CeilToInt(h / 0.5f);
            int first = weave.Count;
            for (int i = 0; i <= rows; i++)
            {
                float y = i / (float)rows * h;
                for (int k = 0; k < sides; k++)
                {
                    float a = k / (float)sides * Mathf.PI * 2;
                    weave.Point(at(y) + new Vector3(Mathf.Cos(a), 0, Mathf.Sin(a)) * Mathf.Lerp(0.032f, 0.01f, y / h), KelpLow * 0.9f, default, new Vector2(y, 0));
                }
            }
            for (int i = 0; i < rows; i++)
                for (int k = 0; k < sides; k++)
                {
                    int a = first + i * sides + k;
                    int b = first + i * sides + (k + 1) % sides;
                    weave.Quad(a, a + sides, b + sides, b);
                }
        }

        /// <summary>Tufts of sea grass over the sand, in one mesh. `many`: how many it tries to place.</summary>
        public static Mesh Grass(Sea reef, double from, double to, int many, Rng rng)
        {
            var weave = new Weave();
            for (int i = 0; i < many; i++)
            {
                double a = rng.Next() * Math.PI * 2;
                double d = from + Math.Sqrt(rng.Next()) * (to - from);
                double x = Math.Cos(a) * d;
                double z = Math.Sin(a) * d;
                if (Sea.Noise(x * 0.14 + 40, z * 0.14) < 0.5 || Maths.Hypot(x - Sea.Grotto.X, z - Sea.Grotto.Z) < Sea.Grotto.R) continue; // (it grows in meadows)
                var foot = Axes.Point(x, reef.HeightAt(x, z) - 0.03, z);
                for (int k = 5 + (int)(rng.Next() * 4); k > 0; k--)
                {
                    float way = (float)rng.Next() * Mathf.PI * 2;
                    var out_ = new Vector3(Mathf.Cos(way), 0, Mathf.Sin(way));
                    weave.Blade(foot + out_ * 0.07f, out_, 0.15f + 0.4f * (float)rng.Next(), 0.35f + 0.55f * (float)rng.Next(), 0.045f, 3, GrassLow, GrassHigh, 0, way);
                }
            }
            return weave.Build("Sea grass");
        }

        /// <summary>An arch of rock over its own middle, along x.</summary>
        public static Mesh Arch(Sea.Arch arch, uint seed)
        {
            var line = new Vector3[41];
            for (int i = 0; i < line.Length; i++)
            {
                float t = Mathf.Lerp(-0.09f, 1.09f, i / (line.Length - 1f)) * Mathf.PI; // (its feet go into the sand)
                line[i] = new Vector3(Mathf.Cos(t), Mathf.Sin(t), 0) * (float)arch.R;
            }
            var weave = new Weave().Tube(line, 20, (along, round) =>
            {
                int at = Mathf.RoundToInt(along * (line.Length - 1));
                var p = line[at] + new Vector3(Mathf.Cos(round), Mathf.Sin(round), Mathf.Sin(round * 2)) * 1.3f;
                float foot = 1 + 0.45f * Mathf.Pow(Mathf.Abs(along * 2 - 1), 4);
                return 1.25f * foot * (1 + 0.22f * Weave.Rough(p * 0.7f, seed) + 0.1f * Weave.Rough(p * 1.9f, seed));
            }, _ => Color.white);
            return weave.Build("Arch");
        }

        /// <summary>The whale's tail, of stone, rising from the sand: a stem that narrows, and two flukes swept back.</summary>
        public static Mesh WhaleTail()
        {
            // A slow S through these places.
            var line = new Vector3[25];
            for (int i = 0; i < line.Length; i++)
            {
                float t = i / (line.Length - 1f);
                line[i] = new Vector3(0.42f * Mathf.Sin(t * Mathf.PI * 2) * (1 - t * 0.3f), Mathf.Lerp(-0.8f, 8.1f, t), 0.25f * Mathf.Sin(t * Mathf.PI) - 0.35f * t * t);
            }
            var weave = new Weave().Tube(line, 18, (along, round) => Mathf.Lerp(1.35f, 0.32f, Mathf.Pow(along, 0.8f)) * (1 + 0.07f * Weave.Rough(new Vector3(Mathf.Cos(round), along * 6, Mathf.Sin(round)) * 1.6f, 3)), _ => Color.white);
            foreach (int side in new[] { -1, 1 })
            {
                const int rows = 16, sides = 14;
                int first = weave.Count;
                for (int i = 0; i <= rows; i++)
                {
                    float u = i / (float)rows;
                    float front = 1.05f - 2.5f * Mathf.Pow(u, 1.5f);
                    float back = -0.65f - 0.95f * Mathf.Pow(u, 1.2f) - 0.25f * Mathf.Sin(u * Mathf.PI);
                    float middle = (front + back) / 2;
                    float deep = Mathf.Max(0.02f, (front - back) / 2);
                    float thick = 0.3f * Mathf.Pow(1 - u, 0.8f) + 0.03f;
                    for (int k = 0; k < sides; k++)
                    {
                        float a = k / (float)sides * Mathf.PI * 2;
                        weave.Point(new Vector3(side * (u * 4.5f - 0.15f), 8 + 1.25f * u * u + Mathf.Sin(a) * thick, -0.3f + middle + Mathf.Cos(a) * deep), Color.white);
                    }
                }
                for (int i = 0; i < rows; i++)
                    for (int k = 0; k < sides; k++)
                    {
                        int a = first + i * sides + k;
                        int b = first + i * sides + (k + 1) % sides;
                        if (side > 0) weave.Quad(a, b, b + sides, a + sides);
                        else weave.Quad(a, a + sides, b + sides, b);
                    }
            }
            return weave.Build("Whale tail");
        }

        /// <summary>The sunken ship's hull, split open on one side, its rim broken. Its length lies along x.</summary>
        public static Mesh Hull() => new ShapeBuilder().Sheet((u, v) =>
        {
            float round = 0.2f + u * (Mathf.PI * 2 - 0.9f);
            float down = Mathf.PI / 2 * (1 + v);
            float ragged = (1 - v) * (0.16f * Mathf.Sin(u * 37) + 0.1f * Mathf.Sin(u * 83 + 1) + 0.25f * Mathf.Cos(round) * Mathf.Cos(round));
            return new Vector3(Mathf.Cos(round) * Mathf.Sin(down) * 6, Mathf.Cos(down) * 2.4f + ragged, Mathf.Sin(round) * Mathf.Sin(down) * 2.1f);
        }, 72, 14, new Vector2(7, 1.6f), true).Build("Hull");

        /// <summary>Its ribs, standing up out of the broken rim, the mast, the yard and planks that fell off.</summary>
        public static Mesh ShipTimber()
        {
            var wood = new ShapeBuilder();
            for (int k = -4; k <= 4; k++)
            {
                float x = k * 1.25f;
                float full = Mathf.Sqrt(1 - x * x / 36) * 1.02f;
                var rib = new Vector3[17];
                var thick = new float[rib.Length];
                float ends = 0.35f + 0.25f * Mathf.Abs(Mathf.Sin(k * 2.3f));
                for (int i = 0; i < rib.Length; i++)
                {
                    float a = Mathf.Lerp(-ends, Mathf.PI + ends * 0.8f, i / (rib.Length - 1f));
                    rib[i] = new Vector3(x, -Mathf.Sin(a) * 2.4f * full, Mathf.Cos(a) * 2.1f * full);
                    thick[i] = 0.1f - 0.03f * Mathf.Abs(i / 8f - 1);
                }
                wood.Round(rib, thick, 7);
            }
            Vector3 Mast(float up) => new Vector3(-1, -1.8f, 0) + Quaternion.Euler(0, 0, 20) * (Vector3.up * up);
            wood.Round(new[] { Mast(0), Mast(4), Mast(8.2f) }, new[] { 0.21f, 0.19f, 0.13f }, 10);
            var yard = Quaternion.Euler(0, 24, 14) * (Vector3.forward * 2.3f);
            wood.Round(new[] { Mast(6.6f) - yard, Mast(6.6f) + yard }, new[] { 0.08f, 0.1f }, 7);
            wood.Box(new Vector3(0, -0.25f, 0), Quaternion.identity, new Vector3(0.22f, 0.22f, 3.9f));
            wood.Box(new Vector3(3, -0.25f, 0), Quaternion.Euler(0, 0, 4), new Vector3(0.22f, 0.22f, 3.4f));
            wood.Box(new Vector3(-3.1f, -0.3f, 0), Quaternion.Euler(0, 3, -3), new Vector3(0.22f, 0.22f, 3.4f));
            var rng = new Rng(77);
            for (int i = 0; i < 7; i++) // (on the sand, on the side that is open)
                wood.Box(new Vector3((float)rng.Next() * 9 - 4.5f, -1.05f, -3.1f - (float)rng.Next() * 2), Quaternion.Euler(4, (float)rng.Next() * 180, 6), new Vector3(1.6f + (float)rng.Next(), 0.07f, 0.28f), 0.015f);
            return wood.Build("Ship's timber");
        }

        /// <summary>The grotto's ground cover: little glowing shoots, in one mesh, in the Reef's own place.</summary>
        public static Mesh Shoots(Sea reef, int many, Rng rng)
        {
            var weave = new Weave();
            for (int i = 0; i < many; i++)
            {
                double a = rng.Next() * Math.PI * 2;
                double d = Math.Sqrt(rng.Next()) * Sea.Grotto.R;
                double x = Sea.Grotto.X + Math.Cos(a) * d;
                double z = Sea.Grotto.Z + Math.Sin(a) * d;
                var foot = Axes.Point(x, reef.HeightAt(x, z) - 0.03, z);
                float tall = 0.2f + 0.25f * (float)rng.Next();
                float wide = 0.04f + 0.05f * (float)rng.Next();
                var lean = new Vector3((float)rng.Next() - 0.5f, 0, (float)rng.Next() - 0.5f) * tall * 0.7f;
                var tint = Color.Lerp(new Color(1, 0.35f, 0.75f), new Color(0.6f, 0.45f, 1), (float)rng.Next()) * (0.6f + 0.8f * (float)rng.Next());
                float time = (float)rng.Next() * 6;
                int first = weave.Count;
                for (int k = 0; k < 5; k++) weave.Point(foot + new Vector3(Mathf.Cos(k * 1.2566f), 0, Mathf.Sin(k * 1.2566f)) * wide, tint * 0.25f, default, new Vector2(0, time));
                int tip = weave.Point(foot + lean + Vector3.up * tall, tint, default, new Vector2(tall, time));
                for (int k = 0; k < 5; k++) weave.Triangle(first + k, tip, first + (k + 1) % 5);
            }
            return weave.Build("Shoots");
        }

        /// <summary>A coral fan: branches that fork and fork again, flat, about 1.4 m high. Two-sided.</summary>
        public static Mesh Fan(uint seed)
        {
            var weave = new Weave();
            var rng = new Rng(seed);
            void Branch(Vector3 from, float angle, float length, int left)
            {
                if (left == 0) return;
                var to = from + new Vector3(Mathf.Sin(angle), Mathf.Cos(angle), 0.06f * ((float)rng.Next() - 0.5f)) * length;
                var side = new Vector3(Mathf.Cos(angle), -Mathf.Sin(angle), 0);
                float thick = 0.0055f * left;
                var low = Color.Lerp(Shade(0xffa0ec), Shade(0x8a2f86), left / 7f);
                var high = Color.Lerp(Shade(0xffa0ec), Shade(0x8a2f86), (left - 1) / 7f);
                int first = weave.Count;
                weave.Point(from - side * thick, low, default, new Vector2(from.y, 0));
                weave.Point(from + side * thick, low, default, new Vector2(from.y, 0));
                weave.Point(to + side * thick * 0.8f, high, default, new Vector2(to.y, 0));
                weave.Point(to - side * thick * 0.8f, high, default, new Vector2(to.y, 0));
                weave.Quad(first, first + 3, first + 2, first + 1);
                float fork = 0.27f + 0.16f * (float)rng.Next();
                Branch(to, angle - fork, length * (0.74f + 0.12f * (float)rng.Next()), left - 1);
                Branch(to, angle + fork, length * (0.74f + 0.12f * (float)rng.Next()), left - 1);
            }
            Branch(Vector3.zero, 0, 0.31f, 7);
            return weave.Build("Coral fan");
        }

        /// <summary>A barrel sponge, about 1.2 m high, ribbed and open at the top.</summary>
        public static Mesh Sponge()
        {
            var outline = new[] { (0.5f, 0f), (0.6f, 0.25f), (0.68f, 0.6f), (0.7f, 0.95f), (0.64f, 1.18f), (0.56f, 1.25f), (0.49f, 1.2f), (0.47f, 0.8f), (0.3f, 0.45f), (0f, 0.4f) };
            var weave = new Weave();
            const int sides = 32;
            foreach (var (r, y) in outline)
                for (int k = 0; k < sides; k++)
                {
                    float a = k / (float)sides * Mathf.PI * 2;
                    float ribbed = r * (1 + 0.05f * Mathf.Cos(a * 11));
                    float inside = y < 0.9f && r < 0.5f && y > 0.1f ? 0.25f : 1;
                    weave.Point(new Vector3(Mathf.Cos(a) * ribbed, y, Mathf.Sin(a) * ribbed), Color.white * inside);
                }
            for (int i = 1; i < outline.Length; i++)
                for (int k = 0; k < sides; k++)
                {
                    int low = (i - 1) * sides;
                    int next = (k + 1) % sides;
                    weave.Quad(low + k, low + sides + k, low + sides + next, low + next);
                }
            return weave.Build("Sponge");
        }

        /// <summary>A manta ray, 2 across and its nose to +z: dark above, pale below.</summary>
        public static Mesh Manta()
        {
            const int across = 40, round = 14;
            var weave = new Weave();
            var back = Shade(0x26323f);
            var belly = Shade(0xc9d3d8);
            for (int j = 0; j <= across; j++)
            {
                float u = j / (float)across * 2 - 1;
                float au = Mathf.Abs(u);
                float Bump(float v, float wide) => Mathf.Exp(-(v / wide) * (v / wide));
                float front = 0.52f - 0.74f * Mathf.Pow(au, 1.35f) + 0.07f * Bump(au - 0.13f, 0.05f) - 0.05f * Bump(au, 0.05f) - 0.08f * Mathf.Pow(au, 5);
                float rear = -0.48f + 0.3f * Mathf.Pow(au, 0.8f) - 0.08f * Mathf.Pow(au, 5);
                front = Mathf.Max(front, rear + 0.004f);
                float thick = 0.08f * Mathf.Pow(1 - au, 1.15f) + 0.004f + 0.12f * Bump(u, 0.2f);
                for (int k = 0; k < round; k++)
                {
                    float a = k / (float)round * Mathf.PI * 2;
                    var at = new Vector3(u, thick * Mathf.Sin(a) * (0.62f + 0.38f * Mathf.Cos(a)), rear + (front - rear) * (0.5f + 0.5f * Mathf.Cos(a)));
                    bool mark = at.y > 0 && Mathf.Abs(au - 0.22f - 0.4f * (0.3f - at.z)) < 0.05f && at.z > 0; // the pale bands on its shoulders
                    weave.Point(at, Mathf.Sin(a) < -0.1f ? belly : mark ? Color.Lerp(back, belly, 0.5f) : back);
                }
            }
            for (int j = 0; j < across; j++)
                for (int k = 0; k < round; k++)
                {
                    int next = (k + 1) % round;
                    weave.Quad(j * round + k, j * round + next, (j + 1) * round + next, (j + 1) * round + k);
                }
            // Its tail, a whip.
            int first = weave.Count;
            for (int i = 0; i <= 6; i++) for (int k = 0; k < 3; k++) weave.Point(new Vector3(Mathf.Cos(k * 2.094f) * 0.014f * (1 - i / 7f), Mathf.Sin(k * 2.094f) * 0.014f * (1 - i / 7f), -0.42f - i * 0.13f), back);
            for (int i = 0; i < 6; i++) for (int k = 0; k < 3; k++) weave.Quad(first + i * 3 + k, first + i * 3 + (k + 1) % 3, first + i * 3 + 3 + (k + 1) % 3, first + i * 3 + 3 + k);
            return weave.Build("Manta");
        }

        /// <summary>A small fish about 1 long, its nose to +z: five rings and a forked tail.</summary>
        public static Mesh Fish()
        {
            var weave = new Weave();
            var rings = new[] { (0.5f, 0.01f, 0.01f), (0.3f, 0.13f, 0.05f), (0.05f, 0.17f, 0.065f), (-0.22f, 0.09f, 0.03f), (-0.34f, 0.035f, 0.012f) };
            foreach (var (z, high, wide) in rings)
                for (int k = 0; k < 8; k++)
                {
                    float a = k / 8f * Mathf.PI * 2;
                    weave.Point(new Vector3(Mathf.Cos(a) * wide, Mathf.Sin(a) * high, z), Color.white * Mathf.Lerp(1.25f, 0.45f, Mathf.Sin(a) * 0.5f + 0.5f)); // (silver below, dark above: as real ones)
                }
            for (int i = 1; i < rings.Length; i++)
                for (int k = 0; k < 8; k++)
                {
                    int next = (k + 1) % 8;
                    int front = (i - 1) * 8;
                    weave.Quad(front + k, front + next, front + 8 + next, front + 8 + k);
                }
            foreach (int side in new[] { 0, 1 }) // (the tail, from both sides)
            {
                int t = weave.Point(new Vector3(0, 0, -0.33f), Color.white);
                weave.Point(new Vector3(0, 0.2f, -0.56f), Color.white * 0.8f);
                weave.Point(new Vector3(0, 0, -0.47f), Color.white * 0.8f);
                weave.Point(new Vector3(0, -0.2f, -0.56f), Color.white * 0.8f);
                if (side == 0) { weave.Triangle(t, t + 1, t + 2); weave.Triangle(t, t + 2, t + 3); }
                else { weave.Triangle(t, t + 2, t + 1); weave.Triangle(t, t + 3, t + 2); }
            }
            return weave.Build("Fish");
        }

        /// <summary>A cone of light from the surface down, `low` wide at its foot and `high` at its top; round it and up it for LightShaft.shader.</summary>
        public static Mesh Shaft(float high, float low, float tall)
        {
            var weave = new Weave();
            const int sides = 32;
            for (int k = 0; k <= sides; k++)
            {
                float a = k / (float)sides * Mathf.PI * 2;
                var way = new Vector3(Mathf.Cos(a), 0, Mathf.Sin(a));
                weave.Point(way * low, Color.white, new Vector2(k / (float)sides, 0));
                weave.Point(way * high + Vector3.up * tall, Color.white, new Vector2(k / (float)sides, 1));
            }
            for (int k = 0; k < sides; k++) weave.Quad(k * 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
            return weave.Build("Shaft of light");
        }
    }
}
