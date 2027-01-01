namespace Anthropomorphic.Rules.Tests;

public class SpeedCheckTests
{
    [Fact]
    public void The_flight_and_the_sums_are_the_same()
    {
        var r = Recording.Load("speed-check.json").GetProperty("recordings")[0];
        Recording.Same(SpeedCheck.Length, r.GetProperty("length"), "length");
        Assert.Equal(r.GetProperty("parts").EnumerateArray().Select(p => (p.GetProperty("id").GetString()!, p.GetProperty("name").GetString()!)), SpeedCheck.Parts);
        foreach (var m in r.GetProperty("moments").EnumerateArray())
        {
            string at = $"at {m.Number("t")} s";
            var got = SpeedCheck.At(m.Number("t"));
            var want = m.Maybe("at");
            Assert.Equal(want.HasValue, got.HasValue);
            if (want is not { } w || got is not { } g) continue;
            Assert.Equal(w.GetProperty("part").GetInt32(), g.Part);
            Assert.Equal(w.GetProperty("measuring").GetBoolean(), g.Measuring);
            Place(g.From, w.GetProperty("from"), $"{at} from");
            Place(g.To, w.GetProperty("to"), $"{at} to");
        }
        foreach (var s in r.GetProperty("stats").EnumerateArray())
            Recording.Matches(new FrameStats(s.GetProperty("ms").EnumerateArray().Select(x => x.GetDouble()).ToArray()), s.GetProperty("stats"), "stats");
    }

    private static void Place(SpeedCheck.Spot got, System.Text.Json.JsonElement want, string at)
    {
        Recording.Same(got.X, want[0], at + " x");
        Recording.Same(got.Z, want[1], at + " z");
        Recording.Same(got.Up, want[2], at + " up");
    }
}
