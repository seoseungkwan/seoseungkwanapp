using System;
using System.Linq;
using ErpAuto.Core.Contracts;
using Xunit;

namespace ErpAuto.Windows.Tests.TrayRun;

// spec erp-auto 마지막 다시 검토(12-19 18:30): 도는 중에 끈 저절로 회차는 10분 뒤 다시 하지 않는다(AC-17009.1 저절로 회차의 다시 하기 · AC-17023.3 설정은 바로 적용),
// ERP를 열기 전(화면은 엑셀 받기 단계)에 누른 [멈추기]는 ERP를 열지 않고 그날을 '멈춤'으로 둔다(AC-17016.2 · AC-17013.9는 ERP 단계부터)
public class StopGapTests
{
    private const string Today = "2026-12-19";

    [Fact]
    public void AC_17009_1_turn_off_mid_auto_run_leaves_no_retry_behind()
    {
        var rig = new Rig();
        // 저절로 회차가 엑셀을 받는 중에 사람이 끄기를 누른다
        rig.Agent.Before = i => rig.Engine.Handle(UiCommand.Of(UiCommandKind.TurnOff));
        // 그날은 다시 할 수 있는 까닭(ERP 로그인)으로 못 함
        rig.Erp.Reports.Enqueue(Reads.Report("login"));
        rig.Engine.Tick();
        Assert.False(rig.Store.Settings.Auto.On);
        Assert.Equal(DayStatus.Failed, rig.Day(Today)!.S);
        Assert.False(rig.Engine.RetryAt.ContainsKey(Today));
        Assert.True(rig.Last!.Fail!.Final);

        // 10분 · 20분 뒤에도 꺼진 채로는 받기도 ERP 채우기도 다시 하지 않는다
        rig.Agent.Before = null;
        rig.Later(TimeSpan.FromMinutes(10));
        rig.Erp.Reports.Enqueue(Reads.Report("login"));
        rig.Engine.Tick();
        rig.Later(TimeSpan.FromMinutes(10));
        rig.Engine.Tick();
        Assert.Single(rig.Erp.Opens);
        Assert.Equal(1, rig.Agent.Exports);
    }

    [Fact]
    public void AC_17023_3_turn_off_mid_run_skips_the_auto_days_still_in_the_list()
    {
        var rig = new Rig();
        // 놓친 날 12/18 + 그날 것 12/19가 한 회차에 줄 섬
        rig.Store.Settings.Auto.Missed = true;
        rig.Store.State.AutoOnSince = "2026-12-18";
        rig.Agent.Before = i => rig.Engine.Handle(UiCommand.Of(UiCommandKind.TurnOff));
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Tick();
        // 12/18을 받는 중에 껐다: 그날은 끝까지 하고, 남은 12/19는 하지 않는다
        Assert.Equal(new[] { "2026-12-18" }, rig.Agent.Calls.Where(c => c.cmd == AgentCommand.Export).Select(c => c.date).ToArray());
        Assert.Null(rig.Day(Today));
    }

    [Fact]
    public void AC_17023_3_turn_off_then_on_the_same_day_fills_that_day_again()
    {
        var rig = new Rig();
        rig.Agent.Before = i => rig.Engine.Handle(UiCommand.Of(UiCommandKind.TurnOff));
        rig.Erp.Reports.Enqueue(Reads.Report("login"));
        rig.Engine.Tick();
        Assert.Equal(DayStatus.Failed, rig.Day(Today)!.S);
        Assert.False(rig.Engine.RetryAt.ContainsKey(Today));

        // 같은 날 다시 켜면 그날 것(못 함)은 다시 때가 되어 돈다
        rig.Agent.Before = null;
        rig.Engine.Handle(UiCommand.Of(UiCommandKind.TurnOn));
        Assert.True(rig.Store.Settings.Auto.On);
        rig.Later(TimeSpan.FromMinutes(1));
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Tick();
        Assert.Equal(2, rig.Agent.Exports);
        Assert.Equal(DayStatus.Done, rig.Day(Today)!.S);
    }

    [Fact]
    public void AC_17016_2_stop_before_the_erp_opens_stops_a_fill_only_retry()
    {
        var rig = new Rig();
        // 첫 회차: 받기는 됐고 ERP 로그인으로 못 함 → 10분 뒤 채우기만 다시(AC-17009.4)
        rig.Erp.Reports.Enqueue(Reads.Report("login"));
        rig.Engine.Tick();
        Assert.True(rig.Engine.RetryAt.ContainsKey(Today));

        // 다시 하기가 시작해 화면이 '엑셀 받기' 단계를 보일 때 [멈추기]
        var pressed = false;
        rig.Engine.Changed += s =>
        {
            if (!pressed && s.Phase == TrayPhase.Running && s.Run != null && s.Run.Step == RunStep.Export)
            {
                pressed = true;
                rig.Engine.AskStop();
            }
        };
        rig.Later(TimeSpan.FromMinutes(10));
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Tick();

        Assert.True(pressed);
        Assert.Single(rig.Erp.Opens);
        Assert.Equal(1, rig.Agent.Exports);
        Assert.Equal(DayStatus.Stopped, rig.Day(Today)!.S);
        Assert.False(rig.Engine.RetryAt.ContainsKey(Today));
    }

    [Fact]
    public void AC_17016_2_stop_during_the_erp_step_still_finishes_that_step()
    {
        var rig = new Rig();
        var pressed = false;
        rig.Engine.Changed += s =>
        {
            if (!pressed && s.Phase == TrayPhase.Running && s.Run != null && s.Run.Step == RunStep.Fill)
            {
                pressed = true;
                rig.Engine.AskStop();
            }
        };
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Handle(UiCommand.Of(UiCommandKind.FillNow));
        Assert.True(pressed);
        Assert.Single(rig.Erp.Opens);
        Assert.Equal(DayStatus.Done, rig.Day(Today)!.S);
    }
}
