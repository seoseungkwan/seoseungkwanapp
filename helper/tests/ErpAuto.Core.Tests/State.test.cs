using System.IO;
using System.Text.Json;
using ErpAuto.Core.Contracts;
using Xunit;

namespace ErpAuto.Core.Tests;

public class StateTests
{
    [Fact]
    public void AC_17009_5_state_has_only_listed_fields()
    {
        var st = new ErpAutoState { Installed = "2026-12-01", AutoOnSince = "2026-12-10", FirstNowDone = true };
        st.Days["2026-12-18"] = new DayState { S = DayStatus.Partial, Tries = 2, Cells = 40, Code = "E-AUTO-ERP-SAVE", How = RunHow.Retry };
        var text = StateFile.ToJson(st, "2026-12-19");
        using var doc = JsonDocument.Parse(text);
        var root = doc.RootElement;
        Assert.Equal(new[] { "v", "installed", "autoOnSince", "firstNowDone", "erpHospitalHash", "days" }, Names(root));
        var day = root.GetProperty("days").GetProperty("2026-12-18");
        Assert.Equal(new[] { "s", "tries", "cells", "code", "how" }, Names(day));
        Assert.Equal("partial", day.GetProperty("s").GetString());
        Assert.Equal(JsonValueKind.Null, root.GetProperty("erpHospitalHash").ValueKind);
    }

    [Fact]
    public void AC_17009_5_read_drops_unknown_and_bad_values_and_old_days()
    {
        using var dir = new TestDir();
        File.WriteAllText(dir.File("state.json"),
            "{\"v\":1,\"installed\":\"2026-11-01\",\"autoOnSince\":\"bad\",\"firstNowDone\":true,\"erpHospitalHash\":\"가짜병원\",\"amount\":5," +
            "\"days\":{\"2026-12-18\":{\"s\":\"done\",\"tries\":9,\"cells\":46,\"code\":null,\"how\":\"auto\",\"name\":\"가짜\"}," +
            "\"2026-12-17\":{\"s\":\"weird\"},\"2026-11-01\":{\"s\":\"done\"},\"x\":{\"s\":\"done\"}}}");
        var st = StateFile.Read(dir.Path, "2026-12-19");
        Assert.Equal("2026-11-01", st.Installed);
        Assert.Null(st.AutoOnSince);
        Assert.True(st.FirstNowDone);
        Assert.Null(st.ErpHospitalHash);
        Assert.Single(st.Days);
        Assert.Equal(3, st.Days["2026-12-18"].Tries);
        var text = StateFile.ToJson(st, "2026-12-19");
        Assert.DoesNotContain("가짜", text);
        Assert.DoesNotContain("amount", text);
    }

    [Fact]
    public void AC_17009_5_write_round_trips_and_prunes_30_days()
    {
        using var dir = new TestDir();
        var st = new ErpAutoState { Installed = "2026-10-01" };
        st.Days["2026-11-01"] = new DayState { S = DayStatus.Done };
        st.Days["2026-12-01"] = new DayState { S = DayStatus.Failed, Tries = 3, Code = "E-AUTO-UIS-LOGIN", How = RunHow.Auto };
        StateFile.Write(dir.Path, st, "2026-12-19");
        var back = StateFile.Read(dir.Path, "2026-12-19");
        Assert.False(back.Days.ContainsKey("2026-11-01"));
        Assert.Equal("E-AUTO-UIS-LOGIN", back.Days["2026-12-01"].Code);
        Assert.Equal(RunHow.Auto, back.Days["2026-12-01"].How);
    }

    [Fact]
    public void AC_17009_5_missing_file_is_new_state()
    {
        using var dir = new TestDir();
        var st = StateFile.Read(dir.Path, "2026-12-19");
        Assert.Equal("2026-12-19", st.Installed);
        Assert.False(st.FirstNowDone);
        Assert.Empty(st.Days);
    }

    private static string[] Names(JsonElement e)
    {
        var list = new System.Collections.Generic.List<string>();
        foreach (var p in e.EnumerateObject()) list.Add(p.Name);
        return list.ToArray();
    }
}
