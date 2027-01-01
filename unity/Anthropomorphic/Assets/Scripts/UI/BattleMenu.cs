using System;
using System.Collections.Generic;
using Anthropomorphic.Game.Battle;
using UnityEngine.UIElements;

namespace Anthropomorphic.Game.UI
{
    /// <summary>Choosing a battle: against whom, where, in what weather and how. Also the question after one.</summary>
    public sealed class BattleMenu
    {
        private readonly Hud hud;
        private readonly VisualElement panel, rows, result, answers;
        private readonly Label title, about, outcome;
        private readonly Button start;
        private Action<int?> begin;
        private int? rival;

        public BattleMenu(VisualElement root, Hud hud)
        {
            this.hud = hud;
            panel = root.Q("battleMenu");
            rows = root.Q("battleRows");
            title = root.Q<Label>("battleTitle");
            about = root.Q<Label>("battleAbout");
            start = root.Q<Button>("battleStart");
            start.clicked += Start;
            root.Q<Button>("battleCancel").clicked += hud.Close;
            result = root.Q("result");
            outcome = root.Q<Label>("outcome");
            answers = root.Q("answers");
        }

        /// <summary>`others`: who can be fought. `go`: with the chosen one's place in that list, or null for anyone.</summary>
        public void Open(string yours, IReadOnlyList<string> others, int? against, BattleChoice choice, IEnumerable<(string id, string name, string about)> arenas, Action<int?> go)
        {
            begin = go;
            rival = against;
            title.text = $"{yours} battles…";
            rows.Clear();
            var who = Row("Against");
            var names = new ScrollView(ScrollViewMode.Vertical);
            names.AddToClassList("rivals");
            names.contentContainer.AddToClassList("options");
            who.Add(names);
            var all = new List<Button>();
            for (int i = -1; i < others.Count; i++)
            {
                int? which = i < 0 ? (int?)null : i;
                var button = Option(i < 0 ? "Anyone" : others[i], which == rival);
                button.clicked += () =>
                {
                    rival = which;
                    Mark(all, button);
                };
                all.Add(button);
                names.Add(button);
            }
            void Pick(string label, IEnumerable<(string id, string name, string about)> from, Func<string> now, Action<string> set)
            {
                var options = new VisualElement();
                options.AddToClassList("options");
                Row(label).Add(options);
                var buttons = new List<Button>();
                foreach (var (id, name, says) in from)
                {
                    var button = Option(name, id == now());
                    button.clicked += () =>
                    {
                        set(id);
                        Mark(buttons, button);
                        about.text = says ?? "";
                    };
                    buttons.Add(button);
                    options.Add(button);
                }
            }
            Pick("Where", arenas, () => choice.Arena, v => choice.Arena = v);
            Pick("Weather", BattleChoice.Weathers, () => choice.Sky, v => choice.Sky = v);
            Pick("How", BattleChoice.Styles, () => choice.Style, v => choice.Style = v);
            Pick("Played by", BattleChoice.Sides, () => choice.Against, v => choice.Against = v);
            Pick("Level", BattleChoice.Levels, () => choice.Level, v => choice.Level = v);
            about.text = "";
            hud.Open(panel);
            Focus(start);
        }

        /// <summary>A question, and what can be done. Picking an answer closes it, then does it.</summary>
        public void Ask(string text, params (string text, Action act)[] what) => Ask(text, null, what);

        /// <summary>The same with a list to pick from above the answers.</summary>
        public void Ask(string text, IEnumerable<(string text, Action act)> list, params (string text, Action act)[] what)
        {
            outcome.text = text;
            answers.Clear();
            if (list != null)
            {
                var names = new ScrollView(ScrollViewMode.Vertical);
                names.AddToClassList("rivals");
                names.contentContainer.AddToClassList("options");
                foreach (var (label, act) in list)
                {
                    var button = Option(label, false);
                    button.clicked += () =>
                    {
                        hud.Close();
                        act();
                    };
                    names.Add(button);
                }
                answers.Add(names);
            }
            int first = answers.childCount;
            foreach (var (label, act) in what)
            {
                var button = new Button(() =>
                {
                    hud.Close();
                    act();
                }) { text = label };
                button.AddToClassList("play");
                if (answers.childCount > first) button.AddToClassList("second");
                answers.Add(button);
            }
            hud.Open(result);
            Focus(answers[first]);
        }

        /// <summary>Enter presses it. (A part that was hidden can only be chosen once it has been laid out.)</summary>
        private static void Focus(VisualElement button) => button.schedule.Execute(button.Focus);

        private void Start()
        {
            hud.Close();
            begin?.Invoke(rival);
        }

        private VisualElement Row(string label)
        {
            var row = new VisualElement();
            row.AddToClassList("row");
            var text = new Label(label);
            text.AddToClassList("row-label");
            row.Add(text);
            rows.Add(row);
            return row;
        }

        private static Button Option(string text, bool chosen)
        {
            var button = new Button { text = text, focusable = false };
            button.AddToClassList("option");
            button.EnableInClassList("chosen", chosen);
            return button;
        }

        private static void Mark(List<Button> all, Button chosen)
        {
            foreach (var b in all) b.EnableInClassList("chosen", b == chosen);
        }
    }
}
