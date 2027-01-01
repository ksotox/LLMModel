using System;
using Anthropomorphic.Game.World;
using UnityEngine;

namespace Anthropomorphic.Game.Player
{
    /// <summary>
    /// The paraglider: an arched wing of cells in two colours, its lines and its two brakes. It fills when it opens, leans into turns (the web game's leans out of them)
    /// and folds on landing. The reference: public/js/sanctuary/paraglider.js. Its origin is the harness.
    /// </summary>
    public sealed class WingView
    {
        private const int Cells = 22;
        private const float Span = 7.2f, Deep = 2.1f, Above = 5.4f, Curve = 4.6f;
        private const float HandleSide = 0.3f, HandleHeight = 0.72f, HandleForward = 0.06f, Pull = 0.38f;
        private readonly Transform root, holder, cloth, lines;
        private readonly Transform[] handles = new Transform[2], brakes = new Transform[2]; // left, right
        private readonly Vector3[] tips = new Vector3[2];
        private float open, lean, clock;

        public WingView(GameAssets assets, Transform parent)
        {
            root = new GameObject("Paraglider").transform;
            root.SetParent(parent, false);
            holder = Empty("Holder", root);
            cloth = Empty("Cloth", holder);
            for (int colour = 0; colour < 2; colour++)
            {
                var cells = new ShapeBuilder();
                for (int c = colour; c < Cells; c += 2)
                {
                    int cell = c;
                    cells.Sheet((u, v) => Surface((cell + u) / Cells, v, Mathf.Sin(u * Mathf.PI) * 0.05f), 3, 8, Vector2.one, true);
                }
                SkiLiftView.Put(cloth, cells.Build("Cells"), SkiLiftView.Tinted(assets, colour == 0 ? new Color(0.95f, 0.17f, 0.008f) : new Color(0.98f, 0.73f, 0.06f), 0.2f), Vector3.zero, Quaternion.identity);
            }
            var dark = SkiLiftView.Tinted(assets, new Color(0.02f, 0.02f, 0.025f), 0.3f);
            var strings = new ShapeBuilder();
            for (int i = 1; i < Cells * 2; i += 4)
                foreach (float v in new[] { 1 / 6f, 5 / 6f })
                {
                    float u = i / (Cells * 2f);
                    String(strings, Surface(u, v, 0) + Vector3.up * Above, Axes.Point(u < 0.5f ? -0.25 : 0.25, 0.9, 0));
                }
            lines = SkiLiftView.Put(root, strings.Build("Lines"), dark, Vector3.zero, Quaternion.identity);
            var handle = new ShapeBuilder().Round(new[] { Vector3.left * 0.065f, Vector3.right * 0.065f }, new[] { 0.028f, 0.028f }, 10).Build("Handle");
            var brake = new ShapeBuilder();
            String(brake, Vector3.zero, Vector3.forward);
            var line = brake.Build("Brake");
            for (int i = 0; i < 2; i++)
            {
                handles[i] = SkiLiftView.Put(root, handle, dark, Vector3.zero, Quaternion.identity);
                brakes[i] = SkiLiftView.Put(root, line, dark, Vector3.zero, Quaternion.identity);
                tips[i] = Surface(i == 0 ? 1 - 1.5f / Cells : 1.5f / Cells, 1, 0);
            }
            root.gameObject.SetActive(false);
        }

        private static Transform Empty(string name, Transform parent)
        {
            var made = new GameObject(name).transform;
            made.SetParent(parent, false);
            return made;
        }

        private static void String(ShapeBuilder shape, Vector3 from, Vector3 to) => shape.Round(new[] { from, to }, new[] { 0.007f, 0.007f }, 3, false);

        /// <summary>A place on the wing: `u` from the right tip to the left one, `v` from its front to its back.</summary>
        private static Vector3 Surface(float u, float v, float billow)
        {
            float angle = (u - 0.5f) * Span / Curve;
            float far = Curve + Mathf.Sin(v * Mathf.PI) * 0.22f * (1 - v * 0.4f) + billow;
            return Axes.Point(Mathf.Sin(angle) * far, Mathf.Cos(angle) * far - Curve, (0.4f - v) * Deep * (1 - Mathf.Abs(u - 0.5f) * 0.6f));
        }

        /// <summary>Where the pilot's hands go, or null when it is packed away.</summary>
        public (Vector3 left, Vector3 right)? Hands => root.gameObject.activeSelf ? (handles[0].position, handles[1].position) : ((Vector3, Vector3)?)null;

        /// <summary>`bank`: −1 to 1, right. `speed`: metres a second.</summary>
        public void Update(Vector3 harness, Quaternion facing, bool flies, float bank, float speed, float dt)
        {
            clock += dt;
            open += ((flies ? 1 : 0) - open) * Mathf.Min(1, dt * (flies ? 2.2f : 4));
            if (root.gameObject.activeSelf != open > 0.02f) root.gameObject.SetActive(open > 0.02f);
            if (open <= 0.02f) return;
            lean += (bank * 0.5f - lean) * Mathf.Min(1, dt * 3);
            root.SetPositionAndRotation(harness, facing * Axes.AboutZ(lean));
            holder.localPosition = Vector3.up * (Above * (0.35f + open * 0.65f));
            holder.localRotation = Axes.AboutX(-0.06 - (speed - 9) * 0.01 + Math.Sin(clock * 1.3) * 0.015);
            cloth.localScale = new Vector3(0.25f + open * 0.75f, 0.4f + open * 0.6f, 1);
            cloth.localPosition = Vector3.up * (Mathf.Sin(clock * 2.1f) * 0.04f);
            lines.localScale = new Vector3(0.25f + open * 0.75f, 0.35f + open * 0.65f, 1);
            for (int i = 0; i < 2; i++)
            {
                float turn = Mathf.Max(0, i == 0 ? -bank : bank); // (the inside brake comes down in a turn)
                handles[i].localPosition = Axes.Point(i == 0 ? HandleSide : -HandleSide, HandleHeight - turn * Pull, HandleForward);
                var from = handles[i].localPosition + Vector3.up * 0.04f;
                var line = root.InverseTransformPoint(cloth.TransformPoint(tips[i])) - from;
                brakes[i].localPosition = from;
                brakes[i].localRotation = Quaternion.LookRotation(line);
                brakes[i].localScale = new Vector3(1, 1, line.magnitude);
            }
        }
    }
}
