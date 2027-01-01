using System;
using System.Linq;
using Anthropomorphic.Rules;
using Xunit;

public class CheckupTests
{
    private static byte[] Picture(Func<int, (int r, int g, int b)> at) => Enumerable.Range(0, 10000).SelectMany(i => { var (r, g, b) = at(i); return new[] { (byte)r, (byte)g, (byte)b }; }).ToArray();

    private static (int, int, int) Meadow(int i) => (40 + i * 7 % 120, 90 + i * 13 % 140, 30 + i * 5 % 90);

    [Fact]
    public void A_meadow_is_fine_and_so_is_one_at_night()
    {
        Assert.Null(Checkup.Wrong(Picture(Meadow)));
        Assert.Null(Checkup.Wrong(Picture(i => { var (r, g, b) = Meadow(i); return (r / 4, g / 4, b / 2); })));
    }

    [Fact]
    public void Pink_black_white_and_empty_are_not()
    {
        Assert.Contains("pink on 5%", Checkup.Wrong(Picture(i => i % 20 == 0 ? (255, 0, 255) : Meadow(i))));
        Assert.Contains("pink on under 1%", Checkup.Wrong(Picture(i => i % 200 == 0 ? (255, 0, 255) : Meadow(i))));
        Assert.Null(Checkup.Wrong(Picture(i => i % 1000 == 0 ? (255, 0, 255) : Meadow(i)))); // (a flower)
        Assert.Contains("black on 100%", Checkup.Wrong(Picture(_ => (1, 2, 3))));
        Assert.Contains("white on 100%", Checkup.Wrong(Picture(_ => (255, 255, 254))));
        Assert.Contains("one colour", Checkup.Wrong(Picture(i => (90, 140, 200 + i % 3))));
        Assert.Equal("no picture", Checkup.Wrong(Array.Empty<byte>()));
    }

    [Fact]
    public void Errors_lose_the_key_and_the_name_in_a_path()
    {
        Assert.Equal(@"can't read ~\Documents\x.cs with (key)", Checkup.Clean(@"can't read C:\Users\Some One\Documents\x.cs with pdx_aB3-_x"));
        Assert.Equal("~/x and ~/y", Checkup.Clean("C:/Users/someone/x and /home/me/y"));
        Assert.Equal("", Checkup.Clean(null));
    }

    [Fact]
    public void A_trace_is_cut_to_the_games_own_lines()
    {
        string trace = "UnityEngine.Debug:Log\n  Anthropomorphic.Game.A:B () (at Assets/A.cs:1)\nSystem.X\nAnthropomorphic.Game.C:D ()\nAnthropomorphic.Game.E:F ()";
        Assert.Equal("Anthropomorphic.Game.A:B () (at Assets/A.cs:1)\nAnthropomorphic.Game.C:D ()", Checkup.Own(trace, 2));
        Assert.Equal("", Checkup.Own(null));
    }
}
