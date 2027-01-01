using Anthropomorphic.Rules.Controls;

namespace Tests;

public class KeyMapTests
{
    [Fact]
    public void OneKeyOneAction()
    {
        var keys = new KeyMap();
        Assert.Equal("WASD", keys.Moves);
        Assert.True(keys.Bind("jump", "E", 0));
        Assert.Equal(new[] { "E" }, keys["jump"]);
        Assert.Empty(keys["act"]);
        Assert.Equal("—", keys.Name("act"));
        Assert.True(keys.Bind("act", "F", 1)); // (a second key, where there is no first, is the first)
        Assert.Equal("F", keys.Name("act"));
        Assert.True(keys.Bind("run", "LeftShift", 1));
        Assert.Equal(new[] { "RightShift", "LeftShift" }, keys["run"]);
        keys.Bind("forward", "UpArrow", 0);
        Assert.Equal("↑ASD", keys.Moves);
        Assert.Equal(new[] { "UpArrow" }, keys["forward"]);
    }

    [Theory]
    [InlineData("Escape")]
    [InlineData("Digit3")]
    [InlineData("F11")]
    [InlineData("")]
    public void SomeKeysCantBeGiven(string key)
    {
        var keys = new KeyMap();
        string before = keys.Write();
        Assert.False(keys.Bind("jump", key, 0));
        Assert.Equal(before, keys.Write());
    }

    [Fact]
    public void WhatIsSavedComesBack()
    {
        var keys = new KeyMap();
        keys.Bind("battle", "Comma", 0);
        keys.Bind("act", "B", 1);
        keys.Bind("jump", "B", 0); // (takes it from `act`, and Space goes)
        var back = new KeyMap(keys.Write());
        foreach (var (id, _, _) in KeyMap.Actions) Assert.Equal(keys[id], back[id]);
        Assert.Equal(",", back.Name("battle"));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("nonsense")]
    [InlineData("gone=Q;=;;jump")]
    public void WhatCantBeReadLeavesTheUsualKeys(string? saved) => Assert.Equal(new KeyMap().Write(), new KeyMap(saved!).Write());
}
