using System.Text.Json;
using Anthropomorphic.Rules.Movement;

namespace Anthropomorphic.Rules.Tests;

public class MovementTests
{
    public static IEnumerable<object[]> Movements => Recording.Numbers("movement.json");

    [Theory, MemberData(nameof(Movements))]
    public void A_walk_flight_or_dive_goes_the_same_way(int number)
    {
        var r = Recording.Load("movement.json").GetProperty("recordings")[number];
        string id = r.GetProperty("id").GetString()!;
        string kind = r.GetProperty("kind").GetString()!;
        var ground = new TestGround(r.GetProperty("ground"), r.Maybe("sea"));
        var p = kind == "swimmer" ? Mover.InWater() : Mover.OnFoot();
        if (r.Flag("drop")) MoverRules.StartSkyDrop(p, ground);
        var states = new Queue<JsonElement>(r.GetProperty("states").EnumerateArray());
        void Check(int step)
        {
            var want = states.Dequeue();
            Assert.Equal(want.GetProperty("step").GetInt32(), step);
            // (The climb in progress isn't recorded; its effect on x, y and z is.)
            Recording.Matches(p, want, $"{id} step {step}", "step", "mantle");
        }
        Check(0);
        int n = 0;
        foreach (var entry in r.GetProperty("inputs").EnumerateArray())
        {
            var input = Read(entry[1]);
            for (int i = (int)Math.Max(1, Maths.Round(entry[0].GetDouble() * 60)); i > 0; i--)
            {
                if (kind == "swimmer") MoverRules.StepSwimmer(p, input, 1.0 / 60, ground);
                else if (kind == "flyer") MoverRules.StepFlyer(p, input, 1.0 / 60, ground);
                else MoverRules.Step(p, input, 1.0 / 60, ground);
                if (++n % 15 == 0) Check(n);
            }
        }
        Check(n);
        Assert.Empty(states);
    }

    private static MoveInput Read(JsonElement i) => new()
    {
        X = i.Number("x"), Z = i.Number("z"), Up = i.Number("up"), Forward = i.Maybe("steer")?.Number("f") ?? 0, Right = i.Maybe("steer")?.Number("r") ?? 0,
        Jump = i.Flag("jump"), JumpHeld = i.Flag("jumpHeld"), Sprint = i.Flag("sprint"), Down = i.Flag("down"), Land = i.Flag("land"), Fast = i.Flag("fast"),
    };

    [Fact]
    public void A_turned_ledge_is_a_turned_box()
    {
        var ledge = new Ledge(10, 0, 4, 1, 1, Math.PI / 2);
        Assert.True(ledge.Contains(10, 1.9));
        Assert.False(ledge.Contains(11.9, 0));
    }

    /// <summary>The ground of a recording, built from its description as testGround() in scripts/golden.mjs does.</summary>
    private sealed class TestGround : IGround, ISea
    {
        private readonly double slopeX, slopeZ;
        private readonly JsonElement? pool, post;

        public TestGround(JsonElement ground, JsonElement? sea)
        {
            slopeX = ground.Number("slopeX");
            slopeZ = ground.Number("slopeZ");
            pool = ground.Maybe("pool");
            post = ground.Maybe("post");
            if (ground.Maybe("ledge") is { } l) Ledge = new Ledge(l.Number("x"), l.Number("z"), l.Number("width"), l.Number("depth"), l.Number("top"));
            Radius = sea?.Number("radius") ?? ground.Number("radius", 100);
            Top = sea?.Number("top") ?? 0;
            Obstacles = sea?.Maybe("obstacles")?.EnumerateArray().Select(o => new Sphere(o.Number("x"), o.Number("y"), o.Number("z"), o.Number("r"))).ToArray() ?? Array.Empty<Sphere>();
        }

        public double Radius { get; }

        public double AirRadius => 300;

        public Ledge? Ledge { get; }

        public double Top { get; }

        public IReadOnlyList<Sphere> Obstacles { get; }

        private static bool Within(JsonElement? circle, double x, double z) => circle is { } c && Maths.Hypot(x - c.Number("x"), z - c.Number("z")) < c.Number("r");

        public double HeightAt(double x, double z) => x * slopeX + z * slopeZ - (Within(pool, x, z) ? pool!.Value.Number("deep") : 0);

        public double? WaterAt(double x, double z) => Within(pool, x, z) ? pool!.Value.Number("level") : null;

        public bool IsSolid(double x, double z) => Within(post, x, z);

        public double LiftAt(double x, double z) => 0;
    }
}
