using System;
using System.Collections.Generic;
using Anthropomorphic.Rules.Movement;
using Anthropomorphic.Rules.World;
using UnityEngine;

namespace Anthropomorphic.Game.World
{
    /// <summary>The ski lift: two wooden stations, steel towers, the rope and the chairs going round it, where the rules say they are.</summary>
    public sealed class SkiLiftView
    {
        private const float ChairEvery = 16, RopeThick = 0.04f;
        private readonly SkiLift lift;
        private readonly Transform[] chairs, wheels = new Transform[2];
        private readonly Transform ridden;
        private double way; // how far the rope has gone round (m)

        public SkiLiftView(SkiLift lift, GameAssets assets, Transform parent)
        {
            this.lift = lift;
            var root = new GameObject("Ski lift").transform;
            root.SetParent(parent, false);
            var steel = Tinted(assets, new Color(0.24f, 0.27f, 0.3f), 0.55f);
            var rope = Tinted(assets, new Color(0.02f, 0.02f, 0.02f), 0.4f);
            var roof = Tinted(assets, new Color(0.32f, 0.045f, 0.028f), 0.15f);
            var paint = Tinted(assets, new Color(0.014f, 0.16f, 0.83f), 0.45f);
            for (int end = 0; end < 2; end++) wheels[end] = Station(root, lift.Rope(end == 0 ? 0 : lift.Length), end == 1, assets.Planks, roof, steel);
            Towers(root, steel);
            for (int side = 0; side < 2; side++) Put(root, Rope(side == 0), rope, Vector3.zero, Quaternion.identity);
            var chair = Chair();
            chairs = new Transform[Math.Max(8, (int)Math.Round(lift.Length * 2 / ChairEvery))];
            for (int i = 0; i < chairs.Length; i++) chairs[i] = Put(root, chair, paint, Vector3.zero, Quaternion.identity);
            ridden = Put(root, chair, paint, Vector3.zero, Quaternion.identity);
            Update(0, null, 1);
        }

        /// <summary>`ride`: the one you are on, or null, drawn `share` of the way between the last two steps.</summary>
        public void Update(float dt, LiftRide ride, double share)
        {
            double loop = lift.Length * 2;
            way = (way + dt * SkiLift.Speed) % loop;
            for (int i = 0; i < chairs.Length; i++) Hang(chairs[i], lift.Chair(i / (double)chairs.Length + way / loop));
            foreach (var wheel in wheels) wheel.localRotation = Axes.AboutY(way / SkiLift.Side);
            if (ridden.gameObject.activeSelf != (ride != null)) ridden.gameObject.SetActive(ride != null);
            if (ride != null) Hang(ridden, lift.SeatAt(Rules.Maths.Lerp(ride.Before, ride.S, share), ride.Up));
        }

        private static void Hang(Transform chair, SkiLift.Seat at) => chair.SetPositionAndRotation(Axes.Point(at.X, at.Y, at.Z), Axes.Facing(at.Heading));

        /// <summary>A plank floor, four posts, a roof, and the wheel the rope turns round. Returns the wheel.</summary>
        private static Transform Station(Transform parent, SkiLift.Seat head, bool top, Material planks, Material roof, Material steel)
        {
            const float rope = (float)SkiLift.RopeHeight, high = rope + 2.3f;
            var station = new GameObject("Station").transform;
            station.SetParent(parent, false);
            station.SetPositionAndRotation(Axes.Point(head.X, head.Y - rope, head.Z), Axes.Facing(head.Heading + (top ? Math.PI : 0)));
            var wood = new ShapeBuilder().Box(new Vector3(0, 0.05f, 0), Quaternion.identity, new Vector3(7, 0.3f, 9), 0.04f);
            foreach (var (x, z) in Land.StationPosts) wood.Round(new[] { Axes.Point(x, -0.6, z), Axes.Point(x, high, z) }, new[] { 0.2f, 0.16f }, 10);
            wood.Box(new Vector3(0, high - 0.1f, -4), Quaternion.identity, new Vector3(6.8f, 0.24f, 0.24f)).Box(new Vector3(0, high - 0.1f, 2.2f), Quaternion.identity, new Vector3(6.8f, 0.24f, 0.24f));
            Put(station, wood.Build("Station"), planks, Vector3.zero, Quaternion.identity);
            var slopes = new[] { new Vector2(6.2f, 0), new Vector2(0.01f, 2) };
            var cover = new ShapeBuilder().Turned(slopes, 4, false, null, true, Mathf.PI / 4).Turned(slopes, 4, true, null, true, Mathf.PI / 4);
            Put(station, cover.Build("Roof"), roof, new Vector3(0, high - 0.1f, -0.9f), Quaternion.identity).localScale = new Vector3(1, 1, 1.2f);
            var ring = new Vector3[37];
            for (int i = 0; i < ring.Length; i++) ring[i] = new Vector3(Mathf.Cos(i / 36f * Mathf.PI * 2), 0, Mathf.Sin(i / 36f * Mathf.PI * 2)) * (float)SkiLift.Side;
            var wheel = new ShapeBuilder().Round(ring, Same(0.12f, ring.Length), 8, false).Round(new[] { Vector3.down * 0.3f, Vector3.up * 0.5f }, new[] { 0.16f, 0.16f }, 12);
            for (int i = 0; i < 3; i++) wheel.Box(Vector3.zero, Quaternion.Euler(0, i * 60, 0), new Vector3((float)SkiLift.Side * 2, 0.08f, 0.1f));
            return Put(station, wheel.Build("Wheel"), steel, new Vector3(0, rope, -1.4f), Quaternion.identity);
        }

        /// <summary>A mast, an arm across it, and a little wheel under the rope on each side.</summary>
        private void Towers(Transform parent, Material steel)
        {
            var shape = new ShapeBuilder();
            for (int i = 1; i < lift.Heads.Length - 1; i++)
            {
                var h = lift.Heads[i];
                var turn = Axes.Facing(lift.Rope(h.S).Heading);
                var top = Axes.Point(h.X, h.Y + 0.3, h.Z);
                shape.Round(new[] { Axes.Point(h.X, h.Ground - 1, h.Z), top }, new[] { 0.42f, 0.28f }, 14);
                shape.Box(top - Vector3.up * 0.05f, turn, new Vector3((float)SkiLift.Side * 2 + 1, 0.3f, 0.4f));
                for (int side = -1; side <= 1; side += 2)
                {
                    var hub = Axes.Point(h.X, h.Y - 0.2, h.Z) + turn * Vector3.right * (side * (float)SkiLift.Side);
                    shape.Round(new[] { hub - turn * Vector3.right * 0.09f, hub + turn * Vector3.right * 0.09f }, new[] { 0.3f, 0.3f }, 16);
                }
            }
            Put(parent, shape.Build("Towers"), steel, Vector3.zero, Quaternion.identity);
        }

        private Mesh Rope(bool up)
        {
            var line = new List<Vector3>();
            int parts = Mathf.CeilToInt((float)lift.Length / 2);
            for (int i = 0; i <= parts; i++)
            {
                var p = lift.SeatAt(lift.Length * i / parts, up);
                line.Add(Axes.Point(p.X, p.Y + SkiLift.SeatDrop, p.Z));
            }
            // (On to the wheels, which stand behind the stations' middles.)
            var along = (line[line.Count - 1] - line[0]).normalized;
            along.y = 0;
            line.Insert(0, line[0] - along.normalized * 1.4f);
            line.Add(line[line.Count - 1] + along.normalized * 1.4f);
            return new ShapeBuilder().Round(line.ToArray(), Same(RopeThick, line.Count), 6).Build("Rope");
        }

        /// <summary>A bar down from the rope, a seat, a back and a bar to hold.</summary>
        private static Mesh Chair()
        {
            const float drop = (float)SkiLift.SeatDrop;
            return new ShapeBuilder()
                .Box(new Vector3(0, drop / 2 + 0.05f, -0.35f), Quaternion.identity, new Vector3(0.08f, drop - 0.1f, 0.08f), 0.02f)
                .Box(new Vector3(0, drop, -0.18f), Quaternion.identity, new Vector3(0.1f, 0.1f, 0.42f), 0.02f)
                .Box(Vector3.zero, Quaternion.identity, new Vector3(1.1f, 0.08f, 0.55f))
                .Box(new Vector3(0, 0.36f, -0.3f), Quaternion.identity, new Vector3(1.1f, 0.7f, 0.08f))
                .Box(new Vector3(0, 0.55f, 0.35f), Quaternion.identity, new Vector3(1.1f, 0.05f, 0.05f), 0.02f)
                .Box(new Vector3(0.53f, 0.45f, 0.02f), Quaternion.Euler(-17, 0, 0), new Vector3(0.05f, 0.05f, 0.7f), 0.02f)
                .Box(new Vector3(-0.53f, 0.45f, 0.02f), Quaternion.Euler(-17, 0, 0), new Vector3(0.05f, 0.05f, 0.7f), 0.02f)
                .Build("Chair");
        }

        private static float[] Same(float radius, int count)
        {
            var all = new float[count];
            Array.Fill(all, radius);
            return all;
        }

        /// <summary>A plain colour (linear), seen from its front only unless `both`.</summary>
        public static Material Tinted(GameAssets assets, Color colour, float smooth, bool both = false)
        {
            var material = new Material(assets.Card);
            material.SetColor("_BaseColor", colour.gamma);
            material.SetFloat("_Smoothness", smooth);
            material.SetFloat("_Cull", (float)(both ? UnityEngine.Rendering.CullMode.Off : UnityEngine.Rendering.CullMode.Back));
            return material;
        }

        /// <summary>A mesh of its own, as a child of `parent`.</summary>
        public static Transform Put(Transform parent, Mesh mesh, Material material, Vector3 at, Quaternion turn)
        {
            var thing = new GameObject(mesh.name).transform;
            thing.SetParent(parent, false);
            thing.localPosition = at;
            thing.localRotation = turn;
            thing.gameObject.AddComponent<MeshFilter>().sharedMesh = mesh;
            thing.gameObject.AddComponent<MeshRenderer>().sharedMaterial = material;
            return thing;
        }
    }
}
