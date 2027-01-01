using System;
using System.Collections.Generic;
using System.Linq;
using Anthropomorphic.Game.Creatures;
using Anthropomorphic.Game.Server;
using Anthropomorphic.Rules;
using UnityEngine;
using HumanPose = Anthropomorphic.Rules.HumanPose;

namespace Anthropomorphic.Game.Player
{
    /// <summary>
    /// The trainer you walk around as: a trainer model from the Pokédex, posed from HumanPose, or a plain figure when it can't be
    /// loaded. The reference: public/js/sanctuary/trainer.js.
    /// </summary>
    public sealed class TrainerView
    {
        private const float Height = 1.75f;
        private static readonly string[] Parts =
        {
            "hips", "spine", "chest", "neck", "head", "shoulderL", "shoulderR", "armL", "armR", "forearmL", "forearmR", "handL", "handR", "thighL", "thighR", "kneeL", "kneeR",
        };

        public readonly Transform Root;
        private readonly Transform body;
        private readonly Vector3 restPosition;
        private readonly Dictionary<string, BoneTurn> joints = new Dictionary<string, BoneTurn>();
        private readonly Dictionary<string, (Quaternion down, int side)> armDown = new Dictionary<string, (Quaternion, int)>();
        private double phase, stride = 2.2, clock;

        /// <summary>The hips above the feet: where a seat goes.</summary>
        public float SeatHeight { get; private set; } = 0.62f;

        private TrainerView(Transform root, Transform body, bool posed)
        {
            Root = root;
            this.body = body;
            restPosition = body.localPosition;
            if (!posed) return;
            var bones = BoneTurn.BonesOf(root);
            var rig = new HumanRig(bones.Keys);
            if (!rig.CanWalk) return;
            foreach (string part in Parts) if (rig[part] is { } name) joints[part] = new BoneTurn(bones[name], root);
            if (joints.TryGetValue("hips", out var hips)) SeatHeight = Mathf.Clamp(root.InverseTransformPoint(hips.Bone.position).y - 0.06f, 0.4f, 1.1f);
            // Arms in a T- or A-pose are brought down to the sides first.
            foreach (string side in new[] { "L", "R" })
            {
                if (!joints.TryGetValue("arm" + side, out var arm) || !joints.TryGetValue("forearm" + side, out var forearm)) continue;
                var way = (root.InverseTransformPoint(forearm.Bone.position) - root.InverseTransformPoint(arm.Bone.position)).normalized;
                int outwards = Mathf.Abs(way.x) > 1e-4f ? Math.Sign(-way.x) : side == "L" ? 1 : -1; // (in the contract's axes)
                armDown[side] = (Quaternion.FromToRotation(way, Axes.Point(0.22 * outwards, -1, 0).normalized), outwards);
            }
        }

        public static async Awaitable<TrainerView> Load(GameServer server, TrainerInfo trainer, GameAssets assets, Transform parent)
        {
            if (trainer != null)
            {
                try
                {
                    var model = await Model.Load(server, trainer.Url, Height, false, parent);
                    if (model != null)
                    {
                        AutoRig.Apply(model, Gait.Walk);
                        return new TrainerView(model.Stand.transform, model.Body, true);
                    }
                }
                catch (ServerException e) { Debug.LogWarning($"The trainer's model didn't load, so a plain figure stands in: {e.Message}"); }
            }
            return Figure(assets, parent);
        }

        private static TrainerView Figure(GameAssets assets, Transform parent)
        {
            var root = new GameObject("Trainer").transform;
            root.SetParent(parent, false);
            var body = new GameObject("Body").transform;
            body.SetParent(root, false);
            void Part(PrimitiveType type, Vector3 at, Vector3 size)
            {
                var part = GameObject.CreatePrimitive(type);
                UnityEngine.Object.Destroy(part.GetComponent<Collider>());
                part.transform.SetParent(body, false);
                part.transform.localPosition = at;
                part.transform.localScale = size;
                part.GetComponent<MeshRenderer>().sharedMaterial = assets.Stone;
            }
            Part(PrimitiveType.Capsule, new Vector3(-0.13f, 0.36f, 0), new Vector3(0.22f, 0.36f, 0.22f));
            Part(PrimitiveType.Capsule, new Vector3(0.13f, 0.36f, 0), new Vector3(0.22f, 0.36f, 0.22f));
            Part(PrimitiveType.Capsule, new Vector3(0, 1.02f, 0), new Vector3(0.52f, 0.46f, 0.4f));
            Part(PrimitiveType.Sphere, new Vector3(0, 1.58f, 0), Vector3.one * 0.42f);
            return new TrainerView(root, body, false);
        }

        /// <summary>`speed`: metres a second. `bank`: leaning into a turn, −1 to 1.</summary>
        public void Update(TrainerState state, double speed, float dt, double bank = 0)
        {
            clock += dt;
            double rate = state == TrainerState.Run ? 9 : state == TrainerState.Swim ? 3 : 2.2 + speed * 1.2;
            stride += (rate - stride) * (1 - Math.Exp(-dt * 6)); // eased: no jump in the legs' rhythm when a walk turns into a run
            phase = (phase + dt * stride) % (Math.PI * 200);
            var p = HumanPose.At(state, phase, Math.Min(1, speed / 4), clock, bank);
            if (joints.Count == 0)
            {
                body.localPosition = restPosition + Vector3.up * (float)(state == TrainerState.Walk || state == TrainerState.Run ? Math.Abs(Math.Sin(phase)) * 0.06 : 0);
                return;
            }
            body.localPosition = restPosition + Vector3.up * (float)p.HipsBob;
            foreach (var joint in joints.Values) joint.Reset();
            // From the hips outwards: each turn follows the ones before it.
            Turn("spine", Axes.AboutX(p.Lean));
            Turn("head", Axes.AboutX(p.Head));
            Limb("L", p.ArmL, p.ArmOutL, p.ForearmL, p.ThighL, p.ThighOutL, p.KneeL);
            Limb("R", p.ArmR, p.ArmOutR, p.ForearmR, p.ThighR, p.ThighOutR, p.KneeR);
        }

        private void Limb(string side, double arm, double outwards, double forearm, double thigh, double apart, double knee)
        {
            if (armDown.TryGetValue(side, out var down))
            {
                Turn("arm" + side, down.down);
                Turn("arm" + side, Axes.AboutZ(down.side * outwards));
                Turn("arm" + side, Axes.AboutX(-arm));
                Turn("forearm" + side, Axes.AboutX(-forearm));
            }
            Turn("thigh" + side, Axes.AboutX(-thigh));
            if (apart != 0 && joints.TryGetValue("thigh" + side, out var leg)) Turn("thigh" + side, Axes.AboutZ(apart * (Math.Abs(leg.Side) > 1e-4 ? Math.Sign(leg.Side) : side == "L" ? 1 : -1)));
            Turn("knee" + side, Axes.AboutX(knee));
        }

        /// <summary>After Update: the hands on two things in the world.</summary>
        public void Hold(Vector3 left, Vector3 right)
        {
            Reach("L", left);
            Reach("R", right);
        }

        private void Reach(string side, Vector3 target)
        {
            if (joints.TryGetValue("arm" + side, out var arm) && joints.TryGetValue("forearm" + side, out var forearm) && joints.TryGetValue("hand" + side, out var hand))
                ArmReach.To(arm.Bone, forearm.Bone, hand.Bone, target, Root.rotation * new Vector3(side == "L" ? -0.4f : 0.4f, -1, -0.3f));
        }

        private void Turn(string part, Quaternion turn)
        {
            if (joints.TryGetValue(part, out var joint)) joint.TurnWithParents(turn, Root);
        }
    }
}
