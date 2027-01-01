using System;
using System.Linq;
using Anthropomorphic.Rules.Controls;
using UnityEngine;

namespace Anthropomorphic.Game.Settings
{
    /// <summary>What the player set, kept on this PC. How it looks is carried out by PictureQuality.</summary>
    [Serializable]
    public sealed class GameSettings
    {
        private const string Setting = "settings";

        /// <summary>Sharpness, grass and the rest at once.</summary>
        public static readonly (string Id, string Name, float Scale, float Grass, int Shadows, int Detail, int Edges, bool Glow)[] Pictures =
        {
            ("high", "High", 1, 1, 2, 2, 4, true),
            ("balanced", "Balanced", 0.85f, 0.65f, 1, 1, 2, true),
            ("fast", "Fast", 0.7f, 0.35f, 1, 0, 1, false),
        };

        /// <summary>The picture: how finely it is drawn (a share of the screen's own points), how thick the grass is, shadows (0 none, 1 near, 2 far),
        /// how far off things keep their detail (0 to 2), smooth edges (1, 2 or 4 samples), glow and soft shade.</summary>
        public float Scale = 1, Grass = 1;
        public int Shadows = 2, Detail = 2, Edges = 4;
        public bool Glow = true;

        /// <summary>A little less sharp by itself while the graphics card can't keep up (AutoSharpness).</summary>
        public bool Steady = true;

        /// <summary>Frames in step with the screen; else at most this many a second (0: as many as there are).</summary>
        public bool InStep = true;
        public int MostFrames;
        public bool Window;

        /// <summary>The picture was chosen by the player, or found to run well: leave it.</summary>
        public bool Settled;

        public float MouseSpeed = 1, View = 55, Volume = 0.7f;
        public bool FlipUp, Names = true, Readout;
        public string Keys = "";

        /// <summary>Who you walk around as: a trainer's id.</summary>
        public string Trainer = "builtin-iris";

        [NonSerialized] public KeyMap Map = new KeyMap();

        /// <summary>Which of Pictures this is, or null when it is the player's own mix.</summary>
        public string Picture => Pictures.Where(p => p.Scale == Scale && p.Grass == Grass && p.Shadows == Shadows && p.Detail == Detail && p.Edges == Edges && p.Glow == Glow).Select(p => p.Id).FirstOrDefault();

        /// <summary>Its name, for people.</summary>
        public string PictureName => Pictures.Where(p => p.Id == Picture).Select(p => p.Name).FirstOrDefault() ?? "Your own mix";

        public void Choose(string picture)
        {
            var p = Pictures.First(x => x.Id == picture);
            (Scale, Grass, Shadows, Detail, Edges, Glow) = (p.Scale, p.Grass, p.Shadows, p.Detail, p.Edges, p.Glow);
        }

        /// <summary>One step easier for the PC; false when there is none.</summary>
        public bool Easier()
        {
            int next = Array.FindIndex(Pictures, p => p.Id == Picture) + 1;
            if (next <= 0 || next >= Pictures.Length) return false;
            Choose(Pictures[next].Id);
            return true;
        }

        public static GameSettings Saved()
        {
            var saved = new GameSettings();
            try { JsonUtility.FromJsonOverwrite(PlayerPrefs.GetString(Setting, "{}"), saved); }
            catch (ArgumentException) { saved = new GameSettings(); } // (broken text)
            saved.Scale = Mathf.Clamp(saved.Scale, 0.5f, 1);
            saved.Grass = Mathf.Clamp01(saved.Grass);
            saved.MouseSpeed = Mathf.Clamp(saved.MouseSpeed, 0.2f, 3);
            saved.View = Mathf.Clamp(saved.View, 45, 80);
            saved.Volume = Mathf.Clamp01(saved.Volume);
            saved.Edges = saved.Edges >= 4 ? 4 : saved.Edges >= 2 ? 2 : 1;
            saved.Map = new KeyMap(saved.Keys);
            return saved;
        }

        public void Save()
        {
            Keys = Map.Write();
            PlayerPrefs.SetString(Setting, JsonUtility.ToJson(this));
            PlayerPrefs.Save();
        }
    }
}
