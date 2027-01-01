using System;
using Anthropomorphic.Rules;
using Anthropomorphic.Rules.RealTime;
using UnityEngine;

namespace Anthropomorphic.Game.Battle
{
    /// <summary>What a battle should be like, as last chosen.</summary>
    [Serializable]
    public sealed class BattleChoice
    {
        private const string Setting = "battle";
        public static readonly (string id, string name, string about)[] Arenas =
        {
            ("meadow", "Plaza", "The plaza in the middle of the Sanctuary."),
            ("night", "Night Stadium", "A packed stadium at night, under a ring of floodlights."),
            ("floating", "Floating Stadium", "A platform on a pillar over a deep pit. In real time, don't get pushed off."),
            ("reef", "The Reef", "Under the sea: kelp forests, light shafts, a sunken ship and manta rays. Always clear water."),
            ("beach", "Tropical Beach", "Pale sand in a turquoise sea, under swaying palms. At the time of day you chose (T)."),
            ("league", "League Stadium", "A stone coliseum. In real time the field closes in."),
        };
        public static readonly (string id, string name, string about)[] Weathers =
        {
            (Weather.Clear, "Clear", "The weather changes nothing."),
            (Weather.Sun, "Sunny", "Fire attacks deal 50% more damage, Water attacks half."),
            (Weather.Rain, "Rain", "Water attacks deal 50% more damage, Fire attacks half."),
            (Weather.Sand, "Sandstorm", "Wears down everyone who isn't Fighting or Metal type, but never takes the last 10 HP."),
            (Weather.Snow, "Snow", "Water-type Pokémon take 10 less damage."),
        };
        public static readonly (string id, string name, string about)[] Styles =
        {
            ("realtime", "Real-time", "Move, dodge and attack at the same time."),
            ("turns", "Turn-based", "Take turns choosing a move, as on the cards."),
        };
        public static readonly (string id, string name, string about)[] Levels = { ("easy", "Easy", null), ("normal", "Normal", null), ("hard", "Hard", null) };
        public static readonly (string id, string name, string about)[] Sides =
        {
            ("computer", "Computer", null),
            ("player", "A friend", "On this PC. You: your usual keys, and 1–4. Your friend: arrows, K jump, L dodge, U I O P; or a gamepad."),
        };

        public string Arena = "meadow", Sky = Weather.Clear, Style = "realtime", Level = "normal", Against = "computer";

        /// <summary>For this battle: the game's own arena it is fought in, which an arena someone made builds on, and what stands in the way there.</summary>
        [NonSerialized] public string Base = "meadow";
        [NonSerialized] public Obstacle[] Obstacles = Array.Empty<Obstacle>();

        /// <summary>The weather it is fought in: there is none under the sea.</summary>
        public string Falls => Arena == "reef" ? Weather.Clear : Sky;

        public bool RealTime => Style == "realtime";

        public bool TwoPlayers => Against == "player";

        public static BattleChoice Saved()
        {
            var saved = new BattleChoice();
            JsonUtility.FromJsonOverwrite(PlayerPrefs.GetString(Setting, "{}"), saved);
            return saved;
        }

        public void Save() => PlayerPrefs.SetString(Setting, JsonUtility.ToJson(this));
    }
}
