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

public class LooksTests
{
    [Theory]
    [InlineData("Eye", "", true)]
    [InlineData("pm0025_00_Mat", "pm0025_00_Eye1.png", true)]
    [InlineData("EyeIris", "", false)]
    [InlineData("Eyebrow", "", false)]
    [InlineData("Body", "pm0025_00_Body.png", false)]
    public void EyesAreToldByName(string material, string picture, bool eye) => Assert.Equal(eye, Looks.IsEye(material, picture));

    [Theory]
    [InlineData("FireCore", "", 126, true)]
    [InlineData("Mat", "FireSten1", 4, true)]
    [InlineData("Hair", "", 77, true)]
    [InlineData("Hair", "", 25, false)]
    [InlineData("Body", "", 4, false)]
    public void FireIsToldByName(string material, string picture, int dexId, bool fire) => Assert.Equal(fire, Looks.IsFlame(material, picture, dexId));

    [Fact]
    public void EyesBlinkNowAndThenAndAreOpenInBetween()
    {
        var timer = new BlinkTimer(new Rng(7));
        int blinks = 0;
        double shutFor = 0;
        double before = 0;
        for (int i = 0; i < 60 * 120; i++)
        {
            double shut = timer.Step(1 / 60.0);
            Assert.InRange(shut, 0, 1);
            if (shut > 0 && before == 0) blinks++;
            if (shut > 0) shutFor += 1 / 60.0;
            before = shut;
        }
        Assert.InRange(blinks, 20, 50); // in two minutes
        Assert.InRange(shutFor / blinks, 0.1, 0.18);
    }
}
