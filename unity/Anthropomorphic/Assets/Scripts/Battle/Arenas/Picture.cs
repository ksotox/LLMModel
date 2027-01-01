using System;
using Anthropomorphic.Rules;
using UnityEngine;

namespace Anthropomorphic.Game.Battle.Arenas
{
    /// <summary>A picture painted in code: a stadium's paving, bricks, boards and screens. Colours as on screen; y from the bottom.</summary>
    public sealed class Picture
    {
        public readonly string Name;
        public readonly int Wide, High;
        public readonly Color32[] Pixels;

        private Picture(string name, int wide, int high)
        {
            Name = name;
            Wide = wide;
            High = high;
            Pixels = new Color32[wide * high];
        }

        private static (float r, float g, float b) Parts(int hex) => ((hex >> 16 & 255) / 255f, (hex >> 8 & 255) / 255f, (hex & 255) / 255f);

        private void Fill(int x0, int y0, int w, int h, int hex)
        {
            var (r, g, b) = Parts(hex);
            var colour = new Color32((byte)(r * 255), (byte)(g * 255), (byte)(b * 255), 255);
            for (int y = Math.Max(0, y0); y < Math.Min(High, y0 + h); y++)
                for (int x = x0; x < x0 + w; x++) Pixels[y * Wide + (x % Wide + Wide) % Wide] = colour; // (round the edge: pictures repeat)
        }

        private void Mix(int x, int y, int hex, float share)
        {
            var (r, g, b) = Parts(hex);
            int at = (y % High + High) % High * Wide + (x % Wide + Wide) % Wide;
            var c = Pixels[at];
            byte To(byte from, float to) => (byte)Mathf.Clamp(from + (to * 255 - from) * share, 0, 255);
            Pixels[at] = new Color32(To(c.r, r), To(c.g, g), To(c.b, b), 255);
        }

        /// <summary>Grain: small darker and lighter specks.</summary>
        private void Speckle(Rng rng, int count, float strength)
        {
            for (int i = 0; i < count; i++)
            {
                int hex = rng.Next() < 0.5 ? 0 : 0xffffff;
                float share = (float)rng.Next() * strength;
                int x = (int)(rng.Next() * Wide);
                int y = (int)(rng.Next() * High);
                int side = 1 + (int)(rng.Next() * 3);
                for (int j = 0; j < side; j++) for (int k = 0; k < side; k++) Mix(x + k, y + j, hex, share);
            }
        }

        /// <summary>Courses of blocks (bricks, slabs, paving), every other one shifted; `moss` patches on them.</summary>
        public static Picture Blocks(string name, int stone, int joint, int columns, int rows, int[] others, int moss, uint seed)
        {
            var p = new Picture(name, 512, 512);
            var rng = new Rng(seed);
            p.Fill(0, 0, 512, 512, joint);
            float w = 512f / columns;
            float h = 512f / rows;
            for (int y = 0; y < rows; y++)
                for (int x = 0; x < columns; x++)
                    p.Fill((int)(x * w + y % 2 * w / 2) + 2, (int)(y * h) + 2, (int)w - 3, (int)h - 3, rng.Next() < 0.72 ? stone : others[(int)(rng.Next() * others.Length)]);
            for (int i = 0; i < moss; i++)
            {
                int cx = (int)(rng.Next() * 512);
                int cy = (int)(rng.Next() * 512);
                float radius = 8 + (float)rng.Next() * 34;
                float strongest = 0.2f + (float)rng.Next() * 0.25f;
                for (int y = -(int)radius; y <= radius; y++)
                    for (int x = -(int)radius; x <= radius; x++) p.Mix(cx + x, cy + y, 0x4a683c, strongest * Mathf.Max(0, 1 - Mathf.Sqrt(x * x + y * y) / radius));
            }
            p.Speckle(rng, 5000, 0.12f);
            return p;
        }

        /// <summary>A pitch, mown in stripes.</summary>
        public static Picture Pitch()
        {
            var p = new Picture("Pitch", 512, 512);
            for (int i = 0; i < 8; i++) p.Fill(0, i * 64, 512, 64, i % 2 == 0 ? 0x55a034 : 0x468a2c);
            p.Speckle(new Rng(31), 14000, 0.1f);
            return p;
        }

        /// <summary>A deck of metal plates.</summary>
        public static Picture Plates()
        {
            var p = new Picture("Plates", 512, 512);
            var rng = new Rng(41);
            p.Fill(0, 0, 512, 512, 0x8f97a1);
            for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) p.Fill(x * 128 + 2, y * 128 + 2, 124, 124, rng.Next() < 0.3 ? 0x98a0aa : 0xaab1ba);
            p.Speckle(rng, 6000, 0.08f);
            return p;
        }

        /// <summary>Lit boards along a wall.</summary>
        public static Picture Boards()
        {
            var p = new Picture("Boards", 1024, 64);
            var colours = new[] { 0xe0609e, 0x4a8cf0, 0x7cf2f2, 0xf4f6fa, 0xe8c64a };
            p.Fill(0, 0, 1024, 64, 0x141a22);
            for (int i = 0; i < 16; i++) p.Fill(i * 64 + 6, 14, 52, 36, colours[i % colours.Length]);
            return p;
        }

        /// <summary>A strip of pink light, in panels.</summary>
        public static Picture Strip()
        {
            var p = new Picture("Strip", 64, 128);
            for (int y = 0; y < 128; y++)
            {
                p.Fill(0, y, 64, 1, 0x5f2c56);
                for (int x = 5; x < 64; x++) p.Mix(x, y, 0xe0609e, 1 - Math.Abs(y / 63.5f - 1));
                for (int x = 0; x < 5; x++) p.Mix(x, y, 0x140a1e, 0.55f);
            }
            return p;
        }

        /// <summary>The big screen: a side's colour on each half, VS between them.</summary>
        public static Picture Screen()
        {
            const int w = 512, h = 256;
            var p = new Picture("Screen", w, h);
            var v = new[] { (178f, 176f), (205f, 84f), (232f, 176f) };
            var s = new[] { (318f, 160f), (300f, 177f), (274f, 176f), (262f, 158f), (270f, 139f), (292f, 130f), (314f, 119f), (321f, 101f), (308f, 85f), (280f, 83f), (260f, 99f) };
            for (int y = 0; y < h; y++)
                for (int x = 0; x < w; x++)
                {
                    float across = x - Mathf.Lerp(0.44f * w, 0.56f * w, y / (float)h);
                    p.Pixels[y * w + x] = new Color32(0, 0, 0, 255);
                    p.Mix(x, y, across < 0 ? 0xc23a32 : 0x2f5fb0, 1);
                    float near = Mathf.Min(Away(x, y, v), Away(x, y, s));
                    p.Mix(x, y, 0xf4f6fa, Mathf.Clamp01(5.5f - Mathf.Abs(across)) * Mathf.Clamp01((near - 16) / 4));
                    p.Mix(x, y, 0x10141c, Mathf.Clamp01(17 - near));
                    p.Mix(x, y, 0xffffff, Mathf.Clamp01(10 - near));
                }
            return p;
        }

        private static float Away(float x, float y, (float x, float y)[] line)
        {
            float least = float.MaxValue;
            for (int i = 1; i < line.Length; i++)
            {
                float dx = line[i].x - line[i - 1].x;
                float dy = line[i].y - line[i - 1].y;
                float along = Mathf.Clamp01(((x - line[i - 1].x) * dx + (y - line[i - 1].y) * dy) / (dx * dx + dy * dy));
                float ox = x - line[i - 1].x - dx * along;
                float oy = y - line[i - 1].y - dy * along;
                least = Mathf.Min(least, Mathf.Sqrt(ox * ox + oy * oy));
            }
            return least;
        }

        /// <summary>Windows at night, some of them lit.</summary>
        public static Picture Windows()
        {
            var p = new Picture("Windows", 128, 128);
            var rng = new Rng(53);
            p.Fill(0, 0, 128, 128, 0x05070b);
            for (int y = 4; y < 128; y += 8)
                for (int x = 4; x < 128; x += 8)
                    if (rng.Next() >= 0.45) p.Fill(x, y, 4, 4, rng.Next() < 0.8 ? 0xf2d98a : 0x9fd0ff);
            return p;
        }
    }
}
