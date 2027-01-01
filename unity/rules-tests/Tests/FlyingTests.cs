using System.Text.Json;
using Anthropomorphic.Rules.Movement;

namespace Anthropomorphic.Rules.Tests;

public class FlyingTests
{
    private const double Step = 1.0 / 60;

    [Fact]
    public void The_lift_runs_the_same_way()
    {
        foreach (var want in Recording.Load("flying.json").GetProperty("recordings")[0].GetProperty("lifts").EnumerateArray())
        {
            var lift = LiftOf(want);
            Recording.Same(lift.Length, want.GetProperty("length"), "length");
            Recording.Same(lift.Heads, want.GetProperty("heads"), "heads");
            foreach (var seat in want.GetProperty("seats").EnumerateArray()) Recording.Same(Parts(lift.SeatAt(seat.Number("s"), seat.Flag("up"))), seat.GetProperty("at"), $"seat {seat}");
            foreach (var chair in want.GetProperty("chairs").EnumerateArray()) Recording.Same(Parts(lift.Chair(chair.Number("u"))), chair.GetProperty("at"), $"chair {chair}");
        }
    }

    [Fact]
    public void A_rider_sits_at_the_same_place()
    {
        foreach (var want in Recording.Load("flying.json").GetProperty("recordings")[0].GetProperty("seats").EnumerateArray())
        {
            var hits = want.GetProperty("hits").EnumerateArray().Select(h => new Saddle.Hit(h.GetProperty("ray").GetInt32(), h.Number("y"), h.Number("z"), h.GetProperty("bone").GetString())).ToList();
            Assert.Equal(want.GetProperty("seat").GetInt32(), Saddle.Pick(hits, want.Number("height")));
        }
    }

    [Theory, InlineData(true), InlineData(false)]
    public void A_chair_takes_you_to_the_other_station(bool up)
    {
        var (lift, ground) = Hill();
        var p = Beside(lift, up, ground);
        Assert.Equal(up, LiftRide.At(lift, p));
        var ride = new LiftRide(lift, up, p);
        int steps = 0;
        while (!ride.Done && steps++ < 60 * 300) ride.Step(p, false, Step, ground);
        Assert.Equal(lift.Length / SkiLift.Speed, steps * Step, 1);
        Assert.Equal(MoveMode.Walk, p.Mode);
        var there = lift.Heads[up ? lift.Heads.Length - 1 : 0];
        Assert.InRange(Math.Sqrt(Math.Pow(p.X - there.X, 2) + Math.Pow(p.Z - there.Z, 2)), 5.9, 6.1);
        Assert.Equal(ground.HeightAt(p.X, p.Z), p.Y, 6);
    }

    [Fact]
    public void From_high_up_a_jump_opens_the_paraglider_and_low_down_it_does_nothing()
    {
        var (lift, ground) = Hill();
        var p = Beside(lift, true, ground);
        var ride = new LiftRide(lift, true, p);
        ride.Step(p, true, Step, ground);
        Assert.False(ride.Done);
        while (ride.S < lift.Length / 2) ride.Step(p, false, Step, ground);
        ride.Step(p, true, Step, ground);
        Assert.True(ride.Done);
        for (int i = 0; i < 5; i++) MoverRules.Step(p, new MoveInput { JumpHeld = true }, Step, ground);
        Assert.Equal(MoveMode.Paraglide, p.Mode);
    }

    [Fact]
    public void You_get_off_a_mount_beside_it_or_onto_the_wing()
    {
        var (_, ground) = Hill();
        var p = Mover.OnFoot();
        Saddle.GetOn(p, 5, 5, 0, ground);
        Assert.Equal(MoveMode.Ride, p.Mode);
        Assert.Null(Saddle.Effort(p));
        Saddle.GetOff(p, 0.5, ground);
        Assert.Equal(MoveMode.Walk, p.Mode);
        Assert.Equal(ground.HeightAt(p.X, p.Z), p.Y, 6);
        Assert.Equal(1.54, p.X - 5, 6);

        Saddle.GetOn(p, 5, 5, 0, ground);
        for (int i = 0; i < 60 * 4; i++) MoverRules.StepFlyer(p, new MoveInput { Forward = 1, JumpHeld = true }, Step, ground);
        Assert.True(p.Air);
        Assert.InRange(Saddle.Effort(p)!.Value, 0.05, 1.5);
        Saddle.GetOff(p, 0.5, ground);
        Assert.Equal(MoveMode.Paraglide, p.Mode);
    }

    private static object Parts(SkiLift.Seat s) => new { s.X, s.Y, s.Z, s.Heading };

    private static SkiLift LiftOf(JsonElement want)
    {
        var hill = want.GetProperty("hill");
        double Height(double x, double z) => hill.Number("a") * x + hill.Number("b") * Math.Sin(x / hill.Number("c")) + hill.Number("d") * Math.Cos(z / hill.Number("e"));
        (double, double, double) End(string name)
        {
            var at = want.GetProperty(name);
            return (at.Number("x"), Height(at.Number("x"), at.Number("z")), at.Number("z"));
        }
        return new SkiLift(End("low"), End("high"), Height);
    }

    private static Mover Beside(SkiLift lift, bool up, IGround ground)
    {
        var seat = lift.SeatAt(up ? 0 : lift.Length, up);
        var p = Mover.OnFoot(seat.X + 1, seat.Z + 1);
        p.Y = ground.HeightAt(p.X, p.Z);
        return p;
    }

    private static (SkiLift, IGround) Hill()
    {
        var ground = new Slope();
        return (new SkiLift((60, ground.HeightAt(60, 0), 0), (200, ground.HeightAt(200, 10), 10), ground.HeightAt), ground);
    }

    private sealed class Slope : IGround
    {
        public double HeightAt(double x, double z) => 0.3 * x;
        public double? WaterAt(double x, double z) => null;
        public bool IsSolid(double x, double z) => false;
        public double LiftAt(double x, double z) => 0;
        public double Radius => 290;
        public double AirRadius => 300;
        public Ledge? Ledge => null;
    }
}
