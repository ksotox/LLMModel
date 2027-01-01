using System.Text.Json;
using Anthropomorphic.Rules.World;

namespace Anthropomorphic.Rules.Tests;

public class ReefTests
{
    private const double Step = 1.0 / 60;
    private static JsonElement Recorded => Recording.Load("reef.json").GetProperty("recordings")[0];

    [Fact]
    public void The_seabed_and_all_that_stands_on_it_are_the_same()
    {
        foreach (var want in Recorded.GetProperty("seabeds").EnumerateArray())
        {
            var reef = new Reef(want.Number("flat"), want.Number("clear"));
            foreach (var h in want.GetProperty("heights").EnumerateArray()) Recording.Same(reef.HeightAt(h.Number("x"), h.Number("z")), h.GetProperty("y"), $"height {h}");
            var layout = want.GetProperty("layout");
            Recording.Same(reef.Kelp, layout.GetProperty("kelp"), "kelp");
            Recording.Same(reef.Obstacles, layout.GetProperty("obstacles"), "obstacles");
            Recording.Same(reef.Boulders, layout.GetProperty("boulders"), "boulders");
            Recording.Same(Reef.Arches, layout.GetProperty("arches"), "arches");
            Recording.Same(reef.Spots.Select(s => new { s.X, s.Y, s.Z }), layout.GetProperty("spots"), "spots");
        }
    }

    [Fact]
    public void The_fish_swim_the_same_way()
    {
        var reef = new Reef();
        var school = new FishSchool(8, 5, -10, 12, 1);
        var want = Recorded.GetProperty("fish");
        for (int n = 1; n <= 20 * 60; n++)
        {
            school.Step(n * Step, Step, (8 + Math.Cos(n / 200.0) * 9, 5, -10 + Math.Sin(n / 200.0) * 6), reef);
            if (n % 120 == 0) Recording.Same(school.All.Select(f => new { f.X, f.Y, f.Z, f.Vx, f.Vy, f.Vz }), want[n / 120 - 1], $"step {n}");
        }
    }

    [Fact]
    public void Pokemon_drift_and_follow_the_same_way()
    {
        var reef = new Reef();
        var rng = new Rng(6);
        var creatures = Recorded.GetProperty("sizes").EnumerateArray().Select((s, i) =>
        {
            var plan = new BodyPlan(s.ValueKind == JsonValueKind.Null ? null : s.As<Species>(), DrawnSizes.Sanctuary, 1);
            return new Creature(new Home { X = reef.Spots[i].X, Z = reef.Spots[i].Z, Plan = plan }, i) { Y = reef.Spots[i].Y };
        }).ToList();
        var want = Recorded.GetProperty("steps");
        for (int n = 1; n <= 40 * 60; n++)
        {
            if (n == 20 * 60) for (int i = 0; i < creatures.Count; i += 2) creatures[i].State = CreatureState.Follow;
            foreach (var c in creatures) Zoo.Drift(c, Step, (Math.Sin(n / 300.0) * 14, 6 + Math.Sin(n / 170.0) * 4, Math.Cos(n / 300.0) * 14), rng, reef);
            if (n % 120 == 0) Recording.Same(creatures.Select(c => new { c.X, c.Y, c.Z, c.Facing, c.Speed, c.Bob, State = c.State.ToString().ToLowerInvariant() }), want[n / 120 - 1], $"step {n}");
        }
    }
}
