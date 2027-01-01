using System;
using System.IO;
using Anthropomorphic.Game;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using UnityEngine.SceneManagement;
using UnityEngine.UIElements;

namespace Anthropomorphic.Editor
{
    /// <summary>
    /// Makes everything the game needs that can be made again (Assets/Generated, not in the repository): materials, the sky's light,
    /// the renderer's settings and the scene. Runs by itself the first time the project is opened.
    /// </summary>
    public static class ProjectSetup
    {
        public const string Made = "Assets/Generated", Pictures = Made + "/Pictures";
        public const string ScenePath = Made + "/Sanctuary.unity";
        private const string PanelPath = Made + "/Panel.asset";
        private const int Version = 8; // raise it when what is made changes: projects then set themselves up again

        // Which pictures come from the web game (../../public/assets/realism).
        private static readonly string[] Surfaces = { "grass", "soil", "sand", "rock", "snow", "planks", "bark" };

        [InitializeOnLoadMethod]
        private static void OnOpen() => EditorApplication.delayCall += () =>
        {
            if (Application.isBatchMode || EditorApplication.isPlayingOrWillChangePlaymode) return;
            if (EditorApplication.isCompiling || EditorApplication.isUpdating)
            {
                OnOpen(); // (still reading the project's files: what isn't read yet can't be loaded)
                return;
            }
            if (!UpToDate()) SetUp();
            else if (string.IsNullOrEmpty(SceneManager.GetActiveScene().path)) EditorSceneManager.OpenScene(ScenePath);
        };

        private static bool UpToDate() => File.Exists(ScenePath) && File.Exists(Made + "/version.txt") && File.ReadAllText(Made + "/version.txt").Trim() == Version.ToString();

        [MenuItem("Anthropómorphic/Open the Sanctuary")]
        private static void Open() => EditorSceneManager.OpenScene(ScenePath);

        /// <summary>Plays the game, which then goes through all it has by itself (SanctuaryGame.Tour.cs).</summary>
        [MenuItem("Anthropómorphic/Check everything (5 to 8 minutes)")]
        private static void CheckEverything()
        {
            if (EditorApplication.isPlayingOrWillChangePlaymode || !EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;
            PlayerPrefs.SetInt(SanctuaryGame.TourSetting, 1);
            EditorSceneManager.OpenScene(ScenePath);
            EditorApplication.EnterPlaymode();
        }

        [MenuItem("Anthropómorphic/Set up again")]
        public static void SetUp()
        {
            try
            {
                Tell("Copying pictures", 0.05f);
                CopyPictures();
                Settings();
                Tell("Making the light of day", 0.3f);
                var photo = PictureAt($"{Pictures}/sky.hdr");
                var day = SkyMaker.Make(photo, Made, "Day");
                Tell("Making the light of the evening", 0.4f);
                var sunset = SkyMaker.Evening(photo, Made + "/Evening.asset");
                var evening = SkyMaker.Make(sunset, Made, "Evening");
                Tell("Making materials and trees", 0.5f);
                var assets = MakeAssets(photo, sunset, day, evening);
                Tell("Setting up the renderer", 0.75f);
                PipelineMaker.Make(Made);
                Tell("Making the scene", 0.9f);
                MakeScene(assets);
                File.WriteAllText(Made + "/version.txt", Version.ToString());
                AssetDatabase.SaveAssets();
                Debug.Log("Anthropómorphic is ready: press Play (▶).");
            }
            catch (Exception e)
            {
                Debug.LogException(e);
                EditorUtility.DisplayDialog("Anthropómorphic", $"The set-up stopped: {e.Message}\n\nThe Console (Window → General → Console) says more. You can try again with Anthropómorphic → Set up again.", "OK");
            }
            finally { EditorUtility.ClearProgressBar(); }
        }

        private static void Tell(string what, float share) => EditorUtility.DisplayProgressBar("Setting up Anthropómorphic", what, share);

        private static void CopyPictures()
        {
            string from = Path.GetFullPath(Path.Combine(Application.dataPath, "../../../public/assets/realism"));
            if (!Directory.Exists(from)) throw new DirectoryNotFoundException($"{from} is missing. Run the download line from unity/README.md again: it brings the pictures too.");
            Directory.CreateDirectory(Pictures);
            Directory.CreateDirectory(Made + "/Materials"); // (before the Refresh below, so Unity knows the folder)
            foreach (string surface in Surfaces)
            {
                File.Copy($"{from}/{surface}/color.jpg", $"{Pictures}/{surface}.jpg", true);
                File.Copy($"{from}/{surface}/normal.jpg", $"{Pictures}/{surface}_Normal.jpg", true);
            }
            File.Copy($"{from}/sky-day/sky.hdr", $"{Pictures}/sky.hdr", true);
            File.WriteAllBytes($"{Pictures}/dot.png", SoftDot(64));
            File.WriteAllBytes($"{Pictures}/ripples_Normal.png", Ripples(256));
            File.WriteAllBytes($"{Pictures}/frond.png", Frond(512, 192));
            File.WriteAllBytes($"{Pictures}/heart.png", Heart(128));
            File.WriteAllBytes($"{Pictures}/stone.jpg", PaleStone(File.ReadAllBytes($"{from}/rock/color.jpg")));
            AssetDatabase.Refresh(ImportAssetOptions.ForceSynchronousImport);
            // (On the first opening Unity may have read these before it knew ImportRules.)
            AssetDatabase.ImportAsset("Assets/Nature", ImportAssetOptions.ImportRecursive | ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        }

        /// <summary>The brown cliff rock as pale grey building stone, for ruins and pillars: its cracks and grain, in the web game's colour.</summary>
        private static byte[] PaleStone(byte[] rock)
        {
            var picture = new Texture2D(2, 2, TextureFormat.RGBA32, false);
            picture.LoadImage(rock);
            var pixels = picture.GetPixels();
            float middle = 0;
            foreach (var p in pixels) middle += p.grayscale / pixels.Length;
            for (int i = 0; i < pixels.Length; i++)
            {
                float light = Mathf.Clamp01(0.61f + (pixels[i].grayscale - middle) * 0.9f);
                pixels[i] = new Color(light, light * 0.99f, light * 0.95f);
            }
            picture.SetPixels(pixels);
            byte[] file = picture.EncodeToJPG(92);
            UnityEngine.Object.DestroyImmediate(picture);
            return file;
        }

        private static byte[] SoftDot(int size)
        {
            var picture = new Texture2D(size, size, TextureFormat.RGBA32, false);
            for (int y = 0; y < size; y++)
                for (int x = 0; x < size; x++)
                {
                    float d = new Vector2(x + 0.5f - size / 2f, y + 0.5f - size / 2f).magnitude / (size / 2f);
                    float a = Mathf.Pow(Mathf.Clamp01(1 - d), 2);
                    picture.SetPixel(x, y, new Color(1, 1, 1, a));
                }
            byte[] file = picture.EncodeToPNG();
            UnityEngine.Object.DestroyImmediate(picture);
            return file;
        }

        private static byte[] Heart(int size)
        {
            var picture = new Texture2D(size, size, TextureFormat.RGBA32, false);
            for (int py = 0; py < size; py++)
                for (int px = 0; px < size; px++)
                {
                    float x = ((px + 0.5f) / size * 2 - 1) * 1.3f;
                    float y = ((py + 0.5f) / size * 2 - 1) * 1.3f + 0.12f;
                    float a = x * x + y * y - 1;
                    float edge = a * a * a - x * x * y * y * y; // less than nothing inside a heart
                    picture.SetPixel(px, py, new Color(1, 1, 1, Mathf.Clamp01(0.5f - edge * 12)));
                }
            byte[] file = picture.EncodeToPNG();
            UnityEngine.Object.DestroyImmediate(picture);
            return file;
        }

        /// <summary>A palm's leaf, its foot on the left: leaflets on both sides of a rib, darker at the foot and along the rib.</summary>
        private static byte[] Frond(int wide, int high)
        {
            const int leaflets = 30;
            var foot = new Color(0.18f, 0.42f, 0.16f);
            var tip = new Color(0.5f, 0.69f, 0.29f);
            var picture = new Texture2D(wide, high, TextureFormat.RGBA32, false);
            for (int y = 0; y < high; y++)
                for (int x = 0; x < wide; x++)
                {
                    float u = (x + 0.5f) / wide;
                    float side = Mathf.Abs((y + 0.5f) / high * 2 - 1);
                    // Leaflets lean towards the tip, so what shows here started a little nearer the foot.
                    float start = u - side * 0.07f;
                    float longest = 0.97f * Mathf.Pow(Mathf.Max(0, Mathf.Sin(Mathf.PI * Mathf.Min(1, 0.1f + start * 0.9f))), 0.7f);
                    float across = Mathf.Abs(Mathf.Repeat(start * leaflets, 1) * 2 - 1); // 0 in a leaflet's middle, 1 between two
                    float along = side / Mathf.Max(0.01f, longest);
                    bool leaf = start > 0 && along < 1 && across < 1.02f - 0.62f * along * along;
                    bool rib = side < 0.035f * (1.2f - u);
                    var colour = Color.Lerp(foot, tip, u) * (rib ? 0.62f : 1.05f - 0.3f * across);
                    colour.a = leaf || rib ? 1 : 0;
                    picture.SetPixel(x, y, colour);
                }
            byte[] file = picture.EncodeToPNG();
            UnityEngine.Object.DestroyImmediate(picture);
            return file;
        }

        /// <summary>Small waves from many directions that repeat without a seam, as a normal map.</summary>
        private static byte[] Ripples(int size)
        {
            var random = new System.Random(5);
            var waves = new (int x, int y, float turn, float size)[28];
            for (int i = 0; i < waves.Length; i++)
            {
                int reach = 2 + i / 2;
                int x = random.Next(-reach, reach + 1);
                int y = random.Next(-reach, reach + 1);
                if (x == 0 && y == 0) x = reach;
                waves[i] = (x, y, (float)random.NextDouble() * Mathf.PI * 2, 0.35f / Mathf.Sqrt(x * x + y * y));
            }
            var picture = new Texture2D(size, size, TextureFormat.RGBA32, false, true);
            for (int py = 0; py < size; py++)
                for (int px = 0; px < size; px++)
                {
                    float sx = 0;
                    float sy = 0;
                    foreach (var w in waves)
                    {
                        float slope = w.size * Mathf.Cos((w.x * px + w.y * py) * Mathf.PI * 2 / size + w.turn);
                        sx += slope * w.x * 0.35f;
                        sy += slope * w.y * 0.35f;
                    }
                    var n = new Vector3(-sx, -sy, 1).normalized;
                    picture.SetPixel(px, py, new Color(n.x * 0.5f + 0.5f, n.y * 0.5f + 0.5f, n.z * 0.5f + 0.5f, 1));
                }
            byte[] file = picture.EncodeToPNG();
            UnityEngine.Object.DestroyImmediate(picture);
            return file;
        }

        private static void Settings()
        {
            PlayerSettings.companyName = "ksotox";
            PlayerSettings.productName = "Anthropómorphic";
            PlayerSettings.SetIcons(NamedBuildTarget.Unknown, new[] { Load<Texture2D>("Assets/UI/Icon.png") }, IconKind.Any); // (Unknown: for every kind of build)
            PlayerSettings.colorSpace = ColorSpace.Linear;
            PlayerSettings.insecureHttpOption = InsecureHttpOption.AlwaysAllowed; // (the Pokédex on this PC speaks plain http)
            PlayerSettings.enableFrameTimingStats = true; // (the F3 readout)
            // Keep the shaders' instanced versions in a build: the GPU Resident Drawer needs them.
            var graphics = new SerializedObject(AssetDatabase.LoadAllAssetsAtPath("ProjectSettings/GraphicsSettings.asset")[0]);
            var stripping = graphics.FindProperty("m_BrgStripping");
            if (stripping != null)
            {
                stripping.intValue = 2;
                graphics.ApplyModifiedPropertiesWithoutUndo();
            }
        }

        private static GameAssets MakeAssets(Texture2D photo, Texture2D sunset, GameAssets.SkyLook day, GameAssets.SkyLook evening)
        {
            var assets = Load<GameAssets>(Made + "/Game.asset") ?? Save(ScriptableObject.CreateInstance<GameAssets>(), Made + "/Game.asset");
            var ground = Material("Ground", "Assets/Shaders/Ground.shader");
            foreach (string surface in new[] { "Grass", "Soil", "Sand", "Rock" })
            {
                ground.SetTexture($"_{surface}Map", Picture(surface.ToLowerInvariant()));
                ground.SetTexture($"_{surface}Normal", Picture(surface.ToLowerInvariant() + "_Normal"));
            }
            ground.SetTexture("_SnowMap", Picture("snow"));
            var water = Material("Water", "Assets/Shaders/Water.shader");
            water.SetTexture("_Ripples", PictureAt($"{Pictures}/ripples_Normal.png"));
            assets.Ground = ground;
            assets.Water = water;
            assets.Grass = Material("Grass", "Assets/Shaders/Grass.shader");
            assets.GrassGrowth = Load<ComputeShader>("Assets/Shaders/Grass.compute");
            assets.Lettering = Material("Lettering", "Assets/Shaders/Lettering.shader");
            assets.Stone = Lit("Stone", "stone", "rock", Color.white, 0.12f);
            assets.Basalt = Lit("Basalt", "stone", "rock", new Color(0.4f, 0.39f, 0.37f), 0.2f);
            assets.Paint = Lit("Paint", "stone", "planks", new Color(0.56f, 0.82f, 1.15f), 0.35f);
            assets.PalmTrunk = Living("PalmTrunk", Picture("stone"), new Color(0.9f, 0.76f, 0.58f));
            assets.PalmTrunk.SetTexture("_BumpMap", Picture("bark_Normal"));
            assets.PalmTrunk.SetFloat("_UseBump", 1);
            assets.PalmTrunk.EnableKeyword("_BUMP");
            assets.Frond = Living("Frond", PictureAt($"{Pictures}/frond.png"), Color.white);
            assets.Frond.SetFloat("_UseCutout", 1);
            assets.Frond.EnableKeyword("_CUTOUT");
            assets.Frond.SetFloat("_Cutoff", 0.4f);
            assets.Frond.SetFloat("_AlphaToMask", 1);
            assets.Frond.SetFloat("_Cull", 0);
            assets.Frond.SetFloat("_Through", 0.5f);
            assets.Frond.SetFloat("_Flutter", 1);
            assets.Stem = Plain("Stem", new Color(0.91f, 0.88f, 0.82f), Color.black);
            assets.Cap = Plain("Cap", new Color(0.49f, 0.36f, 1), new Color(0.42f, 0.28f, 1) * 1.6f);
            assets.Bark = Lit("Bark", "bark", "bark", new Color(1.2f, 1.2f, 1.2f), 0.1f);
            assets.Planks = Lit("Planks", "planks", "planks", new Color(1.9f, 1.6f, 1.25f), 0.22f);
            assets.Glow = new Material(Shader.Find("Universal Render Pipeline/Unlit"));
            assets.Glow.SetColor("_BaseColor", new Color(4, 1.5f, 0.45f));
            assets.Glow = SaveMaterial(assets.Glow, "Glow");
            assets.Sparks = SaveMaterial(SparkMaterial("dot", BlendMode.One, 3), "Sparks");
            assets.Hearts = SaveMaterial(SparkMaterial("heart", BlendMode.OneMinusSrcAlpha, 1.3f), "Hearts");
            assets.Dust = SaveMaterial(SparkMaterial("dot", BlendMode.OneMinusSrcAlpha, 1), "Dust");
            assets.Card = Plain("Card", Color.white, Color.black);
            assets.Card.SetFloat("_Cull", 0);
            EditorUtility.SetDirty(assets.Card);
            NatureMaker.Make(assets, Made);
            assets.Day = day;
            assets.Evening = evening;
            assets.Sky = Material("Sky", "Assets/Shaders/Sky.shader");
            assets.Sky.SetTexture("_Day", photo);
            assets.Sky.SetTexture("_Evening", sunset);
            EditorUtility.SetDirty(assets.Sky);
            assets.Eyelid = Material("Eyelid", "Assets/Shaders/Eyelid.shader");
            assets.Flame = Material("Flame", "Assets/Shaders/Flame.shader");
            assets.Crowd = Material("Crowd", "Assets/Shaders/Crowd.shader");
            assets.ModelLooks = ModelLooks();
            UnderWater(assets);
            Beach(assets);
            EditorUtility.SetDirty(assets);
            AssetDatabase.SaveAssets();
            return assets;
        }

        private static void Beach(GameAssets assets)
        {
            assets.Sand = Material("Sand", "Assets/Shaders/Beach.shader");
            assets.Sand.SetTexture("_SandMap", Picture("sand"));
            assets.Sand.SetTexture("_SandNormal", Picture("sand_Normal"));
            assets.Sand.SetColor("_Tint", new Color(1.12f, 1.09f, 1.03f));
            assets.Sea = Material("Sea", "Assets/Shaders/Water.shader");
            assets.Sea.SetTexture("_Ripples", PictureAt($"{Pictures}/ripples_Normal.png"));
            assets.Sea.SetColor("_Shallow", new Color(0.16f, 0.74f, 0.70f));
            assets.Sea.SetColor("_Deep", new Color(0.03f, 0.25f, 0.42f));
            assets.Sea.SetFloat("_Clear", 3.5f);
            assets.Sea.SetFloat("_Sea", 1);
            EditorUtility.SetDirty(assets.Sand);
            EditorUtility.SetDirty(assets.Sea);
        }

        private static void UnderWater(GameAssets assets)
        {
            Material Of(string name, string picture, string relief, Color tint, float tile, float algae, float nets)
            {
                var material = Material(name, "Assets/Shaders/Reef.shader");
                if (picture != null) material.SetTexture("_BaseMap", Picture(picture));
                if (relief != null) material.SetTexture("_BumpMap", Picture(relief + "_Normal"));
                material.SetColor("_BaseColor", tint);
                material.SetFloat("_Tile", tile);
                material.SetFloat("_Algae", algae);
                material.SetFloat("_Nets", nets);
                EditorUtility.SetDirty(material);
                return material;
            }
            assets.Reef = Of("Reef", null, null, Color.white, 0, 0, 0.6f);
            assets.Seabed = Of("Seabed", "sand", "sand", new Color(1.02f, 1, 0.94f), 0.3f, 0, 1);
            assets.Seabed.SetTexture("_RockMap", Picture("stone"));
            assets.Seabed.SetTexture("_RockBump", Picture("rock_Normal"));
            assets.Seabed.SetFloat("_Seabed", 1);
            assets.ReefRock = Of("ReefRock", "stone", "rock", new Color(0.66f, 0.74f, 0.74f), 0.3f, 0.75f, 0.85f);
            assets.ReefWood = Of("ReefWood", "planks", "planks", new Color(0.85f, 0.78f, 0.68f), 0, 0.3f, 0.7f);
            assets.ReefSurface = Material("ReefSurface", "Assets/Shaders/ReefSurface.shader");
            assets.ReefSurface.SetTexture("_Ripples", PictureAt($"{Pictures}/ripples_Normal.png"));
            EditorUtility.SetDirty(assets.ReefSurface);
            assets.LightShaft = Material("LightShaft", "Assets/Shaders/LightShaft.shader");
        }

        /// <summary>
        /// One material for each way a Pokémon's model can look. A built game only keeps the shaders something in it uses, and the
        /// models come from the server while it runs.
        /// </summary>
        private static Material[] ModelLooks()
        {
            var shader = Load<Shader>("Packages/com.unity.cloud.gltfast/Runtime/Shader/glTF-pbrMetallicRoughness.shadergraph");
            if (shader == null) throw new InvalidOperationException("glTFast's shader is missing: Window → Package Manager should list glTFast.");
            string[] extras = { "_EMISSIVE", "_OCCLUSION", "_TEXTURE_TRANSFORM" };
            var looks = new Material[24];
            for (int i = 0; i < looks.Length; i++)
            {
                var look = new Material(shader);
                for (int k = 0; k < extras.Length; k++) if ((i >> k & 1) == 1) look.EnableKeyword(extras[k]);
                if (i / 8 == 1) look.EnableKeyword("_ALPHATEST_ON");
                if (i / 8 == 2) look.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
                looks[i] = SaveMaterial(look, $"Model {i}");
            }
            return looks;
        }

        private static Material Lit(string name, string picture, string relief, Color tint, float smoothness)
        {
            var material = new Material(Shader.Find("Universal Render Pipeline/Lit"));
            material.SetTexture("_BaseMap", Picture(picture));
            material.SetTexture("_BumpMap", Picture(relief + "_Normal"));
            material.EnableKeyword("_NORMALMAP");
            material.SetColor("_BaseColor", tint);
            material.SetFloat("_Smoothness", smoothness);
            return SaveMaterial(material, name);
        }

        /// <summary>One colour, no picture; `glow` is the light it gives off.</summary>
        private static Material Plain(string name, Color colour, Color glow)
        {
            var material = new Material(Shader.Find("Universal Render Pipeline/Lit"));
            material.SetColor("_BaseColor", colour);
            material.SetFloat("_Smoothness", 0.3f);
            if (glow != Color.black)
            {
                material.EnableKeyword("_EMISSION");
                material.SetColor("_EmissionColor", glow);
                material.globalIlluminationFlags = MaterialGlobalIlluminationFlags.None;
            }
            return SaveMaterial(material, name);
        }

        /// <summary>Something that grows, and leans in the wind.</summary>
        private static Material Living(string name, Texture2D picture, Color tint)
        {
            var material = Material(name, "Assets/Shaders/Nature.shader");
            material.SetTexture("_BaseMap", picture);
            material.SetColor("_BaseColor", tint);
            material.SetFloat("_Sway", 1);
            EditorUtility.SetDirty(material);
            return material;
        }

        /// <summary>For small things in the air: `over` One adds their light to what is behind, OneMinusSrcAlpha covers it.</summary>
        private static Material SparkMaterial(string picture, BlendMode over, float brightness)
        {
            var material = new Material(Shader.Find("Universal Render Pipeline/Particles/Unlit")) { renderQueue = (int)RenderQueue.Transparent };
            material.SetTexture("_BaseMap", PictureAt($"{Pictures}/{picture}.png"));
            material.SetColor("_BaseColor", new Color(brightness, brightness, brightness));
            material.SetFloat("_Surface", 1);
            material.SetFloat("_Blend", over == BlendMode.One ? 2 : 0);
            material.SetFloat("_SrcBlend", (float)BlendMode.SrcAlpha);
            material.SetFloat("_DstBlend", (float)over);
            material.SetFloat("_SrcBlendAlpha", (float)BlendMode.One);
            material.SetFloat("_DstBlendAlpha", (float)over);
            material.SetFloat("_ZWrite", 0);
            material.SetOverrideTag("RenderType", "Transparent");
            material.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
            return material;
        }

        private static Texture2D Picture(string name) => PictureAt($"{Pictures}/{name}.jpg");

        /// <summary>A picture of the project. One Unity hasn't read yet is read now; one it can't read is an error that says what is known.</summary>
        public static Texture2D PictureAt(string path)
        {
            var found = Load<Texture2D>(path);
            if (found != null) return found;
            AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
            found = Load<Texture2D>(path);
            if (found != null) return found;
            var file = new FileInfo(path);
            var importer = AssetImporter.GetAtPath(path);
            double free = new DriveInfo(Path.GetPathRoot(file.FullName)).AvailableFreeSpace / 1e9;
            throw new InvalidOperationException($"Unity can't read the picture {path} ({(file.Exists ? $"{file.Length} bytes" : "no such file")}, " +
                $"read as {(importer != null ? importer.GetType().Name : "nothing")}, {free:0.0} GB free on this drive)");
        }

        public static Material Material(string name, string shader) => SaveMaterial(new Material(Load<Shader>(shader)), name);

        /// <summary>Saves a material, keeping the file (and so every reference to it) when there is one already.</summary>
        public static Material SaveMaterial(Material material, string name)
        {
            string path = $"{Made}/Materials/{name}.mat";
            var saved = AssetDatabase.LoadAssetAtPath<Material>(path);
            if (saved == null) return Save(material, path);
            saved.shader = material.shader;
            saved.CopyPropertiesFromMaterial(material);
            saved.shaderKeywords = material.shaderKeywords;
            EditorUtility.SetDirty(saved);
            UnityEngine.Object.DestroyImmediate(material);
            return saved;
        }

        public static T Save<T>(T thing, string path) where T : UnityEngine.Object
        {
            AssetDatabase.CreateAsset(thing, path);
            return thing;
        }

        /// <summary>Null when there is no such file. (Unity's own "nothing" isn't null to ??.)</summary>
        public static T Load<T>(string path) where T : UnityEngine.Object
        {
            var found = AssetDatabase.LoadAssetAtPath<T>(path);
            return found != null ? found : null;
        }

        private static void MakeScene(GameAssets assets)
        {
            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            RenderSettings.skybox = assets.Sky;
            RenderSettings.ambientMode = AmbientMode.Skybox;
            RenderSettings.defaultReflectionMode = DefaultReflectionMode.Custom;
            RenderSettings.customReflectionTexture = assets.Day.Reflections;
            RenderSettings.reflectionIntensity = 0.8f;
            // The distance fades into the sky. (URP 17.7 has a volumetric fog too, but switched off and undocumented: not to build on.)
            RenderSettings.fog = true;
            RenderSettings.fogMode = FogMode.ExponentialSquared;
            RenderSettings.fogDensity = 0.0021f;
            RenderSettings.fogColor = assets.Day.Horizon * 0.85f;

            var sun = new GameObject("Sun").AddComponent<Light>();
            sun.type = LightType.Directional;
            sun.color = new Color(1, 0.94f, 0.85f);
            sun.intensity = 1.9f;
            sun.shadows = LightShadows.Soft;
            sun.transform.rotation = Quaternion.LookRotation(-assets.Day.Sun);
            RenderSettings.sun = sun;

            var camera = new GameObject("Camera") { tag = "MainCamera" }.AddComponent<Camera>();
            camera.gameObject.AddComponent<AudioListener>();
            camera.fieldOfView = 55;
            camera.nearClipPlane = 0.1f;
            camera.farClipPlane = 1500;
            camera.transform.position = new Vector3(0, 6, 14);
            camera.GetUniversalAdditionalCameraData().renderPostProcessing = true;

            var volume = new GameObject("Look").AddComponent<Volume>();
            volume.isGlobal = true;
            volume.sharedProfile = PipelineMaker.Look(Made);

            var panel = Load<PanelSettings>(PanelPath) ?? Save(ScriptableObject.CreateInstance<PanelSettings>(), PanelPath);
            panel.themeStyleSheet = Load<ThemeStyleSheet>("Assets/UI/Theme.tss");
            panel.scaleMode = PanelScaleMode.ScaleWithScreenSize;
            panel.referenceResolution = new Vector2Int(1920, 1080);
            EditorUtility.SetDirty(panel);

            var game = new GameObject("Sanctuary");
            var document = game.AddComponent<UIDocument>();
            document.panelSettings = panel;
            document.visualTreeAsset = Load<VisualTreeAsset>("Assets/UI/Hud.uxml");
            game.AddComponent<SanctuaryGame>().Wire(assets, camera, document);

            EditorSceneManager.SaveScene(scene, ScenePath);
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };
        }
    }
}
