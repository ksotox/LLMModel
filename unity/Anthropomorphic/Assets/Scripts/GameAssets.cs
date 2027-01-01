using System;
using UnityEngine;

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

        /// <summary>What a photographed sky gives the land.</summary>
        [Serializable]
        public sealed class SkyLook
        {
            /// <summary>What shiny things mirror.</summary>
            public Cubemap Reflections;

            /// <summary>The light from every side: 9 numbers each for red, green and blue.</summary>
            public float[] Light = new float[27];

            /// <summary>Towards the sun.</summary>
            public Vector3 Sun = Vector3.up;

            /// <summary>The colour the distance fades to.</summary>
            public Color Horizon;
        }

        public Material Ground, Water, Grass, Stone, RedRock, Basalt, Bark, Planks, Paint, PalmTrunk, Frond, Stem, Cap, Glow, Sparks, Hearts, Dust, Card, Lettering, Eyelid, Flame, Crowd;
        public ComputeShader GrassGrowth;

        /// <summary>The Reef: plain (it takes its colour from its points), its ground, rock, wood, surface and shafts of light.</summary>
        public Material Reef, Seabed, ReefRock, ReefWood, ReefSurface, LightShaft;

        /// <summary>The Tropical Beach.</summary>
        public Material Sand, Sea;

        /// <summary>Not drawn with: they keep the models' shaders in a built game.</summary>
        public Material[] ModelLooks = Array.Empty<Material>();
        public NatureModel[] Nature = Array.Empty<NatureModel>();

        /// <summary>The skies by day and in the evening, as one material that mixes them (Daylight sets how).</summary>
        public Material Sky;
        public SkyLook Day = new SkyLook(), Evening = new SkyLook();

        public NatureModel Model(string name) => Array.Find(Nature, m => m.Name == name);
    }
}
