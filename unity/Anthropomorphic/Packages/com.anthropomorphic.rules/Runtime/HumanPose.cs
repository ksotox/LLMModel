using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using Anthropomorphic.Rules.Movement;

namespace Anthropomorphic.Rules
{
    public enum TrainerState { Idle, Walk, Run, Jump, Fall, Glide, Swim, Mantle }

    /// <summary>
    /// A trainer's limbs at one moment, in radians, forward positive; ArmOut: raised sideways. The reference: gait() in
    /// public/js/sanctuary/rig.js. (Its seated and falling poses come with the ski lift and the flying.)
    /// </summary>
    public struct HumanPose
    {
        public double Lean, HipsBob, ThighL, ThighR, KneeL, KneeR, ArmL, ArmR, ForearmL, ForearmR, ArmOutL, ArmOutR, Head;

        /// <summary>What the trainer is doing. `before`: the state last time (walking and running have a margin, so they don't flicker).</summary>
        public static TrainerState StateOf(Mover p, TrainerState? before = null)
        {
            switch (p.Mode)
            {
                case MoveMode.Mantle: return TrainerState.Mantle;
                case MoveMode.Swim: return TrainerState.Swim;
                case MoveMode.Glide: return TrainerState.Glide;
                case MoveMode.Fall: return p.Vy > 0.5 ? TrainerState.Jump : TrainerState.Fall;
            }
            if (p.Moving > 5.5 || before == TrainerState.Run && p.Moving > 4.4) return TrainerState.Run;
            bool moved = before == TrainerState.Walk || before == TrainerState.Run;
            return p.Moving > 0.4 || moved && p.Moving > 0.25 ? TrainerState.Walk : TrainerState.Idle;
        }

        /// <summary>`phase`: radians of the stride. `speed`: 0 to 1 of a full stride. `t`: the clock, for breathing.</summary>
        public static HumanPose At(TrainerState state, double phase, double speed = 1, double t = 0)
        {
            double s = Math.Sin(phase);
            double c = Math.Cos(phase);
            var p = new HumanPose { ForearmL = 0.15, ForearmR = 0.15 };
            switch (state)
            {
                case TrainerState.Mantle:
                    p.Lean = 0.35;
                    p.ThighL = 0.95;
                    p.ThighR = 0.55;
                    p.KneeL = 1.2;
                    p.KneeR = 0.8;
                    p.ArmL = p.ArmR = 1.9;
                    p.ForearmL = p.ForearmR = 0.7;
                    break;
                case TrainerState.Walk:
                case TrainerState.Run:
                    bool run = state == TrainerState.Run;
                    double a = (run ? 0.85 : 0.5) * Maths.Clamp(speed, 0.3, 1);
                    p.Lean = run ? 0.2 : 0.06;
                    p.HipsBob = Math.Abs(c) * (run ? 0.06 : 0.03);
                    p.ThighL = s * a;
                    p.ThighR = -s * a;
                    p.KneeL = Math.Max(0, -c) * a * 1.4 + 0.05;
                    p.KneeR = Math.Max(0, c) * a * 1.4 + 0.05;
                    p.ArmL = -s * a * 0.8;
                    p.ArmR = s * a * 0.8;
                    p.ForearmL = p.ForearmR = run ? 1.2 : 0.35;
                    break;
                case TrainerState.Jump:
                    p.Lean = 0.1;
                    p.ThighL = 0.7;
                    p.ThighR = 0.3;
                    p.KneeL = 1.1;
                    p.KneeR = 0.7;
                    p.ArmOutL = p.ArmOutR = 0.6;
                    p.ForearmL = p.ForearmR = 0.4;
                    break;
                case TrainerState.Fall:
                    p.ThighL = 0.25;
                    p.ThighR = 0.1;
                    p.KneeL = 0.4;
                    p.KneeR = 0.3;
                    p.ArmOutL = p.ArmOutR = 1.1;
                    p.ForearmL = p.ForearmR = 0.3;
                    p.Head = -0.1;
                    break;
                case TrainerState.Glide: // holding the glider's bar overhead, legs trailing
                    p.Lean = 0.15;
                    p.ThighL = -0.15;
                    p.ThighR = -0.1;
                    p.KneeL = 0.3;
                    p.KneeR = 0.2;
                    p.ArmOutL = p.ArmOutR = 2.6;
                    p.ForearmL = p.ForearmR = 0.2;
                    p.Head = -0.15;
                    break;
                case TrainerState.Swim: // breaststroke arms, a flutter kick
                    double kick = Math.Sin(phase * 2);
                    p.ThighL = kick * 0.35;
                    p.ThighR = -kick * 0.35;
                    p.KneeL = 0.25 + Math.Max(0, kick) * 0.4;
                    p.KneeR = 0.25 + Math.Max(0, -kick) * 0.4;
                    p.ArmL = p.ArmR = 1.4 + s * 0.6;
                    p.ArmOutL = p.ArmOutR = 0.6 + c * 0.5;
                    p.ForearmL = p.ForearmR = 0.3;
                    p.Head = -0.6;
                    break;
                default: // idle: breathing, a slight sway of the arms
                    p.Lean = Math.Sin(t * 1.7) * 0.03;
                    p.ArmL = Math.Sin(t * 0.9) * 0.04;
                    p.ArmR = -p.ArmL;
                    p.ArmOutL = p.ArmOutR = 0.05;
                    break;
            }
            return p;
        }
    }

    /// <summary>Which bone is which part of a person, by its name (the reference: findRig() in public/js/sanctuary/rig.js).</summary>
    public sealed class HumanRig
    {
        private static readonly (string part, string[] patterns)[] Parts =
        {
            ("hips", new[] { "hips", "pelvis", "hip" }),
            ("spine", new[] { "spine", "spine0", "spine1", "spine01" }),
            ("chest", new[] { "chest", "spine2", "spine3", "upperchest", "spine02", "spine03" }),
            ("neck", new[] { "neck", "neck1", "neck01" }),
            ("head", new[] { "head" }),
            ("thigh", new[] { "*thigh", "*upleg", "*upperleg", "thigh*", "upperleg*" }),
            ("knee", new[] { "*leg", "*calf", "*knee", "*lowerleg", "*shin", "calf*", "shin*", "lowerleg*" }),
            ("foot", new[] { "*foot", "*ankle", "foot*" }),
            ("shoulder", new[] { "*shoulder", "*clavicle", "shoulder*", "clavicle*" }),
            ("arm", new[] { "*arm", "*arma", "*upperarm", "upperarm*", "arm*" }),
            ("forearm", new[] { "*forearm", "*lowerarm", "*elbow", "forearm*", "lowerarm*" }),
            ("hand", new[] { "*hand", "*wrist", "hand*", "wrist*" }),
        };

        private readonly Dictionary<string, string> found = new Dictionary<string, string>();

        public HumanRig(IEnumerable<string> bones)
        {
            var byName = new Dictionary<string, string>();
            foreach (string bone in bones)
            {
                string plain = Regex.Replace(Regex.Replace(Regex.Replace(bone.ToLowerInvariant(), "^.*[:|]", ""), @"_\d+$", ""), "[^a-z0-9]", "");
                if (!byName.ContainsKey(plain)) byName[plain] = bone;
            }
            foreach (var (part, patterns) in Parts)
            {
                bool sided = patterns[0].Contains("*");
                foreach (string side in sided ? new[] { "L", "R" } : new[] { "" })
                    foreach (string pattern in patterns)
                    {
                        string bone = null;
                        foreach (string s in side == "L" ? new[] { "l", "left" } : side == "R" ? new[] { "r", "right" } : new[] { "" })
                            if (bone == null) byName.TryGetValue(pattern.Replace("*", s), out bone);
                        if (bone == null) continue;
                        found[part + side] = bone;
                        break;
                    }
            }
            if (this["chest"] != null && this["chest"] == this["spine"]) found.Remove("chest");
        }

        public IReadOnlyDictionary<string, string> Bones => found;

        /// <summary>The bone of a part ("hips", "thighL", "forearmR"), or null.</summary>
        public string this[string part] => found.TryGetValue(part, out string bone) ? bone : null;

        /// <summary>Enough of a person to walk with.</summary>
        public bool CanWalk => this["thighL"] != null && this["thighR"] != null && this["armL"] != null && this["armR"] != null;
    }
}
