using System;
using System.Collections.Generic;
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
        private static readonly int LandHeights = Shader.PropertyToID("_LandHeights"), CoverId = Shader.PropertyToID("_LandCover"), LandSize = Shader.PropertyToID("_LandSize");
        private readonly Land land;
        private readonly GameAssets assets;
        private readonly Transform root;
        private readonly Texture2D heights;
        private readonly LandCover cover;
        private readonly Mesh[,] tiles = new Mesh[Tiles, Tiles];
        private readonly List<GameObject> waters = new List<GameObject>();

        public GroundView(Land land, GameAssets assets, Transform parent)
        {
            this.land = land;
            this.assets = assets;
            int points = land.World.Ground.Points;
            heights = new Texture2D(points, points, TextureFormat.RFloat, false, true) { name = "Land heights", filterMode = FilterMode.Point, wrapMode = TextureWrapMode.Clamp };
            cover = new LandCover(land);
            Shader.SetGlobalTexture(LandHeights, heights);
            Shader.SetGlobalTexture(CoverId, cover.Texture);

            root = new GameObject("Ground").transform;
            root.SetParent(parent, false);
            for (int i = 0; i < Tiles; i++)
                for (int j = 0; j < Tiles; j++)
                {
                    tiles[i, j] = new Mesh { name = $"Ground {i} {j}" };
                    Shape(i, j);
                    Add(tiles[i, j], assets.Ground, root, ShadowCastingMode.On);
                }
            SendHeights();
            FillWaters();
        }

        public void Dispose()
        {
            UnityEngine.Object.Destroy(heights);
            cover.Dispose();
            foreach (var tile in tiles) UnityEngine.Object.Destroy(tile);
        }

        /// <summary>After the land took an edit: draws again what is different.</summary>
        public void Apply(WorldChanges changes)
        {
            if (changes.Ground is { } patch)
            {
                // (One point further: the slopes beside it changed too.)
                int squares = land.World.Ground.Points - 1;
                for (int i = 0; i < Tiles; i++)
                    for (int j = 0; j < Tiles; j++)
                        if (patch.I - 1 <= squares * (i + 1) / Tiles && patch.I + patch.Width >= squares * i / Tiles && patch.J - 1 <= squares * (j + 1) / Tiles && patch.J + patch.Depth >= squares * j / Tiles) Shape(i, j);
                SendHeights();
            }
            if (changes.Waters != null) FillWaters();
            if (changes.Waters != null || changes.Paths != null || changes.Props != null) cover.Paint(null);
            else if (Touched(changes) is { } box) cover.Paint(box);
        }

        /// <summary>The land whose cover a change can reach.</summary>
        private Rect? Touched(WorldChanges changes)
        {
            const double Crown = 10; // metres round the largest tree
            double x0 = double.PositiveInfinity, z0 = x0, x1 = double.NegativeInfinity, z1 = x1;
            void Reach(double x, double z, double by)
            {
                (x0, z0, x1, z1) = (Math.Min(x0, x - by), Math.Min(z0, z - by), Math.Max(x1, x + by), Math.Max(z1, z + by));
            }
            var (gone, came) = (changes.Nature.Gone, changes.Nature.Came);
            foreach (var pieces in new[] { gone.Trees, came.Trees, gone.Rocks, came.Rocks })
                foreach (var piece in pieces) Reach(piece.X, piece.Z, Crown);
            if (changes.Ground is { } patch)
            {
                double step = land.World.Ground.Size / (land.World.Ground.Points - 1);
                double half = land.World.Ground.Size / 2;
                Reach(patch.I * step - half, patch.J * step - half, step);
                Reach((patch.I + patch.Width) * step - half, (patch.J + patch.Depth) * step - half, step);
            }
            return x0 > x1 ? (Rect?)null : Rect.MinMaxRect((float)x0, (float)z0, (float)x1, (float)z1);
        }

        private void SendHeights()
        {
            heights.SetPixelData(land.Heights, 0);
            heights.Apply(false, false);
        }

        private void FillWaters()
        {
            foreach (var old in waters)
            {
                UnityEngine.Object.Destroy(old.GetComponent<MeshFilter>().sharedMesh);
                UnityEngine.Object.Destroy(old);
            }
            waters.Clear();
            var ground = land.World.Ground;
            double level = land.World.Waters.Length > 0 ? land.World.Waters[0].Level : -1000;
            Shader.SetGlobalVector(LandSize, new Vector4((float)ground.Size, ground.Points, (float)(ground.Size / (ground.Points - 1)), (float)level));
            foreach (var water in land.World.Waters) waters.Add(AddWater(water, assets.Water, root));
        }

        private void Shape(int column, int row)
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
            var mesh = tiles[column, row];
            mesh.vertices = points;
            mesh.normals = normals;
            mesh.triangles = triangles;
            mesh.RecalculateBounds();
        }

        /// <summary>A sheet at the water's level, wide enough for its real shore: the ground hides what is beyond it.</summary>
        private static GameObject AddWater(Water water, Material material, Transform root)
        {
            float reach = (float)(water.Radius * 1.5 + 1);
            var mesh = new Mesh
            {
                name = $"Water {water.Id}",
                vertices = new[] { new Vector3(-reach, 0, -reach), new Vector3(-reach, 0, reach), new Vector3(reach, 0, reach), new Vector3(reach, 0, -reach) },
                triangles = new[] { 0, 1, 2, 0, 2, 3 },
            };
            var sheet = Add(mesh, material, root, ShadowCastingMode.Off);
            sheet.position = Axes.Point(water.X, water.Level, water.Z);
            return sheet.gameObject;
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
    }
}
