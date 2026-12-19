using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using Xunit;

namespace ErpAuto.Uis.Tests;

// 보기 파일(helper/tests/erp-auto/*.json, 웹 TS가 만듦)을 싣고 경우마다 견준다 (spec erp-auto design.md 5절)
public static class Vectors
{
    public static JsonElement Load(string file)
    {
        using var stream = typeof(Vectors).Assembly.GetManifestResourceStream("vectors/" + file)
            ?? throw new FileNotFoundException("vectors/" + file);
        using var doc = JsonDocument.Parse(stream);
        return doc.RootElement.Clone();
    }

    /** 경우 이름 목록(xunit MemberData) */
    public static IEnumerable<object[]> Names(string file) =>
        Load(file).GetProperty("cases").EnumerateArray().Select(c => new object[] { c.GetProperty("name").GetString()! });

    public static JsonElement Case(string file, string name) =>
        Load(file).GetProperty("cases").EnumerateArray().First(c => c.GetProperty("name").GetString() == name);

    public static void Same(JsonElement expected, JsonNode? actual, string name)
    {
        var got = JsonDocument.Parse(actual?.ToJsonString() ?? "null").RootElement;
        Assert.True(JsonElement.DeepEquals(expected, got), name + "\nexpected " + expected.GetRawText() + "\nactual   " + got.GetRawText());
    }
}
