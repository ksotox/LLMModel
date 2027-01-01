using System.Collections;
using System.Collections.Concurrent;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Text.Json;

namespace Anthropomorphic.Rules.Tests;

/// <summary>Reads contracts/golden, what the JavaScript rules did, and says where C# differs.</summary>
internal static class Recording
{
    /// <summary>How far off a number may be (contracts/README.md): sines and long sums differ in the last digits between languages.</summary>
    private const double Tolerance = 1e-6;
    private static readonly ConcurrentDictionary<string, JsonElement> Read = new();
    private static readonly JsonSerializerOptions Options = new() { IncludeFields = true, PropertyNameCaseInsensitive = true };

    /// <summary>GOLDEN_DIR: recordings from elsewhere, to try many more battles than are kept (unity/README.md).</summary>
    private static string Folder([CallerFilePath] string here = "") =>
        Environment.GetEnvironmentVariable("GOLDEN_DIR") ?? Path.Combine(Path.GetDirectoryName(here)!, "../../../contracts/golden");

    public static JsonElement Load(string name) => Read.GetOrAdd(name, n => JsonDocument.Parse(File.ReadAllText(Path.Combine(Folder(), n))).RootElement);

    public static bool Has(string name) => File.Exists(Path.Combine(Folder(), name));

    public static byte[] Bytes(string name) => File.ReadAllBytes(Path.Combine(Folder(), name));

    public static IEnumerable<object[]> Numbers(string name) => Enumerable.Range(0, Load(name).GetProperty("recordings").GetArrayLength()).Select(i => new object[] { i });

    public static T As<T>(this JsonElement json) => json.Deserialize<T>(Options)!;

    public static JsonElement? Maybe(this JsonElement json, string key) => json.TryGetProperty(key, out var v) && v.ValueKind != JsonValueKind.Null ? v : null;

    public static double Number(this JsonElement json, string key, double otherwise = 0) => json.Maybe(key)?.GetDouble() ?? otherwise;

    public static bool Flag(this JsonElement json, string key) => json.Maybe(key)?.GetBoolean() ?? false;

    /// <summary>
    /// Every recorded value must be in `actual`, under the same name and equal. What C# has and the recording doesn't must be
    /// empty (null, false or 0): the reference leaves such things out. `skip`: names checked elsewhere.
    /// </summary>
    public static void Matches(object actual, JsonElement recorded, string at, params string[] skip)
    {
        var members = new Dictionary<string, object?>(StringComparer.OrdinalIgnoreCase);
        const BindingFlags all = BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic;
        foreach (var f in actual.GetType().GetFields(all).Where(f => !f.IsPrivate)) members[f.Name] = f.GetValue(actual);
        foreach (var p in actual.GetType().GetProperties(all).Where(p => p.GetIndexParameters().Length == 0)) members[p.Name] = p.GetValue(actual);
        foreach (string name in skip) members.Remove(name);
        foreach (var want in recorded.EnumerateObject())
        {
            if (skip.Contains(want.Name)) continue;
            Assert.True(members.Remove(want.Name, out var got), $"{at}: C# has no {want.Name}");
            Same(got, want.Value, $"{at}.{want.Name}");
        }
        foreach (var (name, value) in members) Assert.True(value is null or false or 0 or 0.0, $"{at}: C# also has {name} = {value}");
    }

    public static void Same(object? got, JsonElement want, string at)
    {
        switch (want.ValueKind)
        {
            case JsonValueKind.Number:
                double w = want.GetDouble();
                double g = Convert.ToDouble(got);
                Assert.True(Math.Abs(g - w) <= Tolerance * Math.Max(1, Math.Abs(w)), $"{at}: {g}, recorded {w}");
                break;
            case JsonValueKind.True: case JsonValueKind.False: Assert.True(Equals(got, want.GetBoolean()), $"{at}: {got}, recorded {want}"); break;
            case JsonValueKind.String: Assert.True(string.Equals(got?.ToString(), want.GetString(), got is Enum ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal), $"{at}: {got}, recorded {want}"); break;
            case JsonValueKind.Null: Assert.True(got is null, $"{at}: {got}, recorded nothing"); break;
            case JsonValueKind.Array:
                var list = ((IEnumerable)got!).Cast<object?>().ToList();
                Assert.True(list.Count == want.GetArrayLength(), $"{at}: {list.Count} of them, recorded {want.GetArrayLength()}");
                for (int i = 0; i < list.Count; i++) Same(list[i], want[i], $"{at}[{i}]");
                break;
            default: Matches(got!, want, at); break;
        }
    }
}
