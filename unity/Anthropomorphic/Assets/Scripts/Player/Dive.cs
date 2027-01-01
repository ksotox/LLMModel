using System;
using Anthropomorphic.Game.Reef;
using Anthropomorphic.Rules;
using Anthropomorphic.Rules.Movement;
using UnityEngine;

namespace Anthropomorphic.Game.Player
{
    /// <summary>Swimming in the Reef: the rules 60 times a second, and the trainer drawn in between, lying along the way they swim.</summary>
    public sealed class Dive
    {
        private const float Hips = (float)LiftRide.SeatedHips;
        private const float HeldToSurface = 0.6f; // seconds of Space at the surface
        public readonly Mover Mover;
        public readonly ReefView Reef;
        private readonly TrainerView trainer;
        private (double x, double y, double z, double facing) before;
        private float tilt = 0.5f, surfacing;

        /// <summary>Where the trainer is drawn, in the Reef's own axes.</summary>
        public (double x, double y, double z) Drawn { get; private set; }

        /// <summary>Space was held at the surface for long enough: back to the lake.</summary>
        public bool Surfaced => surfacing > HeldToSurface;

        public Dive(ReefView reef, TrainerView trainer)
        {
            Reef = reef;
            this.trainer = trainer;
            Mover = Mover.InWater(0, reef.Rules.Top - 2.5, 8);
            before = (Mover.X, Mover.Y, Mover.Z, Mover.Facing);
            Drawn = (Mover.X, Mover.Y, Mover.Z);
        }

        public void Step(MoveInput input, double dt)
        {
            before = (Mover.X, Mover.Y, Mover.Z, Mover.Facing);
            MoverRules.StepSwimmer(Mover, input, dt, Reef.Rules);
            surfacing = Mover.AtSurface && input.Up > 0 ? surfacing + (float)dt : 0;
        }

        /// <summary>`share`: how far between the last two steps this moment is.</summary>
        public void Draw(double share, float dt)
        {
            Drawn = (Maths.Lerp(before.x, Mover.X, share), Maths.Lerp(before.y, Mover.Y, share), Maths.Lerp(before.z, Mover.Z, share));
            double facing = before.facing + Maths.Turn(before.facing, Mover.Facing) * share;
            // Upright in the water when still; swimming, the head goes where you go.
            float along = Mathf.PI / 2 - Mathf.Atan2((float)Mover.Vy, (float)Maths.Hypot(Mover.Vx, Mover.Vz) + 0.3f);
            tilt = Mathf.Lerp(tilt, Mathf.Lerp(0.45f, Mathf.Clamp(along, 0.25f, 2.6f), Mathf.Clamp01((float)Mover.Moving / 1.6f)), 1 - Mathf.Exp(-dt * 5));
            var turn = Axes.Facing(facing) * Axes.AboutX(tilt);
            trainer.Root.SetPositionAndRotation(Reef.Point(Drawn.x, Drawn.y, Drawn.z) - turn * Vector3.up * Hips, turn);
            if (dt > 0) trainer.Update(TrainerState.Swim, Mover.Moving, dt);
        }
    }
}
