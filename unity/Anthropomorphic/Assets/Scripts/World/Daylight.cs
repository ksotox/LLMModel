using UnityEngine;
using UnityEngine.Rendering;

namespace Anthropomorphic.Game.World
{
    public enum TimeOfDay { Day, Evening, Night }

    /// <summary>The time of day: the sky, the sun (at night the moon), the light from every side, and the haze. T: the next one.</summary>
    public sealed class Daylight
    {
        private const string Setting = "time";
        private const float SkyReflection = 0.8f, Haze = 0.85f;
        private static readonly int Dusk = Shader.PropertyToID("_Dusk"), Night = Shader.PropertyToID("_Night"), Moon = Shader.PropertyToID("_Moon");
        private static readonly Color DaySun = new Color(1, 0.94f, 0.85f) * 1.9f, EveningSun = new Color(1, 0.6f, 0.34f) * 1.75f, MoonLight = new Color(0.56f, 0.7f, 1) * 0.5f;
        private static readonly Color AtNight = new Color(0.10f, 0.15f, 0.25f); // how much of the evening's light is left
        private static readonly Vector3 TowardsMoon = new Vector3(0.45f, 0.62f, 0.5f).normalized;
        private readonly GameAssets assets;
        private readonly Light sun;
        private readonly Material sky;
        private float dusk, night;

        public TimeOfDay Now { get; private set; }

        /// <summary>0 by day, 1 at night.</summary>
        public float Dark => Mathf.Max(dusk * 0.6f, night);

        public Daylight(GameAssets assets)
        {
            this.assets = assets;
            sun = RenderSettings.sun;
            sky = new Material(assets.Sky); // (a copy: what the game changes must not stay changed in the project)
            sky.SetVector(Moon, TowardsMoon);
            RenderSettings.skybox = sky;
            Set((TimeOfDay)Mathf.Clamp(PlayerPrefs.GetInt(Setting, 0), 0, 2), true);
        }

        public void Next()
        {
            Set((TimeOfDay)(((int)Now + 1) % 3), false);
            PlayerPrefs.SetInt(Setting, (int)Now);
        }

        /// <summary>Change to a time of day, at once or over a few seconds.</summary>
        public void Set(TimeOfDay time, bool atOnce)
        {
            Now = time;
            if (!atOnce) return;
            dusk = WantedDusk;
            night = WantedNight;
            Light();
        }

        private float WantedDusk => Now == TimeOfDay.Day ? 0 : 1;

        private float WantedNight => Now == TimeOfDay.Night ? 1 : 0;

        public void Update(float dt)
        {
            if (dusk == WantedDusk && night == WantedNight) return;
            dusk = Mathf.MoveTowards(dusk, WantedDusk, dt / 3);
            night = Mathf.MoveTowards(night, WantedNight, dt / 4);
            Light();
        }

        private void Light()
        {
            sky.SetFloat(Dusk, dusk);
            sky.SetFloat(Night, night);

            // The sun goes out before the moon comes up: there is one light for both.
            bool moon = night > 0.5f;
            var colour = moon ? MoonLight * (night * 2 - 1) : Color.Lerp(DaySun, EveningSun, dusk) * (1 - night * 2);
            float strength = Mathf.Max(colour.r, colour.g, colour.b, 1e-4f);
            sun.color = colour / strength;
            sun.intensity = strength;
            sun.transform.rotation = Quaternion.LookRotation(-(moon ? TowardsMoon : Vector3.Slerp(assets.Day.Sun, assets.Evening.Sun, dusk)));

            var left = Color.Lerp(Color.white, AtNight, night);
            var light = new SphericalHarmonicsL2();
            for (int c = 0; c < 3; c++)
                for (int k = 0; k < 9; k++) light[c, k] = Mathf.Lerp(assets.Day.Light[c * 9 + k], assets.Evening.Light[c * 9 + k], dusk) * left[c];
            RenderSettings.ambientMode = AmbientMode.Custom; // (Unity only takes the light from the sky by itself after a bake)
            RenderSettings.ambientProbe = light;
            RenderSettings.fogColor = Color.Lerp(assets.Day.Horizon, assets.Evening.Horizon, dusk) * left * Haze;
            var mirrored = dusk > 0.5f ? assets.Evening.Reflections : assets.Day.Reflections;
            if (RenderSettings.customReflectionTexture != mirrored) RenderSettings.customReflectionTexture = mirrored;
            RenderSettings.reflectionIntensity = SkyReflection * Mathf.Lerp(1, 0.12f, night);
        }
    }
}
