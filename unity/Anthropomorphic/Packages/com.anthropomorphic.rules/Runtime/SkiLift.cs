using System;

namespace Anthropomorphic.Rules.Movement
{
    /// <summary>
    /// The chairlift's rope from one station to the other, over towers high enough that the chairs clear the land (the reference:
    /// public/js/sanctuary/liftLine.js). Distances along it are on the map, from the lower station.
    /// </summary>
    public sealed class SkiLift
    {
        /// <summary>The seat hangs this far under the rope.</summary>
        public const double SeatDrop = 2.4;

        /// <summary>The rope over a station's floor: the seat comes by at knee height.</summary>
        public const double RopeHeight = SeatDrop + 0.55;

        /// <summary>From the towers' middle to the chairs: up on one side, down on the other.</summary>
        public const double Side = 1.5;

        /// <summary>Metres a second.</summary>
        public const double Speed = 5;
        private const double Clearance = 8, Spacing = 30;

        /// <summary>What holds the rope up: a tower, or (first and last) a station. Y: the rope there.</summary>
        public sealed class Head { public double X, Y, Z, S, Ground; }

        public readonly struct Seat
        {
            /// <summary>Heading: the way it travels (radians).</summary>
            public readonly double X, Y, Z, Heading;

            public Seat(double x, double y, double z, double heading) { X = x; Y = y; Z = z; Heading = heading; }
        }

        public readonly Head[] Heads;
        public readonly double Length;

        public SkiLift((double x, double y, double z) low, (double x, double y, double z) high, Func<double, double, double> heightAt)
        {
            Length = Maths.Hypot(high.x - low.x, high.z - low.z);
            int spans = Math.Max(2, (int)Math.Ceiling(Length / Spacing));
            double XAt(double s) => low.x + (high.x - low.x) * s / Length;
            double ZAt(double s) => low.z + (high.z - low.z) * s / Length;
            Heads = new Head[spans + 1];
            for (int i = 0; i <= spans; i++)
            {
                double s = Length * i / spans;
                double ground = i == 0 ? low.y : i == spans ? high.y : heightAt(XAt(s), ZAt(s));
                Heads[i] = new Head { X = XAt(s), Z = ZAt(s), S = s, Ground = ground, Y = ground + (i == 0 || i == spans ? RopeHeight : Clearance + SeatDrop + 2) };
            }
            // A raised tower lifts the rope on both of its sides, so this takes a few rounds.
            for (int round = 0; round < 12; round++)
            {
                bool raised = false;
                for (int i = 0; i < spans; i++)
                {
                    var a = Heads[i];
                    var b = Heads[i + 1];
                    double need = 0;
                    for (int k = 1; k < 16; k++)
                    {
                        double u = k / 16.0;
                        double s = a.S + (b.S - a.S) * u;
                        double rope = a.Y + (b.Y - a.Y) * u - Sag(b.S - a.S, u);
                        // (By a station the chairs come down to its floor.)
                        double room = Math.Min(Clearance, 0.5 + Math.Min(s, Length - s) * 0.4);
                        need = Math.Max(need, heightAt(XAt(s), ZAt(s)) + room + SeatDrop - rope);
                    }
                    if (need <= 0.01) continue;
                    if (i > 0) { a.Y += need; raised = true; }
                    if (i + 1 < spans) { b.Y += need; raised = true; }
                }
                if (!raised) break;
            }
        }

        private static double Sag(double span, double u) => span * 0.025 * 4 * u * (1 - u);

        /// <summary>The middle of the rope's two sides at `s` metres; Heading looks up the line.</summary>
        public Seat Rope(double s)
        {
            double t = Maths.Clamp(s, 0, Length);
            int i = 0;
            while (i < Heads.Length - 2 && Heads[i + 1].S < t) i++;
            var a = Heads[i];
            var b = Heads[i + 1];
            double u = (t - a.S) / (b.S - a.S);
            return new Seat(a.X + (b.X - a.X) * u, a.Y + (b.Y - a.Y) * u - Sag(b.S - a.S, u), a.Z + (b.Z - a.Z) * u, Math.Atan2(b.X - a.X, b.Z - a.Z));
        }

        public Seat SeatAt(double s, bool up)
        {
            var r = Rope(s);
            double side = up ? Side : -Side;
            return new Seat(r.X + Math.Cos(r.Heading) * side, r.Y - SeatDrop, r.Z - Math.Sin(r.Heading) * side, up ? r.Heading : r.Heading + Math.PI);
        }

        /// <summary>A chair on its way round: `u` from 0 to 1, up the first half and down the second.</summary>
        public Seat Chair(double u)
        {
            double k = (u % 1 + 1) % 1;
            return k < 0.5 ? SeatAt(k * 2 * Length, true) : SeatAt((1 - (k - 0.5) * 2) * Length, false);
        }
    }

    /// <summary>Riding a chair of the lift (the reference: startLift and stepLift in public/js/sanctuary/sanctuary.js).</summary>
    public sealed class LiftRide
    {
        /// <summary>A seated trainer's hips above their feet.</summary>
        public const double SeatedHips = 0.88;
        private const double Reach = 3.5, StepOff = 6;
        private readonly SkiLift lift;

        public readonly bool Up;

        /// <summary>Metres along the line, now and a step ago.</summary>
        public double S { get; private set; }
        public double Before { get; private set; }

        /// <summary>It is over: at the other station, or jumped off.</summary>
        public bool Done { get; private set; }

        public LiftRide(SkiLift lift, bool up, Mover p)
        {
            this.lift = lift;
            Up = up;
            S = Before = up ? 0 : lift.Length;
            p.Mode = MoveMode.Lift;
            p.Vx = p.Vy = p.Vz = p.Moving = p.Bank = 0;
            p.Mantle = null;
        }

        /// <summary>Whether a ride can start here: true goes up, false down, null: no chair in reach.</summary>
        public static bool? At(SkiLift lift, Mover p)
        {
            if (p.Mode != MoveMode.Walk) return null;
            var low = lift.SeatAt(0, true);
            if (Maths.Hypot(p.X - low.X, p.Z - low.Z) < Reach) return true;
            var high = lift.SeatAt(lift.Length, false);
            return Maths.Hypot(p.X - high.X, p.Z - high.Z) < Reach ? false : (bool?)null;
        }

        /// <summary>High enough to jump off into the paraglider.</summary>
        public static bool High(Mover p, IGround ground) => p.Y - ground.HeightAt(p.X, p.Z) > MoverRules.ParagliderDrop;

        public void Step(Mover p, bool jump, double dt, IGround ground)
        {
            Before = S;
            S = Maths.Clamp(S + (Up ? 1 : -1) * SkiLift.Speed * dt, 0, lift.Length);
            var seat = lift.SeatAt(S, Up);
            p.X = seat.X;
            p.Y = seat.Y - SeatedHips;
            p.Z = seat.Z;
            p.Facing = seat.Heading;
            if (jump && High(p, ground))
            {
                Done = true;
                p.Mode = MoveMode.Fall; // until the paraglider opens (Jump still held)
                p.Vy = -0.2;
                p.Vx = Math.Sin(seat.Heading) * SkiLift.Speed;
                p.Vz = Math.Cos(seat.Heading) * SkiLift.Speed;
            }
            else if (Up ? S >= lift.Length : S <= 0)
            {
                Done = true;
                var end = lift.Heads[Up ? lift.Heads.Length - 1 : 0];
                p.X = end.X + Math.Sin(seat.Heading) * StepOff;
                p.Z = end.Z + Math.Cos(seat.Heading) * StepOff;
                p.Y = ground.HeightAt(p.X, p.Z);
                p.Mode = MoveMode.Walk;
            }
        }
    }
}
