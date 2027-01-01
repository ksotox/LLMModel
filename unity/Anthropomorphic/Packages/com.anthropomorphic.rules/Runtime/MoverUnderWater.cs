using System;

namespace Anthropomorphic.Rules.Movement
{
    // Swimming in the Reef: free movement in three dimensions.
    public static partial class MoverRules
    {
        public const double DiveSpeed = 3.4, DiveFast = 8;
        private const double DiveRate = 4.5, DiveBody = 0.5, DiveDrain = 14, DiveRegen = 20, DiveDrift = 0.12;

        /// <summary>
        /// One step under water. The speed eases towards what is wanted with 1 − e^(−rate·dt), the same at any frame rate; the
        /// move is made in steps shorter than the body, each pushed back out of rock, so the swimmer slides along it.
        /// </summary>
        public static void StepSwimmer(Mover p, MoveInput input, double dt, ISea sea)
        {
            double length = Maths.Hypot(input.X, input.Z);
            double ix = length > 1 ? input.X / length : input.X;
            double iz = length > 1 ? input.Z / length : input.Z;
            double up = Maths.Clamp(input.Up, -1, 1);
            bool wants = Maths.Hypot(ix, iz, up) > 0.05;
            bool fast = input.Fast && wants && !p.Exhausted;
            if (fast)
            {
                p.Stamina = Math.Max(0, p.Stamina - DiveDrain * dt);
                if (p.Stamina == 0) p.Exhausted = true;
            }
            else
            {
                p.Stamina = Math.Min(StaminaMax, p.Stamina + DiveRegen * dt);
                if (p.Exhausted && p.Stamina >= Recovered) p.Exhausted = false;
            }
            double top = fast ? DiveFast : DiveSpeed * (p.Exhausted ? 0.7 : 1);
            double k = 1 - Math.Exp(-dt * DiveRate);
            p.Vx += (ix * top - p.Vx) * k;
            p.Vz += (iz * top - p.Vz) * k;
            p.Vy += ((wants ? up * top * 0.8 : DiveDrift) - p.Vy) * k; // left alone, a swimmer drifts gently up

            double dx = p.Vx * dt;
            double dy = p.Vy * dt;
            double dz = p.Vz * dt;
            int n = (int)Math.Floor(Maths.Hypot(dx, dy, dz) / (DiveBody * 0.8)) + 1;
            for (int i = 0; i < n; i++)
            {
                p.X += dx / n;
                p.Y += dy / n;
                p.Z += dz / n;
                for (int o = 0; o < sea.Obstacles.Count; o++) PushOut(p, sea.Obstacles[o]);
                double floor = sea.HeightAt(p.X, p.Z) + DiveBody;
                if (p.Y < floor) { p.Y = floor; if (p.Vy < 0) p.Vy = 0; }
            }
            double ceiling = sea.Top - 0.35;
            if (p.Y > ceiling) { p.Y = ceiling; if (p.Vy > 0) p.Vy = 0; }
            if (sea.Radius > 0) KeepWithin(ref p.X, ref p.Z, sea.Radius);
            p.Moving = Maths.Hypot(p.Vx, p.Vy, p.Vz);
            if (Maths.Hypot(p.Vx, p.Vz) > 0.3) p.Facing += Maths.Turn(p.Facing, Math.Atan2(p.Vx, p.Vz)) * Math.Min(1, dt * 8);
            p.AtSurface = p.Y >= ceiling - 0.05;
        }

        private static void PushOut(Mover p, Sphere o)
        {
            double ox = p.X - o.X;
            double oy = p.Y - o.Y;
            double oz = p.Z - o.Z;
            double d = Maths.Hypot(ox, oy, oz);
            double min = o.R + DiveBody;
            if (d >= min || d <= 1e-6) return;
            double nx = ox / d;
            double ny = oy / d;
            double nz = oz / d;
            p.X += nx * (min - d);
            p.Y += ny * (min - d);
            p.Z += nz * (min - d);
            double into = p.Vx * nx + p.Vy * ny + p.Vz * nz;
            if (into >= 0) return;
            p.Vx -= nx * into;
            p.Vy -= ny * into;
            p.Vz -= nz * into;
        }
    }
}
