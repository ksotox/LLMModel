using System.Text.Json.Nodes;
using Anthropomorphic.Rules.World;

namespace Anthropomorphic.Rules.Tests;

/// <summary>The map editor's maths, against contracts/golden/map-editing.json, and a land that changes while you are on it.</summary>
public class MapEditingTests
{
    private static readonly JsonNode Recorded = JsonNode.Parse(Recording.Load("map-editing.json").GetProperty("recordings")[0].GetRawText())!;

    private static (double, double, double) Spot(JsonNode at) => ((double)at["x"]!, (double)at["y"]!, (double)at["z"]!);

    [Fact]
    public void Points_at_the_same_ground_and_pieces()
    {
        var plan = Recording.Load("map-editing.json").GetProperty("recordings")[0].GetProperty("plan").As<NaturePlan>();
        var lists = new Dictionary<string, Piece[]> { ["trees"] = plan.Trees, ["plants"] = plan.Plants, ["rocks"] = plan.Rocks, ["stones"] = plan.Stones };
        static double Hills(double x, double z) => 2 * Math.Sin(x / 9) + 1.5 * Math.Cos(z / 7);
        int picked = 0;
        foreach (var ray in Recorded["rays"]!.AsArray())
        {
            var (from, way) = (Spot(ray!["o"]!), Spot(ray["d"]!));
            var hit = Pointing.Ground(from, way, Hills, 200);
            Assert.Equal(ray["ground"] == null, hit == null);
            if (hit is { } h)
            {
                Assert.Equal((double)ray["ground"]!["x"]!, h.x, 6);
                Assert.Equal((double)ray["ground"]!["distance"]!, h.distance, 6);
            }
            var want = ray["piece"] is { } p ? lists[(string)p["kind"]!][(int)p["index"]!] : null;
            Assert.Same(want, Pointing.Piece(plan, from, way, 200));
            if (want != null) picked++;
        }
        Assert.True(picked > 20);
    }

    [Fact]
    public void Pieces_stand_as_deep_in_the_ground()
    {
        foreach (var s in Recorded["sinks"]!.AsArray())
        {
            var model = (string)s!["model"]!;
            Assert.Equal((string)s["kind"]!, Pointing.KindOf(model));
            Assert.Equal((double)s["sink"]!, Pointing.Sink(model, (double)s["scale"]!), 9);
        }
    }

    [Fact]
    public void Undo_and_redo_go_the_same_way()
    {
        var history = new EditHistory<string>("start");
        foreach (var s in Recorded["history"]!.AsArray())
        {
            switch ((string)s!["step"]!)
            {
                case "undo": history.Undo(); break;
                case "redo": history.Redo(); break;
                case "save": history.MarkSaved(); break;
                case var what: history.Do(what); break;
            }
            Assert.Equal(((string)s["current"]!, (bool)s["canUndo"]!, (bool)s["canRedo"]!, (bool)s["dirty"]!), (history.Current, history.Before != null, history.After != null, history.Dirty));
        }
        history = new EditHistory<string>("start");
        history.Do("stroke");
        history.Do("longer stroke", merge: true);
        history.Undo();
        Assert.Equal("start", history.Current);
    }

    private static Land Small()
    {
        var world = new SanctuaryWorld
        {
            Ground = new GroundInfo { Size = 8, Points = 5 },
            Waters = new[] { new Water { Id = "lake", X = -3, Z = -3, Radius = 1, Level = 1 } },
            Nature = new NaturePlan { Trees = new[] { new Piece { Model = "Pine_1", X = 1, Z = 1, Radius = 0.3 }, new Piece { Model = "Pine_1", X = 3, Z = 3, Radius = 0.3 } } },
        };
        return new Land(world, new float[25]);
    }

    [Fact]
    public void The_land_takes_an_edit()
    {
        var land = Small();
        Assert.True(land.IsSolid(1, 1));
        var heights = new byte[2 * 1 * 4];
        Buffer.BlockCopy(new[] { 2f, 3f }, 0, heights, 0, heights.Length);
        land.Apply(new WorldChanges
        {
            Ground = new GroundPatch { I = 2, J = 3, Width = 2, Depth = 1, Heights = heights },
            Nature = new NatureChanges
            {
                Gone = new NaturePlan { Trees = new[] { new Piece { Model = "Pine_1", X = 1, Z = 1 } } },
                Came = new NaturePlan { Rocks = new[] { new Piece { Id = "a1", Model = "Rock_Medium_1", X = -1, Z = 2, Radius = 0.5 } } },
            },
            Waters = new[] { new Water { Id = "lake", X = 3, Z = -3, Radius = 1, Level = 1 } },
        });
        Assert.Equal((2, 3, 0), (land.HeightAt(0, 2), land.HeightAt(2, 2), land.HeightAt(0, 0)));
        Assert.False(land.IsSolid(1, 1));
        Assert.True(land.IsSolid(3, 3));
        Assert.True(land.IsSolid(-1, 2));
        Assert.Null(land.WaterAt(-3, -3));
        Assert.Equal(1, land.WaterAt(3, -3));
        Assert.Throws<ArgumentException>(() => land.Apply(new WorldChanges { Ground = new GroundPatch { I = 4, J = 0, Width = 2, Depth = 1, Heights = heights } }));
    }

    [Fact]
    public void Pieces_snap_to_a_grid_or_stay_where_they_are()
    {
        Assert.Equal(12.5, Pointing.OnGrid(12.34, 0.5));
        Assert.Equal(-4, Pointing.OnGrid(-4.9, 2));
        Assert.Equal(3.21, Pointing.OnGrid(3.21, 0));
    }
}
