using UnityEngine;

namespace Anthropomorphic.Game
{
    /// <summary>
    /// The contract's axes are right-handed, Unity's left-handed: x runs the other way (contracts/README.md). Rules work in the
    /// contract's, everything drawn is in Unity's, and only this class turns one into the other.
    /// </summary>
    public static class Axes
    {
        public static Vector3 Point(double x, double y, double z) => new Vector3((float)-x, (float)y, (float)z);

        /// <summary>A turn about the up axis, in radians.</summary>
        public static Quaternion Facing(double turn) => Quaternion.Euler(0, (float)(-turn * Mathf.Rad2Deg), 0);

        /// <summary>Turns about the contract's x (sideways), y (up) and z (forward) axes, in radians.</summary>
        public static Quaternion AboutX(double turn) => Quaternion.AngleAxis((float)(turn * Mathf.Rad2Deg), Vector3.right);

        public static Quaternion AboutY(double turn) => Quaternion.AngleAxis((float)(-turn * Mathf.Rad2Deg), Vector3.up);

        public static Quaternion AboutZ(double turn) => Quaternion.AngleAxis((float)(-turn * Mathf.Rad2Deg), Vector3.forward);

        /// <summary>From Unity's x to the contract's, or back.</summary>
        public static double X(float x) => -x;
    }
}
