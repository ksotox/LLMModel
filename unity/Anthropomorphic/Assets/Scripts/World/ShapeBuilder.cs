using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace Anthropomorphic.Game.World
{
    /// <summary>Puts one mesh together from cut blocks, round things and bent sheets. Pictures lie on it in metres, so they never stretch.</summary>
    public sealed class ShapeBuilder
    {
        private const float Tile = 0.5f; // a picture is 2 m across
        private readonly List<Vector3> points = new List<Vector3>(), normals = new List<Vector3>();
        private readonly List<Vector2> places = new List<Vector2>();
        private readonly List<int> corners = new List<int>();

        /// <summary>A block with its edges taken off: real ones catch the light there.</summary>
        public ShapeBuilder Box(Vector3 middle, Quaternion turn, Vector3 size, float bevel = 0.03f)
        {
            var half = size / 2;
            bevel = Mathf.Min(bevel, Mathf.Min(half.x, half.y, half.z) * 0.6f);
            int first = points.Count;
            // Each corner is three points, one for each face that meets there. A corner's bits say which side of the middle it is on.
            for (int corner = 0; corner < 8; corner++)
                for (int axis = 0; axis < 3; axis++)
                {
                    var at = Vector3.zero;
                    for (int k = 0; k < 3; k++) at[k] = Side(corner, k) * (half[k] - (k == axis ? 0 : bevel));
                    Point(middle + turn * at, turn * (Unit(axis) * Side(corner, axis)), new Vector2(at[(axis + 1) % 3], at[(axis + 2) % 3]) * Tile);
                }
            int At(int corner, int axis) => first + corner * 3 + axis;
            for (int a = 0; a < 3; a++)
            {
                int b = (a + 1) % 3;
                int c = (a + 2) % 3;
                for (int side = 0; side < 2; side++)
                {
                    int at = side << a;
                    Quad(At(at, a), At(at | 1 << b, a), At(at | 1 << b | 1 << c, a), At(at | 1 << c, a), turn * (Unit(a) * Side(at, a)));
                }
                for (int edge = 0; edge < 4; edge++)
                {
                    int low = (edge & 1) << b | (edge >> 1) << c;
                    int high = low | 1 << a;
                    Quad(At(low, b), At(high, b), At(high, c), At(low, c), turn * (Unit(b) * Side(low, b) + Unit(c) * Side(low, c)));
                }
            }
            for (int corner = 0; corner < 8; corner++) Triangle(At(corner, 0), At(corner, 1), At(corner, 2), turn * new Vector3(Side(corner, 0), Side(corner, 1), Side(corner, 2)));
            return this;
        }

        /// <summary>Something round along a line, `radius` thick at each of its points: a trunk, a pillar, a pole, a mushroom's cap.</summary>
        public ShapeBuilder Round(Vector3[] line, float[] radius, int sides, bool closed = true)
        {
            int rings = line.Length;
            float around = Mathf.Max(1, Mathf.Round(Mathf.Max(radius) * Mathf.PI * 2 * Tile * 2) / 2);
            var along = Along(line, 0);
            var across = Vector3.Cross(along, Mathf.Abs(along.y) < 0.9f ? Vector3.up : Vector3.right).normalized;
            int first = points.Count;
            float length = 0;
            for (int i = 0; i < rings; i++)
            {
                // The frame is carried along the line, so a bent trunk doesn't twist.
                along = Along(line, i);
                across = Vector3.ProjectOnPlane(across, along).normalized;
                var third = Vector3.Cross(along, across);
                if (i > 0) length += (line[i] - line[i - 1]).magnitude;
                int before = Mathf.Max(0, i - 1);
                int after = Mathf.Min(rings - 1, i + 1);
                float slope = (radius[after] - radius[before]) / Mathf.Max(1e-4f, (line[after] - line[before]).magnitude);
                for (int k = 0; k <= sides; k++)
                {
                    float a = k / (float)sides * Mathf.PI * 2;
                    var outward = across * Mathf.Cos(a) + third * Mathf.Sin(a);
                    Point(line[i] + outward * radius[i], (outward - along * slope).normalized, new Vector2(k / (float)sides * around, length * Tile));
                }
            }
            for (int i = 1; i < rings; i++)
                for (int k = 0; k < sides; k++)
                {
                    int at = first + (i - 1) * (sides + 1) + k;
                    Quad(at, at + 1, at + sides + 2, at + sides + 1, normals[at] + normals[at + 1] + normals[at + sides + 1] + normals[at + sides + 2]);
                }
            if (!closed) return this;
            Cap(line[0], -Along(line, 0), first, sides, radius[0]);
            Cap(line[rings - 1], Along(line, rings - 1), first + (rings - 1) * (sides + 1), sides, radius[rings - 1]);
            return this;
        }

        /// <summary>A bent sheet: `at` says where each place on it is, both from 0 to 1. `both`: seen from behind too (a material that shows one side).</summary>
        public ShapeBuilder Sheet(Func<float, float, Vector3> at, int long_, int wide, Vector2 picture, bool both = false)
        {
            for (int face = 0; face < (both ? 2 : 1); face++)
            {
                float side = face == 0 ? 1 : -1;
                int first = points.Count;
                for (int i = 0; i <= long_; i++)
                    for (int j = 0; j <= wide; j++)
                    {
                        float u = i / (float)long_;
                        float v = j / (float)wide;
                        const float e = 0.01f;
                        var du = at(Mathf.Min(1, u + e), v) - at(Mathf.Max(0, u - e), v);
                        var dv = at(u, Mathf.Min(1, v + e)) - at(u, Mathf.Max(0, v - e));
                        var normal = Vector3.Cross(du, dv);
                        Point(at(u, v), (normal.sqrMagnitude > 1e-12f ? normal.normalized : Vector3.up) * side, Vector2.Scale(new Vector2(u, v), picture));
                    }
                for (int i = 0; i < long_; i++)
                    for (int j = 0; j < wide; j++)
                    {
                        int k = first + i * (wide + 1) + j;
                        Quad(k, k + 1, k + wide + 2, k + wide + 1, normals[k] + normals[k + 1] + normals[k + wide + 1] + normals[k + wide + 2]);
                    }
            }
            return this;
        }

        /// <summary>
        /// An outline (distance from the middle, height) turned once round the middle, each of its bands with sharp edges: walls, steps, rims.
        /// Going up an outline its outside shows; `inside`: seen from the middle instead. `picture`: how often its picture goes round and
        /// along (else it lies in metres). `faceted`: flat sides, for an outline of few.
        /// </summary>
        public ShapeBuilder Turned(Vector2[] outline, int sides, bool inside, Vector2? picture = null, bool faceted = false, float start = 0)
        {
            float whole = 0;
            for (int i = 1; i < outline.Length; i++) whole += (outline[i] - outline[i - 1]).magnitude;
            float so = 0;
            for (int i = 1; i < outline.Length; i++)
            {
                var low = outline[i - 1];
                var high = outline[i];
                float length = (high - low).magnitude;
                var out_ = new Vector2(high.y - low.y, low.x - high.x) * ((inside ? -1 : 1) / length);
                float around = picture?.x ?? Mathf.Max(1, Mathf.Round(Mathf.Max(low.x, high.x) * Mathf.PI * 2 * Tile));
                float from = picture != null ? so / whole * picture.Value.y : so * Tile;
                float to = picture != null ? (so + length) / whole * picture.Value.y : (so + length) * Tile;
                for (int k = 0; k < sides; k++)
                {
                    int first = points.Count;
                    for (int end = 0; end < 2; end++)
                    {
                        float a = start + (k + end) / (float)sides * Mathf.PI * 2;
                        float lit = faceted ? start + (k + 0.5f) / sides * Mathf.PI * 2 : a;
                        var normal = new Vector3(Mathf.Cos(lit) * out_.x, out_.y, Mathf.Sin(lit) * out_.x);
                        Point(new Vector3(Mathf.Cos(a) * low.x, low.y, Mathf.Sin(a) * low.x), normal, new Vector2((k + end) / (float)sides * around, from));
                        Point(new Vector3(Mathf.Cos(a) * high.x, high.y, Mathf.Sin(a) * high.x), normal, new Vector2((k + end) / (float)sides * around, to));
                    }
                    Quad(first, first + 1, first + 3, first + 2, normals[first] + normals[first + 2]);
                }
                so += length;
            }
            return this;
        }

        /// <summary>A flat floor from `inner` to `outer`, seen from above; its picture lies in metres.</summary>
        public ShapeBuilder Floor(float inner, float outer, float y, int sides, float start = 0)
        {
            int first = points.Count;
            for (int k = 0; k <= sides; k++)
            {
                float a = start + k / (float)sides * Mathf.PI * 2;
                foreach (float r in new[] { inner, outer }) Point(new Vector3(Mathf.Cos(a) * r, y, Mathf.Sin(a) * r), Vector3.up, new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * (r * Tile));
            }
            for (int k = 0; k < sides; k++) Quad(first + k * 2, first + k * 2 + 1, first + k * 2 + 3, first + k * 2 + 2, Vector3.up);
            return this;
        }

        public Mesh Build(string name)
        {
            var mesh = new Mesh { name = name, indexFormat = points.Count > 65000 ? IndexFormat.UInt32 : IndexFormat.UInt16 };
            mesh.SetVertices(points);
            mesh.SetNormals(normals);
            mesh.SetUVs(0, places);
            mesh.SetTriangles(corners, 0);
            mesh.RecalculateBounds();
            mesh.RecalculateTangents();
            mesh.UploadMeshData(true);
            return mesh;
        }

        private static float Side(int corner, int axis) => (corner >> axis & 1) * 2 - 1;

        private static Vector3 Unit(int axis) => new Vector3(axis == 0 ? 1 : 0, axis == 1 ? 1 : 0, axis == 2 ? 1 : 0);

        private static Vector3 Along(Vector3[] line, int i) => (line[Mathf.Min(line.Length - 1, i + 1)] - line[Mathf.Max(0, i - 1)]).normalized;

        private void Point(Vector3 at, Vector3 normal, Vector2 place)
        {
            points.Add(at);
            normals.Add(normal);
            places.Add(place);
        }

        private void Cap(Vector3 middle, Vector3 outward, int ring, int sides, float radius)
        {
            if (radius < 1e-3f) return;
            int first = points.Count;
            var across = (points[ring] - middle).normalized;
            var third = Vector3.Cross(outward, across);
            Point(middle, outward, Vector2.zero);
            for (int k = 0; k <= sides; k++)
            {
                var at = points[ring + k];
                Point(at, outward, new Vector2(Vector3.Dot(at - middle, across), Vector3.Dot(at - middle, third)) * Tile);
            }
            for (int k = 1; k <= sides; k++) Triangle(first, first + k, first + k + 1, outward);
        }

        private void Quad(int a, int b, int c, int d, Vector3 outward)
        {
            Triangle(a, b, c, outward);
            Triangle(a, c, d, outward);
        }

        /// <summary>The corners in the order that shows this side.</summary>
        private void Triangle(int a, int b, int c, Vector3 outward)
        {
            bool shown = Vector3.Dot(Vector3.Cross(points[b] - points[a], points[c] - points[a]), outward) >= 0;
            corners.Add(a);
            corners.Add(shown ? b : c);
            corners.Add(shown ? c : b);
        }
    }
}
