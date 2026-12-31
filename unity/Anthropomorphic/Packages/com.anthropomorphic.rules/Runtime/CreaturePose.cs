using System;

namespace Anthropomorphic.Rules
{
    /// <summary>
    /// A creature's pose at one moment of its gait, to put on the model's bones (the reference: creaturePose in
    /// public/js/creature/body.js). Angles in radians, forward or up positive; Lift and Squash are shares of the height.
    /// </summary>
    public struct CreaturePose
    {
        public double Lift, Pitch, Roll, Squash, Head, Tail;
        public double ThighL, ThighR, KneeL, KneeR, ArmL, ArmR, ForearmL, ForearmR;

        /// <summary>Wing: the beat now. WingAmp: its size, so the tip can follow the shoulder. WingFold: 1 tucks the wings in.</summary>
        public double Wing, WingAmp, WingFold;

        /// <summary>A body wave travelling down the spine and tail (snakes, fish, serpents): where it is, and its size.</summary>
        public double Wave, WaveAmp;

        /// <param name="mode">How it gets about.</param>
        /// <param name="phase">Radians of the gait cycle.</param>
        /// <param name="move">0 standing … 1 at full run.</param>
        /// <param name="t">Seconds, for idle motion.</param>
        /// <param name="air">Off the ground.</param>
        /// <param name="effort">Ridden: 0 gliding with the wings held out … 1 cruising … 1.5 climbing hard.</param>
        public static CreaturePose At(Gait mode, double phase, double move = 0, double t = 0, bool air = false, double? effort = null)
        {
            double s = Math.Sin(phase);
            double c = Math.Cos(phase);
            // Standing still, arms hang with the elbows a little bent and sway with the breathing (each in its own time,
            // never stiff and never in lockstep).
            double sway = Math.Sin(t * 1.1) * 0.11;
            double swayR = Math.Sin(t * 1.1 + 2.2) * 0.11;
            var p = new CreaturePose
            {
                Squash = Math.Sin(t * 1.8) * 0.012,
                ArmL = 0.05 + sway, ArmR = 0.05 + swayR, ForearmL = 0.25 + Math.Max(0, sway) * 0.8, ForearmR = 0.25 + Math.Max(0, swayR) * 0.8,
                Tail = Math.Sin(t * 1.3) * 0.12, Wave = phase, Head = Math.Sin(t * 0.45) * 0.15,
            };
            double m = Maths.Clamp01(move);
            switch (mode)
            {
                case Gait.Walk: if (m > 0.02) p.Walk(s, c, m); break;
                case Gait.Quad: p.Trot(phase, s, c, m); break;
                case Gait.Slither: p.WaveAmp = 0.12 + m * 0.3; p.Tail = p.Head = p.Lift = 0; break;
                case Gait.Swim:
                    p.WaveAmp = 0.1 + m * 0.25;
                    p.Lift = s * 0.03;
                    p.ArmL = p.ArmR = s * 0.3;
                    p.ForearmL = p.ForearmR = 0.2;
                    p.Tail = 0;
                    p.Roll = s * 0.04;
                    break;
                case Gait.Fly: p.Fly(phase, s, m, t, air, effort); break;
                case Gait.Hover:
                    p.Lift = s * 0.06;
                    p.Roll = Math.Sin(t * 0.9) * 0.06;
                    p.Pitch = m * 0.15;
                    p.ArmL = p.ArmR = 0.25 + s * 0.15;
                    p.ForearmL = p.ForearmR = 0.4 + s * 0.1;
                    break;
                case Gait.Hop: if (m > 0.02 || air) p.Hop(Math.Abs(s), m); break;
            }
            if (air && mode != Gait.Fly && mode != Gait.Hover)
            {
                p.ThighL = 0.6;
                p.ThighR = 0.4;
                p.KneeL = 0.9;
                p.KneeR = 0.7;
                p.ArmL = p.ArmR = 0.5;
                p.ForearmL = p.ForearmR = 0.6;
            }
            return p;
        }

        private void Walk(double s, double c, double m)
        {
            double a = 0.25 + m * 0.45;
            Lift = Math.Abs(c) * 0.03 * (0.5 + m);
            Roll = s * 0.04;
            Pitch = m * 0.12;
            ThighL = s * a;
            ThighR = -s * a;
            KneeL = Math.Max(0, -c) * a * 1.3;
            KneeR = Math.Max(0, c) * a * 1.3;
            ArmL = -s * a * 0.7;
            ArmR = s * a * 0.7;
            ForearmL = 0.3 + Math.Max(0, -s) * a * 0.9;
            ForearmR = 0.3 + Math.Max(0, s) * a * 0.9;
            Tail = s * 0.25;
            Head = 0;
        }

        /// <summary>On four legs; the front ones are its "arms". A trot: diagonal legs together.</summary>
        private void Trot(double phase, double s, double c, double m)
        {
            ArmL = ArmR = ForearmL = ForearmR = 0; // (they stand: no hanging sway)
            if (m <= 0.02) return;
            double a = 0.3 + m * 0.4;
            Lift = Math.Abs(Math.Sin(phase * 2)) * 0.02 * (0.5 + m);
            Pitch = Math.Sin(phase * 2) * 0.03;
            ThighL = ArmR = s * a;
            ThighR = ArmL = -s * a;
            KneeL = Math.Max(0, -c) * a;
            KneeR = Math.Max(0, c) * a;
            Tail = Math.Sin(phase * 2) * 0.3;
            Head = 0;
        }

        private void Fly(double phase, double s, double m, double t, bool air, double? effort)
        {
            if (!air) // perched: wings folded, with the odd small shuffle
            {
                WingFold = 1;
                Wing = Math.Sin(t * 0.8) * 0.04;
                WingAmp = 0.04;
                return;
            }
            WingAmp = (0.75 + m * 0.2) * (effort == null ? 1 : Maths.Clamp(effort.Value, 0.1, 1.3));
            Wing = s * WingAmp;
            Lift = -s * 0.04;
            Pitch = m * 0.3;
            Roll = Math.Sin(t * 0.7) * 0.06;
            ThighL = ThighR = -0.5;
            KneeL = KneeR = 0.8;
            Tail = Math.Sin(phase * 0.5) * 0.15;
            ArmL = ArmR = 0.45 + s * 0.12; // (when they aren't the wings) held in, moving with the beat
            ForearmL = ForearmR = 0.7;
        }

        private void Hop(double up, double m)
        {
            Lift = up * 0.35;
            Squash = up < 0.25 ? -0.12 * (1 - up * 4) : 0.06 * up;
            Pitch = m * 0.1;
            ArmL = ArmR = 0.2 + up * 0.7; // arms up with each hop
            ForearmL = ForearmR = 0.3 + up * 0.4;
        }
    }
}
