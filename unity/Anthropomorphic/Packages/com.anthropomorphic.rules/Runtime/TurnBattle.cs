using System;
using System.Collections.Generic;
using System.Linq;

namespace Anthropomorphic.Rules.TurnBased
{
    public enum ActionKind { Attack, Ability, Rest }

    public readonly struct BattleAction
    {
        public readonly ActionKind Kind;
        public readonly int Index;

        private BattleAction(ActionKind kind, int index) { Kind = kind; Index = index; }

        public static BattleAction Attack(int index) => new BattleAction(ActionKind.Attack, index);

        public static BattleAction Ability(int index) => new BattleAction(ActionKind.Ability, index);

        public static BattleAction Rest => new BattleAction(ActionKind.Rest, 0);
    }

    public sealed class Fighter
    {
        public readonly string Name;
        public readonly double MaxHp;
        public readonly string[] Types;
        public readonly Attack[] Attacks;
        public readonly Ability[] Abilities;
        public readonly Matchup[] Weaknesses;
        public readonly Matchup[] Resistances;
        public double Hp;
        public int Energy;
        public double Boost;
        public readonly HashSet<int> UsedAbilities = new HashSet<int>();
        public double Dealt;
        public int Moves;

        public Fighter(string name, CardBattle card)
        {
            card ??= new CardBattle();
            Name = name;
            MaxHp = Hp = card.HpOrDefault;
            Types = card.TypesOrDefault;
            Attacks = card.Attacks != null && card.Attacks.Length > 0
                ? card.Attacks
                : new[] { new Attack { Name = "Tackle", Cost = new[] { "Colorless" }, Damage = new Damage { Base = 20 } } };
            Abilities = card.Abilities ?? Array.Empty<Ability>();
            Weaknesses = card.Weaknesses;
            Resistances = card.Resistances;
        }
    }

    /// <summary>
    /// A turn-based battle on the card's own data (the reference: public/js/battle/engine.js). A side gains 1 energy a turn
    /// (max 6) and spends an attack's cost; "30+" and "20×" flip coins; each ability works once and powers up the next attack.
    /// </summary>
    public sealed class TurnBattle
    {
        public const int MaxEnergy = 6;
        public const int MaxRounds = 100;

        public readonly Fighter[] Fighters;
        public readonly string Weather;
        public readonly IReadOnlyList<BattleEvent> Opening;
        private readonly Rng rng;

        public TurnBattle(Fighter a, Fighter b, Rng rng, string weather = Rules.Weather.Clear)
        {
            Fighters = new[] { a, b };
            this.rng = rng;
            Turn = rng.Next() < 0.5 ? 0 : 1;
            Weather = Rules.Weather.IsKnown(weather) ? weather : Rules.Weather.Clear;
            var opening = new List<BattleEvent> { new StartEvent { First = Turn, Coin = Turn == 0 ? "heads" : "tails" } };
            StartTurn(opening);
            Opening = opening;
        }

        /// <summary>The side whose turn it is.</summary>
        public int Turn { get; private set; }

        public int Round { get; private set; } = 1;

        public bool Over { get; private set; }

        public int? Winner { get; private set; }

        private void StartTurn(List<BattleEvent> events)
        {
            var f = Fighters[Turn];
            f.Energy += Math.Min(1, MaxEnergy - f.Energy);
            events.Add(new TurnEvent { Who = Turn, Energy = f.Energy, Round = Round });
            // The sandstorm wears the Pokémon down as its turn starts, but never takes its last 10 HP.
            if (Weather == Rules.Weather.Sand && !Rules.Weather.SandProof(f.Types) && f.Hp > Rules.Weather.SandDamage)
            {
                f.Hp -= Rules.Weather.SandDamage;
                events.Add(new WeatherEvent { Kind = Rules.Weather.Sand, Who = Turn, Amount = Rules.Weather.SandDamage, Hp = f.Hp, MaxHp = f.MaxHp });
            }
        }

        /// <summary>Whether the side whose turn it is can do this now.</summary>
        public bool CanDo(BattleAction action)
        {
            if (Over) return false;
            var f = Fighters[Turn];
            switch (action.Kind)
            {
                case ActionKind.Attack: return action.Index >= 0 && action.Index < f.Attacks.Length && f.Energy >= f.Attacks[action.Index].EnergyCost;
                case ActionKind.Ability: return action.Index >= 0 && action.Index < f.Abilities.Length && !f.UsedAbilities.Contains(action.Index);
                default: return f.Energy < MaxEnergy;
            }
        }

        /// <summary>Plays one action for the side whose turn it is. Returns what happened, in order.</summary>
        public List<BattleEvent> Act(BattleAction action)
        {
            if (Over) throw new InvalidOperationException("The battle is over");
            // (Resting with full energy is allowed, as in the reference: it just gains nothing.)
            if (action.Kind != ActionKind.Rest && !CanDo(action)) throw new InvalidOperationException($"{action.Kind} {action.Index} can't be used now");
            int me = Turn;
            var f = Fighters[me];
            var foe = Fighters[1 - me];
            var events = new List<BattleEvent>();
            switch (action.Kind)
            {
                case ActionKind.Attack: PlayAttack(me, f, foe, f.Attacks[action.Index], events); break;
                case ActionKind.Ability:
                    f.UsedAbilities.Add(action.Index);
                    f.Boost = 0.5;
                    f.Moves++;
                    var ability = f.Abilities[action.Index];
                    events.Add(new UseEvent { Who = me, Kind = "ability", Name = ability.Name, Text = ability.Effect, AttackType = f.Types[0] });
                    events.Add(new BoostEvent { Who = me, Amount = 0.5 });
                    break;
                default:
                    events.Add(new UseEvent { Who = me, Kind = "rest", Name = "Rest" });
                    GainEnergy(me, f, 1, events);
                    break;
            }

            if (foe.Hp <= 0)
            {
                Over = true;
                Winner = me;
                events.Add(new KoEvent { Who = 1 - me });
                events.Add(new EndEvent { Winner = me });
                return events;
            }
            Turn = 1 - me;
            if (Turn == 0) Round++;
            if (Round > MaxRounds)
            {
                Over = true;
                double a = Fighters[0].Hp / Fighters[0].MaxHp;
                double b = Fighters[1].Hp / Fighters[1].MaxHp;
                Winner = a == b ? (int?)null : a > b ? 0 : 1;
                events.Add(new EndEvent { Winner = Winner, TimeUp = true });
                return events;
            }
            StartTurn(events);
            return events;
        }

        private void PlayAttack(int me, Fighter f, Fighter foe, Attack attack, List<BattleEvent> events)
        {
            f.Energy -= attack.EnergyCost;
            f.Moves++;
            events.Add(new UseEvent { Who = me, Kind = "attack", Name = attack.Name, Text = attack.Effect, AttackType = f.Types[0], DamageText = attack.Damage?.Text ?? "" });
            if (attack.BaseDamage > 0)
            {
                double raw = FlipCoins(attack, out var coins);
                var hit = Matchups(Scaled(raw, f), f, foe);
                if (coins != null) events.Add(new CoinsEvent { Who = me, Coins = coins });
                f.Boost = 0;
                foe.Hp = Math.Max(0, foe.Hp - hit.amount);
                f.Dealt += hit.amount;
                events.Add(new HitEvent { Who = 1 - me, Amount = hit.amount, Weakness = hit.weakness, Resisted = hit.resisted, Hp = foe.Hp, MaxHp = foe.MaxHp });
            }
            else if (attack.Heals)
            {
                double amount = Math.Min(20, f.MaxHp - f.Hp);
                f.Hp += amount;
                events.Add(new HealEvent { Who = me, Amount = amount, Hp = f.Hp, MaxHp = f.MaxHp });
            }
            else
            {
                GainEnergy(me, f, 2, events);
            }
        }

        private static void GainEnergy(int me, Fighter f, int wanted, List<BattleEvent> events)
        {
            int gained = Math.Min(wanted, MaxEnergy - f.Energy);
            f.Energy += gained;
            events.Add(new EnergyEvent { Who = me, Amount = gained, Energy = f.Energy });
        }

        private double FlipCoins(Attack attack, out bool[] coins)
        {
            double damage = attack.BaseDamage;
            coins = null;
            if (attack.Damage.Mod == "+")
            {
                coins = new[] { rng.Next() < 0.5 };
                return coins[0] ? damage * 2 : damage;
            }
            if (attack.Damage.Mod == "x")
            {
                coins = new[] { rng.Next() < 0.5, rng.Next() < 0.5, rng.Next() < 0.5 };
                return damage * coins.Count(heads => heads);
            }
            return damage;
        }

        /// <summary>With the power-up and the weather, to the nearest ten.</summary>
        private double Scaled(double raw, Fighter attacker)
        {
            if (attacker.Boost != 0) raw *= 1 + attacker.Boost;
            raw *= Rules.Weather.Boost(Weather, attacker.Types);
            return Math.Max(0, Maths.Round(raw / 10) * 10);
        }

        private (double amount, bool weakness, bool resisted) Matchups(double amount, Fighter attacker, Fighter defender)
        {
            if (amount <= 0) return (0, false, false);
            var weakness = Matchup.Against(defender.Weaknesses, attacker.Types);
            var resistance = Matchup.Against(defender.Resistances, attacker.Types);
            if (weakness != null) amount = (weakness.Mult ?? 0) != 0 ? amount * weakness.Mult.Value : amount + (weakness.Add ?? 0);
            if (resistance != null) amount -= resistance.Sub ?? 30;
            if (Weather == Rules.Weather.Snow && Array.IndexOf(defender.Types, "Water") >= 0) amount -= Rules.Weather.SnowGuard;
            return (Math.Max(0, amount), weakness != null, resistance != null);
        }

        /// <summary>Average damage of an attack by the side whose turn it is (for the computer, and to show on a button).</summary>
        public double ExpectedDamage(Attack attack)
        {
            var f = Fighters[Turn];
            bool coins = attack.Damage?.Mod == "+" || attack.Damage?.Mod == "x";
            return Matchups(Scaled(coins ? attack.BaseDamage * 1.5 : attack.BaseDamage, f), f, Fighters[1 - Turn]).amount;
        }

        /// <summary>The computer's move: a knockout if it can, else the best damage it can afford, else an ability, else rest.</summary>
        public BattleAction ComputerChoice()
        {
            var f = Fighters[Turn];
            var foe = Fighters[1 - Turn];
            var options = f.Attacks.Select((attack, index) => (attack, index, damage: ExpectedDamage(attack))).Where(o => o.attack.EnergyCost <= f.Energy).ToList();
            // (OrderBy keeps equals in order, as the reference's sort does.)
            var knockouts = options.Where(o => o.damage >= foe.Hp).OrderBy(o => o.attack.EnergyCost).ToList();
            if (knockouts.Count > 0) return BattleAction.Attack(knockouts[0].index);
            var hits = options.Where(o => o.damage > 0).OrderByDescending(o => o.damage).ToList();
            int ability = Enumerable.Range(0, f.Abilities.Length).Where(i => !f.UsedAbilities.Contains(i)).DefaultIfEmpty(-1).First();
            // Power up first when the boost would matter and nothing better is ready.
            if (ability >= 0 && f.Boost == 0 && (hits.Count == 0 || hits[0].damage < foe.Hp / 3)) return BattleAction.Ability(ability);
            if (hits.Count > 0) return BattleAction.Attack(hits[0].index);
            var heals = options.Where(o => o.attack.BaseDamage == 0 && o.attack.Heals && f.Hp < f.MaxHp * 0.6).ToList();
            return heals.Count > 0 ? BattleAction.Attack(heals[0].index) : BattleAction.Rest;
        }
    }
}
