using System;
using System.Collections.Generic;

namespace Anthropomorphic.Rules.RealTime
{
    /// <summary>
    /// A real-time battle: both Pokémon move, jump, dodge and attack at once (the reference: public/js/battle/realtime.js,
    /// which explains the design). Call <see cref="Step"/> 60 times a second and draw what the state says. The same seed and
    /// intents always give the same battle.
    /// </summary>
    public sealed class RealtimeBattle
    {
        public const double StepSeconds = 1.0 / 60;
        public const double TimeLimit = 180; // seconds; then the side with more HP left (by share) wins
        public const double EnergyMax = 100;

        internal const double ShotSpeed = 9;
        internal const double LungeRange = 2.8; // a close-up attack lunges at a rival this near
        internal const double DodgeRecovery = 0.18; // a moment you can be punished in
        internal const double BodyRadius = 0.45;

        private const double Speed = 3.2; // units a second (the field is about 12 across)
        private const double JumpSpeed = 5.2, Gravity = 15, EnergyRegen = 12;
        private const int DodgeCharges = 2;
        private const double DodgeTime = 0.26, DodgeSpeed = 8, DodgeInvulnerable = 0.2;
        private const double DodgeRefill = 1.4; // seconds per charge, starting a while after the last dodge
        private const double DodgeJumpStart = 0.08, DodgeJumpEnd = 0.22, DodgeJumpBuffer = 0.10, DodgeJumpSpeed = 4.2;
        private const double AirDashTime = 0.14, AirDashRecovery = 0.12, AirDashSpeed = 6.5;
        private const double RushTime = 0.28, RushSpeed = 7;
        private const double Stun = 0.36, ComboWindow = 1.3;
        private const int ComboMax = 5; // the fifth hit in a row knocks down (then a moment of invulnerability)
        private const double DownTime = 0.9, GetUpInvulnerable = 0.6;
        private const double DamageScale = 0.12; // printed damage → real-time damage per hit (battles of about a minute)
        private const double ShotRadius = 0.5, MeleeRange = 1.7, LungeSpeed = 7;
        private const double SandEvery = 6, BoostTime = 10;

        private readonly Rng rng;
        private readonly bool versusComputer;
        private readonly ComputerPlayer[] computers;
        private readonly List<RealtimeEvent> events = new List<RealtimeEvent>();
        private int nextId = 1;
        private double sandT;

        public readonly RealtimeFighter[] Fighters;
        public readonly List<Shot> Shots = new List<Shot>();
        public readonly Obstacle[] Obstacles;
        public readonly ArenaRules Rules;
        public readonly string Weather;

        public RealtimeBattle(
            (string name, CardBattle card, BodyInBattle body) a, (string name, CardBattle card, BodyInBattle body) b, Rng rng,
            string weather = Anthropomorphic.Rules.Weather.Clear, string arena = "meadow", bool versusComputer = true, Difficulty difficulty = null, IEnumerable<Obstacle> obstacles = null)
        {
            this.rng = rng;
            this.versusComputer = versusComputer;
            Weather = weather;
            Rules = ArenaRules.Of(arena);
            Zone = Rules.Radius;
            var usable = new List<Obstacle>();
            foreach (var o in obstacles ?? Array.Empty<Obstacle>()) if (o.IsUsable) usable.Add(o);
            Obstacles = usable.ToArray();
            double d = Math.Min(3.2, Rules.Radius * 0.55) * 0.55;
            Fighters = new[] { new RealtimeFighter(0, a.name, a.card, a.body, -d, d), new RealtimeFighter(1, b.name, b.card, b.body, d, -d) };
            difficulty ??= Difficulty.Normal;
            computers = new[] { new ComputerPlayer(this, 0, difficulty, rng), new ComputerPlayer(this, 1, difficulty, rng) };
        }

        /// <summary>Seconds since the start.</summary>
        public double T { get; private set; }

        /// <summary>The field's radius now (the League's closes in).</summary>
        public double Zone { get; private set; }

        public bool Over { get; private set; }

        public int? Winner { get; private set; }

        /// <summary>What the computer would do for this side now.</summary>
        public Intent ComputerIntent(int side) => computers[side].Choose();

        /// <summary>
        /// Advances the battle by one step. Null: no input (against the computer, side 1's null means the computer plays it).
        /// Returns what happened; the list is used again by the next step.
        /// </summary>
        public IReadOnlyList<RealtimeEvent> Step(Intent? side0, Intent? side1 = null, double dt = StepSeconds)
        {
            events.Clear();
            if (Over) return events;
            T += dt;
            foreach (var computer in computers) computer.Watch();
            if (side1 == null && versusComputer) side1 = ComputerIntent(1);

            // The League's field closes in by phases.
            foreach (var (at, radius) in Rules.Shrink)
            {
                if (T < at || Zone <= radius) continue;
                Zone = Math.Max(radius, Zone - dt * 0.8);
                if (Zone == radius) events.Add(new ZoneEvent { Radius = radius });
            }
            var a = Fighters[0];
            var b = Fighters[1];
            StepFighter(a, b, side0, dt);
            StepFighter(b, a, side1, dt);
            KeepApart(a, b);
            StepShots(dt);
            if (Weather == Anthropomorphic.Rules.Weather.Sand) StepSandstorm(dt);
            CheckEnd();
            return events;
        }

        private static void KeepApart(RealtimeFighter a, RealtimeFighter b)
        {
            double dx = b.X - a.X;
            double dz = b.Z - a.Z;
            double d = Maths.Hypot(dx, dz);
            double min = a.Body.Radius + b.Body.Radius;
            if (d <= 0 || d >= min || Math.Abs(a.Y - b.Y) >= 0.8) return;
            double push = (min - d) / 2;
            a.X -= dx / d * push;
            a.Z -= dz / d * push;
            b.X += dx / d * push;
            b.Z += dz / d * push;
        }

        private void StepSandstorm(double dt)
        {
            sandT += dt;
            if (sandT < SandEvery) return;
            sandT = 0;
            foreach (var f in Fighters)
            {
                if (Anthropomorphic.Rules.Weather.SandProof(f.Types) || f.Hp <= Anthropomorphic.Rules.Weather.SandDamage || f.Out) continue;
                f.Hp -= Anthropomorphic.Rules.Weather.SandDamage;
                events.Add(new WeatherEvent { Kind = Weather, Side = f.Side, Amount = Anthropomorphic.Rules.Weather.SandDamage });
            }
        }

        private void CheckEnd()
        {
            bool down0 = Fighters[0].Hp <= 0;
            bool down1 = Fighters[1].Hp <= 0;
            if (down0 || down1)
            {
                Over = true;
                Winner = down0 && down1 ? (int?)null : down0 ? 1 : 0;
                events.Add(new EndEvent { Winner = Winner });
            }
            else if (T >= TimeLimit)
            {
                Over = true;
                double share0 = Fighters[0].Hp / Fighters[0].MaxHp;
                double share1 = Fighters[1].Hp / Fighters[1].MaxHp;
                Winner = Math.Abs(share0 - share1) < 1e-9 ? (int?)null : share0 > share1 ? 0 : 1;
                events.Add(new EndEvent { Winner = Winner, TimeUp = true });
            }
        }

        /// <summary>Whether a jump now would turn this ground dodge into a dodge jump.</summary>
        public static bool DodgeJumpReady(RealtimeFighter f)
        {
            double elapsed = DodgeTime + DodgeRecovery - f.DodgeT;
            return f.DodgeT > DodgeRecovery && elapsed >= DodgeJumpStart && elapsed <= DodgeJumpEnd
                && !f.AirDashing && f.Y <= 0.001 && f.Dodges > 0 && f.Stun <= 0 && f.Down <= 0 && f.Hp > 0;
        }

        private static bool CanAct(RealtimeFighter f) => !f.Out && f.Hp > 0 && f.Stun <= 0 && f.Down <= 0 && f.DodgeT <= 0 && f.Action == null;

        private static void SpendDodge(RealtimeFighter f)
        {
            f.Dodges--;
            f.SinceDodge = 0;
            f.Refill = 0;
        }

        // ---- one fighter, one step ----

        private void StepFighter(RealtimeFighter f, RealtimeFighter foe, Intent? wanted, double dt)
        {
            StepTimers(f, dt);
            if (f.Out || f.Hp <= 0) return;
            var intent = wanted ?? default;

            var action = f.Action;
            var actionMove = action == null ? null : f.Moves[action.Index];
            bool rushing = actionMove != null && actionMove.Kind == MoveKind.Rush && action.Fired && action.T < actionMove.Startup + RushTime;
            // Keep looking at the rival except during a committed forward rush.
            double target = Math.Atan2(foe.X - f.X, foe.Z - f.Z);
            if (!rushing) f.Facing += Maths.Turn(f.Facing, target) * Math.Min(1, dt * 12);

            bool groundDodge = !f.AirDashing && f.DodgeT > DodgeRecovery;
            f.DodgeJumpBuffer = groundDodge && intent.Jump ? DodgeJumpBuffer : Math.Max(0, f.DodgeJumpBuffer - dt);
            if (f.DodgeJumpBuffer > 0 && DodgeJumpReady(f)) StartDodgeJump(f);
            else if (wanted != null && CanAct(f)) StartSomething(f, intent, target);

            double beforeX = f.X;
            double beforeZ = f.Z;
            StepVelocity(f, intent, action, rushing, dt);
            f.X += f.Vx * dt;
            f.Z += f.Vz * dt;
            if (f.Y > 0 || f.Vy > 0)
            {
                f.Vy -= Gravity * f.Body.Gravity * dt; // flyers and levitators come down slowly
                f.Y = Math.Max(0, f.Y + f.Vy * dt);
                if (f.Y == 0) { f.Vy = 0; f.AirDashUsed = false; }
            }
            if (f.Action != null) StepAction(f, foe, dt);
            StayOnField(f);
            Bump(f);
            if (rushing && !f.Out && !action.RushHit && Math.Abs(foe.Y - f.Y) < 1.2) RushInto(f, foe, action, actionMove, beforeX, beforeZ);
        }

        private static void StepTimers(RealtimeFighter f, double dt)
        {
            for (int i = 0; i < f.Cooldowns.Length; i++) f.Cooldowns[i] = Math.Max(0, f.Cooldowns[i] - dt);
            f.Energy = Math.Min(EnergyMax, f.Energy + EnergyRegen * dt);
            f.Invulnerable = Math.Max(0, f.Invulnerable - dt);
            f.ComboT = Math.Max(0, f.ComboT - dt);
            if (f.ComboT == 0) f.Combo = 0;
            f.Boost = Math.Max(0, f.Boost - dt);
            f.SinceDodge += dt;
            if (f.Dodges < DodgeCharges && f.SinceDodge > DodgeRefill)
            {
                f.Refill += dt;
                if (f.Refill >= DodgeRefill) { f.Dodges++; f.Refill = 0; }
            }
            f.Stun = Math.Max(0, f.Stun - dt);
            if (f.Down > 0)
            {
                f.Down = Math.Max(0, f.Down - dt);
                if (f.Down == 0) f.Invulnerable = GetUpInvulnerable;
            }
        }

        private void StartDodgeJump(RealtimeFighter f)
        {
            SpendDodge(f);
            f.DodgeJumpBuffer = 0;
            f.DodgeT = 0;
            f.Invulnerable = 0;
            f.Vx = f.DodgeX * DodgeSpeed * 0.8;
            f.Vz = f.DodgeZ * DodgeSpeed * 0.8;
            f.Vy = DodgeJumpSpeed;
            events.Add(new DodgeJumpEvent { Side = f.Side });
        }

        private void StartSomething(RealtimeFighter f, Intent intent, double target)
        {
            bool airborne = f.Y > 0.001;
            if (intent.Dodge && f.Dodges > 0 && (!airborne || !f.AirDashUsed))
            {
                double m = Maths.Hypot(intent.MoveX, intent.MoveZ);
                // A dodge goes where you're steering, or sideways if you're not.
                f.DodgeX = m > 0.2 ? intent.MoveX / m : Math.Cos(target);
                f.DodgeZ = m > 0.2 ? intent.MoveZ / m : -Math.Sin(target);
                f.DodgeJumpBuffer = 0;
                f.AirDashing = airborne;
                SpendDodge(f);
                if (airborne)
                {
                    f.AirDashUsed = true;
                    f.DodgeT = AirDashTime + AirDashRecovery;
                    f.Vx = f.DodgeX * AirDashSpeed * 0.8 + f.Vx * 0.2;
                    f.Vz = f.DodgeZ * AirDashSpeed * 0.8 + f.Vz * 0.2;
                    events.Add(new AirDashEvent { Side = f.Side });
                }
                else
                {
                    f.DodgeT = DodgeTime + DodgeRecovery;
                    if (intent.Jump) f.DodgeJumpBuffer = DodgeJumpBuffer;
                    f.Invulnerable = DodgeInvulnerable;
                    events.Add(new DodgeEvent { Side = f.Side });
                }
            }
            else if (intent.Use is int use)
            {
                if (use < 0 || use >= f.Moves.Length || !f.CanUse(use)) return;
                f.Energy -= f.Moves[use].Energy;
                f.Cooldowns[use] = f.Moves[use].Cooldown;
                f.Action = new MoveInProgress { Index = use };
                events.Add(new CastStartEvent { Side = f.Side, MoveType = f.Moves[use].Type });
            }
            else if (intent.Jump && f.Y <= 0.001)
            {
                f.Vy = JumpSpeed;
                events.Add(new JumpEvent { Side = f.Side });
            }
        }

        private static void StepVelocity(RealtimeFighter f, Intent intent, MoveInProgress action, bool rushing, double dt)
        {
            if (f.DodgeT > 0)
            {
                bool dashing = f.DodgeT > (f.AirDashing ? AirDashRecovery : DodgeRecovery);
                f.DodgeT = Math.Max(0, f.DodgeT - dt);
                if (!f.AirDashing || !dashing)
                {
                    f.Vx = dashing ? f.DodgeX * DodgeSpeed : 0;
                    f.Vz = dashing ? f.DodgeZ * DodgeSpeed : 0;
                }
                if (f.DodgeT == 0) f.AirDashing = false;
            }
            else if (rushing)
            {
                f.Vx = action.RushX * RushSpeed;
                f.Vz = action.RushZ * RushSpeed;
            }
            else if (f.Stun > 0 || f.Down > 0)
            {
                f.Vx *= 0.88; // knocked back, sliding to a stop
                f.Vz *= 0.88;
            }
            else
            {
                double length = Maths.Hypot(intent.MoveX, intent.MoveZ);
                double k = length > 0 ? Math.Min(1, length) / length : 0;
                double slow = f.Action != null ? 0.35 : 1; // moving while attacking is slow
                double tx = intent.MoveX * k * Speed * f.Body.Speed * slow;
                double tz = intent.MoveZ * k * Speed * f.Body.Speed * slow;
                double grip = f.Y > 0.001 || f.Vy > 0 ? 4 : 14; // little control in the air
                f.Vx += (tx - f.Vx) * Math.Min(1, grip * dt);
                f.Vz += (tz - f.Vz) * Math.Min(1, grip * dt);
            }
        }

        /// <summary>A move: wind up, then it goes off, then a short recovery.</summary>
        private void StepAction(RealtimeFighter f, RealtimeFighter foe, double dt)
        {
            var action = f.Action;
            var move = f.Moves[action.Index];
            action.T += dt;
            if (move.Kind == MoveKind.Melee && !action.Fired) Lunge(f, foe, dt);
            if (!action.Fired && action.T >= move.Startup)
            {
                action.Fired = true;
                events.Add(new CastReleaseEvent { Side = f.Side });
                if (move.Kind == MoveKind.Rush)
                {
                    action.RushX = Math.Sin(f.Facing);
                    action.RushZ = Math.Cos(f.Facing);
                }
                Fire(f, foe, move, action.Index);
            }
            if (action.T >= move.Startup + (move.Kind == MoveKind.Rush ? RushTime : 0) + move.Recovery) f.Action = null;
        }

        private static void Lunge(RealtimeFighter f, RealtimeFighter foe, double dt)
        {
            double dx = foe.X - f.X;
            double dz = foe.Z - f.Z;
            double d = Maths.Hypot(dx, dz);
            double stop = 1.1 + f.Body.Radius + foe.Body.Radius - BodyRadius * 2;
            if (d <= stop || d >= LungeRange + 0.5 + stop - 1.1) return;
            double k = Math.Min(LungeSpeed * dt, d - stop) / d;
            f.X += dx * k;
            f.Z += dz * k;
        }

        /// <summary>The field's edge: a wall, or (Floating Stadium) a fall.</summary>
        private void StayOnField(RealtimeFighter f)
        {
            double r = Maths.Hypot(f.X, f.Z);
            double limit = Zone - f.Body.Radius;
            if (r <= limit) return;
            if (Rules.Wall || Zone < Rules.Radius)
            {
                f.X *= limit / r;
                f.Z *= limit / r;
            }
            else if (r > Rules.Radius + 0.3)
            {
                f.Out = true;
                f.Hp = 0;
                events.Add(new RingOutEvent { Side = f.Side });
                events.Add(new KoEvent { Side = f.Side });
            }
        }

        /// <summary>A custom arena's trunks and rocks: a fighter overlapping one is pushed out (it slides round it).</summary>
        private void Bump(RealtimeFighter f)
        {
            foreach (var o in Obstacles)
            {
                if (f.Y >= o.H) continue; // (jumped over a rock)
                double dx = f.X - o.X;
                double dz = f.Z - o.Z;
                double d = Maths.Hypot(dx, dz);
                double min = o.R + f.Body.Radius;
                if (d >= min) continue;
                if (d < 1e-6) { f.X = o.X + min; continue; }
                f.X = o.X + dx / d * min;
                f.Z = o.Z + dz / d * min;
            }
        }

        /// <summary>Whether a rush passed through the rival this step (its path, not only where it ended).</summary>
        private void RushInto(RealtimeFighter f, RealtimeFighter foe, MoveInProgress action, Move move, double beforeX, double beforeZ)
        {
            double dx = f.X - beforeX;
            double dz = f.Z - beforeZ;
            double square = dx * dx + dz * dz;
            double along = Maths.Clamp01(((foe.X - beforeX) * dx + (foe.Z - beforeZ) * dz) / (square == 0 ? 1 : square));
            if (Maths.Hypot(foe.X - (beforeX + dx * along), foe.Z - (beforeZ + dz * along)) > f.Body.Radius + foe.Body.Radius + 0.1) return;
            action.RushHit = true;
            Damage(f, foe, move, beforeX, beforeZ);
        }

        // ---- moves and hits ----

        private void Fire(RealtimeFighter f, RealtimeFighter foe, Move move, int index)
        {
            switch (move.Kind)
            {
                case MoveKind.Boost:
                    f.Boost = BoostTime;
                    f.UsedOnce.Add(index);
                    events.Add(new BoostEvent { Side = f.Side, Name = move.Name });
                    return;
                case MoveKind.Heal:
                    double amount = Math.Min(f.MaxHp - f.Hp, Math.Max(5, Maths.Round(f.MaxHp * 0.12)));
                    f.Hp += amount;
                    events.Add(new HealEvent { Side = f.Side, Amount = amount });
                    return;
                case MoveKind.Charge:
                    f.Energy = EnergyMax;
                    events.Add(new ChargeEvent { Side = f.Side });
                    return;
            }
            events.Add(new MoveEvent { Side = f.Side, Index = index, Name = move.Name, Kind = move.Kind, MoveType = move.Type, X = f.X, Y = f.Y, Z = f.Z });
            if (move.Kind == MoveKind.Melee) Strike(f, foe, move);
            else if (move.Kind == MoveKind.Projectile) Shoot(f, foe, move);
        }

        private void Strike(RealtimeFighter f, RealtimeFighter foe, Move move)
        {
            double dx = foe.X - f.X;
            double dz = foe.Z - f.Z;
            double ahead = Math.Cos(Math.Atan2(dx, dz) - f.Facing);
            double reach = MeleeRange + f.Body.Radius + foe.Body.Radius - BodyRadius * 2; // longer for big bodies
            if (Maths.Hypot(dx, dz) <= reach && ahead > 0.2 && Math.Abs(foe.Y - f.Y) < Math.Max(1.2, foe.Body.Height * 0.6)) Damage(f, foe, move, f.X, f.Z);
            else events.Add(new MissEvent { Side = f.Side });
        }

        /// <summary>Shots fly straight at where the rival is now (no homing): stepping aside dodges them.</summary>
        private void Shoot(RealtimeFighter f, RealtimeFighter foe, Move move)
        {
            for (int i = 0; i < move.Shots; i++)
            {
                double spread = move.Shots > 1 ? (i - (move.Shots - 1) / 2.0) * 0.22 : 0;
                double a = Math.Atan2(foe.X - f.X, foe.Z - f.Z) + spread;
                Shots.Add(new Shot
                {
                    Id = nextId++, Side = f.Side, Life = 1.6,
                    X = f.X + Math.Sin(a) * 0.6, Y = f.Y + 0.7, Z = f.Z + Math.Cos(a) * 0.6,
                    Vx = Math.Sin(a) * ShotSpeed, Vz = Math.Cos(a) * ShotSpeed,
                    Move = move.Shots > 1 ? move.WithDamage(move.Damage / 1.5) : move,
                });
            }
        }

        private void StepShots(double dt)
        {
            int kept = 0;
            for (int i = 0; i < Shots.Count; i++)
            {
                var p = Shots[i];
                p.X += p.Vx * dt;
                p.Z += p.Vz * dt;
                p.Life -= dt;
                var target = Fighters[1 - p.Side];
                bool touches = Maths.Hypot(target.X - p.X, target.Z - p.Z) < ShotRadius + target.Body.Radius
                    && Math.Abs(target.Y + Math.Min(0.6, target.Body.Height * 0.5) - p.Y) < Math.Max(1.1, target.Body.Height * 0.6);
                bool hit = touches && Damage(Fighters[p.Side], target, p.Move, p.X - p.Vx * 0.05, p.Z - p.Vz * 0.05);
                bool outside = Maths.Hypot(p.X, p.Z) > (Rules.Wall ? Zone + 0.2 : Rules.Radius + 4);
                if (hit || p.Life <= 0 || outside || IsBlocked(p)) events.Add(new BurstEvent { Id = p.Id, X = p.X, Z = p.Z, MoveType = p.Move.Type, Fizzle = !hit });
                else Shots[kept++] = p;
            }
            Shots.RemoveRange(kept, Shots.Count - kept);
        }

        private bool IsBlocked(Shot p)
        {
            foreach (var o in Obstacles)
            {
                if (p.Y < o.H && Maths.Hypot(p.X - o.X, p.Z - o.Z) < o.R + ShotRadius * 0.5) return true;
            }
            return false;
        }

        /// <summary>One hit's damage: the printed damage scaled for real time, with power-up, weather, weakness and resistance.</summary>
        public static double HitAmount(RealtimeFighter attacker, RealtimeFighter target, Move move, string weather, out bool weak, out bool resisted)
        {
            double amount = move.Damage * move.Bonus * DamageScale * (attacker.Boost > 0 ? 1.5 : 1) * Anthropomorphic.Rules.Weather.Boost(weather, attacker.Types);
            var weakness = Matchup.Against(target.Weaknesses, attacker.Types);
            var resistance = Matchup.Against(target.Resistances, attacker.Types);
            weak = weakness != null;
            resisted = resistance != null;
            if (weak) amount = (weakness.Mult ?? 0) != 0 ? amount * weakness.Mult.Value : amount + (weakness.Add ?? 0) * DamageScale;
            if (resisted) amount -= (resistance.Sub ?? 30) * DamageScale;
            if (weather == Anthropomorphic.Rules.Weather.Snow && Array.IndexOf(target.Types, "Water") >= 0) amount -= Anthropomorphic.Rules.Weather.SnowGuard * DamageScale;
            return Math.Max(1, Maths.Round(amount));
        }

        /// <summary>Hits `target` from (x, z), unless it is dodging, down or out. Returns whether it did.</summary>
        private bool Damage(RealtimeFighter attacker, RealtimeFighter target, Move move, double x, double z)
        {
            if (target.Invulnerable > 0 || target.Out || target.Hp <= 0)
            {
                if (target.DodgeT > 0 || target.Invulnerable > 0)
                {
                    target.Dodged++;
                    events.Add(new EvadeEvent { Side = target.Side });
                }
                return false;
            }
            double amount = Math.Min(target.Hp, HitAmount(attacker, target, move, Weather, out bool weakness, out bool resisted));
            target.Hp -= amount;
            attacker.Dealt += amount;
            attacker.Hits++;
            // Stun that gets shorter through a combo; the fifth hit in a row knocks down.
            target.Combo = target.ComboT > 0 ? target.Combo + 1 : 1;
            target.ComboT = ComboWindow;
            double away = Maths.Hypot(target.X - x, target.Z - z);
            if (away == 0) away = 1;
            double push = 2.6 + (weakness ? 1 : 0);
            target.Vx = (target.X - x) / away * push;
            target.Vz = (target.Z - z) / away * push;
            if (target.Action != null) events.Add(new CastCancelEvent { Side = target.Side });
            target.Action = null;
            target.DodgeJumpBuffer = 0;
            // An exposed air dash or dodge recovery can be stopped by a hit.
            target.DodgeT = 0;
            target.AirDashing = false;
            if (target.Combo >= ComboMax)
            {
                target.Down = DownTime;
                target.Combo = 0;
                target.ComboT = 0;
            }
            else
            {
                target.Stun = Stun * Math.Pow(0.78, target.Combo - 1);
            }
            events.Add(new HitEvent { Side = target.Side, By = attacker.Side, Amount = amount, Weakness = weakness, Resisted = resisted, MoveType = move.Type, X = target.X, Z = target.Z, Down = target.Down > 0 });
            if (target.Hp <= 0) events.Add(new KoEvent { Side = target.Side });
            return true;
        }
    }
}
