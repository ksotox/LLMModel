using System.Text.Json;
using Anthropomorphic.Rules.RealTime;
using Anthropomorphic.Rules.TurnBased;

namespace Anthropomorphic.Rules.Tests;

public class BattleTests
{
    public static IEnumerable<object[]> TurnBattles => Recording.Numbers("turn-battles.json");

    public static IEnumerable<object[]> RealtimeBattles => Recording.Numbers("realtime-battles.json");

    [Fact]
    public void Random_numbers_are_the_same()
    {
        foreach (var r in Recording.Load("rng.json").GetProperty("recordings").EnumerateArray())
        {
            var rng = new Rng(r.GetProperty("seed").GetUInt32());
            foreach (var want in r.GetProperty("values").EnumerateArray()) Assert.Equal(want.GetDouble(), rng.Next());
        }
    }

    [Theory, MemberData(nameof(TurnBattles))]
    public void A_turn_based_battle_goes_the_same_way(int number)
    {
        var file = Recording.Load("turn-battles.json");
        var r = file.GetProperty("recordings")[number];
        Fighter Of(int side)
        {
            var f = file.GetProperty("fighters").GetProperty(r.GetProperty("fighters")[side].GetString()!);
            return new Fighter(f.GetProperty("name").GetString(), f.GetProperty("battle").As<CardBattle>());
        }
        var battle = new TurnBattle(Of(0), Of(1), new Rng(r.GetProperty("seed").GetUInt32()), r.GetProperty("weather").GetString());
        Recording.Same(battle.Opening, r.GetProperty("opening"), "opening");
        int n = 0;
        foreach (var turn in r.GetProperty("turns").EnumerateArray())
        {
            string at = $"turn {n++}";
            Recording.Same(battle.Turn, turn.GetProperty("who"), $"{at} who");
            var want = turn.GetProperty("action");
            var action = battle.ComputerChoice();
            Recording.Same(action.Kind, want.GetProperty("type"), $"{at}: the computer's choice");
            if (want.TryGetProperty("index", out var index)) Recording.Same(action.Index, index, $"{at}: the computer's choice");
            Recording.Same(battle.Act(action), turn.GetProperty("events"), at);
        }
        Recording.Same(battle.Winner, r.GetProperty("winner"), "winner");
        Recording.Same(battle.Fighters.Select(f => f.Hp), r.GetProperty("hp"), "hp");
    }

    [Theory, MemberData(nameof(RealtimeBattles))]
    public void A_real_time_battle_goes_the_same_way(int number)
    {
        var file = Recording.Load("realtime-battles.json");
        var r = file.GetProperty("recordings")[number];
        var pair = r.GetProperty("fighters").EnumerateArray().Select(id => file.GetProperty("fighters").GetProperty(id.GetString()!)).ToArray();
        var cards = pair.Select(f => f.GetProperty("battle").As<CardBattle>()).ToArray();
        var plans = pair.Select(f => new BodyPlan(f.GetProperty("species").As<Species>(), DrawnSizes.Battle)).ToArray();
        double scale = BodyInBattle.ScaleFor(plans[0].HeightM, plans[1].HeightM);
        var bodies = plans.Select(p => BodyInBattle.Of(p, scale)).ToArray();
        Recording.Same(bodies, r.GetProperty("bodies"), "bodies");
        Recording.Same(cards.Select(Move.Of), r.GetProperty("moves"), "moves");

        var battle = new RealtimeBattle((pair[0].GetProperty("name").GetString()!, cards[0], bodies[0]), (pair[1].GetProperty("name").GetString()!, cards[1], bodies[1]),
            new Rng(r.GetProperty("seed").GetUInt32()), r.GetProperty("weather").GetString()!, r.GetProperty("arena").GetString()!, true,
            Difficulty.Of(r.GetProperty("difficulty").GetString()!),
            r.Maybe("obstacles")?.EnumerateArray().Select(o => new Obstacle(o.Number("x"), o.Number("z"), o.Number("r"), o.Number("h", double.PositiveInfinity))));
        var events = new Queue<JsonElement>(r.GetProperty("events").EnumerateArray());
        var snapshots = new Queue<JsonElement>(r.GetProperty("snapshots").EnumerateArray());
        var inputs = r.Maybe("inputs") is { } list ? new Queue<JsonElement>(list.EnumerateArray()) : null;
        CheckSnapshot(battle, snapshots.Dequeue());
        Intent held = default;
        double steps = 60 * r.Number("seconds", 181); // (scripts/golden.mjs records many battles only at their start)
        for (int n = 1; !battle.Over && n <= steps; n++)
        {
            if (inputs != null && inputs.TryPeek(out var input) && input.GetProperty("step").GetInt32() == n) held = Read(inputs.Dequeue());
            foreach (var e in battle.Step(inputs == null ? battle.ComputerIntent(0) : held))
            {
                Assert.True(events.TryDequeue(out var want), $"step {n}: {e.Type}, recorded nothing more");
                Assert.True(want.GetProperty("step").GetInt32() == n && want.GetProperty("type").GetString() == e.Type, $"step {n}: {e.Type}, recorded {want}");
                Recording.Matches(e, want, $"step {n} {e.Type}", "step");
            }
            if (n % 30 == 0 || battle.Over)
            {
                Assert.Equal(snapshots.Peek().GetProperty("step").GetInt32(), n);
                CheckSnapshot(battle, snapshots.Dequeue());
            }
        }
        Assert.Empty(events);
        Assert.Empty(snapshots);
        Recording.Same(battle.Winner, r.GetProperty("winner"), "winner");
    }

    private static Intent Read(JsonElement i) => new()
    {
        MoveX = i.GetProperty("move").Number("x"), MoveZ = i.GetProperty("move").Number("z"), Jump = i.Flag("jump"), Dodge = i.Flag("dodge"), Use = i.Maybe("use")?.GetInt32(),
    };

    private static void CheckSnapshot(RealtimeBattle battle, JsonElement want)
    {
        string at = $"step {want.GetProperty("step")}";
        if (want.TryGetProperty("zone", out var zone)) Recording.Same(battle.Zone, zone, $"{at} zone");
        if (want.TryGetProperty("shots", out var shots)) Recording.Same(battle.Shots.Count, shots, $"{at} shots");
        Recording.Same(battle.Fighters.Select(f => new { f.X, f.Y, f.Z, f.Hp, f.Energy, f.Facing, f.Dodges, Action = f.Action?.Index }), want.GetProperty("fighters"), at);
    }

    [Fact]
    public void Two_people_can_play_without_the_computer()
    {
        var battle = new RealtimeBattle(("A", new CardBattle(), null!), ("B", new CardBattle(), null!), new Rng(1), versusComputer: false);
        for (int i = 0; i < 120; i++) Assert.Empty(battle.Step(null));
        Assert.Equal(-battle.Fighters[1].X, battle.Fighters[0].X, 9);
    }

    [Fact]
    public void An_attack_without_the_energy_is_refused()
    {
        var card = new CardBattle { Hp = 50, Attacks = new[] { new Attack { Name = "Big", Cost = new[] { "Fire", "Fire" }, Damage = new Damage { Base = 30 } } } };
        var battle = new TurnBattle(new Fighter("A", card), new Fighter("B", card), new Rng(3));
        Assert.False(battle.CanDo(BattleAction.Attack(0)));
        Assert.Throws<InvalidOperationException>(() => battle.Act(BattleAction.Attack(0)));
        Assert.Throws<InvalidOperationException>(() => battle.Act(BattleAction.Attack(7)));
    }
}
