using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using Anthropomorphic.Rules;
using UnityEngine;

namespace Anthropomorphic.Game.Check
{
    /// <summary>The errors Unity reports while the game runs, each once with how often it came.</summary>
    public sealed class ErrorLog : IDisposable
    {
        private const int Most = 40;
        private readonly Dictionary<string, int> times = new Dictionary<string, int>();

        public ErrorLog() => Application.logMessageReceived += Hear;

        public void Dispose() => Application.logMessageReceived -= Hear;

        private void Hear(string text, string trace, LogType type)
        {
            if (type == LogType.Log || type == LogType.Warning) return;
            string what = Checkup.Clean($"{text.Trim()}\n{Checkup.Own(trace)}".Trim());
            if (times.ContainsKey(what)) times[what]++;
            else if (times.Count < Most) times[what] = 1;
        }

        /// <summary>What was heard since the last time.</summary>
        public string[] Take()
        {
            var all = times.Select(e => e.Value > 1 ? $"({e.Value} times) {e.Key}" : e.Key).ToArray();
            times.Clear();
            return all;
        }
    }

    /// <summary>What checking everything found: one page with a picture of each part, how fast it was, and what went wrong.</summary>
    public sealed class CheckPage
    {
        private const int Width = 1280;

        private sealed class Part
        {
            public string Name, Wrong;
            public readonly List<string> Notes = new List<string>();
            public string[] Errors = Array.Empty<string>();
            public readonly List<double> Ms = new List<double>();
            public byte[] Picture;
            public bool Bad => Wrong != null || Errors.Length > 0;
        }

        private readonly ErrorLog errors;
        private readonly List<Part> parts = new List<Part>();
        private readonly string[] before;
        private readonly DateTime started = DateTime.Now;

        public CheckPage(ErrorLog errors)
        {
            this.errors = errors;
            before = errors.Take();
        }

        public int Problems => parts.Count(p => p.Bad) + (before.Length > 0 ? 1 : 0);

        public void Begin(string name) => parts.Add(new Part { Name = name });

        /// <summary>A frame that counts for how fast the part is.</summary>
        public void Frame(float seconds) => parts[^1].Ms.Add(seconds * 1000);

        public void Note(string text) => parts[^1].Notes.Add(text);

        public void Failed(string why) => parts[^1].Wrong = Checkup.Clean(why);

        /// <summary>Hears the errors so far, as this part's.</summary>
        public void End() => parts[^1].Errors = errors.Take();

        /// <summary>What is on the screen now. Call at the end of a frame.</summary>
        public void Picture()
        {
            var whole = ScreenCapture.CaptureScreenshotAsTexture();
            var small = Smaller(whole);
            var part = parts[^1];
            part.Picture = small.EncodeToJPG(80);
            var bytes = small.GetPixels32();
            var some = new List<byte>();
            for (int i = 0; i < bytes.Length; i += 7)
            {
                some.Add(bytes[i].r);
                some.Add(bytes[i].g);
                some.Add(bytes[i].b);
            }
            part.Wrong ??= Checkup.Wrong(some);
            UnityEngine.Object.Destroy(whole);
            UnityEngine.Object.Destroy(small);
        }

        /// <summary>Every few points made one, so that the page can be sent. (By hand: the graphics card would read the colours as light and brighten them.)</summary>
        private static Texture2D Smaller(Texture2D from)
        {
            int by = Mathf.Max(1, Mathf.RoundToInt(from.width / (float)Width)), w = from.width / by, h = from.height / by;
            var all = from.GetPixels32();
            var made = new Color32[w * h];
            for (int y = 0; y < h; y++)
                for (int x = 0; x < w; x++)
                {
                    int r = 0, g = 0, b = 0;
                    for (int j = 0; j < by; j++)
                        for (int i = 0; i < by; i++)
                        {
                            var c = all[(y * by + j) * from.width + x * by + i];
                            r += c.r;
                            g += c.g;
                            b += c.b;
                        }
                    int n = by * by;
                    made[y * w + x] = new Color32((byte)(r / n), (byte)(g / n), (byte)(b / n), 255);
                }
            var to = new Texture2D(w, h, TextureFormat.RGB24, false);
            to.SetPixels32(made);
            return to;
        }

        /// <summary>Saves it in Pictures\Anthropomorphic and returns where. `about`: what the game knows of itself.</summary>
        public string Save(string about)
        {
            string folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyPictures), "Anthropomorphic");
            Directory.CreateDirectory(folder);
            string path = Path.Combine(folder, "check-everything.html");
            File.WriteAllText(path, Page(about), new UTF8Encoding(false));
            return path;
        }

        private static string Text(string t) => WebUtility.HtmlEncode(t).Replace("\n", "<br>");

        private string Page(string about)
        {
            var page = new StringBuilder("<!doctype html>\n<meta charset=\"utf-8\">\n<title>Everything checked</title>\n");
            page.Append("<style>body{font:16px system-ui;margin:2rem auto;max-width:1300px;padding:0 1rem}td,th{padding:.2rem .8rem;text-align:left;vertical-align:top}img{width:100%}.bad{color:#b00020}code{font-size:13px}</style>\n")
                .Append("<h1>Anthropómorphic (Unity): everything checked</h1>\n<p>").Append(Text($"{about} · {SystemInfo.graphicsDeviceName} · {SystemInfo.graphicsDeviceType} · Unity {Application.unityVersion}{(Application.isEditor ? ", inside the Editor (slower than the built game)" : "")} · took {(DateTime.Now - started).TotalMinutes:0.0} min"))
                .Append("</p>\n<p><b>").Append(Problems == 0 ? "No problems found by itself. Whether it looks right is for you to say." : $"{Problems} with problems").Append("</b></p>\n");
            if (before.Length > 0) page.Append("<h2 class=\"bad\">Before the check</h2>\n").Append(List(before));
            page.Append("<table>\n<tr><th>Part</th><th>Frames a second</th><th>1% low</th><th>Slowest (ms)</th><th></th></tr>\n");
            for (int i = 0; i < parts.Count; i++)
            {
                var p = parts[i];
                var s = new FrameStats(p.Ms);
                page.Append(string.Format(CultureInfo.InvariantCulture, "<tr><td><a href=\"#p{0}\">{1}</a></td><td>{2}</td><td>{3}</td><td>{4}</td><td class=\"bad\">{5}</td></tr>\n", i, Text(p.Name), s.Fps, s.Low1, s.Worst,
                    Text(string.Join("; ", new[] { p.Wrong, p.Errors.Length > 0 ? $"{p.Errors.Length} errors" : null }.Where(t => t != null)))));
            }
            page.Append("</table>\n");
            for (int i = 0; i < parts.Count; i++)
            {
                var p = parts[i];
                page.Append($"<h2 id=\"p{i}\"{(p.Bad ? " class=\"bad\"" : "")}>").Append(Text(p.Name)).Append("</h2>\n");
                if (p.Wrong != null) page.Append("<p class=\"bad\">").Append(Text(p.Wrong)).Append("</p>\n");
                foreach (string note in p.Notes) page.Append("<p>").Append(Text(note)).Append("</p>\n");
                page.Append(List(p.Errors));
                if (p.Picture != null) page.Append("<img loading=\"lazy\" alt=\"\" src=\"data:image/jpeg;base64,").Append(Convert.ToBase64String(p.Picture)).Append("\">\n");
            }
            return page.ToString();
        }

        private static string List(string[] errors) => errors.Length == 0 ? "" : $"<ul class=\"bad\">{string.Concat(errors.Select(e => $"<li><code>{Text(e)}</code></li>"))}</ul>\n";
    }
}
