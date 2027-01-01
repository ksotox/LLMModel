using System;
using System.Collections.Generic;
using System.Linq;
using Anthropomorphic.Rules;
using UnityEngine;

namespace Anthropomorphic.Game.Creatures
{
    /// <summary>
    /// Moves a creature's body and limbs from its build and speed (CreaturePose), on whatever skeleton its model has; a model with an
    /// animation of its own plays that instead. The reference: public/js/creature/animate.js.
    /// </summary>
    public sealed class CreatureAnimator
    {
        /// <summary>Its eyes and flames, when it has any.</summary>
        public CreatureLife Life;

        /// <summary>In the Reef everyone swims, whatever its build.</summary>
        public bool Swims;
        private readonly BodyPlan plan;
        private readonly Model model;
        private readonly Vector3 restPosition, restScale;
        private readonly Quaternion restTurn;
        private readonly List<(int side, BoneTurn joint)> thighs, knees, arms, forearms;
        private readonly List<BoneTurn> tail, spine, all;
        private readonly BoneTurn head;
        private readonly List<(int side, List<BoneTurn> chain)> wings = new List<(int, List<BoneTurn>)>();
        private readonly bool hasBones;
        private readonly Animation clips;
        private readonly string idle, walk, attack;
        private double phase = UnityEngine.Random.value * Math.PI * 2, clock = UnityEngine.Random.value * 10;
        private float gesture;
        private ArmSwing swing;

        public CreatureAnimator(Model model, BodyPlan plan)
        {
            this.model = model;
            this.plan = plan;
            var body = model.Body;
            restPosition = body.localPosition;
            restTurn = body.localRotation;
            restScale = body.localScale;
            clips = model.Stand.GetComponentInChildren<Animation>();
            if (clips != null && model.Clips.Length > 0)
            {
                string Named(params string[] words) => model.Clips.FirstOrDefault(c => words.Any(w => c.name.IndexOf(w, StringComparison.OrdinalIgnoreCase) >= 0))?.name;
                idle = Named("idle", "stand", "wait") ?? model.Clips.FirstOrDefault(c => !Regular(c.name))?.name;
                walk = Named("walk", "run", "move");
                attack = Named("attack");
                foreach (AnimationState state in clips) state.wrapMode = state.name == attack ? WrapMode.Once : WrapMode.Loop;
                if (idle != null)
                {
                    swing = ArmSwing.For(model, plan);
                    clips.Play(idle);
                    return;
                }
            }
            clips = null;

            AutoRig.Apply(model, plan.Mode);
            var bones = BoneTurn.BonesOf(model.Stand.transform);
            bool flies = plan.Mode == Gait.Fly;
            var parts = new BoneParts(bones.Keys, flies || plan.Mode == Gait.Swim);
            BoneTurn Of(string name) => new BoneTurn(bones[name], model.Stand.transform);
            List<(int, BoneTurn)> Pick(List<BoneParts.Bone> list) => list.Select(b => (b.Side, Of(b.Name))).ToList();
            thighs = Pick(parts.Thigh);
            knees = Pick(parts.Knee);
            arms = Pick(parts.Arm);
            forearms = Pick(parts.Forearm);
            tail = parts.Tail.Select(b => Of(b.Name)).ToList();
            spine = parts.Spine.Select(b => Of(b.Name)).ToList();
            head = parts.Head.Count > 0 ? Of(parts.Head[0].Name) : null;
            foreach (int side in new[] { 1, -1 })
            {
                string First(params List<BoneParts.Bone>[] lists) => lists.SelectMany(l => l).FirstOrDefault(b => b.Side == side).Name;
                string wing = First(parts.Wing);
                string arm = First(parts.Shoulder, parts.Arm);
                string feeler = First(parts.Feeler);
                bool armIsWing = false;
                if (wing == null && (flies || plan.Mode == Gait.Swim))
                {
                    float armReach = flies && arm != null ? Reach(bones[arm]) : 0;
                    float feelerReach = feeler != null ? Reach(bones[feeler]) : 0;
                    armIsWing = armReach > 0 && feelerReach <= armReach * 1.1f;
                    wing = armIsWing ? arm : feelerReach > 0 ? feeler : null;
                }
                if (wing == null) continue;
                wings.Add((side, Chain(bones[wing]).Select(b => new BoneTurn(b, model.Stand.transform)).ToList()));
                if (armIsWing) arms.RemoveAll(a => a.side == side); // a bird's arms are its wings: they don't also swing
            }
            all = thighs.Concat(knees).Concat(arms).Concat(forearms).Select(p => p.joint).Concat(tail).Concat(spine).Concat(wings.SelectMany(w => w.chain)).ToList();
            if (head != null) all.Add(head);
            hasBones = thighs.Count + arms.Count + wings.Count + tail.Count + spine.Count > 0;
        }

        /// <summary>After the animation has run this frame.</summary>
        public void Late() => swing?.Turn();

        private static bool Regular(string clip) => new[] { "attack", "faint", "walk", "run", "damage" }.Any(w => clip.IndexOf(w, StringComparison.OrdinalIgnoreCase) >= 0);

        /// <summary>An attack: its own clip, or both arms thrown forward and back.</summary>
        public void Attack()
        {
            gesture = 0.55f;
            if (clips == null || attack == null) return;
            clips.CrossFade(attack, 0.1f);
            clips.CrossFadeQueued(idle, 0.2f);
        }

        /// <summary>`speed`: metres a second. `air`: off the ground (a flyer beating its wings). `effort`: how hard, when it is ridden.</summary>
        public void Update(float dt, double speed, bool air, double? effort = null)
        {
            Life?.Update(dt);
            clock += dt;
            gesture = Mathf.Max(0, gesture - dt);
            phase = (phase + dt * plan.GaitRate(speed) * Math.PI * 2) % (Math.PI * 200);
            double move = Math.Min(1, speed / Math.Max(0.1, plan.RunSpeed));
            var p = CreaturePose.At(Swims ? Gait.Swim : plan.Mode, phase, move, clock, air, effort);
            var body = model.Body;
            if (clips != null)
            {
                if (walk != null && gesture <= 0) clips.CrossFade(speed > 0.1 || effort != null ? walk : idle, 0.25f);
                else if (speed > 0.1) body.localPosition = restPosition + Vector3.up * (float)(Math.Abs(p.Lift) * model.Height); // (it has no walk: it bobs along)
                swing?.Set(gesture > 0 ? null : ((double, double, double)?)(phase, clock, move));
                return;
            }
            if (gesture > 0)
            {
                double k = Math.Sin((1 - gesture / 0.55) * Math.PI);
                p.ArmL = p.ArmR = Math.Max(p.ArmL, 1.3 * k);
                p.ForearmL = p.ForearmR = 0.2 + 0.5 * k;
            }

            body.localPosition = restPosition + Vector3.up * (float)(p.Lift * model.Height);
            var turn = Axes.AboutZ(p.Roll) * Axes.AboutX(p.Pitch) * restTurn;
            // A model with no bones to bend snakes and swims with its whole body instead.
            if (!hasBones && p.WaveAmp > 0) turn = Axes.AboutY(Math.Sin(p.Wave) * p.WaveAmp * 0.5) * turn;
            if (!hasBones && p.Wing != 0) turn = Axes.AboutZ(p.Wing * 0.08) * turn;
            body.localRotation = turn;
            body.localScale = Vector3.Scale(restScale, new Vector3((float)(1 - p.Squash * 0.5), (float)(1 + p.Squash), (float)(1 - p.Squash * 0.5)));
            if (!hasBones) return;
            foreach (var joint in all) joint.Reset();
            foreach (var (side, joint) in thighs) joint.Turn(Axes.AboutX(-(side > 0 ? p.ThighL : p.ThighR)));
            foreach (var (side, joint) in knees) joint.Turn(Axes.AboutX(side > 0 ? p.KneeL : p.KneeR));
            foreach (var (side, joint) in arms) joint.Turn(Axes.AboutX(-(side > 0 ? p.ArmL : p.ArmR)));
            foreach (var (side, joint) in forearms) if (arms.Exists(a => a.side == side)) joint.Turn(Axes.AboutX(-(side > 0 ? p.ForearmL : p.ForearmR)));
            foreach (var (side, chain) in wings) Beat(p, side, chain);
            for (int i = 0; i < spine.Count; i++) spine[i].Turn(Axes.AboutY(p.WaveAmp > 0 ? Math.Sin(p.Wave - i * 0.7) * p.WaveAmp * 0.6 : 0));
            for (int i = 0; i < tail.Count; i++)
                tail[i].Turn(Axes.AboutY((p.WaveAmp > 0 ? Math.Sin(p.Wave - (spine.Count + i) * 0.7) * p.WaveAmp : 0) + p.Tail * (0.4 + i * 0.12)));
            head?.Turn(Axes.AboutY(p.Head));
        }

        /// <summary>Down the wing the beat comes a little later and smaller, so the tip follows through. Folded, it sweeps back along the body.</summary>
        private void Beat(CreaturePose p, int side, List<BoneTurn> chain)
        {
            double dir = Math.Abs(chain[0].Side) > 1e-4 ? Math.Sign(chain[0].Side) : side;
            for (int k = 0; k < chain.Count; k++)
            {
                double beat = p.WingAmp > 0 ? Math.Sin(phase - k * 0.45) * p.WingAmp : p.Wing;
                chain[k].Turn(Axes.AboutZ(dir * beat * (k == 0 ? 1 : 0.35)));
                if (k > 0 || p.WingFold <= 0) continue;
                chain[k].Turn(Axes.AboutZ(-dir * 0.6 * p.WingFold));
                chain[k].Turn(Axes.AboutY(dir * p.WingFold));
            }
        }

        /// <summary>The bone and up to three more down its first line of children (shoulder to hand).</summary>
        private static List<Transform> Chain(Transform bone)
        {
            var chain = new List<Transform> { bone };
            while (chain.Count <= 3 && chain[chain.Count - 1].childCount > 0) chain.Add(chain[chain.Count - 1].GetChild(0));
            return chain;
        }

        /// <summary>How far a chain reaches out sideways from its own root.</summary>
        private float Reach(Transform bone)
        {
            float Out(Transform b) => Mathf.Abs(model.Stand.transform.InverseTransformPoint(b.position).x);
            return bone.GetComponentsInChildren<Transform>().Max(Out) - Out(bone);
        }
    }
}
