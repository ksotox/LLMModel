using System;
using Anthropomorphic.Game.World;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace Anthropomorphic.Game.Settings
{
    /// <summary>
    /// Carries out the picture's settings on Unity's renderer. In the Editor the renderer's settings are the project's own files, so what they
    /// were is put back when play stops.
    /// </summary>
    public sealed class PictureQuality : IDisposable
    {
        private static readonly (float reach, int size, int cascades)[] Shadows = { (0, 1024, 1), (70, 2048, 2), (130, 4096, 4) };
        private static readonly float[] Detail = { 1, 1.4f, 2 };
        private readonly Camera camera;
        private readonly UniversalRenderPipelineAsset pipeline;
        private readonly ScriptableRendererFeature shade;
        private readonly Bloom glow;
        private readonly Action putBack;

        public PictureQuality(Camera camera)
        {
            this.camera = camera;
            pipeline = GraphicsSettings.currentRenderPipeline as UniversalRenderPipelineAsset;
            var look = UnityEngine.Object.FindAnyObjectByType<Volume>();
            if (look != null) look.profile.TryGet(out glow); // (`profile` is a copy of the project's)
            if (pipeline == null) return;
            foreach (var renderer in pipeline.rendererDataList)
                if (renderer != null) shade = renderer.rendererFeatures.Find(f => f is ScreenSpaceAmbientOcclusion) ?? shade;
            var (scale, edges, reach, size, cascades) = (pipeline.renderScale, pipeline.msaaSampleCount, pipeline.shadowDistance, pipeline.mainLightShadowmapResolution, pipeline.shadowCascadeCount);
            var (detail, step, shaded) = (QualitySettings.lodBias, QualitySettings.vSyncCount, shade != null && shade.isActive);
            putBack = () =>
            {
                pipeline.renderScale = scale;
                pipeline.msaaSampleCount = edges;
                pipeline.shadowDistance = reach;
                pipeline.mainLightShadowmapResolution = size;
                pipeline.shadowCascadeCount = cascades;
                QualitySettings.lodBias = detail;
                QualitySettings.vSyncCount = step;
                Application.targetFrameRate = -1;
                if (shade != null) shade.SetActive(shaded);
            };
        }

        /// <summary>`grass`: null before there is any. `share`: how much of the chosen sharpness. `measuring`: as many frames as the PC can make (the speed check).</summary>
        public void Apply(GameSettings settings, GrassField grass, float share = 1, bool measuring = false)
        {
            if (grass != null) grass.Density = settings.Grass;
            camera.fieldOfView = measuring ? 55 : settings.View; // (the speed check looks the same for everyone)
            if (glow != null) glow.active = settings.Glow;
            if (shade != null && shade.isActive != settings.Glow) shade.SetActive(settings.Glow);
            QualitySettings.lodBias = Detail[Mathf.Clamp(settings.Detail, 0, 2)];
            QualitySettings.vSyncCount = settings.InStep && !measuring ? 1 : 0;
            Application.targetFrameRate = settings.InStep || measuring || settings.MostFrames <= 0 ? -1 : settings.MostFrames;
            if (pipeline == null) return;
            Sharpness(settings.Scale * (measuring ? 1 : share));
            pipeline.msaaSampleCount = settings.Edges;
            var (reach, size, cascades) = Shadows[Mathf.Clamp(settings.Shadows, 0, 2)];
            pipeline.shadowDistance = reach;
            pipeline.mainLightShadowmapResolution = size;
            pipeline.shadowCascadeCount = cascades;
        }

        /// <summary>A share of the screen's own points.</summary>
        public void Sharpness(float scale)
        {
            if (pipeline != null) pipeline.renderScale = Mathf.Max(0.5f, scale);
        }

        /// <summary>The whole screen, or a window. (Inside the Editor there is neither.)</summary>
        public static void Fill(bool window)
        {
            if (Application.isEditor) return;
            var screen = Screen.currentResolution;
            if (window) Screen.SetResolution(screen.width * 3 / 4, screen.height * 3 / 4, FullScreenMode.Windowed);
            else Screen.SetResolution(screen.width, screen.height, FullScreenMode.FullScreenWindow);
        }

        public void Dispose() => putBack?.Invoke();
    }
}
