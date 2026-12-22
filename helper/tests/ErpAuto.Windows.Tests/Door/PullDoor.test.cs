using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using ErpAuto.Core.Contracts;
using ErpAuto.Fstat;
using ErpAuto.Windows.Tests.Agent;
using ErpAuto.Windows.Tests.TrayRun;
using Precheck.Windows.Tests.Serve;
using Xunit;

namespace ErpAuto.Windows.Tests.Door;

// spec uis-helper TASK-3 REQ-18105: 불러오기 한 번(트레이가 일꾼 스레드 · 관을 쥐고 부탁을 차례로 넘긴다)
[Collection(DoorCollection.Name)]
public class PullDoorTests
{
    private static string Type(JsonElement e) => e.GetProperty("type").GetString()!;

    private static byte[] Bytes(JsonElement e) => Convert.FromBase64String(e.GetProperty("data").GetString()!);

    [Fact(DisplayName = "AC-18105.1 다른 회차가 도는 중이면 E-AUTO-BUSY이고 일꾼을 부르지 않는다")]
    public void BusyWithErp()
    {
        using var rig = new DoorRig();
        using var go = new ManualResetEventSlim(false);
        rig.Rig.Agent.Before = _ => go.Wait(10_000);
        rig.Queue.Handle(new UiCommand { Kind = UiCommandKind.FillNow, Day = "2026-12-18" });
        Assert.True(Wait.For(() => rig.Rig.Engine.Busy));
        using var web = rig.Paired();
        Assert.Equal("erp", web.State().GetProperty("busy").GetString());
        Assert.Equal("E-AUTO-BUSY", web.Code("uis.pull.start"));
        Assert.Equal(0, rig.Pipes);
        go.Set();
        Assert.True(Wait.For(() => !rig.Rig.Engine.Busy));
        Assert.Null(web.Code("uis.pull.start"));
    }

    [Fact(DisplayName = "AC-18105.1 불러오기가 도는 중에는 또 열지 못하고 ERP 채우기도 E-AUTO-BUSY다")]
    public void BusyWithPull()
    {
        using var rig = new DoorRig();
        using var web = rig.Paired();
        web.Start();
        Assert.Equal("pull", web.State().GetProperty("busy").GetString());
        Assert.Equal("E-AUTO-BUSY", web.Code("uis.pull.start"));
        Assert.Equal("E-AUTO-BUSY", web.Code("uis.erp.fill", new JsonObject { ["from"] = "2026-12-18", ["to"] = "2026-12-18" }));
        Assert.True(rig.Rig.Awake.Held);
    }

    [Fact(DisplayName = "AC-18105.1 일꾼이 켜지지 않으면 E-AUTO-AGENT이고 다시 열 수 있다")]
    public void NoAgent()
    {
        using var rig = new DoorRig { NoAgent = true };
        using var web = rig.Paired();
        Assert.Equal("E-AUTO-AGENT", web.Code("uis.pull.start"));
        Assert.True(rig.Starts > 0);
        rig.NoAgent = false;
        Assert.True(Wait.For(() => !rig.Rig.Engine.Busy));
        Assert.Null(web.Code("uis.pull.start"));
    }

    [Fact(DisplayName = "AC-18105.2 표를 부탁하면 바로 답하고 next가 엑셀 바이트와 끝을 준다(부탁은 한 관으로 차례로)")]
    public void SheetsInTurn()
    {
        using var rig = new DoorRig();
        using var web = rig.Paired();
        var pull = web.Start();
        Assert.Matches("^[0-9a-f]{32}$", pull);
        Assert.Equal("running", web.State().GetProperty("fstat").GetString());
        var first = web.Sheet(pull, "income", "upper");
        var second = web.Sheet(pull, "visits", "lower");
        Assert.True(second > first);

        var one = web.Events(pull, first);
        Assert.Equal(new[] { "file", "done" }, one.Select(Type));
        Assert.Equal(AgentKit.SheetFile("2026-12-01", "2026-12-18"), Bytes(one[0]));
        Assert.False(one[0].TryGetProperty("code", out _));
        Assert.Equal(new[] { "file", "done" }, web.Events(pull, second).Select(Type));
        Assert.Equal(new[] { "income upper 2026-12-01~2026-12-18", "visits lower 2026-12-01~2026-12-18" }, rig.Driver.Sheets);
        Assert.Equal(1, rig.Pipes);

        var idle = web.Next(pull);
        Assert.Equal("idle", idle.GetProperty("state").GetString());
        Assert.Equal(JsonValueKind.Null, idle.GetProperty("event").ValueKind);
    }

    [Fact(DisplayName = "AC-18105.2 도는 중에도 uis.state · uis.pull.stop이 들어오고 멈추면 fail E-AUTO-CANCELLED, 그 뒤 다시 부탁할 수 있다")]
    public void StopWhileRunning()
    {
        using var rig = new DoorRig(p => p.NextWait = TimeSpan.FromMilliseconds(100), new FakeDriver { SheetBlocks = true });
        using var web = rig.Paired();
        var pull = web.Start();
        var ask = web.Sheet(pull);
        var waiting = web.Sheet(pull, "visits");
        Assert.True(rig.Driver.Blocking.Wait(10_000));
        var busy = web.Next(pull);
        Assert.Equal("busy", busy.GetProperty("state").GetString());
        Assert.Equal("pull", web.State().GetProperty("busy").GetString());
        web.Data("uis.pull.stop", new JsonObject { ["pull"] = pull });
        // 도는 부탁과 남은 부탁 모두 멈춤으로 끝난다
        var ends = new List<(int Ask, string Code)>();
        while (ends.Count < 2)
        {
            var e = web.Next(pull).GetProperty("event");
            if (e.ValueKind == JsonValueKind.Null) continue;
            Assert.Equal("fail", Type(e));
            ends.Add((e.GetProperty("ask").GetInt32(), e.GetProperty("code").GetString()!));
        }
        Assert.Equal(new[] { ask, waiting }, ends.Select(e => e.Ask).OrderBy(a => a));
        Assert.All(ends, e => Assert.Equal("E-AUTO-CANCELLED", e.Code));
        Assert.True(rig.Driver.SawCancel);
        Assert.Empty(rig.Leftovers());
        rig.Driver.SheetBlocks = false;
        Assert.Equal("done", Type(web.Events(pull, web.Sheet(pull, "rsv")).Last()));
    }

    [Fact(DisplayName = "AC-18105.2 의사랑에서 못 받으면 그 번호로 fail이고 불러오기는 열려 있다")]
    public void FailKeepsOpen()
    {
        using var rig = new DoorRig(driver: new FakeDriver { SheetFail = FstatCodes.Login });
        using var web = rig.Paired();
        var pull = web.Start();
        var end = web.Events(pull, web.Sheet(pull)).Single();
        Assert.Equal("fail", Type(end));
        Assert.Equal("E-AUTO-UIS-LOGIN", end.GetProperty("code").GetString());
        Assert.Equal("login", web.State().GetProperty("fstat").GetString());
        rig.Driver.SheetFail = null;
        Assert.Equal("done", Type(web.Events(pull, web.Sheet(pull)).Last()));
        Assert.Equal(1, rig.Pipes);
    }

    [Fact(DisplayName = "AC-18105.2 pick은 같은 관으로 넘어가고, 못 누른 줄은 miss로 온다")]
    public void Pick()
    {
        var driver = new FakeDriver { RowBook = row => row == 1 ? null : AgentKit.SheetFile("2026-12-01", "2026-12-18") };
        using var rig = new DoorRig(driver: driver);
        using var web = rig.Paired();
        var pull = web.Start();
        web.Events(pull, web.Sheet(pull, "income", "lower"));
        Assert.Equal(new[] { "file", "done" }, web.Events(pull, web.Sheet(pull, "income", "lower", pick: 0)).Select(Type));
        var missed = web.Events(pull, web.Sheet(pull, "income", "lower", pick: 1));
        Assert.Equal(new[] { "miss", "done" }, missed.Select(Type));
        Assert.Equal("E-AUTO-PULL-ROW", missed[0].GetProperty("why").GetString());
        Assert.Equal(1, rig.Pipes);
    }

    [Fact(DisplayName = "AC-18105.2 모르는 불러오기 번호의 next는 closed이고 부탁은 거절한다")]
    public void UnknownPull()
    {
        using var rig = new DoorRig();
        using var web = rig.Paired();
        var ghost = new string('0', 32);
        Assert.Equal("closed", web.Next(ghost).GetProperty("state").GetString());
        Assert.Equal("E-UIS-PULL", web.Code("uis.pull.rx", new JsonObject { ["pull"] = ghost, ["from"] = "2026-12-01", ["to"] = "2026-12-18" }));
        Assert.Null(web.Code("uis.pull.close", new JsonObject { ["pull"] = ghost }));
    }

    [Fact(DisplayName = "AC-18105.2 close하면 회차가 끝나고 바로 다시 열 수 있다")]
    public void CloseAndReopen()
    {
        using var rig = new DoorRig();
        using var web = rig.Paired();
        var pull = web.Start();
        web.Data("uis.pull.close", new JsonObject { ["pull"] = pull });
        Assert.Equal("closed", web.Next(pull).GetProperty("state").GetString());
        var again = web.Start();
        Assert.NotEqual(pull, again);
        Assert.Equal("done", Type(web.Events(again, web.Sheet(again)).Last()));
    }

    [Fact(DisplayName = "AC-18105.3 웹 연결이 끊기면 일꾼을 멈추고 불러오기를 닫고 엑셀이 남지 않는다")]
    public void LostConnection()
    {
        using var rig = new DoorRig(driver: new FakeDriver { SheetBlocks = true });
        using (var web = rig.Paired())
        {
            web.Sheet(web.Start());
            Assert.True(rig.Driver.Blocking.Wait(10_000));
            web.Abort();
        }
        Assert.True(Wait.For(() => !rig.Rig.Engine.Busy));
        Assert.True(rig.Driver.SawCancel);
        Assert.True(rig.AgentEnded());
        Assert.Empty(rig.Leftovers());
        Assert.False(rig.Rig.Awake.Held);
        using var next = rig.Paired();
        Assert.Equal(JsonValueKind.Null, next.State().GetProperty("busy").ValueKind);
    }

    [Fact(DisplayName = "AC-18105.3 정한 시간 동안 아무 명령이 없으면 붙어 있어도 멈추고 닫는다. 상태 읽기만 와도 이어진다")]
    public void Silence()
    {
        using var rig = new DoorRig(p => p.Silence = TimeSpan.FromMilliseconds(700), new FakeDriver { SheetBlocks = true });
        using var web = rig.Paired();
        var pull = web.Start();
        web.Sheet(pull);
        for (var i = 0; i < 8; i++)
        {
            Thread.Sleep(200);
            Assert.Equal("pull", web.State().GetProperty("busy").GetString());
        }
        Assert.True(Wait.For(() => !rig.Rig.Engine.Busy));
        Assert.True(rig.Driver.SawCancel);
        Assert.Equal("closed", web.Next(pull).GetProperty("state").GetString());
    }

    [Fact(DisplayName = "AC-18105.4 불러오기 중에 저절로 시각이 되면 끝난 뒤에 그날을 채운다")]
    public void ScheduleAfterPull()
    {
        using var rig = new DoorRig(now: new DateTimeOffset(2026, 12, 19, 19, 0, 0, TimeSpan.FromHours(9)));
        rig.Rig.Erp.Reports.Enqueue(Reads.Report("done"));
        using var web = rig.Paired();
        var pull = web.Start();
        rig.Rig.Later(TimeSpan.FromMinutes(31));
        rig.Queue.Tick();
        Thread.Sleep(300);
        Assert.Equal(0, rig.Rig.Agent.Exports);
        web.Data("uis.pull.close", new JsonObject { ["pull"] = pull });
        Assert.True(Wait.For(() => rig.Rig.Day("2026-12-19")?.S == DayStatus.Done));
        Assert.Equal(1, rig.Rig.Agent.Exports);
    }

    [Fact(DisplayName = "AC-18105.5 엑셀 바이트는 파일 · 기록 · 트레이 상태 어디에도 남지 않는다")]
    public void NothingLeft()
    {
        using var rig = new DoorRig();
        using (var web = rig.Paired())
        {
            var pull = web.Start();
            var file = web.Events(pull, web.Sheet(pull, "visits", "lower"))[0];
            Assert.Contains(AgentKit.FakeTexts[0], Encoding.UTF8.GetString(Bytes(file)) + ReadBook(Bytes(file)));
            web.Data("uis.pull.close", new JsonObject { ["pull"] = pull });
        }
        Assert.True(Wait.For(() => !rig.Rig.Engine.Busy));
        Assert.True(rig.AgentEnded());
        var left = rig.AllText() + string.Join("\n", rig.Rig.Store.Lines.Select(l => l.Format())) + string.Join("\n", rig.Rig.Store.Texts.Values);
        foreach (var text in AgentKit.FakeTexts) Assert.DoesNotContain(text, left);
        Assert.Empty(rig.Leftovers());
        Assert.Empty(rig.Rig.Store.Lines);
    }

    private static string ReadBook(byte[] bytes) => Encoding.Unicode.GetString(bytes) + Encoding.GetEncoding(949).GetString(bytes);

    [Fact(DisplayName = "AC-18105.5 관이 조각을 흘리면 번호만 남기고 그 부탁은 E-AUTO-PIPE-BAD다")]
    public void BrokenPieces()
    {
        var join = new PullFileJoin();
        var e = Assert.Throws<InvalidDataException>(() => join.Take(new PullReply { Kind = PullReplyKind.File, Id = 1, Pieces = 1, Bytes = 3, Sha256 = "x" }));
        Assert.Equal("E-AUTO-PIPE-BAD", e.Message);
    }

    [Fact(DisplayName = "AC-18118.3 저절로 불러오기는 사람이 쓰기 시작하면 멈추고 E-AUTO-NOT-IDLE, 버튼으로 누른 것은 그대로다")]
    public void QuietYields()
    {
        foreach (var quiet in new[] { true, false })
        {
            using var rig = new DoorRig();
            using var web = rig.Paired();
            var pull = web.Start(quiet);
            Assert.Equal("done", Type(web.Events(pull, web.Sheet(pull)).Last()));
            // 표를 받는 도중에 사람이 씀
            rig.Driver.SheetBook = (_, _, from, to) =>
            {
                rig.Rig.Idle.LastInput = rig.Rig.Clock.Now.AddSeconds(5);
                return AgentKit.SheetFile(from, to);
            };
            // 하던 표는 받은 데까지 남기고(done 또는 fail), 다음 부탁부터는 누르지 않는다
            web.Events(pull, web.Sheet(pull, "visits"));
            var before = rig.Driver.Sheets.Count;
            var next = web.Events(pull, web.Sheet(pull, "rsv"));
            Assert.Equal(quiet ? "fail" : "done", Type(next.Last()));
            Assert.Equal(before + (quiet ? 0 : 1), rig.Driver.Sheets.Count);
            if (quiet) Assert.Equal("E-AUTO-NOT-IDLE", next.Single().GetProperty("code").GetString());
        }
    }

    [Fact(DisplayName = "AC-18118.3 표와 표 사이에 사람이 썼으면 다음 표를 한 번도 누르지 않는다(누르고 나면 그 누름에 덮여 모른다)")]
    public void QuietYieldsBetweenSheets()
    {
        using var rig = new DoorRig();
        using var web = rig.Paired();
        var pull = web.Start(quiet: true);
        Assert.Equal("done", Type(web.Events(pull, web.Sheet(pull)).Last()));
        rig.Rig.Idle.LastInput = rig.Rig.Clock.Now.AddSeconds(5);
        var next = web.Events(pull, web.Sheet(pull, "visits"));
        Assert.Equal("E-AUTO-NOT-IDLE", next.Single().GetProperty("code").GetString());
        Assert.Single(rig.Driver.Sheets);
    }
}
