using System;

namespace Anthropomorphic.Rules.Movement
{
    public enum MoveMode { Walk, Fall, Glide, Swim, Mantle, Skydive, Paraglide, Ride, Lift }

    /// <summary>
    /// What is asked for this step. X, Z: a direction in the world, up to 1 long. Forward, Right: the raw keys (−1…1), for
    /// what is steered. Up (−1…1) and Fast are for swimming.
    /// </summary>
    public struct MoveInput
    {
        public double X, Z, Up, Forward, Right;

        /// <summary>Pressed this very step.</summary>
        public bool Jump;
        public bool JumpHeld, Sprint, Down, Land, Fast;
    }

    /// <summary>Who moves: the trainer on foot, falling, swimming or flying, or on a Pokémon's back.</summary>
    public sealed class Mover
    {
        public double X, Y, Z, Vx, Vy, Vz;

        /// <summary>The heading (radians): 0 looks along +z, a quarter turn along +x.</summary>
        public double Facing = Math.PI;
        public MoveMode Mode = MoveMode.Walk;
        public double Stamina = MoverRules.StaminaMax;

        /// <summary>Out of stamina: no sprinting or gliding until some is back.</summary>
        public bool Exhausted;

        /// <summary>The speed now (m/s).</summary>
        public double Moving;

        /// <summary>Leaning into a turn, −1…1 (in the air).</summary>
        public double Bank;

        /// <summary>1: head down or wings folded; −1: spread out.</summary>
        public double Dive;

        /// <summary>A mount's speed, 0…1. Null until it is first ridden.</summary>
        public double? Throttle;
        public bool Air, Landing, OverWater, AtSurface;

        internal double Rest, Coyote, Buffer;
        internal Climb Mantle;

        /// <summary>Climbing onto a ledge: from, to, and how far along (0…1).</summary>
        internal sealed class Climb { public double X0, Y0, Z0, X, Y, Z, T; }

        public static Mover OnFoot(double x = 0, double z = 4) => new Mover { X = x, Z = z };

        public static Mover InWater(double x = 0, double y = 4, double z = 6) => new Mover { X = x, Y = y, Z = z, Mode = MoveMode.Swim };
    }

    /// <summary>
    /// The trainer's movement (the reference: public/js/sanctuary/player.js, which explains the design). Every Step changes the
    /// mover it is given; call them 60 times a second.
    /// </summary>
    public static partial class MoverRules
    {
        public const double Walk = 4.2, Sprint = 7.6, Swim = 2.4, Glide = 6.8;
        public const double StaminaMax = 100;
        public const double SwimDepth = 0.7; // deeper water than this is swum, not waded
        private const double Accel = 30, Brake = 22, AirControl = 7;
        private const double Jump = 7.2, Gravity = 21, GlideGravity = 3.2, GlideFall = 1.7;
        private const double CoyoteTime = 0.12; // you can still jump this long after leaving an edge
        private const double JumpBuffer = 0.14; // a jump pressed this long before landing still counts
        private const double MaxClimb = 1.15; // rise per unit walked that still counts as walkable
        private const double SprintDrain = 15, GlideDrain = 11, Regen = 24, RegenDelay = 0.6, Recovered = 30;
        private const double MantleTime = 0.26, MantleReach = 0.65, LedgePad = 0.23;

        private static double SupportAt(IGround ground, double x, double z, double y)
        {
            double floor = ground.HeightAt(x, z);
            var ledge = ground.Ledge;
            return ledge != null && y >= ledge.Top - 0.02 && ledge.Contains(x, z) ? Math.Max(floor, ledge.Top) : floor;
        }

        /// <summary>One step of the trainer: on foot, jumping, gliding, swimming, or (once started) falling and paragliding.</summary>
        public static void Step(Mover p, MoveInput input, double dt, IGround ground)
        {
            if (p.Mantle != null) { StepMantle(p, dt, ground); return; }
            double length = Maths.Hypot(input.X, input.Z);
            double ix = length > 1 ? input.X / length : input.X;
            double iz = length > 1 ? input.Z / length : input.Z;
            double wants = Math.Min(1, length);
            double floor = SupportAt(ground, p.X, p.Z, p.Y);
            double? water = ground.WaterAt(p.X, p.Z);
            bool swimming = water != null && water.Value - floor > SwimDepth && p.Y <= water.Value - SwimDepth + 0.25;
            bool onGround = !swimming && p.Y <= floor + 0.02 && p.Vy <= 0;

            p.Buffer = input.Jump ? JumpBuffer : Math.Max(0, p.Buffer - dt);
            p.Coyote = onGround || swimming ? CoyoteTime : Math.Max(0, p.Coyote - dt);
            if (!swimming && (p.Buffer > 0 || input.JumpHeld) && wants > 0.15 && StartMantle(p, ix, iz, wants, ground)) { StepMantle(p, dt, ground); return; }
            if (p.Mode == MoveMode.Skydive) { StepSkydive(p, input, dt, ground); return; }
            if (p.Mode == MoveMode.Paraglide && !swimming && !onGround) { StepParaglide(p, input, dt, ground); return; }
            if (swimming) p.Mode = MoveMode.Swim;
            else if (onGround) p.Mode = MoveMode.Walk;
            else if (p.Mode != MoveMode.Glide) p.Mode = MoveMode.Fall;
            if (p.Buffer > 0 && p.Coyote > 0 && p.Mode != MoveMode.Glide)
            {
                p.Vy = Jump * (swimming ? 0.8 : 1);
                p.Mode = MoveMode.Fall;
                p.Buffer = 0;
                p.Coyote = 0;
            }
            // High up, Space held on the way down opens the paraglider.
            if ((p.Mode == MoveMode.Fall || p.Mode == MoveMode.Glide) && input.JumpHeld && p.Vy <= 0 && p.Y - floor > ParagliderDrop)
            {
                p.Bank = 0;
                StepParaglide(p, input, dt, ground);
                return;
            }
            // The glider opens when Space is held on the way down, and folds on landing, release or exhaustion.
            if (p.Mode == MoveMode.Fall && input.JumpHeld && p.Vy < -0.5 && !p.Exhausted && p.Y - floor > 0.6) p.Mode = MoveMode.Glide;
            if (p.Mode == MoveMode.Glide && (!input.JumpHeld || p.Exhausted)) p.Mode = MoveMode.Fall;

            // Stamina: sprinting and gliding use it; resting a moment brings it back; at 0, recover first.
            bool sprinting = input.Sprint && wants > 0.1 && p.Mode == MoveMode.Walk && !p.Exhausted;
            double drain = sprinting ? SprintDrain : p.Mode == MoveMode.Glide ? GlideDrain : 0;
            if (drain > 0) Tire(p, drain * dt);
            else Recover(p, dt);

            StepSpeed(p, ix, iz, wants, sprinting, dt);
            StepAcross(p, floor, dt, ground);
            StepHeight(p, dt, ground);
            p.Moving = Maths.Hypot(p.Vx, p.Vz);
            if (p.Moving > 0.3) p.Facing += Maths.Turn(p.Facing, Math.Atan2(p.Vx, p.Vz)) * Maths.Clamp01(dt * 12);
        }

        private static void Tire(Mover p, double amount)
        {
            p.Stamina = Math.Max(0, p.Stamina - amount);
            p.Rest = 0;
            if (p.Stamina == 0) p.Exhausted = true;
        }

        private static void Recover(Mover p, double dt)
        {
            p.Rest += dt;
            if (p.Rest >= RegenDelay) p.Stamina = Math.Min(StaminaMax, p.Stamina + Regen * dt);
            if (p.Exhausted && p.Stamina >= Recovered) p.Exhausted = false;
        }

        private static bool StartMantle(Mover p, double ix, double iz, double wants, IGround ground)
        {
            var ledge = ground.Ledge;
            if (ledge == null) return false;
            double rise = ledge.Top - p.Y;
            double toward = (ledge.X - p.X) * ix + (ledge.Z - p.Z) * iz;
            double reach = MantleReach / wants;
            bool atFace = !ledge.Contains(p.X, p.Z) && ledge.Contains(p.X + ix * reach, p.Z + iz * reach, LedgePad);
            if (rise < 0.16 || rise > 1.2 || toward <= 0 || !atFace || ground.IsSolid(ledge.X, ledge.Z)) return false;
            p.Mantle = new Mover.Climb { X0 = p.X, Y0 = p.Y, Z0 = p.Z, X = ledge.X, Y = ledge.Top, Z = ledge.Z };
            p.Mode = MoveMode.Mantle;
            p.Vx = p.Vy = p.Vz = p.Moving = p.Buffer = p.Coyote = 0;
            p.Facing = Math.Atan2(ledge.X - p.X, ledge.Z - p.Z);
            return true;
        }

        private static void StepMantle(Mover p, double dt, IGround ground)
        {
            var m = p.Mantle;
            m.T = Math.Min(1, m.T + dt / MantleTime);
            double rise = Ease(Maths.Clamp01(m.T / 0.6)); // up first,
            double across = Ease(Maths.Clamp01((m.T - 0.6) / 0.4)); // then onto it
            double x = m.X0 + (m.X - m.X0) * across;
            double z = m.Z0 + (m.Z - m.Z0) * across;
            if (ground.IsSolid(x, z))
            {
                p.Mantle = null;
                p.Mode = MoveMode.Fall;
                return;
            }
            p.X = x;
            p.Z = z;
            p.Y = m.Y0 + (m.Y - m.Y0) * rise;
            if (m.T < 1) return;
            p.Mantle = null;
            p.Mode = MoveMode.Walk;
        }

        private static double Ease(double a) => a * a * (3 - 2 * a);

        /// <summary>Horizontal speed: accelerate towards what is wanted; brake when nothing is.</summary>
        private static void StepSpeed(Mover p, double ix, double iz, double wants, bool sprinting, double dt)
        {
            double top = p.Mode == MoveMode.Swim ? Swim : p.Mode == MoveMode.Glide ? Glide : sprinting ? Sprint : Walk * (p.Exhausted ? 0.7 : 1);
            double grip = p.Mode == MoveMode.Walk ? (wants > 0 ? Accel : Brake) : p.Mode == MoveMode.Swim ? 8 : AirControl;
            double tx = ix * top;
            double tz = iz * top;
            double k = Maths.Clamp01(grip * dt / Math.Max(0.001, Maths.Hypot(tx - p.Vx, tz - p.Vz)));
            p.Vx += (tx - p.Vx) * k;
            p.Vz += (tz - p.Vz) * k;
            if (p.Mode != MoveMode.Glide || wants >= 0.1) return;
            // A glider keeps going the way it faces.
            p.Vx += (Math.Sin(p.Facing) * top * 0.6 - p.Vx) * Maths.Clamp01(dt * 2);
            p.Vz += (Math.Cos(p.Facing) * top * 0.6 - p.Vz) * Maths.Clamp01(dt * 2);
        }

        private static void StepAcross(Mover p, double floor, double dt, IGround ground)
        {
            double nx = p.X + p.Vx * dt;
            double nz = p.Z + p.Vz * dt;
            double step = Maths.Hypot(nx - p.X, nz - p.Z);
            // Too steep to walk up.
            if (p.Mode == MoveMode.Walk && step > 1e-6 && (SupportAt(ground, nx, nz, p.Y) - floor) / step > MaxClimb)
            {
                nx = p.X;
                nz = p.Z;
                p.Vx = p.Vz = 0;
            }
            // Solid things (trees, rocks, ruins): slide along them instead of walking through.
            if (Blocks(p, nx, nz, ground))
            {
                if (!Blocks(p, nx, p.Z, ground)) { nz = p.Z; p.Vz = 0; }
                else if (!Blocks(p, p.X, nz, ground)) { nx = p.X; p.Vx = 0; }
                else { nx = p.X; nz = p.Z; p.Vx = p.Vz = 0; }
            }
            // The edge; landed further out (from the air), you can walk back in but no further out.
            if (ground.Radius > 0) KeepWithin(ref nx, ref nz, Math.Max(ground.Radius, Maths.Hypot(p.X, p.Z)));
            p.X = nx;
            p.Z = nz;
        }

        private static bool Blocks(Mover p, double x, double z, IGround ground)
        {
            var ledge = ground.Ledge;
            return ground.IsSolid(x, z) || (ledge != null && p.Y < ledge.Top - 0.02 && ledge.Contains(x, z, LedgePad));
        }

        private static void KeepWithin(ref double x, ref double z, double radius)
        {
            double r = Maths.Hypot(x, z);
            if (r <= radius) return;
            x *= radius / r;
            z *= radius / r;
        }

        private static void StepHeight(Mover p, double dt, IGround ground)
        {
            double here = SupportAt(ground, p.X, p.Z, p.Y);
            double? level = ground.WaterAt(p.X, p.Z);
            if (p.Mode == MoveMode.Swim && level != null && p.Vy <= 0)
            {
                p.Y = Math.Max(here, level.Value - SwimDepth);
                p.Vy = 0;
                return;
            }
            if (p.Mode == MoveMode.Walk && p.Y - here <= 0.6)
            {
                p.Y = here; // follows the ground down slopes as well as up
                p.Vy = 0;
                return;
            }
            if (p.Mode == MoveMode.Walk) p.Mode = MoveMode.Fall; // walked off an edge
            p.Vy -= (p.Mode == MoveMode.Glide ? GlideGravity : Gravity) * dt;
            if (p.Mode == MoveMode.Glide) p.Vy = Math.Max(p.Vy, -GlideFall);
            p.Y += p.Vy * dt;
            if (p.Y > here) return;
            p.Y = here;
            p.Vy = 0;
            p.Mode = MoveMode.Walk;
        }
    }
}
