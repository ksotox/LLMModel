using System;
using System.Collections.Generic;
using System.Linq;

namespace Anthropomorphic.Rules.Controls
{
    /// <summary>
    /// Which keys do what, and changing that: one key, one action (the reference: public/js/game/settings.js). Keys go by the names Unity's
    /// Input System gives them ("W", "Space", "LeftShift"), kept as text so that this needs no Unity.
    /// </summary>
    public sealed class KeyMap
    {
        public const int Slots = 2; // a main key and a second one

        /// <summary>In the order the settings list them, each with its usual keys.</summary>
        public static readonly IReadOnlyList<(string Id, string Label, string[] Keys)> Actions = new[]
        {
            ("forward", "Forward", new[] { "W", "UpArrow" }),
            ("back", "Back", new[] { "S", "DownArrow" }),
            ("left", "Left", new[] { "A", "LeftArrow" }),
            ("right", "Right", new[] { "D", "RightArrow" }),
            ("jump", "Jump, glide, climb, swim up", new[] { "Space" }),
            ("run", "Run, fly faster, dodge in a battle", new[] { "LeftShift", "RightShift" }),
            ("down", "Dive, swim down", new[] { "LeftCtrl", "C" }),
            ("land", "Land", new[] { "X" }),
            ("act", "Meet a Pokémon, ride, get off", new[] { "E" }),
            ("battle", "Battle", new[] { "B" }),
            ("drop", "Sky drop", new[] { "G" }),
            ("time", "Day, evening, night", new[] { "T" }),
            ("sound", "Sound on, off", new[] { "M" }),
            ("edit", "Map editor", new[] { "F6" }),
            ("speed", "Speed readout", new[] { "F3" }),
            ("check", "Speed check", new[] { "F8" }),
        };

        private static readonly Dictionary<string, string> Spoken = new Dictionary<string, string>
        {
            ["LeftShift"] = "Shift", ["RightShift"] = "Right Shift", ["LeftCtrl"] = "Ctrl", ["RightCtrl"] = "Right Ctrl", ["LeftAlt"] = "Alt", ["RightAlt"] = "Right Alt",
            ["UpArrow"] = "↑", ["DownArrow"] = "↓", ["LeftArrow"] = "←", ["RightArrow"] = "→", ["CapsLock"] = "Caps Lock", ["Backquote"] = "`", ["Minus"] = "-", ["Equals"] = "=",
            ["LeftBracket"] = "[", ["RightBracket"] = "]", ["Semicolon"] = ";", ["Quote"] = "'", ["Comma"] = ",", ["Period"] = ".", ["Slash"] = "/", ["Backslash"] = "\\",
            ["PageUp"] = "Page Up", ["PageDown"] = "Page Down",
        };

        private readonly Dictionary<string, string[]> keys = new Dictionary<string, string[]>();

        /// <summary>`saved`: what Write gave, or nothing. What it doesn't name keeps its usual keys.</summary>
        public KeyMap(string saved = "")
        {
            foreach (var (id, _, usual) in Actions) keys[id] = usual.ToArray();
            foreach (string line in (saved ?? "").Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries))
            {
                int at = line.IndexOf('=');
                if (at < 0 || !keys.ContainsKey(line.Substring(0, at))) continue;
                keys[line.Substring(0, at)] = line.Substring(at + 1).Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries).Where(k => !Taken(k)).Take(Slots).ToArray();
            }
        }

        /// <summary>The keys of an action: none, one or two.</summary>
        public IReadOnlyList<string> this[string action] => keys[action];

        /// <summary>Keys with a use of their own that can't be given away: Esc, F11, and the numbers (travelling, attacks).</summary>
        public static bool Taken(string key) => key == "Escape" || key == "F11" || key.StartsWith("Digit", StringComparison.Ordinal);

        /// <summary>Gives a key to an action, and takes it from the one that had it. False when it can't be given.</summary>
        public bool Bind(string action, string key, int slot)
        {
            if (string.IsNullOrEmpty(key) || Taken(key)) return false;
            foreach (string id in keys.Keys.ToArray()) keys[id] = keys[id].Where(k => k != key).ToArray();
            var mine = keys[action].ToList();
            if (slot < mine.Count) mine[slot] = key;
            else mine.Add(key);
            keys[action] = mine.Take(Slots).ToArray();
            return true;
        }

        /// <summary>An action's main key, for people; "—" when it has none.</summary>
        public string Name(string action) => keys[action].Length == 0 ? "—" : NameOf(keys[action][0]);

        /// <summary>The four walking keys together: "WASD".</summary>
        public string Moves
        {
            get
            {
                var names = new[] { "forward", "left", "back", "right" }.Select(Name).ToArray();
                return string.Join(names.All(n => n.Length == 1) ? "" : " ", names);
            }
        }

        public static string NameOf(string key) => Spoken.TryGetValue(key, out string name) ? name : key.StartsWith("Numpad", StringComparison.Ordinal) ? "Num " + key.Substring(6) : key;

        public string Write() => string.Join(";", Actions.Select(a => $"{a.Id}={string.Join(",", keys[a.Id])}"));
    }
}
