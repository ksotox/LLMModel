using System;
using System.Collections.Generic;
using System.Linq;
using Anthropomorphic.Game.Server;
using Anthropomorphic.Rules;
using Anthropomorphic.Rules.World;
using UnityEngine;

namespace Anthropomorphic.Game.Creatures
{
    /// <summary>One of your Pokémon in the Sanctuary: the rules' creature, its card and what is drawn.</summary>
    public sealed class Resident
    {
        public RosterCard Card;
        public BattleCard Battle;
        public Creature Creature;
        public Model Model;
        public CreatureAnimator Animator;

        /// <summary>In a battle: the battle moves it, not the Sanctuary.</summary>
        public bool Away;
        internal (double x, double y, double z, double facing) Before;
    }

    /// <summary>Your Pokémon living around the Sanctuary.</summary>
    public sealed class Herd
    {
        private readonly Land land;
        private readonly Rng rng = Rng.Unseeded();

        public readonly List<Resident> Residents = new List<Resident>();

        public Herd(Land land) => this.land = land;

        /// <summary>
        /// Brings in up to `most` different Pokémon that have a 3D model, from as many habitats as it can. `progress`: how many are in.
        /// </summary>
        public async Awaitable Load(GameServer server, IReadOnlyList<RosterCard> roster, int most, Transform parent, Action<int> progress)
        {
            var chosen = new List<(RosterCard card, BattleCard battle)>();
            foreach (var card in ByTurns(roster))
            {
                if (chosen.Count == most) break;
                if (card.Species == null) continue;
                var battle = await server.Get<BattleCard>(card.Battle);
                if (battle.Models.Best != null) chosen.Add((card, battle));
            }
            var homes = Zoo.Homes(chosen.Select(c => (c.card.Name, c.card.Types, c.card.Species)).ToList(), land.World.Habitats,
                (x, z) => land.WaterAt(x, z) != null || land.Solid(x, z, 0.9), (x, z) => land.WaterAt(x, z) != null);
            foreach (var home in homes)
            {
                var (card, battle) = chosen[home.Index];
                Model model = null;
                try { model = await Model.Load(server, battle.Models.Best.Url, (float)home.Plan.HeightM, home.Plan.Long, parent); }
                catch (ServerException e) { Debug.LogWarning($"{card.Name} stays away: {e.Message}"); }
                if (model == null) continue;
                model.Stand.name = card.Name;
                var creature = new Creature(home, card.Id) { Y = land.HeightAt(home.X, home.Z) };
                if (home.Plan.Mode == Gait.Swim) creature.Sink = model.Height * 0.65; // a swimmer shows its back and head above the water
                Residents.Add(new Resident { Card = card, Battle = battle, Creature = creature, Model = model, Animator = new CreatureAnimator(model, home.Plan) });
                progress(Residents.Count);
            }
            Step(0.001, 1e6, 1e6);
            Draw(1, 0);
        }

        /// <summary>One card of each Pokémon, taking the habitats in turn.</summary>
        private static IEnumerable<RosterCard> ByTurns(IEnumerable<RosterCard> roster) =>
            roster.GroupBy(c => c.Name.ToLowerInvariant()).Select(g => g.First())
                .GroupBy(c => c.Habitat).SelectMany(g => g.Select((card, turn) => (card, turn))).OrderBy(p => p.turn).Select(p => p.card);

        public void Step(double dt, double playerX, double playerZ)
        {
            foreach (var r in Residents)
            {
                var c = r.Creature;
                r.Before = (c.X, c.Y, c.Z, c.Facing);
                if (!r.Away) Zoo.Step(c, dt, playerX, playerZ, rng, land);
            }
        }

        public void Draw(double share, float dt)
        {
            foreach (var r in Residents)
            {
                if (r.Away) continue;
                var c = r.Creature;
                r.Model.Stand.transform.SetPositionAndRotation(
                    Axes.Point(Maths.Lerp(r.Before.x, c.X, share), Maths.Lerp(r.Before.y, c.Y, share), Maths.Lerp(r.Before.z, c.Z, share)),
                    Quaternion.Slerp(Axes.Facing(r.Before.facing), Axes.Facing(c.Facing), (float)share));
                if (dt > 0) r.Animator.Update(dt, c.Speed, c.Air || c.Plan.Mode == Gait.Hover);
            }
        }

        public Resident Nearest(double x, double z) => Residents.OrderBy(r => Maths.Hypot(r.Creature.X - x, r.Creature.Z - z)).FirstOrDefault();
    }
}
