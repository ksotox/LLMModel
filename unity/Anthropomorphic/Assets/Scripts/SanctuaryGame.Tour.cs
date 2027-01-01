using System;
using System.Linq;
using Anthropomorphic.Game.Battle;
using Anthropomorphic.Game.Check;
using Anthropomorphic.Game.Creatures;
using Anthropomorphic.Game.Player;
using Anthropomorphic.Game.Server;
using Anthropomorphic.Game.World;
using Anthropomorphic.Rules.Movement;
using UnityEngine;

namespace Anthropomorphic.Game
{
    // Checking everything: the game plays through all it has by itself, and saves one page with pictures, speed and errors.
    public sealed partial class SanctuaryGame
    {
        /// <summary>Set (to 1) by the Editor's menu: check everything once the game has started.</summary>
        public const string TourSetting = "check everything";

        private ErrorLog errors;
        private CheckPage tour; // while it goes on
        private bool tourStopped;

        /// <summary>Once the nearest Pokémon have their models (or two minutes have passed), so that there is something to see.</summary>
        private async Awaitable CheckSoon()
        {
            for (float waited = 0; waited < 120 && herd.Ready.Count() < Math.Min(AllModels, herd.Residents.Count); waited += Time.unscaledDeltaTime)
                await Awaitable.NextFrameAsync(destroyCancellationToken);
            await Tour();
        }

        private async Awaitable Tour()
        {
            if (tour != null || !ready) return;
            tour = new CheckPage(errors);
            tourStopped = false;
            var time = daylight.Now;
            string chosen = JsonUtility.ToJson(choice);
            var hands = input.Robot = new PlayerInput.Hands();
            try
            {
                await InTheSanctuary(hands);
                await Flying(hands);
                await WithAPokemon();
                await UnderWater(hands);
                await Battles();
                await Menus();
            }
            catch (OperationCanceledException) { } // (Esc, or play was stopped)
            if (this == null) return;
            Home();
            input.Robot = null;
            JsonUtility.FromJsonOverwrite(chosen, choice);
            choice.Save();
            daylight.Set(time, true);
            string page = tour.Save($"{Screen.width} × {Screen.height} · picture: {settings.PictureName} · {herd.Residents.Count} Pokémon, {herd.Ready.Count()} with models{(tourStopped ? " · stopped before the end" : "")}");
            int problems = tour.Problems;
            tour = null;
            Say($"{(problems == 0 ? "Checked" : $"Checked, {problems} with problems")}: {page}", 15);
            Application.OpenURL(new Uri(page).AbsoluteUri);
        }

        /// <summary>One part: does something, lets it settle, takes its picture. What goes wrong is written down, and the next part begins at the plaza.</summary>
        private async Awaitable Part(string name, Func<Awaitable> act, float settle = 2)
        {
            tour.Begin(name);
            try
            {
                if (act != null) await act();
                await For(settle, true);
                await Awaitable.EndOfFrameAsync(destroyCancellationToken);
                tour.Picture();
            }
            catch (OperationCanceledException) { throw; }
            catch (Exception e)
            {
                tour.Failed($"{e.GetType().Name}: {e.Message}\n{Rules.Checkup.Own(e.StackTrace)}".Trim());
                Home();
            }
            finally { tour?.End(); }
        }

        private Awaitable Part(string name, Action act, float settle = 2) => Part(name, async () => act(), settle);

        private async Awaitable For(float seconds, bool counts = false)
        {
            while (seconds > 0)
            {
                await Awaitable.NextFrameAsync(destroyCancellationToken);
                if (tourStopped) throw new OperationCanceledException();
                seconds -= Time.unscaledDeltaTime;
                if (counts) tour.Frame(Time.unscaledDeltaTime);
            }
        }

        /// <summary>Waits until it is so; after too long, says so and goes on.</summary>
        private async Awaitable Until(Func<bool> so, float most, string what)
        {
            float waited = 0;
            while (!so())
            {
                if (waited > most)
                {
                    tour.Note($"Waited {most:0} s for {what}, in vain.");
                    return;
                }
                await For(0.1f);
                waited += 0.1f;
            }
        }

        /// <summary>Out of everything, standing on the plaza.</summary>
        private void Home()
        {
            back = null;
            if (hud.MenuOpen) hud.Close();
            if (battle != null) EndBattle();
            if (editor != null) CloseEditor();
            if (dive != null) GoUp();
            input.Robot?.Rest();
            ToTheStart();
        }

        private void ToTheStart()
        {
            var start = land.World.Start;
            walk.Travel(start.X, start.Z, start.Facing);
            orbit.Yaw = start.Facing + Math.PI;
            orbit.Snap();
        }

        private async Awaitable InTheSanctuary(PlayerInput.Hands hands)
        {
            await Part("The title", ShowTitle);
            hud.Close();
            await Part("The plaza by day", () =>
            {
                daylight.Set(TimeOfDay.Day, true);
                ToTheStart();
            }, 4);
            for (int i = 0; i < land.World.Habitats.Length; i++)
            {
                int which = i;
                await Part($"{land.World.Habitats[i].Name}, by day", () => Travel(which));
            }
            await Part("The plaza in the evening", () =>
            {
                daylight.Set(TimeOfDay.Evening, true);
                ToTheStart();
            });
            await Part("The plaza at night", () => daylight.Set(TimeOfDay.Night, true));
            for (int i = 0; i < land.World.Habitats.Length; i++)
            {
                int which = i;
                await Part($"{land.World.Habitats[i].Name}, at night", () => Travel(which), 1.5f);
            }
            daylight.Set(TimeOfDay.Day, true);
            ToTheStart();
            await Part("Running", async () =>
            {
                (hands.Forward, hands.Run) = (1, true);
                await For(1.5f);
            }, 1);
            await Part("In the middle of a jump", input.Jump, 0.3f);
            hands.Rest();
            var lake = Array.Find(land.World.Waters, w => w.Id == "lake");
            if (lake != null)
                await Part("Swimming", () =>
                {
                    walk.Travel(lake.X, lake.Z, 0);
                    hands.Forward = 0.6;
                });
            Home();
        }

        private async Awaitable Flying(PlayerInput.Hands hands)
        {
            if (land.Lift != null)
            {
                await Part("On the ski lift", async () =>
                {
                    walk.TakeLift(true);
                    await Until(() => walk.High, 25, "the chair to be high up");
                    await For(12); // (well up the mountain)
                });
                await Part("Under the paraglider", async () =>
                {
                    input.Jump();
                    await Until(() => walk.Mover.Mode == MoveMode.Paraglide, 5, "the wing");
                    (hands.Forward, hands.Right) = (1, 0.4);
                }, 3);
                await Part("Landed again", async () =>
                {
                    hands.Rest();
                    hands.Lands = true;
                    await Until(() => !walk.Carried, 45, "the landing");
                    hands.Rest();
                }, 1);
            }
            await Part("The sky drop", SkyDrop);
            await Part("The sky drop, head down", () => hands.Dives = true, 1);
            hands.Rest();
            Home();
            var flyer = herd.Ready.FirstOrDefault(r => r.Carries);
            if (flyer == null) return;
            await Part($"On {flyer.Card.Name}'s back", () => Ride(flyer));
            await Part($"Flying on {flyer.Card.Name}", async () =>
            {
                input.Jump();
                (hands.Forward, hands.Jumps) = (1, true);
                await For(4);
                hands.Jumps = false;
            });
            await Part($"{flyer.Card.Name}, diving", async () =>
            {
                hands.Jumps = true;
                await For(3);
                (hands.Jumps, hands.Dives) = (false, true);
            }, 1);
            Home();
        }

        private async Awaitable WithAPokemon()
        {
            var friend = herd.NearestReady(walk.Mover.X, walk.Mover.Z);
            if (friend == null) return;
            void Beside()
            {
                var c = friend.Creature;
                double away = c.Plan.Radius + 1.2;
                walk.Travel(c.X + away, c.Z, -Math.PI / 2);
                orbit.Yaw = Math.PI / 4;
                orbit.Snap();
            }
            await Part($"Beside {friend.Card.Name}", Beside);
            await Part("What to do with it", () => OpenWheel(friend), 1);
            hud.Close();
            await Part("Its card", async () =>
            {
                ShowCard(friend);
                await For(3);
            }, 1);
            hud.Close();
            await Part("Petting it", () => herd.Pet(friend), 0.6f);
            Home();
        }

        private async Awaitable UnderWater(PlayerInput.Hands hands)
        {
            await Part("Down in the Reef", async () =>
            {
                await GoDown();
                await For(4);
            });
            for (int i = 1; i <= 3 && dive != null; i++)
            {
                await Part($"Through the Reef, {i}", async () =>
                {
                    (hands.Forward, hands.Right, hands.Run) = (1, 0.35, true);
                    await For(4);
                }, 1);
            }
            Home();
        }

        private async Awaitable Battles()
        {
            var ready = herd.Ready.ToList();
            if (ready.Count < 2) return;
            int fought = 0;
            async Awaitable Fight(string arena, string sky, string style)
            {
                (choice.Arena, choice.Sky, choice.Style, choice.Against, choice.Level) = (arena, sky, style, "computer", "normal");
                int first = fought++ * 2 % ready.Count;
                await StartBattle(ready[first], ready[(first + 1) % ready.Count]);
                if (battle == null) throw new InvalidOperationException($"No battle began. {said}");
                if (battle is RealtimeView live) live.ComputerPlaysBoth = true;
            }
            for (int i = 0; i < BattleChoice.Arenas.Length; i++)
            {
                var (place, weather) = (BattleChoice.Arenas[i], BattleChoice.Weathers[i % BattleChoice.Weathers.Length]);
                string name = place.id == "reef" ? place.name : $"{place.name}, {weather.name.ToLowerInvariant()}";
                await Part($"Battle: {name}", async () =>
                {
                    await Fight(place.id, weather.id, "realtime");
                    await For(5);
                });
                await Part($"Battle: {name}, a little later", async () => await For(5));
                if (battle != null) EndBattle();
            }
            await Part("Battle in turns", async () =>
            {
                await Fight("meadow", BattleChoice.Weathers[0].id, "turns");
                await For(6);
            });
            await Part("Battle in turns: an attack", async () =>
            {
                battle?.Pick(0);
                await For(1);
            }, 0.6f);
            Home();
            await Part("A battle's end", async () =>
            {
                await Fight("meadow", BattleChoice.Weathers[0].id, "realtime");
                await Until(() => told, 190, "the end of the battle"); // (they last three minutes at most)
            }, 1);
            Home();
        }

        private async Awaitable Menus()
        {
            await Part("Choosing a battle", () => AskBattle(herd.NearestReady(walk.Mover.X, walk.Mover.Z)), 1);
            Home();
            await Part("Paused", Pause, 1);
            Home();
            await Part("The settings", () => OpenSettings(null), 1);
            Home();
            await Part("The map editor", async () =>
            {
                var kit = await server.Get<MapKit>(GameServer.Api + "/maps");
                if (kit.CanEdit) await EditMap(kit); // (nothing is changed)
                else tour.Note("This game may not change maps, so the editor wasn't opened. Connect it again and tick “It may also edit the map and arenas”.");
            });
            Home();
        }
    }
}
