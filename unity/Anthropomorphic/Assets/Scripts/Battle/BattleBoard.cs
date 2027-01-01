using System;

namespace Anthropomorphic.Game.Battle
{
    /// <summary>A battle as it is being played, whichever kind it is.</summary>
    public interface IBattleView
    {
        BattleBoard Board { get; }

        /// <summary>What to say when it is over and has been shown; null before that.</summary>
        string Result { get; }

        /// <summary>One step of the rules.</summary>
        void Step(Player.BattleKeys keys, double dt);

        /// <summary>`share`: how far between the last two steps this moment is.</summary>
        void Draw(double share, float dt);

        /// <summary>A move picked with the mouse.</summary>
        void Pick(int move);
    }

    /// <summary>What is written over a battle.</summary>
    public sealed class BattleBoard
    {
        public sealed class Side
        {
            public string Name, Note = "";
            public double Hp, MaxHp = 1;

            /// <summary>0 to 1, and in words (or null).</summary>
            public double Energy;
            public string EnergyText;
        }

        public sealed class Move
        {
            public string Key, Name, Info, Type;
            public bool Ready = true;

            /// <summary>The part of its rest still to go, 0 to 1.</summary>
            public float Rest;
        }

        public readonly Side[] Sides = { new Side(), new Side() };
        public string News = "", Clock = "";
        public Move[] Moves = Array.Empty<Move>();

        /// <summary>The second player's.</summary>
        public Move[] Theirs = Array.Empty<Move>();
    }
}
