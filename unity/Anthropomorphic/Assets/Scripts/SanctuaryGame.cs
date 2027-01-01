using System;
using System.Collections.Generic;
using System.Linq;
using Anthropomorphic.Game.Battle;
using Anthropomorphic.Game.Battle.Arenas;
using Anthropomorphic.Game.Check;
using Anthropomorphic.Game.Creatures;
using Anthropomorphic.Game.Player;
using Anthropomorphic.Game.Server;
using Anthropomorphic.Game.UI;
using Anthropomorphic.Game.World;
using Anthropomorphic.Rules;
using Anthropomorphic.Rules.Movement;
using Anthropomorphic.Rules.World;
using UnityEngine;
using UnityEngine.UIElements;

namespace Anthropomorphic.Game
{
    /// <summary>
    /// Runs the game: connects to the Pokédex, builds the Sanctuary, then each frame steps the rules 60 times a second and draws
    /// what they say. Everything else is a plain class this one puts together.
    /// </summary>
    public sealed partial class SanctuaryGame : MonoBehaviour
    {
        private const double StepSeconds = 1.0 / 60;
        private const int MostSteps = 3; // after a hitch: catch up this much and let the rest go
        private const int FirstModels = 6, AllModels = 24; // the first before you start, the rest while you play
        private static readonly int Wind = Shader.PropertyToID("_Wind"), Walkers = Shader.PropertyToID("_Walkers"), WalkerCount = Shader.PropertyToID("_WalkerCount");

        [SerializeField] private GameAssets assets;
        [SerializeField] private Camera view;
        [SerializeField] private UIDocument screen;

        private readonly PlayerInput input = new PlayerInput();
        private readonly FrameReadout readout = new FrameReadout();
        private readonly Vector4[] walkers = new Vector4[12];
        private Hud hud;
        private Land land;
        private GroundView ground;
        private GrassField grass;
        private NatureView nature;
        private PropsView props;
        private GameServer server;
        private Walk walk;
        private OrbitCamera orbit;
        private Herd herd;
        private NamePlates names;
        private Sounds sounds;
        private Daylight daylight;
        private Resident near;
        private SpeedFlight flight;
        private TimeOfDay before; // the speed check
        private string said;
        private float saidFor;
        private double owed;
        private bool ready, dressing, starting; // (starting: a battle's place is being made)
        private string worn; // the trainer you are
        private int stop = -1; // the habitat you went to last

        /// <summary>For the project's set-up, which makes the scene.</summary>
        public void Wire(GameAssets with, Camera through, UIDocument on)
        {
            assets = with;
            view = through;
            screen = on;
        }

        private void Start()
        {
            errors = new ErrorLog();
            daylight = new Daylight(assets);
            choice = BattleChoice.Saved();
            hud = new Hud(screen.rootVisualElement);
            hud.Play += (address, key) => _ = Connect(address, key);
            panel = new BattlePanel(screen.rootVisualElement, move => battle?.Pick(move));
            menu = new BattleMenu(screen.rootVisualElement, hud);
            battleKeys = new BattleKeys(input);
            MakeMenus();
            numbers = new Numbers(hud.Names);
            Shader.SetGlobalVector(Wind, new Vector4(0.83f, 0.56f, 1, 0.6f));
            if (GameServer.SavedKey != "") _ = Connect(GameServer.SavedAddress, GameServer.SavedKey);
            else hud.AskForServer(GameServer.SavedAddress, "", null);
        }

        private void OnDestroy()
        {
            input.Playing = false;
            errors?.Dispose();
            ground?.Dispose();
            grass?.Dispose();
            picture?.Dispose();
        }

        private async Awaitable Connect(string address, string key)
        {
            asking++; // (a code that still waits for its yes is forgotten)
            hud.Loading("Looking for your Pokédex…");
            try
            {
                server = new GameServer(address, key);
                whose = (await server.Connect()).Profile.Name;
                server.Remember();
                await Build();
            }
            catch (OperationCanceledException) { } // (play was stopped)
            catch (ServerException e) { StartAgain(address, key, e.Message); }
            catch (Exception e)
            {
                Debug.LogException(e);
                StartAgain(address, key, "Something went wrong while building the Sanctuary. The Console says what.");
            }
        }

        private void StartAgain(string address, string key, string why)
        {
            if (this == null) return;
            input.Playing = false;
            editor?.Close();
            editor = null;
            foreach (Transform thing in transform) Destroy(thing.gameObject);
            ground?.Dispose();
            grass?.Dispose();
            ground = null;
            grass = null;
            props = null;
            field = default;
            pieces = null;
            made = Array.Empty<ArenaInfo>();
            rivalTrainer = null;
            dive = null;
            reef = null;
            reefSounds = null;
            ready = false;
            settingsMenu.Closed();
            atTitle = paused = false;
            back = null;
            hud.AskForServer(address, key, why);
        }

        private async Awaitable Build()
        {
            hud.Loading("Building the Sanctuary…");
            var world = await server.Get<SanctuaryWorld>(GameServer.Api + "/world/sanctuary");
            land = new Land(world, Floats(await server.GetBytes(world.Ground.Heights.Url)));
            ground = new GroundView(land, assets, transform);
            await Awaitable.NextFrameAsync(destroyCancellationToken);
            nature = new NatureView(land, assets, transform);
            props = new PropsView(land, assets, nature, transform);
            grass = new GrassField(assets);

            hud.Loading("Getting your trainer ready…");
            var trainers = (await server.Get<TrainerList>(GameServer.Api + "/trainers")).Trainers;
            settingsMenu.Trainers = trainers;
            var trainer = trainers.FirstOrDefault(t => t.Id == settings.Trainer) ?? trainers.FirstOrDefault(); // (theirs may be gone, or another Pokédex's)
            settings.Trainer = worn = trainer?.Id ?? "";
            walk = new Walk(land, await TrainerView.Load(server, trainer, assets, transform), assets, transform);
            orbit = new OrbitCamera(view, land) { Yaw = land.World.Start.Facing + Math.PI };

            made = (await server.Get<ArenaList>(GameServer.Api + "/arenas")).Custom;

            hud.Loading("Calling your Pokémon…");
            var roster = await server.Get<Roster>(GameServer.Api + "/roster");
            herd = new Herd(land, server, roster.Cards, assets, transform);
            names = new NamePlates(hud.Names);
            await herd.Bring(FirstModels, Trainer, progress: n => hud.Loading($"Calling your Pokémon… {n}"));
            if (this == null) return;
            sounds = new Sounds(land, transform);
            battleSounds = new BattleSounds(transform);
            Apply(); // (there is grass now)
            hud.Playing();
            ready = true;
            ShowTitle();
            Meanwhile(herd.Bring(AllModels, Trainer, () => battle == null && flight == null && dive == null && walk.Mover.Moving < 6 && !walk.InTheAir));
            Meanwhile(herd.BringPictures(Trainer));
            if (PlayerPrefs.GetInt(TourSetting, 0) == 1)
            {
                PlayerPrefs.DeleteKey(TourSetting);
                Meanwhile(CheckSoon());
            }
            Meanwhile(BringRival(trainers.LastOrDefault(t => t != trainer) ?? trainer));
        }

        /// <summary>Changes into the trainer that was chosen, once you are on land.</summary>
        private async Awaitable Dress()
        {
            dressing = true;
            try
            {
                string id = settings.Trainer;
                var other = await TrainerView.Load(server, Array.Find(settingsMenu.Trainers, t => t.Id == id), assets, transform);
                if (this == null) return;
                if (!ready || !OnLand) Destroy(other.Root.gameObject); // (a battle or a dive began meanwhile: again after it)
                else
                {
                    walk.Become(other);
                    worn = id;
                }
            }
            finally { dressing = false; }
        }

        private bool OnLand => battle == null && dive == null && flight == null && editor == null && !starting;

        /// <summary>The other side's trainer, out of sight until a battle.</summary>
        private async Awaitable BringRival(TrainerInfo trainer)
        {
            var came = await TrainerView.Load(server, trainer, assets, transform);
            if (this == null) return;
            came.Root.gameObject.SetActive(false);
            rivalTrainer = came;
            if (stage != null) stage.Add(1, came);
        }

        private (double x, double z) Trainer() => (walk.Mover.X, walk.Mover.Z);

        /// <summary>Something that goes on while you play. If it fails the game goes on without it, and the Console says why.</summary>
        private static async void Meanwhile(Awaitable work)
        {
            try { await work; }
            catch (OperationCanceledException) { }
            catch (Exception e) { Debug.LogException(e); }
        }

        private static float[] Floats(byte[] file)
        {
            var numbers = new float[file.Length / 4];
            Buffer.BlockCopy(file, 0, numbers, 0, numbers.Length * 4);
            return numbers;
        }

        private void Update()
        {
            float dt = Time.unscaledDeltaTime;
            if (readout.Update(dt) is { } text) hud.Readout(text);
            if (tour != null && PlayerInput.EscapeNow) tourStopped = true;
            input.Read(ChoosingKey() || tour != null);
            if (input.WindowPressed && !Application.isEditor) ChangeWindow();
            if (input.ReadoutPressed && flight == null)
            {
                settings.Readout = !settings.Readout;
                settings.Save();
                Apply();
            }
            if (!ready) return;
            if (input.SoundPressed && !side.Typing)
            {
                Sounds.On = !Sounds.On;
                Say(Sounds.On ? "Sound on" : "Sound off", 2);
            }
            bool free = !hud.MenuOpen && battle == null && flight == null && editor == null; // (as it was before this frame's keys: one press does one thing)
            if (input.TimePressed && flight == null && dive == null && !side.Typing)
            {
                daylight.Next();
                Say(daylight.Now.ToString(), 2);
            }
            bool escaped = hud.MenuOpen;
            if (hud.MenuOpen) Menu();
            else if (!input.Playing && editor == null && (battle == null || choice.RealTime) && UnityEngine.InputSystem.Mouse.current?.leftButton.wasPressedThisFrame == true) input.Playing = true;

            if (input.Playing && editor == null && flight == null && tour == null && firstRun.Update(dt))
            {
                Apply();
                Say($"The picture is set to {settings.PictureName}, so that it runs well on this PC (Esc → Settings)", 7);
            }
            KeepSmooth(dt);
            if (free && input.EscapePressed) Pause();
            else if (free && input.CheckPressed && dive != null) Say($"The speed check flies over the Sanctuary: surface first (hold {K("jump")})", 4);
            else if (free && input.CheckPressed && OnFoot()) StartCheck();
            if (!dressing && OnLand && worn != settings.Trainer) Meanwhile(Dress());
            if (input.EscapePressed && flight != null) EndCheck(false);
            if (atTitle) orbit.Turn(new Vector2(dt * 0.05f, 0), 0); // (slowly round)
            else if (battle == null && flight == null && editor == null) orbit.Turn(input.Look, input.Wheel);
            if (free && input.Playing && flight == null)
            {
                if (input.ActPressed) Act();
                else if (input.DropPressed) SkyDrop();
                else if (input.EditPressed && OnFoot()) AskEdit();
                else if (input.BattlePressed && OnFoot()) AskBattle(herd.NearestReady(Me.X, Me.Z));
                else if (input.Number is { } n) Travel(n);
                else if (input.NextPressed) Travel((stop + 1) % land.World.Habitats.Length);
            }
            if (input.ComputerPressed && battle is RealtimeView live) live.ComputerPlaysBoth = !live.ComputerPlaysBoth;
            if (battle != null && !hud.MenuOpen && tour == null)
            {
                battleKeys.Read(input.Playing, choice.TwoPlayers);
                if (input.EscapePressed && !escaped) Pause();
            }
            Advance(dt);
            if (editor != null && !escaped && !hud.MenuOpen && tour == null) editor.Update(dt);
            RedrawProps();
            Draw(dt);
            if (battle?.Result is { } result && !told) Finished(result);
            else if (told && battle != null && !hud.MenuOpen) EndBattle(); // (Esc on what came of it)
            if (flight?.Done == true) EndCheck(true);
            if (battle == null && dive?.Surfaced == true) GoUp();
            Tell();
        }

        private bool OnFoot()
        {
            if (walk.Carried) Say("Land first", 2);
            return !walk.Carried;
        }

        /// <summary>E: off what carries you, or what is beside you.</summary>
        private void Act()
        {
            if (walk.Mount != null) walk.GetOff();
            else if (walk.Mover.Mode == MoveMode.Lift) input.Jump();
            else if (walk.Mover.Mode == MoveMode.Paraglide && !walk.High) walk.LetGo();
            else if (near != null) OpenWheel(near);
            else if (OverTheReef) Meanwhile(GoDown());
            else if (walk.Chair is { } up) walk.TakeLift(up);
        }

        private void SkyDrop()
        {
            if (dive != null || walk.Mover.Mode == MoveMode.Lift || walk.Mover.Mode == MoveMode.Skydive) return;
            walk.SkyDrop();
            orbit.Snap(); // (no long swoop up)
            Say($"Sky drop!  {K("forward")} glide forward · {K("down")} head down · {K("jump")} opens the wing", 6);
        }

        private void Ride(Resident r)
        {
            walk.Ride(r);
            Say($"Riding {r.Card.Name} · {K("jump")} to take off · {K("land")} to land", 5);
        }

        /// <summary>After Unity's own animations.</summary>
        private void LateUpdate()
        {
            if (!ready) return;
            herd.Late();
            if (battle == null && dive == null) walk.Sit();
        }

        /// <summary>The rules' steps this frame owes.</summary>
        private void Advance(float dt)
        {
            if (paused) return;
            owed = Math.Min(owed + dt, StepSeconds * MostSteps);
            while (owed >= StepSeconds)
            {
                owed -= StepSeconds;
                if (battle != null)
                {
                    if (!hud.MenuOpen || told) battle.Step(battleKeys, StepSeconds); // (a menu stops the battle; after it, its winner goes on)
                    battleKeys.Used();
                }
                else if (dive != null) dive.Step(input.Swim(orbit.Yaw), StepSeconds);
                else walk.Step(flight != null || editor != null ? new MoveInput() : input.Walk(orbit.Yaw), StepSeconds);
                herd.Step(StepSeconds, Me.X, Me.Z, Me.Y);
                input.Used();
            }
        }

        private void Draw(float dt)
        {
            double share = owed / StepSeconds;
            bool elsewhere = battle != null || InArena ? field.arena.Look != null : dive != null; // (in a stadium or the Reef, far from the Sanctuary)
            if (battle == null && dive != null) dive.Draw(share, dt);
            else if (battle == null) walk.Draw(share, dt); // (in a battle the trainer stands behind their Pokémon)
            herd.Draw(share, dt, view.transform.position);
            if (battle != null) battle.Draw(share, hud.MenuOpen && !told ? 0 : dt);
            else if (flight != null) flight.Fly(dt);
            else if (dive != null) orbit.Swim(dive, dt);
            else if (editor == null) orbit.Follow(walk, dt);
            if (battle == null) dive?.Reef.Update(dt, dive.Drawn);

            int count = 0;
            walkers[count++] = Walker(walk.View.Root.position, 0.45f);
            foreach (var r in herd.Residents)
            {
                var at = r.At;
                if (count < walkers.Length && (at - view.transform.position).sqrMagnitude < 900) walkers[count++] = Walker(at, (float)r.Creature.Plan.Radius);
            }
            Shader.SetGlobalVectorArray(Walkers, walkers);
            Shader.SetGlobalFloat(WalkerCount, count);
            if (!elsewhere) grass.Draw(view);
            daylight.Update(dt, battle == null && flight == null && dive == null ? walk.Drawn.y : 0);
            if (!elsewhere) props.Update(view.transform.position, daylight.Dark);
            weather?.Update(view.transform);
            near = battle == null && flight == null && editor == null && !walk.Carried ? herd.InReach(Me.X, Me.Z, Me.Y) : null;
            names.Draw(herd.Present, walk.View.Root.position, view, settings.Names && !atTitle && battle == null && flight == null && editor == null);
            numbers.Draw(view, dt);
            sounds.Update(walk.Mover, daylight.Dark, elsewhere, dt);
            if (battle != null || InArena) field.arena.Dark = daylight.Dark;
            if (InArena) field.arena.Update(dt);
            battleSounds.Update(battle != null ? field.arena.Crowd : 0, battle != null && field.arena.Surf, dt);
            reefSounds?.Update(battle != null ? field.arena.UnderWater : dive != null, battle == null && dive != null ? dive.Mover.Moving : 0, battle == null && dive != null ? dive.Reef.Depth : 0.8f, dt);
        }

        private static Vector4 Walker(Vector3 at, float radius) => new Vector4(at.x, at.y, at.z, radius + 0.25f);

        /// <summary>The wheel, a card or a menu is open: keys pick, E or Esc closes.</summary>
        private void Menu()
        {
            if (settingsMenu.Waiting) return;
            if (atTitle)
            {
                if (input.YesPressed) hud.Close(); // (a gamepad's A: into the Sanctuary)
            }
            else if (input.EscapePressed || input.ActPressed || input.BackPressed) hud.Close();
            else if (input.Way is { } way) hud.Choose(way);
        }

        private void OpenWheel(Resident r)
        {
            input.Playing = false; // (the mouse points now)
            bool follows = r.Creature.State == CreatureState.Follow;
            var what = new List<(string, Action)> { (follows ? "Stay" : "Follow me", () => herd.Follow(r)), ("Pet", () => herd.Pet(r)), ("Card", () => ShowCard(r)), ("Battle", () => AskBattle(r)) };
            if (r.Carries && dive == null) what.Add(("Ride", () => Ride(r)));
            hud.Ask(r.Card.Name, what.ToArray());
        }

        private async void ShowCard(Resident r)
        {
            input.Playing = false;
            var home = Array.Find(land.World.Habitats, h => h.Id == r.Card.Habitat);
            string text = string.Join(" · ", new[] { home == null ? null : $"Lives at the {home.Name.ToLowerInvariant()}", r.Card.Set.Name, r.Card.Set.Number, r.Card.Copies > 1 ? $"{r.Card.Copies} copies" : null }.Where(t => !string.IsNullOrEmpty(t)));
            hud.Card(r.Card.Name, text, r.Picture);
            if (r.Picture != null) return;
            await herd.GetPicture(r);
            if (this != null && hud.MenuOpen && r.Picture != null) hud.Card(r.Card.Name, text, r.Picture);
        }

        /// <summary>1 to 8: to a habitat's sign, looking on into it.</summary>
        private void Travel(int which)
        {
            if (which >= land.World.Habitats.Length) return;
            if (dive != null) GoUp();
            stop = which;
            var habitat = land.World.Habitats[which];
            var (x, z) = land.World.Arrival(habitat);
            walk.Travel(x, z, Math.Atan2(x, z));
            orbit.Yaw = Math.Atan2(-x, -z);
            orbit.Snap();
            Say($"→ {habitat.Name}", 1.6f);
        }

        /// <summary>F8: the same flight as in the three.js game, with nothing written over it.</summary>
        private void StartCheck()
        {
            before = daylight.Now;
            daylight.Set(TimeOfDay.Day, true); // (the same light every time, and as in the three.js game)
            flight = new SpeedFlight(view, land);
            Apply(); // (as many frames as there can be)
            hud.All(false);
        }

        private void EndCheck(bool finished)
        {
            if (finished)
            {
                string page = flight.Save(herd.Residents.Count, $"{settings.PictureName}, sharpness {settings.Scale * 100:0}%");
                Say($"Speed check saved: {page}", 12);
                Application.OpenURL(new Uri(page).AbsoluteUri);
            }
            flight = null;
            Apply();
            daylight.Set(before, true);
            hud.All(true);
            orbit.Snap();
        }

        private void Say(string text, float seconds)
        {
            said = text;
            saidFor = seconds;
        }

        private void Tell()
        {
            saidFor -= Time.unscaledDeltaTime;
            panel.Write(told ? null : battle?.Board);
            hud.Stamina(battle != null ? 100 : Me.Stamina);
            hud.Hint(saidFor > 0 ? said
                : hud.MenuOpen || editor != null ? null
                : battle != null && !choice.RealTime ? null
                : !input.Playing ? "Click to play"
                : battle != null ? $"{input.Keys.Moves} move · {K("jump")} jump · {K("run")} dodge · 1–4 moves · Esc pause"
                : walk.Carried ? InTheAir()
                : near != null ? $"{K("act")}  {near.Card.Name}"
                : dive != null ? InTheReef()
                : OverTheReef ? $"{K("act")}  Dive to the Reef"
                : walk.Chair is { } up ? $"{K("act")}  Ride the lift {(up ? "up" : "down")}"
                : $"{input.Keys.Moves} walk · {K("run")} run · {K("jump")} jump · 1–{Math.Min(8, land.World.Habitats.Length)} travel · {K("drop")} sky drop · {K("time")} time of day{(herd.Ready.Skip(1).Any() ? $" · {K("battle")} battle" : "")} · Esc menu");
        }

        private string InTheAir()
        {
            var p = walk.Mover;
            switch (p.Mode)
            {
                case MoveMode.Lift: return walk.High ? $"{K("jump")}  Jump off and glide" : null;
                case MoveMode.Skydive: return $"{K("forward")} glide forward · {K("back")} spread out · {K("down")} head down · {K("jump")} opens the wing";
                case MoveMode.Paraglide: return walk.High ? $"{K("forward")} faster · {K("back")} slower · {K("left")} {K("right")} turn · {K("down")} descend · {K("land")} land" : $"{K("act")}  Let go";
            }
            return !p.Air ? $"{K("forward")} walk · {K("left")} {K("right")} turn · {K("jump")} take off · {K("act")} get off"
                : p.OverWater ? "Find some land to come down on"
                : $"{K("forward")} {K("back")} faster, slower · {K("left")} {K("right")} turn · {K("jump")} climb · {K("down")} dive · {K("run")} boost · {K("land")} land · {K("act")} let go";
        }
    }
}
