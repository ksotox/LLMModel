using System.Linq;
using Anthropomorphic.Rules;
using Xunit;

public class SteadySharpnessTests
{
    private const double Hz60 = 1000 / 60.0, Hz144 = 1000 / 144.0;

    private static int Seconds(SteadySharpness s, int n, double frame, double card, double refresh = Hz60) => Enumerable.Range(0, n).Count(_ => s.Second(frame, card, refresh));

    [Fact]
    public void One_heavy_second_changes_nothing_two_do()
    {
        var s = new SteadySharpness();
        Assert.Equal(0, Seconds(s, 1, 22, 21));
        Assert.Equal(0, Seconds(s, 1, 16.7, 15));
        Assert.Equal(0, Seconds(s, 1, 22, 21));
        Assert.Equal(1, Seconds(s, 1, 22, 21));
        Assert.Equal(16.7 / 22, s.Share, 6);
    }

    [Fact]
    public void A_late_processor_is_not_helped_by_fewer_points()
    {
        var s = new SteadySharpness();
        Assert.Equal(0, Seconds(s, 30, 30, 9));
        Assert.Equal(1, s.Share);
        Assert.True(Seconds(s, 30, 30, 0) > 0); // (not known: as in the web game)
    }

    [Fact]
    public void It_comes_back_when_there_is_room_and_settles()
    {
        var s = new SteadySharpness();
        Seconds(s, 4, 24, 23);
        double low = s.Share;
        Assert.Equal(0, Seconds(s, 4, 16.7, 8));
        Assert.Equal(1, Seconds(s, 1, 16.7, 8));
        Assert.True(s.Share > low);
        Seconds(s, 300, 16.7, 8);
        Assert.Equal(1, s.Share);
        Assert.Equal(0, Seconds(s, 100, 16.7, 8));
    }

    [Fact]
    public void Never_below_the_floor_and_at_most_three_changes_a_minute()
    {
        var s = new SteadySharpness();
        Assert.InRange(Seconds(s, 60, 40, 39), 1, 3);
        Seconds(s, 200, 40, 39);
        Assert.Equal(0.6, s.Share, 6);
        var fast = new SteadySharpness();
        Seconds(fast, 200, 14, 13.5, Hz144);
        Assert.Equal(0.75, fast.Share, 6);
    }

    [Fact]
    public void A_crawling_game_is_helped_at_once_but_not_while_something_opens()
    {
        var s = new SteadySharpness();
        Assert.True(s.Second(300, 290, Hz60));
        Assert.True(s.Second(200, 190, Hz60) || s.Share <= 0.61);
        var opening = new SteadySharpness();
        opening.Settle(3);
        Assert.Equal(0, Seconds(opening, 3, 300, 290));
        Assert.True(opening.Second(300, 290, Hz60));
        opening.Reset();
        Assert.Equal(1, opening.Share);
    }

    [Fact]
    public void Steady_light_work_does_not_see_saw()
    {
        // A card whose time follows the number of points: whatever is chosen, it comes to rest.
        foreach (double whole in new[] { 10.0, 15, 18, 22, 30, 45 })
        {
            var s = new SteadySharpness();
            int late = 0;
            for (int i = 0; i < 600; i++)
            {
                double card = 2 + (whole - 2) * s.Share * s.Share;
                bool changed = s.Second(System.Math.Max(Hz60, card + 1), card, Hz60);
                if (i >= 300 && changed) late++;
            }
            Assert.Equal(0, late);
        }
    }
}
