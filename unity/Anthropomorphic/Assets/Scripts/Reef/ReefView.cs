using System;
using System.Collections.Generic;
using Anthropomorphic.Game.Battle.Arenas;
using Anthropomorphic.Game.World;
using Anthropomorphic.Rules;
using Anthropomorphic.Rules.World;
using UnityEngine;
using UnityEngine.Rendering;
using Object = UnityEngine.Object;
using Sea = Anthropomorphic.Rules.World.Reef;

namespace Anthropomorphic.Game.Reef
{
    /// <summary>The Reef as you see it, somewhere far from the Sanctuary: to explore, or round a battle's field.</summary>
    public sealed class ReefView
    {
        private static readonly int Tint = Shader.PropertyToID("_BaseColor"), Glow = Shader.PropertyToID("_Glow"), Cull = Shader.PropertyToID("_Cull"), Smoothness = Shader.PropertyToID("_Smoothness");
        private static readonly int Sway = Shader.PropertyToID("_Sway"), Flap = Shader.PropertyToID("_Flap"), Wag = Shader.PropertyToID("_Wag"), Through = Shader.PropertyToID("_Through"), Algae = Shader.PropertyToID("_Algae");
        private static readonly Color Shallow = Stadium.Light(0x3cb2c4), Deep = Stadium.Light(0x0a2c4c);
        private readonly GameAssets assets;
        private readonly Transform root, eye, shafts;
        private readonly Vector3 origin;
        private readonly Rng rng = new Rng(5);
        private readonly List<Material> materials = new List<Material>();
        private readonly HashSet<Mesh> meshes = new HashSet<Mesh>();
        private readonly List<(Transform body, float ring, float height, float speed, float phase)> mantas = new List<(Transform, float, float, float, float)>();
        private readonly List<(FishSchool school, Transform[] bodies)> schools = new List<(FishSchool, Transform[])>();
        private readonly ParticleSystem specks, sparkles;
        private double clock;
        private float sparkleOwed;
        public readonly Sea Rules;

        /// <summary>Its light. The haze changes with how deep you look from.</summary>
        public readonly ArenaLook Look;

        /// <summary>0 at the surface to 1 at the bottom: where you look from.</summary>
        public float Depth { get; private set; }

        /// <summary>`at`: where in the world it is built. `eye`: the camera.</summary>
        public ReefView(Sea rules, bool battle, GameAssets assets, Transform parent, Vector3 at, Transform eye)
        {
            Rules = rules;
            this.assets = assets;
            this.eye = eye;
            origin = at;
            root = new GameObject("Reef").transform;
            root.SetParent(parent, false);
            root.position = at;
            Look = new ArenaLook { UnderWater = true, Sun = Stadium.Light(0xdff8ff, 1.5f), Above = Stadium.Light(0x9ae6ef, 0.75f), Below = Stadium.Light(0x0b2034, 1.4f), TowardsSun = new Vector3(-8, 30, -6).normalized, Mirrored = 0.35f };

            float open = battle ? (float)Sea.FieldRadius + 2.5f : 3;
            Put(ReefShapes.Seabed(rules, battle ? 1.2f : 1), assets.Seabed, Vector3.zero, Quaternion.identity);
            Put(Ceiling(), assets.ReefSurface, Vector3.up * (float)rules.Top, Quaternion.identity, false);
            Plants(open);
            Rocks(open);
            Ship();
            Grotto();
            shafts = Light();
            Animals(battle);
            if (battle) Put(new ShapeBuilder().Sheet((u, v) => new Vector3(Mathf.Cos(u * Mathf.PI * 2), 0, Mathf.Sin(u * Mathf.PI * 2)) * ((float)Sea.FieldRadius - 0.07f + v * 0.14f), 96, 1, Vector2.one, true).Build("Field"), Life(Color.white * 0.5f, m => m.SetColor(Glow, (Stadium.Light(0xe8f6ff) * 0.45f).gamma)), Vector3.up * 0.025f, Quaternion.identity, false);
            Bubbles();
            specks = Specks();
            sparkles = Sparkles();
            Update(0, null);
        }

        private Vector3 On(double x, double z, double up = 0) => Axes.Point(x, Rules.HeightAt(x, z) + up, z);

        private float Between(float a, float b) => a + (b - a) * (float)rng.Next();

        /// <summary>From the Reef's own axes to the world.</summary>
        public Vector3 Point(double x, double y, double z) => origin + Axes.Point(x, y, z);

        private Transform Put(Mesh mesh, Material material, Vector3 at, Quaternion turn, bool shadow = true, float size = 1)
        {
            meshes.Add(mesh);
            var thing = SkiLiftView.Put(root, mesh, material, at, turn);
            thing.localScale = Vector3.one * size;
            if (!shadow) thing.GetComponent<MeshRenderer>().shadowCastingMode = ShadowCastingMode.Off;
            return thing;
        }

        /// <summary>A copy of a material in another colour (an amount of light).</summary>
        private Material Like(Material material, Color tint, Action<Material> how = null)
        {
            var copy = new Material(material);
            copy.SetColor(Tint, tint.gamma);
            how?.Invoke(copy);
            materials.Add(copy);
            return copy;
        }

        /// <summary>Something alive, seen from both sides, in its points' own colours.</summary>
        private Material Life(Color tint, Action<Material> how) => Like(assets.Reef, tint, m =>
        {
            m.SetFloat(Cull, (float)CullMode.Off);
            how(m);
        });

        private static Mesh Ceiling()
        {
            const float far = 220;
            var weave = new Weave();
            weave.Quad(weave.Point(new Vector3(-far, 0, -far), Color.white), weave.Point(new Vector3(-far, 0, far), Color.white), weave.Point(new Vector3(far, 0, far), Color.white), weave.Point(new Vector3(far, 0, -far), Color.white));
            return weave.Build("Surface");
        }

        private void Plants(float open)
        {
            var kelp = Life(Color.white, m =>
            {
                m.SetFloat(Sway, 1);
                m.SetFloat(Through, 0.7f);
                m.SetFloat(Smoothness, 0.45f);
            });
            foreach (var plant in Rules.Kelp) Put(ReefShapes.Kelp(plant, rng), kelp, On(plant.X, plant.Z), Quaternion.identity);
            Put(ReefShapes.Grass(Rules, open, 46, 2600, rng), kelp, Vector3.zero, Quaternion.identity, false);
        }

        private void Rocks(float open)
        {
            var stones = new Mesh[7];
            for (int i = 0; i < stones.Length; i++) stones[i] = new Weave().Stone(Vector3.zero, 1, (uint)i + 3, 14, Color.white).Build("Rock");
            Quaternion Any() => Quaternion.Euler(Between(-20, 20), Between(0, 360), Between(-20, 20));
            for (int i = 0; i < Rules.Boulders.Count; i++)
            {
                var b = Rules.Boulders[i];
                Put(stones[i % stones.Length], assets.ReefRock, Axes.Point(b.X, b.Y, b.Z), Any(), true, (float)b.R * 1.05f);
            }
            for (int i = 0; i < 46; i++)
            {
                double a = rng.Next() * Math.PI * 2;
                double d = open + 1 + rng.Next() * 44;
                float size = 0.25f + 1.1f * Mathf.Pow((float)rng.Next(), 2);
                Put(stones[i % stones.Length], assets.ReefRock, On(Math.Cos(a) * d, Math.Sin(a) * d, size * 0.25), Any(), true, size);
            }
            uint seed = 21;
            foreach (var arch in Sea.Arches) Put(ReefShapes.Arch(arch, seed++), assets.ReefRock, On(arch.X, arch.Z), Turned(arch.Turn));
            Put(ReefShapes.WhaleTail(), Like(assets.ReefRock, Stadium.Light(0xa9bcbc), m => m.SetFloat(Algae, 0.35f)), On(Sea.Fluke.X, Sea.Fluke.Z), Quaternion.Euler(0, -40, 0));
        }

        /// <summary>Something whose length lies along x, turned as the layout says (its x axis towards (cos, sin) in the contract's x and z).</summary>
        private static Quaternion Turned(double turn) => Quaternion.Euler(0, (float)(turn * Mathf.Rad2Deg), 0);

        private void Ship()
        {
            var at = On(Sea.Wreck.X, Sea.Wreck.Z, 1.55);
            var turn = Turned(Sea.Wreck.Turn) * Quaternion.Euler(4, 0, 7);
            Put(ReefShapes.Hull(), Like(assets.ReefWood, Stadium.Light(0xb39a80), m => m.SetFloat(Cull, 0)), at, turn);
            Put(ReefShapes.ShipTimber(), assets.ReefWood, at, turn);
        }

        private void Grotto()
        {
            var shoots = Life(Stadium.Light(0xe060b8), m =>
            {
                m.SetColor(Glow, (Stadium.Light(0x9a1c78) * 0.55f).gamma);
                m.SetFloat(Sway, 0.6f);
            });
            Put(ReefShapes.Shoots(Rules, 5000, rng), shoots, Vector3.zero, Quaternion.identity, false);
            var coral = Life(Color.white, m =>
            {
                m.SetColor(Glow, (Stadium.Light(0x6a1c5a) * 0.5f).gamma);
                m.SetFloat(Sway, 0.5f);
                m.SetFloat(Through, 0.4f);
            });
            var fans = new[] { ReefShapes.Fan(1), ReefShapes.Fan(2), ReefShapes.Fan(3), ReefShapes.Fan(4) };
            var sponge = ReefShapes.Sponge();
            var orange = Like(assets.Reef, Stadium.Light(0xb87a3c));
            var violet = Like(assets.Reef, Stadium.Light(0x8a5ab0));
            for (int i = 0; i < 30; i++)
            {
                double a = rng.Next() * Math.PI * 2;
                double d = Math.Sqrt(rng.Next()) * Sea.Grotto.R * 1.2;
                var at = On(Sea.Grotto.X + Math.Cos(a) * d, Sea.Grotto.Z + Math.Sin(a) * d, -0.05);
                bool fan = i % 2 == 1;
                Put(fan ? fans[i / 2 % fans.Length] : sponge, fan ? coral : i % 4 == 0 ? orange : violet, at, Quaternion.Euler(0, Between(0, 360), 0), true, fan ? Between(0.8f, 1.9f) : Between(0.5f, 1.5f));
            }
        }

        private Transform Light()
        {
            var all = new GameObject("Shafts of light").transform;
            all.SetParent(root, false);
            var towards = Quaternion.FromToRotation(Vector3.up, Look.TowardsSun);
            for (int i = 0; i < 14; i++)
            {
                double a = rng.Next() * Math.PI * 2;
                double d = rng.Next() * 34;
                float foot = Between(1.6f, 3.4f);
                var shaft = Put(ReefShapes.Shaft(foot * Between(0.25f, 0.5f), foot, (float)Rules.Top + 2), assets.LightShaft, Axes.Point(Math.Cos(a) * d, -0.5, Math.Sin(a) * d), towards * Quaternion.Euler(0, Between(0, 360), 0), false);
                shaft.SetParent(all, false);
            }
            return all;
        }

        private void Animals(bool battle)
        {
            var manta = ReefShapes.Manta();
            var skin = Like(assets.Reef, Color.white, m =>
            {
                m.SetFloat(Flap, 1);
                m.SetFloat(Smoothness, 0.4f);
            });
            for (int i = 0; i < 3; i++) mantas.Add((Put(manta, skin, Vector3.zero, Quaternion.identity, true, 2.4f + i * 0.4f), 16 + i * 9, (float)Rules.Top - 3 - i * 2.2f, 0.06f + i * 0.015f, i * 2.1f));
            var fish = ReefShapes.Fish();
            void School(double x, double y, double z, int count, uint seed, double speed, double loop, Color colour)
            {
                var scales = Life(colour, m =>
                {
                    m.SetFloat(Wag, 1);
                    m.SetFloat(Smoothness, 0.65f);
                });
                var bodies = new Transform[count];
                for (int i = 0; i < count; i++) bodies[i] = Put(fish, scales, Vector3.zero, Quaternion.identity, false, Between(0.3f, 0.55f));
                schools.Add((new FishSchool(x, y, z, count, seed, speed, loop), bodies));
            }
            School(8, 5, battle ? -16 : -10, 40, 1, 0.12, battle ? 6 : 10, Stadium.Light(0xa9c8d8));
            School(-14, 6, 14, 34, 2, 0.1, 8, Stadium.Light(0xe0b050));
            School(18, 4, 14, 30, 3, 0.14, battle ? 7 : 12, Stadium.Light(0x8fd0c4));
        }

        private void Bubbles()
        {
            var bubbles = Air.Particles("Bubbles", assets, root, root.position + Vector3.up * 0.4f, 200);
            var main = bubbles.main;
            main.startLifetime = new ParticleSystem.MinMaxCurve(5, 8.5f);
            main.startSpeed = 0;
            main.startSize = new ParticleSystem.MinMaxCurve(0.04f, 0.16f);
            main.prewarm = true;
            Air.Rate(bubbles, 22);
            var shape = bubbles.shape;
            shape.shapeType = ParticleSystemShapeType.Box;
            shape.scale = new Vector3(80, 0.5f, 80);
            var up = bubbles.velocityOverLifetime;
            up.enabled = true;
            up.space = ParticleSystemSimulationSpace.World;
            up.x = up.z = new ParticleSystem.MinMaxCurve(-0.05f, 0.05f);
            up.y = new ParticleSystem.MinMaxCurve(0.9f, 1.5f);
            Air.Drift(bubbles, 0.3f);
            Air.Fade(bubbles, new Color(0.6f, 0.9f, 1), new Color(0.7f, 0.95f, 1), 0.5f);
            Air.Begin(bubbles);
        }

        /// <summary>What floats in the water, round whoever looks.</summary>
        private ParticleSystem Specks()
        {
            var made = Air.Particles("Specks", assets, root, root.position + Vector3.up * 5, 700);
            var main = made.main;
            main.startLifetime = new ParticleSystem.MinMaxCurve(5, 9);
            main.startSpeed = 0.04f;
            main.startSize = new ParticleSystem.MinMaxCurve(0.012f, 0.04f);
            main.prewarm = true;
            Air.Rate(made, 90);
            var shape = made.shape;
            shape.shapeType = ParticleSystemShapeType.Box;
            shape.scale = new Vector3(26, 11, 26);
            Air.Drift(made, 0.12f);
            Air.Fade(made, new Color(0.55f, 0.85f, 0.88f), new Color(0.55f, 0.85f, 0.88f), 0.4f);
            Air.Begin(made);
            return made;
        }

        /// <summary>Gold and green glints in the kelp near you.</summary>
        private ParticleSystem Sparkles()
        {
            var made = Air.Particles("Glints", assets, root, root.position, 160);
            Air.Rate(made, 0);
            Air.Fade(made, Color.white, Color.white, 0.8f);
            Air.Begin(made);
            return made;
        }

        private void Glint(float dt)
        {
            sparkleOwed = Mathf.Min(6, sparkleOwed + dt * 45);
            for (; sparkleOwed >= 1; sparkleOwed--)
            {
                var plant = Rules.Kelp[UnityEngine.Random.Range(0, Rules.Kelp.Count)];
                var at = Point(plant.X, Rules.HeightAt(plant.X, plant.Z) + UnityEngine.Random.value * plant.H, plant.Z) + UnityEngine.Random.insideUnitSphere * 0.7f;
                if ((at - eye.position).sqrMagnitude > 900) continue;
                sparkles.Emit(new ParticleSystem.EmitParams
                {
                    position = at, velocity = UnityEngine.Random.insideUnitSphere * 0.08f, startLifetime = UnityEngine.Random.Range(0.8f, 2), startSize = UnityEngine.Random.Range(0.04f, 0.13f),
                    startColor = UnityEngine.Random.value < 0.5f ? new Color(1, 0.85f, 0.35f) : new Color(0.55f, 1, 0.45f),
                }, 1);
            }
        }

        /// <summary>`avoid`: whom the fish dart away from (the Reef's own axes).</summary>
        public void Update(float dt, (double x, double y, double z)? avoid)
        {
            clock += dt;
            float top = (float)Rules.Top;
            Depth = Mathf.Clamp01((origin.y + top - eye.position.y) / top);
            Look.Haze = Color.Lerp(Shallow, Deep, Depth * 0.85f) * 0.8f;
            Look.HazeDensity = 0.034f + Depth * 0.016f;
            float t = (float)clock;
            foreach (var (body, ring, height, speed, phase) in mantas)
            {
                float a = t * speed + phase;
                body.localPosition = Axes.Point(Math.Cos(a) * ring, height + Math.Sin(t * 0.3 + phase) * 0.8, Math.Sin(a) * ring * 0.8);
                body.localRotation = Axes.Facing(Math.Atan2(-Math.Sin(a), Math.Cos(a) * 0.8)) * Axes.AboutZ(Math.Sin(t * 0.5 + phase) * 0.12);
            }
            foreach (var (school, bodies) in schools)
            {
                if (dt > 0) school.Step(clock, dt, avoid, Rules);
                for (int i = 0; i < bodies.Length; i++)
                {
                    var f = school.All[i];
                    double flat = Maths.Hypot(f.Vx, f.Vz);
                    bodies[i].localPosition = Axes.Point(f.X, f.Y, f.Z);
                    if (flat > 0.05) bodies[i].localRotation = Axes.Facing(Math.Atan2(f.Vx, f.Vz)) * Axes.AboutX(-Math.Atan2(f.Vy, flat) * 0.5);
                }
            }
            var here = eye.position - origin;
            shafts.localPosition = new Vector3(here.x * 0.3f, 0, here.z * 0.3f);
            specks.transform.position = eye.position + eye.forward * 7;
            if (dt > 0) Glint(dt);
        }

        public void Show(bool shown) => root.gameObject.SetActive(shown);

        public void Close()
        {
            foreach (var mesh in meshes) Object.Destroy(mesh);
            foreach (var material in materials) Object.Destroy(material);
            Object.Destroy(root.gameObject);
        }
    }
}
