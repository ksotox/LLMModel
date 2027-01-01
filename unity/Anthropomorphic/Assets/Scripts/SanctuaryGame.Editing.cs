using System;
using System.Linq;
using Anthropomorphic.Game.Battle;
using Anthropomorphic.Game.Battle.Arenas;
using Anthropomorphic.Game.Edit;
using Anthropomorphic.Game.Server;
using Anthropomorphic.Game.UI;
using Anthropomorphic.Game.World;
using Anthropomorphic.Rules.World;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace Anthropomorphic.Game
{
    // The map editor (F6): the Sanctuary's map and arenas of your own.
    public sealed partial class SanctuaryGame
    {
        private SidePanel side;
        private MapEditor editor; // while it is open
        private bool propsOld;

        private bool InArena => editor != null && pieces != null;

        private async void AskEdit()
        {
            input.Playing = false;
            MapKit kit;
            try { kit = await server.Get<MapKit>(GameServer.Api + "/maps"); }
            catch (OperationCanceledException) { return; }
            catch (ServerException e)
            {
                Say(e.Code == 404 ? "This Pokédex can't change maps yet. Open the Pokédex once so it updates itself." : e.Message, 8);
                input.Playing = true;
                return;
            }
            if (this == null || battle != null || editor != null || dive != null) return;
            if (!kit.CanEdit)
            {
                menu.Ask("This key may not change the map. In the Pokédex: Profile → Connected programs, tick “May edit the map and arenas”, make a new key, and type it in here. (Only the owner's profile can.)",
                    ("Type in the new key", OtherKey), ("Not now", () => { }));
                return;
            }
            menu.Ask("What do you want to change?",
                ("The Sanctuary's map", () => Meanwhile(EditMap(kit))),
                ("An arena for battles", () => AskArena(kit)),
                ("Nothing (Esc)", () => { }));
        }

        private void OtherKey() => StartAgain(GameServer.SavedAddress, "", null);

        private void AskArena(MapKit kit)
        {
            input.Playing = false;
            menu.Ask("Which arena? Yours, or a new one on…",
                made.Select(a => ($"✎ {a.Name}", (Action)(() => Meanwhile(EditArena(kit, a)))))
                    .Concat(kit.Arenas.Bases.Select(b => ($"New: {b.Name}", (Action)(() => Meanwhile(EditArena(kit, new ArenaInfo { Id = null, Name = "My arena", Base = b.Id })))))),
                ("Back to the Sanctuary", () => { }));
        }

        private async Awaitable EditMap(MapKit kit)
        {
            input.Playing = false;
            var state = await Ask(server.Get<MapState>(GameServer.Api + "/maps/sanctuary"));
            if (state == null) return;
            Open(new SanctuaryDesk(server, kit, state, land, nature, Redraw));
        }

        private async Awaitable EditArena(MapKit kit, ArenaInfo which)
        {
            input.Playing = false;
            var start = new JRaw(new JObject { ["id"] = null, ["name"] = which.Name, ["base"] = which.Base, ["version"] = 0, ["savedAt"] = null, ["pieces"] = new JArray() }.ToString());
            if (which.Id != null)
            {
                start = await Ask(server.Get<JRaw>($"{GameServer.Api}/arenas/{which.Id}"));
                if (start == null) return;
            }
            await OpenField(which.Base);
            pieces = new ArenaPieces(field.arena, assets, transform, nature);
            daylight.In(field.arena.Look, WeatherLook.None);
            Open(new ArenaDesk(server, kit, start, field.arena, pieces));
        }

        /// <summary>An answer, or null once the player was told why there is none.</summary>
        private async Awaitable<T> Ask<T>(Awaitable<T> question) where T : class
        {
            try { return await question; }
            catch (ServerException e)
            {
                Say(e.Message, 6);
                input.Playing = true;
                return null;
            }
        }

        private void Open(Desk desk)
        {
            editor = new MapEditor(desk, side, view, assets, transform);
            editor.Leave += AskLeave;
            walk.View.Root.gameObject.SetActive(!InArena || field.arena.Look != null);
        }

        private void AskLeave()
        {
            if (!editor.Dirty)
            {
                CloseEditor();
                return;
            }
            menu.Ask("Save what you changed?",
                ("Save", () => editor.Save(CloseEditor)),
                ("Throw it away", () => editor.Discard(CloseEditor)),
                ("Go on editing", () => { }));
        }

        private void CloseEditor()
        {
            bool arena = InArena;
            editor.Close();
            editor = null;
            walk.View.Root.gameObject.SetActive(true);
            pieces?.Close();
            pieces = null;
            daylight.In(null, WeatherLook.None);
            orbit.Snap();
            input.Playing = true;
            if (arena)
            {
                Meanwhile(ListArenas());
                return;
            }
            // The ground may have changed under you, and round your Pokémon.
            herd.Resettle();
            var (x, z) = Trainer();
            if (land.WaterAt(x, z) != null || land.Solid(x, z, 0.5)) (x, z) = (land.World.Start.X, land.World.Start.Z);
            walk.Travel(x, z, walk.Mover.Facing);
        }

        private async Awaitable ListArenas() => made = (await server.Get<ArenaList>(GameServer.Api + "/arenas")).Custom;

        /// <summary>The land took an edit: draws what is different.</summary>
        private void Redraw(WorldChanges changes)
        {
            ground.Apply(changes);
            nature.Apply(changes.Nature);
            if (changes.Props == null && changes.Waters == null) return;
            propsOld = true;
        }

        /// <summary>Signs, ruins and lilies are made anew once the brush rests: that takes a moment.</summary>
        private void RedrawProps()
        {
            if (!propsOld || editor?.Idle == false) return;
            propsOld = false;
            props.Close();
            props = new PropsView(land, assets, nature, transform);
        }
    }
}
