using System;
using System.Collections.Generic;
using Anthropomorphic.Game.Battle.Arenas;
using Anthropomorphic.Game.Creatures;
using Anthropomorphic.Game.Player;
using Anthropomorphic.Rules;
using UnityEngine;

namespace Anthropomorphic.Game.Battle
{
    /// <summary>
    /// What both kinds of battle are shown on: two Pokémon on an arena's field, their trainers, the effects and the camera. Places are metres
    /// from the field's middle, in the contract's axes. It knows nothing of the rules. The reference: public/js/battle/scene.js.
    /// </summary>
    public sealed class BattleStage
    {
        public enum View { Chase, Side, Round }

        private static readonly int BaseColour = Shader.PropertyToID("baseColorFactor");
        private const float FlashTime = 0.28f;

        private sealed class Fighter
        {
            public Resident Resident;
            public Transform Stand;
            public Vector3 UsualSize, Size;
            public double X, Y, Z, Facing;
            public float Fallen, Flash, Shown = 1, Dropped;
            public bool Boosted, Out, Bright;
            public readonly List<(Renderer renderer, int index, Color colour)> Skins = new List<(Renderer, int, Color)>();
        }

        public readonly Arena Arena;
        public readonly Effects Effects;
        public readonly BattleSounds Sounds;
        public readonly BodyInBattle[] Bodies = new BodyInBattle[2];

        /// <summary>Something to write at a place for a moment: the place, the words, and their kind ("hit", "weak", "heal", "miss").</summary>
        public event Action<Vector3, string, string> Pop;

        /// <summary>Which way the camera looks: what "forward" is for the keys.</summary>
        public double Yaw { get; private set; }

        public View Shot = View.Round;

        /// <summary>Whom the camera goes round (View.Round); null: the field.</summary>
        public int? Star;

        private readonly Camera camera;
        private readonly Fighter[] fighters = new Fighter[2];
        private readonly TrainerView[] trainers = new TrainerView[2];
        private readonly Vector3[] trainerSizes = new Vector3[2];
        private readonly (double x, double z)[] spots = new (double, double)[2];
        private readonly MaterialPropertyBlock block = new MaterialPropertyBlock();
        private readonly float trainerScale;
        private readonly double reach;
        private Vector3 eye, look;
        private float shake, clock;
        private bool placed;
        private int? cheering;

        /// <summary>`reach`: how far from the middle the trainers stand.</summary>
        public BattleStage(Arena arena, GameAssets assets, Camera camera, Resident yours, Resident theirs, double reach, BattleSounds sounds, Transform parent)
        {
            Arena = arena;
            Sounds = sounds;
            this.camera = camera;
            this.reach = reach;
            Effects = new Effects(assets, parent, arena.Dust);
            var residents = new[] { yours, theirs };
            var plans = Array.ConvertAll(residents, r => new BodyPlan(r.Card.Species, DrawnSizes.Battle));
            double scale = BodyInBattle.ScaleFor(plans[0].HeightM, plans[1].HeightM);
            trainerScale = (float)(DrawnSizes.Battle.Height(BodyPlan.TrainerHeight) * scale / BodyPlan.TrainerHeight);
            for (int i = 0; i < 2; i++)
            {
                var r = residents[i];
                r.Away = true;
                Bodies[i] = BodyInBattle.Of(plans[i], scale);
                var stand = r.Model.Stand.transform;
                var f = fighters[i] = new Fighter { Resident = r, Stand = stand, UsualSize = stand.localScale, Size = stand.localScale * (float)(plans[i].HeightM * scale / r.Creature.Plan.HeightM) };
                foreach (var renderer in stand.GetComponentsInChildren<Renderer>())
                {
                    var materials = renderer.sharedMaterials;
                    for (int m = 0; m < materials.Length; m++)
                        if (materials[m] != null && materials[m].HasColor(BaseColour)) f.Skins.Add((renderer, m, materials[m].GetColor(BaseColour)));
                }
            }
        }

        /// <summary>A trainer behind their Pokémon.</summary>
        public void Add(int side, TrainerView trainer)
        {
            trainers[side] = trainer;
            trainerSizes[side] = trainer.Root.localScale;
            trainer.Root.localScale = trainerSizes[side] * trainerScale;
            trainer.Root.gameObject.SetActive(true);
            double way = side == 0 ? -1 : 1;
            // On the line between the two starting places, and a step aside, out of the camera's way.
            const double half = 0.70710678;
            spots[side] = (way * half * reach - way * half * 1.3, -way * half * reach - way * half * 1.3);
        }

        public Vector3 Point(double x, double y, double z) => Arena.Point(x, y, z);

        /// <summary>The middle of a Pokémon's body.</summary>
        public Vector3 Middle(int side) => Point(fighters[side].X, fighters[side].Y + Bodies[side].Air + Bodies[side].Height * 0.55, fighters[side].Z);

        private Vector3 Feet(int side) => Point(fighters[side].X, 0.06, fighters[side].Z);

        private Vector3 Above(int side) => Point(fighters[side].X, fighters[side].Y + Bodies[side].Air + Bodies[side].Height + 0.15, fighters[side].Z);

        /// <summary>Where it is now, how fast it goes, and whether it lies down.</summary>
        public void Place(int side, double x, double y, double z, double facing, double speed, bool inAir, bool down, float dt)
        {
            var f = fighters[side];
            (f.X, f.Y, f.Z, f.Facing) = (x, y, z, facing);
            f.Fallen = Mathf.MoveTowards(f.Fallen, down ? 1 : 0, dt * 3);
            if (f.Out) f.Dropped += dt;
            f.Flash = Mathf.Max(0, f.Flash - dt);
            float hit = f.Flash / FlashTime;
            var jolt = UnityEngine.Random.insideUnitSphere * hit * 0.07f;
            f.Stand.SetPositionAndRotation(Point(x, y + Bodies[side].Air * (1 - f.Fallen) - 5 * f.Dropped * f.Dropped, z) + jolt, Axes.Facing(facing) * Quaternion.Euler(0, 0, 80 * Mathf.SmoothStep(0, 1, f.Fallen)));
            // Struck, it is pressed together for a moment; called out, it grows from a point.
            float grow = f.Shown <= 0 ? 0.001f : 1 + Mathf.Sin(f.Shown * Mathf.PI) * 0.12f - (1 - f.Shown);
            f.Stand.localScale = Vector3.Scale(f.Size, new Vector3(1 + hit * 0.1f, 1 - hit * 0.14f, 1 + hit * 0.1f)) * grow;
            if (f.Shown > 0) f.Shown = Mathf.Min(1, f.Shown + dt * 2.6f);
            Glow(f, hit);
            if (!down) f.Resident.Animator.Update(dt, speed, inAir || Bodies[side].Air > 0);
            if (f.Boosted && !down) Effects.Aura(Feet(side), (float)Bodies[side].Radius + 0.15f, (float)Bodies[side].Height, dt);
        }

        private void Glow(Fighter f, float hit)
        {
            if (hit <= 0 && !f.Bright) return;
            f.Bright = hit > 0;
            foreach (var (renderer, index, colour) in f.Skins)
            {
                if (renderer == null) continue;
                if (hit <= 0) renderer.SetPropertyBlock(null, index);
                else
                {
                    var bright = colour * (1 + 3.5f * hit * hit);
                    bright.a = colour.a;
                    block.SetColor(BaseColour, bright);
                    renderer.SetPropertyBlock(block, index);
                }
            }
        }

        /// <summary>Not there yet: CallOut lets it appear.</summary>
        public void Hide(int side) => fighters[side].Shown = 0;

        public void CallOut(int side)
        {
            var f = fighters[side];
            if (f.Shown > 0) return;
            f.Shown = 0.01f;
            string type = f.Resident.Battle.Battle.TypesOrDefault[0];
            Effects.Sparks(Middle(side), type, 50, 4.5f, 0.2f);
            Effects.Ring(Feet(side), 0.2f, (float)Bodies[side].Radius * 3 + 0.8f, type, 0.5f);
            Sounds.Play(BattleSound.Out);
            Excite(0.5f);
        }

        /// <summary>An attack begins: it gathers strength.</summary>
        public void WindUp(int side, string type)
        {
            fighters[side].Resident.Animator.Attack();
            Effects.Ring(Feet(side), (float)Bodies[side].Radius * 2 + 0.7f, (float)Bodies[side].Radius * 0.6f, type, 0.28f);
            Effects.Sparks(Middle(side), type, 8, 1.5f, 0.14f);
        }

        /// <summary>An attack goes off.</summary>
        public void Attack(int side, string type, bool close)
        {
            Sounds.Play(type == "Lightning" ? BattleSound.Crackle : close ? BattleSound.Swing : BattleSound.Shot);
            if (close) Effects.Sparks(Middle(side), type, 14, 2.5f);
        }

        public void Hit(int side, double amount, string type, bool weakness, bool resisted, bool hard)
        {
            var f = fighters[side];
            f.Flash = FlashTime;
            shake = Mathf.Max(shake, Mathf.Clamp((float)amount / 220f, 0.08f, 0.35f) * (hard ? 1.4f : 1));
            Effects.Sparks(Middle(side), type, hard ? 60 : 30, hard ? 7 : 5, 0.26f);
            Effects.Flash(Middle(side), type, weakness || hard ? 30 : 16);
            if (weakness || hard) Effects.Ring(Middle(side), 0.2f, 2.2f, type, 0.35f);
            Sounds.Play(weakness || hard || amount >= 100 ? BattleSound.HardHit : BattleSound.Hit);
            Pop?.Invoke(Above(side), $"−{amount:0}", weakness ? "weak" : resisted ? "small" : "hit");
            Excite(weakness || hard ? 0.7f : 0.25f);
        }

        public void Heal(int side, double amount)
        {
            Effects.Sparks(Middle(side), "Grass", 24, 1.6f);
            Sounds.Play(BattleSound.Heal);
            Pop?.Invoke(Above(side), $"+{amount:0}", "heal");
        }

        public void Energy(int side, string text)
        {
            Effects.Sparks(Middle(side), "Lightning", 16, 1.8f, 0.16f);
            Sounds.Play(BattleSound.Heal);
            if (text != null) Pop?.Invoke(Above(side), text, "energy");
        }

        public void Boost(int side, bool on)
        {
            if (on && !fighters[side].Boosted)
            {
                Effects.Ring(Feet(side), 0.3f, (float)Bodies[side].Radius * 3 + 1, "Lightning", 0.6f);
                Sounds.Play(BattleSound.Boost);
            }
            fighters[side].Boosted = on;
        }

        public void Dodge(int side, double vx, double vz)
        {
            Effects.Dust(Feet(side), 12, 1.6f);
            Effects.Streaks(Middle(side), Axes.Point(-vx, 0, -vz), (float)Bodies[side].Height * 0.5f);
            Sounds.Play(BattleSound.Dodge);
        }

        public void Jump(int side) => Effects.Dust(Feet(side), 8, 1);

        public void Land(int side, float hard)
        {
            Effects.Dust(Feet(side), (int)(8 + hard * 14), 1 + hard);
            if (hard > 0.5f) Sounds.Play(BattleSound.Land);
        }

        public void Say(int side, string text) => Pop?.Invoke(Above(side), text, "miss");

        /// <summary>It fell off the deck.</summary>
        public void FallOff(int side)
        {
            fighters[side].Out = true;
            Excite(1);
        }

        public void Faint(int side)
        {
            Effects.Dust(Feet(side), 30, 2);
            Effects.Ring(Feet(side), 0.3f, 3.5f, null, 0.7f);
            Sounds.Play(BattleSound.Faint);
            fighters[side].Boosted = false;
            Excite(1);
        }

        /// <summary>The winner's trainer jumps for joy, and the camera goes round the winner.</summary>
        public void Win(int? side)
        {
            cheering = side;
            Star = side;
            Shot = View.Round;
            Excite(1);
        }

        private void Excite(float much)
        {
            Arena.Excite(much);
            if (Arena.Crowd > 0) Sounds.Cheer(much * Arena.Crowd);
        }

        /// <summary>After both Pokémon have been placed: everything else of this frame.</summary>
        public void Draw(float dt)
        {
            clock += dt;
            Arena.Update(dt);
            Effects.Update(dt);
            for (int i = 0; i < 2; i++)
            {
                var trainer = trainers[i];
                if (trainer == null) continue;
                var (x, z) = spots[i];
                float hop = cheering == i ? Mathf.Abs(Mathf.Sin(clock * 6)) * 0.28f : 0;
                trainer.Root.SetPositionAndRotation(Point(x, hop, z), Axes.Facing(Math.Atan2(fighters[1 - i].X - x, fighters[1 - i].Z - z)));
                trainer.Update(cheering == i ? TrainerState.Jump : TrainerState.Idle, 0, dt);
            }
            Look(dt);
        }

        private void Look(float dt)
        {
            var me = fighters[0];
            var foe = fighters[1];
            double dx = foe.X - me.X;
            double dz = foe.Z - me.Z;
            double d = Math.Max(Maths.Hypot(dx, dz), 0.01);
            double fx = dx / d;
            double fz = dz / d;
            Vector3 wantEye, wantLook;
            float speed = 7.7f;
            if (Shot == View.Chase)
            {
                // Behind your Pokémon, looking past it at the other (follow() in the web game).
                double back = 5.4 + Math.Min(2.5, d * 0.3);
                wantEye = Point(me.X - fx * back - fz * 1.6, 3.1 + Math.Min(1.4, d * 0.1), me.Z - fz * back + fx * 1.6);
                wantLook = Point(me.X + fx * Math.Min(d, 4) * 0.55, 1, me.Z + fz * Math.Min(d, 4) * 0.55);
            }
            else if (Shot == View.Side)
            {
                // From the side, both in the picture; always the same side, so left stays left.
                double back = 4.6 + d * 0.62;
                double mx = (me.X + foe.X) / 2;
                double mz = (me.Z + foe.Z) / 2;
                wantEye = Point(mx + back * 0.7071, 2.1 + d * 0.16, mz + back * 0.7071);
                wantLook = Point(mx, 0.9, mz);
                speed = 4.5f;
            }
            else
            {
                var star = Star is { } s ? fighters[s] : null;
                double a = 0.9 + clock * 0.22;
                double back = star != null ? 3 + Bodies[Star.Value].Height * 1.3 : 8.5;
                double x = star?.X ?? 0;
                double z = star?.Z ?? 0;
                wantEye = Point(x + Math.Cos(a) * back, star != null ? 1.3 + Bodies[Star.Value].Height * 0.5 : 3.4, z + Math.Sin(a) * back);
                wantLook = Point(x, star != null ? Bodies[Star.Value].Height * 0.6 : 0.9, z);
                speed = 2.6f;
            }
            float k = placed ? 1 - Mathf.Exp(-dt * speed) : 1;
            placed = true;
            eye = Vector3.Lerp(eye, wantEye, k);
            look = Vector3.Lerp(look, wantLook, k);
            shake *= Mathf.Exp(-dt * 7);
            camera.transform.position = eye + UnityEngine.Random.insideUnitSphere * shake * 0.35f;
            camera.transform.LookAt(look);
            var way = look - eye;
            Yaw = Math.Atan2(way.x, -way.z); // (the camera stands this way from what it looks at)
        }

        /// <summary>Puts everyone back as they were.</summary>
        public void Close()
        {
            for (int i = 0; i < 2; i++)
            {
                var f = fighters[i];
                Glow(f, 0);
                f.Stand.localScale = f.UsualSize;
                f.Resident.Away = false;
                if (trainers[i] != null) trainers[i].Root.localScale = trainerSizes[i];
            }
            Effects.Remove();
        }
    }
}
