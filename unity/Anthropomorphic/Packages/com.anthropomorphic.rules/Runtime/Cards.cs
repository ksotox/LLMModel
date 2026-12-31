using System;

namespace Anthropomorphic.Rules
{
    // A card's battle data, named as in the API (contracts/openapi.yaml, BattleData), so its JSON reads straight into these.

    public sealed class CardBattle
    {
        public double Hp;
        public string[] Types = Array.Empty<string>();
        public Attack[] Attacks = Array.Empty<Attack>();
        public Ability[] Abilities = Array.Empty<Ability>();
        public Matchup[] Weaknesses = Array.Empty<Matchup>();
        public Matchup[] Resistances = Array.Empty<Matchup>();

        internal double HpOrDefault => Math.Max(10, Hp == 0 || double.IsNaN(Hp) ? 60 : Hp);

        internal string[] TypesOrDefault => Types != null && Types.Length > 0 ? Types : new[] { "Colorless" };
    }

    public sealed class Attack
    {
        public string Name = "";
        public string[] Cost = Array.Empty<string>();
        public Damage Damage = new Damage();
        public string Effect = "";

        public int EnergyCost => Cost?.Length ?? 0;

        internal double BaseDamage => Damage?.Base ?? 0;

        internal bool Heals => Effect != null && Effect.IndexOf("heal", StringComparison.OrdinalIgnoreCase) >= 0;
    }

    public sealed class Damage
    {
        public double Base;

        /// <summary>"+" ("30+") and "x" ("20×") flip coins; null does not.</summary>
        public string Mod;

        public string Text = "";
    }

    public sealed class Ability
    {
        public string Name = "";
        public string Effect = "";
    }

    /// <summary>A weakness (×Mult or +Add) or a resistance (−Sub) to one card type.</summary>
    public sealed class Matchup
    {
        public string Type = "";
        public string Value = "";
        public double? Mult;
        public double? Add;
        public double? Sub;

        internal static Matchup Against(Matchup[] all, string[] attackerTypes)
        {
            if (all == null) return null;
            foreach (var m in all)
            {
                if (Array.IndexOf(attackerTypes, m.Type) >= 0) return m;
            }
            return null;
        }
    }

    /// <summary>The weather and what it does, the same in both kinds of battle.</summary>
    public static class Weather
    {
        public const string Clear = "clear", Sun = "sun", Rain = "rain", Sand = "sand", Snow = "snow";
        public const double SandDamage = 10;
        internal const double SnowGuard = 10;

        public static bool IsKnown(string kind) => kind == Clear || kind == Sun || kind == Rain || kind == Sand || kind == Snow;

        /// <summary>How the weather changes an attack before weakness and resistance: ×1.5, ×0.5 or ×1.</summary>
        public static double Boost(string weather, string[] attackerTypes)
        {
            bool fire = Array.IndexOf(attackerTypes, "Fire") >= 0;
            bool water = Array.IndexOf(attackerTypes, "Water") >= 0;
            if (weather == Sun) return fire ? 1.5 : water ? 0.5 : 1;
            if (weather == Rain) return water ? 1.5 : fire ? 0.5 : 1;
            return 1;
        }

        /// <summary>A sandstorm doesn't hurt Fighting (the card game's Rock and Ground) or Metal types.</summary>
        public static bool SandProof(string[] types) => Array.IndexOf(types, "Fighting") >= 0 || Array.IndexOf(types, "Metal") >= 0;
    }
}
