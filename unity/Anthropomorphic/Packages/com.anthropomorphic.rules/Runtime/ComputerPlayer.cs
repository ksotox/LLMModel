using System;
using System.Collections.Generic;

namespace Anthropomorphic.Rules.RealTime
{
    /// <summary>
    /// The computer in a real-time battle: it fills in an intent as a player would, seeing its rival as it was a moment ago
    /// ("reaction"), with mistakes and a liking for attacking set by the difficulty. The random numbers are drawn in the
    /// reference's order (aiIntent in public/js/battle/realtime.js): a draw more or less makes it another battle.
    /// </summary>
    internal sealed class ComputerPlayer
    {
        private const int Remembered = 60; // steps

        private struct Glimpse { public double X, Z, DodgeT; }

        private readonly RealtimeBattle battle;
        private readonly Difficulty level;
        private readonly Rng rng;
        private readonly RealtimeFighter me, foe;
        private readonly Glimpse[] past = new Glimpse[Remembered]; // where the rival was, the oldest overwritten first
        private readonly HashSet<int> seenShots = new HashSet<int>();
        private int watched;
        private bool awake;
        private double next;
        private int strafe;
        private double planX, planZ;

        public ComputerPlayer(RealtimeBattle battle, int side, Difficulty level, Rng rng)
        {
            this.battle = battle;
            this.level = level;
            this.rng = rng;
            me = battle.Fighters[side];
            foe = battle.Fighters[1 - side];
        }

        /// <summary>Remembers where the rival is now. Once a step, before anyone moves.</summary>
        public void Watch() => past[watched++ % Remembered] = new Glimpse { X = foe.X, Z = foe.Z, DodgeT = foe.DodgeT };

        private Glimpse Recall()
        {
            if (watched == 0) return new Glimpse { X = foe.X, Z = foe.Z, DodgeT = foe.DodgeT };
            int back = (int)Math.Min(Math.Min(watched, Remembered) - 1, Maths.Round(level.Reaction / RealtimeBattle.StepSeconds));
            return past[(watched - 1 - back) % Remembered];
        }

        public Intent Choose()
        {
            if (!awake)
            {
                awake = true;
                strafe = rng.Next() < 0.5 ? 1 : -1;
            }
            var intent = new Intent { MoveX = planX, MoveZ = planZ };
            if (DodgesShot(ref intent)) return intent;
            if (battle.T < next) return intent;
            next = battle.T + level.Think * (0.7 + rng.Next() * 0.6);

            // Where the rival was "reaction" seconds ago, give or take an error.
            var seen = Recall();
            double dx = seen.X + (rng.Next() - 0.5) * level.Error * 2 - me.X;
            double dz = seen.Z + (rng.Next() - 0.5) * level.Error * 2 - me.Z;
            double d = Maths.Hypot(dx, dz);
            if (d == 0) d = 1;

            // Punish a rival recovering from a dodge; else attack if it feels like it.
            bool open = seen.DodgeT > 0 && seen.DodgeT < RealtimeBattle.DodgeRecovery + 0.02;
            int pick = PickMove(d);
            if (pick >= 0 && (open || rng.Next() < level.Aggression)) intent.Use = pick;

            Steer(dx, dz, d);
            intent.MoveX = planX;
            intent.MoveZ = planZ;
            intent.Jump = rng.Next() < 0.03;
            return intent;
        }

        /// <summary>An incoming shot: dodge it (once per shot, by chance).</summary>
        private bool DodgesShot(ref Intent intent)
        {
            foreach (var p in battle.Shots)
            {
                if (p.Side == me.Side || seenShots.Contains(p.Id)) continue;
                double dx = me.X - p.X;
                double dz = me.Z - p.Z;
                double closing = (dx * p.Vx + dz * p.Vz) / RealtimeBattle.ShotSpeed;
                if (closing <= 0 || Maths.Hypot(dx, dz) >= 2.6) continue;
                seenShots.Add(p.Id);
                if (rng.Next() >= level.Dodge || me.Dodges <= 0) continue;
                intent.Dodge = true;
                intent.MoveX = -p.Vz / RealtimeBattle.ShotSpeed * strafe;
                intent.MoveZ = p.Vx / RealtimeBattle.ShotSpeed * strafe;
                return true;
            }
            return false;
        }

        /// <summary>A power-up while the rival is healthy, a heal when hurt, else the strongest attack in reach. −1: none.</summary>
        private int PickMove(double d)
        {
            double lunge = RealtimeBattle.LungeRange + me.Body.Radius + foe.Body.Radius - RealtimeBattle.BodyRadius * 2;
            int heal = -1;
            int hit = -1;
            double most = 0;
            for (int i = 0; i < me.Moves.Length; i++)
            {
                var m = me.Moves[i];
                bool near = m.Kind == MoveKind.Melee || m.Kind == MoveKind.Rush ? d < lunge : m.Kind != MoveKind.Projectile || d < 7.5;
                if (!near || !me.CanUse(i)) continue;
                if (m.Kind == MoveKind.Boost && foe.Hp > foe.MaxHp * 0.4) return i;
                if (m.Kind == MoveKind.Heal && heal < 0 && me.Hp < me.MaxHp * 0.5) heal = i;
                double strength = m.Damage * m.Bonus * m.Shots;
                if (m.Damage > 0 && (hit < 0 || strength > most)) { hit = i; most = strength; }
            }
            return heal >= 0 ? heal : hit;
        }

        /// <summary>Hold the distance that suits it, circling; keep away from the edge and round what stands in the way.</summary>
        private void Steer(double dx, double dz, double d)
        {
            bool ranged = false;
            foreach (var m in me.Moves) ranged |= m.Kind == MoveKind.Projectile && !m.Basic;
            double want = ranged ? 4.2 : 2.2;
            int toward = d > want + 0.6 ? 1 : d < want - 0.6 ? -1 : 0;
            double mx = dx / d * toward + -dz / d * strafe * 0.7;
            double mz = dz / d * toward + dx / d * strafe * 0.7;
            double r = Maths.Hypot(me.X, me.Z);
            if (r > battle.Zone - 1.2)
            {
                mx -= me.X / r * 1.5;
                mz -= me.Z / r * 1.5;
                strafe *= -1;
            }
            if (rng.Next() < 0.08) strafe *= -1;
            double length = Maths.Hypot(mx, mz);
            if (length > 0.01) GoRound(ref mx, ref mz, length);
            planX = mx;
            planZ = mz;
        }

        /// <summary>A trunk or rock just ahead: go round it, on the side it is already turning to.</summary>
        private void GoRound(ref double mx, ref double mz, double length)
        {
            foreach (var o in battle.Obstacles)
            {
                double ox = o.X - me.X;
                double oz = o.Z - me.Z;
                double ahead = (ox * mx + oz * mz) / length;
                if (ahead <= 0 || ahead > o.R + me.Body.Radius + 1.2) continue;
                double side = (ox * mz - oz * mx) / length; // which side of the path it is on
                if (Math.Abs(side) > o.R + me.Body.Radius + 0.2) continue;
                double turn = side >= 0 ? -1 : 1;
                double away = Maths.Hypot(ox, oz);
                if (away == 0) away = 1;
                mx += -oz / away * turn * 1.2;
                mz += ox / away * turn * 1.2;
                return;
            }
        }
    }
}
