using System;
using Anthropomorphic.Rules;
using Anthropomorphic.Rules.World;
using UnityEngine;

namespace Anthropomorphic.Game.World
{
    /// <summary>A map of what covers the land, as a picture: paths, shore, woods, and where nothing grows. It can be painted again where the land changed.</summary>
    public sealed class LandCover : IDisposable
    {
        private const int Size = 1024;
        private readonly Land land;
        private readonly Vector4[] paint = new Vector4[Size * Size]; // x: path, y: shore sand, z: under trees, w: nothing grows (the plaza, under rocks and ruins)
        private readonly float size, texel;
        private int left, right, top, bottom; // what is being painted

        public readonly Texture2D Texture;

        public LandCover(Land land)
        {
            this.land = land;
            size = (float)land.World.Ground.Size;
            texel = size / Size;
            Texture = new Texture2D(Size, Size, TextureFormat.RGBA32, false, true) { name = "Land cover", wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Bilinear };
            Paint(null);
        }

        public void Dispose() => UnityEngine.Object.Destroy(Texture);

        /// <summary>Paints everything, or only the part of the land in `box` (the contract's x and z).</summary>
        public void Paint(Rect? box)
        {
            (left, top, right, bottom) = box is { } b ? (Texel(b.xMin), Texel(b.yMin), Texel(b.xMax), Texel(b.yMax)) : (0, 0, Size - 1, Size - 1);
            int wide = right - left + 1;
            for (int j = top; j <= bottom; j++) Array.Clear(paint, j * Size + left, wide);
            Paths();
            Woods();
            Shores();
            Bare();
            var pixels = new Color32[wide * (bottom - top + 1)];
            for (int j = top, n = 0; j <= bottom; j++)
                for (int i = left; i <= right; i++, n++)
                {
                    var p = paint[j * Size + i];
                    pixels[n] = new Color(p.x, p.y, p.z, p.w);
                }
            Texture.SetPixels32(left, top, wide, bottom - top + 1, pixels);
            Texture.Apply(false, false);
        }

        private int Texel(double v) => Math.Min(Size - 1, Math.Max(0, (int)((v + size / 2) / texel)));

        /// <summary>Every spot being painted within `reach` of a point, with how far it is.</summary>
        private void Around(double x, double z, double reach, Action<int, float> each)
        {
            int i0 = Math.Max(left, (int)((x - reach + size / 2) / texel));
            int i1 = Math.Min(right, (int)((x + reach + size / 2) / texel));
            int j0 = Math.Max(top, (int)((z - reach + size / 2) / texel));
            int j1 = Math.Min(bottom, (int)((z + reach + size / 2) / texel));
            for (int j = j0; j <= j1; j++)
                for (int i = i0; i <= i1; i++)
                {
                    float d = (float)Maths.Hypot((i + 0.5) * texel - size / 2 - x, (j + 0.5) * texel - size / 2 - z);
                    if (d <= reach) each(j * Size + i, d);
                }
        }

        private void Paths()
        {
            float half = (float)land.World.Paths.HalfWidth;
            foreach (var line in land.World.Paths.Lines)
                for (int k = 1; k < line.Points.Length; k++)
                {
                    double ax = line.Points[k - 1][0], az = line.Points[k - 1][1], bx = line.Points[k][0], bz = line.Points[k][1];
                    int dots = Math.Max(1, (int)Math.Ceiling(Maths.Hypot(bx - ax, bz - az) / (texel * 0.5)));
                    for (int n = 0; n <= dots; n++)
                        Around(ax + (bx - ax) * n / dots, az + (bz - az) * n / dots, half + 1.1f, (at, d) => paint[at].x = Mathf.Max(paint[at].x, 1 - Mathf.SmoothStep(0, 1, Mathf.InverseLerp(half * 0.55f, half + 1, d))));
                }
        }

        private void Woods()
        {
            foreach (var tree in land.World.Nature.Trees)
            {
                float reach = (float)(2.2 + 1.6 * tree.Scale);
                Around(tree.X, tree.Z, reach, (at, d) => paint[at].z = Mathf.Max(paint[at].z, 1 - Mathf.SmoothStep(0, 1, Mathf.InverseLerp(0.5f, reach, d))));
            }
        }

        private void Shores()
        {
            foreach (var water in land.World.Waters)
                Around(water.X, water.Z, water.Radius * 1.5 + 4, (at, _) =>
                {
                    double x = (at % Size + 0.5) * texel - size / 2;
                    double z = (at / Size + 0.5) * texel - size / 2;
                    paint[at].y = Mathf.Max(paint[at].y, 1 - Mathf.SmoothStep(0, 1, Mathf.InverseLerp(0.12f, 0.6f, (float)(land.HeightAt(x, z) - water.Level))));
                });
        }

        private void Bare()
        {
            var plaza = land.World.Plaza;
            Around(plaza.X, plaza.Z, plaza.Radius + 1.5, (at, d) =>
            {
                float bare = 1 - Mathf.SmoothStep(0, 1, Mathf.InverseLerp((float)plaza.Radius - 0.6f, (float)plaza.Radius + 0.8f, d));
                paint[at].w = Mathf.Max(paint[at].w, bare);
                paint[at].x = Mathf.Max(paint[at].x, bare);
            });
            foreach (var rock in land.World.Nature.Rocks)
                if (rock.Radius is { } r) Around(rock.X, rock.Z, r, (at, _) => paint[at].w = 1);
            foreach (var prop in land.World.Props)
                if (prop.Radius is { } r && prop.Kind != "tree" && prop.Kind != "pine" && prop.Kind != "palm") Around(prop.X, prop.Z, r, (at, _) => paint[at].w = 1);
        }
    }
}
