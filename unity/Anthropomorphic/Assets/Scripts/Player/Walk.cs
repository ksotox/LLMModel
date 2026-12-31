using Anthropomorphic.Rules;
using Anthropomorphic.Rules.Movement;
using Anthropomorphic.Rules.World;
using UnityEngine;
using HumanPose = Anthropomorphic.Rules.HumanPose;

namespace Anthropomorphic.Game.Player
{
    /// <summary>Walks the trainer by the rules, 60 steps a second, and draws them in between the last two.</summary>
    public sealed class Walk
    {
        public readonly Mover Mover;
        public readonly TrainerView View;
        private readonly Land land;
        private TrainerState state;
        private (double x, double y, double z, double facing) before;

        /// <summary>Where the trainer is drawn, in the contract's axes.</summary>
        public (double x, double y, double z) Drawn { get; private set; }

        public Walk(Land land, TrainerView view)
        {
            this.land = land;
            View = view;
            var start = land.World.Start;
            Mover = Mover.OnFoot(start.X, start.Z);
            Mover.Facing = start.Facing;
            Mover.Y = land.HeightAt(start.X, start.Z);
            before = (Mover.X, Mover.Y, Mover.Z, Mover.Facing);
            Draw(1, 0);
        }

        public void Step(MoveInput input, double dt)
        {
            before = (Mover.X, Mover.Y, Mover.Z, Mover.Facing);
            MoverRules.Step(Mover, input, dt, land);
        }

        /// <summary>`share`: how far between the last two steps this moment is.</summary>
        public void Draw(double share, float dt)
        {
            Drawn = (Maths.Lerp(before.x, Mover.X, share), Maths.Lerp(before.y, Mover.Y, share), Maths.Lerp(before.z, Mover.Z, share));
            View.Root.SetPositionAndRotation(Axes.Point(Drawn.x, Drawn.y, Drawn.z), Quaternion.Slerp(Axes.Facing(before.facing), Axes.Facing(Mover.Facing), (float)share));
            state = HumanPose.StateOf(Mover, state);
            if (dt > 0) View.Update(state, Mover.Moving, dt);
        }
    }
}
