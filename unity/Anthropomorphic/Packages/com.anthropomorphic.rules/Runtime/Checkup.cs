using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace Anthropomorphic.Rules
{
    /// <summary>What the game can tell about itself while it is checked from end to end: a picture that can't be right, and errors fit to be sent to someone.</summary>
    public static class Checkup
    {
        /// <summary>
        /// What is surely wrong with a picture, or null. `pixels`: red, green, blue, each 0 to 255, one after the other. Pink is what Unity draws
        /// where a material's shader is missing.
        /// </summary>
        public static string Wrong(IReadOnlyList<byte> pixels)
        {
            int n = pixels.Count / 3;
            if (n == 0) return "no picture";
            int pink = 0, dark = 0, white = 0;
            var seen = new HashSet<int>();
            for (int i = 0; i < n; i++)
            {
                int r = pixels[i * 3], g = pixels[i * 3 + 1], b = pixels[i * 3 + 2];
                if (r > 215 && b > 215 && g < 70) pink++;
                if (r + g + b < 18) dark++;
                if (r + g + b > 750) white++;
                seen.Add((r >> 4) << 8 | (g >> 4) << 4 | b >> 4);
            }
            if (pink > n * 0.002) return $"pink on {Share(pink, n)} of it: a shader is missing";
            if (dark > n * 0.9) return $"black on {Share(dark, n)} of it";
            if (white > n * 0.8) return $"white on {Share(white, n)} of it";
            return seen.Count < 12 ? "almost one colour: nothing seems to be there" : null;
        }

        private static string Share(int part, int all) => part * 100 < all ? "under 1%" : $"{Math.Round(part * 100.0 / all)}%";

        private static readonly Regex Key = new Regex(@"pdx_[\w-]+"), Home = new Regex(@"([A-Za-z]:[\\/]Users[\\/]|/home/|/Users/)[^\\/\r\n:*?""<>|]+", RegexOptions.IgnoreCase);

        /// <summary>An error's text without what is nobody's business: the key, and the name in the path of someone's folder.</summary>
        public static string Clean(string text) => Home.Replace(Key.Replace(text ?? "", "(key)"), "~");

        /// <summary>The first lines of a stack trace that are the game's own, at most `most`.</summary>
        public static string Own(string trace, int most = 4)
        {
            var mine = new List<string>();
            foreach (string line in (trace ?? "").Split('\n')) if (mine.Count < most && line.Contains("Anthropomorphic")) mine.Add(line.Trim());
            return string.Join("\n", mine);
        }
    }
}
