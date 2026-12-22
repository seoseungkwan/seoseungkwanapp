using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using System.Windows.Forms;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Run.Door;
using ErpAuto.Tray.Ui;
using ErpAuto.Windows.Tests.TrayRun;
using ErpAuto.Windows.Tests.TrayUi;
using Precheck.Windows.Tests.Serve;
using Xunit;

namespace ErpAuto.Windows.Tests.Door;

// spec uis-helper TASK-3 REQ-18114 .2 ~ .6의 도우미 쪽: 웹 ERP 마감 탭이 부르는 명령과 uis.state
[Collection(DoorCollection.Name)]
public class ErpDoorTests
{
    private const string Codes = "{\"v\":1,\"counts\":{\"manual\":[\"MM1\",\"MM2\"]},\"sales\":{\"manual\":[\"MM1\"]},\"etcNames\":{\"etc1\":\"\"},"
        + "\"excludes\":{\"manual\":[{\"code\":\"MM1\",\"with\":[\"LA274\"],\"all\":false}]}}";

    private static IEnumerable<Control> All(Control root) => root.Controls.Cast<Control>().SelectMany(c => new[] { c }.Concat(All(c)));

    private static JsonObject Span(string from, string to) => new() { ["from"] = from, ["to"] = to };

    private static JsonObject Auto(bool on, int hour = 20, int minute = 10, string which = "yesterday", bool missed = true, params int[] days) => new()
    {
        ["on"] = on,
        ["hour"] = hour,
        ["minute"] = minute,
        ["days"] = new JsonArray(days.Select(d => (JsonNode)JsonValue.Create(d)!).ToArray()),
        ["which"] = which,
        ["missed"] = missed,
    };

    [Fact(DisplayName = "AC-18114.2 uis.erp.fill은 도우미의 기간 채우기를 돌리고 uis.state에 날 · 단계 · 기록이 보인다")]
    public void Fill()
    {
        using var rig = new DoorRig();
        using var go = new ManualResetEventSlim(false);
        using var seen = new ManualResetEventSlim(false);
        rig.Rig.Agent.Before = _ => { seen.Set(); go.Wait(10_000); };
        rig.Rig.Erp.Reports.Enqueue(Reads.Report("done", cells: 46));
        rig.Rig.Erp.Reports.Enqueue(Reads.Report("done", cells: 45));
        using var web = rig.Paired();
        Assert.True(web.Data("uis.erp.fill", Span("2026-12-17", "2026-12-18")).GetProperty("started").GetBoolean());
        Assert.True(seen.Wait(10_000));
        var state = web.State();
        Assert.Equal("erp", state.GetProperty("busy").GetString());
        var run = state.GetProperty("erp").GetProperty("run");
        Assert.Equal("2026-12-17", run.GetProperty("from").GetString());
        Assert.Equal("2026-12-18", run.GetProperty("to").GetString());
        Assert.Equal("2026-12-17", run.GetProperty("day").GetString());
        Assert.Equal(1, run.GetProperty("step").GetInt32());
        Assert.InRange(run.GetProperty("pct").GetInt32(), 0, 99);
        Assert.Equal("E-AUTO-BUSY", web.Code("uis.erp.fill", Span("2026-12-18", "2026-12-18")));

        go.Set();
        Assert.True(Wait.For(() => !rig.Rig.Engine.Busy));
        state = web.State();
        Assert.Equal(JsonValueKind.Null, state.GetProperty("busy").ValueKind);
        Assert.Equal(JsonValueKind.Null, state.GetProperty("erp").GetProperty("run").ValueKind);
        var runs = state.GetProperty("erp").GetProperty("runs").EnumerateArray().ToList();
        Assert.Equal(new[] { "2026-12-17", "2026-12-18" }, runs.Select(r => r.GetProperty("date").GetString()).OrderBy(d => d));
        Assert.All(runs, r => Assert.Equal("span", r.GetProperty("by").GetString()));
        Assert.All(runs, r => Assert.Equal("filled", r.GetProperty("result").GetString()));
        Assert.Equal(46, runs.Single(r => r.GetProperty("date").GetString() == "2026-12-17").GetProperty("cells").GetInt32());
    }

    [Fact(DisplayName = "AC-18114.2 고를 수 없는 기간이면 E-AUTO-DATE-RANGE이고 돌지 않는다")]
    public void BadSpan()
    {
        using var rig = new DoorRig();
        using var web = rig.Paired();
        foreach (var span in new[] { Span("2026-12-19", "2026-12-20"), Span("2026-10-01", "2026-10-05") })
            Assert.Equal("E-AUTO-DATE-RANGE", web.Code("uis.erp.fill", span));
        Assert.False(rig.Rig.Engine.Busy);
        Assert.Equal(0, rig.Rig.Agent.Exports);
    }

    [Fact(DisplayName = "AC-18114.2 단계 다섯: 엑셀 받기 · 숫자 세기 · ERP 창 열기 · 칸 채우기 · 저장 확인")]
    public void Steps()
    {
        using var rig = new DoorRig();
        var steps = new List<int>();
        rig.Rig.Engine.Changed += _ =>
        {
            var run = DoorState.Of(rig.Rig.Engine.Facts(), ("1.0.0", false), (false, false))["erp"]!["run"];
            if (run != null) steps.Add(run["step"]!.GetValue<int>());
        };
        rig.Rig.Erp.Reports.Enqueue(Reads.Report("done"));
        using var web = rig.Paired();
        web.Data("uis.erp.fill", Span("2026-12-18", "2026-12-18"));
        Assert.True(Wait.For(() => rig.Rig.Day("2026-12-18") != null && !rig.Rig.Engine.Busy));
        Assert.Equal(new[] { 1, 2, 3, 4, 5 }, steps.Distinct());
    }

    [Fact(DisplayName = "AC-18114.2 uis.erp.stop은 도는 채우기를 멈추고 기록은 failed E-AUTO-CANCELLED다")]
    public void Stop()
    {
        using var rig = new DoorRig();
        using var go = new ManualResetEventSlim(false);
        using var seen = new ManualResetEventSlim(false);
        rig.Rig.Agent.Before = _ => { seen.Set(); go.Wait(10_000); };
        using var web = rig.Paired();
        web.Data("uis.erp.fill", Span("2026-12-17", "2026-12-18"));
        Assert.True(seen.Wait(10_000));
        Assert.Null(web.Code("uis.erp.stop"));
        Assert.True(rig.Rig.Agent.Cancels > 0);
        go.Set();
        Assert.True(Wait.For(() => !rig.Rig.Engine.Busy));
        var run = web.State().GetProperty("erp").GetProperty("runs").EnumerateArray().Single();
        Assert.Equal("failed", run.GetProperty("result").GetString());
        Assert.Equal("E-AUTO-CANCELLED", run.GetProperty("code").GetString());
        Assert.Equal("멈췄어요", run.GetProperty("why").GetString());
        Assert.Empty(rig.Rig.Erp.Opens);
    }

    [Fact(DisplayName = "AC-18114.3 uis.erp.auto로 시각을 바꾸고 끄고 켜면 도우미 시간표가 바뀐다")]
    public void Schedule()
    {
        using var rig = new DoorRig();
        using var web = rig.Paired();
        Assert.Null(web.Code("uis.erp.auto", Auto(true, 20, 13, "yesterday", false, 5, 1, 3)));
        var a = rig.Rig.Store.Settings.Auto;
        Assert.True(a.On);
        Assert.Equal((20, 10), (a.Hour, a.Minute)); // 도우미는 5분 단위
        Assert.Equal(new[] { 1, 3, 5 }, a.Days);
        Assert.Equal(FillWhich.PrevDay, a.Which);
        Assert.False(a.Missed);
        var auto = web.State().GetProperty("erp").GetProperty("auto");
        Assert.Equal("yesterday", auto.GetProperty("which").GetString());
        Assert.Equal(20, auto.GetProperty("hour").GetInt32());
        Assert.Equal("2026-12-01", rig.Rig.Store.State.AutoOnSince); // 켜진 채로 시각만 바꾸면 켠 날은 그대로
        Assert.Null(web.Code("uis.erp.auto", Auto(false, 19, 30, "today", true, 1)));
        Assert.False(rig.Rig.Store.Settings.Auto.On);
        Assert.Equal(FillWhich.SameDay, rig.Rig.Store.Settings.Auto.Which);
        Assert.Null(rig.Rig.Store.State.AutoOnSince);
        Assert.False(rig.Rig.Last!.Settings.Auto.On); // 도우미 창에도 같게
    }

    [Fact(DisplayName = "AC-18114.3 첫 채우기를 안 한 도우미는 켜지지 않고 E-AUTO-FIRST다")]
    public void NeedsFirst()
    {
        using var rig = new DoorRig();
        rig.Rig.Store.Settings.Auto.On = false;
        rig.Rig.Store.State.FirstNowDone = false;
        using var web = rig.Paired();
        Assert.Equal("E-AUTO-FIRST", web.Code("uis.erp.auto", Auto(true, 21, 0, "today", true, 1)));
        Assert.False(rig.Rig.Store.Settings.Auto.On);
        Assert.Equal(19, rig.Rig.Store.Settings.Auto.Hour);
        Assert.Contains("E-AUTO-FIRST", AutoErrors.All);
        // 끈 채로 시각만 바꾸는 것은 된다
        Assert.Null(web.Code("uis.erp.auto", Auto(false, 21, 0, "today", true, 1)));
        Assert.Equal(21, rig.Rig.Store.Settings.Auto.Hour);
    }

    [Fact(DisplayName = "AC-18114.4 기록은 최근 30일의 회차마다 마지막 결과이고 까닭은 정해 둔 글이다")]
    public void Runs()
    {
        var kst = TimeSpan.FromHours(9);
        LogLine Line(int run, string day, string status, RunHow how, int cells = 0, LogStep step = LogStep.Done, int at = 18) => new()
        {
            At = new DateTimeOffset(2026, 12, at, 19, 40, run, kst), Run = run, Step = step, Day = day, Status = status, Cells = cells, NotPut = 1, How = how,
        };
        using var rig = new DoorRig();
        rig.Rig.Store.Lines.AddRange(new[]
        {
            new LogLine { At = new DateTimeOffset(2026, 11, 1, 19, 0, 0, kst), Run = 1, Step = LogStep.Done, Day = "2026-11-01", Status = "done", Cells = 40, How = RunHow.Auto },
            Line(2, "2026-12-14", "E-AUTO-UIS-SCREEN", RunHow.Auto, step: LogStep.Export),
            Line(2, "2026-12-14", "done", RunHow.Auto, 46),
            Line(3, "2026-12-15", "E-AUTO-ERP-SAVE", RunHow.Missed, 12),
            Line(4, "2026-12-16", "skipped", RunHow.Retry),
            Line(5, "2026-12-17", "E-AUTO-ERP-LOGIN", RunHow.Now),
            Line(6, "2026-12-18", "zero", RunHow.Auto),
            Line(7, "2026-12-18", "-", RunHow.Auto, step: LogStep.Export),
        });
        using var web = rig.Paired();
        var runs = web.State().GetProperty("erp").GetProperty("runs").EnumerateArray().ToDictionary(r => r.GetProperty("date").GetString()!);
        Assert.Equal(5, runs.Count);
        void Is(string day, string by, string result, int? cells, string? code)
        {
            var r = runs[day];
            Assert.Equal(new[] { "date", "at", "by", "result", "cells", "code", "why" }, r.EnumerateObject().Select(p => p.Name));
            Assert.Equal(by, r.GetProperty("by").GetString());
            Assert.Equal(result, r.GetProperty("result").GetString());
            Assert.Equal(cells, r.GetProperty("cells").ValueKind == JsonValueKind.Null ? null : r.GetProperty("cells").GetInt32());
            Assert.Equal(code, r.GetProperty("code").GetString());
            Assert.True(DateTimeOffset.TryParse(r.GetProperty("at").GetString(), out _));
        }
        Is("2026-12-14", "auto", "filled", 46, null);
        Is("2026-12-15", "late", "part", 12, "E-AUTO-ERP-SAVE");
        Is("2026-12-16", "auto", "skipped", null, null);
        Is("2026-12-17", "now", "failed", null, "E-AUTO-ERP-LOGIN");
        Is("2026-12-18", "auto", "skipped", null, null);
        Assert.Equal("ERP에서 확정된 날이에요", runs["2026-12-16"].GetProperty("why").GetString());
        Assert.Equal(AutoErrors.Past("E-AUTO-ERP-LOGIN"), runs["2026-12-17"].GetProperty("why").GetString());
        Assert.Equal(JsonValueKind.Null, runs["2026-12-14"].GetProperty("why").ValueKind);
    }

    [Fact(DisplayName = "AC-18114.5 코드 설정은 도우미 것 그대로 오가고 '같이 있으면 세지 않을 처방'이 사라지지 않는다")]
    public void CodesRoundTrip()
    {
        using var rig = new DoorRig();
        using var web = rig.Paired();
        Assert.Equal(JsonValueKind.Null, web.Data("uis.erp.codes").GetProperty("codes").ValueKind);
        Assert.Equal(0, web.State().GetProperty("erp").GetProperty("codes").GetInt32());

        Assert.True(web.Post("uis.erp.codes.save", new JsonObject { ["codes"] = JsonNode.Parse(Codes) }).Data.GetProperty("saved").GetBoolean());

        var back = web.Data("uis.erp.codes").GetProperty("codes");
        Assert.True(JsonNode.DeepEquals(JsonNode.Parse(Codes), JsonNode.Parse(back.GetRawText())));
        Assert.Equal(2, web.State().GetProperty("erp").GetProperty("codes").GetInt32());
        Assert.Contains("LA274", rig.Rig.Store.Settings.CodesJson);
        Assert.True(rig.Rig.Store.Settings.Auto.On); // 시간표는 그대로
        Assert.Contains("LA274", rig.Rig.Last!.Settings.CodesJson);
    }

    [Fact(DisplayName = "AC-18114.5 모양이 아닌 코드 설정은 받지 않는다")]
    public void BadCodes()
    {
        using var rig = new DoorRig();
        rig.Rig.Store.Settings.CodesJson = Codes;
        using var web = rig.Paired();
        foreach (var bad in new[]
        {
            "{\"v\":2,\"counts\":{},\"sales\":{}}", "{\"v\":1}", "{\"v\":1,\"counts\":{}}", "{\"v\":1,\"sales\":{}}",
            "{\"v\":1,\"counts\":[],\"sales\":{}}", "{\"v\":1,\"counts\":{},\"sales\":null}",
        }) Assert.Equal("E-HELPER-BAD-MESSAGE", web.Post("uis.erp.codes.save", new JsonObject { ["codes"] = JsonNode.Parse(bad) }).Code);
        // 모양이 안 맞는 글로 있던 코드가 모두 비지 않는다
        Assert.Equal(Codes, rig.Rig.Store.Settings.CodesJson);
        // 다 비운 것은 사람이 비운 것이다
        Assert.Null(web.Post("uis.erp.codes.save", new JsonObject { ["codes"] = JsonNode.Parse("{\"v\":1,\"counts\":{},\"sales\":{}}") }).Code);
    }

    // ---- 트레이 설정 창과 웹이 같은 설정을 함께 고침 ----

    [Fact(DisplayName = "AC-18114.5 트레이 설정 창이 열려 있는 동안 웹에서 바꾼 코드 · 시간표는 그 창의 [저장]에 덮이지 않는다. 그 창에서 바꾼 칸만 바뀐다")]
    public void WindowSavesOnlyItsChanges() => TrayUiTests.Sta(() =>
    {
        using var rig = new DoorRig();
        var settings = rig.Rig.Store.Settings;
        (settings.Auto.Hour, settings.Auto.Minute, settings.CodesJson) = (19, 30, "{\"v\":1,\"counts\":{\"manual\":[\"OLD\"]},\"sales\":{}}");
        using var form = new SettingsForm();
        form.Command += rig.Queue.Handle;
        form.Render(new TrayState { Settings = SettingsFile.Parse(SettingsFile.ToJson(settings))!, CanTurnOn = true });
        All(form).OfType<CheckBox>().Single(c => c.Text == Texts.MissedText).Checked = true;
        Assert.True(form.Dirty);

        using var web = rig.Paired();
        Assert.Null(web.Post("uis.erp.codes.save", new JsonObject { ["codes"] = JsonNode.Parse(Codes) }).Code);
        Assert.Null(web.Code("uis.erp.auto", Auto(on: true, hour: 21, minute: 40, which: "yesterday", missed: false, days: new[] { 1, 3 })));
        // 웹이 바꾼 것이 창에 그려져도 고치던 것은 그대로다
        form.Render(rig.Rig.Last!);
        Assert.True(form.ClickSave());

        var now = rig.Rig.Store.Settings;
        Assert.True(now.Auto.Missed);
        Assert.Equal((21, 40, FillWhich.PrevDay), (now.Auto.Hour, now.Auto.Minute, now.Auto.Which));
        Assert.Equal(new[] { 1, 3 }, now.Auto.Days);
        Assert.True(JsonNode.DeepEquals(JsonNode.Parse(Codes), JsonNode.Parse(now.CodesJson!)));

        // 이 창에서 코드를 바꾸면 이 창의 것이 남는다
        form.Render(rig.Rig.Last!);
        Assert.True(form.ApplyImport(System.Text.Encoding.UTF8.GetBytes("{\"v\":1,\"auto\":{\"on\":false,\"hour\":8,\"minute\":5,\"days\":[2],\"which\":\"sameDay\",\"missed\":true},\"codes\":{\"v\":1,\"counts\":{\"manual\":[\"NEW\"]},\"sales\":{}}}")));
        Assert.True(form.ClickSave());
        now = rig.Rig.Store.Settings;
        Assert.Contains("NEW", now.CodesJson);
        Assert.DoesNotContain("LA274", now.CodesJson);
        Assert.Equal((8, 5, FillWhich.SameDay, true), (now.Auto.Hour, now.Auto.Minute, now.Auto.Which, now.Auto.On));
    });

    [Fact(DisplayName = "AC-18114.2 화면에 알리다 난 오류로 ERP 채우기가 끊기지 않는다")]
    public void ScreenErrorDoesNotStopFill()
    {
        using var rig = new DoorRig();
        rig.Rig.Erp.Reports.Enqueue(Reads.Report("done", cells: 46));
        rig.Rig.Engine.Changed += _ =>
        {
            if (rig.Rig.Engine.Facts().FillStep >= 4) throw new InvalidOperationException("화면");
        };
        using var web = rig.Paired();
        web.Data("uis.erp.fill", Span("2026-12-18", "2026-12-18"));
        Assert.True(Wait.For(() => rig.Rig.Day("2026-12-18") != null && !rig.Rig.Engine.Busy));
        Assert.Equal((DayStatus.Done, 46), (rig.Rig.Day("2026-12-18")!.S, rig.Rig.Day("2026-12-18")!.Cells));
    }

    [Fact(DisplayName = "AC-18114.6 uis.erp.window는 도우미의 ERP 창을 앞으로 연다. 도는 중이면 E-AUTO-BUSY")]
    public void Window()
    {
        using var rig = new DoorRig();
        rig.Rig.Erp.Tab = false;
        using var web = rig.Paired();
        Assert.Null(web.Code("uis.erp.window"));
        Assert.True(Wait.For(() => rig.Rig.Last?.Erp == ErpLink.LoginNeeded));
        web.Start();
        Assert.Equal("E-AUTO-BUSY", web.Code("uis.erp.window"));
    }

    [Fact(DisplayName = "AC-18114.4 uis.state는 정한 칸뿐이고 판 · 저절로 올리기 표시가 들어 있다")]
    public void StateShape()
    {
        using var rig = new DoorRig(p => p.Update = () => ("9.9.9", true));
        using var web = rig.Paired();
        var state = web.State();
        Assert.Equal(new[] { "v", "busy", "fstat", "erp", "update", "quiet" }, state.EnumerateObject().Select(p => p.Name));
        Assert.Equal(new[] { "auto", "codes", "run", "runs" }, state.GetProperty("erp").EnumerateObject().Select(p => p.Name));
        Assert.Equal("unknown", state.GetProperty("fstat").GetString());
        Assert.Equal("9.9.9", state.GetProperty("update").GetProperty("version").GetString());
        Assert.True(state.GetProperty("update").GetProperty("applying").GetBoolean());
        Assert.False(state.GetProperty("quiet").GetProperty("on").GetBoolean());
        Assert.False(state.GetProperty("quiet").GetProperty("due").GetBoolean());
        web.Call("uis.quiet.done", new JsonObject { ["ok"] = false });
        Assert.False(web.State().GetProperty("quiet").GetProperty("on").GetBoolean());
        web.Call("uis.quiet.done", new JsonObject { ["ok"] = true });
        Assert.True(web.State().GetProperty("quiet").GetProperty("on").GetBoolean());
    }
}
