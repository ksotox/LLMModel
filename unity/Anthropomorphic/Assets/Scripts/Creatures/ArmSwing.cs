using System;
using System.Collections.Generic;
using System.Linq;
using Anthropomorphic.Rules;
using UnityEngine;

namespace Anthropomorphic.Game.Creatures
{
    /// <summary>
    /// Arms that move on a Pokémon whose own animation leaves them hanging still: a sway with its breathing, a swing with its stride, laid
    /// over the animation each frame. The reference: public/js/creature/armSwing.js.
    /// </summary>
    public sealed class ArmSwing
    {
        private const float Still = 7; // degrees: an arm turning less than this isn't moved by the animation
        private const int Looks = 9; // at so many moments of each animation
        private readonly Transform model;
        private readonly List<(int side, bool forearm, Transform bone)> arms = new List<(int, bool, Transform)>();
        private readonly Dictionary<Transform, (Quaternion under, Quaternion written)> last = new Dictionary<Transform, (Quaternion, Quaternion)>();
        private (double phase, double clock, double move)? now;

        private ArmSwing(Transform model) => this.model = model;

        /// <summary>Null when it has no arms, or its animations move them. Leaves the model as the last animation has it.</summary>
        public static ArmSwing For(Model model, BodyPlan plan)
        {
            if (plan.Mode == Gait.Fly || plan.Mode == Gait.Quad || plan.Mode == Gait.Slither) return null; // (wings, legs, none)
            var bones = BoneTurn.BonesOf(model.Stand.transform);
            var parts = new BoneParts(bones.Keys, false);
            var all = parts.Arm.Concat(parts.Forearm).Select(b => bones[b.Name]).ToList();
            var moved = new HashSet<Transform>();
            var clips = model.Stand.GetComponentInChildren<Animation>();
            foreach (var clip in model.Clips)
            {
                if (clip.name.IndexOf("attack", StringComparison.OrdinalIgnoreCase) >= 0 || clip.name.IndexOf("faint", StringComparison.OrdinalIgnoreCase) >= 0) continue;
                clip.SampleAnimation(clips.gameObject, 0);
                var first = all.ConvertAll(b => b.localRotation);
                for (int k = 1; k < Looks; k++)
                {
                    clip.SampleAnimation(clips.gameObject, clip.length * k / Looks);
                    for (int i = 0; i < all.Count; i++) if (Quaternion.Angle(first[i], all[i].localRotation) >= Still) moved.Add(all[i]);
                }
            }
            var swing = new ArmSwing(model.Stand.transform);
            foreach (var b in parts.Arm) if (!moved.Contains(bones[b.Name])) swing.arms.Add((b.Side, false, bones[b.Name]));
            foreach (var b in parts.Forearm) if (!moved.Contains(bones[b.Name]) && swing.arms.Exists(a => !a.forearm && a.side == b.Side)) swing.arms.Add((b.Side, true, bones[b.Name]));
            return swing.arms.Count > 0 ? swing : null;
        }

        /// <summary>For this frame: where in its stride it is, its clock and how fast it goes (0 to 1). Null: leave the arms alone.</summary>
        public void Set((double phase, double clock, double move)? at) => now = at;

        /// <summary>Once a frame, after the animation.</summary>
        public void Turn()
        {
            if (!(now is { } at)) return;
            now = null; // (out of sight nothing asks again)
            double m = Maths.Clamp01(at.move);
            double Swing(int side) => Math.Sin(at.clock * 1.3 + (side > 0 ? 0 : 2.2)) * 0.1 * (1 - m) + 0.06 - Math.Sin(at.phase) * 0.45 * m * (side > 0 ? 1 : -1);
            foreach (var (side, forearm, bone) in arms)
            {
                // A bone the animation didn't set this frame still holds our last turn: start from under it, so turns never add up.
                var under = bone.localRotation;
                if (last.TryGetValue(bone, out var l) && Quaternion.Dot(l.written, under) > 0.9999999f) under = l.under;
                bone.localRotation = under;
                double swing = Swing(side);
                var parent = Quaternion.Inverse(model.rotation) * bone.parent.rotation;
                bone.localRotation = Quaternion.Inverse(parent) * Axes.AboutX(-(forearm ? 0.12 + Math.Max(0, swing) * 0.5 : swing)) * parent * under;
                last[bone] = (under, bone.localRotation);
            }
        }
    }
}
