using System;
using System.Collections.Generic;
using Anthropomorphic.Rules;
using UnityEngine;
using UnityEngine.Rendering;

namespace Anthropomorphic.Game.Reef
{
    /// <summary>
    /// Puts one mesh of grown and weathered things together: tubes, stones, blades. Each point has a colour (an amount of light) and how it
    /// sways (metres above its foot, and its own time), for Reef.shader.
    /// </summary>
    public sealed class Weave
    {
        private readonly List<Vector3> points = new List<Vector3>();
        private readonly List<Vector2> places = new List<Vector2>(), sways = new List<Vector2>();
        private readonly List<Color> colours = new List<Color>();
        private readonly List<int> corners = new List<int>();

        public int Count => points.Count;

        public int Point(Vector3 at, Color colour, Vector2 place = default, Vector2 sway = default)
        {
            points.Add(at);
            colours.Add(colour);
            places.Add(place);
            sways.Add(sway);
            return points.Count - 1;
        }

        /// <summary>Seen from the side it goes round clockwise on.</summary>
        public void Triangle(int a, int b, int c)
        {
            corners.Add(a);
            corners.Add(b);
            corners.Add(c);
        }

        public void Quad(int a, int b, int c, int d)
        {
            Triangle(a, b, c);
            Triangle(a, c, d);
        }

        /// <summary>
        /// Round along a line: `radius` says how thick it is at a share of the way, towards an angle. Its ends close to a point when that is 0.
        /// `picture`: how often a picture goes round and along.
        /// </summary>
        public Weave Tube(Vector3[] line, int sides, Func<float, float, float> radius, Func<Vector3, Color> colour, Vector2 picture = default)
        {
            int first = Count;
            var across = Vector3.zero;
            for (int i = 0; i < line.Length; i++)
            {
                var along = (line[Mathf.Min(line.Length - 1, i + 1)] - line[Mathf.Max(0, i - 1)]).normalized;
                if (i == 0) across = Vector3.Cross(along, Mathf.Abs(along.y) < 0.9f ? Vector3.up : Vector3.right);
                across = Vector3.ProjectOnPlane(across, along).normalized;
                var third = Vector3.Cross(along, across);
                float share = i / (float)(line.Length - 1);
                for (int k = 0; k < sides; k++)
                {
                    float a = k / (float)sides * Mathf.PI * 2;
                    var at = line[i] + (across * Mathf.Cos(a) + third * Mathf.Sin(a)) * radius(share, a);
                    Point(at, colour(at), new Vector2(k / (float)sides * picture.x, share * picture.y));
                }
            }
            for (int i = 1; i < line.Length; i++)
                for (int k = 0; k < sides; k++)
                {
                    int next = (k + 1) % sides;
                    int low = first + (i - 1) * sides;
                    Quad(low + k, low + next, low + sides + next, low + sides + k);
                }
            return this;
        }

        /// <summary>A stone: a ball cut by planes, as rock breaks, and roughened. About `radius` from its middle to its sides.</summary>
        public Weave Stone(Vector3 middle, float radius, uint seed, int rows, Color colour)
        {
            var rng = new Rng(seed);
            float Any() => (float)rng.Next();
            var cuts = new Vector4[14];
            for (int i = 0; i < cuts.Length; i++)
            {
                float up = Any() * 2 - 1;
                float round = Any() * Mathf.PI * 2;
                float flat = Mathf.Sqrt(1 - up * up);
                cuts[i] = new Vector4(flat * Mathf.Cos(round), up, flat * Mathf.Sin(round), 0.66f + Any() * 0.3f);
            }
            int first = Count;
            int sides = rows * 2;
            for (int i = 0; i <= rows; i++)
                for (int k = 0; k < (i == 0 || i == rows ? 1 : sides); k++)
                {
                    float a = i / (float)rows * Mathf.PI;
                    float b = (k + (i & 1) * 0.5f) / sides * Mathf.PI * 2;
                    var way = new Vector3(Mathf.Sin(a) * Mathf.Cos(b), Mathf.Cos(a), Mathf.Sin(a) * Mathf.Sin(b));
                    float far = 1.12f;
                    foreach (var cut in cuts)
                    {
                        float towards = way.x * cut.x + way.y * cut.y + way.z * cut.z;
                        if (towards > 0.05f) far = Mathf.Min(far, cut.w / towards);
                    }
                    var at = way * far;
                    at *= 1 + 0.05f * Rough(at * 3.1f, seed) + 0.025f * Rough(at * 7.7f, seed);
                    Point(middle + at * radius, colour);
                }
            int Row(int i) => i == 0 ? first : first + 1 + (i - 1) * sides;
            for (int k = 0; k < sides; k++)
            {
                int next = (k + 1) % sides;
                Triangle(first, Row(1) + next, Row(1) + k);
                Triangle(Row(rows), Row(rows - 1) + k, Row(rows - 1) + next);
                for (int i = 1; i < rows - 1; i++)
                {
                    // (Every other row is turned by half a step.)
                    if ((i & 1) == 1)
                    {
                        Triangle(Row(i) + k, Row(i) + next, Row(i + 1) + next);
                        Triangle(Row(i) + k, Row(i + 1) + next, Row(i + 1) + k);
                    }
                    else
                    {
                        Triangle(Row(i) + k, Row(i) + next, Row(i + 1) + k);
                        Triangle(Row(i) + next, Row(i + 1) + next, Row(i + 1) + k);
                    }
                }
            }
            return this;
        }

        /// <summary>-1 to 1, changing softly over about a unit, in space.</summary>
        public static float Rough(Vector3 p, uint seed)
        {
            float s = seed * 1.37f % 50;
            return (float)(Rules.World.Reef.Noise(p.x + s, p.z + p.y * 0.61) + Rules.World.Reef.Noise(p.y + s + 9, p.x * 0.53 - p.z)) - 1;
        }

        /// <summary>
        /// A leaf from `foot`, `size` metres long: it leans out towards `out_`, further the nearer its tip, and its edges are wavy. `height`: of
        /// its foot above the plant's. Two-sided.
        /// </summary>
        public Weave Blade(Vector3 foot, Vector3 out_, float lean, float size, float width, int steps, Color low, Color high, float height, float time)
        {
            var side = Vector3.Cross(Vector3.up, out_).normalized;
            var at = foot;
            int first = Count;
            for (int i = 0; i <= steps; i++)
            {
                float t = i / (float)steps;
                float angle = lean * (0.55f + 0.75f * t);
                var along = Vector3.up * Mathf.Cos(angle) + out_ * Mathf.Sin(angle);
                var face = Vector3.Cross(side, along);
                float half = width * 0.5f * Mathf.Sqrt(Mathf.Max(0, Mathf.Sin(Mathf.PI * (0.06f + 0.94f * Mathf.Pow(t, 0.75f))))) + 0.002f;
                float wave = Mathf.Sin(t * 13 + time) * width * 0.22f * t;
                var colour = Color.Lerp(low, high, t);
                var sway = new Vector2(height + t * size, time);
                Point(at - side * half + face * wave, colour, new Vector2(0, t), sway);
                Point(at + side * half - face * wave, colour, new Vector2(1, t), sway);
                at += along * (size / steps);
            }
            for (int i = 0; i < steps; i++) Quad(first + i * 2, first + i * 2 + 1, first + i * 2 + 3, first + i * 2 + 2);
            return this;
        }

        public Mesh Build(string name)
        {
            var mesh = new Mesh { name = name, indexFormat = points.Count > 65000 ? IndexFormat.UInt32 : IndexFormat.UInt16 };
            mesh.SetVertices(points);
            mesh.SetColors(colours);
            mesh.SetUVs(0, places);
            mesh.SetUVs(1, sways);
            mesh.SetTriangles(corners, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            mesh.UploadMeshData(true);
            return mesh;
        }
    }
}
