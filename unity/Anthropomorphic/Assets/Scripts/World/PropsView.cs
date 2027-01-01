using System;
using System.Collections.Generic;
using Anthropomorphic.Rules.World;
using UnityEngine;
using UnityEngine.Rendering;

namespace Anthropomorphic.Game.World
{
    /// <summary>What the habitats are furnished with: logs, rocks, ruins, palms, the boat, the pier, signs… where and as big as the rules collide with.</summary>
    public sealed class PropsView
    {
        private static readonly string[] Trees = { "CommonTree_1", "CommonTree_2", "CommonTree_3", "CommonTree_5" }, Pines = { "Pine_1", "Pine_2", "Pine_3" };
        private readonly GameAssets assets;
        private readonly NatureView nature;
        private readonly Transform root, pollen;
        private readonly Land land;
        private readonly List<ParticleSystem> fireflies = new List<ParticleSystem>();
        private readonly HashSet<Mesh> shapes = new HashSet<Mesh>();
        private readonly Font letters = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
        private (Mesh board, Mesh posts) sign;
        private (Mesh stem, Mesh cap) mushroom;

        public PropsView(Land land, GameAssets assets, NatureView nature, Transform parent)
        {
            this.land = land;
            this.assets = assets;
            this.nature = nature;
            assets.Lettering.mainTexture = letters.material.mainTexture;
            root = new GameObject("Props").transform;
            root.SetParent(parent, false);
            var plaza = land.World.Plaza;
            Put(Furniture.PlazaEdge(plaza.Radius + 0.05, GroundFrom(plaza.X, 0, plaza.Z)), assets.Stone, Axes.Point(plaza.X, 0, plaza.Z), Quaternion.identity);
            for (int i = 0; i < land.World.Props.Length; i++) Add(land.World.Props[i], i);
            pollen = Air.Pollen(assets, root);
        }

        /// <summary>The air's pollen stays round whoever looks; fireflies come out in the `dark` (0 to 1).</summary>
        public void Update(Vector3 eye, float dark)
        {
            pollen.position = new Vector3(eye.x, (float)land.HeightAt(Axes.X(eye.x), eye.z), eye.z);
            foreach (var flies in fireflies) Air.Rate(flies, 3 + 12 * dark);
        }

        public void Close()
        {
            UnityEngine.Object.Destroy(root.gameObject);
            foreach (var mesh in shapes) UnityEngine.Object.Destroy(mesh);
        }

        private void Add(Prop p, int index)
        {
            var at = Axes.Point(p.X, p.Y, p.Z);
            var turn = Axes.Facing(p.Turn);
            float size = (float)p.Size;
            var ground = GroundFrom(p.X, p.Y, p.Z);
            switch (p.Kind)
            {
                case "tree": Grow(Trees[index % Trees.Length], at, turn, Vector3.one * size, true); break;
                case "pine": Grow(Pines[index % Pines.Length], at, turn, Vector3.one * size, true); break;
                case "palm":
                    var palm = Furniture.Palm(4 * p.Size, p.Turn + Math.PI + 0.4, (uint)Math.Max(1, 600 + Math.Floor(p.X + 0.5)));
                    Put(palm.trunk, assets.PalmTrunk, at - Vector3.up * 0.1f, Quaternion.identity);
                    Put(palm.fronds, assets.Frond, at - Vector3.up * 0.1f, Quaternion.identity);
                    break;
                case "fern": Grow("Fern_1", at, turn, Vector3.one * size, false); break;
                case "mushroom": Mushroom(at, turn, size * 1.2f); break;
                case "tuft": Grow("Plant_1_Big", at, turn, Vector3.one * size * 0.7f, false); break;
                case "log":
                    var log = Furniture.Log(2.4f * size, (uint)(index + 1));
                    Put(log.bark, assets.Bark, at, turn);
                    Put(log.ends, assets.Planks, at, turn);
                    break;
                case "redRock": Grow("Rock_Medium_1", at, turn, Rock(0.75f * size, 1), true, assets.RedRock); break;
                case "crag": Grow("Rock_Medium_2", at, turn, Rock(0.9f * size, 1.6f), true); break;
                case "cliff": Grow("Rock_Medium_1", at - Vector3.up * 0.5f, turn, Rock(3.2f, 1.4f), true); break;
                case "slab": Slab(p, at, turn, size); break;
                case "post": Put(Furniture.Post(index % 5 * 0.03 - 0.06), assets.Stone, at, turn); break;
                case "firePit": FirePit(at); break;
                case "ruin": Put(Furniture.Ruin(p.X, p.Z, ground), assets.Stone, at, Quaternion.identity); break;
                case "stoneRing": Put(Furniture.StoneRing(p.Turn, ground), assets.Stone, at, Quaternion.identity); break;
                case "fireflies": fireflies.Add(Air.Fireflies(assets, root, at, 9)); break;
                case "boat":
                    var boat = Furniture.Boat();
                    var lies = Axes.AboutX(0.1) * Axes.AboutY(-p.Turn + Math.PI / 2) * Axes.AboutZ(0.05);
                    Put(boat.hull, assets.Paint, at + Vector3.up * 0.5f, lies);
                    Put(boat.wood, assets.Planks, at + Vector3.up * 0.5f, lies);
                    break;
                case "pier": Pier(at); break;
                case "sign": Sign(p, at, turn); break;
            }
        }

        private void Grow(string model, Vector3 at, Quaternion turn, Vector3 scale, bool big, Material wear = null) => nature.Place(model, at, turn, scale, big, wear, root);

        /// <summary>A rock model as wide as the rules make it. (The model itself is about 3.2 m across.)</summary>
        private static Vector3 Rock(float radius, float tall) => new Vector3(radius, radius * tall, radius) * 0.62f;

        /// <summary>How much higher the land is at a place beside (x, y, z).</summary>
        private Func<double, double, float> GroundFrom(double x, double y, double z) => (dx, dz) => (float)(land.HeightAt(x + dx, z + dz) - y);

        private Transform Put(Mesh mesh, Material material, Vector3 at, Quaternion turn, float size = 1)
        {
            shapes.Add(mesh);
            var thing = new GameObject(mesh.name);
            thing.transform.SetParent(root, false);
            thing.transform.SetPositionAndRotation(at, turn);
            thing.transform.localScale = Vector3.one * size;
            thing.AddComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = thing.AddComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = ShadowCastingMode.On;
            return thing.transform;
        }

        private void Slab(Prop p, Vector3 at, Quaternion turn, float size)
        {
            // One of them is the rock you can climb onto: exactly as big as the rules say.
            if (land.World.Ledge is { } l && Math.Abs(l.X - p.X) < 0.01 && Math.Abs(l.Z - p.Z) < 0.01)
                Put(new ShapeBuilder().Box(Vector3.zero, Quaternion.identity, new Vector3((float)l.Width, (float)(l.Top - l.Bottom), (float)l.Depth), 0.05f).Build("Ledge"), assets.Basalt,
                    Axes.Point(l.X, (l.Top + l.Bottom) / 2, l.Z), Axes.Facing(l.Turn));
            else
                Put(new ShapeBuilder().Box(Vector3.zero, Quaternion.identity, new Vector3(1.6f * size, 0.35f, size), 0.06f).Build("Slab"), assets.Basalt,
                    at + Vector3.up * 0.12f, turn * Quaternion.Euler((float)(p.Size * 37 % 1) * 10 - 5, 0, (float)(p.Size * 91 % 1) * 10 - 5));
        }

        private void FirePit(Vector3 at)
        {
            for (int k = 0; k < 9; k++)
            {
                float a = k / 9f * Mathf.PI * 2;
                Grow("Rock_Medium_2", at + new Vector3(Mathf.Cos(a) * 0.75f, 0, Mathf.Sin(a) * 0.75f), Quaternion.Euler(0, k * 77, 0), Vector3.one * 0.14f, false);
            }
            Put(Furniture.Campfire(), assets.Bark, at, Quaternion.identity);
            var embers = new ShapeBuilder().Round(new[] { new Vector3(0, -0.02f, 0), new Vector3(0, 0.05f, 0), new Vector3(0, 0.09f, 0) }, new[] { 0.42f, 0.3f, 0.02f }, 14).Build("Embers");
            Put(embers, assets.Glow, at, Quaternion.identity).GetComponent<MeshRenderer>().shadowCastingMode = ShadowCastingMode.Off;
            Air.Fire(assets, root, at + Vector3.up * 0.15f);
        }

        private void Mushroom(Vector3 at, Quaternion turn, float size)
        {
            if (mushroom.cap == null) mushroom = Furniture.Mushroom();
            Put(mushroom.stem, assets.Stem, at, turn, size);
            var cap = Put(mushroom.cap, assets.Cap, at, turn, size);
            var light = new GameObject("Glow").AddComponent<Light>();
            light.transform.SetParent(cap, false);
            light.transform.localPosition = new Vector3(0, 0.45f, 0);
            light.type = LightType.Point;
            light.color = new Color(0.6f, 0.49f, 1);
            light.intensity = 0.8f;
            light.range = 2.6f;
        }

        /// <summary>From the shore out over the water, towards the lake's middle.</summary>
        private void Pier(Vector3 at)
        {
            if (land.World.Waters.Length == 0) return;
            var lake = land.World.Waters[0];
            at.y = (float)lake.Level + 0.45f;
            Put(Furniture.Pier(7), assets.Planks, at, Quaternion.LookRotation(Axes.Point(lake.X, at.y, lake.Z) - at));
        }

        private void Sign(Prop p, Vector3 at, Quaternion turn)
        {
            if (sign.board == null) sign = Furniture.Sign();
            Put(sign.posts, assets.Bark, at, turn);
            Put(sign.board, assets.Planks, at, turn);
            var name = new GameObject(p.Name ?? "Sign").AddComponent<TextMesh>();
            name.transform.SetParent(root, false);
            // (Letters are read looking along their own +z: these stand on the board's +z side, towards the plaza.)
            name.transform.SetPositionAndRotation(at + turn * new Vector3(0, 1.45f, 0.046f), turn * Quaternion.Euler(0, 180, 0));
            name.text = p.Name ?? "";
            name.anchor = TextAnchor.MiddleCenter;
            name.fontSize = 64;
            name.fontStyle = FontStyle.Bold;
            name.characterSize = Mathf.Min(0.046f, 0.36f / Mathf.Max(1, name.text.Length)); // as big as the board allows
            name.color = new Color(0.98f, 0.94f, 0.85f);
            name.font = letters;
            name.GetComponent<MeshRenderer>().sharedMaterial = assets.Lettering;
        }
    }
}
