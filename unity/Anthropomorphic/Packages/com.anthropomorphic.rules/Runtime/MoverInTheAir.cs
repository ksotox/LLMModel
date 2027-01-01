using System;

namespace Anthropomorphic.Rules.Movement
{
    // The sky drop, the paraglider and riding a flying Pokémon.
    public static partial class MoverRules
    {
        // The sky drop: up to `SkyHeight` metres over the land, then a freefall. Belly down, tracking forward, spread out or
        // head down; the paraglider opens by itself `SkyOpen` metres up.
        private const double SkyHeight = 300, SkyCeiling = 380, SkyBelly = 50, SkyHead = 72, SkySpread = 38, SkyTrack = 16;
        private const double SkyTurn = 1.6, SkyOpen = 45, SkyGravity = 9.8, SkyHeadPull = 0.7, SkyDrag = 0.6;

        /// <summary>This far above the ground (m), the paraglider can open.</summary>
        public const double ParagliderDrop = 6;
        private const double WingSpeed = 9, WingFast = 12, WingSlow = 6.2, WingSink = 1.1, WingFastSink = 2.1, WingSlowSink = 0.75;
        private const double WingTurn = 0.95, WingDescend = 5.5, WingLand = 7, WingFlare = 8;

        private const double FlySlow = 2.5, FlyFast = 17, FlyBoost = 1.35, FlyClimb = 6.5, FlyDive = 10, FlyPowerDive = 30, FlyDiveBoost = 0.6;
        private const double FlyTurn = 1.5, FlyClearance = 1.4, FlyCeiling = 140, FlyWalk = 3.2;

        /// <summary>Starts a sky drop from where `p` is: high over the land, falling.</summary>
        public static void StartSkyDrop(Mover p, IGround ground)
        {
            double floor = ground.HeightAt(p.X, p.Z);
            p.Y = Math.Min(SkyCeiling, Math.Max(floor, ground.WaterAt(p.X, p.Z) ?? floor) + SkyHeight);
            p.Vy = 0;
            p.Vx = Math.Sin(p.Facing) * 4;
            p.Vz = Math.Cos(p.Facing) * 4;
            p.Mode = MoveMode.Skydive;
            p.Bank = p.Dive = p.Coyote = p.Buffer = 0;
            p.Mantle = null;
        }

        /// <summary>One step of the freefall. JumpHeld opens the wing, Down is head down.</summary>
        public static void StepSkydive(Mover p, MoveInput input, double dt, IGround ground)
        {
            double f = Maths.Clamp(input.Forward, -1, 1);
            double turn = Maths.Clamp(input.Right, -1, 1);
            p.Mode = MoveMode.Skydive;
            // Head down or spread out: eased, so the body turns over smoothly.
            p.Dive += ((input.Down ? 1 : f < 0 ? -1 : 0) - p.Dive) * Maths.Clamp01(dt * 2);
            p.Bank += (turn - p.Bank) * Maths.Clamp01(dt * 3);
            p.Facing -= p.Bank * SkyTurn * dt;
            double terminal = p.Dive >= 0 ? SkyBelly + (SkyHead - SkyBelly) * p.Dive : SkyBelly + (SkySpread - SkyBelly) * -p.Dive;
            // Gravity, with air drag growing as the speed nears the terminal one (it is reached, never passed).
            p.Vy -= SkyGravity * (1 + SkyHeadPull * Math.Max(0, p.Dive)) * dt;
            if (-p.Vy > terminal) p.Vy += (-terminal - p.Vy) * Maths.Clamp01(dt * 1.5);
            // Tracking: forward over the land (less when head down: that's for falling fast).
            EaseTowards(p, Math.Max(0, f) * SkyTrack * (1 - Math.Max(0, p.Dive) * 0.5), dt * SkyDrag);
            Glide3D(p, dt, ground.AirRadius);
            double floor = SupportAt(ground, p.X, p.Z, p.Y);
            double above = p.Y - Math.Max(floor, ground.WaterAt(p.X, p.Z) ?? floor);
            // Space opens the wing (high enough to fly it); low down it opens by itself.
            if ((!input.JumpHeld || above <= ParagliderDrop) && above >= SkyOpen) return;
            p.Mode = MoveMode.Paraglide;
            p.Bank = p.Dive = 0;
            p.Vy = Math.Max(p.Vy, -6);
        }

        /// <summary>One step of the paraglider: it flies itself and sinks slowly; Forward speeds up or flares, Right banks.</summary>
        public static void StepParaglide(Mover p, MoveInput input, double dt, IGround ground)
        {
            double f = Maths.Clamp(input.Forward, -1, 1);
            double turn = Maths.Clamp(input.Right, -1, 1);
            p.Mode = MoveMode.Paraglide;
            p.Bank += (turn - p.Bank) * Maths.Clamp01(dt * 2.5);
            p.Facing -= p.Bank * WingTurn * dt; // (right turns the heading clockwise, seen from above)
            double speed = f >= 0 ? WingSpeed + (WingFast - WingSpeed) * f : WingSpeed + (WingSlow - WingSpeed) * -f;
            double sink = f >= 0 ? WingSink + (WingFastSink - WingSink) * f : WingSink + (WingSlowSink - WingSink) * -f;
            // Coming down on purpose: descend (a steeper glide) or land (steeper still, slower), flaring at the end.
            if (input.Land || input.Down)
            {
                double flare = Maths.Clamp01((p.Y - ground.HeightAt(p.X, p.Z)) / WingFlare);
                sink += ((input.Land ? WingLand : WingDescend) - sink) * flare;
                speed *= input.Land ? 0.8 : 1.1;
            }
            EaseTowards(p, speed, dt * 1.5);
            p.Vy += (-sink + ground.LiftAt(p.X, p.Z) - p.Vy) * Maths.Clamp01(dt * 2);
            Glide3D(p, dt, ground.AirRadius);
            Recover(p, dt); // (the wing does the work)
            // Landing: on the ground (feet first, slowing to a run) or in the lake.
            double here = SupportAt(ground, p.X, p.Z, p.Y);
            double? water = ground.WaterAt(p.X, p.Z);
            if (water != null && water.Value - here > SwimDepth && p.Y <= water.Value - SwimDepth)
            {
                p.Y = water.Value - SwimDepth;
                p.Vy = p.Bank = 0;
                p.Mode = MoveMode.Swim;
            }
            else if (p.Y <= here)
            {
                p.Y = here;
                p.Vy = p.Bank = 0;
                p.Mode = MoveMode.Walk;
                p.Vx *= 0.5;
                p.Vz *= 0.5;
            }
            p.Moving = Maths.Hypot(p.Vx, p.Vz);
        }

        /// <summary>
        /// One step on a flying Pokémon's back: Forward is the throttle, Right banks, JumpHeld climbs (and takes off), Down
        /// dives, Land comes down, Sprint boosts. On the ground it walks.
        /// </summary>
        public static void StepFlyer(Mover p, MoveInput input, double dt, IGround ground)
        {
            double f = Maths.Clamp(input.Forward, -1, 1);
            double turn = Maths.Clamp(input.Right, -1, 1);
            p.Mode = MoveMode.Ride;
            double throttle = Maths.Clamp01((p.Throttle ?? 0.5) + f * dt * 0.7);
            p.Bank += (turn * (p.Air ? 1 : 0.4) - p.Bank) * Maths.Clamp01(dt * 3);
            p.Facing -= p.Bank * FlyTurn * dt * (p.Air ? 1 : 1.6);
            if (!p.Air && input.JumpHeld)
            {
                p.Air = true;
                p.Vy = Math.Max(p.Vy, 4);
                throttle = Math.Max(throttle, 0.35);
            }
            // The land key: slow down and come down to the ground under you (Space calls it off).
            if (p.Air && input.Land) p.Landing = true;
            if (input.JumpHeld) p.Landing = false;
            if (p.Air && p.Landing) throttle = Math.Max(0, throttle - dt * 1.6);
            p.Throttle = throttle;
            double speed;
            if (p.Air)
            {
                speed = FlySpeed(p, input, throttle, dt, ground);
            }
            else
            {
                speed = Math.Max(0, f) * FlyWalk;
                p.Vy = 0;
            }
            EaseTowards(p, speed, dt * (p.Air ? 1.8 : 6));
            double nx = p.X + p.Vx * dt;
            double nz = p.Z + p.Vz * dt;
            if (!p.Air)
            {
                KeepWithin(ref nx, ref nz, Math.Max(ground.Radius > 0 ? ground.Radius : ground.AirRadius, Maths.Hypot(p.X, p.Z)));
                if (ground.IsSolid(nx, nz)) { nx = p.X; nz = p.Z; p.Vx = p.Vz = 0; }
            }
            KeepWithin(ref nx, ref nz, ground.AirRadius);
            p.X = nx;
            p.Z = nz;
            if (p.Air) StepFlyerHeight(p, input, dt, ground);
            else p.Y = ground.HeightAt(p.X, p.Z);
            p.Moving = Maths.Hypot(p.Vx, p.Vz);
        }

        /// <summary>The speed wanted in the air; also sets the climb or descent.</summary>
        private static double FlySpeed(Mover p, MoveInput input, double throttle, double dt, IGround ground)
        {
            double speed = FlySlow + (FlyFast - FlySlow) * throttle;
            if (input.Sprint && !p.Landing) speed *= FlyBoost;
            // Holding the dive key builds into a power dive: wings folded, plunging steeply and gaining speed. Near the
            // ground it pulls up by itself (the descent is held to what the height left allows).
            p.Dive += ((input.Down ? 1 : 0) - p.Dive) * Maths.Clamp01(dt * (input.Down ? 0.8 : 2));
            speed *= 1 + FlyDiveBoost * p.Dive;
            double room = p.Y - FloorOrWater(ground, p.X, p.Z) - FlyClearance;
            double descent = p.Landing ? Math.Min(FlyDive, Math.Max(1.5, room * 0.8)) : input.Down ? FlyDive + (FlyPowerDive - FlyDive) * p.Dive : 0;
            double wanted = Math.Max((input.JumpHeld ? FlyClimb : 0) - descent, -Math.Max(1.5, room * 1.1));
            p.Vy += (wanted - p.Vy) * Maths.Clamp01(dt * (p.Dive > 0.3 ? 4 : 2.5));
            return speed;
        }

        private static void StepFlyerHeight(Mover p, MoveInput input, double dt, IGround ground)
        {
            double floor = FloorOrWater(ground, p.X, p.Z);
            p.Y = Math.Min(p.Y + p.Vy * dt, FlyCeiling);
            if (p.Y >= floor + FlyClearance) return;
            // Down near the ground: slow and not climbing, it lands (not on the lake); otherwise it skims up.
            bool water = ground.WaterAt(p.X, p.Z) != null;
            p.OverWater = water && p.Landing; // (landing over the lake: it hovers until you're over land)
            if (!water && Maths.Hypot(p.Vx, p.Vz) < (p.Landing ? 6 : 4.5) && !input.JumpHeld)
            {
                p.Air = p.Landing = p.OverWater = false;
                p.Y = ground.HeightAt(p.X, p.Z);
                p.Vy = p.Bank = 0;
                p.Throttle = 0;
            }
            else
            {
                p.Y = floor + FlyClearance;
                p.Vy = Math.Max(p.Vy, 0);
            }
        }

        private static double FloorOrWater(IGround ground, double x, double z)
        {
            double land = ground.HeightAt(x, z);
            return Math.Max(land, ground.WaterAt(x, z) ?? land);
        }

        /// <summary>Eases the horizontal speed towards `speed`, the way it faces.</summary>
        private static void EaseTowards(Mover p, double speed, double rate)
        {
            double k = Maths.Clamp01(rate);
            p.Vx += (Math.Sin(p.Facing) * speed - p.Vx) * k;
            p.Vz += (Math.Cos(p.Facing) * speed - p.Vz) * k;
        }

        private static void Glide3D(Mover p, double dt, double airRadius)
        {
            double nx = p.X + p.Vx * dt;
            double nz = p.Z + p.Vz * dt;
            KeepWithin(ref nx, ref nz, airRadius);
            p.X = nx;
            p.Z = nz;
            p.Y += p.Vy * dt;
            p.Moving = Maths.Hypot(p.Vx, p.Vz);
        }
    }
}
