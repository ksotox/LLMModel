using System;
using Anthropomorphic.Rules;

namespace Anthropomorphic.Game.Server
{
    // The answers of /api/v1/game this game reads (contracts/openapi.yaml), field for field.

    public sealed class GameInfo { public string Contract = "", Game = ""; public ProfileInfo Profile = new ProfileInfo(); }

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

    public sealed class ErrorAnswer { public string Error = ""; }
}
