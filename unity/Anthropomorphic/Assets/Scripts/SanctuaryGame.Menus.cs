using System;
using System.Collections.Generic;
using System.Linq;
using Anthropomorphic.Game.Server;
using Anthropomorphic.Game.Settings;
using Anthropomorphic.Game.UI;
using Anthropomorphic.Game.World;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace Anthropomorphic.Game
{
    // The title, the pause menu, the settings, and connecting to a Pokédex.
    public sealed partial class SanctuaryGame
    {
        private GameSettings settings;
        private SettingsMenu settingsMenu;
        private PictureQuality picture;
        private FirstRun firstRun;
        private readonly AutoSharpness sharpness = new AutoSharpness();
        private float sharpFor; // the sharpness that was chosen when it began
        private TitleScreen title;
        private string whose; // the profile's name
        private bool atTitle, paused;
        private Action back; // what a closed menu goes back to, instead of playing
        private int asking; // counts the tries to connect: only the newest goes on

        /// <summary>The name of an action's main key.</summary>
        private string K(string action) => input.Keys.Name(action);

        private void MakeMenus()
        {
            settings = GameSettings.Saved();
            picture = new PictureQuality(view);
            firstRun = new FirstRun(settings);
            side = new SidePanel(screen.rootVisualElement);
            settingsMenu = new SettingsMenu(side, settings, Apply);
            settingsMenu.Check += () =>
            {
                back = null;
                hud.Close();
                if (battle == null && dive == null) Meanwhile(Tour());
                else Say("Go back to the Sanctuary first", 3);
            };
            title = new TitleScreen(screen.rootVisualElement, hud);
            hud.Closed += MenuClosed;
            hud.Link += address => _ = Link(address);
            Apply();
        }

        /// <summary>Carries out the settings.</summary>
        private void Apply()
        {
            if (!settings.Steady || sharpFor != settings.Scale) sharpness.Reset(); // (what the player chose comes first)
            sharpFor = settings.Scale;
            picture.Apply(settings, grass, sharpness.Share, flight != null);
            input.Use(settings.Map, settings.MouseSpeed, settings.FlipUp);
            Sounds.Loudness = settings.Volume;
            readout.Shown = settings.Readout && flight == null;
            if (!readout.Shown) hud.Readout(null);
        }

        /// <summary>A little less sharp while this PC can't keep up, and back. Not while it is measured, and not in the Editor, which is slower than the game.</summary>
        private void KeepSmooth(float dt)
        {
            if (Application.isEditor || !settings.Steady || !settings.Settled || flight != null || tour != null) return;
            if (hud.MenuOpen || starting) sharpness.Settle();
            else if (sharpness.Update(dt, settings)) picture.Sharpness(settings.Scale * sharpness.Share);
        }

        private void MenuClosed()
        {
            if (settingsMenu.Shown) settingsMenu.Closed();
            paused = false;
            atTitle = false;
            var to = back;
            back = null;
            if (to != null) to();
            else input.Playing = ready && editor == null && (battle == null || choice.RealTime); // (a turn-based battle is played with the mouse)
        }

        private void ShowTitle()
        {
            input.Playing = false;
            atTitle = true;
            int n = herd.Residents.Count;
            var ways = new List<(string, string, Action)>
            {
                ("The Sanctuary", "Walk, ride and fly among your Pokémon", () => { }),
                ("PokéBattles", "Send them out against a rival", () => AskBattle(herd.NearestReady(Me.X, Me.Z))),
                ("The Reef", "Dive with your Water types", () => Meanwhile(GoDown())),
                ("Map editor", "Shape the land, or make an arena", AskEdit),
                ("Settings", "Picture, sound, mouse and keys", () => OpenSettings(ShowTitle)),
                ("Another Pokédex", null, OtherKey),
            };
            if (!Application.isEditor) ways.Add(("Quit", null, Application.Quit));
            title.Open($"{(string.IsNullOrEmpty(whose) ? "Your" : whose + "’s")} Pokédex · {n} Pokémon", ways.ToArray());
        }

        private void OpenSettings(Action then)
        {
            input.Playing = false;
            paused = true;
            back = then;
            settingsMenu.Open();
            hud.Open(side.Panel);
        }

        /// <summary>Esc, or the game's window went to the back. Everything waits.</summary>
        private void Pause()
        {
            input.Playing = false;
            paused = true;
            var what = new List<(string, Action)> { ("Go on", () => { }), ("Settings", () => OpenSettings(Pause)) };
            if (battle != null) what.Add(("Leave the battle", EndBattle));
            else
            {
                if (dive != null) what.Add(("Back to the lake", GoUp));
                else if (!walk.Carried) what.Add(("Map editor", AskEdit));
                what.Add(("To the title", () =>
                {
                    if (dive != null) GoUp();
                    ShowTitle();
                }));
            }
            if (!Application.isEditor) what.Add(("Quit", Application.Quit));
            menu.Ask(battle != null ? "The battle waits for you." : "Paused", what.ToArray());
        }

        private void OnApplicationFocus(bool focused)
        {
            if (!focused && ready && tour == null && !hud.MenuOpen && editor == null && flight == null) Pause();
        }

        /// <summary>A key is being chosen in the settings: what is pressed is for that.</summary>
        private bool ChoosingKey()
        {
            if (settingsMenu?.Waiting != true) return false;
            settingsMenu.Take(Player.PlayerInput.AnyKey());
            return true;
        }

        private void ChangeWindow()
        {
            settings.Window = Screen.fullScreenMode != FullScreenMode.Windowed; // (Alt+Enter changes it too)
            settings.Save();
            PictureQuality.Fill(settings.Window);
        }

        /// <summary>Connects without a key to copy: the Pokédex opens in the browser, and you say yes there.</summary>
        private async Awaitable Link(string address)
        {
            int mine = ++asking;
            hud.Problem(null);
            try
            {
                var to = new GameServer(address, "");
                var asked = await to.Post<ConnectRequest>(GameServer.Api + "/connect", () => new JObject { ["name"] = "Anthropómorphic (Unity)" });
                if (mine != asking) return;
                hud.Code(asked.Code);
                Application.OpenURL($"{to.Address}/#/connect/{asked.Code}");
                while (true)
                {
                    await Awaitable.WaitForSecondsAsync(2, destroyCancellationToken);
                    if (mine != asking) return;
                    var answer = await to.Post<ConnectAnswer>(GameServer.Api + "/connect/answer", () => new JObject { ["secret"] = asked.Secret });
                    if (mine != asking) return;
                    if (answer.State == "waiting") continue;
                    if (answer.State == "ready") await Connect(address, answer.Key);
                    else hud.Problem(answer.State == "refused" ? "The Pokédex was told no. Ask again if that was a mistake." : "The code ran out. Ask again.");
                    return;
                }
            }
            catch (OperationCanceledException) { } // (play was stopped)
            catch (ServerException e)
            {
                if (mine == asking) hud.Problem(e.KeyRefused ? "This Pokédex is older than the game. Open it once so it updates itself, then try again. Or type in a key." : e.Message);
            }
        }
    }
}
