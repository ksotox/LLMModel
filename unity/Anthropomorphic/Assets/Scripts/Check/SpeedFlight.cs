using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using Anthropomorphic.Rules;
using Anthropomorphic.Rules.World;
using UnityEngine;

namespace Anthropomorphic.Game.Check
{
    /// <summary>
    /// The speed check (F8): flies the camera as SpeedCheck says, times the frames, takes a picture of each part, and saves one page
    /// with all of it. The three.js game does the same flight (public/js/sanctuary/speedCheck.js).
    /// </summary>
    public sealed class SpeedFlight
    {
        private sealed class Part
        {
            public readonly List<double> Ms = new List<double>();
            public byte[] Picture;
        }

        private readonly Camera camera;
        private readonly Land land;
        private readonly Part[] parts = SpeedCheck.Parts.Select(_ => new Part()).ToArray();
        private double time;
        private bool measured;
        private int waiting;

        public SpeedFlight(Camera camera, Land land)
        {
            this.camera = camera;
            this.land = land;
        }

        /// <summary>The flight is over and its last picture taken.</summary>
        public bool Done => SpeedCheck.At(time) == null && waiting == 0;

        /// <summary>Call every frame, `dt` being how long the one before it took.</summary>
        public void Fly(float dt)
        {
            if (!(SpeedCheck.At(time) is { } now)) return;
            if (now.Measuring && measured) parts[now.Part].Ms.Add(dt * 1000); // (the first frame's time belongs to what came before)
            measured = now.Measuring;
            var at = Place(now.From);
            camera.transform.SetPositionAndRotation(at, Quaternion.LookRotation(Place(now.To) - at));
            time += dt;
            if (SpeedCheck.At(time)?.Part == now.Part) return;
            measured = false;
            _ = TakePicture(parts[now.Part]);
        }

        private Vector3 Place(SpeedCheck.Spot s) => Axes.Point(s.X, Math.Max(land.HeightAt(s.X, s.Z), land.WaterAt(s.X, s.Z) ?? double.NegativeInfinity) + s.Up, s.Z);

        private async Awaitable TakePicture(Part part)
        {
            waiting++;
            try
            {
                await Awaitable.EndOfFrameAsync(); // (the picture is whole only then)
                var picture = ScreenCapture.CaptureScreenshotAsTexture();
                part.Picture = picture.EncodeToJPG(90);
                UnityEngine.Object.Destroy(picture);
            }
            catch (OperationCanceledException) { } // (play was stopped)
            finally { waiting--; }
        }

        /// <summary>Saves the page in Pictures\Anthropomorphic and returns where. `look`: how the picture is set.</summary>
        public string Save(int creatures, string look)
        {
            string folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyPictures), "Anthropomorphic");
            Directory.CreateDirectory(folder);
            string path = Path.Combine(folder, Application.isEditor ? "speed-check-unity-editor.html" : "speed-check-unity.html");
            File.WriteAllText(path, Page(creatures, look), new UTF8Encoding(false));
            return path;
        }

        private string Page(int creatures, string look)
        {
            string game = Application.isEditor ? "Anthropómorphic (Unity, inside the Editor: slower than the built game)" : "Anthropómorphic (Unity)";
            var page = new StringBuilder();
            page.Append("<!doctype html>\n<meta charset=\"utf-8\">\n<title>Speed check: ").Append(game).Append("</title>\n")
                .Append("<style>body{font:16px system-ui;margin:2rem auto;max-width:1100px;padding:0 1rem}td,th{padding:.3rem 1rem;text-align:right}td:first-child,th:first-child{text-align:left}img{width:100%}</style>\n")
                .Append("<h1>Speed check: ").Append(game).Append("</h1>\n<p>")
                .Append($"{Screen.width} × {Screen.height} · {creatures} Pokémon · picture: {look} · {WebUtility.HtmlEncode(SystemInfo.graphicsDeviceName)}")
                .Append("</p>\n<table>\n<tr><th>Where</th><th>Frames a second</th><th>1% low</th><th>99% within (ms)</th><th>Slowest (ms)</th></tr>\n");
            for (int i = 0; i < parts.Length; i++)
            {
                var s = new FrameStats(parts[i].Ms);
                page.Append(string.Format(CultureInfo.InvariantCulture, "<tr><td>{0}</td><td>{1}</td><td>{2}</td><td>{3}</td><td>{4}</td></tr>\n", SpeedCheck.Parts[i].Name, s.Fps, s.Low1, s.P99, s.Worst));
            }
            page.Append("</table>\n");
            for (int i = 0; i < parts.Length; i++)
                if (parts[i].Picture != null)
                    page.Append("<h2>").Append(SpeedCheck.Parts[i].Name).Append("</h2>\n<img src=\"data:image/jpeg;base64,").Append(Convert.ToBase64String(parts[i].Picture)).Append("\" alt=\"\">\n");
            return page.ToString();
        }
    }
}
