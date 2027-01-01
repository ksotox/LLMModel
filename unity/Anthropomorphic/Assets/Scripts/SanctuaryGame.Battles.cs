using System;
using System.Linq;
using Anthropomorphic.Game.Battle;
using Anthropomorphic.Game.Battle.Arenas;
using Anthropomorphic.Game.Creatures;
using Anthropomorphic.Game.Player;
using Anthropomorphic.Game.Reef;
using Anthropomorphic.Game.UI;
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
                bool underWater = choice.Arena == "reef";
                if (underWater || Stadium.Exists(choice.Arena)) await Tell(underWater ? "Diving down to the Reef…" : choice.Arena == "beach" ? "Off to the beach…" : "Opening the stadium…");
                if (underWater) reefSounds ??= new ReefSounds(transform);
                var stadium = Stadium.Of(choice.Arena, (float)Rules.RealTime.ArenaRules.Of(choice.Arena).Radius);
                field = (choice.Arena, underWater ? new Arena(view.transform, assets, transform) : stadium == null ? new Arena(land, daylight.Dark) : new Arena(stadium, assets, transform));
                hud.Playing();
            }
            told = false;
            daylight.In(field.arena.Look, WeatherLook.Of(choice.Falls));
            weather = new WeatherView(choice.Falls, assets, transform);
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
            panel.Write(null);
            daylight.In(dive?.Reef.Look, WeatherLook.None);
            rivalTrainer?.Root.gameObject.SetActive(false);
            input.Playing = true;
            orbit.Snap();
        }
    }
}
