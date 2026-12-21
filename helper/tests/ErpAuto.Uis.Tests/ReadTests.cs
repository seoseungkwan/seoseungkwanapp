using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using Xunit;

namespace ErpAuto.Uis.Tests;

// spec erp-auto TASK-2: 엑셀 읽기 · 묶기 = 웹 readErpFile · settleErpFiles (보기 파일 uis-read · uis-settle)
public class ReadTests
{
    public static IEnumerable<object[]> ReadNames() => Vectors.Names("uis-read.json");
    public static IEnumerable<object[]> SettleNames() => Vectors.Names("uis-settle.json");

    private static (byte[] Bytes, string Today) InputOf(string name)
    {
        var input = Vectors.Case("uis-read.json", name).GetProperty("input");
        return (Convert.FromBase64String(input.GetProperty("bytes").GetString()!), input.GetProperty("today").GetString()!);
    }

    [Theory]
    [MemberData(nameof(ReadNames))]
    public void AC_17004_1_read_matches_web(string name)
    {
        var (bytes, today) = InputOf(name);
        Vectors.Same(Vectors.Case("uis-read.json", name).GetProperty("output"), UisErpRead.Read(bytes, today).ToJson(), name);
    }

    [Fact]
    public void AC_17004_2_error_codes_match_web()
    {
        foreach (var (name, code) in new[] { ("income-week", "E-UIS-ONE-DAY"), ("visits-no-date", "E-UIS-DATE"), ("rx-future", "E-UIS-FUTURE"), ("rsv-filter", "E-UIS-FILTER") })
        {
            var (bytes, today) = InputOf(name);
            var file = UisErpRead.Read(bytes, today);
            Assert.Equal("refused", file.Status);
            Assert.Equal(code, file.Code);
        }
    }

    [Theory]
    [MemberData(nameof(SettleNames))]
    public void AC_17004_3_settle_matches_web(string name)
    {
        var c = Vectors.Case("uis-settle.json", name);
        var files = c.GetProperty("input").GetProperty("files").EnumerateArray().Select(ErpUisFile.FromJson).ToList();
        var settled = UisErpRead.Settle(files);
        var actual = new System.Text.Json.Nodes.JsonArray();
        foreach (var f in settled) actual.Add(f.ToJson());
        Vectors.Same(c.GetProperty("output"), actual, name);
    }

    [Fact]
    public void AC_17004_4_format_from_leading_bytes_not_extension()
    {
        Assert.Equal("biff8", UisErpRead.FormatOf(InputOf("visits-normal-biff8").Bytes));
        Assert.Equal("xlsx", UisErpRead.FormatOf(InputOf("visits-normal-xlsx").Bytes));
        Assert.Equal("html", UisErpRead.FormatOf(InputOf("visits-normal-html").Bytes));
        Assert.Equal("xlml", UisErpRead.FormatOf(InputOf("visits-normal-xlml").Bytes));
        var text = Encoding.UTF8.GetBytes("내원일,인원수,신규환자\n2026-11-23,97,7\n");
        Assert.Null(UisErpRead.FormatOf(text));
        var refused = UisErpRead.Read(text, "2026-11-27");
        Assert.Equal("refused", refused.Status);
        Assert.Equal("E-AUTO-UIS-FORMAT", refused.Code);
    }

    [Fact]
    public void AC_17004_5_wrong_day_is_refused()
    {
        var (bytes, today) = InputOf("visits-normal-biff8");
        Assert.Equal("read", UisErpRead.ReadFor(bytes, today, "2026-11-23").Status);
        var other = UisErpRead.ReadFor(bytes, today, "2026-11-24");
        Assert.Equal("refused", other.Status);
        Assert.Equal("E-AUTO-UIS-WRONG-DAY", other.Code);
    }

    [Fact]
    public void AC_17004_6_empty_day_reads_as_zero()
    {
        foreach (var name in new[] { "income-empty-day", "rx-empty-day", "visits-empty-day", "visitPatients-empty-day" })
        {
            var (bytes, today) = InputOf(name);
            var file = UisErpRead.Read(bytes, today);
            Assert.Equal("read", file.Status);
        }
    }
    [Fact]
    public void AC_17004_1_uisread_fromjson_round_trip()
    {
        foreach (var c in Vectors.Load("uis-read.json").GetProperty("cases").EnumerateArray())
        {
            var output = c.GetProperty("output");
            if (output.GetProperty("status").GetString() != "read") continue;
            var read = output.GetProperty("read");
            Vectors.Same(read, UisRead.FromJson(read).ToJson(), c.GetProperty("name").GetString()!);
            Vectors.Same(read, UisRead.FromJson(read.GetRawText()).ToJson(), c.GetProperty("name").GetString()!);
        }
        Assert.Equal(0.3, Qty.Add(0.1, 0.2));
        Assert.True(UisRxText.Is("CARM"));
        Assert.False(UisRxText.Is("010-1111-2222"));
        Assert.False(UisRxText.Is(""));
    }
}
