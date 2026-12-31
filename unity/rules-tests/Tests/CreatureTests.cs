namespace Anthropomorphic.Rules.Tests;

public class CreatureTests
{
    [Fact]
    public void Sizes_and_builds_are_the_same()
    {
        int n = 0;
        foreach (var r in Recording.Load("creatures.json").GetProperty("recordings").EnumerateArray())
        {
            string at = $"creature {n++}";
            var species = r.GetProperty("species").As<Species>();
            var plan = new BodyPlan(species, DrawnSizes.Sanctuary);
            Recording.Same(DrawnSizes.Sanctuary.Height(species.HeightM), r.GetProperty("sanctuaryHeight"), $"{at} in the Sanctuary");
            Recording.Same(DrawnSizes.Battle.Height(species.HeightM), r.GetProperty("battleHeight"), $"{at} in battle");
            Recording.Matches(plan, r.GetProperty("plan"), at, "measure");
            Recording.Same(plan.Long ? "length" : "height", r.GetProperty("plan").GetProperty("measure"), $"{at} measure");
            Recording.Same(plan.GaitRate(plan.WalkSpeed), r.GetProperty("gaitAtWalk"), $"{at} gait");
            Recording.Same(BodyInBattle.Of(new BodyPlan(species, DrawnSizes.Battle)), r.GetProperty("battleBody"), $"{at} battle body");
        }
        Assert.True(n >= 42, "every shape in three sizes");
    }

    [Fact]
    public void Poses_are_the_same()
    {
        foreach (var r in Recording.Load("poses.json").GetProperty("recordings").EnumerateArray())
        {
            var mode = Enum.Parse<Gait>(r.GetProperty("mode").GetString()!, true);
            foreach (var p in r.GetProperty("poses").EnumerateArray())
            {
                var at = p.GetProperty("at");
                var pose = CreaturePose.At(mode, at.Number("phase"), at.Number("move"), at.Number("t"), at.Flag("air"), at.Maybe("effort")?.GetDouble());
                Recording.Matches(pose, p.GetProperty("pose"), $"{mode} {at}");
            }
        }
    }
}
