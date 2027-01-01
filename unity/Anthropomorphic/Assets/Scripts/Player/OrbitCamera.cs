using System;
using Anthropomorphic.Rules;
using Anthropomorphic.Rules.World;
using UnityEngine;

namespace Anthropomorphic.Game.Player
{
    /// <summary>The camera behind the trainer: turned with the mouse, pulled in by trees, never under the ground (the reference: sanctuary.js).</summary>
    public sealed class OrbitCamera
    {
        private readonly Camera camera;
        private readonly Land land;
        private float pitch = 0.32f, distance = 6.5f, boom = 1, lift;
        private bool snap = true;

        /// <summary>Radians; the camera stands this way from the trainer.</summary>
        public double Yaw { get; set; }

        public OrbitCamera(Camera camera, Land land)
        {
            this.camera = camera;
            this.land = land;
        }

        /// <summary>Go straight there next time (after a battle).</summary>
        public void Snap() => snap = true;

        public void Turn(Vector2 look, float wheel)
        {
            Yaw += look.x;
            pitch = Mathf.Clamp(pitch + look.y, -0.35f, 1.3f);
            distance = Mathf.Clamp(distance - wheel * 0.8f, 3, 14);
        }

        /// <summary>`x, y, z`: the trainer's feet, in the contract's axes.</summary>
        public void Follow(double x, double y, double z, float dt)
        {
            double flat = Math.Cos(pitch) * distance;
            double ox = Math.Sin(Yaw) * flat;
            double oy = Math.Sin(pitch) * distance;
            double oz = Math.Cos(Yaw) * flat;
            // In fast and out slowly, so passing trees never make the view jump in and out.
            float want = 1;
            for (float k = 0.2f; k <= 1; k += 0.05f)
            {
                if (y + 1.5 + oy * k - land.HeightAt(x + ox * k, z + oz * k) > 9) continue;
                if (!land.Solid(x + ox * k, z + oz * k, 0.2)) continue;
                want = Mathf.Max(0.25f, k - 0.12f);
                break;
            }
            boom = Eased(boom, want, dt, want < boom ? 20 : 3);
            double cx = x + ox * boom;
            double cy = y + 1.5 + oy * boom;
            double cz = z + oz * boom;
            double lowest = Math.Max(land.HeightAt(cx, cz) + 0.4, (land.WaterAt(cx, cz) ?? double.NegativeInfinity) + 0.3);
            float up = (float)Math.Max(0, lowest - cy);
            lift = Eased(lift, up, dt, up > lift ? 20 : 3);
            var at = Axes.Point(cx, Math.Max(cy + lift, lowest - 0.15), cz);
            var from = camera.transform;
            from.position = snap ? at : Vector3.Lerp(from.position, at, 1 - Mathf.Exp(-dt * 14));
            from.LookAt(Axes.Point(x, y + 1.4, z));
            snap = false;
        }

        private static float Eased(float from, float to, float dt, float rate) => Mathf.Lerp(from, to, 1 - Mathf.Exp(-dt * rate));
    }
}
