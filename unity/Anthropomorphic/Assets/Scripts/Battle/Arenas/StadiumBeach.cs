using System;
using Anthropomorphic.Game.World;
using Anthropomorphic.Rules;
using UnityEngine;

namespace Anthropomorphic.Game.Battle.Arenas
{
    /// <summary>
    /// The Tropical Beach: no stadium, but built the same way. An island of pale sand under palms, in a turquoise sea, with a rowing boat, a
    /// pier and buoys. It follows beach() in public/js/battle/stadiums.js, and is lit by the Sanctuary's own sun, evening or moon.
    /// </summary>
    public sealed partial class Stadium
    {
        /// <summary>The sea's level, below the field.</summary>
        public const float Sea = -0.45f;
        private const float SandReach = 80;

        private static double Hash(double x, double y)
        {
            double s = Math.Sin(x * 127.1 + y * 311.7) * 43758.5453;
            return s - Math.Floor(s);
        }

        private static double Bumps(double x, double y)
        {
            double Mixed(double a, double b)
            {
                double i = Math.Floor(a), j = Math.Floor(b);
                double u = Ease(0, 1, a - i), v = Ease(0, 1, b - j);
                return (Hash(i, j) * (1 - u) + Hash(i + 1, j) * u) * (1 - v) + (Hash(i, j + 1) * (1 - u) + Hash(i + 1, j + 1) * u) * v;
            }
            return Mixed(x, y) * 0.5 + Mixed(x * 2.1, y * 2.1) * 0.3 + Mixed(x * 4.3, y * 4.3) * 0.2;
        }

        private static double Ease(double from, double to, double x)
        {
            double t = Math.Min(1, Math.Max(0, (x - from) / (to - from)));
            return t * t * (3 - 2 * t);
        }

        /// <summary>Where the sea meets the sand, by direction. (The same in Beach.hlsl.)</summary>
        public static double ShoreRadius(double angle) => 15.5 + Math.Sin(angle * 3 + 0.6) * 1.6 + Math.Sin(angle * 5 + 2.1) * 0.7;

        /// <summary>The sand's height, in the contract's axes: flat on the field, low dunes round it, sloping into the sea.</summary>
        public static double SandHeight(double x, double z, double field)
        {
            double r = Maths.Hypot(x, z);
            double shore = ShoreRadius(Math.Atan2(z, x));
            double dunes = (Bumps(x * 0.22 + 7, z * 0.22 + 3) - 0.35) * 0.9 * Ease(field + 1, field + 4.5, r) * (1 - Ease(shore - 4, shore - 1, r));
            double slope = r > shore - 4 ? (r - shore + 4) * Sea / 4 : 0;
            return Math.Max(-6, Math.Max(0, dunes) + slope);
        }

        private static Stadium Beach(float field)
        {
            var s = new Stadium { Dust = Light(0xe9dcc0), Look = new ArenaLook { Outdoors = true }, Level = Sea, Floor = (x, z) => SandHeight(x, z, field) };
            var rng = new Rng(131);
            Vector3 OnSand(double angle, double away, double up = 0)
            {
                double x = Math.Cos(angle) * away;
                double z = Math.Sin(angle) * away;
                return Axes.Point(x, SandHeight(x, z, field) + up, z);
            }
            StadiumPart Put(Mesh mesh, Func<GameAssets, Material> of, Vector3 at, Quaternion turn, bool shadow = true)
            {
                var part = new StadiumPart { Mesh = mesh, Of = of, At = at, Turn = turn, Shadow = shadow };
                s.Parts.Add(part);
                return part;
            }

            // (Finer near the field than far out under the sea.)
            Put(new ShapeBuilder().Sheet((u, v) =>
            {
                double a = -u * Math.PI * 2;
                double r = 0.01 + SandReach * (0.25 * v + 0.75 * v * v * v);
                return Axes.Point(Math.Cos(a) * r, SandHeight(Math.Cos(a) * r, Math.Sin(a) * r, field), Math.Sin(a) * r);
            }, 160, 110, Vector2.one).Build("Sand"), a => a.Sand, Vector3.zero, Quaternion.identity);
            Put(new ShapeBuilder().Sheet((u, v) => new Vector3((v - 0.5f) * 2400, 0, (u - 0.5f) * 2400), 1, 1, Vector2.one).Build("Sea"), a => a.Sea, Vector3.up * Sea, Quaternion.identity, false);

            // Palms, most of them on the sun's side, so their shadows fall across the sand.
            double sun = Math.Atan2(-0.42, 0.55);
            var palms = new[] { (-0.25, 8.6, 3.9), (0.35, 9.8, 3.3), (0.9, 10.6, 4.3), (-0.85, 10.8, 3.6), (1.6, 11.6, 3.4), (2.6, 11.2, 4.0), (-1.7, 12.2, 3.7) };
            for (int i = 0; i < palms.Length; i++)
            {
                var (turn, away, tall) = palms[i];
                double a = sun + turn;
                var (trunk, fronds) = Furniture.Palm(tall, a + Math.PI + (rng.Next() - 0.5) * 1.2, (uint)(141 + i));
                Put(trunk, m => m.PalmTrunk, OnSand(a, away), Quaternion.identity);
                Put(fronds, m => m.Frond, OnSand(a, away), Quaternion.identity);
            }
            for (int i = 0; i < 14; i++)
            {
                double a = rng.Next() * Math.PI * 2;
                double away = field + 2 + rng.Next() * 9;
                float radius = 0.25f + (float)rng.Next() * 0.5f;
                var size = new Vector3(1 + (float)rng.Next() * 0.6f, 0.6f + (float)rng.Next() * 0.3f, 1 + (float)rng.Next() * 0.4f) * radius * 0.62f; // (the models are about 3.2 m across)
                s.Parts.Add(new StadiumPart { Nature = i % 2 == 0 ? "Rock_Medium_1" : "Rock_Medium_2", At = OnSand(a, away, -0.05), Turn = Axes.AboutY(rng.Next() * Math.PI), Size = size });
            }

            // Driftwood, and a rowing boat pulled up on the sand.
            var drift = new ShapeBuilder()
                .Round(new[] { new Vector3(0, 0.1f, -1.7f), new Vector3(0.1f, 0.14f, -0.8f), new Vector3(0.02f, 0.13f, 0.2f), new Vector3(-0.14f, 0.2f, 1.1f), new Vector3(-0.1f, 0.36f, 1.7f) }, new[] { 0.19f, 0.16f, 0.15f, 0.11f, 0.05f }, 10)
                .Round(new[] { new Vector3(0.05f, 0.16f, -0.3f), new Vector3(0.38f, 0.4f, 0.1f), new Vector3(0.52f, 0.72f, 0.25f) }, new[] { 0.07f, 0.05f, 0.02f }, 8);
            Put(drift.Build("Driftwood"), m => m.Planks, Axes.Point(5.2, SandHeight(5.2, -9.4, field), -9.4), Axes.AboutY(0.4 + Math.PI / 2));
            var (hull, wood) = Furniture.Boat();
            var beached = Axes.Point(-3.2, SandHeight(-3.2, -11.6, field) + 0.48, -11.6);
            var lying = Axes.AboutX(0.12) * Axes.AboutY(0.5) * Axes.AboutZ(0.06);
            Put(hull, m => m.Paint, beached, lying);
            Put(wood, m => m.Planks, beached, lying);

            // A pier with a lamp at its end, and two buoys.
            double pier = sun + 0.55;
            var outwards = Axes.Point(Math.Cos(pier), 0, Math.Sin(pier));
            var along = Quaternion.LookRotation(outwards);
            Put(Furniture.Pier(13.6f), m => m.Planks, outwards * 13.2f + Vector3.up * 0.32f, along);
            var post = outwards * 26.5f + along * Vector3.right * 0.84f;
            s.Add(new ShapeBuilder().Round(new[] { post + Vector3.up * 0.2f, post + Vector3.up * 2.62f }, new[] { 0.05f, 0.04f }, 8), "Lamp post", Light(0x2a2a2e), smoothness: 0.4f);
            var lamp = post + Vector3.up * 2.75f;
            s.Add(new ShapeBuilder().Box(lamp, along, new Vector3(0.22f, 0.24f, 0.22f), 0.03f), "Lamp", Light(0xffe2a8, 3), finish: Finish.Glowing);
            s.Halos.Add((lamp, 1.1f));
            s.NightLights.Add(lamp);
            foreach (var (a, away) in new[] { (pier - 0.5, 24.0), (pier + 0.65, 30.0) })
            {
                var at = Axes.Point(Math.Cos(a) * away, Sea + 0.12, Math.Sin(a) * away);
                var body = new ShapeBuilder()
                    .Round(new[] { Vector3.down * 0.25f, Vector3.down * 0.2f, Vector3.up * 0.2f, Vector3.up * 0.25f }, new[] { 0.44f, 0.5f, 0.38f, 0.3f }, 20)
                    .Round(new[] { Vector3.up * 0.2f, Vector3.up * 1.3f }, new[] { 0.12f, 0.05f }, 10);
                s.Parts.Add(new StadiumPart { Mesh = body.Build("Buoy"), Tint = Light(0xd8442e), Smoothness = 0.45f, At = at, Floats = true });
                s.Parts.Add(new StadiumPart { Mesh = new ShapeBuilder().Box(Vector3.up * 1.35f, Quaternion.identity, Vector3.one * 0.18f, 0.05f).Build("Buoy's light"), Tint = Light(0xfff1c2, 1.5f), Finish = Finish.Glowing, At = at, Floats = true });
            }
            return s;
        }
    }
}
