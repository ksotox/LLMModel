using System;
using Anthropomorphic.Rules.World;
using UnityEngine;

namespace Anthropomorphic.Game.World
{
    /// <summary>
    /// What the habitats are furnished with: logs, rocks, ruins, the pier, signs… Simple shapes for now, in the places and sizes the
    /// rules collide with. (Palms, the boat and proper ruins come with the whole Sanctuary, G6.)
    /// </summary>
    public sealed class PropsView
    {
        private static readonly string[] Trees = { "CommonTree_1", "CommonTree_2", "CommonTree_3", "CommonTree_5" }, Pines = { "Pine_1", "Pine_2", "Pine_3" };
        private readonly GameAssets assets;
        private readonly NatureView nature;
        private readonly Transform root;
        private readonly Land land;
        private readonly Font letters = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");

        public PropsView(Land land, GameAssets assets, NatureView nature, Transform parent)
        {
            this.land = land;
            this.assets = assets;
            this.nature = nature;
            assets.Lettering.mainTexture = letters.material.mainTexture;
            root = new GameObject("Props").transform;
            root.SetParent(parent, false);
            for (int i = 0; i < land.World.Props.Length; i++) Add(land.World.Props[i], i);
        }

        private void Add(Prop p, int index)
        {
            var at = Axes.Point(p.X, p.Y, p.Z);
            var turn = Axes.Facing(p.Turn);
            float size = (float)p.Size;
            var random = new System.Random(index * 7919 + 13);
            float Some(float low, float high) => low + (float)random.NextDouble() * (high - low);
            switch (p.Kind)
            {
                case "tree": nature.Place(Trees[index % Trees.Length], at, turn, Vector3.one * size, true); break;
                case "pine": nature.Place(Pines[index % Pines.Length], at, turn, Vector3.one * size, true); break;
                case "palm": nature.Place("TwistedTree_1", at, turn, Vector3.one * size * 0.6f, true); break;
                case "fern": nature.Place("Fern_1", at, turn, Vector3.one * size, false); break;
                case "mushroom": nature.Place("Mushroom_Common", at, turn, Vector3.one * size, false); break;
                case "tuft": nature.Place("Plant_1_Big", at, turn, Vector3.one * size * 0.7f, false); break;
                case "log": Shape(PrimitiveType.Cylinder, assets.Bark, at + Vector3.up * 0.2f, turn * Quaternion.Euler(90, 0, 0), new Vector3(0.5f, 1.2f * size, 0.5f)); break;
                case "redRock": nature.Place("Rock_Medium_1", at, turn, Rock(0.75f * size, 1), true, assets.RedRock); break;
                case "crag": nature.Place("Rock_Medium_2", at, turn, Rock(0.9f * size, 1.6f), true); break;
                case "cliff": nature.Place("Rock_Medium_1", at - Vector3.up * 0.5f, turn, Rock(3.2f, 1.4f), true); break;
                case "slab": Slab(p, at, turn, size); break;
                case "post": Shape(PrimitiveType.Cylinder, assets.Stone, at + Vector3.up * 0.6f, turn * Quaternion.Euler(0, 0, Some(-5, 5)), new Vector3(0.36f, 0.7f, 0.36f)); break;
                case "firePit": FirePit(at); break;
                case "ruin": Ruin(at, turn, size, Some); break;
                case "stoneRing":
                    for (int k = 0; k < 7; k++)
                    {
                        float a = k / 7f * Mathf.PI * 2;
                        float h = Some(1.2f, 2.1f);
                        var foot = at + turn * new Vector3(Mathf.Cos(a) * 3, 0, Mathf.Sin(a) * 3);
                        foot.y = Height(foot);
                        Shape(PrimitiveType.Cube, assets.Stone, foot + Vector3.up * (h / 2 - 0.1f), turn * Quaternion.Euler(Some(-4, 4), -a * Mathf.Rad2Deg, Some(-4, 4)), new Vector3(0.5f, h, 0.35f));
                    }
                    break;
                case "pier": Pier(at, turn); break;
                case "sign": Sign(p, at, turn); break;
            }
        }

        /// <summary>A rock model as wide as the rules make it. (The model itself is about 3.2 m across.)</summary>
        private static Vector3 Rock(float radius, float tall) => new Vector3(radius, radius * tall, radius) * 0.62f;

        private float Height(Vector3 at) => (float)land.HeightAt(Axes.X(at.x), at.z);

        private Transform Shape(PrimitiveType type, Material material, Vector3 at, Quaternion turn, Vector3 scale)
        {
            var thing = GameObject.CreatePrimitive(type);
            UnityEngine.Object.Destroy(thing.GetComponent<Collider>()); // (the rules decide what is solid)
            thing.transform.SetParent(root, false);
            thing.transform.SetPositionAndRotation(at, turn);
            thing.transform.localScale = scale;
            thing.GetComponent<MeshRenderer>().sharedMaterial = material;
            return thing.transform;
        }

        private void Slab(Prop p, Vector3 at, Quaternion turn, float size)
        {
            // One of them is the rock you can climb onto: exactly as big as the rules say.
            if (land.World.Ledge is { } l && Math.Abs(l.X - p.X) < 0.01 && Math.Abs(l.Z - p.Z) < 0.01)
                Shape(PrimitiveType.Cube, assets.Stone, Axes.Point(l.X, (l.Top + l.Bottom) / 2, l.Z), Axes.Facing(l.Turn), new Vector3((float)l.Width, (float)(l.Top - l.Bottom), (float)l.Depth));
            else Shape(PrimitiveType.Cube, assets.Stone, at + Vector3.up * 0.12f, turn, new Vector3(1.6f * size, 0.35f, size));
        }

        private void FirePit(Vector3 at)
        {
            for (int k = 0; k < 9; k++)
            {
                float a = k / 9f * Mathf.PI * 2;
                nature.Place("Rock_Medium_2", at + new Vector3(Mathf.Cos(a) * 0.75f, 0, Mathf.Sin(a) * 0.75f), Quaternion.Euler(0, k * 77, 0), Vector3.one * 0.14f, false);
            }
            Shape(PrimitiveType.Sphere, assets.Glow, at + Vector3.up * 0.06f, Quaternion.identity, new Vector3(0.9f, 0.16f, 0.9f));
            var fire = new GameObject("Fire").AddComponent<Light>();
            fire.transform.SetParent(root, false);
            fire.transform.position = at + Vector3.up;
            fire.type = LightType.Point;
            fire.color = new Color(1, 0.54f, 0.23f);
            fire.intensity = 14;
            fire.range = 9;
            fire.gameObject.AddComponent<Flicker>();
        }

        private void Ruin(Vector3 at, Quaternion turn, float size, Func<float, float, float> some)
        {
            foreach (float side in new[] { -0.95f, 0.95f })
            {
                float h = some(1.4f, 3f) * size;
                Shape(PrimitiveType.Cylinder, assets.Stone, at + turn * new Vector3(side, h / 2 - 0.15f, 0), turn * Quaternion.Euler(some(-3, 3), some(0, 90), some(-3, 3)), new Vector3(0.6f, h / 2, 0.6f));
                Shape(PrimitiveType.Cube, assets.Stone, at + turn * new Vector3(side, 0.08f, 0), turn, new Vector3(0.95f, 0.3f, 0.95f));
            }
            Shape(PrimitiveType.Cylinder, assets.Stone, at + turn * new Vector3(0.1f, 0.22f, 0.9f), turn * Quaternion.Euler(90, some(20, 70), 0), new Vector3(0.55f, 0.6f, 0.55f));
        }

        /// <summary>From the shore out over the water, towards the lake's middle.</summary>
        private void Pier(Vector3 at, Quaternion turn)
        {
            if (land.World.Waters.Length == 0) return;
            at.y = (float)land.World.Waters[0].Level + 0.45f;
            var middle = Axes.Point(land.World.Waters[0].X, at.y, land.World.Waters[0].Z);
            var way = Quaternion.LookRotation(middle - at);
            for (float d = 0; d < 7; d += 0.42f) Shape(PrimitiveType.Cube, assets.Planks, at + way * new Vector3(0, 0, d), way, new Vector3(1.7f, 0.07f, 0.36f));
            for (float d = 0.5f; d < 7; d += 2.2f)
                foreach (float side in new[] { -0.8f, 0.8f }) Shape(PrimitiveType.Cylinder, assets.Bark, at + way * new Vector3(side, -0.6f, d), Quaternion.identity, new Vector3(0.16f, 0.8f, 0.16f));
        }

        private void Sign(Prop p, Vector3 at, Quaternion turn)
        {
            foreach (float side in new[] { -0.66f, 0.66f }) Shape(PrimitiveType.Cylinder, assets.Bark, at + turn * new Vector3(side, 0.86f, 0), turn, new Vector3(0.12f, 0.86f, 0.12f));
            Shape(PrimitiveType.Cube, assets.Planks, at + Vector3.up * 1.45f, turn, new Vector3(1.5f, 0.56f, 0.06f));
            foreach (int side in new[] { 0, 180 }) // its name on both faces
            {
                var name = new GameObject(p.Name ?? "Sign").AddComponent<TextMesh>();
                name.transform.SetParent(root, false);
                name.transform.SetPositionAndRotation(at + Vector3.up * 1.45f + turn * Quaternion.Euler(0, side, 0) * new Vector3(0, 0, -0.04f), turn * Quaternion.Euler(0, side, 0));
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

    /// <summary>A fire's light: never still.</summary>
    public sealed class Flicker : MonoBehaviour
    {
        private Light fire;
        private float usual;

        private void Awake() => fire = GetComponent<Light>();

        private void Start() => usual = fire.intensity;

        private void Update() => fire.intensity = usual * (0.75f + 0.5f * Mathf.PerlinNoise(Time.time * 7, 0.3f));
    }
}
