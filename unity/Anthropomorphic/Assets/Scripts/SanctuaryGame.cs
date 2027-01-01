using System;
using System.Linq;
using Anthropomorphic.Game.Battle;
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
        private BattleView battle;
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
            hud = new Hud(screen.rootVisualElement);
            hud.Play += (address, key) => _ = Connect(address, key);
            hud.Closed += () => input.Playing = true;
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
            walk = new Walk(land, await TrainerView.Load(server, trainer, assets, transform));
            orbit = new OrbitCamera(view, land) { Yaw = land.World.Start.Facing + Math.PI };

            hud.Loading("Calling your Pokémon…");
            var roster = await server.Get<Roster>(GameServer.Api + "/roster");
            herd = new Herd(land, server, roster.Cards, assets, transform);
            names = new NamePlates(hud.Names);
            await herd.Bring(FirstModels, Trainer, progress: n => hud.Loading($"Calling your Pokémon… {n}"));
            if (this == null) return;
            sounds = new Sounds(land, transform);
            hud.Playing();
            ready = true;
            input.Playing = true;
            Meanwhile(herd.Bring(AllModels, Trainer, () => battle == null && flight == null && walk.Mover.Moving < 6 && !walk.Mover.Air));
            Meanwhile(herd.BringPictures(Trainer));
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
            if (hud.MenuOpen) Menu();
            else if (!input.Playing && UnityEngine.InputSystem.Mouse.current?.leftButton.wasPressedThisFrame == true) input.Playing = true;

            if (free && input.CheckPressed) StartCheck();
            if (input.EscapePressed && flight != null) EndCheck(false);
            if (battle == null && flight == null) orbit.Turn(input.Look, input.Wheel);
            if (free && input.Playing && flight == null)
            {
                if (input.ActPressed && near != null) OpenWheel(near);
                else if (input.BattlePressed) StartBattle(herd.NearestReady(walk.Mover.X, walk.Mover.Z));
                else if (input.Number is { } n) Travel(n);
            }
            if (input.ComputerPressed && battle != null) battle.ComputerPlaysBoth = !battle.ComputerPlaysBoth;
            Advance(dt);
            Draw(dt);
            if (battle?.Finished == true) EndBattle();
            if (flight?.Done == true) EndCheck(true);
            Tell();
        }

        /// <summary>The rules' steps this frame owes.</summary>
        private void Advance(float dt)
        {
            owed = Math.Min(owed + dt, StepSeconds * MostSteps);
            while (owed >= StepSeconds)
            {
                owed -= StepSeconds;
                if (battle != null) battle.Step(input, StepSeconds);
                else walk.Step(flight != null ? new MoveInput() : input.Walk(orbit.Yaw), StepSeconds);
                herd.Step(StepSeconds, walk.Mover.X, walk.Mover.Z);
                input.Used();
            }
        }

        private void Draw(float dt)
        {
            double share = owed / StepSeconds;
            walk.Draw(share, dt);
            herd.Draw(share, dt, view.transform.position);
            if (battle != null) battle.Draw(share, dt);
            else if (flight != null) flight.Fly(dt);
            else orbit.Follow(walk.Drawn.x, walk.Drawn.y, walk.Drawn.z, dt);

            int count = 0;
            walkers[count++] = Walker(walk.View.Root.position, 0.45f);
            foreach (var r in herd.Residents)
            {
                var at = r.At;
                if (count < walkers.Length && (at - view.transform.position).sqrMagnitude < 900) walkers[count++] = Walker(at, (float)r.Creature.Plan.Radius);
            }
            Shader.SetGlobalVectorArray(Walkers, walkers);
            Shader.SetGlobalFloat(WalkerCount, count);
            grass.Draw(view);
            daylight.Update(dt);
            props.Update(view.transform.position, daylight.Dark);
            near = battle == null && flight == null ? herd.InReach(walk.Mover.X, walk.Mover.Z) : null;
            names.Draw(herd.Residents, walk.View.Root.position, view, battle == null && flight == null);
            sounds.Update(walk.Mover, daylight.Dark, dt);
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
            hud.Ask(r.Card.Name, (follows ? "Stay" : "Follow me", () => herd.Follow(r)), ("Pet", () => herd.Pet(r)), ("Card", () => ShowCard(r)), ("Battle", () => StartBattle(r)));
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

        private void StartBattle(Resident yours)
        {
            if (yours?.Model == null)
            {
                Say("Only a Pokémon whose 3D model is in can battle", 3);
                return;
            }
            var others = herd.Ready.Where(r => r != yours).ToList();
            if (others.Count == 0) return;
            battle = new BattleView(land, assets, view, yours, others[UnityEngine.Random.Range(0, others.Count)], transform);
            walk.View.Root.gameObject.SetActive(false);
        }

        private void EndBattle()
        {
            battle.Close();
            battle = null;
            hud.Battle(null, null);
            walk.View.Root.gameObject.SetActive(true);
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
            if (battle != null) hud.Battle(battle.Battle, battle.News);
            hud.Stamina(battle != null ? 100 : walk.Mover.Stamina);
            hud.Hint(saidFor > 0 ? said
                : hud.MenuOpen ? null
                : !input.Playing ? "Click to play"
                : battle != null ? null
                : near != null ? $"E  {near.Card.Name}"
                : $"WASD walk · Shift run · Space jump · 1–{Math.Min(8, land.World.Habitats.Length)} travel · T time of day{(herd.Ready.Skip(1).Any() ? " · B battle" : "")} · M sound · F3 speed · F8 speed check");
        }
    }
}
