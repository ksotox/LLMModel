using Anthropomorphic.Game.World;
using Anthropomorphic.Rules;
using UnityEngine;

namespace Anthropomorphic.Game.Battle.Arenas
{
    /// <summary>What a kind of weather does to the picture. The reference: WEATHER_LOOK in public/js/battle/weatherFx.js.</summary>
    public readonly struct WeatherLook
    {
        /// <summary>The colour that lies over the sky, the light and the haze, and how much of it.</summary>
        public readonly Color Veil;
        public readonly float Strength, Haze, Light;

        private WeatherLook(Color veil, float strength, float haze, float light) { Veil = veil; Strength = strength; Haze = haze; Light = light; }

        public static readonly WeatherLook None = new WeatherLook(Color.white, 0, 1, 1);

        public static WeatherLook Of(string weather) => weather switch
        {
            Weather.Sun => new WeatherLook(new Color(1, 0.64f, 0.17f), 0.16f, 0.9f, 1.22f),
            Weather.Rain => new WeatherLook(new Color(0.064f, 0.11f, 0.24f), 0.42f, 1.55f, 0.62f),
            Weather.Sand => new WeatherLook(new Color(0.6f, 0.34f, 0.11f), 0.5f, 1.85f, 0.85f),
            Weather.Snow => new WeatherLook(new Color(0.75f, 0.85f, 1), 0.4f, 1.6f, 0.9f),
            _ => None,
        };
    }

    /// <summary>Rain, snow or blowing sand round whoever looks.</summary>
    public sealed class WeatherView
    {
        private static readonly Vector3 Space = new Vector3(26, 14, 26); // metres round the camera
        private readonly ParticleSystem falling;
        private readonly Vector3 way;

        public WeatherView(string weather, GameAssets assets, Transform parent)
        {
            if (weather != Weather.Rain && weather != Weather.Snow && weather != Weather.Sand) return;
            bool rain = weather == Weather.Rain;
            bool snow = weather == Weather.Snow;
            way = rain ? new Vector3(-1.6f, -24, 0.6f) : snow ? new Vector3(-0.5f, -1.5f, 0.2f) : new Vector3(-11, -0.4f, 3.5f);
            float life = rain ? 0.6f : snow ? 7 : 2.4f;
            int most = rain ? 2600 : 2400;
            falling = Air.Particles(weather, assets, parent, Vector3.zero, most);
            var main = falling.main;
            main.startLifetime = life;
            main.startSpeed = 0;
            main.startSize = rain ? new ParticleSystem.MinMaxCurve(0.012f, 0.02f) : snow ? new ParticleSystem.MinMaxCurve(0.05f, 0.11f) : new ParticleSystem.MinMaxCurve(0.03f, 0.08f);
            main.startColor = rain ? new Color(0.3f, 0.42f, 0.62f, 0.35f) : snow ? new Color(0.5f, 0.52f, 0.55f, 0.9f) : new Color(0.4f, 0.27f, 0.13f, 0.5f);
            main.prewarm = true;
            Air.Rate(falling, most / life * 0.95f);
            var shape = falling.shape;
            shape.shapeType = ParticleSystemShapeType.Box;
            shape.scale = Space;
            var speed = falling.velocityOverLifetime;
            speed.enabled = true;
            speed.space = ParticleSystemSimulationSpace.World;
            speed.x = Between(way.x);
            speed.y = Between(way.y);
            speed.z = Between(way.z);
            if (!rain) Air.Drift(falling, snow ? 0.35f : 0.8f);
            if (rain)
            {
                var renderer = falling.GetComponent<ParticleSystemRenderer>();
                renderer.renderMode = ParticleSystemRenderMode.Stretch;
                renderer.velocityScale = 0.024f;
                renderer.lengthScale = 1;
            }
        }

        private static ParticleSystem.MinMaxCurve Between(float speed) => new ParticleSystem.MinMaxCurve(speed * 0.7f, speed * 1.3f);

        /// <summary>Keeps it round the camera (a little ahead, where it is going).</summary>
        public void Update(Transform camera)
        {
            if (falling == null) return;
            bool starts = !falling.gameObject.activeSelf;
            falling.transform.position = camera.position + camera.forward * 6 - way * (falling.main.startLifetime.constant * 0.5f);
            if (starts) Air.Begin(falling); // (only now: what falls already must fall here)
        }

        public void Close()
        {
            if (falling != null) Object.Destroy(falling.gameObject);
        }
    }
}
