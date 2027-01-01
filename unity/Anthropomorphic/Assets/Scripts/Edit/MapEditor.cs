using System;
using System.Collections.Generic;
using System.Linq;
using Anthropomorphic.Game.Server;
using Anthropomorphic.Game.UI;
using Anthropomorphic.Rules;
using Anthropomorphic.Rules.World;
using Newtonsoft.Json.Linq;
using UnityEngine;
using UnityEngine.InputSystem;

namespace Anthropomorphic.Game.Edit
{
    /// <summary>
    /// The map editor: the tools, what the mouse does with them, and the panel. Everything goes to the desk, one thing at a time
    /// and in order. The reference: public/js/sanctuary/forge.js.
    /// </summary>
    public sealed class MapEditor
    {
        private enum Tool { Select, Place, Brush, Path, Water }

        private const double TurnStep = Math.PI / 12, Dab = 1 / 30.0, LongestDab = 0.1; // seconds the brush is held at a spot
        private const float Settles = 0.35f, BetweenChecks = 0.07f, DragsAfter = 5; // seconds, seconds, pixels
        private const double Farthest = 500;
        private static readonly string[] Winds = { "N", "NE", "E", "SE", "S", "SW", "W", "NW" };
        private readonly Desk desk;
        private readonly SanctuaryDesk map; // null: an arena
        private readonly ArenaDesk arena;
        private readonly SidePanel panel;
        private readonly Camera camera;
        private readonly Marks marks;
        private readonly Queue<Func<Awaitable>> work = new Queue<Func<Awaitable>>();
        private readonly List<(double x, double z)> path = new List<(double x, double z)>();
        private Tool tool;
        private string model, brush, water = "new", problem;
        private double size = 1, turn, strength = 5, brushSize = 8, waterSize = 8;
        private int group;
        private MapVersions earlier;
        private bool busy, closed, leaving;
        private bool? fits;
        private string asked;
        private float checkedAt, problemFor;
        private (double x, double z)? at;

        // The chosen piece, and what is done to it but not sent yet.
        private Piece chosen;
        private (double scale, double turn, float since)? tweak;
        private Vector2 pressed;
        private bool pressing, dragging;

        /// <summary>One press of the brush: what the server hasn't seen of it yet, and what it said so far.</summary>
        private sealed class Stroke
        {
            public readonly List<double[]> Dabs = new List<double[]>();
            public double Held;
            public bool Started, Ended;
            public double? Level;
        }

        private Stroke stroke;
        private static readonly (string name, double metres)[] Grids = { ("Off", 0), ("0.5 m", 0.5), ("1 m", 1), ("2 m", 2) };
        private double grid; // pieces stand on its corners; 0: anywhere

        public readonly EditCamera View;

        /// <summary>The player wants to go back to the game.</summary>
        public event Action Leave;

        public MapEditor(Desk desk, SidePanel panel, Camera camera, GameAssets assets, Transform parent)
        {
            this.desk = desk;
            map = desk as SanctuaryDesk;
            arena = desk as ArenaDesk;
            this.panel = panel;
            this.camera = camera;
            marks = new Marks(desk, assets, parent);
            View = new EditCamera(camera, desk);
            panel.Show(true);
            Write();
        }

        public bool Dirty => desk.History.Dirty;

        /// <summary>Nothing is on its way to the server.</summary>
        public bool Idle => !busy && work.Count == 0 && stroke == null;

        public void Close()
        {
            closed = true;
            marks.Close();
            panel.Show(false);
        }

        /// <summary>`then`: once it is saved.</summary>
        public void Save(Action then = null) => Do(async () =>
        {
            if (Dirty) await desk.Save();
            earlier = null;
            Say(null);
            then?.Invoke();
        });

        public void Discard(Action then) => Do(async () =>
        {
            await desk.Discard();
            then();
        });

        public void Update(float dt)
        {
            if (leaving && Idle)
            {
                leaving = false;
                Leave?.Invoke();
                return;
            }
            bool keys = !panel.Typing;
            View.Update(dt, keys);
            var mouse = Mouse.current;
            if (mouse == null) return;
            var ray = camera.ScreenPointToRay(mouse.position.ReadValue());
            var from = desk.From(ray.origin);
            var ahead = desk.From(ray.origin + ray.direction);
            (double x, double y, double z) way = (ahead.x - from.x, ahead.y - from.y, ahead.z - from.z);
            var hit = panel.Over || View.Looking ? null : Pointing.Ground(from, way, desk.HeightAt, Farthest);
            double step = tool == Tool.Select || tool == Tool.Place ? grid : 0;
            at = hit is { } h ? (Pointing.OnGrid(h.x, step), Pointing.OnGrid(h.z, step)) : ((double x, double z)?)null;

            if (keys) Keys();
            float wheel = panel.Over ? 0 : Mathf.Clamp(mouse.scroll.ReadValue().y, -1, 1);
            if (wheel != 0 && !Resize(wheel)) View.Zoom(wheel);
            bool press = mouse.leftButton.wasPressedThisFrame && !panel.Over && !View.Looking;
            if (press) panel.StopTyping();
            switch (tool)
            {
                case Tool.Select: Select(mouse, press, from, way, hit?.distance ?? Farthest); break;
                case Tool.Place: Place(press); break;
                case Tool.Brush: Brush(mouse, press, dt); break;
                case Tool.Path: Path(press); break;
                case Tool.Water: Pour(press); break;
            }
            if (tweak is { } t && Time.unscaledTime - t.since > Settles && !mouse.leftButton.isPressed) SendTweak(); // (a slider is let go first)
            Ring();
            if (!busy && work.Count > 0) Run(work.Dequeue());
            else if (!busy && stroke != null) SendStroke();
            problemFor -= dt;
            if (problem != null && problemFor <= 0) Say(null);
            panel.Note(problem ?? Hint(), problem != null);
        }

        // ---- talking to the desk, one thing at a time ----

        private void Do(Func<Awaitable> what) => work.Enqueue(what);

        private async void Run(Func<Awaitable> what)
        {
            busy = true;
            try { await what(); }
            catch (OperationCanceledException) { }
            catch (ServerException e)
            {
                Say(e.Message);
                PutBack();
            }
            catch (Exception e)
            {
                Debug.LogException(e);
                Say("That didn't work. The Console says why.");
            }
            busy = false;
            if (!closed) Write();
        }

        private void Say(string wrong)
        {
            problem = wrong;
            problemFor = 6;
        }

        /// <summary>An edit; `after` gets the piece it was about once it is done. With a problem it says so, and the chosen piece goes back.</summary>
        private void Edit(JObject edit, Action<string> after = null) => Do(async () =>
        {
            var (wrong, piece, _) = await desk.Edit(edit, false);
            Say(wrong);
            if (closed) return;
            asked = null;
            if (wrong == null) after?.Invoke(piece);
            else PutBack();
        });

        /// <summary>Asks whether this could be, now and then, and never while something else is going on.</summary>
        private void Wonder(JObject edit)
        {
            string now = edit.ToString();
            if (now == asked || !Idle || Time.unscaledTime - checkedAt < BetweenChecks) return;
            asked = now;
            checkedAt = Time.unscaledTime;
            Quietly(edit);
        }

        private async void Quietly(JObject edit)
        {
            busy = true;
            try { fits = await desk.Check(edit) == null; }
            catch (OperationCanceledException) { }
            catch (ServerException) { fits = null; }
            busy = false;
        }

        // ---- choosing, moving and changing pieces ----

        private void Select(Mouse mouse, bool press, (double, double, double) from, (double, double, double) way, double ground)
        {
            if (press)
            {
                var under = Pointing.Piece(desk.Pieces, from, way, ground + 2);
                if (under != chosen) Choose(under);
                pressing = chosen != null;
                pressed = mouse.position.ReadValue();
            }
            if (chosen == null || !pressing) return;
            if (!dragging && (mouse.position.ReadValue() - pressed).magnitude > DragsAfter) dragging = true;
            if (dragging && at is { } to) Preview(to.x, to.z);
            if (mouse.leftButton.isPressed) return;
            pressing = false;
            if (!dragging) return;
            dragging = false;
            if (!(at is { } there))
            {
                PutBack();
                return;
            }
            Change(there);
        }

        private void Choose(Piece piece)
        {
            SendTweak();
            chosen = piece;
            pressing = dragging = false;
            Write();
        }

        /// <summary>The piece an edit was about, as it is now.</summary>
        private void Chose(string id)
        {
            var all = desk.Pieces;
            chosen = id == null ? null : all.Trees.Concat(all.Rocks).Concat(all.Plants).Concat(all.Stones).FirstOrDefault(p => p.Id == id);
        }

        private static JObject Name(Piece p) => p.Id != null ? new JObject { ["id"] = p.Id } : new JObject { ["model"] = p.Model, ["x"] = p.X, ["z"] = p.Z };

        private double Scale => tweak?.scale ?? chosen.Scale;

        private double Turned => tweak?.turn ?? chosen.Turn;

        private void Preview(double x, double z)
        {
            if (desk.Find(chosen) is { } thing) marks.Stand(thing, chosen.Model, x, z, Scale, Turned);
        }

        private void PutBack()
        {
            if (chosen == null) return;
            tweak = null;
            if (desk.Find(chosen) is { } thing) thing.transform.SetPositionAndRotation(desk.At(chosen.X, chosen.Y, chosen.Z), Axes.Facing(chosen.Turn));
            if (desk.Find(chosen) is { } same) same.transform.localScale = Vector3.one * (float)chosen.Scale;
        }

        /// <summary>Another size or turn: shown at once, sent when it has settled.</summary>
        private void Tweak(double scale, double turned)
        {
            if (chosen == null) return;
            tweak = (Limit(scale, desk.Kit.Sizes.Piece), turned, Time.unscaledTime);
            Preview(chosen.X, chosen.Z);
        }

        private void SendTweak()
        {
            if (tweak != null && chosen != null) Change(null);
            tweak = null;
        }

        /// <summary>The chosen piece goes `to` somewhere else, or only gets its new size and turn.</summary>
        private void Change((double x, double z)? to)
        {
            var edit = new JObject { ["kind"] = "change", ["piece"] = Name(chosen) };
            if (to is { } there) (edit["x"], edit["z"]) = (Round(there.x), Round(there.z));
            if (tweak is { } t) (edit["scale"], edit["turn"]) = (Math.Round(t.scale, 2), Math.Round(t.turn, 3));
            tweak = null;
            var was = chosen;
            Edit(edit, id => { if (chosen == was) Chose(id); });
        }

        private void Delete()
        {
            if (chosen == null || !Idle) return;
            tweak = null;
            Edit(new JObject { ["kind"] = "remove", ["piece"] = Name(chosen) }, Chose);
        }

        // ---- the other tools ----

        private void Take(Tool other)
        {
            SendTweak();
            tool = other;
            chosen = null;
            pressing = dragging = false;
            path.Clear();
            marks.Along(null, Marks.Free);
            fits = null;
            asked = null;
            if (tool != Tool.Place) marks.Hold(null, 0, 0, 1, 0);
            Write();
        }

        private void Place(bool press)
        {
            if (model == null || !(at is { } spot))
            {
                marks.Hold(null, 0, 0, 1, 0);
                return;
            }
            marks.Hold(model, spot.x, spot.z, size, turn);
            var edit = new JObject { ["kind"] = "place", ["model"] = model, ["x"] = Round(spot.x), ["z"] = Round(spot.z), ["scale"] = Math.Round(size, 2), ["turn"] = Math.Round(turn, 3) };
            if (!press)
            {
                Wonder(edit);
                return;
            }
            Edit(edit);
            turn = Pointing.OnGrid(UnityEngine.Random.value * Math.PI * 2, grid > 0 ? TurnStep : 0); // (the next one doesn't look the same)
        }

        private void Brush(Mouse mouse, bool press, float dt)
        {
            if (press && at != null && stroke == null && brush != null) stroke = new Stroke();
            if (stroke == null || stroke.Ended) return;
            if (at is { } spot)
            {
                stroke.Held += dt;
                if (stroke.Held >= Dab || stroke.Dabs.Count == 0 && !stroke.Started)
                {
                    stroke.Dabs.Add(new[] { Round(spot.x), Round(spot.z), Math.Min(LongestDab, stroke.Held) });
                    stroke.Held = 0;
                }
            }
            if (!mouse.leftButton.isPressed) stroke.Ended = true;
        }

        /// <summary>A stroke goes out in parts, each as soon as the last one is back.</summary>
        private void SendStroke()
        {
            var s = stroke;
            if (s.Dabs.Count == 0)
            {
                if (s.Ended)
                {
                    stroke = null;
                    Write();
                }
                return;
            }
            var edit = new JObject { ["kind"] = "brush", ["brush"] = brush, ["radius"] = brushSize, ["strength"] = strength, ["dabs"] = JArray.FromObject(s.Dabs) };
            if (s.Level != null) edit["target"] = s.Level;
            s.Dabs.Clear();
            Run(async () =>
            {
                try
                {
                    var (wrong, _, level) = await desk.Edit(edit, s.Started);
                    if (wrong != null) stroke = null;
                    Say(wrong);
                    s.Started = true;
                    s.Level ??= level;
                }
                catch
                {
                    stroke = null;
                    throw;
                }
            });
        }

        private void Path(bool press)
        {
            if (press && at is { } spot) path.Add((Round(spot.x), Round(spot.z)));
            var line = new List<(double x, double z)>();
            for (int i = 1; i <= path.Count; i++)
            {
                var next = i < path.Count ? path[i] : at;
                if (!(next is { } to)) break;
                int parts = Math.Max(1, (int)(Maths.Hypot(to.x - path[i - 1].x, to.z - path[i - 1].z) / 2)); // (so it follows the ground)
                for (int k = 0; k <= parts; k++) line.Add((path[i - 1].x + (to.x - path[i - 1].x) * k / parts, path[i - 1].z + (to.z - path[i - 1].z) * k / parts));
            }
            marks.Along(line, Marks.Chosen);
            if (press) Write();
        }

        private void FinishPath()
        {
            if (path.Count < 2) return;
            var points = new JArray(path.Select(p => new JArray(p.x, p.z)));
            Edit(new JObject { ["kind"] = "path", ["points"] = points }, _ => path.Clear());
        }

        private void Pour(bool press)
        {
            if (!(at is { } spot)) return;
            var edit = new JObject { ["kind"] = "water", ["id"] = water, ["x"] = Round(spot.x), ["z"] = Round(spot.z), ["radius"] = Math.Round(waterSize, 1) };
            if (!press) Wonder(edit);
            else Edit(edit, _ =>
            {
                if (water != "new") Take(Tool.Water);
                water = "new";
            });
        }

        // ---- keys, rings and words ----

        private void Keys()
        {
            var keys = Keyboard.current;
            if (keys == null) return;
            if (keys.ctrlKey.isPressed)
            {
                if (keys.zKey.wasPressedThisFrame && !keys.shiftKey.isPressed) Undo();
                else if (keys.yKey.wasPressedThisFrame || keys.zKey.wasPressedThisFrame) Redo();
                else if (keys.sKey.wasPressedThisFrame) Save();
                return;
            }
            if (keys.escapeKey.wasPressedThisFrame)
            {
                if (path.Count > 0) path.Clear();
                else if (tool != Tool.Select) Take(Tool.Select);
                else if (chosen != null) Choose(null);
                else Go();
            }
            if (keys.rKey.wasPressedThisFrame) Rotate(keys.shiftKey.isPressed ? -TurnStep : TurnStep);
            if (keys.leftBracketKey.wasPressedThisFrame) Resize(-1);
            if (keys.rightBracketKey.wasPressedThisFrame) Resize(1);
            if (keys.deleteKey.wasPressedThisFrame) Delete();
            if (tool == Tool.Path && (keys.enterKey.wasPressedThisFrame || keys.numpadEnterKey.wasPressedThisFrame)) FinishPath();
            if (keys.backspaceKey.wasPressedThisFrame)
            {
                if (path.Count > 0) path.RemoveAt(path.Count - 1);
                else Delete();
            }
        }

        /// <summary>Back to the game, once the server has everything.</summary>
        private void Go()
        {
            SendTweak();
            leaving = true;
        }

        private void Undo()
        {
            if (path.Count > 0) path.RemoveAt(path.Count - 1);
            else if (stroke == null) Step(desk.Undo);
        }

        private void Redo()
        {
            if (stroke == null) Step(desk.Redo);
        }

        private void Step(Func<Awaitable> way)
        {
            PutBack();
            chosen = null;
            Do(way);
        }

        private void Rotate(double by)
        {
            if (tool == Tool.Place) turn += by;
            else if (chosen != null) Tweak(Scale, Turned + by);
        }

        /// <summary>Larger or smaller, whatever the tool is about. False when there is nothing to resize.</summary>
        private bool Resize(float by)
        {
            double times = by > 0 ? 1.1 : 1 / 1.1;
            var sizes = desk.Kit.Sizes;
            switch (tool)
            {
                case Tool.Place when model != null: size = Limit(size * times, sizes.Piece); break;
                case Tool.Brush: brushSize = Limit(brushSize + by, sizes.Brush); break;
                case Tool.Water: waterSize = Limit(waterSize + by * 0.5, water == "lake" ? sizes.Lake : sizes.Pond); break;
                case Tool.Select when chosen != null: Tweak(Scale * times, Turned); break;
                default: return false;
            }
            Write();
            return true;
        }

        private static double Limit(double v, float[] range) => Math.Min(range[1], Math.Max(range[0], v));

        private static double Round(double v) => Math.Round(v, 2);

        private void Ring()
        {
            var colour = fits == null ? Marks.Unknown : fits == true ? tool == Tool.Water ? Marks.Water : Marks.Free : Marks.Taken;
            if (tool == Tool.Place && model != null) marks.Ring(at, 0.5 + 0.5 * size, colour);
            else if (tool == Tool.Brush && brush != null) marks.Ring(at, brushSize, Marks.Chosen);
            else if (tool == Tool.Water) marks.Ring(at, waterSize, colour);
            else marks.Ring(null, 1, colour);
            marks.Choose(chosen == null ? null : dragging && at != null ? at : (chosen.X, chosen.Z), chosen == null ? 1 : 0.6 + 0.6 * Scale);
        }

        private string Hint()
        {
            const string fly = "WASD fly · E Q up, down · right mouse button looks round";
            switch (tool)
            {
                case Tool.Place: return model == null ? "Choose a piece below" : "Click to put it there · R turns it · wheel or [ ] its size · Esc stops";
                case Tool.Brush: return brush == null ? "Choose a brush" : "Hold the left button and move · wheel or [ ] its size · Esc stops";
                case Tool.Path: return path.Count == 0 ? "Click where the path begins" : "Click on along it · Enter finishes · Backspace takes one back";
                case Tool.Water: return $"Click where the {(water == "lake" ? "lake" : "pond")} goes (blue: it fits) · wheel or [ ] its size";
                default: return chosen != null ? "Drag it to move it · R turns it · [ ] its size · Delete" : $"Click a tree, rock or plant · {fly}";
            }
        }

        private void Write()
        {
            if (panel.Typing) return; // (not while a name is typed in it; the next thing writes it)
            var history = desk.History;
            var sizes = desk.Kit.Sizes;
            panel.Begin(arena == null ? "The Sanctuary's map" : arena.Name);
            panel.Row();
            panel.Button("Undo", Undo, usable: history.Before != null || path.Count > 0);
            panel.Button("Redo", Redo, usable: history.After != null);
            panel.Button(Dirty ? "Save" : "Saved", () => Save(), usable: Dirty);
            panel.Button("Leave (Esc)", Go);
            panel.Row();
            void Pick(string name, Tool which) => panel.Button(name, () => Take(which), tool == which);
            Pick("Select", Tool.Select);
            Pick("Nature", Tool.Place);
            if (map != null)
            {
                Pick("Ground", Tool.Brush);
                Pick("Path", Tool.Path);
                Pick("Water", Tool.Water);
            }
            switch (tool)
            {
                case Tool.Select when chosen != null: WriteChosen(sizes); break;
                case Tool.Select: WriteStart(); break;
                case Tool.Place: WritePalette(sizes); break;
                case Tool.Brush: WriteBrushes(sizes); break;
                case Tool.Path: WritePaths(); break;
                case Tool.Water: WriteWaters(sizes); break;
            }
        }

        private void WriteChosen(MapSizes sizes)
        {
            panel.Heading(desk.Kit.Palette.SelectMany(g => g.Pieces).FirstOrDefault(p => p.Model == chosen.Model)?.Name ?? chosen.Model.Replace('_', ' '));
            panel.Slider("Size", sizes.Piece[0], sizes.Piece[1], (float)Scale, v => $"{v * 100:0}%", v => Tweak(v, Turned));
            panel.Slider("Turned", 0, 360, (float)((Turned * 180 / Math.PI % 360 + 360) % 360), v => $"{v:0}°", v => Tweak(Scale, Pointing.OnGrid(v * Math.PI / 180, grid > 0 ? TurnStep : 0)));
            WriteGrid();
            panel.Row();
            panel.Button("Delete", Delete);
            panel.Button("Another like it", () =>
            {
                (model, size) = (chosen.Model, Scale);
                Take(Tool.Place);
            });
        }

        /// <summary>Lining pieces up, as in the three.js editor.</summary>
        private void WriteGrid()
        {
            panel.Text("Snap to a grid");
            panel.Row();
            foreach (var (name, metres) in Grids)
                panel.Button(name, () =>
                {
                    grid = metres;
                    Write();
                }, grid == metres);
        }

        private void WriteStart()
        {
            if (arena != null)
            {
                panel.Field("Name", arena.Name, desk.Kit.Arenas.NameLength, name => Edit(new JObject { ["kind"] = "rename", ["name"] = name }));
                panel.Text("Nothing may stand inside the red lines: there the Pokémon start, and the battle camera looks through.");
                return;
            }
            if (earlier == null)
            {
                panel.Row();
                panel.Button("Earlier saves…", () => Do(async () => earlier = await map.Earlier()));
                return;
            }
            panel.Heading("Earlier saves");
            if (Dirty) panel.Text("Save or undo your changes first.");
            panel.Row();
            foreach (var v in earlier.Versions.Where(v => v.Version != earlier.Current).Take(12))
            {
                string when = DateTime.TryParse(v.SavedAt, null, System.Globalization.DateTimeStyles.RoundtripKind, out var on) ? on.ToLocalTime().ToString("d MMM HH:mm") : $"Save {v.Version}";
                panel.Button($"{when} · {v.Changes} changes", () => Do(async () =>
                {
                    await map.Restore(v.Version);
                    earlier = null;
                }), usable: !Dirty);
            }
            if (earlier.Versions.All(v => v.Version == earlier.Current)) panel.Text("There are none yet.");
        }

        private void WritePalette(MapSizes sizes)
        {
            panel.Row();
            var groups = desk.Kit.Palette;
            for (int i = 0; i < groups.Length; i++)
            {
                int which = i;
                panel.Button(groups[i].Title, () =>
                {
                    group = which;
                    Write();
                }, i == group);
            }
            if (group >= groups.Length) return;
            panel.Heading(groups[group].Title);
            panel.Row();
            foreach (var piece in groups[group].Pieces)
                panel.Button(piece.Name, () =>
                {
                    model = piece.Model;
                    fits = null;
                    Write();
                }, piece.Model == model);
            if (model != null) panel.Slider("Size", sizes.Piece[0], sizes.Piece[1], (float)size, v => $"{v * 100:0}%", v => size = v);
            WriteGrid();
        }

        private void WriteBrushes(MapSizes sizes)
        {
            panel.Row();
            foreach (var b in desk.Kit.Brushes)
                panel.Button(b.Name, () =>
                {
                    brush = b.Id;
                    Write();
                }, b.Id == brush);
            panel.Slider("Size", sizes.Brush[0], sizes.Brush[1], (float)brushSize, v => $"{v:0} m", v => brushSize = v);
            panel.Slider("Strength", 1, 15, (float)strength, v => $"{v:0}", v => strength = Math.Round(v));
            panel.Text("Flatten levels to where you start. Original brings the game's own ground back.");
        }

        private void WritePaths()
        {
            panel.Row();
            panel.Button("Finish (Enter)", FinishPath, usable: path.Count > 1);
            panel.Button("Start over", () =>
            {
                path.Clear();
                Write();
            }, usable: path.Count > 0);
            if (map.Paths.Length == 0) return;
            panel.Heading("Your paths");
            foreach (var p in map.Paths)
            {
                panel.Text($"{p.Length:0} m{(p.Steep ? " · too steep to walk somewhere: smooth the ground" : "")}");
                panel.Row();
                panel.Button("Remove", () => Edit(new JObject { ["kind"] = "removePath", ["id"] = p.Id }));
            }
        }

        private void WriteWaters(MapSizes sizes)
        {
            void Hold(string id, double radius)
            {
                water = id;
                waterSize = radius;
                fits = null;
                Write();
            }
            panel.Row();
            panel.Button("A new pond", () => Hold("new", 8), water == "new");
            foreach (var w in map.Waters)
            {
                bool lake = w.Id == "lake";
                panel.Button(lake ? "Move the lake" : $"Move the pond {Where(w)}", () => Hold(w.Id, w.Radius), water == w.Id);
                if (!lake || w.Moved) panel.Button(lake ? "Lake back to its own place" : "Remove that pond", () => Edit(new JObject { ["kind"] = "removeWater", ["id"] = w.Id }, _ => water = "new"));
            }
            var range = water == "lake" ? sizes.Lake : sizes.Pond;
            waterSize = Limit(waterSize, range);
            panel.Slider("Size", range[0], range[1], (float)waterSize, v => $"{v:0} m", v => waterSize = v);
        }

        /// <summary>Which way from the plaza: "48 m NE" (north is where the contract's z is smallest).</summary>
        private static string Where(MapWater w) => $"{Maths.Hypot(w.X, w.Z):0} m {Winds[((int)Math.Round(Math.Atan2(w.X, -w.Z) / (Math.PI / 4)) + 8) % 8]}";
    }
}
