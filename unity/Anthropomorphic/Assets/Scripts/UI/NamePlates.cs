using System.Collections.Generic;
using System.Linq;
using Anthropomorphic.Game.Creatures;
using Anthropomorphic.Rules;
using UnityEngine;
using UnityEngine.UIElements;

namespace Anthropomorphic.Game.UI
{
    /// <summary>The names over the Pokémon near you.</summary>
    public sealed class NamePlates
    {
        private const float Range = 14, FadeOver = 5; // metres
        private readonly VisualElement layer;
        private readonly Dictionary<Resident, Label> plates = new Dictionary<Resident, Label>();

        public NamePlates(VisualElement layer)
        {
            this.layer = layer;
            layer.Clear();
        }

        /// <summary>`from`: where the trainer is. Nothing is written when `shown` is false.</summary>
        public void Draw(IReadOnlyList<Resident> residents, Vector3 from, Camera camera, bool shown)
        {
            foreach (var (r, plate) in plates) if (!shown || r.Away || !residents.Contains(r)) plate.AddToClassList("hidden");
            if (!shown) return;
            foreach (var r in residents)
            {
                var head = r.At + Vector3.up * (r.Height + 0.35f);
                float away = Mathf.Max(0, Vector2.Distance(new Vector2(r.At.x, r.At.z), new Vector2(from.x, from.z)) - (float)r.Creature.Plan.Radius) + Mathf.Max(0, Mathf.Abs(r.At.y + r.Height / 2 - from.y) - r.Height / 2 - 3);
                bool near = !r.Away && away < Range && camera.WorldToViewportPoint(head).z > 0;
                if (!plates.TryGetValue(r, out var plate))
                {
                    if (!near) continue;
                    plates[r] = plate = new Label(r.Card.Name) { pickingMode = PickingMode.Ignore };
                    plate.AddToClassList("plate");
                    layer.Add(plate);
                }
                plate.EnableInClassList("hidden", !near);
                if (!near) continue;
                var at = RuntimePanelUtils.CameraTransformWorldToPanel(layer.panel, head, camera);
                float wide = plate.resolvedStyle.width;
                plate.style.translate = new Translate(at.x - (float.IsNaN(wide) ? 0 : wide / 2), at.y - 26);
                plate.style.opacity = Mathf.Clamp01((Range - away) / FadeOver);
                plate.EnableInClassList("following", r.Creature.State == CreatureState.Follow);
            }
        }
    }
}
