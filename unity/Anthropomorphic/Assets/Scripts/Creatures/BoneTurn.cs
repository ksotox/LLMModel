using System.Collections.Generic;
using UnityEngine;

namespace Anthropomorphic.Game.Creatures
{
    /// <summary>
    /// One bone, turned about the whole model's axes (forward, sideways, up) whichever way the bone's own axes point.
    /// </summary>
    public sealed class BoneTurn
    {
        public readonly Transform Bone;
        private readonly Quaternion rest, parentAtRest, parentInverse;

        /// <summary>How far it is to the model's left at rest (the contract's x).</summary>
        public readonly float Side;

        public BoneTurn(Transform bone, Transform model)
        {
            Bone = bone;
            rest = bone.localRotation;
            parentAtRest = Quaternion.Inverse(model.rotation) * bone.parent.rotation;
            parentInverse = Quaternion.Inverse(parentAtRest);
            Side = -model.InverseTransformPoint(bone.position).x;
        }

        public void Reset() => Bone.localRotation = rest;

        /// <summary>Add a turn, given in the model's frame, on top of the turns so far.</summary>
        public void Turn(Quaternion turn) => Bone.localRotation = parentInverse * turn * parentAtRest * Bone.localRotation;

        /// <summary>The same, following the turns its parents have already made this frame.</summary>
        public void TurnWithParents(Quaternion turn, Transform model)
        {
            var parent = Quaternion.Inverse(model.rotation) * Bone.parent.rotation;
            Bone.localRotation = Quaternion.Inverse(parent) * turn * parent * Bone.localRotation;
        }

        /// <summary>The model's bones by name (the first of each name).</summary>
        public static Dictionary<string, Transform> BonesOf(Transform model)
        {
            var bones = new Dictionary<string, Transform>();
            foreach (var skin in model.GetComponentsInChildren<SkinnedMeshRenderer>())
                foreach (var bone in skin.bones)
                    if (bone != null && !bones.ContainsKey(bone.name)) bones[bone.name] = bone;
            return bones;
        }
    }
}
