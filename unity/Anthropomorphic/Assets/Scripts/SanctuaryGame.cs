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
        private const int MostCreatures = 8;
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
        private BattleView battle;
        private SpeedFlight flight;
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
            assets.LightFromSky();
            hud = new Hud(screen.rootVisualElement);
            hud.Play += (address, key) => _ = Connect(address, key);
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
            herd = new Herd(land);
            await herd.Load(server, roster.Cards, MostCreatures, transform, n => hud.Loading($"Calling your Pokémon… {n}"));
            if (this == null) return;
            hud.Playing();
            ready = true;
            input.Playing = true;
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
            if (!input.Playing && UnityEngine.InputSystem.Mouse.current?.leftButton.wasPressedThisFrame == true) input.Playing = true;

            if (input.CheckPressed && battle == null && flight == null) StartCheck();
            if (input.EscapePressed && flight != null) EndCheck(false);
            if (battle == null && flight == null) orbit.Turn(input.Look, input.Wheel);
            if (input.BattlePressed && battle == null && flight == null) StartBattle();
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
            herd.Draw(share, dt);
            if (battle != null) battle.Draw(share, dt);
            else if (flight != null) flight.Fly(dt);
            else orbit.Follow(walk.Drawn.x, walk.Drawn.y, walk.Drawn.z, dt);

            int count = 0;
            walkers[count++] = Walker(walk.View.Root.position, 0.45f);
            foreach (var r in herd.Residents) if (count < walkers.Length) walkers[count++] = Walker(r.Model.Stand.transform.position, (float)r.Creature.Plan.Radius);
            Shader.SetGlobalVectorArray(Walkers, walkers);
            Shader.SetGlobalFloat(WalkerCount, count);
            grass.Draw(view);
            props.Follow(view.transform.position);
        }

        private static Vector4 Walker(Vector3 at, float radius) => new Vector4(at.x, at.y, at.z, radius + 0.25f);

        private void StartBattle()
        {
            if (herd.Residents.Count < 2) return;
            var yours = herd.Nearest(walk.Mover.X, walk.Mover.Z);
            var others = herd.Residents.Where(r => r != yours).ToList();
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
                : !input.Playing ? "Click to play"
                : battle != null ? null
                : herd.Residents.Count < 2 ? "WASD walk · Shift run · Space jump · Two cards with a 3D model start a battle"
                : "WASD walk · Shift run · Space jump · B battle · F3 speed · F8 speed check");
        }
    }
}
