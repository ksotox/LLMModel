using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Anthropomorphic.Game;
using Newtonsoft.Json;
using UnityEditor;
using UnityEngine;

namespace Anthropomorphic.Editor
{
    /// <summary>Makes the trees', plants' and rocks' meshes and materials from Assets/Nature (written by scripts/unity-nature.mjs).</summary>
    public static class NatureMaker
    {
        private const string From = "Assets/Nature";

        private sealed class Listing { public ModelInfo[] Models; public MeshInfo[] Meshes; public MaterialInfo[] Materials; }

        private sealed class ModelInfo { public string Name; public string[] Materials, Shapes; }

        private sealed class MeshInfo { public string Name; public int Points; public int[] Corners; }

        private sealed class MaterialInfo { public string Name, Colour, Normal; public float[] Tint; public float Cutout; }

        public static void Make(GameAssets assets, string folder)
        {
            var listing = JsonConvert.DeserializeObject<Listing>(File.ReadAllText($"{From}/nature.json"));
            var meshes = MakeMeshes(listing.Meshes, $"{folder}/Nature.asset");
            var materials = listing.Materials.ToDictionary(m => m.Name, MakeMaterial);
            assets.Nature = listing.Models.Select(m => new GameAssets.NatureModel
            {
                Name = m.Name,
                Shapes = m.Shapes.Select(s => meshes[s]).ToArray(),
                Materials = m.Materials.Select(name => materials[name]).ToArray(),
            }).ToArray();
            var red = new Material(materials["Rocks"]);
            red.SetColor("_BaseColor", new Color(1, 0.52f, 0.36f));
            assets.RedRock = ProjectSetup.SaveMaterial(red, "RedRock");
        }

        private static Dictionary<string, Mesh> MakeMeshes(MeshInfo[] infos, string path)
        {
            var made = new Dictionary<string, Mesh>();
            using var file = new BinaryReader(File.OpenRead($"{From}/nature.bytes"));
            foreach (var info in infos)
            {
                var points = new Vector3[info.Points];
                var normals = new Vector3[info.Points];
                var places = new Vector2[info.Points];
                // (From the contract's axes to Unity's: x the other way, and so each triangle the other way round.)
                for (int i = 0; i < info.Points; i++) points[i] = new Vector3(-file.ReadSingle(), file.ReadSingle(), file.ReadSingle());
                for (int i = 0; i < info.Points; i++)
                {
                    normals[i] = new Vector3(-file.ReadSByte(), file.ReadSByte(), file.ReadSByte()).normalized;
                    file.ReadSByte();
                }
                for (int i = 0; i < info.Points; i++) places[i] = new Vector2(file.ReadSingle(), 1 - file.ReadSingle());
                var mesh = new Mesh { name = info.Name, vertices = points, normals = normals, uv = places, subMeshCount = info.Corners.Length };
                for (int part = 0; part < info.Corners.Length; part++)
                {
                    var corners = new int[info.Corners[part]];
                    for (int i = 0; i < corners.Length; i += 3)
                    {
                        corners[i] = file.ReadUInt16();
                        corners[i + 2] = file.ReadUInt16();
                        corners[i + 1] = file.ReadUInt16();
                    }
                    mesh.SetTriangles(corners, part);
                }
                if (info.Corners.Sum() % 2 == 1) file.ReadUInt16();
                mesh.RecalculateBounds();
                made[info.Name] = mesh;
            }
            AssetDatabase.DeleteAsset(path);
            Mesh first = null;
            foreach (var mesh in made.Values)
            {
                if (first == null) first = ProjectSetup.Save(mesh, path);
                else AssetDatabase.AddObjectToAsset(mesh, path);
            }
            AssetDatabase.SaveAssets();
            return made;
        }

        private static Material MakeMaterial(MaterialInfo info)
        {
            var material = new Material(ProjectSetup.Load<Shader>("Assets/Shaders/Nature.shader"));
            material.SetTexture("_BaseMap", Picture(info.Colour));
            material.SetColor("_BaseColor", new Color(info.Tint[0], info.Tint[1], info.Tint[2]));
            if (info.Normal != "")
            {
                material.SetTexture("_BumpMap", Picture(info.Normal));
                Switch(material, "_UseBump", "_BUMP");
            }
            bool crown = info.Name.StartsWith("Leaves_") && !info.Name.Contains("Pine");
            bool soft = info.Cutout > 0 || info.Name == "Grass";
            if (info.Cutout > 0)
            {
                Switch(material, "_UseCutout", "_CUTOUT");
                material.SetFloat("_Cutoff", info.Cutout);
                material.SetFloat("_AlphaToMask", 1);
            }
            if (soft) material.SetFloat("_Cull", 0);
            material.SetFloat("_Through", soft ? 0.65f : 0);
            material.SetFloat("_Puff", crown ? 0.75f : 0);
            material.SetFloat("_Sway", soft || info.Name.StartsWith("Bark") ? 1 : 0);
            material.SetFloat("_Flutter", soft ? 1 : 0);
            material.SetFloat("_Smoothness", soft ? 0.22f : 0.12f);
            material.enableInstancing = true;
            return ProjectSetup.SaveMaterial(material, "Nature " + info.Name);
        }

        private static void Switch(Material material, string property, string keyword)
        {
            material.SetFloat(property, 1);
            material.EnableKeyword(keyword);
        }

        private static Texture2D Picture(string name) =>
            ProjectSetup.Load<Texture2D>($"{From}/{name}.png") ?? throw new InvalidOperationException($"{From}/{name}.png is missing");
    }
}
