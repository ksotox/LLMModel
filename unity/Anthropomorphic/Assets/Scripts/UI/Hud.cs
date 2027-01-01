using System;
using UnityEngine;
using UnityEngine.UIElements;

namespace Anthropomorphic.Game.UI
{
    /// <summary>What is written over the picture (Assets/UI/Hud.uxml): connecting, loading, what to do with a Pokémon, its card, and the frame readout. A battle has its own (BattlePanel, BattleMenu).</summary>
    public sealed class Hud
    {
        private readonly VisualElement connect, loading;
        private readonly Label problem, step, stamina, hint, readout;
        private readonly TextField address, key;
        private readonly Button play;
        private readonly VisualElement screen, wheel, ring, about, picture;
        private readonly Label who, aboutName, aboutText;
        private readonly Button[] choices = new Button[5];
        private Action[] acts = Array.Empty<Action>();
        private VisualElement opened;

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
            problem = root.Q<Label>("problem");
            step = root.Q<Label>("step");
            stamina = root.Q<Label>("stamina");
            hint = root.Q<Label>("hint");
            readout = root.Q<Label>("readout");
            address = root.Q<TextField>("address");
            key = root.Q<TextField>("key");
            play = root.Q<Button>("play");
            play.clicked += () => Play?.Invoke(address.value, key.value);
            foreach (var part in new VisualElement[] { connect, loading, root.Q("battle"), root.Q("battleMenu"), root.Q("result"), wheel, about, stamina, hint, readout }) Show(part, false);
        }

        /// <summary>Shuts whatever is open without saying so.</summary>
        private void Shut()
        {
            if (opened != null) Show(opened, false);
            MenuOpen = false;
        }

        public void AskForServer(string savedAddress, string savedKey, string why)
        {
            address.value = savedAddress;
            key.value = savedKey;
            problem.text = why ?? "";
            Shut();
            Names.Clear();
            Hint(null);
            Stamina(100);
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

        /// <summary>What to do with `name`: up to five choices, from the top clockwise. Picking one closes the wheel, then does it.</summary>
        public void Ask(string name, params (string text, Action act)[] what)
        {
            who.text = name;
            acts = Array.ConvertAll(what, w => w.act);
            for (int i = 0; i < choices.Length; i++)
            {
                Show(choices[i], i < what.Length);
                if (i < what.Length) choices[i].text = what[i].text;
            }
            Open(wheel);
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
            Open(about);
        }

        /// <summary>Shows a menu instead of the one that is open, if any.</summary>
        public void Open(VisualElement menu)
        {
            if (opened != null) Show(opened, false);
            opened = menu;
            Show(menu, true);
            MenuOpen = true;
        }

        public void Close()
        {
            if (!MenuOpen) return;
            acts = Array.Empty<Action>();
            Show(opened, false);
            MenuOpen = false;
            Closed?.Invoke();
        }

        public void Hint(string text) => Write(hint, text);

        /// <summary>The breath left, shown only when it isn't full.</summary>
        public void Stamina(double left) => Write(stamina, left > 99.5 ? null : $"Stamina {left:0}%");

        public void Readout(string text) => Write(readout, text);

        private static void Write(Label label, string text)
        {
            Show(label, !string.IsNullOrEmpty(text));
            if (label.text != text) label.text = text ?? "";
        }

        private static void Show(VisualElement part, bool shown) => part.EnableInClassList("hidden", !shown);
    }
}
