using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace Anthropomorphic.Rules.Movement
{
    /// <summary>
    /// Getting on and off a flying Pokémon, and where on it a rider sits (the references: startRide and endRide in
    /// public/js/sanctuary/sanctuary.js, and seat.js).
    /// </summary>
    public static class Saddle
    {
        /// <summary>A mount is drawn at least this tall while it is ridden (m).</summary>
        public const double RideHeight = 2.4;
        private static readonly Regex NotASeat = new Regex("wing|arm|hand|finger|thumb|leg|thigh|knee|calf|shin|foot|toe|claw|tail|head|neck|jaw|mouth|tongue|ear|horn|crest|fin|hair|feather|eye|brow|antenna", RegexOptions.IgnoreCase);

        /// <summary>Where a ray straight down came through the mount: how high, how far forward, and the bone that carries that spot.</summary>
        public readonly struct Hit
        {
            public readonly int Ray;
            public readonly double Y, Z;
            public readonly string Bone;

            public Hit(int ray, double y, double z, string bone) { Ray = ray; Y = y; Z = z; Bone = bone; }
        }

        /// <summary>The hit to sit on: the top of the back, near the middle. -1 when none is on a back.</summary>
        public static int Pick(IReadOnlyList<Hit> hits, double height)
        {
            var top = new Dictionary<int, int>();
            var rays = new List<int>();
            for (int i = 0; i < hits.Count; i++)
            {
                var h = hits[i];
                if (NotASeat.IsMatch(h.Bone ?? "") || h.Y < height * 0.2 || h.Y > height * 1.05) continue;
                if (!top.TryGetValue(h.Ray, out int best)) rays.Add(h.Ray);
                else if (h.Y <= hits[best].Y) continue;
                top[h.Ray] = i;
            }
            int pick = -1;
            double Off(int i) => Math.Abs(hits[i].Z + 0.04 * height);
            foreach (int ray in rays) if (pick < 0 || Off(top[ray]) < Off(pick)) pick = top[ray];
            return pick;
        }

        public static void GetOn(Mover p, double x, double z, double facing, IGround ground)
        {
            p.X = x;
            p.Y = ground.HeightAt(x, z);
            p.Z = z;
            p.Facing = facing;
            p.Mode = MoveMode.Ride;
            p.Air = p.Landing = false;
            p.Throttle = 0;
            p.Vx = p.Vy = p.Vz = p.Moving = p.Bank = 0;
            p.Mantle = null;
        }

        /// <summary>Beside it on the ground, onto the paraglider high up, or a short fall. `radius`: how wide it is.</summary>
        public static void GetOff(Mover p, double radius, IGround ground)
        {
            p.Bank = 0;
            if (p.Air)
            {
                p.Mode = p.Y - ground.HeightAt(p.X, p.Z) > MoverRules.ParagliderDrop ? MoveMode.Paraglide : MoveMode.Fall;
                p.Vy = 0;
                p.Air = false;
                return;
            }
            p.X += Math.Cos(p.Facing) * 1.4 * (radius + 0.6);
            p.Z -= Math.Sin(p.Facing) * 1.4 * (radius + 0.6);
            p.Y = ground.HeightAt(p.X, p.Z);
            p.Mode = MoveMode.Walk;
            p.Vx = p.Vy = p.Vz = 0;
        }

        /// <summary>How hard its wings work: wide fast beats climbing or hovering, held out diving or going fast. Null on the ground.</summary>
        public static double? Effort(Mover p) =>
            p.Air ? Maths.Clamp(1 + p.Vy * 0.09 - Math.Max(0, p.Moving - 9) * 0.07 + Math.Max(0, 4 - p.Moving) * 0.1, 0.05, 1.5) : (double?)null;
    }
}
