using System;
using System.Text.RegularExpressions;

namespace Anthropomorphic.Rules
{
    /// <summary>
    /// Which parts of a Pokémon's model are its eyes and which are fire, told by the names the game models give them.
    /// The reference: public/js/creature/blink.js and flames.js.
    /// </summary>
    public static class Looks
    {
        private const RegexOptions Any = RegexOptions.IgnoreCase | RegexOptions.CultureInvariant;

        /// <summary>A material (by its name or its picture's) that draws eyes, but not a separate iris or brows.</summary>
        public static bool IsEye(string material, string picture)
        {
            string text = $"{material} {picture}";
            return Regex.IsMatch(text, "eye", Any) && !Regex.IsMatch(text, "iris|brow|lash|lid|eyeball_?shine|highlight", Any);
        }

        /// <summary>A material that is fire. (Ponyta's and Rapidash's burning manes and tails are their "Hair".)</summary>
        public static bool IsFlame(string material, string picture, int dexId)
        {
            string text = $"{material} {picture}";
            return Regex.IsMatch(text, "fire|flame|blaze|ember", Any) || ((dexId == 77 || dexId == 78) && Regex.IsMatch(text, "hair", Any));
        }

        /// <summary>Charmander, Charmeleon and Charizard: when no part is named as fire, the tip of the tail burns.</summary>
        public static bool TailBurns(int dexId) => dexId >= 4 && dexId <= 6;
    }

    /// <summary>When eyes blink: every 2.5 to 6 seconds (now and then twice in a row), shut for about 0.16 s.</summary>
    public sealed class BlinkTimer
    {
        private const double Length = 0.16;
        private readonly Rng rng;
        private double wait;
        private double into = -1; // seconds into the blink, or -1 between two

        public BlinkTimer(Rng rng)
        {
            this.rng = rng;
            wait = 1 + rng.Next() * 3;
        }

        /// <summary>How shut the eyes are, 0 to 1.</summary>
        public double Step(double dt)
        {
            if (into < 0)
            {
                wait -= dt;
                if (wait > 0) return 0;
                into = 0;
            }
            into += dt;
            if (into < Length) return 1 - Math.Abs(into / Length * 2 - 1);
            into = -1;
            wait = rng.Next() < 0.15 ? 0.12 : 2.5 + rng.Next() * 3.5;
            return 0;
        }
    }
}
