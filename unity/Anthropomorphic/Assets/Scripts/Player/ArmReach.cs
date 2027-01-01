using UnityEngine;

namespace Anthropomorphic.Game.Player
{
    /// <summary>An arm that holds something (the reference: reachArm in public/js/sanctuary/trainer.js).</summary>
    public static class ArmReach
    {
        /// <summary>
        /// The elbow is bent until the hand is as far away as `target`, the arm swung there, then turned so that the elbow points along
        /// `down`. Too far away, the arm is stretched towards it.
        /// </summary>
        public static void To(Transform arm, Transform forearm, Transform hand, Vector3 target, Vector3 down)
        {
            var shoulder = arm.position;
            float upper = Vector3.Distance(shoulder, forearm.position);
            float lower = Vector3.Distance(forearm.position, hand.position);
            if (upper < 1e-4f || lower < 1e-4f) return;
            float far = Mathf.Clamp(Vector3.Distance(shoulder, target), Mathf.Abs(upper - lower) + 1e-3f, upper + lower - 1e-3f);
            var first = forearm.position - shoulder;
            var second = hand.position - forearm.position;
            var hinge = Vector3.Cross(first, second);
            if (hinge.sqrMagnitude < 1e-10f) hinge = Vector3.Cross(first, down); // (a straight arm)
            float inside = Vector3.Angle(-first, second);
            float wanted = Mathf.Acos(Mathf.Clamp((upper * upper + lower * lower - far * far) / (2 * upper * lower), -1, 1)) * Mathf.Rad2Deg;
            forearm.rotation = Quaternion.AngleAxis(inside - wanted, hinge.normalized) * forearm.rotation;
            arm.rotation = Quaternion.FromToRotation(hand.position - shoulder, target - shoulder) * arm.rotation;
            var axis = (target - shoulder).normalized;
            var elbow = Vector3.ProjectOnPlane(forearm.position - shoulder, axis);
            var pole = Vector3.ProjectOnPlane(down, axis);
            if (elbow.sqrMagnitude > 1e-8f && pole.sqrMagnitude > 1e-8f) arm.rotation = Quaternion.AngleAxis(Vector3.SignedAngle(elbow, pole, axis), axis) * arm.rotation;
        }
    }
}
