using System;
using Anthropomorphic.Game.Creatures;
using Anthropomorphic.Game.Player;
using Anthropomorphic.Rules;
using Anthropomorphic.Rules.RealTime;
using UnityEngine;

namespace Anthropomorphic.Game.Battle
{
    /// <summary>A real-time battle: runs its rules and shows what happens.</summary>
    public sealed class RealtimeView : IBattleView
    {
        private const float FirstOut = 0.5f, SecondOut = 1.6f, Begins = 2.9f, After = 2.6f;
        private static readonly string[] YourKeys = { "1", "2", "3", "4" }, TheirKeys = { "U", "I", "O", "P" };
        private readonly BattleStage stage;
        private readonly RealtimeBattle battle;
        private readonly bool twoPlayers;
        private readonly (double x, double y, double z, double facing)[] before = new (double, double, double, double)[2];
        private readonly double[] fell = new double[2];
        private float clock, ended;
        private bool going;
        private int called;

        /// <summary>The computer plays your side too (C).</summary>
        public bool ComputerPlaysBoth { get; set; }

        public BattleBoard Board { get; } = new BattleBoard();

        public string Result { get; private set; }

        public RealtimeView(BattleStage stage, Resident yours, Resident theirs, BattleChoice choice)
        {
            this.stage = stage;
            twoPlayers = choice.TwoPlayers;
            battle = new RealtimeBattle((yours.Card.Name, yours.Battle.Battle, stage.Bodies[0]), (theirs.Card.Name, theirs.Battle.Battle, stage.Bodies[1]), Rng.Unseeded(),
                choice.Falls, choice.Base, !twoPlayers, Difficulty.Of(choice.Level), choice.Obstacles);
            if (battle.Rules.Wall) stage.Effects.Edge((x, z) => stage.Point(x, 0, z), battle.Zone); // (the floating deck shows its own edge)
            Board.Moves = MovesOf(0, YourKeys);
            if (twoPlayers) Board.Theirs = MovesOf(1, TheirKeys);
            stage.Hide(0);
            stage.Hide(1);
            Remember();
            Write();
        }

        private BattleBoard.Move[] MovesOf(int side, string[] keys) => Array.ConvertAll(battle.Fighters[side].Moves, m => new BattleBoard.Move
        {
            Key = keys[Array.IndexOf(battle.Fighters[side].Moves, m)], Name = m.Name, Type = m.Type,
            Info = (m.Damage > 0 ? $"{m.Damage:0}" : m.Kind == MoveKind.Heal ? "heals" : m.Kind == MoveKind.Boost ? "power-up" : "energy") + (m.Energy > 0 ? $" · {m.Energy:0} energy" : ""),
        });

        public void Pick(int move) { } // (the keys do that here)

        public void Step(BattleKeys keys, double dt)
        {
            clock += (float)dt;
            Remember();
            if (battle.Over)
            {
                ended += (float)dt;
                if (ended > After) Result ??= battle.Winner is { } w ? twoPlayers ? $"Player {w + 1} wins with {battle.Fighters[w].Name}!" : w == 0 ? $"You win with {battle.Fighters[0].Name}!" : $"{battle.Fighters[1].Name} wins. Well fought!" : "It's a draw!";
                return;
            }
            if (!going)
            {
                if (keys.Skip && clock > FirstOut) clock = Mathf.Max(clock, Begins);
                if (clock >= FirstOut) Out(0, $"{battle.Fighters[0].Name}, come on out!");
                if (clock >= SecondOut) Out(1, $"{(twoPlayers ? "Player 2" : "The computer")} sends out {battle.Fighters[1].Name}!");
                if (clock < Begins) return;
                going = true;
                stage.Shot = twoPlayers ? BattleStage.View.Side : BattleStage.View.Chase;
                Board.News = "Go!";
            }
            var mine = ComputerPlaysBoth ? battle.ComputerIntent(0) : keys.Intent(0, stage.Yaw, twoPlayers);
            foreach (var happened in battle.Step(mine, twoPlayers ? keys.Intent(1, stage.Yaw, true) : (Intent?)null, dt)) Show(happened);
            for (int i = 0; i < 2; i++)
            {
                var f = battle.Fighters[i];
                if (before[i].y > 0.05 && f.Y <= 0 && !f.Out) stage.Land(i, Mathf.Clamp01((float)(-fell[i] / 9)));
                fell[i] = f.Vy;
                stage.Boost(i, f.Boost > 0);
            }
        }

        private void Out(int side, string news)
        {
            if (called > side) return;
            called = side + 1;
            stage.CallOut(side);
            Board.News = news;
        }

        private void Remember()
        {
            for (int i = 0; i < 2; i++)
            {
                var f = battle.Fighters[i];
                before[i] = (f.X, f.Y, f.Z, f.Facing);
            }
        }

        private void Show(RealtimeEvent happened)
        {
            string Name(int side) => battle.Fighters[side].Name;
            switch (happened)
            {
                case CastStartEvent e: stage.WindUp(e.Side, e.MoveType); break;
                case MoveEvent e:
                    Board.News = $"{Name(e.Side)} used {e.Name}!";
                    if (e.Kind == MoveKind.Projectile || e.Kind == MoveKind.Melee || e.Kind == MoveKind.Rush) stage.Attack(e.Side, e.MoveType, e.Kind != MoveKind.Projectile);
                    break;
                case HitEvent e:
                    if (e.Down) Board.News = $"{Name(e.Side)} was knocked down!";
                    else if (e.Weakness) Board.News = $"It hit {Name(e.Side)}'s weakness!";
                    stage.Hit(e.Side, e.Amount, e.MoveType, e.Weakness, e.Resisted, e.Down);
                    break;
                case BurstEvent e: stage.Effects.Sparks(stage.Point(e.X, 0.6, e.Z), e.MoveType, e.Fizzle ? 6 : 24); break;
                case JumpEvent e: stage.Jump(e.Side); break;
                case DodgeEvent e: stage.Dodge(e.Side, battle.Fighters[e.Side].Vx, battle.Fighters[e.Side].Vz); break;
                case DodgeJumpEvent e: stage.Dodge(e.Side, battle.Fighters[e.Side].Vx, battle.Fighters[e.Side].Vz); break;
                case AirDashEvent e: stage.Dodge(e.Side, battle.Fighters[e.Side].Vx, battle.Fighters[e.Side].Vz); break;
                case EvadeEvent e: stage.Say(e.Side, "Dodged!"); break;
                case HealEvent e: stage.Heal(e.Side, e.Amount); break;
                case ChargeEvent e: stage.Energy(e.Side, "Full energy"); break;
                case BoostEvent e: Board.News = $"{Name(e.Side)} is powered up for 10 seconds!"; break;
                case WeatherEvent e: stage.Hit(e.Side, e.Amount, "Fighting", false, true, false); break;
                case ZoneEvent e:
                    Board.News = "The field is closing in!";
                    stage.Effects.Edge((x, z) => stage.Point(x, 0, z), e.Radius);
                    break;
                case RingOutEvent e:
                    Board.News = $"{Name(e.Side)} fell off the stadium!";
                    stage.FallOff(e.Side);
                    break;
                case KoEvent e:
                    if (!battle.Fighters[e.Side].Out) Board.News = $"{Name(e.Side)} fainted!";
                    stage.Faint(e.Side);
                    break;
                case EndEvent e: stage.Win(e.Winner); break;
            }
        }

        private void Write()
        {
            for (int i = 0; i < 2; i++)
            {
                var f = battle.Fighters[i];
                var side = Board.Sides[i];
                side.Name = f.Name;
                side.Hp = Math.Max(0, f.Hp);
                side.MaxHp = f.MaxHp;
                side.Energy = f.Energy / RealtimeBattle.EnergyMax;
                side.Note = f.Boost > 0 ? "Powered up" : f.Down > 0 && f.Hp > 0 ? "Knocked down" : i == 1 && !twoPlayers ? "Computer" : twoPlayers ? $"Player {i + 1}" : ComputerPlaysBoth ? "Computer (C)" : "You";
                var moves = i == 0 ? Board.Moves : Board.Theirs;
                for (int m = 0; m < moves.Length; m++)
                {
                    moves[m].Rest = (float)Maths.Clamp(f.Cooldowns[m] / f.Moves[m].Cooldown, 0, 1);
                    moves[m].Ready = f.Cooldowns[m] <= 0 && f.Energy >= f.Moves[m].Energy;
                }
            }
            double left = Math.Max(0, Math.Ceiling(RealtimeBattle.TimeLimit - battle.T));
            Board.Clock = $"{(int)left / 60}:{(int)left % 60:00}";
        }

        public void Draw(double share, float dt)
        {
            for (int i = 0; i < 2; i++)
            {
                var f = battle.Fighters[i];
                double turn = Math.IEEERemainder(f.Facing - before[i].facing, Math.PI * 2); // (the short way round)
                stage.Place(i, Maths.Lerp(before[i].x, f.X, share), Maths.Lerp(before[i].y, f.Y, share), Maths.Lerp(before[i].z, f.Z, share), before[i].facing + turn * share,
                    battle.Over ? 0 : Maths.Hypot(f.Vx, f.Vz), f.Y > 0.05, f.Hp <= 0 || f.Down > 0, dt);
            }
            stage.Effects.BeginShots();
            foreach (var shot in battle.Shots) stage.Effects.Shot(shot.Id, stage.Point(shot.X, shot.Y, shot.Z), shot.Move.Type);
            stage.Effects.Sweep();
            stage.Draw(dt);
            Write();
        }
    }
}
