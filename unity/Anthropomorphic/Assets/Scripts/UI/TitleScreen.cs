using System;
using UnityEngine.UIElements;

namespace Anthropomorphic.Game.UI
{
    /// <summary>The title, over the Sanctuary itself: the game's name, whose Pokémon these are, and where to go.</summary>
    public sealed class TitleScreen
    {
        private readonly Hud hud;
        private readonly VisualElement title, ways;
        private readonly Label whose;

        public TitleScreen(VisualElement root, Hud hud)
        {
            this.hud = hud;
            title = root.Q("title");
            whose = root.Q<Label>("titleWhose");
            ways = root.Q("titleWays");
            title.AddToClassList("hidden");
        }

        /// <summary>Picking a way closes the title, then goes there.</summary>
        public void Open(string about, params (string text, string about, Action act)[] what)
        {
            whose.text = about;
            ways.Clear();
            foreach (var (text, says, act) in what)
            {
                var button = new Button(() =>
                {
                    hud.Close();
                    act();
                });
                button.AddToClassList("way");
                var name = new Label(text) { pickingMode = PickingMode.Ignore };
                name.AddToClassList("way-name");
                button.Add(name);
                if (says != null)
                {
                    var more = new Label(says) { pickingMode = PickingMode.Ignore };
                    more.AddToClassList("way-about");
                    button.Add(more);
                }
                ways.Add(button);
            }
            hud.Open(title);
            var first = ways[0];
            first.schedule.Execute(first.Focus); // (Enter presses it; the arrows go on to the others)
        }
    }
}
