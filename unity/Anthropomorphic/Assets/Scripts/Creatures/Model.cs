using System.Collections.Generic;
using Anthropomorphic.Game.Server;
using GLTFast;
using GLTFast.Logging;
using UnityEngine;

namespace Anthropomorphic.Game.Creatures
{
    /// <summary>A 3D model from the Pokédex, stood on the ground at the origin and sized. Dispose with Destroy(Stand).</summary>
    public sealed class Model
    {
        /// <summary>Moved to where it should be; its feet are at this object's origin, and it faces +z.</summary>
        public readonly GameObject Stand;

        /// <summary>The model itself: animated against its place at rest.</summary>
        public readonly Transform Body;
        public readonly float Height;
        public readonly AnimationClip[] Clips;

        private Model(GameObject stand, Transform body, float height, AnimationClip[] clips)
        {
            Stand = stand;
            Body = body;
            Height = height;
            Clips = clips;
        }

        /// <summary>
        /// Loads a model and makes it `size` metres tall, or as long as that when `lengthways` (serpents and fish). Null when the file
        /// can't be used (the reason is in the console).
        /// </summary>
        public static async Awaitable<Model> Load(GameServer server, string url, float size, bool lengthways, Transform parent)
        {
            byte[] file = await server.GetBytes(url + (url.Contains("?") ? "&" : "?") + "pictures=png");
            var import = new GltfImport(logger: new ConsoleLogger());
            var settings = new ImportSettings { GenerateMipMaps = true, AnisotropicFilterLevel = 8, AnimationMethod = AnimationMethod.Legacy, NodeNameMethod = NameImportMethod.OriginalUnique };
            if (!await import.Load(file, null, settings)) return null;
            var stand = new GameObject("Model");
            stand.transform.SetParent(parent, false);
            var body = new GameObject("Body").transform;
            body.SetParent(stand.transform, false);
            if (!await import.InstantiateMainSceneAsync(body))
            {
                Object.Destroy(stand);
                return null;
            }
            stand.AddComponent<OwnsImport>().Import = import;

            var bounds = Measure(stand.transform);
            float side = lengthways ? Mathf.Max(bounds.size.x, bounds.size.y, bounds.size.z) : bounds.size.y;
            float scale = size / Mathf.Max(side, 0.001f);
            body.localScale = Vector3.one * scale;
            body.localPosition = new Vector3(-bounds.center.x, -bounds.min.y, -bounds.center.z) * scale;
            foreach (var renderer in stand.GetComponentsInChildren<SkinnedMeshRenderer>()) renderer.updateWhenOffscreen = false;
            return new Model(stand, body, bounds.size.y * scale, import.GetAnimationClips() ?? new AnimationClip[0]);
        }

        /// <summary>The model's real bounds, seen from `from`: from its points as its skeleton stands now, not the file's guess.</summary>
        public static Bounds Measure(Transform from)
        {
            var bounds = new Bounds();
            bool any = false;
            var points = new List<Vector3>();
            foreach (var renderer in from.GetComponentsInChildren<Renderer>())
            {
                if (!Points(renderer, points)) continue;
                var toFrom = from.worldToLocalMatrix * renderer.transform.localToWorldMatrix;
                foreach (var p in points)
                {
                    var at = toFrom.MultiplyPoint3x4(p);
                    if (any) bounds.Encapsulate(at);
                    else bounds = new Bounds(at, Vector3.zero);
                    any = true;
                }
            }
            return bounds;
        }

        /// <summary>A renderer's points as its skeleton stands now, in its own space. False when it has none.</summary>
        public static bool Points(Renderer renderer, List<Vector3> points)
        {
            points.Clear();
            if (renderer is SkinnedMeshRenderer skinned && skinned.sharedMesh != null)
            {
                var posed = new Mesh();
                skinned.BakeMesh(posed, true);
                posed.GetVertices(points);
                Object.Destroy(posed);
            }
            else if (renderer.TryGetComponent<MeshFilter>(out var filter) && filter.sharedMesh != null) filter.sharedMesh.GetVertices(points);
            return points.Count > 0;
        }

        /// <summary>Lets go of the model's meshes and pictures together with the model.</summary>
        private sealed class OwnsImport : MonoBehaviour
        {
            [System.NonSerialized] public GltfImport Import;

            private void OnDestroy() => Import?.Dispose();
        }
    }
}
