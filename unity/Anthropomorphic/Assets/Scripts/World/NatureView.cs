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
        private readonly HashSet<string> missing = new HashSet<string>();

        public NatureView(Land land, GameAssets assets, Transform parent)
        {
            this.assets = assets;
            root = new GameObject("Nature").transform;
            root.SetParent(parent, false);
            var nature = land.World.Nature;
            foreach (var piece in nature.Trees) Add(piece, true);
            foreach (var piece in nature.Rocks) Add(piece, true);
            foreach (var piece in nature.Plants) Add(piece, false);
            foreach (var piece in nature.Stones) Add(piece, false);
            if (missing.Count > 0) Debug.LogWarning($"No model for: {string.Join(", ", missing)}. Run Anthropómorphic → Set up again.");
        }

        private void Add(Piece piece, bool big)
        {
            var made = Place(piece.Model, Axes.Point(piece.X, piece.Y, piece.Z), Axes.Facing(piece.Turn), Vector3.one * (float)piece.Scale, big);
            if (made == null) missing.Add(piece.Model);
        }

        /// <summary>Put a nature model somewhere; null when there is none by that name. `wear`: another material for all of it.</summary>
        public GameObject Place(string model, Vector3 position, Quaternion turn, Vector3 scale, bool big, Material wear = null)
        {
            var found = assets.Model(model);
            if (found == null) return null;
            var thing = new GameObject(model);
            thing.transform.SetParent(root, false);
            thing.transform.SetPositionAndRotation(position, turn);
            thing.transform.localScale = scale;
            var materials = wear == null ? found.Materials : System.Array.ConvertAll(found.Materials, _ => wear);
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
