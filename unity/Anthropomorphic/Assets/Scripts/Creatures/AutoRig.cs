using System.Collections.Generic;
using System.Linq;
using Anthropomorphic.Rules;
using UnityEngine;

namespace Anthropomorphic.Game.Creatures
{
    /// <summary>Gives a model without a skeleton one (RigLayout decides where the bones go), so it can walk like the rest.</summary>
    public static class AutoRig
    {
        /// <summary>Returns whether it did: not for a model that has bones already.</summary>
        public static bool Apply(Model model, Gait gait)
        {
            var filters = model.Stand.GetComponentsInChildren<MeshFilter>();
            if (filters.Length == 0 || model.Stand.GetComponentInChildren<SkinnedMeshRenderer>() != null) return false;
            var stand = model.Stand.transform;
            var bounds = Model.Measure(stand);
            // (The layout is in the contract's axes: x the other way.)
            var box = new Bounds3 { MinX = -bounds.max.x, MaxX = -bounds.min.x, MinY = bounds.min.y, MaxY = bounds.max.y, MinZ = bounds.min.z, MaxZ = bounds.max.z };
            var points = filters.Select(f => Seen(f, stand)).ToArray();
            var (torso, span) = RigLayout.Measure(points.SelectMany(list => list.Where((_, i) => i % 3 == 0)).Select(p => (Axes.X(p.x), (double)p.y)), box);
            var layout = new RigLayout(box, gait, torso, span);

            var bones = new Transform[layout.Bones.Count];
            for (int i = 0; i < bones.Length; i++)
            {
                var bone = layout.Bones[i];
                bones[i] = new GameObject(bone.Name).transform;
                bones[i].SetParent(bone.Parent < 0 ? model.Body : bones[bone.Parent], false);
                bones[i].SetPositionAndRotation(stand.TransformPoint(Axes.Point(bone.X, bone.Y, bone.Z)), stand.rotation);
            }
            for (int m = 0; m < filters.Length; m++) Skin(filters[m], points[m], layout, bones);
            return true;
        }

        private static List<Vector3> Seen(MeshFilter filter, Transform stand)
        {
            var points = new List<Vector3>();
            filter.sharedMesh.GetVertices(points);
            var toStand = stand.worldToLocalMatrix * filter.transform.localToWorldMatrix;
            for (int i = 0; i < points.Count; i++) points[i] = toStand.MultiplyPoint3x4(points[i]);
            return points;
        }

        private static void Skin(MeshFilter filter, List<Vector3> points, RigLayout layout, Transform[] bones)
        {
            var weights = new BoneWeight[points.Count];
            for (int i = 0; i < weights.Length; i++)
            {
                var ties = layout.Assign(Axes.X(points[i].x), points[i].y, points[i].z);
                var w = new BoneWeight();
                if (ties.Length > 0) { w.boneIndex0 = ties[0].bone; w.weight0 = (float)ties[0].weight; }
                if (ties.Length > 1) { w.boneIndex1 = ties[1].bone; w.weight1 = (float)ties[1].weight; }
                if (ties.Length > 2) { w.boneIndex2 = ties[2].bone; w.weight2 = (float)ties[2].weight; }
                if (ties.Length > 3) { w.boneIndex3 = ties[3].bone; w.weight3 = (float)ties[3].weight; }
                weights[i] = w;
            }
            var mesh = Object.Instantiate(filter.sharedMesh);
            mesh.boneWeights = weights;
            mesh.bindposes = System.Array.ConvertAll(bones, b => b.worldToLocalMatrix * filter.transform.localToWorldMatrix);
            var materials = filter.GetComponent<MeshRenderer>().sharedMaterials;
            var holder = filter.gameObject;
            Object.DestroyImmediate(holder.GetComponent<MeshRenderer>());
            Object.DestroyImmediate(filter);
            var skinned = holder.AddComponent<SkinnedMeshRenderer>();
            skinned.sharedMesh = mesh;
            skinned.sharedMaterials = materials;
            skinned.bones = bones;
            skinned.rootBone = bones[0];
            var bounds = mesh.bounds;
            // (Bounds are kept in the root bone's space: roomy enough for any pose.)
            var toRoot = bones[0].worldToLocalMatrix * holder.transform.localToWorldMatrix;
            float reach = toRoot.MultiplyVector(bounds.extents).magnitude * 1.4f;
            skinned.localBounds = new Bounds(toRoot.MultiplyPoint3x4(bounds.center), Vector3.one * reach * 2);
        }
    }
}
