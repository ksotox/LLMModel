using UnityEngine;

namespace Anthropomorphic.Editor
{
    /// <summary>
    /// The day's sky as it is at sunset: a low sun where the day's stood, warm light near it, blue above, and the day's own clouds lit from
    /// that side. (The sunset photograph the web game takes its light from shows houses, so it can't be looked at.)
    /// </summary>
    public static class EveningSky
    {
        private const float SunHeight = 7; // degrees

        public static Vector3 Sun(Vector3 daySun)
        {
            var flat = new Vector3(daySun.x, 0, daySun.z).normalized * Mathf.Cos(SunHeight * Mathf.Deg2Rad);
            return new Vector3(flat.x, Mathf.Sin(SunHeight * Mathf.Deg2Rad), flat.z);
        }

        /// <summary>The evening's colour this way. `day`: the day's there; `sun`: towards the evening's.</summary>
        public static Color At(Vector3 way, Color day, Vector3 sun)
        {
            float up = Mathf.Abs(way.y); // (below the horizon the photograph is a lake: it mirrors)
            float level = Mathf.Sqrt(Mathf.Max(1e-5f, way.x * way.x + way.z * way.z));
            float side = (way.x * sun.x + way.z * sun.z) / level / Mathf.Cos(SunHeight * Mathf.Deg2Rad); // 1 towards the sun, -1 away
            float warm = Mathf.Pow(Mathf.Clamp01(side * 0.5f + 0.5f), 1.6f);

            var low = Color.Lerp(new Color(0.42f, 0.34f, 0.47f), new Color(1.35f, 0.62f, 0.27f), warm);
            var middle = Color.Lerp(new Color(0.30f, 0.30f, 0.50f), new Color(0.78f, 0.50f, 0.42f), warm);
            var top = new Color(0.13f, 0.19f, 0.40f);
            var sky = up < 0.22f ? Color.Lerp(low, middle, Mathf.SmoothStep(0, 1, up / 0.22f)) : Color.Lerp(middle, top, Mathf.SmoothStep(0, 1, (up - 0.22f) / 0.6f));

            // Clouds are where the day's sky isn't blue. (The day's sun itself is no cloud.)
            float most = Mathf.Max(day.r, day.g, day.b);
            float cloud = Mathf.SmoothStep(0, 1, (day.r / Mathf.Max(day.b, 1e-4f) - 0.58f) / 0.32f) * Mathf.Clamp01((40 - most) / 25) * Mathf.SmoothStep(0, 1, up / 0.1f);
            float lit = Mathf.Clamp01(most / 1.1f);
            var shade = Color.Lerp(new Color(0.24f, 0.21f, 0.33f), new Color(0.50f, 0.30f, 0.32f), warm);
            var bright = Color.Lerp(new Color(0.62f, 0.42f, 0.50f), new Color(1.5f, 0.78f, 0.46f), warm);
            sky = Color.Lerp(sky, Color.Lerp(shade, bright, lit * lit), cloud * 0.85f);

            float near = Mathf.Clamp01(Vector3.Dot(way, sun));
            sky += new Color(1.5f, 0.62f, 0.2f) * (Mathf.Pow(near, 40) * 0.7f) + new Color(3, 1.5f, 0.6f) * (Mathf.Pow(near, 900) * 1.5f);
            if (near > 0.99985f) sky = new Color(60, 32, 13);
            sky.a = 1;
            return sky;
        }
    }
}
