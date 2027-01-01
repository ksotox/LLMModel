using System;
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
        private static readonly int Cull = Shader.PropertyToID("_Cull"), Cheer = Shader.PropertyToID("_Cheer");
        private readonly Land land;
        private readonly Circle plaza;
        private readonly GameObject root;
        private readonly Material crowd;
        private readonly Action letGo;
        private readonly ReefView reef;
        private float excited;

        /// <summary>Its light, or null in the Sanctuary, which has its own.</summary>
        public readonly ArenaLook Look;

        /// <summary>What feet kick up.</summary>
        public Color Dust { get; private set; }

        public bool UnderWater => reef != null;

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
            root = new GameObject("Stadium");
            root.transform.SetParent(parent, false);
            root.transform.position = FarAway;
            letGo = () => { };
            var pictures = new System.Collections.Generic.Dictionary<Picture, Texture2D>();
            foreach (var part in stadium.Parts)
            {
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
                var thing = new GameObject(part.Mesh.name);
                thing.transform.SetParent(root.transform, false);
                thing.AddComponent<MeshFilter>().sharedMesh = part.Mesh;
                var renderer = thing.AddComponent<MeshRenderer>();
                renderer.sharedMaterial = material;
                renderer.shadowCastingMode = part.Finish == Finish.Matt ? ShadowCastingMode.On : ShadowCastingMode.Off;
                letGo += () =>
                {
                    UnityEngine.Object.Destroy(material);
                    UnityEngine.Object.Destroy(part.Mesh);
                };
            }
            if (stadium.Halos.Count > 0) Air.Halos(assets, root.transform, stadium.Halos);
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

        /// <summary>The crowd goes wild for a moment.</summary>
        public void Excite(float much) => excited = Mathf.Max(excited, much);

        public void Update(float dt)
        {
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
