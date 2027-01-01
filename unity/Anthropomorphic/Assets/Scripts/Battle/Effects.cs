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
        private readonly ParticleSystem sparks, dust;
        private readonly Color dustColour;
        private readonly Light flash;
        private readonly List<Line> lines = new List<Line>();
        private float flashes, aura;
        private readonly LineRenderer edge;
        private readonly Dictionary<int, GameObject> shots = new Dictionary<int, GameObject>();
        private readonly Stack<GameObject> spare = new Stack<GameObject>();
        private readonly HashSet<int> gone = new HashSet<int>();

        /// <summary>A ring on its way out or in, or a bolt: gone after `Life` seconds.</summary>
        private sealed class Line
        {
            public LineRenderer Shape;
            public Vector3 At;
            public float From, To, Life, T;
            public bool Ring;
            public Color Colour;
        }

        public Effects(GameAssets assets, Transform parent, Color dustColour)
        {
            root = new GameObject("Battle effects").transform;
            root.SetParent(parent, false);
            glow = assets.Glow;
            this.dustColour = dustColour;
            sparks = MakeSparks("Sparks", assets.Sparks, 2000, 0.6f);
            dust = MakeSparks("Dust", assets.Dust, 600, -0.02f);
            flash = new GameObject("Flash").AddComponent<Light>();
            flash.transform.SetParent(root, false);
            flash.type = LightType.Point;
            flash.range = 9;
            flash.enabled = false;
            edge = new GameObject("Edge of the field").AddComponent<LineRenderer>();
            edge.transform.SetParent(root, false);
            edge.sharedMaterial = assets.Glow;
            edge.widthMultiplier = 0.05f;
            edge.loop = true;
            edge.positionCount = 96;
            edge.useWorldSpace = true;
            edge.enabled = false;
            Tint(edge, new Color(1.6f, 1.4f, 0.8f));
        }

        public void Remove() => Object.Destroy(root.gameObject);

        public static Color Of(string type) => type != null && TypeColours.TryGetValue(type, out var colour) ? colour : TypeColours["Colorless"];

        public void Edge(System.Func<double, double, Vector3> at, double radius)
        {
            edge.enabled = true;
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
                shot.GetComponentInChildren<Light>().color = Of(type).gamma;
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

        /// <summary>Dust from the ground, outwards.</summary>
        public void Dust(Vector3 at, int count, float speed)
        {
            var how = new ParticleSystem.EmitParams();
            for (int i = 0; i < count; i++)
            {
                float a = Random.value * Mathf.PI * 2;
                how.position = at + new Vector3(Mathf.Cos(a), 0, Mathf.Sin(a)) * 0.2f;
                how.velocity = new Vector3(Mathf.Cos(a), Random.Range(0.15f, 0.6f), Mathf.Sin(a)) * speed * Random.Range(0.4f, 1);
                var colour = dustColour;
                colour.a = Random.Range(0.25f, 0.5f);
                how.startColor = colour;
                how.startSize = Random.Range(0.3f, 0.75f);
                how.startLifetime = Random.Range(0.4f, 0.9f);
                dust.Emit(how, 1);
            }
        }

        /// <summary>Lines of light left behind by something quick. `way`: where they go.</summary>
        public void Streaks(Vector3 at, Vector3 way, float spread)
        {
            var how = new ParticleSystem.EmitParams { startColor = new Color(0.5f, 0.6f, 0.75f) };
            for (int i = 0; i < 14; i++)
            {
                how.position = at + Random.insideUnitSphere * spread;
                how.velocity = way * Random.Range(0.1f, 0.35f);
                how.startSize = Random.Range(0.06f, 0.14f);
                how.startLifetime = Random.Range(0.15f, 0.35f);
                sparks.Emit(how, 1);
            }
        }

        /// <summary>Strength rising from a powered-up Pokémon.</summary>
        public void Aura(Vector3 feet, float radius, float height, float dt)
        {
            aura += dt * 40;
            var how = new ParticleSystem.EmitParams { startColor = Of("Lightning") };
            for (; aura >= 1; aura--)
            {
                float a = Random.value * Mathf.PI * 2;
                how.position = feet + new Vector3(Mathf.Cos(a), 0, Mathf.Sin(a)) * radius;
                how.velocity = Vector3.up * (height * 1.3f + 0.8f) * Random.Range(0.7f, 1.2f);
                how.startSize = Random.Range(0.06f, 0.14f);
                how.startLifetime = Random.Range(0.5f, 0.9f);
                sparks.Emit(how, 1);
            }
        }

        /// <summary>A ring of light on the ground that grows or closes in.</summary>
        public void Ring(Vector3 at, float from, float to, string type, float seconds)
        {
            var line = NewLine(64, true);
            line.At = at;
            line.From = from;
            line.To = to;
            line.Life = seconds;
            line.Colour = Of(type) * 4;
        }

        /// <summary>Lightning from one place to another.</summary>
        public void Bolt(Vector3 from, Vector3 to)
        {
            for (int k = 0; k < 3; k++)
            {
                var line = NewLine(14, false);
                line.Life = 0.16f + k * 0.06f;
                line.From = k == 0 ? 0.09f : 0.035f;
                line.Colour = Of("Lightning") * 7;
                for (int i = 0; i < 14; i++)
                    line.Shape.SetPosition(i, Vector3.Lerp(from, to, i / 13f) + (i == 0 || i == 13 ? Vector3.zero : Random.insideUnitSphere * (0.22f + k * 0.12f)));
            }
            Flash((from + to) / 2, "Lightning", 40);
        }

        /// <summary>Light for a moment.</summary>
        public void Flash(Vector3 at, string type, float strength)
        {
            flash.transform.position = at + Vector3.up * 0.4f;
            flash.color = Of(type).gamma;
            flashes = Mathf.Max(flashes, strength);
        }

        private Line NewLine(int points, bool ring)
        {
            var line = lines.Find(l => !l.Shape.enabled);
            if (line == null)
            {
                line = new Line { Shape = new GameObject("Line").AddComponent<LineRenderer>() };
                line.Shape.transform.SetParent(root, false);
                line.Shape.sharedMaterial = glow;
                line.Shape.useWorldSpace = true;
                line.Shape.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                lines.Add(line);
            }
            line.Ring = ring;
            line.T = 0;
            line.Shape.loop = ring;
            line.Shape.positionCount = points;
            line.Shape.widthMultiplier = 0;
            line.Shape.enabled = true;
            return line;
        }

        public void Update(float dt)
        {
            flashes *= Mathf.Exp(-dt * 12);
            flash.enabled = flashes > 0.2f;
            flash.intensity = flashes;
            foreach (var line in lines)
            {
                if (!line.Shape.enabled) continue;
                line.T += dt / line.Life;
                if (line.T >= 1)
                {
                    line.Shape.enabled = false;
                    continue;
                }
                float left = 1 - line.T;
                Tint(line.Shape, line.Colour * left);
                line.Shape.widthMultiplier = (line.Ring ? 0.09f : line.From) * left;
                if (!line.Ring) continue;
                float radius = Mathf.Lerp(line.From, line.To, 1 - left * left);
                int count = line.Shape.positionCount;
                for (int i = 0; i < count; i++)
                {
                    float a = i / (float)count * Mathf.PI * 2;
                    line.Shape.SetPosition(i, line.At + new Vector3(Mathf.Cos(a), 0, Mathf.Sin(a)) * radius);
                }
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

        private ParticleSystem MakeSparks(string name, Material material, int most, float falls)
        {
            var system = new GameObject(name).AddComponent<ParticleSystem>();
            system.transform.SetParent(root, false);
            system.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);
            var main = system.main;
            main.simulationSpace = ParticleSystemSimulationSpace.World;
            main.maxParticles = most;
            main.gravityModifier = falls;
            main.playOnAwake = false;
            var emission = system.emission;
            emission.enabled = false; // (only what Emit asks for)
            var shape = system.shape;
            shape.enabled = false;
            var size = system.sizeOverLifetime;
            size.enabled = true;
            size.size = new ParticleSystem.MinMaxCurve(1, AnimationCurve.EaseInOut(0, 1, 1, 0));
            var renderer = system.GetComponent<ParticleSystemRenderer>();
            renderer.sharedMaterial = material;
            renderer.applyActiveColorSpace = false; // (the colours here are amounts of light already)
            system.Play();
            return system;
        }

        private static void Tint(Renderer renderer, Color colour)
        {
            var block = new MaterialPropertyBlock();
            block.SetColor(BaseColour, colour.gamma);
            renderer.SetPropertyBlock(block);
        }

        private static Color Hex(int rgb) => new Color((rgb >> 16 & 255) / 255f, (rgb >> 8 & 255) / 255f, (rgb & 255) / 255f).linear;
    }
}
