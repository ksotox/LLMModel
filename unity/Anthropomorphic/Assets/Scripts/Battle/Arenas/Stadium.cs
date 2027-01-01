using System;
using System.Collections.Generic;
using Anthropomorphic.Game.World;
using Anthropomorphic.Rules;
using UnityEngine;

namespace Anthropomorphic.Game.Battle.Arenas
{
    public enum Finish { Matt, Glowing, Crowd }

    /// <summary>One thing a stadium is made of.</summary>
    public sealed class StadiumPart
    {
        public Mesh Mesh;
        public Picture Picture;
        public Color Tint = Color.white;
        public Finish Finish;
        public float Smoothness = 0.1f;

        /// <summary>How often its picture repeats, on top of how it lies on the shape.</summary>
        public Vector2 Repeat = Vector2.one;

        /// <summary>Instead of a colour and a picture: one of the game's own materials.</summary>
        public Func<GameAssets, Material> Of;

        /// <summary>Instead of a mesh: a plant or rock of the Sanctuary's, by its name.</summary>
        public string Nature;
        public Vector3 At;
        public Quaternion Turn = Quaternion.identity;
        public Vector3 Size = Vector3.one;
        public bool Shadow = true;

        /// <summary>It bobs on the water.</summary>
        public bool Floats;
    }

    /// <summary>The light in a place that isn't the Sanctuary. Colours are amounts of light, not screen colours.</summary>
    public sealed class ArenaLook
    {
        /// <summary>The sky: 0 to 1 towards evening and night.</summary>
        public float Dusk, Night;
        public Color Sun, Above, Below, Haze;
        public Vector3 TowardsSun;
        public float HazeDensity, Mirrored;

        /// <summary>No sky to see: the haze is all there is behind things. Its haze may change from frame to frame.</summary>
        public bool UnderWater;

        /// <summary>Under the Sanctuary's own sky, at its time of day: none of the numbers above count.</summary>
        public bool Outdoors;
    }

    /// <summary>
    /// The stadiums' shapes, round a field of `field` metres, in Unity's axes. They follow the web game's (public/js/battle/stadiums.js), whose
    /// idea and layout come from the fan game PokeBrawl (github.com/xjoje6/PokeBrawl, MIT); nothing of that game itself is used.
    /// </summary>
    public sealed partial class Stadium
    {
        private const int Sides = 96;
        public readonly List<StadiumPart> Parts = new List<StadiumPart>();

        /// <summary>The lamps' halos: where, and how wide.</summary>
        public readonly List<(Vector3 at, float size)> Halos = new List<(Vector3, float)>();
        public ArenaLook Look;

        /// <summary>Lamps that light what is round them when it is dark.</summary>
        public readonly List<Vector3> NightLights = new List<Vector3>();

        /// <summary>The level of the sea round it; null without one.</summary>
        public float? Level;

        /// <summary>The ground's height at a spot (the contract's axes); null where it is flat.</summary>
        public Func<double, double, double> Floor;

        /// <summary>What feet kick up.</summary>
        public Color Dust;

        /// <summary>How loud its crowd is, 0 to 1.</summary>
        public float Crowd;

        public static bool Exists(string arena) => arena == "night" || arena == "floating" || arena == "league" || arena == "beach";

        /// <summary>Null for an arena that is no stadium.</summary>
        public static Stadium Of(string arena, float field) => arena == "night" ? Night(field) : arena == "floating" ? Floating(field) : arena == "league" ? League(field) : arena == "beach" ? Beach(field) : null;

        public static Color Light(int hex, float strength = 1)
        {
            float To(int part) => Mathf.Pow(part / 255f, 2.2f) * strength;
            return new Color(To(hex >> 16 & 255), To(hex >> 8 & 255), To(hex & 255));
        }

        private void Add(ShapeBuilder shape, string name, Color tint, Picture picture = null, Finish finish = Finish.Matt, float smoothness = 0.1f, Vector2? repeat = null) =>
            Parts.Add(new StadiumPart { Mesh = shape.Build(name), Tint = tint, Picture = picture, Finish = finish, Smoothness = smoothness, Repeat = repeat ?? Vector2.one });

        private static Vector2[] Outline(params float[] numbers)
        {
            var line = new Vector2[numbers.Length / 2];
            for (int i = 0; i < line.Length; i++) line[i] = new Vector2(numbers[i * 2], numbers[i * 2 + 1]);
            return line;
        }

        /// <summary>Rows of seats as steps: their outline, and where each row's people are.</summary>
        private static (Vector2[] outline, List<Vector2> seats, Vector2 end) Steps(float radius, float y, int rows, float depth, float rise)
        {
            var line = new List<Vector2> { new Vector2(radius, y) };
            var seats = new List<Vector2>();
            for (int i = 0; i < rows; i++)
            {
                line.Add(new Vector2(radius + i * depth, y + (i + 1) * rise));
                line.Add(new Vector2(radius + (i + 1) * depth, y + (i + 1) * rise));
                seats.Add(new Vector2(radius + (i + 0.55f) * depth, y + (i + 1) * rise));
            }
            return (line.ToArray(), seats, new Vector2(radius + rows * depth, y + rows * rise));
        }

        /// <summary>Free seats for the stairs: `aisles` of them, `wide` of a section each.</summary>
        private static Func<double, bool> Aisles(int aisles, double wide) => angle =>
        {
            double part = angle * aisles / (Math.PI * 2) % 1;
            return Math.Abs(part - 0.5) > 0.5 - wide;
        };

        private void Lamps(IEnumerable<Vector3> spots, float size, float halo)
        {
            var shape = new ShapeBuilder();
            foreach (var at in spots)
            {
                shape.Box(at, Quaternion.identity, new Vector3(size, size * 0.6f, size), 0.02f);
                Halos.Add((at, halo));
            }
            Add(shape, "Lamps", Light(0xf2f6ff, 6), finish: Finish.Glowing);
        }

        private static List<Vector3> Around(int count, float radius, float y, float start = 0)
        {
            var ring = new List<Vector3>();
            for (int i = 0; i < count; i++)
            {
                float a = start + i / (float)count * Mathf.PI * 2;
                ring.Add(new Vector3(Mathf.Cos(a) * radius, y, Mathf.Sin(a) * radius));
            }
            return ring;
        }

        /// <summary>The turn that makes something's back (+z) face the field's middle.</summary>
        private static Quaternion Facing(Vector3 from) => Quaternion.AngleAxis(Mathf.Atan2(-from.x, -from.z) * Mathf.Rad2Deg, Vector3.up);

        /// <summary>A big screen standing at `at`, looking at the field.</summary>
        private void BigScreen(Vector3 at, float wide, float high, float frame, float deep)
        {
            var turn = Facing(at);
            Add(new ShapeBuilder().Box(at, turn, new Vector3(wide + frame * 2, high + frame * 2, deep), 0.1f), "Screen's frame", Light(0x2a3030));
            var middle = at + turn * Vector3.forward * (deep / 2 + 0.05f);
            // (Seen from the field its right is to our left.)
            Add(new ShapeBuilder().Sheet((u, v) => middle + turn * new Vector3((0.5f - u) * wide, (v - 0.5f) * high, 0), 1, 1, Vector2.one, true), "Screen", new Color(1.5f, 1.5f, 1.5f), Picture.Screen(), Finish.Glowing);
        }

        private static Stadium Night(float field)
        {
            const float wall = 21;
            var s = new Stadium
            {
                Dust = Light(0x9aa39a),
                Crowd = 1,
                Look = new ArenaLook
                {
                    Dusk = 1, Night = 1, Sun = Light(0xeaf2ff, 1.35f), TowardsSun = new Vector3(-0.25f, 1, 0.45f).normalized, Above = Light(0x8a98d8, 0.5f), Below = Light(0x46603a, 0.35f),
                    Haze = Light(0x1a1f38), HazeDensity = 0.0032f, Mirrored = 0.25f,
                },
            };
            s.Add(new ShapeBuilder().Floor(0, wall - 4, 0, Sides), "Pitch", new Color(0.62f, 0.6f, 0.62f), Picture.Pitch(), repeat: new Vector2(0.3f, 0.3f));
            s.Add(new ShapeBuilder().Floor(field + 1.38f, field + 1.5f, 0.014f, Sides), "Line", Light(0x7cf2f2, 2.2f), finish: Finish.Glowing);
            s.Add(new ShapeBuilder().Floor(wall - 4, wall, 0.004f, Sides), "Track", Light(0x2e3236));
            s.Add(new ShapeBuilder().Turned(Outline(wall, 0, wall, 2.2f, wall + 0.5f, 2.2f), Sides, true), "Wall", Light(0x2b5a66), smoothness: 0.3f);
            s.Add(new ShapeBuilder().Turned(Outline(wall - 0.02f, 0.5f, wall - 0.02f, 1.7f), Sides, true, new Vector2(6, 1)), "Boards", new Color(1.5f, 1.5f, 1.5f), Picture.Boards(), Finish.Glowing);

            // Two tiers of stands with a walkway between them, a strip of pink light, and the roof with its floodlights.
            var (lower, seats, top) = Steps(wall + 0.5f, 2.2f, 12, 0.82f, 0.55f);
            var (upper, more, end) = Steps(top.x + 4, top.y + 1.6f, 8, 0.82f, 0.6f);
            s.Add(new ShapeBuilder().Turned(lower, Sides, true).Turned(upper, Sides, true).Turned(Outline(top.x, top.y, top.x + 4, top.y, top.x + 4, top.y + 1.6f), Sides, true), "Stands", Light(0x39434a));
            seats.AddRange(more);
            s.Parts.Add(new StadiumPart { Mesh = Spectators.Make(seats, 11, 0.62f, 0.36f, Aisles(12, 0.04)), Finish = Finish.Crowd, Tint = new Color(0.7f, 0.7f, 0.7f) });
            float roof = end.y + 5;
            s.Add(new ShapeBuilder().Turned(Outline(end.x + 0.4f, end.y, end.x + 0.4f, roof), Sides, true, new Vector2(72, 1)), "Strip", new Color(1.3f, 1.3f, 1.3f), Picture.Strip(), Finish.Glowing);
            s.Add(new ShapeBuilder().Turned(Outline(end.x + 0.4f, roof, wall + 7.9f, roof - 1.1f, wall + 7.5f, roof - 0.4f, end.x + 1.5f, roof + 2.6f), Sides, false), "Roof", Light(0x1c2a30), smoothness: 0.3f);
            s.Lamps(Around(36, wall + 7.6f, roof - 1.3f), 0.55f, 4.2f);
            return s;
        }

        private static Stadium Floating(float field)
        {
            const float pit = 40, water = -31;
            float deck = Mathf.Max(11.5f, field + 4.6f);
            const int eight = 8;
            const float turned = Mathf.PI / 8;
            var s = new Stadium
            {
                Dust = Light(0xc7c7d2),
                Crowd = 0.6f,
                Look = new ArenaLook
                {
                    Dusk = 1, Night = 1, Sun = Light(0xf2f6ff, 1.6f), TowardsSun = new Vector3(0.2f, 1, 0.35f).normalized, Above = Light(0x8088d0, 0.45f), Below = Light(0x20283c, 0.4f),
                    Haze = Light(0x12142b), HazeDensity = 0.0024f, Mirrored = 0.3f,
                },
            };
            void Octagon(string name, float radius, float high, float y, Color tint)
            {
                var shape = new ShapeBuilder().Turned(Outline(radius, y - high, radius, y), eight, false, faceted: true, start: turned);
                s.Add(shape, name, tint, smoothness: 0.35f);
            }
            s.Add(new ShapeBuilder().Floor(0, deck, 0, eight, turned), "Deck", new Color(0.4f, 0.41f, 0.43f), Picture.Plates(), smoothness: 0.45f, repeat: new Vector2(0.35f, 0.35f));
            Octagon("Deck's side", deck, 0.5f, 0, Light(0xe6e9ed));
            s.Add(new ShapeBuilder().Floor(deck * 0.955f, deck * 0.97f, 0.012f, eight, turned), "Line", Light(0x7cf2f2, 2.2f), finish: Finish.Glowing);
            Octagon("Red band", deck - 0.5f, 0.4f, -0.5f, Light(0xc23a32));
            Octagon("White band", deck - 1.3f, 0.9f, -0.9f, Light(0xdfe3e8));
            Octagon("Grey band", deck - 2.6f, 1.1f, -1.8f, Light(0x8a9098));
            s.Add(new ShapeBuilder().Turned(Outline(5.5f, -6.1f, deck - 3.4f, -2.9f), 32, false).Turned(Outline(5.5f, water, 5.5f, -6.1f), 32, false), "Pillar", Light(0x4a505a), smoothness: 0.4f);
            var rings = new ShapeBuilder();
            for (float y = -9; y > water + 2; y -= 5.5f) rings.Turned(Outline(5.56f, y, 5.56f, y + 0.22f), 48, false);
            s.Add(rings, "Rings of light", Light(0x4a8cf0, 4), finish: Finish.Glowing);
            s.Add(new ShapeBuilder().Floor(0, pit, water, Sides), "Water", Light(0x0a1826), smoothness: 0.9f);

            // The stands start far away and below the deck; between them and it, the void.
            var (bowl, seats, end) = Steps(pit, -18, 22, 0.9f, 0.85f);
            s.Add(new ShapeBuilder().Turned(Outline(pit, water, pit, -18), Sides, true).Turned(bowl, Sides, true).Turned(Outline(end.x, end.y, end.x, end.y + 3.4f, end.x + 1.2f, end.y + 3.4f), Sides, true), "Stands", Light(0x2c3440));
            s.Parts.Add(new StadiumPart { Mesh = Spectators.Make(seats, 23, 0.95f, 0.55f, Aisles(16, 0.05)), Finish = Finish.Crowd, Tint = new Color(0.55f, 0.55f, 0.55f) });
            var masts = new ShapeBuilder();
            var lamps = new List<Vector3>();
            foreach (var at in Around(8, pit - 5, 9.5f, turned))
            {
                masts.Box(new Vector3(at.x, (at.y + water) / 2, at.z), Facing(at), new Vector3(0.7f, at.y - water, 0.7f));
                for (int k = -1; k <= 1; k++) lamps.Add(at + new Vector3(-at.z * 0.035f * k, 0.3f, at.x * 0.035f * k));
            }
            s.Add(masts, "Masts", Light(0x20262e));
            s.Lamps(lamps, 0.7f, 6);

            // Behind (where the camera looks): the giant screen, then a city and mountains.
            s.BigScreen(Axes.Point(9, 8, -66), 32, 16, 2, 3);
            var rng = new Rng(61);
            var city = new ShapeBuilder();
            for (int i = 0; i < 90; i++)
            {
                double a = rng.Next() * Math.PI * 2;
                double away = 95 + rng.Next() * 60;
                float high = 10 + (float)rng.Next() * 34;
                float wide = 6 + (float)rng.Next() * 8;
                city.Box(Axes.Point(Math.Cos(a) * away, -22 + high / 2, Math.Sin(a) * away), Quaternion.AngleAxis((float)rng.Next() * 180, Vector3.up), new Vector3(wide, high, wide), 0.1f);
            }
            s.Add(city, "City", Color.white, Picture.Windows(), Finish.Glowing, repeat: new Vector2(0.14f, 0.14f));
            var peaks = new ShapeBuilder();
            for (int i = 0; i < 40; i++)
            {
                double a = i / 40.0 * Math.PI * 2 + rng.Next() * 0.1;
                double away = 230 + rng.Next() * 60;
                var foot = Axes.Point(Math.Cos(a) * away, -22, Math.Sin(a) * away);
                peaks.Round(new[] { foot, foot + Vector3.up * (30 + (float)rng.Next() * 45) }, new[] { 60 + (float)rng.Next() * 50, 0.1f }, 6, false);
            }
            s.Add(peaks, "Mountains", Light(0x0b0f1c), finish: Finish.Glowing);
            return s;
        }

        private static Stadium League(float field)
        {
            const float wall = 20;
            const int sections = 14;
            var s = new Stadium
            {
                Dust = Light(0xb8b2a6),
                Crowd = 0.8f,
                Look = new ArenaLook
                {
                    Sun = Light(0xfff1dc, 1.7f), TowardsSun = new Vector3(-0.42f, 0.62f, 0.5f).normalized, Above = Light(0xbfd0e6, 0.72f), Below = Light(0x7a7a66, 0.45f),
                    Haze = Light(0xb8c4cc), HazeDensity = 0.0036f, Mirrored = 0.8f,
                },
            };
            var bricks = Picture.Blocks("Bricks", 0x8f948d, 0x636861, 4, 6, new[] { 0x6f756d, 0x9a9f97, 0x858b82 }, 14, 77);
            s.Add(new ShapeBuilder().Floor(field + 0.45f, wall, 0, Sides), "Paving", Color.white, Picture.Blocks("Paving", 0x727d72, 0x59625a, 6, 8, new[] { 0x8a958a, 0x677267, 0x7b877a }, 26, 73), repeat: new Vector2(0.45f, 0.45f));
            s.Add(new ShapeBuilder().Floor(0, field + 0.45f, 0.001f, Sides), "Slabs", new Color(0.8f, 0.8f, 0.8f), Picture.Blocks("Slabs", 0xc9ac86, 0xa88a68, 3, 4, new[] { 0xb39572, 0xd2b792, 0xbfa27c }, 0, 71), smoothness: 0.2f, repeat: new Vector2(0.45f, 0.45f));
            s.Add(new ShapeBuilder().Turned(Outline(wall, 0, wall, 3.2f), Sides, true, new Vector2(44, 1.6f)), "Wall", Color.white, bricks);
            var (stands, seats, end) = Steps(wall + 0.6f, 3.2f, 11, 0.85f, 0.5f);
            s.Add(new ShapeBuilder().Turned(Outline(wall, 3.2f, wall + 0.6f, 3.2f), Sides, true).Turned(stands, Sides, true), "Stands", Light(0x8f948d));

            // Sections split by pillars: one at the wall and a taller one at the back, a low wall between them, a flag on top.
            var pillars = new ShapeBuilder();
            var caps = new ShapeBuilder();
            var tunnels = new ShapeBuilder();
            var cloth = new[] { new ShapeBuilder(), new ShapeBuilder() };
            float run = end.x - wall;
            float rise = end.y - 3.2f;
            for (int i = 0; i < sections; i++)
            {
                float a = (i + 0.5f) / sections * Mathf.PI * 2;
                var turn = Quaternion.AngleAxis(-a * Mathf.Rad2Deg, Vector3.up); // (+x is outwards)
                Vector3 At(float outwards, float y, float sideways) => turn * new Vector3(outwards, y, sideways);
                pillars.Box(At(wall + 0.3f, 2.6f, 0), turn, new Vector3(1.1f, 5.2f, 1.1f), 0.06f);
                caps.Box(At(wall + 0.3f, 5.35f, 0), turn, new Vector3(1.4f, 0.3f, 1.4f), 0.06f);
                pillars.Box(At(end.x + 0.5f, (end.y + 4.6f) / 2, 0), turn, new Vector3(1.3f, end.y + 4.6f, 1.3f), 0.06f);
                caps.Box(At(end.x + 0.5f, end.y + 4.78f, 0), turn, new Vector3(1.6f, 0.35f, 1.6f), 0.06f);
                pillars.Box(At(wall + run / 2 + 0.3f, 3.2f + rise / 2 + 0.55f, 0), turn * Quaternion.AngleAxis(Mathf.Atan2(rise, run) * Mathf.Rad2Deg, Vector3.forward), new Vector3(Mathf.Sqrt(run * run + rise * rise), 0.9f, 0.5f), 0.06f);
                var pole = At(end.x + 0.5f, end.y + 4.9f, 0);
                caps.Round(new[] { pole, pole + Vector3.up * 3.2f }, new[] { 0.05f, 0.05f }, 8);
                // (A flag hangs in folds, more towards its free end.)
                cloth[i % 2].Sheet((u, v) => At(end.x + 0.5f + Mathf.Sin(u * 7 + i) * 0.12f * u, end.y + 7 + v * 1.05f - u * u * 0.18f, 0.05f + u * 1.7f), 12, 2, Vector2.one, true);

                // Between pillars: a banner on the wall, or (every other section) the dark mouth of a tunnel.
                float middle = i / (float)sections * Mathf.PI * 2;
                var flat = Quaternion.AngleAxis(-middle * Mathf.Rad2Deg, Vector3.up);
                Vector3 On(float u, float v, float wide, float high) => flat * new Vector3(wall - 0.06f, v * high, (u - 0.5f) * wide);
                if (i % 2 == 1) cloth[i / 2 % 2].Sheet((u, v) => On(u, v, 1.5f, 2.2f) + Vector3.up * 0.75f, 6, 1, Vector2.one, true);
                else tunnels.Sheet((u, v) => On(u, v, 2.2f, 2.5f), 6, 1, Vector2.one, true);
            }
            s.Add(pillars, "Pillars", Light(0x7c827a));
            s.Add(caps, "Caps", Light(0x4f6a5c), smoothness: 0.45f);
            s.Add(tunnels, "Tunnels", Light(0x14171a));
            s.Add(cloth[0], "Red cloth", Light(0xc23a32));
            s.Add(cloth[1], "Blue cloth", Light(0x2f5fb0));
            s.Parts.Add(new StadiumPart { Mesh = Spectators.Make(seats, 83, 0.62f, 0.36f, angle => Math.Abs(angle * sections / (Math.PI * 2) % 1 - 0.5) < 0.06), Finish = Finish.Crowd });
            s.Add(new ShapeBuilder().Turned(Outline(end.x, end.y, end.x, end.y + 3.6f, end.x + 1, end.y + 3.6f), Sides, true, new Vector2(60, 2)), "Back wall", Color.white, bricks);
            s.Add(new ShapeBuilder().Floor(end.x + 1, 420, -0.02f, 48), "Ground outside", Light(0x6f7a62));
            var tower = Axes.Point(11, 0, -37);
            s.Add(new ShapeBuilder().Box(tower + Vector3.up * 12, Facing(tower), new Vector3(6, 24, 4.5f), 0.1f), "Tower", Color.white, bricks, repeat: new Vector2(0.7f, 0.7f));
            s.BigScreen(tower + Vector3.up * 21 - tower.normalized * 2, 13.6f, 6.8f, 0.7f, 1.6f);
            return s;
        }
    }
}
