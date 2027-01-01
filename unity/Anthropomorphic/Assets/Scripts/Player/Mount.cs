using System.Collections.Generic;
using Anthropomorphic.Game.Creatures;
using Anthropomorphic.Rules;
using Anthropomorphic.Rules.Movement;
using UnityEngine;

namespace Anthropomorphic.Game.Player
{
    /// <summary>
    /// The flying Pokémon you ride: grown to carry you, leaning into the flight, with the place on its back where you sit. That place is
    /// found once on its body, then follows the bone under it, so you move with the body as the wings beat.
    /// </summary>
    public sealed class Mount
    {
        public readonly Resident Who;
        private readonly Transform anchor;
        private readonly Vector3 seat, left, right; // from the anchor
        private readonly float ridden;

        /// <summary>The seat and the two places to hold, in the world.</summary>
        public Vector3 Seat => anchor.TransformPoint(seat);

        public (Vector3 left, Vector3 right) Hands => (anchor.TransformPoint(left), anchor.TransformPoint(right));

        public Mount(Resident who)
        {
            Who = who;
            who.Away = true;
            float height = who.Height;
            ridden = Mathf.Max(1, (float)Saddle.RideHeight / height);
            var stand = who.Model.Stand.transform;
            var hits = new List<Saddle.Hit>();
            var bones = new List<Transform>();
            foreach (var renderer in stand.GetComponentsInChildren<Renderer>()) Probe(renderer, stand, height, hits, bones);
            int at = Saddle.Pick(hits, height);
            anchor = at >= 0 ? bones[at] : who.Model.Body;
            var sits = at >= 0 ? new Vector3(0, (float)hits[at].Y - height * 0.015f, (float)hits[at].Z) : new Vector3(0, height * 0.62f, -height * 0.04f);
            Vector3 Pinned(Vector3 place) => anchor.InverseTransformPoint(stand.TransformPoint(place));
            seat = Pinned(sits);
            left = Pinned(sits + new Vector3(-height * 0.1f, -height * 0.02f, height * 0.14f));
            right = Pinned(sits + new Vector3(height * 0.1f, -height * 0.02f, height * 0.14f));
        }

        /// <summary>Five lines straight down along the back: each triangle they come through, and the bone that moves it most there.</summary>
        private static void Probe(Renderer renderer, Transform stand, float height, List<Saddle.Hit> hits, List<Transform> bones)
        {
            var points = new List<Vector3>();
            if (!Model.Points(renderer, points)) return;
            var skinned = renderer as SkinnedMeshRenderer;
            var mesh = skinned != null ? skinned.sharedMesh : renderer.GetComponent<MeshFilter>().sharedMesh;
            var weights = skinned != null ? mesh.boneWeights : new BoneWeight[0];
            var toStand = stand.worldToLocalMatrix * renderer.transform.localToWorldMatrix;
            for (int i = 0; i < points.Count; i++) points[i] = toStand.MultiplyPoint3x4(points[i]);
            var corners = mesh.triangles;
            float[] places = { -0.22f, -0.13f, -0.04f, 0.04f, 0.12f };
            for (int i = 0; i + 2 < corners.Length; i += 3)
            {
                var a = points[corners[i]];
                var b = points[corners[i + 1]];
                var c = points[corners[i + 2]];
                if (Mathf.Min(a.x, b.x, c.x) > 0 || Mathf.Max(a.x, b.x, c.x) < 0) continue;
                float area = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
                if (Mathf.Abs(area) < 1e-12f) continue;
                for (int ray = 0; ray < places.Length; ray++)
                {
                    float z = places[ray] * height;
                    float u = ((b.z - c.z) * -c.x + (c.x - b.x) * (z - c.z)) / area;
                    float v = ((c.z - a.z) * -c.x + (a.x - c.x) * (z - c.z)) / area;
                    if (u < 0 || v < 0 || u + v > 1) continue;
                    var bone = weights.Length > 0 ? Strongest(skinned.bones, (weights[corners[i]], u), (weights[corners[i + 1]], v), (weights[corners[i + 2]], 1 - u - v)) : null;
                    hits.Add(new Saddle.Hit(ray, a.y * u + b.y * v + c.y * (1 - u - v), z, bone != null ? bone.name : ""));
                    bones.Add(bone != null ? bone : renderer.transform);
                }
            }
        }

        private static Transform Strongest(Transform[] bones, params (BoneWeight of, float share)[] corners)
        {
            var sums = new Dictionary<int, float>();
            void Add(int bone, float weight)
            {
                sums.TryGetValue(bone, out float so);
                sums[bone] = so + weight;
            }
            foreach (var (w, share) in corners)
            {
                Add(w.boneIndex0, w.weight0 * share);
                Add(w.boneIndex1, w.weight1 * share);
                Add(w.boneIndex2, w.weight2 * share);
                Add(w.boneIndex3, w.weight3 * share);
            }
            int best = -1;
            foreach (var pair in sums) if (pair.Value > 0 && (best < 0 || pair.Value > sums[best])) best = pair.Key;
            return best >= 0 && best < bones.Length ? bones[best] : null;
        }

        /// <summary>Where the rules have it, its wings working with the flight.</summary>
        public void Draw(Vector3 at, Quaternion turn, Mover p, float dt)
        {
            Who.Grown = Mathf.Lerp(Who.Grown, ridden, 1 - Mathf.Exp(-dt * 2.5f));
            var stand = Who.Model.Stand.transform;
            stand.localScale = Vector3.one * Who.Grown;
            stand.SetPositionAndRotation(at, turn);
            if (dt > 0) Who.Animator.Update(dt, p.Moving / ridden, p.Air, Saddle.Effort(p));
        }

        /// <summary>Back to its own life. `p`: you, just before you get off.</summary>
        public void Release(Mover p, double groundY)
        {
            var c = Who.Creature;
            c.X = p.X;
            c.Z = p.Z;
            c.Y = groundY;
            c.Facing = p.Facing;
            c.Speed = 0;
            c.State = CreatureState.Idle;
            c.Timer = 1.5;
            Who.Before = (c.X, c.Y, c.Z, c.Facing);
            Who.Drop = p.Air ? Mathf.Max(0, (float)(p.Y - groundY)) : 0; // (it drifts down from there)
            Who.Away = false;
        }
    }
}
