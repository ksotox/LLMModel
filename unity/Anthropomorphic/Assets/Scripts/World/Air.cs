using UnityEngine;

namespace Anthropomorphic.Game.World
{
    /// <summary>What glows and drifts: fires, fireflies and the pollen in the light.</summary>
    public static class Air
    {
        /// <summary>A small fire: flames, sparks now and then, and a light that is never still.</summary>
        public static void Fire(GameAssets assets, Transform parent, Vector3 at)
        {
            var flames = Particles("Flames", assets, parent, at, 60);
            var main = flames.main;
            main.startLifetime = new ParticleSystem.MinMaxCurve(0.5f, 1.1f);
            main.startSpeed = new ParticleSystem.MinMaxCurve(0.7f, 1.5f);
            main.startSize = new ParticleSystem.MinMaxCurve(0.28f, 0.62f);
            main.startRotation = new ParticleSystem.MinMaxCurve(0, Mathf.PI * 2);
            Rate(flames, 34);
            var shape = flames.shape;
            shape.shapeType = ParticleSystemShapeType.Cone;
            shape.angle = 9;
            shape.radius = 0.26f;
            shape.rotation = new Vector3(-90, 0, 0);
            Fade(flames, new Color(1, 0.72f, 0.3f), new Color(0.9f, 0.16f, 0.03f), 0.34f);
            var size = flames.sizeOverLifetime;
            size.enabled = true;
            size.size = new ParticleSystem.MinMaxCurve(1, AnimationCurve.Linear(0, 1, 1, 0.15f));
            Begin(flames);

            var sparks = Particles("Fire sparks", assets, parent, at + Vector3.up * 0.3f, 20);
            main = sparks.main;
            main.startLifetime = new ParticleSystem.MinMaxCurve(0.9f, 2);
            main.startSpeed = new ParticleSystem.MinMaxCurve(0.8f, 2);
            main.startSize = new ParticleSystem.MinMaxCurve(0.02f, 0.05f);
            Rate(sparks, 5);
            shape = sparks.shape;
            shape.shapeType = ParticleSystemShapeType.Cone;
            shape.angle = 16;
            shape.radius = 0.15f;
            shape.rotation = new Vector3(-90, 0, 0);
            Drift(sparks, 0.5f);
            Fade(sparks, new Color(1, 0.7f, 0.3f), new Color(1, 0.3f, 0.05f), 1);
            Begin(sparks);

            var light = new GameObject("Firelight").AddComponent<Light>();
            light.transform.SetParent(parent, false);
            light.transform.position = at + Vector3.up;
            light.type = LightType.Point;
            light.color = new Color(1, 0.54f, 0.23f);
            light.intensity = 9;
            light.range = 9;
            light.gameObject.AddComponent<Flicker>();
        }

        /// <summary>A Pokémon's own fire: embers rising from `at`, carried by `on` (a bone), and its glow on what is near. `height`: the Pokémon's.</summary>
        public static void Embers(GameAssets assets, Transform on, Vector3 at, float height)
        {
            var embers = Particles("Embers", assets, on, at, 40);
            var main = embers.main;
            main.startLifetime = new ParticleSystem.MinMaxCurve(0.35f, 0.85f);
            main.startSpeed = height * 0.06f;
            main.startSize = new ParticleSystem.MinMaxCurve(height * 0.05f, height * 0.11f);
            Rate(embers, 30);
            var shape = embers.shape;
            shape.shapeType = ParticleSystemShapeType.Sphere;
            shape.radius = height * 0.03f;
            var up = embers.velocityOverLifetime;
            up.enabled = true;
            up.space = ParticleSystemSimulationSpace.World;
            up.x = up.z = new ParticleSystem.MinMaxCurve(height * -0.08f, height * 0.08f);
            up.y = new ParticleSystem.MinMaxCurve(height * 0.35f, height * 0.65f);
            Fade(embers, new Color(1, 0.55f, 0.12f), new Color(0.75f, 0.06f, 0.01f), 0.55f);
            var size = embers.sizeOverLifetime;
            size.enabled = true;
            size.size = new ParticleSystem.MinMaxCurve(1, AnimationCurve.Linear(0, 1, 1, 0.4f));
            Begin(embers);

            var light = new GameObject("Its firelight").AddComponent<Light>();
            light.transform.SetParent(on, false);
            light.transform.position = at;
            light.type = LightType.Point;
            light.color = new Color(1, 0.54f, 0.23f);
            light.intensity = 1.8f;
            light.range = Mathf.Max(1.5f, height * 3);
            light.gameObject.AddComponent<Flicker>();
        }

        /// <summary>Fireflies wandering within `radius` metres.</summary>
        public static ParticleSystem Fireflies(GameAssets assets, Transform parent, Vector3 at, float radius)
        {
            var flies = Particles("Fireflies", assets, parent, at + Vector3.up * 1.3f, 90);
            var main = flies.main;
            main.startLifetime = new ParticleSystem.MinMaxCurve(5, 9);
            main.startSpeed = 0.1f;
            main.startSize = new ParticleSystem.MinMaxCurve(0.05f, 0.11f);
            main.prewarm = true;
            Rate(flies, 11);
            var shape = flies.shape;
            shape.shapeType = ParticleSystemShapeType.Box;
            shape.scale = new Vector3(radius * 2, 2, radius * 2);
            Drift(flies, 0.45f);
            Fade(flies, new Color(0.85f, 1, 0.54f), new Color(0.75f, 1, 0.4f), 0.9f);
            Begin(flies);
            return flies;
        }

        /// <summary>The soft light round lamps: they stay where they are.</summary>
        public static void Halos(GameAssets assets, Transform parent, System.Collections.Generic.List<(Vector3 at, float size)> lamps)
        {
            var halos = Particles("Halos", assets, parent, parent.position, lamps.Count);
            var main = halos.main;
            main.startLifetime = float.PositiveInfinity;
            main.startSpeed = 0;
            Rate(halos, 0);
            Begin(halos);
            var how = new ParticleSystem.EmitParams { startColor = new Color(0.5f, 0.54f, 0.6f, 1) };
            foreach (var (at, size) in lamps)
            {
                how.position = parent.position + at;
                how.startSize = size;
                halos.Emit(how, 1);
            }
        }

        /// <summary>Hearts that rise over a happy Pokémon; Beat sets some off.</summary>
        public static ParticleSystem Hearts(GameAssets assets, Transform parent)
        {
            var hearts = Particles("Hearts", assets, parent, Vector3.zero, 60);
            hearts.GetComponent<ParticleSystemRenderer>().sharedMaterial = assets.Hearts;
            Rate(hearts, 0);
            var size = hearts.sizeOverLifetime;
            size.enabled = true;
            size.size = new ParticleSystem.MinMaxCurve(1, new AnimationCurve(new Keyframe(0, 0.2f), new Keyframe(0.15f, 1.15f), new Keyframe(0.3f, 1), new Keyframe(1, 0.7f)));
            Fade(hearts, Color.white, Color.white, 1);
            Begin(hearts);
            return hearts;
        }

        public static void Beat(ParticleSystem hearts, Vector3 at, float wide)
        {
            var colours = new[] { new Color(0.98f, 0.44f, 0.52f), new Color(0.96f, 0.45f, 0.71f), new Color(0.99f, 0.64f, 0.69f) };
            var how = new ParticleSystem.EmitParams();
            for (int i = 0; i < 7; i++)
            {
                how.position = at + new Vector3(Random.Range(-wide, wide), Random.Range(-0.1f, 0.2f), Random.Range(-wide, wide));
                how.velocity = new Vector3(Random.Range(-0.15f, 0.15f), Random.Range(0.5f, 0.9f), Random.Range(-0.15f, 0.15f));
                how.startColor = colours[i % colours.Length];
                how.startSize = Random.Range(0.14f, 0.26f);
                how.startLifetime = Random.Range(1f, 1.6f);
                hearts.Emit(how, 1);
            }
        }

        /// <summary>Pollen and seeds in the air; move it along with whoever looks.</summary>
        public static Transform Pollen(GameAssets assets, Transform parent)
        {
            var pollen = Particles("Pollen", assets, parent, Vector3.zero, 260);
            var main = pollen.main;
            main.startLifetime = new ParticleSystem.MinMaxCurve(6, 10);
            main.startSpeed = 0.03f;
            main.startSize = new ParticleSystem.MinMaxCurve(0.015f, 0.04f);
            main.prewarm = true;
            Rate(pollen, 30);
            var shape = pollen.shape;
            shape.shapeType = ParticleSystemShapeType.Box;
            shape.scale = new Vector3(30, 4.5f, 30);
            shape.position = new Vector3(0, 2.2f, 0);
            Drift(pollen, 0.16f);
            Fade(pollen, new Color(1, 0.94f, 0.76f), new Color(1, 0.94f, 0.76f), 0.35f);
            Begin(pollen);
            return pollen.transform;
        }

        /// <summary>A particle system to set up; Begin starts it.</summary>
        public static ParticleSystem Particles(string name, GameAssets assets, Transform parent, Vector3 at, int most)
        {
            var thing = new GameObject(name);
            thing.SetActive(false); // (Begin starts it, once it is set up)
            thing.transform.SetParent(parent, false);
            thing.transform.position = at;
            var system = thing.AddComponent<ParticleSystem>();
            var main = system.main;
            main.simulationSpace = ParticleSystemSimulationSpace.World;
            main.maxParticles = most;
            main.loop = true;
            var renderer = thing.GetComponent<ParticleSystemRenderer>();
            renderer.sharedMaterial = assets.Sparks;
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            return system;
        }

        public static void Begin(ParticleSystem system) => system.gameObject.SetActive(true);

        /// <summary>How many come a second.</summary>
        public static void Rate(ParticleSystem system, float each)
        {
            var emission = system.emission;
            emission.rateOverTime = each;
        }

        /// <summary>It wanders off its way a little.</summary>
        public static void Drift(ParticleSystem system, float strength)
        {
            var noise = system.noise;
            noise.enabled = true;
            noise.strength = strength;
            noise.frequency = 0.35f;
            noise.scrollSpeed = 0.2f;
            noise.quality = ParticleSystemNoiseQuality.Medium;
        }

        /// <summary>Comes up, glows in `young`, then `old`, and goes out.</summary>
        private static void Fade(ParticleSystem system, Color young, Color old, float strongest)
        {
            var fade = new Gradient();
            fade.SetKeys(new[] { new GradientColorKey(young, 0), new GradientColorKey(old, 1) },
                new[] { new GradientAlphaKey(0, 0), new GradientAlphaKey(strongest, 0.18f), new GradientAlphaKey(strongest * 0.7f, 0.65f), new GradientAlphaKey(0, 1) });
            var colour = system.colorOverLifetime;
            colour.enabled = true;
            colour.color = new ParticleSystem.MinMaxGradient(fade);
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
