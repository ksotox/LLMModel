using System;
using System.Collections.Generic;
using Anthropomorphic.Game.Server;
using Anthropomorphic.Game.World;
using Anthropomorphic.Rules;
using Anthropomorphic.Rules.World;
using UnityEngine;

namespace Anthropomorphic.Game.Battle.Arenas
{
    /// <summary>The trees, rocks and plants someone put in an arena of their own.</summary>
    public sealed class ArenaPieces
    {
        private readonly Arena arena;
        private readonly NatureView view, around;

        public NaturePlan Plan { get; private set; } = new NaturePlan();

        /// <summary>`around`: the Sanctuary's nature when the arena is its plaza; what stands where a piece goes is put away. Else null.</summary>
        public ArenaPieces(Arena arena, GameAssets assets, Transform parent, NatureView around)
        {
            this.arena = arena;
            this.around = arena.Look == null ? around : null;
            view = new NatureView(assets, parent, arena.At);
        }

        public GameObject Find(Piece piece) => view.Find(piece);

        public void Show(ArenaPiece[] pieces)
        {
            var lists = new Dictionary<string, List<Piece>> { ["trees"] = new List<Piece>(), ["rocks"] = new List<Piece>(), ["plants"] = new List<Piece>(), ["stones"] = new List<Piece>() };
            foreach (var p in pieces)
                lists[Pointing.KindOf(p.Model)].Add(new Piece { Id = p.Id, Model = p.Model, X = p.X, Z = p.Z, Scale = p.Scale, Turn = p.Turn, Y = arena.GroundAt(p.X, p.Z) - Pointing.Sink(p.Model, p.Scale) });
            var next = new NaturePlan { Trees = lists["trees"].ToArray(), Rocks = lists["rocks"].ToArray(), Plants = lists["plants"].ToArray(), Stones = lists["stones"].ToArray() };
            view.Apply(new NatureChanges { Gone = Plan, Came = next });
            Plan = next;
            if (around == null) return;
            around.Back();
            around.Hide(theirs =>
            {
                var (x, _, z) = arena.From(Axes.Point(theirs.X, 0, theirs.Z));
                return Maths.Hypot(x, z) < 40 && Array.Exists(pieces, p => Maths.Hypot(p.X - x, p.Z - z) < 0.6 + 0.6 * p.Scale + (theirs.Radius ?? 0));
            });
        }

        public void Close()
        {
            around?.Back();
            view.Close();
        }
    }
}
