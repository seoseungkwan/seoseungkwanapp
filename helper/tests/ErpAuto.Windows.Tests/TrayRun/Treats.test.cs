using System;
using System.Linq;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Run;
using ErpAuto.Uis;
using Xunit;

namespace ErpAuto.Windows.Tests.TrayRun;

// spec erp-auto TASK-22 REQ-17025: 트레이가 셀 줄을 export에 싣고, 돌아온 신환 · 재진 수를 ERP 칸으로 넣는다
public class TreatsTests
{
    private const string Today = "2026-12-19";
    private const string Codes = "{\"v\":1,\"counts\":{\"carm\":[\"A1\"],\"ct\":[\"CT\"]},\"sales\":{\"manual\":[\"MM001\"],\"etc1\":[\"K1\"]},\"etcNames\":{\"etc1\":\"크라이오\"}}";

    private static Rig Start(string codes, params (string Key, long? New, long? Old)[] treats)
    {
        var rig = new Rig();
        rig.Store.Settings.CodesJson = codes;
        rig.Agent.Answer = (_, day) =>
        {
            var rx = new RxRead(day!, new[] { new RxLine("A1", "주사", 3, 3000) }, 3000, new string[0])
                .With(null, treats.Select(t => new RxTreat(t.Key, t.New, t.Old)).ToList(), new RxInjection(treats[0].New, treats[0].New == null ? null : 4321));
            return Reads.Export(Reads.File(1, Reads.Income(day!)), Reads.File(2, rx.ToJson().ToJsonString()), Reads.File(3, Reads.Visits(day!)));
        };
        return rig;
    }

    [Fact]
    public void AC_17025_2_picked_rows_go_with_export_and_come_back_as_cells()
    {
        var rig = Start(Codes, ("carm", 1234, 5678), ("etc1", 0, 9012));
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Tick();
        Assert.Equal(new[] { "carm|A1", "etc1|K1" }, rig.Agent.Treats.Select(t => $"{t.Key}|{string.Join(",", t.Codes)}"));
        var job = Assert.Single(rig.Erp.Opens).job;
        Assert.All(new[] { "\"1234\"", "\"5678\"", "\"9012\"", "\"4321\"" }, v => Assert.Contains(v, job));
        Assert.DoesNotContain(rig.Last!.Done!.ManualNames, n => n.Contains("신환") && !n.Contains("연령"));
    }

    [Fact]
    public void AC_17025_6_unknown_rows_are_left_for_a_person()
    {
        var rig = Start(Codes, ("carm", null, null), ("etc1", 0, 9012));
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Tick();
        Assert.Contains("\"9012\"", Assert.Single(rig.Erp.Opens).job);
        Assert.Contains("씨암(주사) 신환 · 재진(환자 줄 못 읽음)", rig.Last!.Done!.ManualNames);
        Assert.Contains("신환주사(환자 줄 못 읽음)", rig.Last.Done.ManualNames);
    }

    [Theory]
    [InlineData(false, 1)]
    [InlineData(true, 2)]
    public void AC_17025_9_fill_only_retry_exports_again_when_the_rows_changed(bool changed, int exports)
    {
        var rig = Start(Codes, ("carm", 1, 2), ("etc1", 0, 1));
        rig.Erp.Reports.Enqueue(Reads.Report("login"));
        rig.Engine.Tick();
        if (changed) rig.Store.Settings.CodesJson = Codes.Replace("\"A1\"", "\"A1\",\"A2\"");
        rig.Later(TimeSpan.FromMinutes(10));
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Tick();
        Assert.Equal(exports, rig.Agent.Exports);
        Assert.Equal(DayStatus.Done, rig.Day(Today)!.S);
    }
}
