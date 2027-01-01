using System;
using Anthropomorphic.Game.Battle;
using UnityEngine;
using UnityEngine.UIElements;

namespace Anthropomorphic.Game.UI
{
    /// <summary>Both Pokémon's HP and energy, the moves and what just happened.</summary>
    public sealed class BattlePanel
    {
        /// <summary>A move in the row: what is written on it now, so nothing is written twice.</summary>
        private sealed class Row
        {
            private readonly VisualElement holder;
            private readonly Action<int> picked;
            private BattleBoard.Move[] shown;
            private Button[] buttons = Array.Empty<Button>();
            private VisualElement[] rests = Array.Empty<VisualElement>();

            public Row(VisualElement holder, Action<int> picked)
            {
                this.holder = holder;
                this.picked = picked;
            }

            public void Write(BattleBoard.Move[] moves)
            {
                if (shown != moves) Make(moves);
                for (int i = 0; i < moves.Length; i++)
                {
                    buttons[i].EnableInClassList("resting", !moves[i].Ready);
                    rests[i].style.width = Length.Percent(Mathf.Clamp01(moves[i].Rest) * 100);
                }
            }

            private void Make(BattleBoard.Move[] moves)
            {
                shown = moves;
                holder.Clear();
                buttons = new Button[moves.Length];
                rests = new VisualElement[moves.Length];
                for (int i = 0; i < moves.Length; i++)
                {
                    int which = i;
                    var button = buttons[i] = new Button(() => picked(which)) { focusable = false };
                    button.AddToClassList("move");
                    button.style.borderLeftColor = Effects.Of(moves[i].Type).gamma;
                    Add(button, "move-name", $"{moves[i].Key}  {moves[i].Name}");
                    Add(button, "move-info", moves[i].Info);
                    rests[i] = new VisualElement { pickingMode = PickingMode.Ignore };
                    rests[i].AddToClassList("move-rest");
                    button.Add(rests[i]);
                    holder.Add(button);
                }
            }

            private static void Add(VisualElement to, string style, string text)
            {
                var label = new Label(text) { pickingMode = PickingMode.Ignore };
                label.AddToClassList(style);
                to.Add(label);
            }
        }

        private readonly VisualElement panel;
        private readonly Label[] names = new Label[2], notes = new Label[2], numbers = new Label[2];
        private readonly VisualElement[] hp = new VisualElement[2], energy = new VisualElement[2];
        private readonly Label news, clock;
        private readonly Row moves, theirs;

        public BattlePanel(VisualElement root, Action<int> picked)
        {
            panel = root.Q("battle");
            for (int i = 0; i < 2; i++)
            {
                names[i] = root.Q<Label>($"name{i}");
                notes[i] = root.Q<Label>($"note{i}");
                numbers[i] = root.Q<Label>($"numbers{i}");
                hp[i] = root.Q($"hp{i}");
                energy[i] = root.Q($"energy{i}");
            }
            news = root.Q<Label>("news");
            clock = root.Q<Label>("clock");
            moves = new Row(root.Q("moves"), picked);
            theirs = new Row(root.Q("theirs"), _ => { });
        }

        /// <summary>Null: no battle.</summary>
        public void Write(BattleBoard board)
        {
            panel.EnableInClassList("hidden", board == null);
            if (board == null) return;
            for (int i = 0; i < 2; i++)
            {
                var side = board.Sides[i];
                float share = (float)Math.Max(0, side.Hp / side.MaxHp);
                Put(names[i], side.Name);
                Put(notes[i], side.Note);
                Put(numbers[i], $"{Math.Ceiling(side.Hp):0}/{side.MaxHp:0} HP{(side.EnergyText == null ? "" : $" · {side.EnergyText}")}");
                hp[i].style.width = Length.Percent(share * 100);
                hp[i].EnableInClassList("half", share < 0.5f);
                hp[i].EnableInClassList("low", share < 0.2f);
                energy[i].style.width = Length.Percent((float)side.Energy * 100);
            }
            Put(news, board.News);
            Put(clock, board.Clock);
            news.EnableInClassList("hidden", string.IsNullOrEmpty(board.News));
            moves.Write(board.Moves);
            theirs.Write(board.Theirs);
        }

        private static void Put(Label label, string text)
        {
            if (label.text != text) label.text = text ?? "";
        }
    }
}
