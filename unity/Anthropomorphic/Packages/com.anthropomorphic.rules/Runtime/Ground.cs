using System;
using System.Collections.Generic;

namespace Anthropomorphic.Rules.Movement
{
    /// <summary>The land someone moves over. Metres, y up.</summary>
    public interface IGround
    {
        double HeightAt(double x, double z);

        /// <summary>The water's level there, or null on dry land.</summary>
        double? WaterAt(double x, double z);

        /// <summary>Whether a tree, rock or ruin is in the way there.</summary>
        bool IsSolid(double x, double z);

        /// <summary>How fast the air rises there (m/s), for the paraglider.</summary>
        double LiftAt(double x, double z);

        /// <summary>How far from the middle you can walk; 0: no edge.</summary>
        double Radius { get; }

        /// <summary>How far from the middle you can fly.</summary>
        double AirRadius { get; }

        /// <summary>The rock you can climb onto, or null.</summary>
        Ledge Ledge { get; }
    }

    /// <summary>The rock you can climb onto: a box, turned about y (radians).</summary>
    public sealed class Ledge
    {
        public readonly double X, Z, Width, Depth, Top;
        private readonly double cos, sin;

        public Ledge(double x, double z, double width, double depth, double top, double turn = 0)
        {
            X = x;
            Z = z;
            Width = width;
            Depth = depth;
            Top = top;
            cos = Math.Cos(turn);
            sin = Math.Sin(turn);
        }

        public bool Contains(double x, double z, double pad = 0)
        {
            double dx = x - X;
            double dz = z - Z;
            return Math.Abs(dx * cos - dz * sin) <= Width / 2 + pad && Math.Abs(dx * sin + dz * cos) <= Depth / 2 + pad;
        }
    }

    /// <summary>The Reef's water: its floor, its surface (`Top`), its edge and what stands in it.</summary>
    public interface ISea
    {
        double HeightAt(double x, double z);

        double Top { get; }

        /// <summary>How far from the middle you can swim; 0: no edge.</summary>
        double Radius { get; }

        IReadOnlyList<Sphere> Obstacles { get; }
    }

    public readonly struct Sphere
    {
        public readonly double X, Y, Z, R;

        public Sphere(double x, double y, double z, double r) { X = x; Y = y; Z = z; R = r; }
    }
}
