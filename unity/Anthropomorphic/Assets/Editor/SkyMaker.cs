using System;
using Anthropomorphic.Game;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

namespace Anthropomorphic.Editor
{
    /// <summary>Works out a photographed sky's light: where its sun is, what comes from every side, and what shiny things mirror.</summary>
    public static class SkyMaker
    {
        private const int Face = 128, Mips = 8, Samples = 96;
        private const float SkyStrength = 0.75f; // how much of the photograph's light the land gets, against its own sun
        private const float SunCap = 12; // the sun's disc is a light of its own, so the sky's light leaves it out

        private const float LowestSun = 10; // degrees: an evening sun lower than this would light only what stands up

        /// <summary>`name`: for the file with its reflections.</summary>
        public static GameAssets.SkyLook Make(Texture2D photo, string folder, string name)
        {
            var view = new Panorama(photo);
            return new GameAssets.SkyLook
            {
                Sun = Raised(view.Brightest()),
                Light = view.Light(),
                Horizon = view.Horizon(),
                Reflections = Mirror(view, $"{folder}/{name} reflections.asset"),
            };
        }

        /// <summary>The same sky at sunset, as a picture.</summary>
        public static Texture2D Evening(Texture2D day, string path)
        {
            var photo = new Panorama(day);
            var evening = new Texture2D(day.width, day.height, TextureFormat.RGBAHalf, false) { name = "Evening", wrapModeU = TextureWrapMode.Repeat, wrapModeV = TextureWrapMode.Clamp };
            evening.SetPixels(photo.AtSunset());
            evening.Apply(false);
            AssetDatabase.DeleteAsset(path);
            return ProjectSetup.Save(evening, path);
        }

        private static Vector3 Raised(Vector3 sun)
        {
            float least = Mathf.Sin(LowestSun * Mathf.Deg2Rad);
            if (sun.y >= least) return sun;
            var flat = new Vector3(sun.x, 0, sun.z).normalized * Mathf.Cos(LowestSun * Mathf.Deg2Rad);
            return new Vector3(flat.x, least, flat.z);
        }

        /// <summary>The sky as a cube, each smaller size blurred as a rougher surface sees it (the sizes URP reads for each roughness).</summary>
        private static Cubemap Mirror(Panorama sky, string path)
        {
            var cube = new Cubemap(Face, TextureFormat.RGBAHalf, Mips) { name = "Sky reflections", filterMode = FilterMode.Trilinear };
            for (int mip = 0; mip < Mips; mip++)
            {
                int size = Math.Max(1, Face >> mip);
                float roughness = RoughnessOf(mip);
                for (int face = 0; face < 6; face++)
                {
                    var pixels = new ushort[size * size * 4];
                    for (int y = 0; y < size; y++)
                        for (int x = 0; x < size; x++)
                        {
                            var colour = sky.Blurred(Direction(face, (x + 0.5f) / size * 2 - 1, (y + 0.5f) / size * 2 - 1), roughness);
                            int at = (y * size + x) * 4;
                            pixels[at] = Mathf.FloatToHalf(colour.r);
                            pixels[at + 1] = Mathf.FloatToHalf(colour.g);
                            pixels[at + 2] = Mathf.FloatToHalf(colour.b);
                            pixels[at + 3] = Mathf.FloatToHalf(1);
                        }
                    cube.SetPixelData(pixels, mip, (CubemapFace)face);
                }
            }
            cube.Apply(false);
            AssetDatabase.DeleteAsset(path);
            return ProjectSetup.Save(cube, path);
        }

        /// <summary>URP reads size 6 r (1.7 − 0.7 r) for a roughness r; this is the way back.</summary>
        private static float RoughnessOf(int mip)
        {
            float share = Mathf.Min(1, mip / 6f);
            return (1.7f - Mathf.Sqrt(Mathf.Max(0, 1.7f * 1.7f - 2.8f * share))) / 1.4f;
        }

        /// <summary>The way a cube face's pixel looks (x to the right, y down, −1 to 1).</summary>
        private static Vector3 Direction(int face, float x, float y) => (face switch
        {
            0 => new Vector3(1, -y, -x),
            1 => new Vector3(-1, -y, x),
            2 => new Vector3(x, 1, y),
            3 => new Vector3(x, -1, -y),
            4 => new Vector3(x, -y, 1),
            _ => new Vector3(-x, -y, -1),
        }).normalized;

        /// <summary>The photograph, read the way Sky.shader draws it.</summary>
        private sealed class Panorama
        {
            private const int SmallWide = 128, SmallTall = 64;
            private readonly Color[] pixels, small;
            private readonly int wide, tall;

            public Panorama(Texture2D photo)
            {
                wide = photo.width;
                tall = photo.height;
                pixels = photo.GetPixels();
                small = Shrink();
            }

            /// <summary>u: once round; v: 0 straight down, 1 straight up.</summary>
            private static Vector3 Way(float u, float v)
            {
                float round = (0.5f - u) * Mathf.PI * 2;
                float down = (1 - v) * Mathf.PI;
                return new Vector3(Mathf.Sin(down) * Mathf.Cos(round), Mathf.Cos(down), Mathf.Sin(down) * Mathf.Sin(round));
            }

            private static (float u, float v) Place(Vector3 way) =>
                (0.5f - Mathf.Atan2(way.z, way.x) / (Mathf.PI * 2), 1 - Mathf.Acos(Mathf.Clamp(way.y, -1, 1)) / Mathf.PI);

            private Color[] Shrink()
            {
                var sums = new Vector4[SmallWide * SmallTall];
                for (int y = 0; y < tall; y++)
                    for (int x = 0; x < wide; x++)
                    {
                        var c = Capped(pixels[y * wide + x]);
                        sums[y * SmallTall / tall * SmallWide + x * SmallWide / wide] += new Vector4(c.r, c.g, c.b, 1);
                    }
                return Array.ConvertAll(sums, s => new Color(s.x / s.w, s.y / s.w, s.z / s.w));
            }

            private static Color Capped(Color c)
            {
                float most = Mathf.Max(c.r, c.g, c.b);
                return most > SunCap ? c * (SunCap / most) : c;
            }

            public Color[] AtSunset()
            {
                var sun = EveningSky.Sun(Brightest());
                var made = new Color[pixels.Length];
                for (int i = 0; i < made.Length; i++) made[i] = EveningSky.At(Way((i % wide + 0.5f) / wide, (i / wide + 0.5f) / tall), pixels[i], sun);
                return made;
            }

            public Vector3 Brightest()
            {
                float most = 0;
                foreach (var c in pixels) most = Mathf.Max(most, c.grayscale);
                var sum = Vector3.zero;
                for (int i = 0; i < pixels.Length; i++)
                    if (pixels[i].grayscale > most * 0.5f) sum += Way((i % wide + 0.5f) / wide, (i / wide + 0.5f) / tall) * pixels[i].grayscale;
                return sum.normalized;
            }

            /// <summary>The land's light from the whole sky, with grass-lit ground below in place of the photograph's.</summary>
            public float[] Light()
            {
                var light = new SphericalHarmonicsL2();
                var white = new SphericalHarmonicsL2();
                var ground = new Color(0.16f, 0.2f, 0.09f) * 1.6f;
                for (int y = 0; y < SmallTall; y++)
                    for (int x = 0; x < SmallWide; x++)
                    {
                        var way = Way((x + 0.5f) / SmallWide, (y + 0.5f) / SmallTall);
                        float area = Mathf.Sqrt(Mathf.Max(0, 1 - way.y * way.y)) * (Mathf.PI / SmallTall) * (Mathf.PI * 2 / SmallWide);
                        light.AddDirectionalLight(way, way.y > 0 ? small[y * SmallWide + x] : ground, area);
                        white.AddDirectionalLight(way, Color.white, area);
                    }
                // An all-white world must light a surface to exactly white: that settles the scale.
                var answer = new Color[1];
                white.Evaluate(new[] { Vector3.up }, answer);
                float scale = SkyStrength / answer[0].r;
                var numbers = new float[27];
                for (int c = 0; c < 3; c++)
                    for (int k = 0; k < 9; k++) numbers[c * 9 + k] = light[c, k] * scale;
                return numbers;
            }

            /// <summary>The colour the distance fades to: the sky just above the horizon.</summary>
            public Color Horizon()
            {
                var sum = Color.black;
                int count = 0;
                for (int y = SmallTall / 2 + 1; y < SmallTall / 2 + 6; y++)
                    for (int x = 0; x < SmallWide; x++, count++) sum += small[y * SmallWide + x];
                return sum / count;
            }

            /// <summary>What a surface of this roughness mirrors, looking this way.</summary>
            public Color Blurred(Vector3 way, float roughness)
            {
                if (roughness < 0.02f) return Capped(Sharp(way));
                float a = roughness * roughness;
                var side = Vector3.Cross(Mathf.Abs(way.y) < 0.99f ? Vector3.up : Vector3.right, way).normalized;
                var up = Vector3.Cross(way, side);
                var sum = Color.black;
                float weights = 0;
                for (int i = 0; i < Samples; i++)
                {
                    // Spread evenly over the lobe (GGX), the same places for every pixel, so no grain shows.
                    float u = (i + 0.5f) / Samples;
                    float round = i * 2.399963f;
                    float cos = Mathf.Sqrt((1 - u) / (1 + (a * a - 1) * u));
                    float sin = Mathf.Sqrt(1 - cos * cos);
                    var half = side * (sin * Mathf.Cos(round)) + up * (sin * Mathf.Sin(round)) + way * cos;
                    var from = 2 * Vector3.Dot(way, half) * half - way;
                    float weight = Vector3.Dot(way, from);
                    if (weight <= 0) continue;
                    sum += Soft(from) * weight;
                    weights += weight;
                }
                return sum / Mathf.Max(weights, 1e-4f);
            }

            private Color Sharp(Vector3 way) => Read(pixels, wide, tall, way);

            private Color Soft(Vector3 way) => Read(small, SmallWide, SmallTall, way);

            private static Color Read(Color[] from, int w, int h, Vector3 way)
            {
                var (u, v) = Place(way);
                float x = u * w - 0.5f;
                float y = Mathf.Clamp(v * h - 0.5f, 0, h - 1);
                int x0 = Mathf.FloorToInt(x);
                int y0 = Mathf.Min((int)y, h - 2);
                Color At(int i, int j) => from[j * w + (i % w + w) % w];
                return Color.LerpUnclamped(
                    Color.LerpUnclamped(At(x0, y0), At(x0 + 1, y0), x - x0),
                    Color.LerpUnclamped(At(x0, y0 + 1), At(x0 + 1, y0 + 1), x - x0), y - y0);
            }
        }
    }
}
