using System;
using System.Collections.Generic;
using System.Linq;
using Anthropomorphic.Game.Server;
using Anthropomorphic.Game.World;
using Anthropomorphic.Rules;
using Anthropomorphic.Rules.World;
using UnityEngine;

namespace Anthropomorphic.Game.Creatures
{
    /// <summary>One of your Pokémon in the Sanctuary: the rules' creature, its card and what is drawn.</summary>
    public sealed class Resident
    {
        public RosterCard Card;
        public Creature Creature;

        /// <summary>These three are null until its 3D model is in. Until then, and when it has none, it stands as its card.</summary>
        public BattleCard Battle;
        public Model Model;
        public CreatureAnimator Animator;
        public Texture2D Picture;

        /// <summary>In a battle or ridden: that moves it, not the Sanctuary.</summary>
        public bool Away;

        /// <summary>Who it is in the Reef, for those who live by the water; null for the others. Creature is one of the two.</summary>
        internal Creature Deep, Ashore;

        /// <summary>In the Reef now.</summary>
        public bool Under => Deep != null && Creature == Deep;
        internal (double x, double y, double z, double facing) Before;
        internal GameObject Stand;
        internal bool Asked, PictureAsked;
        internal float Hop, Happy;

        /// <summary>Its size against its own (larger while it is ridden), and how far over its place it still is after you got off in the air.</summary>
        internal float Grown = 1, Drop;

        public float Height => Model?.Height ?? Herd.CardHeight;

        /// <summary>It can carry you: a flying Pokémon whose model is in.</summary>
        public bool Carries => Model != null && Creature.Plan.Mode == Gait.Fly;

        /// <summary>Where it is drawn.</summary>
        public Vector3 At => (Model != null ? Model.Stand : Stand).transform.position;
    }

    /// <summary>Your Pokémon living around the Sanctuary.</summary>
    public sealed class Herd
    {
        /// <summary>3D models at once, as in the web game; the others stand as their cards.</summary>
        private const int MostModels = 24, MostWithReef = 38;
        public const float CardHeight = 1.12f;
        private const float AnimatedWithin = 45;
        private static readonly int Picture = Shader.PropertyToID("_BaseMap");
        private readonly Land land;
        private readonly GameServer server;
        private readonly GameAssets assets;
        private readonly Transform parent;
        private readonly Rng rng = Rng.Unseeded();
        private readonly ParticleSystem hearts;
        private int models;
        private Rules.World.Reef sea; // while you are in it
        private Vector3 origin;

        public readonly List<Resident> Residents = new List<Resident>();

        /// <summary>Those with their 3D model in: these can battle.</summary>
        public IEnumerable<Resident> Ready => Residents.Where(r => r.Model != null);

        /// <summary>Those where you are: in the Reef only the ones swimming there.</summary>
        public IReadOnlyList<Resident> Present => sea == null ? Residents : swimming;

        private readonly List<Resident> swimming = new List<Resident>();

        /// <summary>You dive: the Water types are in the Reef too, which is drawn at `at`. The others wait where they are.</summary>
        public void Dive(Rules.World.Reef reef, Vector3 at)
        {
            sea = reef;
            origin = at;
            swimming.Clear();
            foreach (var r in Residents)
            {
                if (r.Card.Habitat != "shore") continue;
                if (r.Deep == null)
                {
                    var (x, y, z) = reef.Spots[swimming.Count % reef.Spots.Count];
                    r.Ashore = r.Creature;
                    r.Deep = new Creature(new Home { X = x, Z = z, Plan = r.Creature.Plan }, swimming.Count) { Y = y, Facing = rng.Next() * Math.PI * 2 };
                }
                swimming.Add(r);
                Move(r, r.Deep);
            }
        }

        /// <summary>Back up: they live by the lake again.</summary>
        public void Surface()
        {
            sea = null;
            foreach (var r in swimming) Move(r, r.Ashore);
            swimming.Clear();
        }

        private static void Move(Resident r, Creature to)
        {
            r.Creature = to;
            r.Before = (to.X, to.Y, to.Z, to.Facing);
            r.Hop = r.Drop = 0;
            if (r.Animator != null) r.Animator.Swims = r.Under;
        }

        /// <summary>The models of those in the Reef, while you are there.</summary>
        public Awaitable BringDeep(Func<(double x, double z)> from, Func<bool> calm) => Bring(MostWithReef, from, calm, null, r => r.Deep != null);

        /// <summary>Everyone at home at once, as cards; Bring fetches the models.</summary>
        public Herd(Land land, GameServer server, IReadOnlyList<RosterCard> roster, GameAssets assets, Transform parent)
        {
            this.land = land;
            this.server = server;
            this.assets = assets;
            this.parent = new GameObject("Pokémon").transform;
            this.parent.SetParent(parent, false);
            hearts = Air.Hearts(assets, this.parent);
            var mesh = CardShape();
            var homes = Zoo.Homes(roster.Select(c => (c.Name, c.Types, c.Species)).ToList(), land.World.Habitats,
                Blocked, (x, z) => land.WaterAt(x, z) != null);
            foreach (var home in homes)
            {
                var card = roster[home.Index];
                var stand = new GameObject(card.Name);
                stand.transform.SetParent(this.parent, false);
                stand.AddComponent<MeshFilter>().sharedMesh = mesh;
                stand.AddComponent<MeshRenderer>().sharedMaterial = assets.Card;
                var creature = new Creature(home, Residents.Count) { Y = land.HeightAt(home.X, home.Z), Facing = rng.Next() * Math.PI * 2 };
                Residents.Add(new Resident { Card = card, Creature = creature, Stand = stand });
            }
            Step(0.001, 1e6, 1e6);
            Draw(1, 0, Vector3.zero);
        }

        private bool Blocked(double x, double z) => land.WaterAt(x, z) != null || land.Solid(x, z, 0.9);

        /// <summary>The map was edited: those whose home isn't fit to live in any more get another.</summary>
        public void Resettle()
        {
            var movers = Residents.Where(r =>
            {
                var c = r.Ashore ?? r.Creature;
                return c.State != CreatureState.Follow && (c.Plan.Mode == Gait.Swim ? land.WaterAt(c.HomeX, c.HomeZ) == null : Blocked(c.HomeX, c.HomeZ) || Blocked(c.X, c.Z));
            }).ToList();
            foreach (var home in Zoo.Homes(movers.Select(r => (r.Card.Name, r.Card.Types, r.Card.Species)).ToList(), land.World.Habitats, Blocked, (x, z) => land.WaterAt(x, z) != null, seed: 11))
            {
                var r = movers[home.Index];
                var c = r.Ashore ?? r.Creature;
                c.Settle(home.X, home.Z, true);
                c.Y = land.HeightAt(home.X, home.Z);
                r.Before = (c.X, c.Y, c.Z, c.Facing);
            }
        }

        /// <summary>A card standing upright, seen from -z.</summary>
        private static Mesh CardShape()
        {
            const float side = 0.36f, low = CardHeight - 1;
            var mesh = new Mesh
            {
                name = "Card",
                vertices = new[] { new Vector3(-side, low, 0), new Vector3(-side, CardHeight, 0), new Vector3(side, CardHeight, 0), new Vector3(side, low, 0) },
                normals = new[] { Vector3.back, Vector3.back, Vector3.back, Vector3.back },
                uv = new[] { Vector2.zero, Vector2.up, Vector2.one, Vector2.right },
                triangles = new[] { 0, 1, 2, 0, 2, 3 },
            };
            mesh.RecalculateBounds();
            return mesh;
        }

        /// <summary>
        /// Brings in the models one at a time, the nearest first, until there are `enough` (or all there is room for). `from`: where the trainer
        /// is. `calm`: whether now is a good moment; reading a model can cost a frame.
        /// </summary>
        public async Awaitable Bring(int enough, Func<(double x, double z)> from, Func<bool> calm = null, Action<int> progress = null, Func<Resident, bool> which = null)
        {
            while (models < enough)
            {
                while (calm != null && !calm())
                {
                    await Awaitable.WaitForSecondsAsync(0.25f);
                    if (parent == null) return;
                }
                var next = NearestTo(from(), r => !r.Asked && (which == null || which(r)));
                if (next == null) return;
                next.Asked = true;
                try { await Fetch(next); }
                catch (ServerException e) { Debug.LogWarning($"{next.Card.Name} stays a card: {e.Message}"); }
                if (parent == null) return;
                progress?.Invoke(models);
                await Awaitable.NextFrameAsync();
                if (parent == null) return;
            }
        }

        /// <summary>The pictures of those who stand as their card, the nearest first.</summary>
        public async Awaitable BringPictures(Func<(double x, double z)> from)
        {
            while (NearestTo(from(), r => r.Model == null && !r.PictureAsked) is { } next)
            {
                await GetPicture(next);
                if (parent == null) return;
                await Awaitable.WaitForSecondsAsync(0.05f);
                if (parent == null) return;
            }
        }

        public async Awaitable GetPicture(Resident r)
        {
            if (r.PictureAsked) return;
            r.PictureAsked = true;
            if (string.IsNullOrEmpty(r.Card.Picture)) return;
            byte[] file;
            try { file = await server.GetBytes(r.Card.Picture + "?pictures=png"); }
            catch (ServerException) { return; } // (it keeps its plain card)
            if (parent == null) return;
            var picture = new Texture2D(2, 2, TextureFormat.RGBA32, true) { name = r.Card.Name, anisoLevel = 8, wrapMode = TextureWrapMode.Clamp };
            if (!picture.LoadImage(file, true)) return;
            r.Picture = picture;
            if (r.Stand != null) r.Stand.GetComponent<MeshRenderer>().material.SetTexture(Picture, picture);
        }

        private async Awaitable Fetch(Resident r)
        {
            var battle = await server.Get<BattleCard>(r.Card.Battle);
            var form = battle.Models.Best;
            if (form == null || parent == null) return;
            var creature = r.Creature;
            var species = form.Species ?? battle.Species;
            if (species != null && species.HeightM != r.Card.Species?.HeightM)
            {
                (r.Ashore ?? creature).Become(species);
                r.Deep?.Become(species);
            }
            var model = await Model.Load(server, form.Url, (float)creature.Plan.HeightM, creature.Plan.Long, parent);
            if (model == null) return;
            if (parent == null)
            {
                UnityEngine.Object.Destroy(model.Stand);
                return;
            }
            model.Stand.name = r.Card.Name;
            model.Stand.transform.SetPositionAndRotation(r.Stand.transform.position, Axes.Facing(creature.Facing));
            if (creature.Plan.Mode == Gait.Swim) (r.Ashore ?? creature).Sink = model.Height * 0.65; // a swimmer shows its back and head above the water
            r.Battle = battle;
            r.Animator = new CreatureAnimator(model, creature.Plan);
            r.Animator.Swims = r.Under;
            r.Animator.Life = new CreatureLife(model, species?.DexId ?? 0, assets);
            r.Model = model;
            UnityEngine.Object.Destroy(r.Stand);
            r.Stand = null;
            models++;
        }

        private Resident NearestTo((double x, double z) at, Func<Resident, bool> which) =>
            Residents.Where(which).OrderBy(r => Maths.Hypot(r.Creature.X - at.x, r.Creature.Z - at.z) - r.Creature.Plan.HeightM * 2).FirstOrDefault();

        /// <summary>The trainer's place: in the Reef its own, with `playerY` its height there.</summary>
        public void Step(double dt, double playerX, double playerZ, double playerY = 0)
        {
            foreach (var r in Present)
            {
                var c = r.Creature;
                r.Before = (c.X, c.Y, c.Z, c.Facing);
                if (!r.Away && sea != null) Zoo.Drift(c, dt, (playerX, playerY, playerZ), rng, sea);
                else if (!r.Away) Zoo.Step(c, dt, playerX, playerZ, rng, land);
                r.Hop = c.Speed > 0.1 ? (r.Hop + (float)(dt * (5 + c.Speed))) % Mathf.PI : 0;
            }
        }

        /// <summary>`eye`: where the camera is. Cards turn to it, and those far from it stand still.</summary>
        public void Draw(double share, float dt, Vector3 eye)
        {
            foreach (var r in Present)
            {
                if (r.Away) continue;
                var c = r.Creature;
                var at = Axes.Point(Maths.Lerp(r.Before.x, c.X, share), Maths.Lerp(r.Before.y, c.Y, share), Maths.Lerp(r.Before.z, c.Z, share));
                if (r.Under) at += origin + Vector3.up * (Mathf.Sin((float)c.Bob) * 0.12f);
                r.Happy = Mathf.Max(0, r.Happy - dt);
                if (r.Happy > 0) at.y += Mathf.Abs(Mathf.Sin(r.Happy * 10)) * Mathf.Min(0.35f, 0.1f + (float)c.Plan.HeightM * 0.2f);
                if (r.Model == null)
                {
                    at.y += Mathf.Sin(r.Hop) * 0.22f;
                    // (Seen from its front the card's picture reads the right way round.)
                    r.Stand.transform.SetPositionAndRotation(at, Quaternion.LookRotation(new Vector3(at.x - eye.x, 0, at.z - eye.z + 1e-4f)));
                    continue;
                }
                if (r.Grown != 1 || r.Drop > 0)
                {
                    r.Grown = Mathf.Abs(r.Grown - 1) < 0.005f ? 1 : Mathf.Lerp(r.Grown, 1, 1 - Mathf.Exp(-dt * 2.5f));
                    r.Drop = r.Drop < 0.02f ? 0 : r.Drop * Mathf.Exp(-dt * 0.6f);
                    r.Model.Stand.transform.localScale = Vector3.one * r.Grown;
                    at.y += r.Drop;
                }
                r.Model.Stand.transform.SetPositionAndRotation(at, Quaternion.Slerp(Axes.Facing(r.Before.facing), Axes.Facing(c.Facing), (float)share));
                if (dt > 0 && (at - eye).sqrMagnitude < AnimatedWithin * AnimatedWithin + r.Height * r.Height * 100) r.Animator.Update(dt, c.Speed, c.Air || c.Plan.Mode == Gait.Hover || r.Drop > 0);
            }
        }

        /// <summary>After their animations have run: a little life for the arms those leave still.</summary>
        public void Late()
        {
            foreach (var r in Residents) r.Animator?.Late();
        }

        /// <summary>The one close enough to touch, or null. `y` counts in the Reef only.</summary>
        public Resident InReach(double x, double z, double y = 0)
        {
            var nearest = Zoo.Nearest(Present.Select(r => r.Creature), x, z);
            return nearest == null || sea != null && Math.Abs(nearest.Y + nearest.Plan.HeightM / 2 - y) > 2.5 + nearest.Plan.HeightM / 2 ? null : Residents.Find(r => r.Creature == nearest);
        }

        public Resident NearestReady(double x, double z) => NearestTo((x, z), r => r.Model != null && (sea == null || r.Under));

        /// <summary>It likes that: hearts and a happy hop.</summary>
        public void Pet(Resident r)
        {
            r.Happy = 0.6f;
            Air.Beat(hearts, r.At + Vector3.up * (r.Height + 0.15f), Mathf.Min(0.6f, 0.15f + (float)r.Creature.Plan.Radius * 0.5f));
        }

        public void Follow(Resident r)
        {
            r.Creature.State = r.Creature.State == CreatureState.Follow ? CreatureState.Idle : CreatureState.Follow;
            r.Creature.Timer = 1;
        }
    }
}
