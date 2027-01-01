using System;
using System.Collections.Generic;
using Anthropomorphic.Game.Reef;
using Anthropomorphic.Game.World;
using Anthropomorphic.Rules.World;
using UnityEngine;
using UnityEngine.Rendering;

namespace Anthropomorphic.Game.Battle.Arenas
{
    /// <summary>Where a battle is fought: where its field lies in the world, and what stands round it.</summary>
    public sealed class Arena
    {
        private static readonly Vector3 FarAway = new Vector3(2500, 0, 2500); // (the Sanctuary stays as it is, out of sight)
        private static readonly int Map = Shader.PropertyToID("_BaseMap"), Tint = Shader.PropertyToID("_BaseColor"), Smoothness = Shader.PropertyToID("_Smoothness");
        private static readonly int Cull = Shader.PropertyToID("_Cull"), Cheer = Shader.PropertyToID("_Cheer"), BeachAt = Shader.PropertyToID("_BeachAt");
        private readonly Land land;
        private readonly Circle plaza;
        private readonly GameObject root;
        private readonly Material crowd;
        private readonly Action letGo;
        private readonly ReefView reef;
        private readonly Func<double, double, double> floor; // null: flat
        private readonly List<Light> lamps = new List<Light>();
        private readonly List<(Transform thing, Vector3 at)> afloat = new List<(Transform, Vector3)>();
        private float excited;

        /// <summary>Its light, or null in the Sanctuary, which has its own.</summary>
        public readonly ArenaLook Look;

        /// <summary>What feet kick up.</summary>
        public Color Dust { get; private set; }

        public bool UnderWater => reef != null;

        /// <summary>0 by day to 1 at night: its lamps come on.</summary>
        public float Dark;

        /// <summary>The sea breaks on its shore.</summary>
        public readonly bool Surf;

        /// <summary>How loud its crowd is, 0 to 1.</summary>
        public readonly float Crowd;

        /// <summary>The Sanctuary's plaza. `dark`: 0 by day to 1 at night.</summary>
        public Arena(Land land, float dark)
        {
            this.land = land;
            plaza = land.World.Plaza;
            Dust = Stadium.Light(0xb39a76, Mathf.Lerp(1, 0.2f, dark));
        }

        public Arena(Stadium stadium, GameAssets assets, Transform parent)
        {
            Look = stadium.Look;
            Dust = stadium.Dust;
            Crowd = stadium.Crowd;
            floor = stadium.Floor;
            root = new GameObject("Stadium");
            root.transform.SetParent(parent, false);
            root.transform.position = FarAway;
            letGo = () => { };
            var pictures = new Dictionary<Picture, Texture2D>();
            if (stadium.Level is { } level) Shader.SetGlobalVector(BeachAt, new Vector4(FarAway.x, FarAway.y, FarAway.z, FarAway.y + level));
            Surf = stadium.Level != null;
            foreach (var part in stadium.Parts)
            {
                if (part.Of != null || part.Nature != null)
                {
                    var model = part.Nature == null ? null : assets.Model(part.Nature);
                    if (part.Nature != null && model == null) continue;
                    Place(part, part.Mesh ?? model.Shapes[0]).sharedMaterials = model?.Materials ?? new[] { part.Of(assets) };
                    if (model == null) letGo += () => UnityEngine.Object.Destroy(part.Mesh);
                    continue;
                }
                var material = new Material(part.Finish == Finish.Glowing ? assets.Glow : part.Finish == Finish.Crowd ? assets.Crowd : assets.Card);
                material.SetColor(Tint, part.Tint.gamma); // (Unity takes a colour as it looks on a screen)
                if (part.Finish == Finish.Matt)
                {
                    material.SetFloat(Smoothness, part.Smoothness);
                    material.SetFloat(Cull, (float)CullMode.Back);
                }
                if (part.Finish == Finish.Crowd) crowd = material;
                if (part.Picture != null)
                {
                    if (!pictures.TryGetValue(part.Picture, out var texture))
                    {
                        pictures[part.Picture] = texture = Texture(part.Picture);
                        letGo += () => UnityEngine.Object.Destroy(texture);
                    }
                    material.SetTexture(Map, texture);
                    material.SetTextureScale(Map, part.Repeat);
                }
                Place(part, part.Mesh).sharedMaterial = material;
                letGo += () =>
                {
                    UnityEngine.Object.Destroy(material);
                    UnityEngine.Object.Destroy(part.Mesh);
                };
            }
            if (stadium.Halos.Count > 0) Air.Halos(assets, root.transform, stadium.Halos);
            foreach (var at in stadium.NightLights)
            {
                var lamp = new GameObject("Lamp").AddComponent<Light>();
                lamp.transform.SetParent(root.transform, false);
                lamp.transform.localPosition = at;
                lamp.type = LightType.Point;
                lamp.color = new Color(1, 0.89f, 0.66f);
                lamp.range = 14;
                lamps.Add(lamp);
            }
        }

        private MeshRenderer Place(StadiumPart part, Mesh mesh)
        {
            var thing = new GameObject(mesh.name);
            thing.transform.SetParent(root.transform, false);
            thing.transform.localPosition = part.At;
            thing.transform.localRotation = part.Turn;
            thing.transform.localScale = part.Size;
            thing.AddComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = thing.AddComponent<MeshRenderer>();
            renderer.shadowCastingMode = part.Shadow && part.Finish == Finish.Matt ? ShadowCastingMode.On : ShadowCastingMode.Off;
            if (part.Floats) afloat.Add((thing.transform, part.At));
            return renderer;
        }

        /// <summary>The Reef's, on the sand under water. `eye`: the camera.</summary>
        public Arena(Transform eye, GameAssets assets, Transform parent)
        {
            reef = new ReefView(new Rules.World.Reef(true), true, assets, parent, FarAway, eye);
            Look = reef.Look;
            Dust = Stadium.Light(0xcdefff, 0.5f);
            letGo = reef.Close;
        }

        private static Texture2D Texture(Picture picture)
        {
            var texture = new Texture2D(picture.Wide, picture.High, TextureFormat.RGBA32, true) { name = picture.Name, wrapMode = TextureWrapMode.Repeat, anisoLevel = 8 };
            texture.SetPixels32(picture.Pixels);
            texture.Apply(true, true);
            return texture;
        }

        /// <summary>From the field (metres from its middle, in the contract's axes; `y` above its floor) to the world.</summary>
        public Vector3 Point(double x, double y, double z) =>
            land != null ? Axes.Point(plaza.X + x, land.HeightAt(plaza.X + x, plaza.Z + z) + y, plaza.Z + z) : FarAway + Axes.Point(x, y, z);

        /// <summary>The height of its ground at a spot of the field, in the frame At and From use.</summary>
        public double GroundAt(double x, double z) => land != null ? land.HeightAt(plaza.X + x, plaza.Z + z) : floor?.Invoke(x, z) ?? 0;

        /// <summary>A spot of the field at a height of its own (Point: above the ground) in the world, and back.</summary>
        public Vector3 At(double x, double y, double z) => land != null ? Axes.Point(plaza.X + x, y, plaza.Z + z) : FarAway + Axes.Point(x, y, z);

        public (double x, double y, double z) From(Vector3 world)
        {
            var at = land != null ? world : world - FarAway;
            return land != null ? (Axes.X(at.x) - plaza.X, at.y, at.z - plaza.Z) : (Axes.X(at.x), at.y, at.z);
        }

        /// <summary>The crowd goes wild for a moment.</summary>
        public void Excite(float much) => excited = Mathf.Max(excited, much);

        public void Update(float dt)
        {
            foreach (var lamp in lamps) lamp.intensity = 7 * Dark;
            foreach (var (thing, at) in afloat)
            {
                float time = Time.time + at.x;
                thing.localPosition = at + Vector3.up * Mathf.Sin(time * 1.1f) * 0.07f;
                thing.localRotation = Quaternion.Euler(Mathf.Sin(time * 0.8f) * 5, 0, Mathf.Cos(time * 0.63f) * 4);
            }
            excited = Mathf.MoveTowards(excited, 0, dt * 0.35f);
            reef?.Update(dt, null);
            if (crowd != null) crowd.SetFloat(Cheer, 0.25f + 0.75f * excited);
        }

        public void Close()
        {
            letGo?.Invoke();
            if (root != null) UnityEngine.Object.Destroy(root);
        }
    }
}
