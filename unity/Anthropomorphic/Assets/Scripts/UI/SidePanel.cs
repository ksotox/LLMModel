using System;
using UnityEngine.UIElements;

namespace Anthropomorphic.Game.UI
{
    /// <summary>A panel at the side of the picture, filled anew from rows of buttons, sliders and text whenever something changes.</summary>
    public sealed class SidePanel
    {
        private readonly VisualElement panel;
        private readonly ScrollView body;
        private readonly Label title, note;
        private VisualElement into;
        private TextField field; // the one being typed in

        public SidePanel(VisualElement root)
        {
            panel = root.Q("side");
            title = root.Q<Label>("sideTitle");
            note = root.Q<Label>("sideNote");
            body = root.Q<ScrollView>("sideBody");
            body.focusable = false;
            into = body;
            panel.RegisterCallback<PointerEnterEvent>(_ => Over = true);
            panel.RegisterCallback<PointerLeaveEvent>(_ => Over = false);
            Show(false);
        }

        /// <summary>The panel itself, for the Hud to open as a menu.</summary>
        public VisualElement Panel => panel;

        /// <summary>The mouse is on it, not on the world.</summary>
        public bool Over { get; private set; }

        /// <summary>A name is being typed: keys are letters.</summary>
        public bool Typing => field != null;

        /// <summary>You go on with something else: what was typed counts.</summary>
        public void StopTyping() => field?.Blur();

        public void Show(bool shown)
        {
            panel.EnableInClassList("hidden", !shown);
            if (shown) return;
            Over = false;
            body.Clear();
            field = null;
        }

        /// <summary>Empties it. Filled anew under the same name, it stays scrolled to where it was.</summary>
        public void Begin(string name)
        {
            var at = title.text == name ? body.scrollOffset : UnityEngine.Vector2.zero;
            title.text = name;
            body.Clear();
            body.schedule.Execute(() => body.scrollOffset = at); // (once what is in it has been laid out)
            into = body;
            field = null;
        }

        /// <summary>What is going on, or went wrong.</summary>
        public void Note(string text, bool wrong = false)
        {
            if (note.text != (text ?? "")) note.text = text ?? "";
            note.EnableInClassList("wrong", wrong);
        }

        /// <summary>What is added now stands side by side, until the next row or Column.</summary>
        public void Row()
        {
            into = new VisualElement();
            into.AddToClassList("options");
            body.Add(into);
        }

        public void Column() => into = body;

        public void Heading(string text) => Words(text, "side-heading");

        public void Text(string text) => Words(text, "side-text");

        public void Button(string text, Action act, bool chosen = false, bool usable = true)
        {
            var button = new Button(act) { text = text, focusable = false };
            button.AddToClassList("option");
            button.AddToClassList("small");
            button.EnableInClassList("chosen", chosen);
            button.SetEnabled(usable);
            into.Add(button);
        }

        /// <summary>A line of text with buttons at its end.</summary>
        public void Line(string text, params (string text, Action act, bool chosen)[] buttons)
        {
            Column();
            var line = new VisualElement();
            line.AddToClassList("line");
            var label = new Label(text);
            label.AddToClassList("side-label");
            line.Add(label);
            body.Add(line);
            into = new VisualElement();
            into.AddToClassList("side-keys");
            line.Add(into);
            foreach (var (name, act, chosen) in buttons) Button(name, act, chosen);
            Column();
        }

        /// <summary>`say`: its value in words.</summary>
        public void Slider(string text, float from, float to, float now, Func<float, string> say, Action<float> set)
        {
            Column();
            var line = new VisualElement();
            line.AddToClassList("line");
            var value = new Label(say(now));
            line.Add(new Label(text));
            line.Add(value);
            body.Add(line);
            var slider = new Slider(from, to) { value = now, focusable = false };
            slider.RegisterValueChangedCallback(e =>
            {
                value.text = say(e.newValue);
                set(e.newValue);
            });
            body.Add(slider);
        }

        /// <summary>Something to type in; `done` when Enter is pressed or you go on with something else.</summary>
        public void Field(string text, string now, int most, Action<string> done)
        {
            Column();
            var made = new TextField(text) { value = now, maxLength = most, isDelayed = true };
            made.RegisterCallback<FocusInEvent>(_ => field = made);
            made.RegisterCallback<FocusOutEvent>(_ => { if (field == made) field = null; });
            made.RegisterValueChangedCallback(e =>
            {
                done(e.newValue);
                made.Blur();
            });
            body.Add(made);
        }

        private void Words(string text, string look)
        {
            Column();
            var label = new Label(text);
            label.AddToClassList(look);
            body.Add(label);
        }
    }
}
