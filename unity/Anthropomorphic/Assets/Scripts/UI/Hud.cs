using System;
using Anthropomorphic.Rules.RealTime;
using UnityEngine;
using UnityEngine.UIElements;

namespace Anthropomorphic.Game.UI
{
    /// <summary>What is written over the picture (Assets/UI/Hud.uxml): connecting, loading, what to do with a Pokémon, its card, the battle and the frame readout.</summary>
    public sealed class Hud
    {
        private readonly VisualElement connect, loading, battle, moves, energy;
        private readonly VisualElement[] hp;
        private readonly Label[] names;
        private readonly Label problem, step, news, stamina, hint, readout;
        private readonly TextField address, key;
        private readonly Button play;
        private readonly VisualElement screen, wheel, ring, about, picture;
        private readonly Label who, aboutName, aboutText;
        private readonly Button[] choices = new Button[4];
        private Action[] acts = Array.Empty<Action>();
        private Label[] moveLabels = Array.Empty<Label>();

        /// <summary>Play was pressed, with this address and key.</summary>
        public event Action<string, string> Play;

        /// <summary>The wheel or the card was closed: the game can have the mouse back.</summary>
        public event Action Closed;

        /// <summary>Where the Pokémon's names go.</summary>
        public readonly VisualElement Names;

        /// <summary>The wheel or a card is open, and has the mouse.</summary>
        public bool MenuOpen { get; private set; }

        public Hud(VisualElement root)
        {
            screen = root.Q("screen");
            Names = root.Q("names");
            wheel = root.Q("wheel");
            ring = root.Q("ring");
            who = root.Q<Label>("who");
            for (int i = 0; i < choices.Length; i++)
            {
                int which = i;
                choices[i] = new Button(() => Choose(which)) { focusable = false };
                choices[i].AddToClassList("choice");
                choices[i].AddToClassList($"choice-{i}");
                ring.Add(choices[i]);
            }
            about = root.Q("about");
            picture = root.Q("aboutPicture");
            aboutName = root.Q<Label>("aboutName");
            aboutText = root.Q<Label>("aboutText");
            root.Q<Button>("aboutClose").clicked += Close;
            connect = root.Q("connect");
            loading = root.Q("loading");
            battle = root.Q("battle");
            moves = root.Q("moves");
            energy = root.Q("energy");
            hp = new[] { root.Q("hp0"), root.Q("hp1") };
            names = new[] { root.Q<Label>("name0"), root.Q<Label>("name1") };
            problem = root.Q<Label>("problem");
            step = root.Q<Label>("step");
            news = root.Q<Label>("news");
            stamina = root.Q<Label>("stamina");
            hint = root.Q<Label>("hint");
            readout = root.Q<Label>("readout");
            address = root.Q<TextField>("address");
            key = root.Q<TextField>("key");
            play = root.Q<Button>("play");
            play.clicked += () => Play?.Invoke(address.value, key.value);
            foreach (var part in new VisualElement[] { connect, loading, battle, wheel, about, stamina, hint, readout }) Show(part, false);
        }

        public void AskForServer(string savedAddress, string savedKey, string why)
        {
            address.value = savedAddress;
            key.value = savedKey;
            problem.text = why ?? "";
            Show(loading, false);
            Show(connect, true);
        }

        public void Loading(string what)
        {
            step.text = what;
            Show(connect, false);
            Show(loading, true);
        }

        public void Playing()
        {
            Show(connect, false);
            Show(loading, false);
        }

        /// <summary>Everything written over the picture, or none of it (for pictures of the game itself).</summary>
        public void All(bool shown) => Show(screen, shown);

        /// <summary>What to do with `name`: up to four choices, from the top clockwise. Picking one closes the wheel, then does it.</summary>
        public void Ask(string name, params (string text, Action act)[] what)
        {
            who.text = name;
            acts = Array.ConvertAll(what, w => w.act);
            for (int i = 0; i < choices.Length; i++)
            {
                Show(choices[i], i < what.Length);
                if (i < what.Length) choices[i].text = what[i].text;
            }
            Show(wheel, true);
            MenuOpen = true;
        }

        public void Choose(int which)
        {
            if (which >= acts.Length) return;
            var act = acts[which];
            Close();
            act();
        }

        /// <summary>A card, large. `of`: its picture, or null when there is none.</summary>
        public void Card(string name, string text, Texture2D of)
        {
            aboutName.text = name;
            aboutText.text = text;
            picture.style.backgroundImage = of;
            Show(picture, of != null);
            Show(about, true);
            MenuOpen = true;
        }

        public void Close()
        {
            if (!MenuOpen) return;
            acts = Array.Empty<Action>();
            Show(wheel, false);
            Show(about, false);
            MenuOpen = false;
            Closed?.Invoke();
        }

        public void Hint(string text) => Write(hint, text);

        /// <summary>The breath left, shown only when it isn't full.</summary>
        public void Stamina(double left) => Write(stamina, left > 99.5 ? null : $"Stamina {left:0}%");

        public void Readout(string text) => Write(readout, text);

        public void Battle(RealtimeBattle fight, string said)
        {
            Show(battle, fight != null);
            if (fight == null)
            {
                moves.Clear();
                moveLabels = Array.Empty<Label>();
                return;
            }
            for (int i = 0; i < 2; i++)
            {
                var f = fight.Fighters[i];
                double share = Math.Max(0, f.Hp / f.MaxHp);
                names[i].text = $"{f.Name}  {Math.Max(0, Math.Ceiling(f.Hp)):0}/{f.MaxHp:0}";
                hp[i].style.width = Length.Percent((float)share * 100);
                hp[i].EnableInClassList("low", share < 0.25);
            }
            var yours = fight.Fighters[0];
            energy.style.width = Length.Percent((float)(yours.Energy / RealtimeBattle.EnergyMax) * 100);
            if (moveLabels.Length != yours.Moves.Length) MakeMoves(yours);
            for (int i = 0; i < moveLabels.Length; i++) moveLabels[i].EnableInClassList("resting", yours.Cooldowns[i] > 0 || yours.Energy < yours.Moves[i].Energy);
            Write(news, said);
        }

        private void MakeMoves(RealtimeFighter yours)
        {
            moves.Clear();
            moveLabels = new Label[yours.Moves.Length];
            for (int i = 0; i < moveLabels.Length; i++)
            {
                moveLabels[i] = new Label($"{i + 1}  {yours.Moves[i].Name}") { pickingMode = PickingMode.Ignore };
                moveLabels[i].AddToClassList("move");
                moves.Add(moveLabels[i]);
            }
        }

        private static void Write(Label label, string text)
        {
            Show(label, !string.IsNullOrEmpty(text));
            if (label.text != text) label.text = text ?? "";
        }

        private static void Show(VisualElement part, bool shown) => part.EnableInClassList("hidden", !shown);
    }
}
