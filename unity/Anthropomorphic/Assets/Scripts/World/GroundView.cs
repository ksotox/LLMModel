using System;
using Anthropomorphic.Rules;
using Anthropomorphic.Rules.World;
using UnityEngine;
using UnityEngine.Rendering;

namespace Anthropomorphic.Game.World
{
    /// <summary>The land's shape, the map of what covers it (paths, shore, woods), and the water.</summary>
    public sealed class GroundView : IDisposable
    {
        private const int Tiles = 8; // the ground is cut into 8 × 8 pieces, so what's out of view isn't drawn
        private const int CoverSize = 1024;
        private static readonly int LandHeights = Shader.PropertyToID("_LandHeights"), LandCover = Shader.PropertyToID("_LandCover"), LandSize = Shader.PropertyToID("_LandSize");
        private readonly Texture2D heights, cover;

        public GroundView(Land land, GameAssets assets, Transform parent)
        {
            var ground = land.World.Ground;
            heights = new Texture2D(ground.Points, ground.Points, TextureFormat.RFloat, false, true) { name = "Land heights", filterMode = FilterMode.Point, wrapMode = TextureWrapMode.Clamp };
            heights.SetPixelData(land.Heights, 0);
            heights.Apply(false, true);
            cover = PaintCover(land);
            double level = land.World.Waters.Length > 0 ? land.World.Waters[0].Level : -1000;
            Shader.SetGlobalTexture(LandHeights, heights);
            Shader.SetGlobalTexture(LandCover, cover);
            Shader.SetGlobalVector(LandSize, new Vector4((float)ground.Size, ground.Points, (float)(ground.Size / (ground.Points - 1)), (float)level));

            var root = new GameObject("Ground").transform;
            root.SetParent(parent, false);
            for (int i = 0; i < Tiles; i++)
                for (int j = 0; j < Tiles; j++) AddTile(land, i, j, assets.Ground, root);
            foreach (var water in land.World.Waters) AddWater(water, assets.Water, root);
        }

        public void Dispose()
        {
            UnityEngine.Object.Destroy(heights);
            UnityEngine.Object.Destroy(cover);
        }

        private static void AddTile(Land land, int column, int row, Material material, Transform root)
        {
            int squares = land.World.Ground.Points - 1;
            int i0 = squares * column / Tiles;
            int i1 = squares * (column + 1) / Tiles;
            int j0 = squares * row / Tiles;
            int j1 = squares * (row + 1) / Tiles;
            int wide = i1 - i0 + 1;
            int deep = j1 - j0 + 1;
            double step = land.World.Ground.Size / squares;
            double half = land.World.Ground.Size / 2;
            var points = new Vector3[wide * deep];
            var normals = new Vector3[wide * deep];
            for (int j = 0; j < deep; j++)
                for (int i = 0; i < wide; i++)
                {
                    double x = (i0 + i) * step - half;
                    double z = (j0 + j) * step - half;
                    var n = land.NormalAt(x, z);
                    points[j * wide + i] = Axes.Point(x, land.Heights[(j0 + j) * (squares + 1) + i0 + i], z);
                    normals[j * wide + i] = Axes.Point(n.x, n.y, n.z);
                }
            // Each square is split from (i, j + 1) to (i + 1, j), as the rules walk on it. (Clockwise from above, for Unity.)
            var triangles = new int[(wide - 1) * (deep - 1) * 6];
            int t = 0;
            for (int j = 0; j < deep - 1; j++)
                for (int i = 0; i < wide - 1; i++)
                {
                    int a = j * wide + i;
                    int b = a + 1;
                    int c = a + wide;
                    int d = c + 1;
                    triangles[t++] = a;
                    triangles[t++] = b;
                    triangles[t++] = c;
                    triangles[t++] = b;
                    triangles[t++] = d;
                    triangles[t++] = c;
                }
            var mesh = new Mesh { name = $"Ground {column} {row}", vertices = points, normals = normals, triangles = triangles };
            mesh.RecalculateBounds();
            Add(mesh, material, root, ShadowCastingMode.On);
        }

        /// <summary>A sheet at the water's level, wide enough for its real shore: the ground hides what is beyond it.</summary>
        private static void AddWater(Water water, Material material, Transform root)
        {
            float reach = (float)(water.Radius * 1.5 + 1);
            var mesh = new Mesh
            {
                name = $"Water {water.Id}",
                vertices = new[] { new Vector3(-reach, 0, -reach), new Vector3(-reach, 0, reach), new Vector3(reach, 0, reach), new Vector3(reach, 0, -reach) },
                triangles = new[] { 0, 1, 2, 0, 2, 3 },
            };
            Add(mesh, material, root, ShadowCastingMode.Off).position = Axes.Point(water.X, water.Level, water.Z);
        }

        private static Transform Add(Mesh mesh, Material material, Transform root, ShadowCastingMode shadows)
        {
            var piece = new GameObject(mesh.name);
            piece.transform.SetParent(root, false);
            piece.AddComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = piece.AddComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = shadows;
            return piece.transform;
        }

        /// <summary>Red: path, green: shore sand, blue: under trees, alpha: nothing grows (the plaza, under rocks and ruins).</summary>
        private static Texture2D PaintCover(Land land)
        {
            var world = land.World;
            var paint = new Vector4[CoverSize * CoverSize];
            float size = (float)world.Ground.Size;
            float texel = size / CoverSize;

            // Every spot within `reach` of a point, with how far it is.
            void Around(double x, double z, double reach, Action<int, float> each)
            {
                int i0 = Math.Max(0, (int)((x - reach + size / 2) / texel));
                int i1 = Math.Min(CoverSize - 1, (int)((x + reach + size / 2) / texel));
                int j0 = Math.Max(0, (int)((z - reach + size / 2) / texel));
                int j1 = Math.Min(CoverSize - 1, (int)((z + reach + size / 2) / texel));
                for (int j = j0; j <= j1; j++)
                    for (int i = i0; i <= i1; i++)
                    {
                        float d = (float)Maths.Hypot((i + 0.5) * texel - size / 2 - x, (j + 0.5) * texel - size / 2 - z);
                        if (d <= reach) each(j * CoverSize + i, d);
                    }
            }

            float halfPath = (float)world.Paths.HalfWidth;
            foreach (var line in world.Paths.Lines)
                for (int k = 1; k < line.Points.Length; k++)
                {
                    double ax = line.Points[k - 1][0], az = line.Points[k - 1][1], bx = line.Points[k][0], bz = line.Points[k][1];
                    int dots = Math.Max(1, (int)Math.Ceiling(Maths.Hypot(bx - ax, bz - az) / (texel * 0.5)));
                    for (int n = 0; n <= dots; n++)
                        Around(ax + (bx - ax) * n / dots, az + (bz - az) * n / dots, halfPath + 1.1f, (at, d) => paint[at].x = Mathf.Max(paint[at].x, 1 - Mathf.SmoothStep(halfPath * 0.55f, halfPath + 1, d)));
                }
            foreach (var tree in world.Nature.Trees)
                Around(tree.X, tree.Z, 2.2 + 1.6 * tree.Scale, (at, d) => paint[at].z = Mathf.Max(paint[at].z, 1 - Mathf.SmoothStep(0.5f, (float)(2.2 + 1.6 * tree.Scale), d)));
            foreach (var water in world.Waters)
                Around(water.X, water.Z, water.Radius * 1.5 + 4, (at, _) =>
                {
                    double x = (at % CoverSize + 0.5) * texel - size / 2;
                    double z = (at / CoverSize + 0.5) * texel - size / 2;
                    paint[at].y = Mathf.Max(paint[at].y, 1 - Mathf.SmoothStep(0.12f, 0.6f, (float)(land.HeightAt(x, z) - water.Level)));
                });
            Around(world.Plaza.X, world.Plaza.Z, world.Plaza.Radius + 1.5, (at, d) =>
            {
                float bare = 1 - Mathf.SmoothStep((float)world.Plaza.Radius - 0.6f, (float)world.Plaza.Radius + 0.8f, d);
                paint[at].w = Mathf.Max(paint[at].w, bare);
                paint[at].x = Mathf.Max(paint[at].x, bare);
            });
            foreach (var rock in world.Nature.Rocks)
                if (rock.Radius is { } r) Around(rock.X, rock.Z, r, (at, _) => paint[at].w = 1);
            foreach (var prop in world.Props)
                if (prop.Radius is { } r && prop.Kind != "tree" && prop.Kind != "pine" && prop.Kind != "palm") Around(prop.X, prop.Z, r, (at, _) => paint[at].w = 1);

            var pixels = Array.ConvertAll(paint, p => (Color32)new Color(p.x, p.y, p.z, p.w));
            var texture = new Texture2D(CoverSize, CoverSize, TextureFormat.RGBA32, false, true) { name = "Land cover", wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Bilinear };
            texture.SetPixels32(pixels);
            texture.Apply(false, true);
            return texture;
        }
    }
}
