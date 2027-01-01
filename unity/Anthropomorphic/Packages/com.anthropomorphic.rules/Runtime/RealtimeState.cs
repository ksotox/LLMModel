using System;
using System.Collections.Generic;

namespace Anthropomorphic.Rules.RealTime
{
    public enum MoveKind { Projectile, Melee, Rush, Heal, Charge, Boost }

    /// <summary>What a fighter can do: a printed attack, its ability as a power-up, or the free quick strike.</summary>
    public sealed class Move
    {
        public string Name;
        public MoveKind Kind;
        public string Type;
        public double Damage;
        public int Shots;
        public double Bonus = 1;
        public double Energy;
        public double Cooldown;
        public double Startup;
        public double Recovery;
        public bool Once;
        public bool Basic;

        private static readonly HashSet<string> Ranged = new HashSet<string> { "Fire", "Water", "Lightning", "Psychic", "Grass", "Dragon", "Fairy" };

        /// <summary>Whether attacks of this type fly (the others strike close up).</summary>
        public static bool FliesFor(string type) => Ranged.Contains(type);

        internal Move WithDamage(double damage)
        {
            var copy = (Move)MemberwiseClone();
            copy.Damage = damage;
            return copy;
        }

        /// <summary>The (up to) four moves of a card: its printed attacks, its first ability, and a free quick strike.</summary>
        public static Move[] Of(CardBattle card)
        {
            card ??= new CardBattle();
            string type = card.TypesOrDefault[0];
            var moves = new List<Move>();
            foreach (var attack in card.Attacks ?? Array.Empty<Attack>())
            {
                if (moves.Count == 3) break;
                moves.Add(FromAttack(attack, type));
            }
            if (card.Abilities != null && card.Abilities.Length > 0)
            {
                moves.Add(new Move { Name = card.Abilities[0].Name, Kind = MoveKind.Boost, Type = type, Cooldown = 999, Startup = 0.2, Recovery = 0.2, Once = true });
            }
            if (moves.Count < 4)
            {
                moves.Add(new Move { Name = "Quick Strike", Kind = MoveKind.Melee, Type = type, Damage = 20, Shots = 1, Cooldown = 0.7, Startup = 0.1, Recovery = 0.2, Basic = true });
            }
            return moves.ToArray();
        }

        private static Move FromAttack(Attack attack, string type)
        {
            int symbols = attack.EnergyCost;
            double damage = attack.BaseDamage;
            string name = attack.Name?.Trim() ?? "";
            bool rush = damage > 0 && type == "Fire"
                && (name.Equals("flame charge", StringComparison.OrdinalIgnoreCase) || name.Equals("flame wheel", StringComparison.OrdinalIgnoreCase));
            double cooldown = 0.6 + symbols * 0.5;
            double startup = 0.12 + symbols * 0.05;
            return new Move
            {
                Name = attack.Name,
                Kind = rush ? MoveKind.Rush : damage > 0 ? (Ranged.Contains(type) ? MoveKind.Projectile : MoveKind.Melee) : attack.Heals ? MoveKind.Heal : MoveKind.Charge,
                Type = type,
                Damage = damage,
                Shots = attack.Damage?.Mod == "x" ? 3 : 1, // "20×": three shots in a fan
                Bonus = attack.Damage?.Mod == "+" ? 1.5 : 1, // "30+": half again on average
                Energy = Math.Min(RealtimeBattle.EnergyMax, symbols * 20),
                Cooldown = rush ? Math.Max(3, cooldown) : cooldown,
                Startup = rush ? Math.Max(0.18, startup) : startup,
                Recovery = rush ? 0.3 : 0.22,
            };
        }
    }

    /// <summary>What a side wants this step. MoveX, MoveZ: a direction in the world, up to 1 long. Use: a move's place, or null.</summary>
    public struct Intent
    {
        public double MoveX;
        public double MoveZ;
        public bool Jump;
        public bool Dodge;
        public int? Use;
    }

    /// <summary>A trunk or a rock: nobody walks through it, and shots stop on it. One lower than H is cleared by a jump.</summary>
    public readonly struct Obstacle
    {
        public readonly double X, Z, R, H;

        public Obstacle(double x, double z, double r, double h = double.PositiveInfinity) { X = x; Z = z; R = r; H = h; }

        internal bool IsUsable => IsFinite(X) && IsFinite(Z) && IsFinite(R) && R > 0;

        private static bool IsFinite(double v) => !double.IsNaN(v) && !double.IsInfinity(v);
    }

    /// <summary>The field: its radius, whether a wall holds you in, and how it closes in (from second, to radius).</summary>
    public sealed class ArenaRules
    {
        public readonly double Radius;
        public readonly bool Wall;
        public readonly (double at, double radius)[] Shrink;

        private ArenaRules(double radius, bool wall, params (double, double)[] shrink) { Radius = radius; Wall = wall; Shrink = shrink; }

        private static readonly ArenaRules Walled = new ArenaRules(5.8, true);
        private static readonly ArenaRules League = new ArenaRules(5.8, true, (30, 5.0), (55, 4.2), (80, 3.5));
        private static readonly ArenaRules Floating = new ArenaRules(10.3, false); // the deck's edge: off it is a ring-out

        public static ArenaRules Of(string arena) => arena == "league" ? League : arena == "floating" ? Floating : Walled;
    }

    /// <summary>How well the computer plays.</summary>
    public sealed class Difficulty
    {
        public readonly double Reaction, Error, Aggression, Dodge, Think;

        private Difficulty(double reaction, double error, double aggression, double dodge, double think) { Reaction = reaction; Error = error; Aggression = aggression; Dodge = dodge; Think = think; }

        public static readonly Difficulty Easy = new Difficulty(0.45, 0.35, 0.35, 0.2, 0.35);
        public static readonly Difficulty Normal = new Difficulty(0.28, 0.18, 0.6, 0.5, 0.22);
        public static readonly Difficulty Hard = new Difficulty(0.17, 0.07, 0.85, 0.8, 0.12);

        public static Difficulty Of(string name) => name == "easy" ? Easy : name == "hard" ? Hard : Normal;
    }

    /// <summary>The move being made: winding up, going off (`Fired`), recovering.</summary>
    public sealed class MoveInProgress
    {
        public int Index;
        public double T;
        public bool Fired;
        internal double RushX, RushZ;
        internal bool RushHit;
    }

    /// <summary>One Pokémon in a real-time battle.</summary>
    public sealed class RealtimeFighter
    {
        public readonly int Side;
        public readonly string Name;
        public readonly string[] Types;
        public readonly Matchup[] Weaknesses, Resistances;
        public readonly double MaxHp;
        public readonly BodyInBattle Body;
        public readonly Move[] Moves;
        public readonly double[] Cooldowns = new double[4];
        public double Hp, X, Y, Z, Vx, Vy, Vz, Facing;
        public double Energy = 40;
        public MoveInProgress Action;
        public int Dodges = 2;

        /// <summary>Seconds left of a dodge and its recovery.</summary>
        public double DodgeT;
        public bool AirDashing;
        public double Invulnerable, Stun, Down, Boost;

        /// <summary>Fell off the deck.</summary>
        public bool Out;
        public double Dealt;
        public int Hits, Dodged;

        internal double DodgeX, DodgeZ, DodgeJumpBuffer, SinceDodge = 99, Refill, ComboT;
        internal bool AirDashUsed;
        internal int Combo;
        internal readonly HashSet<int> UsedOnce = new HashSet<int>();

        internal RealtimeFighter(int side, string name, CardBattle card, BodyInBattle body, double x, double z)
        {
            card ??= new CardBattle();
            Side = side;
            Name = name;
            Types = card.TypesOrDefault;
            Weaknesses = card.Weaknesses;
            Resistances = card.Resistances;
            MaxHp = Hp = card.HpOrDefault;
            Body = body ?? new BodyInBattle();
            Moves = Move.Of(card);
            X = x;
            Z = z;
            Facing = Math.Atan2(-x, -z);
        }

        internal bool CanUse(int index) => Cooldowns[index] <= 0 && Energy >= Moves[index].Energy && !(Moves[index].Once && UsedOnce.Contains(index));
    }

    /// <summary>A shot in the air: it flies straight, so stepping aside dodges it.</summary>
    public sealed class Shot
    {
        public int Id, Side;
        public double X, Y, Z, Vx, Vz, Life;
        public Move Move;
    }
}
