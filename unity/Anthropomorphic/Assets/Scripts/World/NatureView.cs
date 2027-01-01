using System;
using System.Collections.Generic;
using Anthropomorphic.Rules.World;
using UnityEngine;
using UnityEngine.Rendering;

namespace Anthropomorphic.Game.World
{
    /// <summary>The Sanctuary's trees, plants, rocks and stones, each with simpler shapes for when it is further away.</summary>
    public sealed class NatureView
    {
        // How tall something is on the screen (as a share of it) when the next simpler shape takes over, and when it goes.
        private static readonly float[] TreeSteps = { 0.42f, 0.13f, 0.012f }, SmallSteps = { 0.2f, 0.07f, 0.014f };
        private readonly GameAssets assets;
        private readonly Transform root;
        private readonly Func<double, double, double, Vector3> point;
        private readonly HashSet<string> missing = new HashSet<string>();
        private readonly Dictionary<(string model, double x, double z), (Piece piece, GameObject thing)> standing = new Dictionary<(string, double, double), (Piece, GameObject)>();

        public NatureView(Land land, GameAssets assets, Transform parent) : this(assets, parent, Axes.Point)
        {
            Add(land.World.Nature);
            if (missing.Count > 0) Debug.LogWarning($"No model for: {string.Join(", ", missing)}. Run Anthropómorphic → Set up again.");
        }

        /// <summary>None yet. `point`: from where a piece says it is to the world (an arena lies somewhere else).</summary>
        public NatureView(GameAssets assets, Transform parent, Func<double, double, double, Vector3> point)
        {
            this.assets = assets;
            this.point = point;
            root = new GameObject("Nature").transform;
            root.SetParent(parent, false);
        }

        public void Add(NaturePlan plan)
        {
            foreach (var piece in plan.Trees) Add(piece, true);
            foreach (var piece in plan.Rocks) Add(piece, true);
            foreach (var piece in plan.Plants) Add(piece, false);
            foreach (var piece in plan.Stones) Add(piece, false);
        }

        /// <summary>After an edit. A piece that only turned, grew or stands higher stays the same thing.</summary>
        public void Apply(NatureChanges changes)
        {
            var left = new Dictionary<(string, double, double), GameObject>();
            void Take(Piece[] pieces)
            {
                foreach (var p in pieces)
                    if (standing.Remove((p.Model, p.X, p.Z), out var was)) left[(p.Model, p.X, p.Z)] = was.thing;
            }
            Take(changes.Gone.Trees);
            Take(changes.Gone.Rocks);
            Take(changes.Gone.Plants);
            Take(changes.Gone.Stones);
            void Put(Piece[] pieces, bool big)
            {
                foreach (var p in pieces)
                {
                    if (!left.Remove((p.Model, p.X, p.Z), out var thing))
                    {
                        Add(p, big);
                        continue;
                    }
                    thing.transform.SetPositionAndRotation(point(p.X, p.Y, p.Z), Axes.Facing(p.Turn));
                    thing.transform.localScale = Vector3.one * (float)p.Scale;
                    standing[(p.Model, p.X, p.Z)] = (p, thing);
                }
            }
            Put(changes.Came.Trees, true);
            Put(changes.Came.Rocks, true);
            Put(changes.Came.Plants, false);
            Put(changes.Came.Stones, false);
            foreach (var thing in left.Values) UnityEngine.Object.Destroy(thing);
        }

        /// <summary>What is drawn for a piece (by where it is), or null.</summary>
        public GameObject Find(Piece piece) => standing.TryGetValue((piece.Model, piece.X, piece.Z), out var found) ? found.thing : null;

        /// <summary>Puts away what `inTheWay` says, until Back.</summary>
        public void Hide(Func<Piece, bool> inTheWay)
        {
            foreach (var (piece, thing) in standing.Values) if (inTheWay(piece)) thing.SetActive(false);
        }

        public void Back()
        {
            foreach (var (_, thing) in standing.Values) if (!thing.activeSelf) thing.SetActive(true);
        }

        public void Close()
        {
            if (root != null) UnityEngine.Object.Destroy(root.gameObject);
        }

        private void Add(Piece piece, bool big)
        {
            var made = Place(piece.Model, point(piece.X, piece.Y, piece.Z), Axes.Facing(piece.Turn), Vector3.one * (float)piece.Scale, big);
            if (made == null) missing.Add(piece.Model);
            else standing[(piece.Model, piece.X, piece.Z)] = (piece, made);
        }

        /// <summary>Put a nature model somewhere; null when there is none by that name. `wear`: another material for all of it. `under`: what it goes away with.</summary>
        public GameObject Place(string model, Vector3 position, Quaternion turn, Vector3 scale, bool big, Material wear = null, Transform under = null)
        {
            var found = assets.Model(model);
            if (found == null) return null;
            var thing = new GameObject(model);
            thing.transform.SetParent(under ?? root, false);
            thing.transform.SetPositionAndRotation(position, turn);
            thing.transform.localScale = scale;
            var materials = wear == null ? found.Materials : Array.ConvertAll(found.Materials, _ => wear);
            var shapes = new Renderer[found.Shapes.Length];
            for (int i = 0; i < shapes.Length; i++)
            {
                var shape = new GameObject(i == 0 ? "Near" : i == 1 ? "Far" : "Furthest");
                shape.transform.SetParent(thing.transform, false);
                shape.AddComponent<MeshFilter>().sharedMesh = found.Shapes[i];
                var renderer = shape.AddComponent<MeshRenderer>();
                renderer.sharedMaterials = materials;
                renderer.shadowCastingMode = big || i == 0 ? ShadowCastingMode.On : ShadowCastingMode.Off;
                shapes[i] = renderer;
            }
            var steps = big ? TreeSteps : SmallSteps;
            var lods = new LOD[shapes.Length];
            for (int i = 0; i < lods.Length; i++) lods[i] = new LOD(i == lods.Length - 1 ? steps[2] : steps[i], new[] { shapes[i] }) { fadeTransitionWidth = 0.15f };
            var group = thing.AddComponent<LODGroup>();
            group.fadeMode = LODFadeMode.CrossFade;
            group.SetLODs(lods);
            group.RecalculateBounds();
            return thing;
        }
    }
}
