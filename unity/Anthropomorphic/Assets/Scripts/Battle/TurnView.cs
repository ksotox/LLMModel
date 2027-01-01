using System;
using System.Collections.Generic;
using System.Linq;
using Anthropomorphic.Game.Creatures;
using Anthropomorphic.Game.Player;
using Anthropomorphic.Rules;
using Anthropomorphic.Rules.RealTime;
using Anthropomorphic.Rules.TurnBased;
using UnityEngine;
using BoostEvent = Anthropomorphic.Rules.TurnBased.BoostEvent;
using EndEvent = Anthropomorphic.Rules.TurnBased.EndEvent;
using HealEvent = Anthropomorphic.Rules.TurnBased.HealEvent;
using HitEvent = Anthropomorphic.Rules.TurnBased.HitEvent;
using KoEvent = Anthropomorphic.Rules.TurnBased.KoEvent;
using WeatherEvent = Anthropomorphic.Rules.TurnBased.WeatherEvent;

namespace Anthropomorphic.Game.Battle
{
    /// <summary>
    /// A turn-based battle on the cards' own attacks: asks each side for a move, and plays what the rules say happened, one thing after the
    /// other. The reference: startBattle in public/js/battles.js.
    /// </summary>
    public sealed class TurnView : IBattleView
    {
        private const double Home = 1.76; // where each stands: this far to both sides of the middle
        private const float Flight = 0.45f; // seconds a shot is in the air
        private readonly BattleStage stage;
        private readonly TurnBattle battle;
        private readonly BattleChoice choice;
        private readonly IEnumerator<float> story;
        private readonly float[] push = new float[2], pushed = new float[2]; // metres from home towards the other: wanted, now
        private readonly bool[] down = new bool[2];
        private readonly List<(BattleAction action, BattleBoard.Move shown)> offered = new List<(BattleAction, BattleBoard.Move)>();
        private (int from, string type, float t)? shot;
        private BattleAction? picked;
        private float wait;
        private bool skip;
        private int shots;

        public BattleBoard Board { get; } = new BattleBoard();

        public string Result { get; private set; }

        public TurnView(BattleStage stage, Resident yours, Resident theirs, BattleChoice choice)
        {
            this.stage = stage;
            this.choice = choice;
            battle = new TurnBattle(new Fighter(yours.Card.Name, yours.Battle.Battle), new Fighter(theirs.Card.Name, theirs.Battle.Battle), Rng.Unseeded(), choice.Falls);
            for (int i = 0; i < 2; i++)
            {
                var side = Board.Sides[i];
                side.Name = battle.Fighters[i].Name;
                side.Hp = side.MaxHp = battle.Fighters[i].MaxHp;
                side.Note = choice.TwoPlayers ? $"Player {i + 1}" : i == 0 ? "You" : "Computer";
                Energy(i, 0);
                stage.Hide(i);
            }
            story = Story();
        }

        private bool ComputersTurn => battle.Turn == 1 && !choice.TwoPlayers;

        private string Name(int side) => battle.Fighters[side].Name;

        private void Energy(int side, int much)
        {
            Board.Sides[side].Energy = much / (double)TurnBattle.MaxEnergy;
            Board.Sides[side].EnergyText = $"Energy {much}/{TurnBattle.MaxEnergy}";
        }

        public void Pick(int move)
        {
            if (move < offered.Count && offered[move].shown.Ready) picked = offered[move].action;
        }

        public void Step(BattleKeys keys, double dt)
        {
            skip |= keys.Skip && Board.News != ""; // (not the key that started the battle)
            if (keys.Number is { } n) Pick(n);
            if (shot is { } s) shot = s.t + (float)dt < Flight ? (s.from, s.type, s.t + (float)dt) : ((int, string, float)?)null;
            for (int i = 0; i < 2; i++) pushed[i] = Mathf.MoveTowards(pushed[i], push[i], (float)dt * (Mathf.Abs(push[i]) > 0.5f ? 13 : 7));
            wait -= (float)dt;
            while (wait <= 0 && story.MoveNext())
            {
                wait += story.Current;
                if (story.Current <= 0) break; // (waiting for a move)
            }
            wait = Mathf.Max(wait, 0);
        }

        /// <summary>The whole battle, as waits in seconds; 0: look again next step.</summary>
        private IEnumerator<float> Story()
        {
            yield return 0.5f;
            stage.CallOut(0);
            Board.News = $"{Name(0)}, come on out!";
            yield return skip ? 0.1f : 1.2f;
            stage.CallOut(1);
            Board.News = $"{(choice.TwoPlayers ? "Player 2" : "The computer")} sends out {Name(1)}!";
            yield return skip ? 0.1f : 1.4f;
            foreach (float time in Play(battle.Opening)) yield return time;
            while (!battle.Over)
            {
                BattleAction action;
                if (ComputersTurn)
                {
                    Board.News = $"{Name(1)} is thinking…";
                    yield return 0.65f;
                    action = battle.ComputerChoice();
                }
                else
                {
                    Offer();
                    while (picked == null) yield return 0;
                    action = picked.Value;
                    picked = null;
                    offered.Clear();
                    Board.Moves = Array.Empty<BattleBoard.Move>();
                }
                foreach (float time in Play(battle.Act(action))) yield return time;
            }
            yield return 2.2f;
            Result = battle.Winner is { } w ? choice.TwoPlayers ? $"Player {w + 1} wins with {Name(w)}!" : w == 0 ? $"You win with {Name(0)}!" : $"{Name(1)} wins. Well fought!" : "It's a draw!";
        }

        private void Offer()
        {
            stage.Shot = battle.Turn == 0 ? BattleStage.View.Chase : BattleStage.View.Side;
            var f = battle.Fighters[battle.Turn];
            picked = null;
            offered.Clear();
            void Add(BattleAction action, string name, string info, string type) =>
                offered.Add((action, new BattleBoard.Move { Key = $"{offered.Count + 1}", Name = name, Info = info, Type = type, Ready = battle.CanDo(action) }));
            for (int i = 0; i < f.Attacks.Length; i++)
            {
                var a = f.Attacks[i];
                double expected = battle.ExpectedDamage(a);
                string does = string.IsNullOrEmpty(a.Damage?.Text) ? "no damage" : expected > 0 ? $"{a.Damage.Text} (about {expected:0})" : a.Damage.Text;
                Add(BattleAction.Attack(i), a.Name, $"{does} · {(a.EnergyCost == 0 ? "free" : $"{a.EnergyCost} energy")}", f.Types[0]);
            }
            for (int i = 0; i < f.Abilities.Length; i++) Add(BattleAction.Ability(i), f.Abilities[i].Name, f.UsedAbilities.Contains(i) ? "used" : "next attack +50%, once", "Psychic");
            Add(BattleAction.Rest, "Rest", "+1 energy", "Colorless");
            Board.Moves = offered.Select(o => o.shown).ToArray();
            Board.News = choice.TwoPlayers ? $"Player {battle.Turn + 1}: choose {f.Name}'s move" : $"Choose {f.Name}'s move";
        }

        private IEnumerable<float> Play(IEnumerable<BattleEvent> events)
        {
            string type = "Colorless";
            foreach (var happened in events)
            {
                switch (happened)
                {
                    case StartEvent e:
                        Board.News = $"Coin flip: {e.Coin}! {Name(e.First)} goes first.";
                        yield return 1.5f;
                        break;
                    case TurnEvent e:
                        Energy(e.Who, e.Energy);
                        Board.Clock = $"Round {e.Round}";
                        break;
                    case UseEvent e:
                        foreach (float time in Use(e)) yield return time;
                        type = e.AttackType ?? type;
                        break;
                    case CoinsEvent e:
                        Board.News = $"Coin flip{(e.Coins.Length > 1 ? "s" : "")}: {string.Join(", ", e.Coins.Select(heads => heads ? "heads" : "tails"))}!";
                        yield return 0.9f;
                        break;
                    case HitEvent e:
                        Board.Sides[e.Who].Hp = e.Hp;
                        if (e.Amount > 0) stage.Hit(e.Who, e.Amount, type, e.Weakness, e.Resisted, false);
                        Board.News = e.Amount <= 0 ? "It had no effect…" : e.Weakness ? $"It hit {Name(e.Who)}'s weakness! {e.Amount:0} damage!" : e.Resisted ? $"{Name(e.Who)} resisted some of it. {e.Amount:0} damage." : $"{e.Amount:0} damage!";
                        push[1 - e.Who] = 0;
                        push[e.Who] = -0.25f; // (knocked back a little)
                        yield return 0.18f;
                        push[e.Who] = 0;
                        yield return e.Weakness || e.Resisted ? 1.2f : 0.8f;
                        break;
                    case WeatherEvent e:
                        Board.Sides[e.Who].Hp = e.Hp;
                        stage.Hit(e.Who, e.Amount, "Fighting", false, true, false);
                        Board.News = $"The sandstorm wears {Name(e.Who)} down: {e.Amount:0} damage.";
                        yield return 1;
                        break;
                    case HealEvent e:
                        Board.Sides[e.Who].Hp = e.Hp;
                        stage.Heal(e.Who, e.Amount);
                        Board.News = $"{Name(e.Who)} healed {e.Amount:0} HP.";
                        yield return 1;
                        break;
                    case EnergyEvent e:
                        Energy(e.Who, e.Energy);
                        stage.Energy(e.Who, e.Amount > 0 ? $"+{e.Amount} energy" : null);
                        yield return 0.7f;
                        break;
                    case BoostEvent e:
                        stage.Boost(e.Who, true);
                        Board.News = $"{Name(e.Who)} is powered up! Its next attack does 50% more.";
                        yield return 1.3f;
                        break;
                    case KoEvent e:
                        down[e.Who] = true;
                        stage.Faint(e.Who);
                        Board.News = $"{Name(e.Who)} fainted!";
                        yield return 1.2f;
                        break;
                    case EndEvent e:
                        stage.Win(e.Winner);
                        Board.News = e.Winner is { } w ? $"{Name(w)} wins!" : "A draw!";
                        break;
                }
            }
            push[0] = push[1] = 0;
        }

        private IEnumerable<float> Use(UseEvent e)
        {
            int me = e.Who;
            if (e.Kind != "attack")
            {
                Board.News = e.Kind == "ability" ? $"{Name(me)} used its ability, {e.Name}!" : $"{Name(me)} rests and gathers energy.";
                yield return 0.8f;
                yield break;
            }
            Board.News = $"{Name(me)} used {e.Name}!";
            Energy(me, battle.Fighters[me].Energy); // (what it cost; a turn's new energy comes with its own event)
            stage.Shot = BattleStage.View.Side;
            stage.WindUp(me, e.AttackType);
            push[me] = -0.3f;
            yield return 0.45f;
            bool thrown = Move.FliesFor(e.AttackType);
            if (string.IsNullOrEmpty(e.DamageText))
            {
                push[me] = 0;
                yield return 0.2f;
            }
            else if (e.AttackType == "Lightning")
            {
                push[me] = 0;
                stage.Attack(me, e.AttackType, false);
                stage.Effects.Bolt(stage.Middle(me), stage.Middle(1 - me));
                yield return 0.12f;
            }
            else if (thrown)
            {
                push[me] = 0;
                stage.Attack(me, e.AttackType, false);
                shots++;
                shot = (me, e.AttackType, 0);
                yield return Flight;
            }
            else
            {
                push[me] = (float)Math.Max(0.6, Home * 2 * Math.Sqrt(2) - stage.Bodies[0].Radius - stage.Bodies[1].Radius - 0.25);
                stage.Attack(me, e.AttackType, true);
                yield return 0.24f;
            }
            stage.Boost(me, battle.Fighters[me].Boost > 0);
        }

        public void Draw(double share, float dt)
        {
            for (int i = 0; i < 2; i++)
            {
                double way = i == 0 ? 1 : -1; // towards the other: (1, -1) from the first
                double along = pushed[i] * Math.Sqrt(0.5);
                bool moves = !Mathf.Approximately(pushed[i], push[i]);
                stage.Place(i, way * (along - Home), 0, -way * (along - Home), Math.Atan2(way, -way), moves ? 3 : 0, false, down[i], dt);
            }
            stage.Effects.BeginShots();
            if (shot is { } s)
            {
                float k = s.t / Flight;
                stage.Effects.Shot(shots, Vector3.Lerp(stage.Middle(s.from), stage.Middle(1 - s.from), k) + Vector3.up * Mathf.Sin(k * Mathf.PI) * 0.7f, s.type);
            }
            stage.Effects.Sweep();
            stage.Draw(dt);
        }
    }
}
