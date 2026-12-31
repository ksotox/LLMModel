using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace Anthropomorphic.Rules
{
    /// <summary>A model's bounds, standing on MinY, facing +Z, its left at +X (as in the contract, not as Unity draws it).</summary>
    public struct Bounds3
    {
        public double MinX, MaxX, MinY, MaxY, MinZ, MaxZ;
    }

    public readonly struct NewBone
    {
        public readonly string Name;
        public readonly int Parent;
        public readonly double X, Y, Z;

        public NewBone(string name, int parent, double x, double y, double z) { Name = name; Parent = parent; X = x; Y = y; Z = z; }
    }

    /// <summary>
    /// A skeleton for models that come without one (the reference: public/js/creature/autoRig.js): bones placed from the model's own
    /// shape, and every point tied to the bones nearest its part of the body.
    /// </summary>
    public sealed class RigLayout
    {
        public readonly List<NewBone> Bones = new List<NewBone>();
        private readonly Func<double, double, double, (int bone, double weight)[]> assign;
        private readonly Bounds3 box;
        private readonly double h, cx, cz;

        /// <param name="torso">Half the chest's width; null: a guess.</param>
        /// <param name="span">How far the arms reach out; null: the box.</param>
        public RigLayout(Bounds3 box, Gait mode, double? torso = null, double? span = null)
        {
            this.box = box;
            h = box.MaxY - box.MinY;
            cx = (box.MinX + box.MaxX) / 2;
            cz = (box.MinZ + box.MaxZ) / 2;
            assign = mode == Gait.Slither || mode == Gait.Swim ? Chain() : mode == Gait.Quad ? FourLegs() : Upright(mode == Gait.Fly, torso, span);
        }

        /// <summary>The bones that move a point, and how much each: at most four, heaviest first, adding up to 1.</summary>
        public (int bone, double weight)[] Assign(double x, double y, double z) => assign(x, y, z);

        /// <summary>The chest's half-width and the arms' reach, from some of the model's points (in its own frame).</summary>
        public static (double? torso, double? span) Measure(IEnumerable<(double x, double y)> points, Bounds3 box)
        {
            double h = box.MaxY - box.MinY;
            double cx = (box.MinX + box.MaxX) / 2;
            var belly = new List<double>();
            double span = double.NegativeInfinity;
            foreach (var (x, y) in points)
            {
                double out_ = Math.Abs(x - cx);
                if (y > box.MinY + h * 0.45 && y < box.MinY + h * 0.62) belly.Add(out_);
                if (y > box.MinY + h * 0.55 && y < box.MinY + h * 0.85) span = Math.Max(span, out_);
            }
            if (belly.Count == 0) return (null, null);
            belly.Sort();
            return (belly[(int)Math.Floor(belly.Count * 0.85)], double.IsInfinity(span) ? (double?)null : span);
        }

        private int Add(string name, int parent, double x, double y, double z)
        {
            Bones.Add(new NewBone(name, parent, x, y, z));
            return Bones.Count - 1;
        }

        private static double Smooth(double a, double b, double x)
        {
            double t = Maths.Clamp01((x - a) / (b - a));
            return t * t * (3 - 2 * t);
        }

        /// <summary>Snakes and fish: a chain along the body's long side, from the head to the tail.</summary>
        private Func<double, double, double, (int, double)[]> Chain()
        {
            bool alongZ = box.MaxZ - box.MinZ >= box.MaxX - box.MinX;
            double lo = alongZ ? box.MinZ : box.MinX;
            double hi = alongZ ? box.MaxZ : box.MaxX;
            double y = box.MinY + h * 0.45;
            string[] names = { "Head", "Spine1", "Spine2", "Spine3", "Tail1", "Tail2", "Tail3" };
            for (int i = 0; i < names.Length; i++)
            {
                double u = hi - (i + 0.5) / names.Length * (hi - lo);
                Add(names[i], i - 1, alongZ ? cx : u, y, alongZ ? u : cz);
            }
            return (px, py, pz) =>
            {
                double f = (hi - (alongZ ? pz : px)) / Math.Max(1e-6, hi - lo) * names.Length - 0.5; // 0 at the head … n-1 at the tail
                int i = (int)Math.Max(0, Math.Min(names.Length - 1, Math.Floor(f)));
                int j = Math.Min(names.Length - 1, i + 1);
                double t = Maths.Clamp01(f - i);
                return i == j ? new[] { (i, 1.0) } : new[] { (i, 1 - t), (j, t) };
            };
        }

        private Func<double, double, double, (int, double)[]> FourLegs()
        {
            double y0 = box.MinY;
            double length = box.MaxZ - box.MinZ;
            double legTop = y0 + h * 0.42;
            double knee = y0 + h * 0.2;
            double sideX = Math.Max((box.MaxX - box.MinX) / 2 * 0.5, 1e-3);
            double front = box.MaxZ - length * 0.28;
            double back = box.MinZ + length * 0.28;
            int hips = Add("Hips", -1, cx, y0 + h * 0.55, back);
            int spine = Add("Spine1", hips, cx, y0 + h * 0.58, cz);
            int head = Add("Head", spine, cx, y0 + h * 0.75, box.MaxZ - length * 0.15);
            int tail = Add("Tail1", hips, cx, y0 + h * 0.55, box.MinZ + length * 0.08);
            var arm = new int[2];
            var foreArm = new int[2];
            var thigh = new int[2];
            var leg = new int[2];
            for (int s = 0; s < 2; s++)
            {
                string side = s == 0 ? "L" : "R";
                double x = cx + (s == 0 ? 1 : -1) * sideX;
                arm[s] = Add(side + "Arm", spine, x, legTop, front);
                foreArm[s] = Add(side + "ForeArm", arm[s], x, knee, front);
                thigh[s] = Add(side + "Thigh", hips, x, legTop, back);
                leg[s] = Add(side + "Leg", thigh[s], x, knee, back);
            }
            return (x, y, z) =>
            {
                int s = x >= cx ? 0 : 1;
                bool isFront = z >= cz;
                double legW = 1 - Smooth(legTop - h * 0.04, legTop + h * 0.06, y); // 1 down in the legs
                double kneeW = 1 - Smooth(knee - h * 0.04, knee + h * 0.04, y);
                (int bone, double w) end = z > box.MaxZ - length * 0.3 && y > y0 + h * 0.5 ? (head, Smooth(box.MaxZ - length * 0.36, box.MaxZ - length * 0.26, z))
                    : z < box.MinZ + length * 0.16 ? (tail, Smooth(box.MinZ + length * 0.2, box.MinZ + length * 0.1, z))
                    : (isFront ? spine : hips, 1);
                return Heaviest((isFront ? foreArm[s] : leg[s], kneeW * legW), (isFront ? arm[s] : thigh[s], (1 - kneeW) * legW),
                    (end.bone, end.w * (1 - legW)), (end.bone == tail ? hips : spine, (1 - end.w) * (1 - legW)));
            };
        }

        /// <summary>Hips, spine, head, two legs, two arms (or wings).</summary>
        private Func<double, double, double, (int, double)[]> Upright(bool flies, double? torso, double? span)
        {
            double halfW = (box.MaxX - box.MinX) / 2;
            double y0 = box.MinY;
            double chest = Math.Max(torso ?? halfW * 0.45, 1e-3);
            double reach = Math.Max(span ?? halfW, chest * 1.2);
            double hip = y0 + h * 0.45;
            double knee = y0 + h * 0.22;
            double shoulder = y0 + h * 0.74;
            double neck = y0 + h * 0.83;
            double elbow = chest + (reach - chest) * 0.5;
            int hips = Add("Hips", -1, cx, hip, cz);
            int spine = Add("Spine1", hips, cx, y0 + h * 0.62, cz);
            int head = Add("Head", spine, cx, neck, cz);
            var arm = new int[2];
            var foreArm = new int[2];
            var thigh = new int[2];
            var leg = new int[2];
            for (int s = 0; s < 2; s++)
            {
                string side = s == 0 ? "L" : "R";
                int to = s == 0 ? 1 : -1;
                thigh[s] = Add(side + "Thigh", hips, cx + to * chest * 0.5, hip, cz);
                leg[s] = Add(side + "Leg", thigh[s], cx + to * chest * 0.5, knee, cz);
                arm[s] = Add(side + (flies ? "Wing1" : "Arm"), spine, cx + to * chest, shoulder, cz);
                foreArm[s] = Add(side + (flies ? "Wing2" : "ForeArm"), arm[s], cx + to * elbow, shoulder, cz);
            }
            return (x, y, z) =>
            {
                int s = x >= cx ? 0 : 1;
                double ax = Math.Abs(x - cx);
                // Arms: out beyond the chest, above the hips.
                double outside = Smooth(chest * 1.05, chest * 1.3, ax) * Smooth(hip + h * 0.08, hip + h * 0.16, y);
                if (outside > 0)
                {
                    double fore = Smooth(elbow - (reach - chest) * 0.1, elbow + (reach - chest) * 0.1, ax);
                    return Heaviest((foreArm[s], outside * fore), (arm[s], outside * (1 - fore)), (y > neck ? head : spine, 1 - outside));
                }
                double legW = 1 - Smooth(hip - h * 0.03, hip + h * 0.05, y);
                double kneeW = 1 - Smooth(knee - h * 0.04, knee + h * 0.04, y);
                double headW = Smooth(neck - h * 0.03, neck + h * 0.03, y);
                double spineW = Smooth(hip + h * 0.02, hip + h * 0.12, y);
                return Heaviest((leg[s], legW * kneeW), (thigh[s], legW * (1 - kneeW)), (head, headW * (1 - legW)),
                    (spine, spineW * (1 - headW) * (1 - legW)), (hips, (1 - spineW) * (1 - headW) * (1 - legW)));
            };
        }

        private static (int, double)[] Heaviest(params (int bone, double w)[] pairs)
        {
            var merged = new List<(int bone, double w)>(pairs.Length);
            foreach (var (bone, w) in pairs)
            {
                if (w <= 1e-4) continue;
                int at = merged.FindIndex(m => m.bone == bone);
                if (at < 0) merged.Add((bone, w));
                else merged[at] = (bone, merged[at].w + w);
            }
            for (int i = 1; i < merged.Count; i++) // (a stable sort: equal weights keep their order)
                for (int j = i; j > 0 && merged[j].w > merged[j - 1].w; j--) (merged[j], merged[j - 1]) = (merged[j - 1], merged[j]);
            if (merged.Count > 4) merged.RemoveRange(4, merged.Count - 4);
            double sum = 0;
            foreach (var m in merged) sum += m.w;
            if (sum == 0) sum = 1;
            return merged.ConvertAll(m => (m.bone, m.w / sum)).ToArray();
        }
    }

    /// <summary>
    /// A model's bones sorted into the parts a pose moves, by their names: the game rigs' ("LThigh", "RArm", "Tail3") and the usual
    /// others ("mixamorig:LeftUpLeg"). The reference: sortBones() in public/js/creature/animate.js.
    /// </summary>
    public sealed class BoneParts
    {
        public struct Bone
        {
            public string Name;

            /// <summary>1 left, -1 right, 0 neither.</summary>
            public int Side;
            public int Order;
        }

        public readonly List<Bone> Thigh = new List<Bone>(), Knee = new List<Bone>(), Shoulder = new List<Bone>(), Arm = new List<Bone>(), Forearm = new List<Bone>(),
            Wing = new List<Bone>(), Feeler = new List<Bone>(), Tail = new List<Bone>(), Spine = new List<Bone>(), Head = new List<Bone>();

        /// <param name="flies">It flies or swims: chains of feelers may be its wings or fins.</param>
        public BoneParts(IEnumerable<string> names, bool flies = false)
        {
            foreach (string raw in names)
            {
                string n = Regex.Replace(Regex.Replace(Regex.Replace(raw, @"[_.]\d+$", ""), "^.*[:|]", ""), @"^\d+[ _]+", "");
                int side = Regex.IsMatch(n, @"^L(?=[A-Z])|^Left|[._][Ll]$") ? 1 : Regex.IsMatch(n, @"^R(?=[A-Z])|^Right|[._][Rr]$") ? -1 : 0;
                var digits = Regex.Match(n, @"(\d+)$");
                int number = digits.Success && int.TryParse(digits.Value, out int parsed) ? parsed : 0;
                string bare = Regex.Replace(n, @"^(L|R)(?=[A-Z])|^(Left|Right)|[._][LRlr]$", "").ToLowerInvariant();
                bool Is(string pattern) => Regex.IsMatch(bare, "^(" + pattern + ")$");
                void Put(List<Bone> part, int order = 0) => part.Add(new Bone { Name = raw, Side = side, Order = order });
                if (side != 0 && bare.Contains("wing")) Put(Wing, number);
                else if (side != 0 && Is("thigh|upleg|upperleg")) Put(Thigh);
                else if (side != 0 && Is("leg|calf|knee|lowerleg|shin")) Put(Knee);
                else if (side != 0 && Is("shoulder|clavicle")) Put(Shoulder);
                else if (side != 0 && Is("arm|arma|upperarm")) Put(Arm);
                else if (side != 0 && Is("forearm|lowerarm")) Put(Forearm);
                else if (side != 0 && flies && Is("feelera?0?1")) Put(Feeler);
                else if (Is(@"tail\d*")) Put(Tail, number);
                else if (Is(@"spine\d*|waist|chest|neck\d*")) Put(Spine, bare.Contains("neck") ? 10 + number : bare == "waist" ? 0 : 1 + number);
                else if (bare == "head") Put(Head);
            }
            Order(Tail);
            Order(Spine);
            // Several bones named "Wing" on a side: the root of each.
            Order(Wing);
            var roots = new HashSet<int>();
            Wing.RemoveAll(w => !roots.Add(w.Side));
        }

        private static void Order(List<Bone> bones)
        {
            for (int i = 1; i < bones.Count; i++)
                for (int j = i; j > 0 && bones[j].Order < bones[j - 1].Order; j--) (bones[j], bones[j - 1]) = (bones[j - 1], bones[j]);
        }
    }
}
