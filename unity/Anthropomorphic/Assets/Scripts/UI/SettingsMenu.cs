using System;
using Anthropomorphic.Game.Server;
using Anthropomorphic.Game.Settings;
using Anthropomorphic.Rules.Controls;
using UnityEngine;

namespace Anthropomorphic.Game.UI
{
    /// <summary>The settings, in the panel at the side: you see what each does to the picture behind it. Everything counts at once.</summary>
    public sealed class SettingsMenu
    {
        private readonly SidePanel panel;
        private readonly GameSettings settings;
        private readonly Action changed;
        private (string action, int slot)? waiting;
        private bool keys; // the page with the keys

        /// <summary>Who you can walk around as.</summary>
        public TrainerInfo[] Trainers = Array.Empty<TrainerInfo>();

        public SettingsMenu(SidePanel panel, GameSettings settings, Action changed)
        {
            this.panel = panel;
            this.settings = settings;
            this.changed = changed;
        }

        public bool Shown { get; private set; }

        /// <summary>"Check everything" was pressed.</summary>
        public event Action Check;

        /// <summary>A key is being chosen: the next one pressed is for that.</summary>
        public bool Waiting => waiting != null;

        public void Open()
        {
            Shown = true;
            keys = false;
            Fill();
        }

        /// <summary>It was closed: what was set is kept.</summary>
        public void Closed()
        {
            Shown = false;
            waiting = null;
            panel.Show(false);
            settings.Save();
        }

        /// <summary>While Waiting, every frame: the key that was pressed, if any.</summary>
        public void Take(string key)
        {
            if (key == null || !(waiting is { } w)) return;
            waiting = null;
            string wrong = null;
            if (key != "Escape" && !settings.Map.Bind(w.action, key, w.slot)) wrong = $"{KeyMap.NameOf(key)} has a use of its own: choose another key.";
            changed();
            Fill();
            if (wrong != null) panel.Note(wrong, true);
        }

        private void Fill()
        {
            if (keys) Keys();
            else Everything();
        }

        private void Set(Action act)
        {
            act();
            changed();
            Fill();
        }

        private void Everything()
        {
            panel.Begin("Settings");
            panel.Note("Everything you change counts at once. Esc closes.");
            panel.Heading("Picture");
            panel.Row();
            foreach (var p in GameSettings.Pictures) Option(p.Name, settings.Picture == p.Id, () => settings.Choose(p.Id));
            panel.Slider("Sharpness", 0.5f, 1, settings.Scale, v => $"{v * 100:0}%", v => Look(() => settings.Scale = Mathf.Round(v * 20) / 20));
            Options("Less sharp by itself when the PC can't keep up", new[] { "Off", "On" }, settings.Steady ? 1 : 0, i => settings.Steady = i == 1, false);
            panel.Slider("Grass", 0, 1, settings.Grass, v => v < 0.03f ? "None" : $"{v * 100:0}%", v => Look(() => settings.Grass = v < 0.03f ? 0 : Mathf.Round(v * 20) / 20));
            Options("Shadows", new[] { "None", "Near", "Far" }, settings.Shadows, i => settings.Shadows = i);
            Options("Detail of far things", new[] { "Low", "Middle", "High" }, settings.Detail, i => settings.Detail = i);
            Options("Smooth edges", new[] { "Off", "2×", "4×" }, settings.Edges / 2, i => settings.Edges = i == 0 ? 1 : i * 2);
            Options("Glow and soft shade", new[] { "Off", "On" }, settings.Glow ? 1 : 0, i => settings.Glow = i == 1);
            var limits = new[] { 0, 60, 120, 144 };
            Options("Frames", new[] { "In step with the screen", "As many as possible", "60", "120", "144" }, settings.InStep ? 0 : Mathf.Max(0, Array.IndexOf(limits, settings.MostFrames)) + 1, i =>
            {
                settings.InStep = i == 0;
                if (i > 0) settings.MostFrames = limits[i - 1];
            }, false);
            if (!Application.isEditor) Options("Window (F11)", new[] { "Whole screen", "Window" }, settings.Window ? 1 : 0, i =>
            {
                settings.Window = i == 1;
                PictureQuality.Fill(settings.Window);
            }, false);

            if (Trainers.Length > 0)
            {
                panel.Heading("Your trainer");
                panel.Row();
                foreach (var t in Trainers) panel.Button(t.Name, () => Set(() => settings.Trainer = t.Id), t.Id == settings.Trainer);
            }

            panel.Heading("Looking round");
            panel.Slider("Speed of looking", 0.2f, 3, settings.MouseSpeed, v => $"{v * 100:0}%", v => Tell(() => settings.MouseSpeed = v));
            panel.Slider("Width of the view", 45, 80, settings.View, v => $"{v:0}°", v => Tell(() => settings.View = Mathf.Round(v)));
            Options("Mouse up looks", new[] { "Up", "Down" }, settings.FlipUp ? 1 : 0, i => settings.FlipUp = i == 1, false);

            panel.Heading("Sound");
            panel.Slider("Loudness", 0, 1, settings.Volume, v => $"{v * 100:0}%", v => Tell(() => settings.Volume = v));

            panel.Heading("On the screen");
            Options("Names over your Pokémon", new[] { "Off", "On" }, settings.Names ? 1 : 0, i => settings.Names = i == 1, false);
            Options($"Frames a second ({settings.Map.Name("speed")})", new[] { "Off", "On" }, settings.Readout ? 1 : 0, i => settings.Readout = i == 1, false);

            panel.Heading("Keys");
            panel.Row();
            panel.Button("Change the keys…", () => Page(true));

            panel.Heading("Does everything work?");
            panel.Text("The game plays through all it has by itself, in five to eight minutes, and saves a page with pictures and errors. Esc stops it.");
            panel.Row();
            panel.Button("Check everything", () => Check?.Invoke());
        }

        private void Keys()
        {
            panel.Begin("Keys");
            panel.Note(waiting == null ? "Click a key, then press the new one. Each can have two." : "Press the new key. Esc leaves it as it was.");
            foreach (var (id, label, _) in KeyMap.Actions)
            {
                string action = id;
                var mine = settings.Map[id];
                var buttons = new (string, Action, bool)[KeyMap.Slots];
                for (int i = 0; i < buttons.Length; i++)
                {
                    int slot = i;
                    bool now = waiting == (action, slot);
                    buttons[i] = (now ? "…" : i < mine.Count ? KeyMap.NameOf(mine[i]) : "—", () => Choose(action, slot), now);
                }
                panel.Line(label, buttons);
            }
            panel.Text("Esc, F11 and the numbers stay as they are. A friend on this PC plays with the arrows, K, L and U I O P.");
            panel.Row();
            panel.Button("The usual keys", () => Set(() => settings.Map = new KeyMap()));
            panel.Button("Back", () => Page(false));
        }

        private void Page(bool ofKeys)
        {
            keys = ofKeys;
            waiting = null;
            Fill();
        }

        private void Choose(string action, int slot)
        {
            waiting = (action, slot);
            Fill();
        }

        private void Option(string text, bool chosen, Action set) => panel.Button(text, () => Set(() =>
        {
            set();
            settings.Settled = true;
        }), chosen);

        /// <summary>`picture`: it is about how the game looks, so the game leaves it alone from now on.</summary>
        private void Options(string label, string[] names, int now, Action<int> set, bool picture = true)
        {
            panel.Text(label);
            panel.Row();
            for (int i = 0; i < names.Length; i++)
            {
                int which = i;
                panel.Button(names[i], () => Set(() =>
                {
                    set(which);
                    settings.Settled |= picture;
                }), i == now);
            }
        }

        /// <summary>From a slider, which goes on being dragged: the panel isn't made anew.</summary>
        private void Look(Action set)
        {
            settings.Settled = true;
            Tell(set);
        }

        private void Tell(Action set)
        {
            set();
            changed();
        }
    }
}
