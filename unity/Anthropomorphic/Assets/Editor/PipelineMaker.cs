using System;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace Anthropomorphic.Editor
{
    /// <summary>The renderer's settings (URP) and the picture's look, as code: the same on every PC, and a change shows in a review.</summary>
    public static class PipelineMaker
    {
        public static void Make(string folder)
        {
            string rendererPath = folder + "/Renderer.asset";
            AssetDatabase.DeleteAsset(rendererPath);
            var renderer = ScriptableObject.CreateInstance<UniversalRendererData>();
            renderer.postProcessData = AssetDatabase.LoadAssetAtPath<PostProcessData>("Packages/com.unity.render-pipelines.universal/Runtime/Data/PostProcessData.asset");
            renderer.renderingMode = RenderingMode.ForwardPlus; // (the GPU Resident Drawer needs it, and it suits many small lights)
            AssetDatabase.CreateAsset(renderer, rendererPath);
            var shade = Add<ScreenSpaceAmbientOcclusion>(renderer);
            Set(shade, "m_Settings.Mode", 1); // GTAO: the soft darkness where things meet the ground
            Set(shade, "m_Settings.Intensity", 1.1f);
            Set(shade, "m_Settings.Radius", 0.9f);
            Set(shade, "m_Settings.DirectLightingStrength", 0.15f);
            Set(shade, "m_Settings.AfterOpaque", false);
            EditorUtility.SetDirty(renderer);

            string pipelinePath = folder + "/Pipeline.asset";
            var pipeline = ProjectSetup.Load<UniversalRenderPipelineAsset>(pipelinePath);
            if (pipeline == null) pipeline = ProjectSetup.Save(UniversalRenderPipelineAsset.Create(renderer), pipelinePath);
            Set(pipeline, "m_RendererDataList.Array.data[0]", renderer);
            Set(pipeline, "m_RequireDepthTexture", true); // the water's depth, and its mirror
            Set(pipeline, "m_RequireOpaqueTexture", true);
            Set(pipeline, "m_OpaqueDownsampling", 0);
            Set(pipeline, "m_SupportsHDR", true);
            Set(pipeline, "m_MSAA", 4);
            Set(pipeline, "m_MainLightShadowmapResolution", 4096);
            Set(pipeline, "m_ShadowDistance", 130f);
            Set(pipeline, "m_ShadowCascadeCount", 4);
            Set(pipeline, "m_Cascade4Split", new Vector3(0.07f, 0.2f, 0.5f));
            Set(pipeline, "m_ShadowDepthBias", 0.6f);
            Set(pipeline, "m_ShadowNormalBias", 0.6f);
            Set(pipeline, "m_SoftShadowsSupported", true);
            Set(pipeline, "m_SoftShadowQuality", (int)SoftShadowQuality.High);
            Set(pipeline, "m_EnableLODCrossFade", true);
            Set(pipeline, "m_ColorGradingMode", (int)ColorGradingMode.HighDynamicRange);
            Set(pipeline, "m_UseSRPBatcher", true);
            Set(pipeline, "m_GPUResidentDrawerMode", (int)GPUResidentDrawerMode.InstancedDrawing); // thousands of trees in a few draws
            Set(pipeline, "m_GPUResidentDrawerEnableOcclusionCullingInCameras", false);
            EditorUtility.SetDirty(pipeline);
            AssetDatabase.SaveAssets();

            GraphicsSettings.defaultRenderPipeline = pipeline;
            int level = QualitySettings.GetQualityLevel();
            for (int i = 0; i < QualitySettings.names.Length; i++)
            {
                QualitySettings.SetQualityLevel(i, false);
                QualitySettings.renderPipeline = pipeline;
                QualitySettings.vSyncCount = 0;
                QualitySettings.lodBias = 2;
                QualitySettings.anisotropicFiltering = AnisotropicFiltering.Enable;
            }
            QualitySettings.SetQualityLevel(level, false);
        }

        /// <summary>The picture's look: soft film-like tones and a little glow. (ACES crushed everything in shade to nearly black.)</summary>
        public static VolumeProfile Look(string folder)
        {
            string path = folder + "/Look.asset";
            AssetDatabase.DeleteAsset(path);
            var look = ProjectSetup.Save(ScriptableObject.CreateInstance<VolumeProfile>(), path);
            var tones = Add<Tonemapping>(look);
            tones.mode.Override(TonemappingMode.Neutral);
            var colours = Add<ColorAdjustments>(look);
            colours.postExposure.Override(0.3f);
            colours.contrast.Override(8);
            colours.saturation.Override(10);
            var glow = Add<Bloom>(look);
            glow.threshold.Override(1.1f);
            glow.intensity.Override(0.35f);
            glow.scatter.Override(0.65f);
            var edges = Add<Vignette>(look);
            edges.intensity.Override(0.18f);
            EditorUtility.SetDirty(look);
            AssetDatabase.SaveAssets();
            return look;
        }

        private static T Add<T>(VolumeProfile look) where T : VolumeComponent
        {
            var part = look.Add<T>();
            part.hideFlags = HideFlags.HideInInspector | HideFlags.HideInHierarchy;
            AssetDatabase.AddObjectToAsset(part, look);
            return part;
        }

        /// <summary>Adds a renderer feature the way the Inspector's own button does.</summary>
        private static T Add<T>(UniversalRendererData renderer) where T : ScriptableRendererFeature
        {
            var feature = ScriptableObject.CreateInstance<T>();
            feature.name = typeof(T).Name;
            feature.hideFlags |= HideFlags.HideInHierarchy;
            AssetDatabase.AddObjectToAsset(feature, renderer);
            AssetDatabase.TryGetGUIDAndLocalFileIdentifier(feature, out string _, out long id);
            var data = new SerializedObject(renderer);
            var features = data.FindProperty("m_RendererFeatures");
            features.arraySize++;
            features.GetArrayElementAtIndex(features.arraySize - 1).objectReferenceValue = feature;
            var ids = data.FindProperty("m_RendererFeatureMap");
            ids.arraySize++;
            ids.GetArrayElementAtIndex(ids.arraySize - 1).longValue = id;
            data.ApplyModifiedPropertiesWithoutUndo();
            return feature;
        }

        /// <summary>Settings URP keeps to itself are set by name. One it has renamed is said, not passed over in silence.</summary>
        private static void Set(UnityEngine.Object on, string name, object value)
        {
            var data = new SerializedObject(on);
            var setting = data.FindProperty(name);
            if (setting == null)
            {
                Debug.LogWarning($"{on.name} has no setting {name} in this Unity version, so it keeps its usual value.");
                return;
            }
            switch (value)
            {
                case bool yes: setting.boolValue = yes; break;
                case int whole: setting.intValue = whole; break;
                case float number: setting.floatValue = number; break;
                case Vector3 three: setting.vector3Value = three; break;
                case UnityEngine.Object thing: setting.objectReferenceValue = thing; break;
                default: throw new ArgumentException($"Can't set {name} to a {value.GetType().Name}");
            }
            data.ApplyModifiedPropertiesWithoutUndo();
        }
    }
}
