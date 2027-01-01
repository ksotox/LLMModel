using System;
using Anthropomorphic.Rules;
using Anthropomorphic.Rules.World;
using Newtonsoft.Json.Linq;

namespace Anthropomorphic.Game.Server
{
    // The answers of /api/v1/game this game reads (contracts/openapi.yaml), field for field.

    public sealed class GameInfo { public string Contract = "", Game = ""; public ProfileInfo Profile = new ProfileInfo(); }

    /// <summary>The Pokédex shows the same code; the secret is the game's alone.</summary>
    public sealed class ConnectRequest { public string Code = "", Secret = ""; }

    /// <summary>State: waiting, ready (with the key), refused or gone.</summary>
    public sealed class ConnectAnswer { public string State = "", Key = ""; }

    public sealed class ProfileInfo { public string Name = ""; }

    public sealed class Roster { public RosterCard[] Cards = Array.Empty<RosterCard>(); }

    public sealed class RosterCard
    {
        public int Id;
        public string Name = "", Habitat = "", Battle = "";

        /// <summary>Where its official picture is; null when the server has none.</summary>
        public string Picture;
        public CardSet Set = new CardSet();
        public string[] Types = Array.Empty<string>();
        public int Copies;
        public Species Species;
    }

    public sealed class CardSet { public string Code, Name, Number; }

    public sealed class BattleCard { public CardBattle Battle = new CardBattle(); public Species Species; public ModelList Models = new ModelList(); }

    public sealed class ModelList
    {
        public string Default;
        public ModelForm[] Forms = Array.Empty<ModelForm>();

        /// <summary>The form that matches the card, or the first; null when the Pokémon has no model.</summary>
        public ModelForm Best => Array.Find(Forms, f => f.Form == Default) ?? (Forms.Length > 0 ? Forms[0] : null);
    }

    public sealed class ModelForm { public string Form = "", Name = "", Url = ""; public Species Species; }

    public sealed class AssetList { public AssetInfo[] Assets = Array.Empty<AssetInfo>(); }

    public sealed class AssetInfo { public string Id = "", Kind = "", Url = "", Credit = ""; }

    public sealed class ArenaList { public ArenaInfo[] Custom = Array.Empty<ArenaInfo>(); }

    public sealed class ArenaInfo { public string Id = "", Name = "", Base = ""; }

    /// <summary>An arena someone made: a place to battle with pieces of nature on it.</summary>
    public sealed class ArenaDetails { public ArenaPiece[] Pieces = Array.Empty<ArenaPiece>(); public ArenaObstacle[] Obstacles = Array.Empty<ArenaObstacle>(); }

    public sealed class ArenaPiece { public string Id, Model = ""; public double X, Z, Scale = 1, Turn; }

    /// <summary>Height: null when nothing gets over it.</summary>
    public sealed class ArenaObstacle { public double X, Z, Radius; public double? Height; }

    // Editing (/maps). A map itself is the server's business: the game keeps its text and sends it back as it came.

    public sealed class MapKit
    {
        public bool CanEdit;
        public PaletteGroup[] Palette = Array.Empty<PaletteGroup>();
        public Named[] Brushes = Array.Empty<Named>();
        public MapSizes Sizes = new MapSizes();
        public ArenaKit Arenas = new ArenaKit();
    }

    public sealed class PaletteGroup { public string Title = ""; public PaletteModel[] Pieces = Array.Empty<PaletteModel>(); }

    public sealed class PaletteModel { public string Model = "", Name = ""; }

    public sealed class Named { public string Id = "", Name = ""; }

    /// <summary>The smallest and the largest.</summary>
    public sealed class MapSizes { public float[] Piece = { 0.4f, 3 }, Brush = { 2, 30 }, Lake = { 6, 20 }, Pond = { 3, 12 }; }

    public sealed class ArenaKit { public ArenaBase[] Bases = Array.Empty<ArenaBase>(); public KeepClear KeepClear; public int NameLength = 40; }

    public sealed class ArenaBase { public string Id = "", Name = ""; public double Radius; }

    /// <summary>Where nothing may stand: along the battle line, and in the camera's view.</summary>
    public sealed class KeepClear { public ClearLine Line = new ClearLine(); public ClearView View = new ClearView(); }

    public sealed class ClearLine { public double Ax, Az, Bx, Bz, Width; }

    public sealed class ClearView { public double X, Z, Cos, From; }

    public sealed class MapState { public JRaw Map; public MapPath[] Paths = Array.Empty<MapPath>(); public MapWater[] Waters = Array.Empty<MapWater>(); }

    public sealed class MapPath { public string Id = ""; public double Length; public bool Steep; }

    public sealed class MapWater { public string Id = ""; public double X, Z, Radius; public bool Moved; }

    /// <summary>What came of an edit. With a problem there is nothing else in it.</summary>
    public sealed class MapAnswer
    {
        public string Problem, Piece;
        public JRaw Map;
        public double? Target;
        public MapPath[] Paths = Array.Empty<MapPath>();
        public MapWater[] Waters = Array.Empty<MapWater>();
        public WorldChanges Changes;
    }

    /// <summary>What the game reads of an arena that is being edited.</summary>
    public sealed class ArenaDraft { public string Id, Name = "", Base = ""; public ArenaPiece[] Pieces = Array.Empty<ArenaPiece>(); }

    public sealed class ArenaAnswer { public string Problem, Piece; public JRaw Arena; }

    public sealed class MapVersions { public int Current; public MapVersion[] Versions = Array.Empty<MapVersion>(); }

    public sealed class MapVersion { public int Version, Changes; public string SavedAt; }

    public sealed class ErrorAnswer { public string Error = ""; }
}
