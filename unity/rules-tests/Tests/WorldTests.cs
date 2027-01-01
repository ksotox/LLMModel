using System.Runtime.InteropServices;
using System.Text.Json;
using Anthropomorphic.Rules.World;

namespace Anthropomorphic.Rules.Tests;

public class WorldTests
{
    [Fact]
    public void Creatures_live_and_wander_the_same()
    {
        var r = Recording.Load("zoo.json").GetProperty("recordings")[0];
        var land = new RoundLake();
        var habitats = r.GetProperty("habitats").As<Habitat[]>();
        var cards = r.GetProperty("cards").EnumerateArray()
            .Select(c => (c.GetProperty("name").GetString()!, c.GetProperty("types").GetString()!.Split(',', StringSplitOptions.RemoveEmptyEntries), c.Maybe("species")?.As<Species>())).ToArray();
        var homes = Zoo.Homes(cards!, habitats, (x, z) => land.Blocked(x, z, Gait.Walk), (x, z) => land.WaterAt(x, z) != null);
        Recording.Same(homes.Select(h => new { h.Index, Habitat = h.Habitat.Id, h.X, h.Z }), r.GetProperty("homes"), "homes");

        var creatures = homes.Select((h, i) => new Creature(h, i)).ToArray();
        var rng = new Rng(5);
        int n = 0;
        foreach (var want in r.GetProperty("steps").EnumerateArray())
        {
            for (int i = 0; i < 120; i++)
            {
                n++;
                if (n == 15 * 60) for (int c = 0; c < creatures.Length; c += 2) creatures[c].State = CreatureState.Follow;
                foreach (var c in creatures) Zoo.Step(c, 1.0 / 60, Math.Sin(n / 400.0) * 12, Math.Cos(n / 400.0) * 12, rng, land);
            }
            Recording.Same(creatures.Select(c => new { c.X, c.Y, c.Z, c.Facing, c.Speed, c.Alt, c.Air, c.State }), want, $"step {n}");
        }
    }

    [Fact]
    public void The_nearest_creature_is_measured_to_its_body()
    {
        Creature At(double x, double metres) => new Creature(new Home { X = x, Plan = new BodyPlan(new Species { HeightM = metres }, DrawnSizes.Sanctuary) }, 0);
        var big = At(5, 14.5);
        var small = At(-3, 0.4);
        Assert.Same(small, Zoo.Nearest(new[] { big, small }, 0, 0));
        Assert.Same(big, Zoo.Nearest(new[] { small, big }, 2, 0));
        Assert.Null(Zoo.Nearest(new[] { big, small }, 0, 40));
    }

    [Fact]
    public void Another_form_keeps_its_home()
    {
        var fish = new Creature(new Home { Plan = new BodyPlan(new Species { HeightM = 1, Shape = "fish" }, DrawnSizes.Sanctuary) }, 0);
        fish.Become(new Species { HeightM = 20, Shape = "quadruped" });
        Assert.Equal(Gait.Swim, fish.Plan.Mode);
        Assert.True(fish.Plan.HeightM > 4);
        var dog = new Creature(new Home { Plan = new BodyPlan(new Species { HeightM = 1, Shape = "quadruped" }, DrawnSizes.Sanctuary) }, 0);
        dog.Become(new Species { HeightM = 2, Shape = "fish" });
        Assert.Equal(Gait.Walk, dog.Plan.Mode);
    }

    /// <summary>The land of zoo() in scripts/golden.mjs.</summary>
    private sealed class RoundLake : ICreatureLand
    {
        public double HeightAt(double x, double z) => x * 0.02 + z * 0.01;

        public double? WaterAt(double x, double z) => Maths.Hypot(x - 27, z + 21) < 11 ? -0.6 : null;

        public bool Blocked(double x, double z, Gait mode) => mode == Gait.Swim ? WaterAt(x, z) == null : mode != Gait.Fly && (WaterAt(x, z) != null || Maths.Hypot(x + 30, z + 6) < 2);
    }

    [Fact]
    public void The_trainer_moves_the_same()
    {
        var r = Recording.Load("trainer.json").GetProperty("recordings")[0];
        foreach (var want in r.GetProperty("rigs").EnumerateArray())
            Assert.Equal(want.GetProperty("rig").As<Dictionary<string, string>>().OrderBy(p => p.Key), new HumanRig(want.GetProperty("bones").As<string[]>()).Bones.OrderBy(p => p.Key));
        TrainerState? before = null;
        foreach (var want in r.GetProperty("states").EnumerateArray())
        {
            var mover = new Movement.Mover { Mode = Enum.Parse<Movement.MoveMode>(want.GetProperty("mode").GetString()!, true), Moving = want.Number("moving"), Vy = want.Number("vy") };
            before = HumanPose.StateOf(mover, before);
            Assert.Equal(want.GetProperty("state").GetString(), before.ToString(), ignoreCase: true);
        }
        foreach (var want in r.GetProperty("poses").EnumerateArray())
        {
            var state = Enum.Parse<TrainerState>(want.GetProperty("state").GetString()!, true);
            Recording.Same(HumanPose.At(state, want.Number("phase"), want.Number("speed"), want.Number("t"), want.Number("bank")), want.GetProperty("pose"), $"{state}");
        }
    }

    [Fact]
    public void Skeletons_are_the_same()
    {
        var r = Recording.Load("skeletons.json").GetProperty("recordings")[0];
        foreach (var want in r.GetProperty("layouts").EnumerateArray())
        {
            string mode = want.GetProperty("mode").GetString()!;
            var measured = want.GetProperty("measured");
            var layout = new RigLayout(want.GetProperty("box").As<Bounds3>(), Enum.Parse<Gait>(mode, true), measured.Maybe("torso")?.GetDouble(), measured.Maybe("span")?.GetDouble());
            Recording.Same(layout.Bones.Select(b => new { b.Name, b.Parent, At = new[] { b.X, b.Y, b.Z } }), want.GetProperty("bones"), mode);
            foreach (var p in want.GetProperty("points").EnumerateArray())
            {
                double At(int i) => p.GetProperty("at")[i].GetDouble();
                Recording.Same(layout.Assign(At(0), At(1), At(2)).Select(b => new[] { b.bone, b.weight }), p.GetProperty("bones"), $"{mode} {p.GetProperty("at")}");
            }
        }
        foreach (var want in r.GetProperty("names").EnumerateArray())
        {
            var parts = new BoneParts(want.GetProperty("bones").As<string[]>(), want.GetProperty("flies").GetBoolean());
            foreach (var part in want.GetProperty("parts").EnumerateObject())
            {
                var got = ((List<BoneParts.Bone>)typeof(BoneParts).GetField(char.ToUpperInvariant(part.Name[0]) + part.Name[1..])!.GetValue(parts)!).Select(b => b.Name).OrderBy(b => b);
                Assert.Equal(part.Value.As<string[]>().Select(b => b[..b.LastIndexOf(':')]).OrderBy(b => b), got);
            }
        }
    }

    /// <summary>The Sanctuary's own land: only with the recordings `golden.mjs many` writes (GOLDEN_DIR).</summary>
    [Fact]
    public void The_whole_land_is_the_same()
    {
        if (!Recording.Has("world.json")) return;
        var world = Recording.Load("world.json").As<SanctuaryWorld>();
        var land = new Land(world, MemoryMarshal.Cast<byte, float>(Recording.Bytes("heights.bin")).ToArray());
        int wet = 0;
        foreach (var spot in Recording.Load("spots.json").EnumerateArray())
        {
            double x = spot.Number("x");
            double z = spot.Number("z");
            // (The heights are rounded to 32 bits, and drawn 3 cm under the ones the game walks on.)
            Assert.True(Math.Abs(land.HeightAt(x, z) - spot.Number("height")) < 0.031, $"({x}, {z}): {land.HeightAt(x, z)}, recorded {spot.Number("height")}");
            double? water = land.WaterAt(x, z);
            // (The game asks the exact shore where a client has the drawn one, whose triangles cut its curves short.)
            if (Math.Abs(land.HeightAt(x, z) - (world.Waters[0].Level - 0.15)) > 0.1) Assert.True(spot.Maybe("water")?.GetDouble() == water, $"({x}, {z}): water {water}, recorded {spot.Maybe("water")}, ground {land.HeightAt(x, z)}");
            if (water != null) wet++;
        }
        Assert.True(wet > 20, "some of the spots are in the lake");
        Assert.True(land.IsSolid(world.Nature.Trees[0].X, world.Nature.Trees[0].Z));
        Assert.False(land.IsSolid(world.Start.X, world.Start.Z));
        Assert.False(land.IsSolid(world.Ledge.X, world.Ledge.Z), "the rock to climb onto isn't in the way");
        Assert.Equal(0, land.PathDistance(world.Paths.Lines[0].Points[0][0], world.Paths.Lines[0].Points[0][1]), 9);
    }
}
