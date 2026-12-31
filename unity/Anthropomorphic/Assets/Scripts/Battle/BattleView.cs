using System;
using Anthropomorphic.Game.Creatures;
using Anthropomorphic.Game.Player;
using Anthropomorphic.Rules;
using Anthropomorphic.Rules.RealTime;
using Anthropomorphic.Rules.World;
using UnityEngine;

namespace Anthropomorphic.Game.Battle
{
    /// <summary>A real-time battle between two of your Pokémon on the plaza: runs the rules and shows what happens.</summary>
    public sealed class BattleView
    {
        private const float CountDown = 1.6f, After = 4.5f;
        private readonly Land land;
        private readonly Circle plaza;
        private readonly Camera camera;
        private readonly Resident[] residents;
        private readonly Vector3[] usualSizes = new Vector3[2];
        private readonly CreatureAnimator[] animators;
        private readonly (double x, double y, double z, double facing)[] before = new (double, double, double, double)[2];
        private readonly float[] fallen = new float[2];
        private readonly Effects effects;
        private Vector3 eye, look;
        private float shake, clock, ended;
        private bool placed;

        public readonly RealtimeBattle Battle;

        /// <summary>The computer plays your side too (C).</summary>
        public bool ComputerPlaysBoth { get; set; }

        /// <summary>What the last hit or the end has to say.</summary>
        public string News { get; private set; } = "Ready…";

        public bool Finished => ended > After;

        /// <summary>Which way the camera looks: what "forward" is for the keys.</summary>
        public double Yaw { get; private set; }

        public BattleView(Land land, GameAssets assets, Camera camera, Resident yours, Resident theirs, Transform parent)
        {
            this.land = land;
            this.camera = camera;
            plaza = land.World.Plaza;
            residents = new[] { yours, theirs };
            animators = new[] { yours.Animator, theirs.Animator };
            var plans = Array.ConvertAll(residents, r => new BodyPlan(r.Card.Species, DrawnSizes.Battle));
            double scale = BodyInBattle.ScaleFor(plans[0].HeightM, plans[1].HeightM);
            for (int i = 0; i < 2; i++)
            {
                residents[i].Away = true;
                var stand = residents[i].Model.Stand.transform;
                usualSizes[i] = stand.localScale;
                stand.localScale = usualSizes[i] * (float)(plans[i].HeightM * scale / residents[i].Creature.Plan.HeightM);
            }
            Battle = new RealtimeBattle((yours.Card.Name, yours.Battle.Battle, BodyInBattle.Of(plans[0], scale)), (theirs.Card.Name, theirs.Battle.Battle, BodyInBattle.Of(plans[1], scale)), Rng.Unseeded());
            effects = new Effects(assets, parent);
            effects.Edge((x, z) => Point(x, 0, z), Battle.Zone);
            Remember();
        }

        /// <summary>One step of the rules. Returns whether it used the player's keys.</summary>
        public bool Step(PlayerInput input, double dt)
        {
            clock += (float)dt;
            if (Battle.Over) ended += (float)dt;
            if (clock < CountDown || Battle.Over)
            {
                Remember();
                return false;
            }
            Remember();
            var intent = ComputerPlaysBoth ? Battle.ComputerIntent(0) : input.Fight(Yaw);
            if (News == "Ready…") News = "Go!";
            foreach (var happened in Battle.Step(intent, null, dt)) Show(happened);
            return true;
        }

        private void Remember()
        {
            for (int i = 0; i < 2; i++)
            {
                var f = Battle.Fighters[i];
                before[i] = (f.X, f.Y, f.Z, f.Facing);
            }
        }

        private void Show(RealtimeEvent happened)
        {
            switch (happened)
            {
                case CastStartEvent e:
                    animators[e.Side].Attack();
                    effects.Sparks(Middle(e.Side), e.MoveType, 8, 1.5f, 0.14f);
                    break;
                case MoveEvent e:
                    News = $"{Battle.Fighters[e.Side].Name} used {e.Name}!";
                    if (e.Kind != MoveKind.Projectile) effects.Sparks(Middle(e.Side), e.MoveType, 14, 2.5f);
                    break;
                case HitEvent e:
                    if (e.Weakness) News = "It's super effective!";
                    else if (e.Resisted) News = "It's not very effective…";
                    shake = Mathf.Max(shake, Mathf.Clamp((float)e.Amount / 220f, 0.08f, 0.35f));
                    effects.Sparks(Middle(e.Side), e.MoveType, e.Down ? 60 : 30, e.Down ? 7 : 5, 0.26f);
                    break;
                case BurstEvent e: effects.Sparks(Point(e.X, 0.6, e.Z), e.MoveType, e.Fizzle ? 6 : 24); break;
                case DodgeEvent e: effects.Sparks(Point(Battle.Fighters[e.Side].X, 0.1, Battle.Fighters[e.Side].Z), null, 6, 1.4f, 0.12f); break;
                case HealEvent e:
                    News = $"{Battle.Fighters[e.Side].Name} got better.";
                    effects.Sparks(Middle(e.Side), "Grass", 24, 1.6f);
                    break;
                case BoostEvent e: News = $"{Battle.Fighters[e.Side].Name}'s {e.Name}!"; break;
                case ZoneEvent e: effects.Edge((x, z) => Point(x, 0, z), e.Radius); break;
                case EndEvent e: News = e.Winner == null ? "A draw!" : e.Winner == 0 ? $"{Battle.Fighters[0].Name} wins!" : $"{Battle.Fighters[1].Name} wins. Well fought!"; break;
            }
        }

        /// <summary>`share`: how far between the last two steps this moment is.</summary>
        public void Draw(double share, float dt)
        {
            for (int i = 0; i < 2; i++)
            {
                var f = Battle.Fighters[i];
                var stand = residents[i].Model.Stand.transform;
                bool down = f.Hp <= 0;
                fallen[i] = Mathf.MoveTowards(fallen[i], down || f.Down > 0 ? 1 : 0, dt * 3);
                var turn = Quaternion.Slerp(Axes.Facing(before[i].facing), Axes.Facing(f.Facing), (float)share);
                stand.SetPositionAndRotation(
                    Point(Maths.Lerp(before[i].x, f.X, share), Maths.Lerp(before[i].y, f.Y, share) + f.Body.Air * (1 - fallen[i]), Maths.Lerp(before[i].z, f.Z, share)),
                    turn * Quaternion.Euler(0, 0, 80 * Mathf.SmoothStep(0, 1, fallen[i])));
                double speed = Maths.Hypot(f.Vx, f.Vz);
                if (!down) animators[i].Update(dt, speed, f.Y > 0.05 || f.Body.Air > 0);
            }
            effects.BeginShots();
            foreach (var shot in Battle.Shots) effects.Shot(shot.Id, Point(shot.X, shot.Y, shot.Z), shot.Move.Type);
            effects.Sweep();
            Follow(share, dt);
        }

        /// <summary>Behind your Pokémon, looking past it at the other (the reference: follow() in public/js/battle/scene.js).</summary>
        private void Follow(double share, float dt)
        {
            var me = (x: Maths.Lerp(before[0].x, Battle.Fighters[0].X, share), z: Maths.Lerp(before[0].z, Battle.Fighters[0].Z, share));
            var foe = (x: Maths.Lerp(before[1].x, Battle.Fighters[1].X, share), z: Maths.Lerp(before[1].z, Battle.Fighters[1].Z, share));
            double dx = foe.x - me.x;
            double dz = foe.z - me.z;
            double d = Math.Max(Maths.Hypot(dx, dz), 0.01);
            double fx = dx / d;
            double fz = dz / d;
            double back = 5.4 + Math.Min(2.5, d * 0.3);
            var wantEye = Point(me.x - fx * back - fz * 1.6, 3.1 + Math.Min(1.4, d * 0.1), me.z - fz * back + fx * 1.6);
            var wantLook = Point(me.x + fx * Math.Min(d, 4) * 0.55, 1, me.z + fz * Math.Min(d, 4) * 0.55);
            float k = placed ? 1 - Mathf.Exp(-dt * 7.7f) : 1;
            placed = true;
            eye = Vector3.Lerp(eye, wantEye, k);
            look = Vector3.Lerp(look, wantLook, k);
            shake *= Mathf.Exp(-dt * 7);
            camera.transform.position = eye + UnityEngine.Random.insideUnitSphere * shake * 0.35f;
            camera.transform.LookAt(look);
            var way = look - eye;
            Yaw = Math.Atan2(way.x, -way.z); // (the camera stands this way from what it looks at)
        }

        /// <summary>Put both back in the Sanctuary, by the plaza.</summary>
        public void Close()
        {
            for (int i = 0; i < 2; i++)
            {
                residents[i].Model.Stand.transform.localScale = usualSizes[i];
                residents[i].Away = false;
            }
            effects.Remove();
        }

        private Vector3 Middle(int side)
        {
            var f = Battle.Fighters[side];
            return Point(f.X, f.Y + f.Body.Air + f.Body.Height * 0.55, f.Z);
        }

        /// <summary>From the field to the world: the field's middle is the plaza's, and its floor the ground there.</summary>
        private Vector3 Point(double x, double y, double z) => Axes.Point(plaza.X + x, land.HeightAt(plaza.X + x, plaza.Z + z) + y, plaza.Z + z);
    }
}
