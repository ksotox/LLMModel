using System;

namespace Anthropomorphic.Rules
{
    /// <summary>A species' real size and build, as the API gives it (contracts/openapi.yaml, Species).</summary>
    public sealed class Species
    {
        /// <summary>Its National Pokédex number.</summary>
        public int DexId;
        public double HeightM;
        public double WeightKg;
        public string Shape = "";
        public string[] Types = Array.Empty<string>();
        public bool Levitates;
    }

    /// <summary>How it gets about: on two legs, on four, sliding, swimming, flying, floating or bouncing along.</summary>
    public enum Gait { Walk, Quad, Slither, Swim, Fly, Hover, Hop }

    /// <summary>
    /// How big things are drawn. Real heights run from 10 cm to 100 m, too wide for one screen: `Anchor` stays as it is and the
    /// rest is pulled towards it on a power curve, within limits. Taller in life is still taller on screen.
    /// </summary>
    public readonly struct DrawnSizes
    {
        public readonly double Anchor, Power, Min, Max;

        public DrawnSizes(double anchor, double power, double min, double max) { Anchor = anchor; Power = power; Min = min; Max = max; }

        public static readonly DrawnSizes Sanctuary = new DrawnSizes(BodyPlan.TrainerHeight, 0.55, 0.3, 7);
        public static readonly DrawnSizes Battle = new DrawnSizes(1, 0.5, 0.3, 6);

        /// <summary>The height (m) something `real` metres tall is drawn at.</summary>
        public double Height(double real) => real > 0 ? Maths.Clamp(Anchor * Math.Pow(real / Anchor, Power), Min, Max) : Anchor;
    }

    /// <summary>
    /// How a creature is built and how fast it goes, from its size and build (the reference: public/js/creature/body.js).
    /// Walking speed follows the size of the legs, as it does for real animals.
    /// </summary>
    public sealed class BodyPlan
    {
        /// <summary>The trainer (m): the Sanctuary's scale.</summary>
        public const double TrainerHeight = 1.75;
        private const double G = 9.81;

        /// <summary>The height it is drawn at (m).</summary>
        public readonly double HeightM;
        public readonly double WeightKg;
        public readonly Gait Mode;

        /// <summary>Serpents and fish: the Pokédex size is their length, not their height.</summary>
        public readonly bool Long;
        public readonly double WalkSpeed, RunSpeed;

        /// <summary>A flyer that lands to rest.</summary>
        public readonly bool Perches;
        public readonly double HoverHeight;

        /// <summary>A flyer's height above the ground.</summary>
        public readonly double Cruise;

        /// <summary>How far its body reaches from its centre, on the ground.</summary>
        public readonly double Radius;

        /// <param name="mode">How it gets about, when that is already settled (else from its build).</param>
        public BodyPlan(Species species, DrawnSizes sizes, double unknownHeight = 0.8, Gait? mode = null)
        {
            HeightM = species != null && species.HeightM > 0 ? sizes.Height(species.HeightM) : unknownHeight;
            WeightKg = species != null && species.WeightKg > 0 ? species.WeightKg : 30 * Math.Pow(HeightM, 3);
            Mode = mode ?? GaitOf(species);
            Long = species?.Shape == "squiggle" || species?.Shape == "fish";
            // Legs: about half the height of a biped, a little more of a four-legged one.
            double leg = HeightM * (Mode == Gait.Quad ? 0.55 : 0.45);
            double pace = Math.Sqrt(G * HeightM);
            switch (Mode)
            {
                case Gait.Slither: WalkSpeed = 0.12 * pace; RunSpeed = WalkSpeed * 2.2; break;
                case Gait.Swim: WalkSpeed = 0.3 * pace; RunSpeed = WalkSpeed * 2.5; break;
                case Gait.Fly: WalkSpeed = 0.6 * Math.Sqrt(G * Math.Max(HeightM, 0.3)) + 0.8; RunSpeed = WalkSpeed * 2; break;
                case Gait.Hover: WalkSpeed = 0.3 * pace + 0.3; RunSpeed = WalkSpeed * 2; break;
                case Gait.Hop: WalkSpeed = 0.35 * pace; RunSpeed = WalkSpeed * 2.4; break;
                default: WalkSpeed = Math.Sqrt(G * leg * 0.25); RunSpeed = Math.Sqrt(G * leg * 2.5); break; // Froude 0.25 and 2.5
            }
            Perches = Mode == Gait.Fly && species?.Shape != "squiggle";
            HoverHeight = Mode == Gait.Hover ? Maths.Clamp(HeightM * 0.35, 0.15, 3) : 0;
            Cruise = Mode == Gait.Fly ? Maths.Clamp(1.6 + HeightM * 1.2, 2, 30) : 0;
            Radius = HeightM * (Long ? 0.32 : Mode == Gait.Quad ? 0.4 : Mode == Gait.Fly ? 0.45 : 0.3);
        }

        /// <summary>How it moves, from its body shape, types and abilities.</summary>
        public static Gait GaitOf(Species species)
        {
            if (species == null) return Gait.Walk;
            bool Is(string type) => species.Types != null && Array.Exists(species.Types, t => string.Equals(t, type, StringComparison.OrdinalIgnoreCase));
            bool flying = Is("flying");
            bool water = Is("water");
            if (species.Levitates) return Gait.Hover;
            switch (species.Shape)
            {
                case "fish": return Gait.Swim;
                case "squiggle": return water ? Gait.Swim : flying ? Gait.Fly : Gait.Slither;
                case "wings": return flying ? Gait.Fly : Gait.Walk;
                case "bug-wings": return Gait.Fly;
                case "tentacles": return water ? Gait.Swim : Gait.Hover;
                case "upright": case "humanoid": return flying ? Gait.Fly : Gait.Walk;
                case "quadruped": return Gait.Quad;
                case "ball": case "blob": case "arms": return flying || Is("ghost") ? Gait.Hover : Gait.Hop;
                default: return Gait.Walk; // legs, heads, armor, unknown
            }
        }

        /// <summary>Gait cycles a second at `speed` (m/s): steps, wing beats, body waves or bounces. Small ones step quickly.</summary>
        public double GaitRate(double speed)
        {
            double h = Math.Max(0.1, HeightM);
            switch (Mode)
            {
                case Gait.Fly: return Maths.Clamp(2.2 / Math.Sqrt(h), 0.5, 14) * (speed > 0.2 ? 1 : 0.75);
                case Gait.Hover: return Maths.Clamp(0.9 / Math.Sqrt(h), 0.25, 2.5);
                case Gait.Slither: case Gait.Swim: return Maths.Clamp(0.3 + speed / (h * 0.9), 0.25, 6);
                case Gait.Hop: return speed > 0.1 ? Maths.Clamp(speed / (h * 0.9), 0.6, 6) : 0;
                default: return speed > 0.05 ? Maths.Clamp(speed / (h * (Mode == Gait.Quad ? 1.1 : 0.85)), 0.3, 8) : 0; // (a cycle: two steps)
            }
        }
    }

    /// <summary>A fighter's body on the field. `Air`: how high a flyer or levitator floats (drawn only).</summary>
    public sealed class BodyInBattle
    {
        public double Height = 1.05, Radius = 0.45, Speed = 1, Gravity = 1, Air;

        /// <summary>
        /// The scale of a battle: real metres, unless the taller Pokémon is taller than the field allows; then both shrink
        /// together, so they stay to scale with each other.
        /// </summary>
        public static double ScaleFor(double heightA, double heightB, double tallestAllowed = 2.4) => Math.Min(1, tallestAllowed / Math.Max(0.1, Math.Max(heightA, heightB)));

        /// <summary>Light and flying Pokémon are quicker, heavy ones slower; flyers and levitators fall slowly from a jump.</summary>
        public static BodyInBattle Of(BodyPlan plan, double scale = 1)
        {
            double height = plan.HeightM * scale;
            double weight = 1.1 - 0.06 * Math.Log(Math.Max(0.5, plan.WeightKg) / 10, 2);
            return new BodyInBattle
            {
                Height = height,
                Radius = Maths.Clamp(plan.Radius * scale, 0.22, 1.3),
                Speed = Maths.Clamp(Quickness(plan.Mode) * weight, 0.8, 1.2),
                Gravity = plan.Mode == Gait.Fly ? 0.4 : plan.Mode == Gait.Hover ? 0.55 : 1,
                Air = plan.Mode == Gait.Fly ? Maths.Clamp(0.25 + height * 0.25, 0.3, 0.9)
                    : plan.Mode == Gait.Hover ? Maths.Clamp(plan.HoverHeight * scale, 0.1, 0.5)
                    : plan.Mode == Gait.Swim ? Maths.Clamp(height * 0.06, 0.05, 0.25) : 0,
            };
        }

        private static double Quickness(Gait mode)
        {
            switch (mode)
            {
                case Gait.Fly: return 1.12;
                case Gait.Quad: return 1.08;
                case Gait.Slither: return 0.9;
                case Gait.Swim: return 0.92;
                case Gait.Hop: return 0.96;
                default: return 1;
            }
        }
    }
}
