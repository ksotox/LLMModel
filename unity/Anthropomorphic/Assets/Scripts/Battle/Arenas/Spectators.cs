using System;
using System.Collections.Generic;
using Anthropomorphic.Rules;
using UnityEngine;
using UnityEngine.Rendering;

namespace Anthropomorphic.Game.Battle.Arenas
{
    /// <summary>A stadium's crowd as one mesh: a body in a shirt and a head for each. Crowd.shader makes them jump, each in its own time.</summary>
    public static class Spectators
    {
        private static readonly int[] Shirts = { 0xd84a4a, 0x3f7fd8, 0xe8c64a, 0x58b368, 0xf0f0f0, 0x2c2f3a, 0xe58a3c, 0x9a62c8, 0x4ac0c8, 0xd86a9a };
        private static readonly int[] Skins = { 0xf0c8a4, 0xd9a47c, 0xa9714b, 0x6f4630 };
        private static readonly int[] Hair = { 0x2a1e16, 0x4a3020, 0x7a5230, 0xc9a25a, 0x1a1a1e };

        /// <summary>`rows`: distance from the middle and height of each. `free`: whether the seats at an angle stay empty.</summary>
        public static Mesh Make(List<Vector2> rows, uint seed, float apart, float size, Func<double, bool> free)
        {
            var rng = new Rng(seed);
            var points = new List<Vector3>();
            var normals = new List<Vector3>();
            var colours = new List<Color32>();
            var beats = new List<Vector2>();
            var corners = new List<int>();
            foreach (var row in rows)
            {
                int seats = (int)(Math.PI * 2 * row.x / apart);
                for (int i = 0; i < seats; i++)
                {
                    double a = (i + rng.Next() * 0.3) / seats * Math.PI * 2;
                    if (rng.Next() > 0.86 || free(a)) continue;
                    float tall = size * (0.85f + (float)rng.Next() * 0.35f);
                    var foot = new Vector3((float)Math.Cos(a) * row.x, row.y, (float)Math.Sin(a) * row.x);
                    var turn = Quaternion.AngleAxis(-(float)a * Mathf.Rad2Deg, Vector3.up); // (+x is away from the field)
                    var beat = new Vector2((float)rng.Next() * Mathf.PI * 2, tall * 0.35f);
                    var skin = Hex(Skins[(int)(rng.Next() * Skins.Length)]);
                    void Block(Vector3 middle, Vector3 half, Color32 colour, Color32 top)
                    {
                        for (int side = 0; side < 5; side++) // (nobody sees them from below)
                        {
                            var out_ = side == 0 ? Vector3.right : side == 1 ? Vector3.right * -1 : side == 2 ? Vector3.forward : side == 3 ? Vector3.back : Vector3.up;
                            var right = side < 2 ? Vector3.forward : Vector3.right;
                            var up = side < 4 ? Vector3.up : Vector3.forward;
                            int first = points.Count;
                            for (int k = 0; k < 4; k++)
                            {
                                var at = out_ + right * (k == 1 || k == 2 ? 1 : -1) + up * (k > 1 ? 1 : -1);
                                points.Add(foot + turn * (middle + new Vector3(at.x * half.x, at.y * half.y, at.z * half.z)));
                                normals.Add(turn * out_);
                                colours.Add(side == 4 ? top : colour);
                                beats.Add(beat);
                            }
                            bool shown = Vector3.Dot(Vector3.Cross(right, up), out_) > 0;
                            corners.AddRange(shown ? new[] { first, first + 1, first + 2, first, first + 2, first + 3 } : new[] { first, first + 2, first + 1, first, first + 3, first + 2 });
                        }
                    }
                    var shirt = Hex(Shirts[(int)(rng.Next() * Shirts.Length)]);
                    Block(new Vector3(0, tall * 0.65f, 0), new Vector3(tall * 0.32f, tall * 0.65f, tall * 0.48f), shirt, shirt);
                    Block(new Vector3(0, tall * 1.62f, 0), new Vector3(tall * 0.24f, tall * 0.28f, tall * 0.24f), skin, Hex(Hair[(int)(rng.Next() * Hair.Length)]));
                }
            }
            var mesh = new Mesh { name = "Crowd", indexFormat = IndexFormat.UInt32 };
            mesh.SetVertices(points);
            mesh.SetNormals(normals);
            mesh.SetColors(colours);
            mesh.SetUVs(0, beats);
            mesh.SetTriangles(corners, 0);
            mesh.RecalculateBounds();
            mesh.UploadMeshData(true);
            return mesh;
        }

        private static Color32 Hex(int rgb) => new Color32((byte)(rgb >> 16), (byte)(rgb >> 8 & 255), (byte)(rgb & 255), 255);
    }
}
