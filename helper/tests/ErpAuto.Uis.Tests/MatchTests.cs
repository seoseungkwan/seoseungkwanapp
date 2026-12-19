using System.Collections.Generic;
using System.Text.Json.Nodes;
using Xunit;

namespace ErpAuto.Uis.Tests;

// spec erp-auto TASK-2 REQ-17022: 위쪽 표 · 아래쪽 표 맞춰 보기(보기 파일 uis-match)
public class MatchTests
{
    public static IEnumerable<object[]> Names() => Vectors.Names("uis-match.json");

    private static bool Run(string name)
    {
        var input = Vectors.Case("uis-match.json", name).GetProperty("input");
        var top = ErpUisRead.FromJson(input.GetProperty("top"));
        var bottom = ErpUisRead.FromJson(input.GetProperty("bottom"));
        var day = input.GetProperty("day").GetString()!;
        return input.GetProperty("kind").GetString() == "visits" ? TwoGridMatch.Visits(top, bottom, day) : TwoGridMatch.Rsv(top, bottom, day);
    }

    [Theory]
    [MemberData(nameof(Names))]
    public void AC_17022_1_match_matches_rule(string name)
    {
        Vectors.Same(Vectors.Case("uis-match.json", name).GetProperty("output"), JsonValue.Create(Run(name)), name);
    }

    [Fact]
    public void AC_17022_4_part_rows_refused()
    {
        Assert.False(Run("visits-part-rows"));
        Assert.False(Run("visits-other-day"));
        Assert.True(Run("visits-match"));
    }

    [Fact]
    public void AC_17022_7_rsv_match_uses_one_day()
    {
        Assert.True(Run("rsv-match"));
        Assert.False(Run("rsv-part-rows"));
    }
}
