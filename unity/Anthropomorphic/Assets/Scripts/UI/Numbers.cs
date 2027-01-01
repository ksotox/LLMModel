using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UIElements;

namespace Anthropomorphic.Game.UI
{
    /// <summary>Words that rise from a place in the world and fade: damage, healing, "Dodged!".</summary>
    public sealed class Numbers
    {
        private const float Life = 1.1f;

        private sealed class Word
        {
            public Label Label;
            public Vector3 At;
            public float T = Life;
            public string Kind;
        }

        private readonly VisualElement layer;
        private readonly List<Word> words = new List<Word>();

        public Numbers(VisualElement layer) => this.layer = layer;

        public void Pop(Vector3 at, string text, string kind)
        {
            var word = words.Find(w => w.T >= Life);
            if (word == null)
            {
                word = new Word { Label = new Label { pickingMode = PickingMode.Ignore } };
                word.Label.AddToClassList("pop");
                words.Add(word);
            }
            if (word.Label.parent != layer) layer.Add(word.Label);
            if (word.Kind != null) word.Label.RemoveFromClassList(word.Kind);
            word.Label.AddToClassList(word.Kind = $"pop-{kind}");
            word.Label.text = text;
            word.At = at + new Vector3(Random.Range(-0.2f, 0.2f), 0, Random.Range(-0.2f, 0.2f));
            word.T = 0;
        }

        public void Draw(Camera camera, float dt)
        {
            foreach (var w in words)
            {
                bool shown = w.T < Life && camera.WorldToViewportPoint(w.At).z > 0;
                w.T += dt;
                w.Label.EnableInClassList("hidden", !shown);
                if (!shown) continue;
                float k = Mathf.Clamp01(w.T / Life);
                var at = RuntimePanelUtils.CameraTransformWorldToPanel(layer.panel, w.At + Vector3.up * (0.7f * (1 - (1 - k) * (1 - k))), camera);
                float wide = w.Label.resolvedStyle.width;
                w.Label.style.translate = new Translate(at.x - (float.IsNaN(wide) ? 0 : wide / 2), at.y - 30);
                w.Label.style.opacity = Mathf.Clamp01((1 - k) * 2.5f);
                float size = 1 + 0.5f * Mathf.Max(0, 1 - w.T * 7);
                w.Label.style.scale = new Scale(new Vector3(size, size, 1));
            }
        }
    }
}
