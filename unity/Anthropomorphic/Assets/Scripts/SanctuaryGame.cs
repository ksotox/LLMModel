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
    public sealed class SanctuaryGame : MonoBehaviour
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
        private PropsView props;
        private Walk walk;
        private OrbitCamera orbit;
        private Herd herd;
        private NamePlates names;
        private Sounds sounds;
        private Daylight daylight;
        private Resident near;
        private IBattleView battle;
        private BattleStage stage;
        private BattleSounds battleSounds;
        private BattlePanel panel;
        private BattleMenu menu;
        private Numbers numbers;
        private TrainerView rivalTrainer;
        private (string id, Arena arena) field;
        private WeatherView weather;
        private (Resident yours, Resident theirs) fighters;
        private bool told; // how the battle ended
        private readonly BattleKeys battleKeys = new BattleKeys();
        private BattleChoice choice;
        private SpeedFlight flight;
        private TimeOfDay before; // the speed check
        private string said;
        private float saidFor;
        private double owed;
        private bool ready;

        /// <summary>For the project's set-up, which makes the scene.</summary>
        public void Wire(GameAssets with, Camera through, UIDocument on)
        {
            assets = with;
            view = through;
            screen = on;
        }

        private void Start()
        {
            daylight = new Daylight(assets);
            choice = BattleChoice.Saved();
            hud = new Hud(screen.rootVisualElement);
            hud.Play += (address, key) => _ = Connect(address, key);
            hud.Closed += () => input.Playing = battle == null || choice.RealTime; // (a turn-based battle is played with the mouse)
            panel = new BattlePanel(screen.rootVisualElement, move => battle?.Pick(move));
            menu = new BattleMenu(screen.rootVisualElement, hud);
            numbers = new Numbers(hud.Names);
            Shader.SetGlobalVector(Wind, new Vector4(0.83f, 0.56f, 1, 0.6f));
            if (GameServer.SavedKey != "") _ = Connect(GameServer.SavedAddress, GameServer.SavedKey);
            else hud.AskForServer(GameServer.SavedAddress, "", null);
        }

        private void OnDestroy()
        {
            input.Playing = false;
            ground?.Dispose();
            grass?.Dispose();
        }

        private async Awaitable Connect(string address, string key)
        {
            hud.Loading("Looking for your Pokédex…");
            try
            {
                var server = new GameServer(address, key);
                await server.Connect();
                server.Remember();
                await Build(server);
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
            foreach (Transform made in transform) Destroy(made.gameObject);
            ground?.Dispose();
            grass?.Dispose();
            ground = null;
            grass = null;
            props = null;
            field = default;
            rivalTrainer = null;
            ready = false;
            hud.AskForServer(address, key, why);
        }

        private async Awaitable Build(GameServer server)
        {
            hud.Loading("Building the Sanctuary…");
            var world = await server.Get<SanctuaryWorld>(GameServer.Api + "/world/sanctuary");
            land = new Land(world, Floats(await server.GetBytes(world.Ground.Heights.Url)));
            ground = new GroundView(land, assets, transform);
            await Awaitable.NextFrameAsync(destroyCancellationToken);
            var nature = new NatureView(land, assets, transform);
            props = new PropsView(land, assets, nature, transform);
            grass = new GrassField(assets);

            hud.Loading("Getting your trainer ready…");
            var list = await server.Get<AssetList>(GameServer.Api + "/assets");
            var trainers = list.Assets.Where(a => a.Kind == "trainer").ToArray();
            var trainer = trainers.FirstOrDefault(a => a.Url.Contains("iris")) ?? trainers.FirstOrDefault();
            walk = new Walk(land, await TrainerView.Load(server, trainer, assets, transform), assets, transform);
            orbit = new OrbitCamera(view, land) { Yaw = land.World.Start.Facing + Math.PI };

            hud.Loading("Calling your Pokémon…");
            var roster = await server.Get<Roster>(GameServer.Api + "/roster");
            herd = new Herd(land, server, roster.Cards, assets, transform);
            names = new NamePlates(hud.Names);
            await herd.Bring(FirstModels, Trainer, progress: n => hud.Loading($"Calling your Pokémon… {n}"));
            if (this == null) return;
            sounds = new Sounds(land, transform);
            battleSounds = new BattleSounds(transform);
            hud.Playing();
            ready = true;
            input.Playing = true;
            Meanwhile(herd.Bring(AllModels, Trainer, () => battle == null && flight == null && walk.Mover.Moving < 6 && !walk.InTheAir));
            Meanwhile(herd.BringPictures(Trainer));
            Meanwhile(BringRival(server, trainers.LastOrDefault(t => t != trainer) ?? trainer));
        }

        /// <summary>The other side's trainer, out of sight until a battle.</summary>
        private async Awaitable BringRival(GameServer server, AssetInfo trainer)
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
            input.Read();
            if (input.ReadoutPressed)
            {
                readout.Shown = !readout.Shown;
                if (!readout.Shown) hud.Readout(null);
            }
            if (!ready) return;
            if (input.SoundPressed)
            {
                Sounds.On = !Sounds.On;
                Say(Sounds.On ? "Sound on" : "Sound off", 2);
            }
            bool free = !hud.MenuOpen && battle == null && flight == null; // (as it was before this frame's keys: one press does one thing)
            if (input.TimePressed && flight == null)
            {
                daylight.Next();
                Say(daylight.Now.ToString(), 2);
            }
            bool escaped = hud.MenuOpen;
            if (hud.MenuOpen) Menu();
            else if (!input.Playing && (battle == null || choice.RealTime) && UnityEngine.InputSystem.Mouse.current?.leftButton.wasPressedThisFrame == true) input.Playing = true;

            if (free && input.CheckPressed && OnFoot()) StartCheck();
            if (input.EscapePressed && flight != null) EndCheck(false);
            if (battle == null && flight == null) orbit.Turn(input.Look, input.Wheel);
            if (free && input.Playing && flight == null)
            {
                if (input.ActPressed) Act();
                else if (input.DropPressed) SkyDrop();
                else if (input.BattlePressed && OnFoot()) AskBattle(herd.NearestReady(walk.Mover.X, walk.Mover.Z));
                else if (input.Number is { } n) Travel(n);
            }
            if (input.ComputerPressed && battle is RealtimeView live) live.ComputerPlaysBoth = !live.ComputerPlaysBoth;
            if (battle != null && !hud.MenuOpen)
            {
                battleKeys.Read(input.Playing, choice.TwoPlayers);
                if (input.EscapePressed && !escaped) Pause();
            }
            Advance(dt);
            Draw(dt);
            if (battle?.Result is { } result && !told) Finished(result);
            else if (told && battle != null && !hud.MenuOpen) EndBattle(); // (Esc on what came of it)
            if (flight?.Done == true) EndCheck(true);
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
            else if (walk.Chair is { } up) walk.TakeLift(up);
        }

        private void SkyDrop()
        {
            if (walk.Mover.Mode == MoveMode.Lift || walk.Mover.Mode == MoveMode.Skydive) return;
            walk.SkyDrop();
            orbit.Snap(); // (no long swoop up)
            Say("Sky drop!  W glide forward · Ctrl head down · Space opens the wing", 6);
        }

        private void Ride(Resident r)
        {
            walk.Ride(r);
            Say($"Riding {r.Card.Name} · Space to take off · X to land", 5);
        }

        /// <summary>After Unity's own animations.</summary>
        private void LateUpdate()
        {
            if (!ready) return;
            herd.Late();
            if (battle == null) walk.Sit();
        }

        /// <summary>The rules' steps this frame owes.</summary>
        private void Advance(float dt)
        {
            owed = Math.Min(owed + dt, StepSeconds * MostSteps);
            while (owed >= StepSeconds)
            {
                owed -= StepSeconds;
                if (battle != null)
                {
                    if (!hud.MenuOpen || told) battle.Step(battleKeys, StepSeconds); // (a menu stops the battle; after it, its winner goes on)
                    battleKeys.Used();
                }
                else walk.Step(flight != null ? new MoveInput() : input.Walk(orbit.Yaw), StepSeconds);
                herd.Step(StepSeconds, walk.Mover.X, walk.Mover.Z);
                input.Used();
            }
        }

        private void Draw(float dt)
        {
            double share = owed / StepSeconds;
            bool elsewhere = field.arena?.Look != null && battle != null; // (in a stadium, far from the Sanctuary)
            if (battle == null) walk.Draw(share, dt); // (in a battle the trainer stands behind their Pokémon)
            herd.Draw(share, dt, view.transform.position);
            if (battle != null) battle.Draw(share, hud.MenuOpen && !told ? 0 : dt);
            else if (flight != null) flight.Fly(dt);
            else orbit.Follow(walk, dt);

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
            daylight.Update(dt, battle == null && flight == null ? walk.Drawn.y : 0);
            if (!elsewhere) props.Update(view.transform.position, daylight.Dark);
            weather?.Update(view.transform);
            near = battle == null && flight == null && !walk.Carried ? herd.InReach(walk.Mover.X, walk.Mover.Z) : null;
            names.Draw(herd.Residents, walk.View.Root.position, view, battle == null && flight == null);
            numbers.Draw(view, dt);
            sounds.Update(walk.Mover, daylight.Dark, elsewhere, dt);
            battleSounds.Update(battle != null ? field.arena.Crowd : 0, dt);
        }

        private static Vector4 Walker(Vector3 at, float radius) => new Vector4(at.x, at.y, at.z, radius + 0.25f);

        /// <summary>The wheel or a card is open: keys pick, E or Esc closes.</summary>
        private void Menu()
        {
            if (input.EscapePressed || input.ActPressed) hud.Close();
            else if (input.Way is { } way) hud.Choose(way);
        }

        private void OpenWheel(Resident r)
        {
            input.Playing = false; // (the mouse points now)
            bool follows = r.Creature.State == CreatureState.Follow;
            var what = new List<(string, Action)> { (follows ? "Stay" : "Follow me", () => herd.Follow(r)), ("Pet", () => herd.Pet(r)), ("Card", () => ShowCard(r)), ("Battle", () => AskBattle(r)) };
            if (r.Carries) what.Add(("Ride", () => Ride(r)));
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
            var habitat = land.World.Habitats[which];
            var (x, z) = land.World.Arrival(habitat);
            walk.Travel(x, z, Math.Atan2(x, z));
            orbit.Yaw = Math.Atan2(-x, -z);
            orbit.Snap();
            Say($"→ {habitat.Name}", 1.6f);
        }

        /// <summary>Against whom, where and how.</summary>
        private void AskBattle(Resident yours, Resident last = null)
        {
            if (yours?.Model == null)
            {
                Say("Only a Pokémon whose 3D model is in can battle", 3);
                return;
            }
            var others = herd.Ready.Where(r => r != yours).ToList();
            if (others.Count == 0)
            {
                Say("A battle takes two Pokémon with a 3D model", 3);
                return;
            }
            input.Playing = false;
            int before = last == null ? -1 : others.IndexOf(last);
            menu.Open(yours.Card.Name, others.ConvertAll(r => r.Card.Name), before < 0 ? (int?)null : before, choice, which =>
                Meanwhile(StartBattle(yours, others[which ?? UnityEngine.Random.Range(0, others.Count)])));
        }

        private async Awaitable StartBattle(Resident yours, Resident theirs)
        {
            choice.Save();
            input.Playing = false;
            if (field.arena?.Look == null || field.id != choice.Arena) // (a stadium is kept until another place is chosen)
            {
                field.arena?.Close();
                field = default;
                if (Stadium.Exists(choice.Arena))
                {
                    hud.Loading("Opening the stadium…");
                    await Awaitable.NextFrameAsync(destroyCancellationToken);
                    await Awaitable.NextFrameAsync(destroyCancellationToken); // (so it is on the screen)
                }
                double radius = Rules.RealTime.ArenaRules.Of(choice.Arena).Radius;
                var stadium = Stadium.Of(choice.Arena, (float)radius);
                field = (choice.Arena, stadium == null ? new Arena(land, daylight.Dark) : new Arena(stadium, assets, transform));
                hud.Playing();
            }
            told = false;
            daylight.In(field.arena.Look, WeatherLook.Of(choice.Sky));
            weather = new WeatherView(choice.Sky, assets, transform);
            stage = new BattleStage(field.arena, assets, view, yours, theirs, Rules.RealTime.ArenaRules.Of(choice.Arena).Radius + 1.2, battleSounds, transform);
            stage.Pop += numbers.Pop;
            stage.Add(0, walk.View);
            if (rivalTrainer != null) stage.Add(1, rivalTrainer);
            fighters = (yours, theirs);
            battle = choice.RealTime ? new RealtimeView(stage, yours, theirs, choice) : (IBattleView)new TurnView(stage, yours, theirs, choice);
            input.Playing = choice.RealTime;
        }

        private void Finished(string result)
        {
            told = true;
            input.Playing = false;
            var (yours, theirs) = fighters;
            menu.Ask(result,
                ("Same battle again", () => { EndBattle(); Meanwhile(StartBattle(yours, theirs)); }),
                ("Choose another battle", () => { EndBattle(); AskBattle(yours, theirs); }),
                ("Back to the Sanctuary", EndBattle));
        }

        private void Pause()
        {
            input.Playing = false;
            menu.Ask("The battle waits for you.", ("Go on", () => { }), ("Leave the battle", EndBattle));
        }

        private void EndBattle()
        {
            stage.Close();
            stage = null;
            battle = null;
            weather.Close();
            weather = null;
            panel.Write(null);
            daylight.In(null, WeatherLook.None);
            rivalTrainer?.Root.gameObject.SetActive(false);
            input.Playing = true;
            orbit.Snap();
        }

        /// <summary>F8: the same flight as in the three.js game, with nothing written over it.</summary>
        private void StartCheck()
        {
            before = daylight.Now;
            daylight.Set(TimeOfDay.Day, true); // (the same light every time, and as in the three.js game)
            flight = new SpeedFlight(view, land);
            readout.Shown = false;
            hud.Readout(null);
            hud.All(false);
        }

        private void EndCheck(bool finished)
        {
            if (finished)
            {
                string page = flight.Save(herd.Residents.Count);
                Say($"Speed check saved: {page}", 12);
                Application.OpenURL(new Uri(page).AbsoluteUri);
            }
            flight = null;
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
            hud.Stamina(battle != null ? 100 : walk.Mover.Stamina);
            hud.Hint(saidFor > 0 ? said
                : hud.MenuOpen ? null
                : battle != null && !choice.RealTime ? null
                : !input.Playing ? "Click to play"
                : battle != null ? "WASD move · Space jump · Shift dodge · 1–4 moves · Esc pause"
                : walk.Carried ? InTheAir()
                : near != null ? $"E  {near.Card.Name}"
                : walk.Chair is { } up ? $"E  Ride the lift {(up ? "up" : "down")}"
                : $"WASD walk · Shift run · Space jump · 1–{Math.Min(8, land.World.Habitats.Length)} travel · G sky drop · T time of day{(herd.Ready.Skip(1).Any() ? " · B battle" : "")} · M sound · F3 speed · F8 speed check");
        }

        private string InTheAir()
        {
            var p = walk.Mover;
            switch (p.Mode)
            {
                case MoveMode.Lift: return walk.High ? "Space  Jump off and glide" : null;
                case MoveMode.Skydive: return "W glide forward · S spread out · Ctrl head down · Space opens the wing";
                case MoveMode.Paraglide: return walk.High ? "W faster · S slower · A D turn · Ctrl descend · X land" : "E  Let go";
            }
            return !p.Air ? "W walk · A D turn · Space take off · E get off"
                : p.OverWater ? "Find some land to come down on"
                : "W S faster, slower · A D turn · Space climb · Ctrl dive · Shift boost · X land · E let go";
        }
    }
}
