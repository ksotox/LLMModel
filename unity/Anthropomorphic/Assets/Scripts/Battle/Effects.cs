using System.Collections.Generic;
using UnityEngine;

namespace Anthropomorphic.Game.Battle
{
    /// <summary>A battle's lights: shots, sparks and the field's edge, in the colour of the move's type.</summary>
    public sealed class Effects
    {
        private static readonly Dictionary<string, Color> TypeColours = new Dictionary<string, Color>
        {
            ["Grass"] = Hex(0x4caf50), ["Fire"] = Hex(0xff6d1f), ["Water"] = Hex(0x2f8cff), ["Lightning"] = Hex(0xffd21f), ["Psychic"] = Hex(0xb44cff), ["Fighting"] = Hex(0xd2691e),
            ["Darkness"] = Hex(0x5b3a8c), ["Metal"] = Hex(0xb0bec5), ["Fairy"] = Hex(0xff7fd0), ["Dragon"] = Hex(0xd4a017), ["Colorless"] = Hex(0xf2f2f2),
        };
        private static readonly int BaseColour = Shader.PropertyToID("_BaseColor");
        private readonly Transform root;
        private readonly Material glow;
        private readonly ParticleSystem sparks;
        private readonly LineRenderer edge;
        private readonly Dictionary<int, GameObject> shots = new Dictionary<int, GameObject>();
        private readonly Stack<GameObject> spare = new Stack<GameObject>();
        private readonly HashSet<int> gone = new HashSet<int>();

        public Effects(GameAssets assets, Transform parent)
        {
            root = new GameObject("Battle effects").transform;
            root.SetParent(parent, false);
            glow = assets.Glow;
            sparks = MakeSparks(assets.Sparks);
            edge = new GameObject("Edge of the field").AddComponent<LineRenderer>();
            edge.transform.SetParent(root, false);
            edge.sharedMaterial = assets.Glow;
            edge.widthMultiplier = 0.05f;
            edge.loop = true;
            edge.positionCount = 96;
            edge.useWorldSpace = true;
            Tint(edge, new Color(1.6f, 1.4f, 0.8f));
        }

        public void Remove() => Object.Destroy(root.gameObject);

        public static Color Of(string type) => type != null && TypeColours.TryGetValue(type, out var colour) ? colour : TypeColours["Colorless"];

        public void Edge(System.Func<double, double, Vector3> at, double radius)
        {
            for (int i = 0; i < edge.positionCount; i++)
            {
                double a = i / (double)edge.positionCount * System.Math.PI * 2;
                edge.SetPosition(i, at(System.Math.Cos(a) * radius, System.Math.Sin(a) * radius) + Vector3.up * 0.04f);
            }
        }

        public void Shot(int id, Vector3 at, string type)
        {
            if (!shots.TryGetValue(id, out var shot))
            {
                shot = spare.Count > 0 ? spare.Pop() : MakeShot();
                shot.SetActive(true);
                Tint(shot.GetComponent<MeshRenderer>(), Of(type) * 5);
                shot.GetComponentInChildren<Light>().color = Of(type);
                shots[id] = shot;
            }
            shot.transform.position = at;
            gone.Remove(id);
            Sparks(at, type, 1, 0.4f, 0.16f);
        }

        /// <summary>Call before the shots of a frame are drawn, and Sweep after: those not drawn in between are gone.</summary>
        public void BeginShots()
        {
            gone.Clear();
            gone.UnionWith(shots.Keys);
        }

        public void Sweep()
        {
            foreach (int id in gone)
            {
                shots[id].SetActive(false);
                spare.Push(shots[id]);
                shots.Remove(id);
            }
        }

        public void Sparks(Vector3 at, string type, int count, float speed = 4, float size = 0.22f)
        {
            var how = new ParticleSystem.EmitParams();
            for (int i = 0; i < count; i++)
            {
                how.position = at;
                how.velocity = Random.onUnitSphere * speed * Random.Range(0.4f, 1) + Vector3.up * speed * 0.3f;
                how.startColor = Of(type);
                how.startSize = size * Random.Range(0.5f, 1.2f);
                how.startLifetime = Random.Range(0.25f, 0.7f);
                sparks.Emit(how, 1);
            }
        }

        private GameObject MakeShot()
        {
            var shot = GameObject.CreatePrimitive(PrimitiveType.Sphere);
            Object.Destroy(shot.GetComponent<Collider>());
            shot.name = "Shot";
            shot.transform.SetParent(root, false);
            shot.transform.localScale = Vector3.one * 0.32f;
            shot.GetComponent<MeshRenderer>().sharedMaterial = glow;
            var light = new GameObject("Light").AddComponent<Light>();
            light.transform.SetParent(shot.transform, false);
            light.type = LightType.Point;
            light.range = 5;
            light.intensity = 10;
            return shot;
        }

        private ParticleSystem MakeSparks(Material material)
        {
            var system = new GameObject("Sparks").AddComponent<ParticleSystem>();
            system.transform.SetParent(root, false);
            system.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);
            var main = system.main;
            main.simulationSpace = ParticleSystemSimulationSpace.World;
            main.maxParticles = 2000;
            main.gravityModifier = 0.6f;
            main.playOnAwake = false;
            var emission = system.emission;
            emission.enabled = false; // (only what Emit asks for)
            var shape = system.shape;
            shape.enabled = false;
            var size = system.sizeOverLifetime;
            size.enabled = true;
            size.size = new ParticleSystem.MinMaxCurve(1, AnimationCurve.EaseInOut(0, 1, 1, 0));
            system.GetComponent<ParticleSystemRenderer>().sharedMaterial = material;
            system.Play();
            return system;
        }

        private static void Tint(Renderer renderer, Color colour)
        {
            var block = new MaterialPropertyBlock();
            block.SetColor(BaseColour, colour);
            renderer.SetPropertyBlock(block);
        }

        private static Color Hex(int rgb) => new Color((rgb >> 16 & 255) / 255f, (rgb >> 8 & 255) / 255f, (rgb & 255) / 255f).linear;
    }
}
