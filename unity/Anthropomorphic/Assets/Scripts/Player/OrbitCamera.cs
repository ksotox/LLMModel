using System;
using Anthropomorphic.Rules;
using Anthropomorphic.Rules.Movement;
using Anthropomorphic.Rules.World;
using UnityEngine;

namespace Anthropomorphic.Game.Player
{
    /// <summary>The camera behind the trainer: turned with the mouse, pulled in by trees, never under the ground (the reference: sanctuary.js).</summary>
    public sealed class OrbitCamera
    {
        private readonly Camera camera;
        private readonly Land land;
        private float pitch = 0.32f, distance = 6.5f, boom = 1, lift, back, down;
        private bool snap = true, turned;

        /// <summary>In the Reef you can look up from below too.</summary>
        public bool UnderWater { get; set; }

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
            turned = look.sqrMagnitude > 1e-7f;
            Yaw += look.x;
            pitch = Mathf.Clamp(pitch + look.y, UnderWater ? -1.1f : -0.35f, 1.3f);
            distance = Mathf.Clamp(distance - wheel * 0.8f, 3, 14);
        }

        /// <summary>
        /// Behind the trainer. In the air it stands further back, and while you don't look round it swings behind the way you are going; in a
        /// sky drop it looks down past you.
        /// </summary>
        public void Follow(Walk walk, float dt)
        {
            var (x, y, z) = walk.Drawn;
            y += walk.SitsUp;
            bool air = walk.InTheAir;
            back = Eased(back, air ? 1 : 0, dt, 1.5f);
            down = Eased(down, walk.Mover.Mode == MoveMode.Skydive ? 0.75f : 0, dt, 2);
            if (air && !turned) Yaw += Maths.Turn(Yaw, walk.Facing + Math.PI) * (1 - Math.Exp(-dt * 1.1));
            float reach = distance * (1 + back * 0.8f) + walk.SitsUp * 1.3f;
            float from = Mathf.Max(pitch, down);
            double flat = Math.Cos(from) * reach;
            double ox = Math.Sin(Yaw) * flat;
            double oy = Math.Sin(from) * reach;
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
            var eye = camera.transform;
            eye.position = snap ? at : Vector3.Lerp(eye.position, at, 1 - Mathf.Exp(-dt * 14));
            eye.LookAt(Axes.Point(x, y + 1.4, z));
            snap = false;
        }

        /// <summary>Behind a swimmer in the Reef, never in the sand nor out of the water.</summary>
        public void Swim(Dive dive, float dt)
        {
            var (x, y, z) = dive.Drawn;
            var sea = dive.Reef.Rules;
            float reach = distance * 0.92f;
            double flat = Math.Cos(pitch) * reach;
            double cx = x + Math.Sin(Yaw) * flat;
            double cy = y + 0.6 + Math.Sin(pitch) * reach;
            double cz = z + Math.Cos(Yaw) * flat;
            float push = (float)(Math.Max(0, sea.HeightAt(cx, cz) + 0.6 - cy) + Math.Min(0, sea.Top - 0.3 - cy));
            lift = Eased(lift, push, dt, Mathf.Abs(push) > Mathf.Abs(lift) ? 20 : 3);
            cy = Math.Min(sea.Top - 0.2, Math.Max(sea.HeightAt(cx, cz) + 0.35, cy + lift));
            var at = dive.Reef.Point(cx, cy, cz);
            var eye = camera.transform;
            eye.position = snap ? at : Vector3.Lerp(eye.position, at, 1 - Mathf.Exp(-dt * 12));
            eye.LookAt(dive.Reef.Point(x, y + 0.4, z));
            snap = false;
        }

        private static float Eased(float from, float to, float dt, float rate) => Mathf.Lerp(from, to, 1 - Mathf.Exp(-dt * rate));
    }
}
