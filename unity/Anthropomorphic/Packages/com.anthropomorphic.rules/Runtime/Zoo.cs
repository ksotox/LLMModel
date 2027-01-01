using System;
using System.Collections.Generic;

namespace Anthropomorphic.Rules
{
    /// <summary>A part of the Sanctuary where some types of Pokémon live. Ring: they keep at least this far from its middle.</summary>
    public sealed class Habitat
    {
        public string Id = "", Name = "";
        public string[] Types = Array.Empty<string>();
        public double X, Z, Radius, Ring;
    }

    /// <summary>Where one Pokémon starts, and its build. Index: which of the cards it is.</summary>
    public sealed class Home
    {
        public int Index;
        public Habitat Habitat;
        public double X, Z;
        public BodyPlan Plan;
    }

    public enum CreatureState { Idle, Wander, Follow }

    /// <summary>The land as creatures see it.</summary>
    public interface ICreatureLand
    {
        double HeightAt(double x, double z);

        double? WaterAt(double x, double z);

        /// <summary>Whether a creature that moves this way can't be at (x, z).</summary>
        bool Blocked(double x, double z, Gait mode);
    }

    /// <summary>A Pokémon living in the Sanctuary.</summary>
    public sealed class Creature
    {
        public BodyPlan Plan { get; private set; }
        public double HomeX { get; private set; }
        public double HomeZ { get; private set; }
        public double X, Y, Z, Facing, Speed, Timer;

        /// <summary>Metres above the ground, flying or floating.</summary>
        public double Alt;
        public bool Air;
        public CreatureState State = CreatureState.Idle;

        /// <summary>Metres under the surface a swimmer's feet are; null: a guess from its size (known once its model is).</summary>
        public double? Sink;
        internal (double x, double z)? Target;
        internal double TargetY;

        /// <summary>In the Reef: where it is in its gentle bobbing (radians).</summary>
        public double Bob;

        public Creature(Home home, int id)
        {
            Plan = home.Plan;
            X = HomeX = home.X;
            Z = HomeZ = home.Z;
            Alt = Plan.Mode == Gait.Hover ? Plan.HoverHeight : 0;
            Timer = 1 + id % 5 * 0.7;
        }

        /// <summary>The land changed: it lives here now. `go`: where it stood is no place for it any more, so it is there at once.</summary>
        public void Settle(double x, double z, bool go)
        {
            HomeX = x;
            HomeZ = z;
            if (!go) return;
            (X, Z) = (x, z);
            Target = null;
            State = CreatureState.Idle;
            Speed = 0;
        }

        /// <summary>
        /// Its model turns out to be another form, of another size (a Gigantamax). It keeps to the home it has: what lives on land
        /// doesn't become a swimmer, nor the other way round.
        /// </summary>
        public void Become(Species species)
        {
            var plan = new BodyPlan(species, DrawnSizes.Sanctuary, 1);
            bool swims = Plan.Mode == Gait.Swim;
            Plan = plan.Mode == Gait.Swim == swims ? plan : new BodyPlan(species, DrawnSizes.Sanctuary, 1, swims ? Gait.Swim : Gait.Walk);
        }
    }

    /// <summary>Where each of your Pokémon lives, and how it behaves (the reference: public/js/sanctuary/zoo.js, which explains it).</summary>
    public static class Zoo
    {
        private const double Follow = 4.6, Roam = 6, Keep = 2.4, CatchUp = 14, Climb = 2.5;

        /// <summary>The creature nearest (x, z) within `reach` metres of its body (a Wailord can be reached from its side), or null.</summary>
        public static Creature Nearest(IEnumerable<Creature> creatures, double x, double z, double reach = 3.2)
        {
            Creature best = null;
            double nearest = double.PositiveInfinity;
            foreach (var c in creatures)
            {
                double d = Maths.Hypot(c.X - x, c.Z - z) - c.Plan.Radius;
                if (d > reach || d >= nearest) continue;
                best = c;
                nearest = d;
            }
            return best;
        }

        /// <summary>The habitat of a card's first type, or the last one (the meadow).</summary>
        public static Habitat HabitatFor(IReadOnlyList<Habitat> habitats, IReadOnlyList<string> types)
        {
            foreach (var h in habitats) if (types.Count > 0 && Array.IndexOf(h.Types, types[0]) >= 0) return h;
            return habitats[habitats.Count - 1];
        }

        /// <summary>
        /// One home per different Pokémon (by name), never on the plaza, spaced by size; swimmers in the water. The same cards give
        /// the same homes. `blocked`: where nothing can stand. `water`: deep enough to swim in.
        /// </summary>
        public static List<Home> Homes(IReadOnlyList<(string name, string[] types, Species species)> cards, IReadOnlyList<Habitat> habitats,
            Func<double, double, bool> blocked, Func<double, double, bool> water, double plaza = 8, uint seed = 7)
        {
            var rng = new Rng(seed);
            var seen = new HashSet<string>();
            var homes = new List<Home>();
            Habitat shore = null;
            foreach (var h in habitats) if (h.Id == "shore") shore = h;
            for (int i = 0; i < cards.Count; i++)
            {
                var (name, types, species) = cards[i];
                if (string.IsNullOrEmpty(name) || !seen.Add(name.ToLowerInvariant())) continue;
                var plan = new BodyPlan(species, DrawnSizes.Sanctuary, 1);
                bool swims = plan.Mode == Gait.Swim && water != null;
                var habitat = swims ? shore : HabitatFor(habitats, types);
                (double x, double z)? spot = null;
                for (int tries = 0; tries < 90 && spot == null; tries++)
                {
                    double a = rng.Next() * Math.PI * 2;
                    double d = !swims && habitat.Ring > 0 ? habitat.Ring + rng.Next() * (habitat.Radius - habitat.Ring) : Math.Sqrt(rng.Next()) * habitat.Radius;
                    double x = habitat.X + Math.Cos(a) * d;
                    double z = habitat.Z + Math.Sin(a) * d;
                    if (Maths.Hypot(x, z) < plaza) continue;
                    if (swims ? !WaterAllRound(water, x, z, plan.Radius * (1 - tries / 90.0)) : blocked(x, z)) continue;
                    if (homes.Exists(o => Maths.Hypot(o.X - x, o.Z - z) < Math.Max(2.2, o.Plan.Radius + plan.Radius + 1))) continue;
                    spot = (x, z);
                }
                var at = spot ?? (habitat.X, habitat.Z + habitat.Radius + 2 + homes.Count * 0.5);
                homes.Add(new Home { Index = i, Habitat = habitat, X = at.x, Z = at.z, Plan = plan });
            }
            return homes;
        }

        private static bool WaterAllRound(Func<double, double, bool> water, double x, double z, double reach) =>
            water(x, z) && water(x + reach, z) && water(x - reach, z) && water(x, z + reach) && water(x, z - reach);

        /// <summary>One step: it idles, wanders near its home, or follows the trainer, at the pace its size and build allow.</summary>
        public static void Step(Creature c, double dt, double playerX, double playerZ, Rng rng, ICreatureLand land)
        {
            var plan = c.Plan;
            (double x, double z)? goal = null;
            double pace = Math.Min(4, Math.Max(0.5, plan.WalkSpeed));
            if (c.State == CreatureState.Follow)
            {
                double d = Maths.Hypot(playerX - c.X, playerZ - c.Z);
                double follow = Math.Max(Follow, Math.Min(plan.RunSpeed, 9));
                if (d > Keep + plan.Radius)
                {
                    goal = (playerX, playerZ);
                    pace = d > CatchUp + plan.Radius ? follow * 1.6 : follow;
                }
            }
            else
            {
                goal = Wander(c, dt, rng);
            }
            c.Speed = 0;
            // A flyer takes off before it sets out, and only moves once it's up.
            bool grounded = plan.Mode == Gait.Fly && goal != null && c.Alt < 0.4 * plan.Cruise;
            if (goal != null && !grounded) Go(c, dt, goal.Value, pace, land);
            else if (c.State == CreatureState.Follow) c.Facing += Maths.Turn(c.Facing, Math.Atan2(playerX - c.X, playerZ - c.Z)) * Math.Min(1, dt * 6);
            Rise(c, dt, goal != null, land);
        }

        /// <summary>
        /// One step in the Reef, where everyone swims: it hangs in the water, drifts to places near its home, up and down too, or follows
        /// the trainer.
        /// </summary>
        public static void Drift(Creature c, double dt, (double x, double y, double z) player, Rng rng, World.Reef reef)
        {
            double h = c.Plan.HeightM;
            double pace = Math.Min(4, Math.Max(0.6, 0.3 * Math.Sqrt(9.81 * h)));
            (double x, double y, double z)? goal = null;
            if (c.State == CreatureState.Follow)
            {
                double d = Maths.Hypot(player.x - c.X, player.y - c.Y, player.z - c.Z) - c.Plan.Radius;
                if (d > Keep)
                {
                    goal = (player.x, player.y + 0.3, player.z);
                    pace = d > CatchUp ? Follow * 1.6 : Follow;
                }
            }
            else
            {
                c.Timer -= dt;
                if (c.State == CreatureState.Idle && c.Timer <= 0)
                {
                    double a = rng.Next() * Math.PI * 2;
                    double d = 1 + rng.Next() * Roam;
                    double x = c.HomeX + Math.Cos(a) * d;
                    double z = c.HomeZ + Math.Sin(a) * d;
                    c.Target = (x, z);
                    c.TargetY = Math.Min(reef.Top - 1, reef.HeightAt(x, z) + 0.8 + rng.Next() * 4);
                    c.State = CreatureState.Wander;
                    c.Timer = 9;
                }
                else if (c.State == CreatureState.Wander)
                {
                    if (c.Target is { } to && Maths.Hypot(to.x - c.X, c.TargetY - c.Y, to.z - c.Z) >= 0.3 && c.Timer > 0) goal = (to.x, c.TargetY, to.z);
                    else
                    {
                        c.State = CreatureState.Idle;
                        c.Timer = 1.5 + rng.Next() * 4;
                    }
                }
            }
            c.Speed = 0;
            if (goal is { } there) SwimTo(c, dt, there, pace, reef);
            // Under the surface (a big one keeps lower) and over the seabed.
            c.Y = Math.Max(reef.HeightAt(c.X, c.Z) + 0.5, Math.Min(reef.Top - 0.6 - h * 0.6, c.Y));
            c.Bob = (c.Bob + dt * 1.6) % (Math.PI * 2);
        }

        private static void SwimTo(Creature c, double dt, (double x, double y, double z) goal, double pace, World.Reef reef)
        {
            double dx = goal.x - c.X;
            double dy = goal.y - c.Y;
            double dz = goal.z - c.Z;
            double d = Maths.Hypot(dx, dy, dz);
            if (d == 0) d = 1;
            double step = Math.Min(d, pace * dt);
            double x = c.X + dx / d * step;
            double y = c.Y + dy / d * step;
            double z = c.Z + dz / d * step;
            if (reef.Blocked(x, y, z, 0.6))
            {
                if (c.State == CreatureState.Wander) { c.State = CreatureState.Idle; c.Timer = 1; }
                return;
            }
            (c.X, c.Y, c.Z) = (x, y, z);
            c.Speed = step / dt;
            if (Maths.Hypot(dx, dz) > 0.05) c.Facing += Maths.Turn(c.Facing, Math.Atan2(dx, dz)) * Math.Min(1, dt * 6);
        }

        private static (double x, double z)? Wander(Creature c, double dt, Rng rng)
        {
            c.Timer -= dt;
            if (c.State == CreatureState.Idle && c.Timer <= 0)
            {
                double a = rng.Next() * Math.PI * 2;
                double d = 1 + rng.Next() * (Roam + c.Plan.Radius * 2);
                c.Target = (c.HomeX + Math.Cos(a) * d, c.HomeZ + Math.Sin(a) * d);
                c.State = CreatureState.Wander;
                c.Timer = 8 + c.Plan.Radius * 2;
                return null;
            }
            if (c.State != CreatureState.Wander) return null;
            if (c.Target is { } to && Maths.Hypot(to.x - c.X, to.z - c.Z) >= 0.3 && c.Timer > 0) return to;
            c.State = CreatureState.Idle;
            c.Timer = 1.5 + rng.Next() * 4;
            return null;
        }

        private static void Go(Creature c, double dt, (double x, double z) goal, double pace, ICreatureLand land)
        {
            double dx = goal.x - c.X;
            double dz = goal.z - c.Z;
            double d = Maths.Hypot(dx, dz);
            if (d == 0) d = 1;
            double step = Math.Min(d, pace * dt);
            double x = c.X + dx / d * step;
            double z = c.Z + dz / d * step;
            if (land.Blocked(x, z, c.Plan.Mode))
            {
                if (c.State == CreatureState.Wander) { c.State = CreatureState.Idle; c.Timer = 1; } // turn back
                return;
            }
            c.X = x;
            c.Z = z;
            c.Speed = step / dt;
            c.Facing += Maths.Turn(c.Facing, Math.Atan2(dx, dz)) * Math.Min(1, dt * (8 / (1 + c.Plan.Radius))); // big bodies turn slowly
        }

        /// <summary>How high it is: flyers cruise (lower beside the trainer) and land to rest, levitators float, swimmers lie in the water.</summary>
        private static void Rise(Creature c, double dt, bool going, ICreatureLand land)
        {
            var plan = c.Plan;
            double alt = plan.Mode == Gait.Hover ? plan.HoverHeight : 0;
            if (plan.Mode == Gait.Fly)
            {
                bool follows = c.State == CreatureState.Follow;
                alt = !going && !follows && plan.Perches ? 0 : follows ? Math.Min(plan.Cruise, 1.2 + plan.HeightM * 0.6) : plan.Cruise;
            }
            double climb = Climb * (1 + plan.HeightM * 0.3) * dt;
            c.Alt += Maths.Clamp(alt - c.Alt, -climb, climb);
            c.Air = plan.Mode == Gait.Fly && c.Alt > 0.05;
            double? level = plan.Mode == Gait.Swim ? land.WaterAt(c.X, c.Z) : null;
            c.Y = level is { } surface ? surface - (c.Sink ?? plan.HeightM * (plan.Long ? 0.15 : 0.4)) : land.HeightAt(c.X, c.Z) + c.Alt;
        }
    }
}
