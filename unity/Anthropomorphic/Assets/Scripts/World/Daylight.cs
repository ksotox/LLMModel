using Anthropomorphic.Game.Battle.Arenas;
using UnityEngine;
using UnityEngine.Rendering;

namespace Anthropomorphic.Game.World
{
    public enum TimeOfDay { Day, Evening, Night }

    /// <summary>The time of day: the sky, the sun (at night the moon), the light from every side, and the haze. T: the next one.</summary>
    public sealed class Daylight
    {
        private const string Setting = "time";
        private const float SkyReflection = 0.8f, Haze = 0.85f, HazeDensity = 0.0021f;
        private static readonly int Dusk = Shader.PropertyToID("_Dusk"), Night = Shader.PropertyToID("_Night"), Veil = Shader.PropertyToID("_Veil"), Moon = Shader.PropertyToID("_Moon");
        private static readonly Color DaySun = new Color(1, 0.94f, 0.85f) * 1.9f, EveningSun = new Color(1, 0.6f, 0.34f) * 1.75f, MoonLight = new Color(0.56f, 0.7f, 1) * 0.5f;
        private static readonly Color AtNight = new Color(0.10f, 0.15f, 0.25f); // how much of the evening's light is left
        private static readonly Vector3 TowardsMoon = new Vector3(0.45f, 0.62f, 0.5f).normalized;
        private readonly GameAssets assets;
        private readonly Light sun;
        private readonly Material sky;
        private float dusk, night, haze, high;
        private ArenaLook place;
        private WeatherLook weather = WeatherLook.None;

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

        /// <summary>In a stadium: its light instead of the Sanctuary's. Null: back to the Sanctuary. `over`: the weather.</summary>
        public void In(ArenaLook look, WeatherLook over)
        {
            place = look?.Outdoors == true ? null : look;
            weather = over;
            Light();
        }

        private float WantedDusk => Now == TimeOfDay.Day ? 0 : 1;

        private float WantedNight => Now == TimeOfDay.Night ? 1 : 0;

        /// <summary>`up`: how high you are. From high up the haze is thinner, so the view opens out.</summary>
        public void Update(float dt, double up)
        {
            high = Mathf.Clamp01((float)(up - 8) / 40);
            RenderSettings.fogDensity = haze * (1 - 0.6f * high);
            if (place?.UnderWater == true) Water();
            if (dusk == WantedDusk && night == WantedNight) return;
            dusk = Mathf.MoveTowards(dusk, WantedDusk, dt / 3);
            night = Mathf.MoveTowards(night, WantedNight, dt / 4);
            Light();
        }

        private void Light()
        {
            sky.SetFloat(Dusk, place?.Dusk ?? dusk);
            sky.SetFloat(Night, place?.Night ?? night);
            sky.SetVector(Veil, new Vector4(weather.Veil.r, weather.Veil.g, weather.Veil.b, weather.Strength));
            RenderSettings.ambientMode = AmbientMode.Custom; // (Unity only takes the light from the sky by itself after a bake)
            if (place != null)
            {
                Shine(place.Sun, place.TowardsSun);
                RenderSettings.ambientProbe = Between(place.Above, place.Below);
                if (place.UnderWater) Water();
                else Air(place.Haze, place.HazeDensity);
                Mirror(place.Dusk > 0.5f ? assets.Evening.Reflections : assets.Day.Reflections, place.Mirrored);
                return;
            }

            // The sun goes out before the moon comes up: there is one light for both.
            bool moon = night > 0.5f;
            Shine(moon ? MoonLight * (night * 2 - 1) : Color.Lerp(DaySun, EveningSun, dusk) * (1 - night * 2), moon ? TowardsMoon : Vector3.Slerp(assets.Day.Sun, assets.Evening.Sun, dusk));
            var left = Color.Lerp(Color.white, AtNight, night) * Mathf.Lerp(1, weather.Light, 0.6f);
            var light = new SphericalHarmonicsL2();
            for (int c = 0; c < 3; c++)
                for (int k = 0; k < 9; k++) light[c, k] = Mathf.Lerp(assets.Day.Light[c * 9 + k], assets.Evening.Light[c * 9 + k], dusk) * left[c];
            RenderSettings.ambientProbe = light;
            Air(Color.Lerp(assets.Day.Horizon, assets.Evening.Horizon, dusk) * left * Haze, HazeDensity);
            Mirror(dusk > 0.5f ? assets.Evening.Reflections : assets.Day.Reflections, SkyReflection * Mathf.Lerp(1, 0.12f, night));
        }

        /// <summary>Under water there is only haze behind things; the sky shader draws just that when the veil is more than whole.</summary>
        private void Water()
        {
            Air(place.Haze, place.HazeDensity);
            sky.SetVector(Veil, new Vector4(place.Haze.r, place.Haze.g, place.Haze.b, 2));
        }

        private void Shine(Color light, Vector3 from)
        {
            light = Veiled(light, 0.6f) * weather.Light;
            float strength = Mathf.Max(light.r, light.g, light.b, 1e-4f);
            sun.color = (light / strength).gamma; // (Unity takes colours as they look on a screen; here they are amounts of light)
            sun.intensity = strength;
            sun.transform.rotation = Quaternion.LookRotation(-from);
        }

        private void Air(Color colour, float density)
        {
            RenderSettings.fogColor = Veiled(colour, 1).gamma;
            haze = density * weather.Haze;
            RenderSettings.fogDensity = haze * (1 - 0.6f * high);
        }

        /// <summary>A colour with the weather's over it, as bright as before.</summary>
        private Color Veiled(Color colour, float share) => Color.Lerp(colour, weather.Veil * Mathf.Max(colour.r, colour.g, colour.b), weather.Strength * share);

        private static void Mirror(Texture sky, float strength)
        {
            if (RenderSettings.customReflectionTexture != sky) RenderSettings.customReflectionTexture = sky;
            RenderSettings.reflectionIntensity = strength;
        }

        /// <summary>Light from above and from below, even in between.</summary>
        private static SphericalHarmonicsL2 Between(Color above, Color below)
        {
            var light = new SphericalHarmonicsL2();
            light.AddAmbientLight((above + below) / 2);
            for (int c = 0; c < 3; c++) light[c, 1] += (above[c] - below[c]) / 2; // (number 1 follows y)
            return light;
        }
    }
}
