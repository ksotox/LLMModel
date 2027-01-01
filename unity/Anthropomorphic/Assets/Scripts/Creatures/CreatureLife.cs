using System.Collections.Generic;
using System.Linq;
using Anthropomorphic.Game.World;
using Anthropomorphic.Rules;
using UnityEngine;
using UnityEngine.Rendering;

namespace Anthropomorphic.Game.Creatures
{
    /// <summary>What makes a Pokémon's model alive besides its moves: eyes that blink, and its flames (a Charmander's tail, a Ponyta's mane).</summary>
    public sealed class CreatureLife
    {
        private static readonly int Map = Shader.PropertyToID("_BaseMap"), Tint = Shader.PropertyToID("_BaseColor"), Cutoff = Shader.PropertyToID("_Cutoff");
        private static readonly int Shut = Shader.PropertyToID("_Shut"), LidColour = Shader.PropertyToID("_LidColor");
        private static readonly int Shape = Shader.PropertyToID("_Shape"), Ripple = Shader.PropertyToID("_Ripple"), ZWrite = Shader.PropertyToID("_ZWrite");
        private static readonly int ModelMap = Shader.PropertyToID("baseColorTexture"), ModelTint = Shader.PropertyToID("baseColorFactor"), ModelCutoff = Shader.PropertyToID("alphaCutoff");

        /// <summary>A material's part of a mesh, as it stands: its points, seen from the model's stand.</summary>
        private sealed class Part
        {
            public Renderer Renderer;
            public Mesh Mesh;
            public int Slot;
            public Material Material;
            public List<Vector3> Points;
            public int[] Corners;

            public Bounds Bounds()
            {
                var bounds = new Bounds(Points[Corners[0]], Vector3.zero);
                foreach (int corner in Corners) bounds.Encapsulate(Points[corner]);
                return bounds;
            }
        }

        private readonly Model model;
        private readonly GameAssets assets;
        private readonly BlinkTimer blink = new BlinkTimer(Rng.Unseeded());
        private readonly List<(Renderer renderer, Material[] open, Material[] shut)> eyes = new List<(Renderer, Material[], Material[])>();
        private readonly List<Material> lids = new List<Material>();
        private bool blinking;

        /// <summary>Call once the model has its skeleton, while it stands at rest.</summary>
        public CreatureLife(Model model, int dexId, GameAssets assets)
        {
            this.model = model;
            this.assets = assets;
            var parts = Parts().ToList();
            var fire = parts.Where(p => Looks.IsFlame(p.Material.name, PictureName(p.Material), dexId)).ToList();
            foreach (var part in fire) Burn(part);
            if (fire.Count == 0 && Looks.TailBurns(dexId) && TipOfTail() is { } tip) Embers(tip, tip.position);
            Blinking(parts.Where(p => Looks.IsEye(p.Material.name, PictureName(p.Material))).ToList(), parts);
        }

        /// <summary>Blinks now and then.</summary>
        public void Update(float dt)
        {
            if (eyes.Count == 0) return;
            float shut = (float)blink.Step(dt);
            if (blinking != shut > 0)
            {
                blinking = shut > 0;
                foreach (var (renderer, open, closing) in eyes) renderer.sharedMaterials = blinking ? closing : open;
            }
            if (blinking) foreach (var lid in lids) lid.SetFloat(Shut, shut);
        }

        private IEnumerable<Part> Parts()
        {
            var stand = model.Stand.transform;
            foreach (var renderer in model.Stand.GetComponentsInChildren<Renderer>())
            {
                var mesh = renderer is SkinnedMeshRenderer skinned ? skinned.sharedMesh : renderer.TryGetComponent<MeshFilter>(out var filter) ? filter.sharedMesh : null;
                var points = new List<Vector3>();
                if (mesh == null || !Model.Points(renderer, points)) continue;
                var toStand = stand.worldToLocalMatrix * renderer.transform.localToWorldMatrix;
                for (int i = 0; i < points.Count; i++) points[i] = toStand.MultiplyPoint3x4(points[i]);
                var materials = renderer.sharedMaterials;
                for (int slot = 0; slot < Mathf.Min(materials.Length, mesh.subMeshCount); slot++)
                {
                    if (materials[slot] == null || mesh.GetTopology(slot) != MeshTopology.Triangles) continue;
                    var corners = mesh.GetIndices(slot);
                    if (corners.Length > 0) yield return new Part { Renderer = renderer, Mesh = mesh, Slot = slot, Material = materials[slot], Points = points, Corners = corners };
                }
            }
        }

        private static Texture PictureOf(Material m) => m.HasProperty(ModelMap) ? m.GetTexture(ModelMap) : null;

        private static string PictureName(Material m) => PictureOf(m) is { } picture && picture != null ? picture.name : "";

        /// <summary>A copy of one of the game's materials with the model's own picture and colour.</summary>
        private Material Dressed(Material from, Material own)
        {
            var material = new Material(from) { name = own.name };
            if (PictureOf(own) is { } picture && picture != null) material.SetTexture(Map, picture);
            if (own.HasProperty(ModelTint)) material.SetColor(Tint, own.GetColor(ModelTint));
            bool cut = own.IsKeywordEnabled("_ALPHATEST_ON");
            material.SetFloat(Cutoff, cut && own.HasProperty(ModelCutoff) ? own.GetFloat(ModelCutoff) : SeeThrough(own) ? 0.02f : 0);
            model.Stand.AddComponent<OwnsMaterial>().Material = material;
            return material;
        }

        private static bool SeeThrough(Material m) => m.renderQueue >= (int)RenderQueue.Transparent;

        private void Blinking(List<Part> parts, List<Part> all)
        {
            if (parts.Count == 0) return;
            // The eyelids are the colour of the biggest part with a picture that is no eye.
            var body = all.Where(p => !parts.Contains(p) && PictureName(p.Material) != "").OrderByDescending(p => p.Corners.Length).FirstOrDefault();
            var colour = body != null ? Average(PictureOf(body.Material), 0.5f).colour : new Color(0.8f, 0.7f, 0.6f);
            foreach (var mine in parts.GroupBy(p => p.Renderer))
            {
                var open = mine.Key.sharedMaterials;
                var shut = (Material[])open.Clone();
                var up = new Vector2[mine.First().Points.Count];
                foreach (var part in mine)
                {
                    var bounds = part.Bounds();
                    foreach (int corner in part.Corners) up[corner].x = (part.Points[corner].y - bounds.min.y) / Mathf.Max(bounds.size.y, 1e-6f);
                    var lid = Dressed(assets.Eyelid, part.Material);
                    lid.SetColor(LidColour, colour);
                    lids.Add(lid);
                    shut[part.Slot] = lid;
                }
                mine.First().Mesh.SetUVs(3, up);
                eyes.Add((mine.Key, open, shut));
            }
        }

        private void Burn(Part part)
        {
            var bounds = part.Bounds();
            var picture = PictureOf(part.Material);
            string names = $"{part.Material.name} {PictureName(part.Material)}".ToLowerInvariant();
            bool shape = names.Contains("sten") || names.Contains("mask") || (picture != null && Average(picture, 1).grey);
            var flame = Dressed(assets.Flame, part.Material);
            flame.SetFloat(Shape, shape ? 1 : 0);
            flame.SetFloat(ZWrite, shape || SeeThrough(part.Material) ? 0 : 1);
            flame.SetFloat(Ripple, bounds.size.magnitude * 0.03f);
            var materials = part.Renderer.sharedMaterials;
            materials[part.Slot] = flame;
            part.Renderer.sharedMaterials = materials;
            if (materials.Length == 1) part.Renderer.shadowCastingMode = ShadowCastingMode.Off;
            Embers(Carrier(part), model.Stand.transform.TransformPoint(bounds.center));
        }

        /// <summary>The bone that moves most of this part.</summary>
        private static Transform Carrier(Part part)
        {
            if (!(part.Renderer is SkinnedMeshRenderer skinned) || skinned.bones.Length == 0) return part.Renderer.transform;
            var weights = part.Mesh.boneWeights;
            var votes = new float[skinned.bones.Length];
            foreach (int corner in part.Corners)
            {
                if (corner >= weights.Length) continue;
                var w = weights[corner];
                votes[w.boneIndex0] += w.weight0;
                votes[w.boneIndex1] += w.weight1;
                votes[w.boneIndex2] += w.weight2;
                votes[w.boneIndex3] += w.weight3;
            }
            var bone = skinned.bones[System.Array.IndexOf(votes, votes.Max())];
            return bone != null ? bone : part.Renderer.transform;
        }

        private Transform TipOfTail()
        {
            int Depth(Transform t) => t.parent == null ? 0 : 1 + Depth(t.parent);
            return model.Stand.GetComponentsInChildren<Transform>().Where(t => t.name.IndexOf("tail", System.StringComparison.OrdinalIgnoreCase) >= 0).OrderByDescending(Depth).FirstOrDefault();
        }

        private void Embers(Transform on, Vector3 at) => Air.Embers(assets, on, at, model.Height);

        /// <summary>A picture's average colour (of its middle `share`), and whether it has hardly any colour of its own.</summary>
        private static (Color colour, bool grey) Average(Texture picture, float share)
        {
            const int side = 16;
            var small = RenderTexture.GetTemporary(side, side, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
            var before = RenderTexture.active;
            Graphics.Blit(picture, small, Vector2.one * share, Vector2.one * ((1 - share) / 2));
            RenderTexture.active = small;
            var read = new Texture2D(side, side, TextureFormat.RGBA32, false);
            read.ReadPixels(new Rect(0, 0, side, side), 0, 0);
            RenderTexture.active = before;
            RenderTexture.ReleaseTemporary(small);
            var pixels = read.GetPixels();
            Object.Destroy(read);
            var sum = Color.black;
            float saturation = 0;
            int solid = 0;
            foreach (var c in pixels)
            {
                float most = Mathf.Max(c.r, c.g, c.b);
                if (most > 0) saturation += (most - Mathf.Min(c.r, c.g, c.b)) / most;
                if (c.a < 0.5f) continue;
                sum += c;
                solid++;
            }
            sum = solid > 0 ? sum / solid : new Color(0.8f, 0.7f, 0.6f);
            sum.a = 1;
            return (sum, saturation / pixels.Length < 0.12f);
        }

        /// <summary>Lets go of a material together with the model.</summary>
        private sealed class OwnsMaterial : MonoBehaviour
        {
            [System.NonSerialized] public Material Material;

            private void OnDestroy() => Destroy(Material);
        }
    }
}
