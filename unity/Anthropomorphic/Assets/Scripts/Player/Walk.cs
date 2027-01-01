using System;
using Anthropomorphic.Game.Creatures;
using Anthropomorphic.Game.World;
using Anthropomorphic.Rules;
using Anthropomorphic.Rules.Movement;
using Anthropomorphic.Rules.World;
using UnityEngine;
using HumanPose = Anthropomorphic.Rules.HumanPose;

namespace Anthropomorphic.Game.Player
{
    /// <summary>
    /// Gets the trainer about by the rules, 60 steps a second, and draws them in between the last two: on foot, on the ski lift, falling
    /// out of the sky, under the paraglider or on a Pokémon's back.
    /// </summary>
    public sealed class Walk
    {
        private const float Hips = (float)LiftRide.SeatedHips;
        public Mover Mover { get; private set; }
        public TrainerView View { get; private set; }
        private readonly Land land;
        private readonly WingView wing;
        private readonly GameAssets assets;
        private GameObject glider;
        private readonly SkiLiftView lift;
        private TrainerState state;
        private LiftRide ride;
        private float tilt;
        private (double x, double y, double z, double facing) before;

        /// <summary>Where the trainer is drawn, in the contract's axes.</summary>
        public (double x, double y, double z) Drawn { get; private set; }

        /// <summary>The way the trainer looks as drawn (radians).</summary>
        public double Facing { get; private set; }

        /// <summary>How far above Drawn the trainer sits, on a Pokémon.</summary>
        public float SitsUp { get; private set; }

        /// <summary>The Pokémon you ride, or null.</summary>
        public Mount Mount { get; private set; }

        /// <summary>Off your own feet: on the lift or a Pokémon, or in the air under the wing or without it.</summary>
        public bool Carried => Mover.Mode == MoveMode.Lift || Mover.Mode == MoveMode.Ride || Mover.Mode == MoveMode.Paraglide || Mover.Mode == MoveMode.Skydive;

        /// <summary>The camera stands back.</summary>
        public bool InTheAir => Carried && (Mover.Mode != MoveMode.Ride || Mover.Air);

        /// <summary>At a lift station: whether a chair goes up (true) or down from here. Null: no chair in reach.</summary>
        public bool? Chair => land.Lift == null || Carried ? null : LiftRide.At(land.Lift, Mover);

        /// <summary>High enough to let go onto the paraglider.</summary>
        public bool High => LiftRide.High(Mover, land);

        public Walk(Land land, TrainerView view, GameAssets assets, Transform parent)
        {
            this.land = land;
            this.assets = assets;
            View = view;
            wing = new WingView(assets, parent);
            glider = Glider(assets, view.Root);
            if (land.Lift != null) lift = new SkiLiftView(land.Lift, assets, parent);
            var start = land.World.Start;
            Mover = Mover.OnFoot(start.X, start.Z);
            Mover.Facing = start.Facing;
            Mover.Y = land.HeightAt(start.X, start.Z);
            Here();
            Draw(1, 0);
        }

        /// <summary>Walks on as another trainer.</summary>
        public void Become(TrainerView other)
        {
            UnityEngine.Object.Destroy(View.Root.gameObject);
            View = other;
            glider = Glider(assets, other.Root);
            Draw(1, 0);
        }

        /// <summary>The little one for short hops: a cloth between three corners, over the trainer's head.</summary>
        private static GameObject Glider(GameAssets assets, Transform trainer)
        {
            var nose = new Vector3(0, 0.15f, 0.9f);
            var cloth = new ShapeBuilder().Sheet((u, v) => Vector3.Lerp(new Vector3(u * 3 - 1.5f, -Mathf.Abs(u - 0.5f) * 0.3f, -0.5f), nose, v) + Vector3.up * (Mathf.Abs(Mathf.Sin(u * Mathf.PI * 2)) * 0.1f * (1 - v)), 12, 4, Vector2.one, true);
            var made = SkiLiftView.Put(trainer, cloth.Build("Glider"), SkiLiftView.Tinted(assets, new Color(0.94f, 0.95f, 0.97f), 0.2f), Vector3.up * 2.25f, Quaternion.identity).gameObject;
            made.SetActive(false);
            return made;
        }

        /// <summary>At once: nothing is drawn on the way from where the trainer was.</summary>
        private void Here() => before = (Mover.X, Mover.Y, Mover.Z, Mover.Facing);

        public void Step(MoveInput input, double dt)
        {
            Here();
            if (ride != null)
            {
                ride.Step(Mover, input.Jump, dt, land);
                if (ride.Done) ride = null;
            }
            else if (Mount != null) MoverRules.StepFlyer(Mover, input, dt, land);
            else MoverRules.Step(Mover, input, dt, land);
        }

        /// <summary>Stand somewhere else at once, looking along `facing`.</summary>
        public void Travel(double x, double z, double facing)
        {
            GetOff();
            ride = null;
            var there = Mover.OnFoot(x, z);
            there.Stamina = Mover.Stamina;
            there.Facing = facing;
            there.Y = land.HeightAt(x, z);
            Mover = there;
            Here();
        }

        public void TakeLift(bool up) => ride = new LiftRide(land.Lift, up, Mover);

        public void Ride(Resident who)
        {
            Mount = new Mount(who);
            Saddle.GetOn(Mover, who.Creature.X, who.Creature.Z, who.Creature.Facing, land);
            Here();
        }

        public void GetOff()
        {
            if (Mount == null) return;
            Mount.Release(Mover, land.HeightAt(Mover.X, Mover.Z));
            Saddle.GetOff(Mover, Mount.Who.Creature.Plan.Radius, land);
            Mount = null;
            SitsUp = 0;
            Here();
        }

        /// <summary>Straight up, high over where you are, and falling.</summary>
        public void SkyDrop()
        {
            GetOff();
            ride = null;
            MoverRules.StartSkyDrop(Mover, land);
            Here();
        }

        /// <summary>Lets go of the wing, for the last few metres.</summary>
        public void LetGo()
        {
            Mover.Mode = MoveMode.Fall;
            Mover.Bank = 0;
        }

        /// <summary>`share`: how far between the last two steps this moment is.</summary>
        public void Draw(double share, float dt)
        {
            Drawn = (Maths.Lerp(before.x, Mover.X, share), Maths.Lerp(before.y, Mover.Y, share), Maths.Lerp(before.z, Mover.Z, share));
            Facing = before.facing + Maths.Turn(before.facing, Mover.Facing) * share;
            var at = Axes.Point(Drawn.x, Drawn.y, Drawn.z);
            var facing = Axes.Facing(Facing);
            state = HumanPose.StateOf(Mover, state);
            lift?.Update(dt, ride, share);
            wing.Update(at + Vector3.up * Hips, facing, Mover.Mode == MoveMode.Paraglide, (float)Mover.Bank, (float)Mover.Moving, dt);
            if (Mount != null)
            {
                double pitch = Mover.Air ? -Math.Atan2(Mover.Vy, Math.Max(2, Mover.Moving)) * 0.7 : 0;
                Mount.Draw(at, facing * Axes.AboutX(pitch) * Axes.AboutZ(Mover.Air ? Mover.Bank * 0.5 : 0), Mover, dt);
            }
            if (glider.activeSelf != (Mover.Mode == MoveMode.Glide)) glider.SetActive(!glider.activeSelf);
            // Falling, the trainer lies on the air, tipped about the hips and further over head down.
            bool falls = Mover.Mode == MoveMode.Skydive;
            float wanted = falls ? 1.35f + Mathf.Max(0, (float)Mover.Dive) * 0.75f : Mover.Mode == MoveMode.Glide || Mover.Mode == MoveMode.Mantle ? 0.25f : Mover.Mode == MoveMode.Swim ? 0.5f : 0;
            tilt = Mathf.Lerp(tilt, Mount != null ? 0 : wanted, 1 - Mathf.Exp(-dt * 6));
            var turn = facing * Axes.AboutX(tilt) * Axes.AboutZ(Mover.Mode == MoveMode.Paraglide ? Mover.Bank * 0.3 : falls ? -Mover.Bank * 0.4 : 0);
            View.Root.SetPositionAndRotation(falls || tilt > 0.5f ? at + Vector3.up * Hips - turn * Vector3.up * Hips : at, turn);
            if (dt > 0) View.Update(state, Mover.Moving, dt, Mover.Bank);
            if (Mover.Mode == MoveMode.Paraglide && wing.Hands is { } brakes) View.Hold(brakes.left, brakes.right);
        }

        /// <summary>After the animations have run: onto the back of the Pokémon you ride, hands on it.</summary>
        public void Sit()
        {
            if (Mount == null) return;
            var seat = Mount.Seat;
            SitsUp = seat.y - (float)Drawn.y;
            var turn = Mount.Who.Model.Stand.transform.rotation;
            View.Root.SetPositionAndRotation(seat - turn * Vector3.up * View.SeatHeight, turn);
            var (left, right) = Mount.Hands;
            View.Hold(left, right);
        }
    }
}
