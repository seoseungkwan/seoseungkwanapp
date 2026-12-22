using System;
using System.Linq;
using ErpAuto.Core.Contracts;
using ErpAuto.Core.Schedule;
using ErpAuto.Tray.Run;
using ErpAuto.Uis;
using Xunit;

namespace ErpAuto.Windows.Tests.TrayRun;

// spec erp-auto TASK-19 REQ-17024: 트레이가 규칙을 export에 싣고, 규칙이 바뀌면 받은 것을 다시 쓰지 않는다
public class RulesTests
{
    private const string Today = "2026-12-19";
    private const string Codes = "{\"v\":1,\"counts\":{\"manual\":[\"MM001\"]},\"sales\":{\"manual\":[\"MM001\"]}";
    private const string Rule = ",\"excludes\":{\"manual\":[{\"code\":\"MM001\",\"with\":[\"PT1\",\"PT2\"],\"all\":true}]}}";

    private static Rig Start(string codes)
    {
        var rig = new Rig();
        rig.Store.Settings.CodesJson = codes;
        return rig;
    }

    private static string Text(ExportRule r) => $"{r.Key}|{r.Code}|{string.Join(",", r.With)}|{r.All}";

    [Fact]
    public void AC_17024_4_rules_in_the_settings_go_with_export_only()
    {
        var rig = Start(Codes + Rule);
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Tick();
        Assert.Equal(new[] { "manual|MM001|PT1,PT2|True" }, rig.Agent.Rules.Select(Text));

        var plain = Start(Codes + "}");
        plain.Erp.Reports.Enqueue(Reads.Report("done"));
        plain.Engine.Tick();
        Assert.Empty(plain.Agent.Rules);
    }

    [Fact]
    public void AC_17012_6_a_code_list_that_cannot_be_written_does_not_fail_the_day()
    {
        var rig = new Rig();
        rig.Store.CannotWrite = CodesFile.FileName;
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Handle(UiCommand.Of(UiCommandKind.FillNow));
        Assert.Equal(DayStatus.Done, rig.Day(Today)!.S);
    }

    [Fact]
    public void AC_17024_9_a_rule_without_an_answer_is_not_zero()
    {
        // 일꾼 답에 뺄 수(excluded)가 없음: 도수 건수 · 매출은 넣지 않고 직접 넣을 칸으로
        var rig = Start(Codes + Rule);
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Tick();
        var job = Assert.Single(rig.Erp.Opens).job;
        Assert.DoesNotContain("\"100000\"", job);
        Assert.Contains(rig.Last!.Done!.ManualNames, n => n.EndsWith("(같이 있는 처방 못 읽음)"));
    }

    [Theory]
    [InlineData(false, 1)]
    [InlineData(true, 2)]
    public void AC_17009_4_fill_only_retry_exports_again_when_the_rules_changed(bool changed, int exports)
    {
        var rig = Start(Codes + Rule);
        rig.Erp.Reports.Enqueue(Reads.Report("login"));
        rig.Engine.Tick();
        Assert.True(rig.Engine.RetryAt.ContainsKey(Today));

        if (changed) rig.Store.Settings.CodesJson = Codes + Rule.Replace("true", "false");
        rig.Later(TimeSpan.FromMinutes(10));
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Tick();
        Assert.Equal(exports, rig.Agent.Exports);
        Assert.Equal(DayStatus.Done, rig.Day(Today)!.S);
        Assert.Equal(changed ? "manual|MM001|PT1,PT2|False" : "manual|MM001|PT1,PT2|True", Text(Assert.Single(rig.Agent.Rules)));
    }

    [Fact]
    public void AC_17009_4_the_second_retry_still_knows_its_rules()
    {
        // 받기는 한 번: 규칙이 그대로면 채우기만 두 번 다시 해도 다시 받지 않는다
        var rig = Start(Codes + Rule);
        for (var i = 0; i < 3; i++)
        {
            rig.Erp.Reports.Enqueue(Reads.Report(i < 2 ? "login" : "done"));
            rig.Engine.Tick();
            rig.Later(TimeSpan.FromMinutes(10));
        }
        Assert.Equal(1, rig.Agent.Exports);
    }
}
