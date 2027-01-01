using System;
using UnityEngine;
using UnityEngine.Rendering;

namespace Anthropomorphic.Game
{
    /// <summary>Everything the game draws with that doesn't come from the server. Made by Editor/ProjectSetup.cs.</summary>
    public sealed class GameAssets : ScriptableObject
    {
        [Serializable]
        public sealed class NatureModel
        {
            public string Name;

            /// <summary>The whole shape, then simpler ones for further away.</summary>
            public Mesh[] Shapes;
            public Material[] Materials;
        }

        public Material Ground, Water, Grass, Stone, RedRock, Basalt, Bark, Planks, Paint, PalmTrunk, Frond, Stem, Cap, Glow, Sparks, Hearts, Card, Lettering;
        public ComputeShader GrassGrowth;

        /// <summary>Not drawn with: they keep the models' shaders in a built game.</summary>
        public Material[] ModelLooks = Array.Empty<Material>();
        public NatureModel[] Nature = Array.Empty<NatureModel>();

        /// <summary>The sky's light from every side: 9 numbers each for red, green and blue.</summary>
        public float[] SkyLight = new float[27];

        /// <summary>Light the scene from its sky. (Unity only does so by itself after a bake.)</summary>
        public void LightFromSky()
        {
            var light = new SphericalHarmonicsL2();
            for (int c = 0; c < 3; c++)
                for (int k = 0; k < 9; k++) light[c, k] = SkyLight[c * 9 + k];
            RenderSettings.ambientMode = AmbientMode.Custom;
            RenderSettings.ambientProbe = light;
        }

        public NatureModel Model(string name) => Array.Find(Nature, m => m.Name == name);
    }
}
