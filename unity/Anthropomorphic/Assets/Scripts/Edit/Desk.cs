using System;
using System.IO;
using Anthropomorphic.Game.Battle.Arenas;
using Anthropomorphic.Game.Server;
using Anthropomorphic.Rules.World;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace Anthropomorphic.Game.Edit
{
    /// <summary>
    /// What is being edited: the Sanctuary's map or an arena. The server knows what may stand where; a desk asks it, shows what
    /// came of it and remembers the way back. Places are in the desk's frame, in the contract's axes.
    /// </summary>
    public abstract class Desk
    {
        protected const string Maps = GameServer.Api + "/maps";
        protected readonly GameServer Server;
        public readonly MapKit Kit;

        protected Desk(GameServer server, MapKit kit, JRaw start)
        {
            Server = server;
            Kit = kit;
            History = new EditHistory<JRaw>(start);
        }

        /// <summary>The steps, each a whole map as the server wrote it.</summary>
        public EditHistory<JRaw> History { get; }

        /// <summary>Everything that stands there.</summary>
        public abstract NaturePlan Pieces { get; }

        /// <summary>How far from the middle there is something to edit.</summary>
        public abstract double Reach { get; }

        public abstract double HeightAt(double x, double z);

        public abstract Vector3 At(double x, double y, double z);

        public abstract (double x, double y, double z) From(Vector3 world);

        /// <summary>What is drawn for a piece, or null.</summary>
        public abstract GameObject Find(Piece piece);

        /// <summary>Why it can't be, or null. Nothing changes.</summary>
        public abstract Awaitable<string> Check(JObject edit);

        /// <summary>Does it, unless there is a problem. `goesOn`: undone together with the one before.</summary>
        public abstract Awaitable<(string problem, string piece, double? target)> Edit(JObject edit, bool goesOn);

        public abstract Awaitable Save();

        /// <summary>Shows a map without noting it as a step.</summary>
        protected abstract Awaitable Show(JRaw map);

        public async Awaitable Undo()
        {
            if (!(History.Before is { } to)) return;
            await Show(to);
            History.Undo();
        }

        public async Awaitable Redo()
        {
            if (!(History.After is { } to)) return;
            await Show(to);
            History.Redo();
        }

        /// <summary>Back to how it was last saved.</summary>
        public async Awaitable Discard()
        {
            if (History.Dirty) await Show(History.Saved);
            History.MarkSaved(History.Saved);
        }

        /// <summary>A save of `map` counts on from `last`, whichever step back it is.</summary>
        protected static JObject After(JRaw map, JRaw last)
        {
            var copy = Open(map);
            var saved = Open(last);
            copy["version"] = saved["version"];
            copy["savedAt"] = saved["savedAt"];
            return copy;
        }

        private static JObject Open(JRaw map)
        {
            using var reader = new JsonTextReader(new StringReader((string)map.Value)) { DateParseHandling = DateParseHandling.None };
            return JObject.Load(reader);
        }
    }

    public sealed class SanctuaryDesk : Desk
    {
        private readonly Land land;
        private readonly World.NatureView nature;
        private readonly Action<WorldChanges> changed;

        /// <summary>The owner's own paths, and the lake with their ponds.</summary>
        public MapPath[] Paths { get; private set; }

        public MapWater[] Waters { get; private set; }

        /// <summary>`changed`: the land took it; draw it.</summary>
        public SanctuaryDesk(GameServer server, MapKit kit, MapState state, Land land, World.NatureView nature, Action<WorldChanges> changed) : base(server, kit, state.Map)
        {
            this.land = land;
            this.nature = nature;
            this.changed = changed;
            (Paths, Waters) = (state.Paths, state.Waters);
        }

        public override NaturePlan Pieces => land.World.Nature;

        public override double Reach => land.World.Ground.Size / 2;

        public override double HeightAt(double x, double z) => land.HeightAt(x, z);

        public override Vector3 At(double x, double y, double z) => Axes.Point(x, y, z);

        public override (double x, double y, double z) From(Vector3 world) => (Axes.X(world.x), world.y, world.z);

        public override GameObject Find(Piece piece) => nature.Find(piece);

        public override async Awaitable<string> Check(JObject edit) => (await Ask(new JObject { ["edit"] = edit, ["check"] = true })).Problem;

        public override async Awaitable<(string problem, string piece, double? target)> Edit(JObject edit, bool goesOn)
        {
            var answer = await Ask(new JObject { ["edit"] = edit });
            if (answer.Problem != null) return (answer.Problem, null, null);
            Take(answer);
            History.Do(answer.Map, goesOn);
            return (null, answer.Piece, answer.Target);
        }

        public override async Awaitable Save()
        {
            var (now, saved) = (History.Current, History.Saved);
            var state = await Server.Put<MapState>(Maps + "/sanctuary", () => new JObject { ["map"] = After(now, saved) });
            (Paths, Waters) = (state.Paths, state.Waters);
            History.MarkSaved(state.Map);
        }

        public Awaitable<MapVersions> Earlier() => Server.Get<MapVersions>(Maps + "/sanctuary/versions");

        /// <summary>An earlier save becomes the map again (as a new save).</summary>
        public async Awaitable Restore(int version)
        {
            var state = await Server.Post<MapState>($"{Maps}/sanctuary/restore/{version}", () => new JObject());
            await Show(state.Map);
            History.Do(state.Map);
            History.MarkSaved();
        }

        protected override async Awaitable Show(JRaw map) => Take(await Ask(new JObject { ["to"] = new JRaw(map) }));

        /// <summary>`what`, asked of the map as it is now.</summary>
        private Awaitable<MapAnswer> Ask(JObject what)
        {
            var now = History.Current;
            return Server.Post<MapAnswer>(Maps + "/sanctuary/edit", () =>
            {
                what["map"] = new JRaw(now);
                return what;
            });
        }

        private void Take(MapAnswer answer)
        {
            if (answer.Problem != null) throw new ServerException(answer.Problem);
            land.Apply(answer.Changes);
            (Paths, Waters) = (answer.Paths, answer.Waters);
            changed(answer.Changes);
        }
    }

    public sealed class ArenaDesk : Desk
    {
        private readonly Arena arena;
        private readonly ArenaPieces pieces;
        private ArenaDraft draft; // as it is drawn
        private string id; // null: never saved

        public ArenaDesk(GameServer server, MapKit kit, JRaw start, Arena arena, ArenaPieces pieces) : base(server, kit, start)
        {
            this.arena = arena;
            this.pieces = pieces;
            Draw(start);
            id = draft.Id;
            Base = Array.Find(kit.Arenas.Bases, b => b.Id == draft.Base);
        }

        public ArenaBase Base { get; }

        public string Name => draft.Name;

        public override NaturePlan Pieces => pieces.Plan;

        public override double Reach => Base.Radius;

        public override double HeightAt(double x, double z) => arena.GroundAt(x, z);

        public override Vector3 At(double x, double y, double z) => arena.At(x, y, z);

        public override (double x, double y, double z) From(Vector3 world) => arena.From(world);

        public override GameObject Find(Piece piece) => pieces.Find(piece);

        public override async Awaitable<string> Check(JObject edit) => (await Ask(edit)).Problem;

        public override async Awaitable<(string problem, string piece, double? target)> Edit(JObject edit, bool goesOn)
        {
            var answer = await Ask(edit);
            if (answer.Problem != null) return (answer.Problem, null, null);
            Draw(answer.Arena);
            History.Do(answer.Arena, goesOn);
            return (null, answer.Piece, null);
        }

        public override async Awaitable Save()
        {
            var (now, saved) = (History.Current, History.Saved);
            JObject body() => new JObject { ["arena"] = After(now, saved) };
            var answer = id == null ? await Server.Post<ArenaAnswer>(Maps + "/arenas", body) : await Server.Put<ArenaAnswer>($"{Maps}/arenas/{id}", body);
            History.MarkSaved(answer.Arena);
            id = Read(answer.Arena).Id;
        }

        protected override async Awaitable Show(JRaw map)
        {
            Draw(map);
            await Awaitable.NextFrameAsync();
        }

        private Awaitable<ArenaAnswer> Ask(JObject edit)
        {
            var now = History.Current;
            return Server.Post<ArenaAnswer>(Maps + "/arenas/edit", () => new JObject { ["arena"] = new JRaw(now), ["edit"] = edit });
        }

        private static ArenaDraft Read(JRaw map) => JsonConvert.DeserializeObject<ArenaDraft>((string)map.Value);

        private void Draw(JRaw map)
        {
            draft = Read(map);
            pieces.Show(draft.Pieces);
        }
    }
}
