using System;
using System.Collections.Generic;
using System.Linq;
using Anthropomorphic.Game.Battle;
using Anthropomorphic.Game.Battle.Arenas;
using Anthropomorphic.Game.Creatures;
using Anthropomorphic.Game.Player;
using Anthropomorphic.Game.Reef;
using Anthropomorphic.Game.Server;
using Anthropomorphic.Game.UI;
using Anthropomorphic.Rules.RealTime;
using UnityEngine;

namespace Anthropomorphic.Game
{
    // PokéBattles: choosing one, going there, and coming back.
    public sealed partial class SanctuaryGame
    {
        private IBattleView battle;
        private BattleStage stage;
        private BattleSounds battleSounds;
        private BattlePanel panel;
        private BattleMenu menu;
        private Numbers numbers;
        private TrainerView rivalTrainer;
        private (string id, Arena arena) field;
        private ArenaPieces pieces; // of an arena someone made
        private ArenaInfo[] made = Array.Empty<ArenaInfo>();
        private WeatherView weather;
        private (Resident yours, Resident theirs) fighters;
        private bool told; // how the battle ended
        private readonly BattleKeys battleKeys = new BattleKeys();
        private BattleChoice choice;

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
            if (dive != null) choice.Arena = "reef";
            var arenas = Places();
            if (!arenas.Exists(a => a.id == choice.Arena)) choice.Arena = "meadow"; // (deleted, or another Pokédex's)
            int before = last == null ? -1 : others.IndexOf(last);
            menu.Open(yours.Card.Name, others.ConvertAll(r => r.Card.Name), before < 0 ? (int?)null : before, choice, arenas, which =>
                Meanwhile(StartBattle(yours, others[which ?? UnityEngine.Random.Range(0, others.Count)])));
        }

        private async Awaitable StartBattle(Resident yours, Resident theirs)
        {
            choice.Save();
            input.Playing = false;
            ArenaDetails own;
            try { own = await OwnArena(choice); }
            catch (ServerException e)
            {
                Say(e.Message, 6);
                input.Playing = true;
                return;
            }
            await OpenField(choice.Base);
            pieces?.Close();
            pieces = own == null ? null : new ArenaPieces(field.arena, assets, transform, nature);
            pieces?.Show(own.Pieces);
            told = false;
            daylight.In(field.arena.Look, WeatherLook.Of(choice.Falls));
            weather = new WeatherView(choice.Falls, assets, transform);
            stage = new BattleStage(field.arena, assets, view, yours, theirs, ArenaRules.Of(choice.Base).Radius + 1.2, battleSounds, transform);
            stage.Pop += numbers.Pop;
            stage.Add(0, walk.View);
            if (rivalTrainer != null) stage.Add(1, rivalTrainer);
            fighters = (yours, theirs);
            battle = choice.RealTime ? new RealtimeView(stage, yours, theirs, choice) : (IBattleView)new TurnView(stage, yours, theirs, choice);
            input.Playing = choice.RealTime;
        }

        /// <summary>The game's arenas, and those made in the editor.</summary>
        private List<(string id, string name, string about)> Places()
        {
            var all = BattleChoice.Arenas.ToList();
            all.AddRange(made.Select(a => (a.Id, a.Name, $"Your own arena, on the {BattleChoice.Arenas.FirstOrDefault(b => b.id == a.Base).name ?? "plaza"}.")));
            return all;
        }

        /// <summary>Goes to the chosen arena's base and, when someone made it, asks what stands there.</summary>
        private async Awaitable<ArenaDetails> OwnArena(BattleChoice chosen)
        {
            var own = Array.Find(made, a => a.Id == chosen.Arena);
            chosen.Base = own?.Base ?? chosen.Arena;
            chosen.Obstacles = Array.Empty<Obstacle>();
            if (own == null) return null;
            var details = await server.Get<ArenaDetails>($"{GameServer.Api}/arenas/{own.Id}");
            chosen.Obstacles = Array.ConvertAll(details.Obstacles, o => new Obstacle(o.X, o.Z, o.Radius, o.Height ?? double.PositiveInfinity));
            return details;
        }

        /// <summary>Makes one of the game's arenas ready. (A stadium is kept until another place is chosen.)</summary>
        private async Awaitable OpenField(string id)
        {
            if (field.arena?.Look != null && field.id == id) return;
            field.arena?.Close();
            field = default;
            bool underWater = id == "reef";
            if (underWater || Stadium.Exists(id)) await Tell(underWater ? "Diving down to the Reef…" : id == "beach" ? "Off to the beach…" : "Opening the stadium…");
            if (underWater) reefSounds ??= new ReefSounds(transform);
            var stadium = Stadium.Of(id, (float)ArenaRules.Of(id).Radius);
            field = (id, underWater ? new Arena(view.transform, assets, transform) : stadium == null ? new Arena(land, daylight.Dark) : new Arena(stadium, assets, transform));
            hud.Playing();
        }

        private void Finished(string result)
        {
            told = true;
            input.Playing = false;
            var (yours, theirs) = fighters;
            menu.Ask(result,
                ("Same battle again", () => { EndBattle(); Meanwhile(StartBattle(yours, theirs)); }),
                ("Choose another battle", () => { EndBattle(); AskBattle(yours, theirs); }),
                (dive != null ? "Back to the Reef" : "Back to the Sanctuary", EndBattle));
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
            pieces?.Close();
            pieces = null;
            panel.Write(null);
            daylight.In(dive?.Reef.Look, WeatherLook.None);
            rivalTrainer?.Root.gameObject.SetActive(false);
            input.Playing = true;
            orbit.Snap();
        }
    }
}
