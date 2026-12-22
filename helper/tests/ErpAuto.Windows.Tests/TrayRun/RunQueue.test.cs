using System;
using System.Linq;
using System.Threading;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Run;
using Xunit;

namespace ErpAuto.Windows.Tests.TrayRun;

// spec erp-auto 명세 고침 8 AC-17023.3: 기간 채우기(길면 2시간 넘게)가 일꾼 스레드를 쥔 동안 바꾼 설정(켜기 · 끄기 · [저장])은 바로 적용되고,
// 그동안 쌓인 시간표 보기(Tick)는 기간 뒤 새 설정으로 한 번만 한다. 가짜 관 · 시계 · 쉬기 · ERP 창만 쓴다
public class RunQueueTests
{
    private const string Today = "2026-12-19";
    private static readonly TimeSpan Wait = TimeSpan.FromSeconds(10);

    private static UiCommand Range(string start, string end) => new() { Kind = UiCommandKind.FillRange, Day = start, End = end };

    private static string?[] Exported(FakeAgent agent) => agent.Calls.Where(c => c.cmd == AgentCommand.Export).Select(c => c.date).ToArray();

    /// <summary>Tick이 쉬는지 볼 때마다 잠김을 한 번 묻는다: 그 수 = 실제로 돈 Tick 수</summary>
    private sealed class CountingIdle : IIdleProbe
    {
        private int asked;
        public DateTimeOffset LastInput { get; set; }
        public int TicksRun => Volatile.Read(ref asked);

        public bool Locked
        {
            get
            {
                Interlocked.Increment(ref asked);
                return false;
            }
        }
    }

    /// <summary>둘째 날 엑셀 받기를 시험이 풀 때까지 붙잡는다(일꾼 스레드가 기간에 묶인 동안 화면 명령을 넣는 자리)</summary>
    private static (ManualResetEventSlim inRange, ManualResetEventSlim go) HoldSecondDay(FakeAgent agent)
    {
        var inRange = new ManualResetEventSlim(false);
        var go = new ManualResetEventSlim(false);
        agent.Before = i =>
        {
            if (i != 0 || agent.Exports != 2) return;
            inRange.Set();
            go.Wait(Wait);
        };
        return (inRange, go);
    }

    [Fact]
    public void AC_17023_3_turn_off_during_a_range_applies_at_once_and_no_auto_run_starts_after_the_range()
    {
        var rig = new Rig();
        for (var i = 0; i < 3; i++) rig.Erp.Reports.Enqueue(Reads.Report("done"));
        var (inRange, go) = HoldSecondDay(rig.Agent);
        using var queue = new RunQueue(rig.Engine);
        queue.Handle(Range("2026-12-16", "2026-12-18"));
        Assert.True(inRange.Wait(Wait));
        try
        {
            // 기간이 도는 동안 1분마다 Tick이 쌓이고, 사람이 끄기를 누른다
            for (var i = 0; i < 5; i++) queue.Tick();
            queue.Handle(UiCommand.Of(UiCommandKind.TurnOff));
            // 끄기는 기간이 끝나기를 기다리지 않고 바로 적용된다
            Assert.False(rig.Store.Settings.Auto.On);
            Assert.False(rig.Last!.Settings.Auto.On);
        }
        finally
        {
            go.Set();
        }
        Assert.True(queue.Flush(Wait));

        // 기간 뒤 밀린 시간표 보기는 꺼진 설정으로: 저절로 회차가 시작되지 않는다
        Assert.Equal(new[] { "2026-12-16", "2026-12-17", "2026-12-18" }, Exported(rig.Agent));
        Assert.Null(rig.Day(Today));
        Assert.False(rig.Store.Settings.Auto.On);
        Assert.Equal(TrayPhase.RangeDone, rig.Last!.Phase);
    }

    [Fact]
    public void AC_17023_3_ticks_piled_up_during_a_range_run_once_after_it_with_the_saved_settings()
    {
        var rig = new Rig();
        var idle = new CountingIdle { LastInput = rig.Clock.Now.AddMinutes(-5) };
        var engine = new RunEngine(new RunParts
        {
            Clock = rig.Clock,
            Idle = idle,
            Awake = rig.Awake,
            Agent = rig.Agent,
            Erp = rig.Erp,
            Store = rig.Store,
            OwnSchedule = () => true,
            Random8 = () => "k3f9x2ab",
        });
        for (var i = 0; i < 3; i++) rig.Erp.Reports.Enqueue(Reads.Report("done"));
        var (inRange, go) = HoldSecondDay(rig.Agent);
        using var queue = new RunQueue(engine);
        queue.Handle(Range("2026-12-16", "2026-12-18"));
        Assert.True(inRange.Wait(Wait));
        var saved = SettingsFile.Parse(SettingsFile.ToJson(rig.Store.Settings))!;
        try
        {
            for (var i = 0; i < 5; i++) queue.Tick();
            // [저장]: 채울 때를 밤 11시로(지금 19:31이라 아직 때가 아님). 켜기는 그대로 둔다
            saved.Auto.Hour = 23;
            saved.Auto.On = false;
            queue.Handle(new UiCommand { Kind = UiCommandKind.SaveSettings, Settings = saved });
            Assert.Equal(23, rig.Store.Settings.Auto.Hour);
            Assert.True(rig.Store.Settings.Auto.On);
        }
        finally
        {
            go.Set();
        }
        Assert.True(queue.Flush(Wait));

        Assert.Equal(1, idle.TicksRun);
        Assert.Equal(new[] { "2026-12-16", "2026-12-17", "2026-12-18" }, Exported(rig.Agent));
        Assert.Null(rig.Day(Today));

        // 기간이 끝난 뒤 Tick은 다시 하나씩 돈다
        queue.Tick();
        Assert.True(queue.Flush(Wait));
        Assert.Equal(2, idle.TicksRun);
    }

    [Fact]
    public void AC_17023_3_fill_buttons_pressed_during_a_range_are_not_queued_and_stop_is_not_queued_either()
    {
        var rig = new Rig();
        for (var i = 0; i < 3; i++) rig.Erp.Reports.Enqueue(Reads.Report("done"));
        var (inRange, go) = HoldSecondDay(rig.Agent);
        using var queue = new RunQueue(rig.Engine);
        queue.Handle(Range("2026-12-16", "2026-12-18"));
        Assert.True(inRange.Wait(Wait));
        try
        {
            queue.Handle(UiCommand.Of(UiCommandKind.FillNow));
            queue.Handle(UiCommand.Of(UiCommandKind.RefreshCodes));
            queue.Handle(Range("2026-12-01", "2026-12-02"));
            // [멈추기]는 줄 서지 않고 바로(그날은 멈춤, 남은 날은 하지 않음)
            queue.Handle(UiCommand.Of(UiCommandKind.Stop));
        }
        finally
        {
            go.Set();
        }
        Assert.True(queue.Flush(Wait));
        Assert.Equal(new[] { "2026-12-16", "2026-12-17" }, Exported(rig.Agent));
        Assert.DoesNotContain(rig.Agent.Calls, c => c.cmd == AgentCommand.Codes);
        Assert.Equal(DayStatus.Stopped, rig.Day("2026-12-17")!.S);
        Assert.Equal(new[] { "2026-12-17", "2026-12-18" }, rig.Last!.Range!.NotRun.ToArray());
    }
}
