using System;
using System.Collections.Generic;
using Anthropomorphic.Game.World;
using UnityEngine;
using UnityEngine.Rendering;

namespace Anthropomorphic.Game.Edit
{
    /// <summary>What the editor draws over the land: rings, lines, and the piece in your hand.</summary>
    public sealed class Marks
    {
        private const int Points = 72;
        private const float Over = 0.3f; // above the ground, and most of the grass
        private static readonly int BaseColour = Shader.PropertyToID("_BaseColor");
        public static readonly Color Free = new Color(0.3f, 1.6f, 0.6f), Taken = new Color(2, 0.25f, 0.15f), Unknown = new Color(1.5f, 1.3f, 0.7f), Chosen = new Color(2, 1.5f, 0.3f), Water = new Color(0.2f, 0.9f, 2);
        private readonly Desk desk;
        private readonly Material glow;
        private readonly Transform root;
        private readonly LineRenderer ring, line, chosen;
        private readonly NatureView hand;
        private GameObject held;
        private string holds;

        public Marks(Desk desk, GameAssets assets, Transform parent)
        {
            this.desk = desk;
            glow = assets.Glow;
            root = new GameObject("Editing").transform;
            root.SetParent(parent, false);
            ring = Line("Ring", true, 0.12f);
            chosen = Line("Chosen", true, 0.1f);
            line = Line("Line", false, 0.14f);
            hand = new NatureView(assets, root, desk.At);
            if (desk is ArenaDesk arena) KeepClear(arena);
        }

        /// <summary>Round a spot, on the ground.</summary>
        public void Ring((double x, double z)? at, double radius, Color colour) => Round(ring, at, radius, colour);

        public void Choose((double x, double z)? at, double radius) => Round(chosen, at, radius, Chosen);

        public void Along(IReadOnlyList<(double x, double z)> points, Color colour) => Draw(line, points, colour);

        /// <summary>The piece in your hand; no model: none.</summary>
        public void Hold(string model, double x, double z, double scale, double turn)
        {
            if (holds != model)
            {
                if (held != null) UnityEngine.Object.Destroy(held);
                holds = model;
                held = model == null ? null : hand.Place(model, Vector3.zero, Quaternion.identity, Vector3.one, true);
            }
            if (held == null) return;
            Stand(held, model, x, z, scale, turn);
        }

        /// <summary>Puts a drawn piece somewhere, as deep in the ground as its kind stands.</summary>
        public void Stand(GameObject thing, string model, double x, double z, double scale, double turn)
        {
            thing.transform.SetPositionAndRotation(desk.At(x, desk.HeightAt(x, z) - Rules.World.Pointing.Sink(model, scale), z), Axes.Facing(turn));
            thing.transform.localScale = Vector3.one * (float)scale;
        }

        public void Close()
        {
            if (root != null) UnityEngine.Object.Destroy(root.gameObject);
        }

        /// <summary>Where an arena takes no pieces: round it, along the battle line, and in the camera's view.</summary>
        private void KeepClear(ArenaDesk arena)
        {
            Round(Line("Edge", true, 0.06f), (0, 0), arena.Base.Radius, Unknown);
            if (!(arena.Kit.Arenas.KeepClear is { } keep)) return;
            var l = keep.Line;
            double length = Rules.Maths.Hypot(l.Bx - l.Ax, l.Bz - l.Az);
            double turn = Math.Atan2(l.Bz - l.Az, l.Bx - l.Ax);
            var track = new List<(double, double)>();
            for (int end = 0; end < 2; end++)
                for (int i = 0; i <= 12; i++)
                {
                    double a = turn + (end == 0 ? Math.PI / 2 : -Math.PI / 2) + Math.PI * i / 12;
                    track.Add(((end == 0 ? l.Ax : l.Bx) + Math.Cos(a) * l.Width, (end == 0 ? l.Az : l.Bz) + Math.Sin(a) * l.Width));
                }
            if (length > 0) Draw(Line("Battle line", true, 0.06f), track, Taken);
            double middle = Math.Atan2(keep.View.Z, keep.View.X);
            double half = Math.Acos(keep.View.Cos);
            var view = new List<(double, double)>();
            for (int i = 0; i <= 16; i++) view.Add(Spot(middle - half + half * 2 * i / 16, keep.View.From));
            for (int i = 16; i >= 0; i--) view.Add(Spot(middle - half + half * 2 * i / 16, arena.Base.Radius));
            Draw(Line("Camera's view", true, 0.06f), view, Taken);
        }

        private static (double, double) Spot(double angle, double away) => (Math.Cos(angle) * away, Math.Sin(angle) * away);

        private readonly List<(double x, double z)> spots = new List<(double, double)>();

        private void Round(LineRenderer on, (double x, double z)? at, double radius, Color colour)
        {
            spots.Clear();
            if (at is { } middle)
                for (int i = 0; i < Points; i++)
                {
                    var (x, z) = Spot(i * Math.PI * 2 / Points, radius);
                    spots.Add((middle.x + x, middle.z + z));
                }
            Draw(on, spots, colour);
        }

        private void Draw(LineRenderer on, IReadOnlyList<(double x, double z)> points, Color colour)
        {
            on.enabled = points != null && points.Count > 1;
            if (!on.enabled) return;
            on.positionCount = points.Count;
            for (int i = 0; i < points.Count; i++) on.SetPosition(i, desk.At(points[i].x, desk.HeightAt(points[i].x, points[i].z) + Over, points[i].z));
            var tint = new MaterialPropertyBlock();
            tint.SetColor(BaseColour, colour.gamma); // (Unity takes a colour as it looks on a screen)
            on.SetPropertyBlock(tint);
        }

        private LineRenderer Line(string name, bool closed, float wide)
        {
            var made = new GameObject(name).AddComponent<LineRenderer>();
            made.transform.SetParent(root, false);
            made.sharedMaterial = glow;
            made.widthMultiplier = wide;
            made.loop = closed;
            made.useWorldSpace = true;
            made.shadowCastingMode = ShadowCastingMode.Off;
            made.enabled = false;
            return made;
        }
    }
}
