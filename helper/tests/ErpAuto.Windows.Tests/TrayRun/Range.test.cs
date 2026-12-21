using System;
using System.Collections.Generic;
using System.Linq;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Run;
using Xunit;

namespace ErpAuto.Windows.Tests.TrayRun;

// spec erp-auto TASK-14 기간 채우기(REQ-17023). 가짜 관 · 시계 · 쉬기 · ERP 창만 쓴다
public class RangeRunTests
{
    private const string Today = "2026-12-19";

    private static UiCommand Range(string start, string end) => new() { Kind = UiCommandKind.FillRange, Day = start, End = end };

    private static string?[] Exported(Rig rig) => rig.Agent.Calls.Where(c => c.cmd == AgentCommand.Export).Select(c => c.date).ToArray();

    private static AgentReply Fail(string code) => new() { Ok = false, Code = code };

    private static void Done(Rig rig, int n)
    {
        for (var i = 0; i < n; i++) rig.Erp.Reports.Enqueue(Reads.Report("done", cells: 46));
    }

    [Fact]
    public void AC_17023_3_range_fills_each_day_oldest_first_by_person_past_the_40_minute_limit_and_keeps_the_pc_awake()
    {
        var rig = new Rig();
        // 하루 4분: 18일이면 72분(회차 40분 한도를 넘음)
        rig.Agent.Answer = (cmd, date) =>
        {
            rig.Clock.Now += TimeSpan.FromMinutes(4);
            return Reads.Day(date!);
        };
        // 사람이 마우스를 써도 멈추지 않는다
        rig.Agent.Before = _ => rig.Idle.LastInput = rig.Clock.Now;
        Done(rig, 18);
        rig.Engine.Handle(Range("2026-12-01", "2026-12-18"));

        var days = Enumerable.Range(1, 18).Select(d => $"2026-12-{d:00}").ToArray();
        Assert.Equal(days, Exported(rig));
        Assert.Equal(0, rig.Agent.Cancels);
        foreach (var d in days)
        {
            Assert.Equal(DayStatus.Done, rig.Day(d)!.S);
            Assert.Equal(RunHow.Range, rig.Day(d)!.How);
        }
        Assert.Equal(18, rig.Erp.Opens.Count);
        Assert.All(rig.Erp.Opens, o =>
        {
            Assert.True(o.options.Auto);
            Assert.True(o.options.SkipConfirmed);
        });
        // 잠들지 않게 하는 것은 기간 끝까지 한 번
        Assert.True(rig.Agent.HeldDuringExport);
        Assert.Equal(1, rig.Awake.Holds);
        Assert.Equal(1, rig.Awake.Releases);
        Assert.Empty(rig.Engine.RetryAt);

        Assert.Equal(TrayPhase.RangeDone, rig.Last!.Phase);
        var r = rig.Last.Range!;
        Assert.True(r.Finished);
        Assert.Equal("2026-12-01", r.Start);
        Assert.Equal("2026-12-18", r.End);
        Assert.Equal(18, r.N);
        Assert.Equal(18, r.Filled);
        Assert.Empty(r.Failed);
        Assert.Empty(r.NotRun);
        Assert.Empty(r.RetryDays);
    }

    [Fact]
    public void AC_17023_3_a_failed_day_is_logged_and_the_next_day_goes_on_without_retry()
    {
        var rig = new Rig();
        rig.Agent.Answer = (cmd, date) => date == "2026-12-16" ? Fail(AutoErrors.UisLogin) : Reads.Day(date!);
        Done(rig, 2);
        rig.Engine.Handle(Range("2026-12-15", "2026-12-17"));

        Assert.Equal(new[] { "2026-12-15", "2026-12-16", "2026-12-17" }, Exported(rig));
        Assert.Equal(AutoErrors.UisLogin, rig.Day("2026-12-16")!.Code);
        Assert.Equal(RunHow.Range, rig.Day("2026-12-16")!.How);
        Assert.Equal(DayStatus.Done, rig.Day("2026-12-17")!.S);
        Assert.Empty(rig.Engine.RetryAt);
        Assert.Contains(rig.Store.Lines, l => l.Step == LogStep.Done && l.Day == "2026-12-16" && l.Status == AutoErrors.UisLogin
            && l.How == RunHow.Range && l.RangeK == 2 && l.RangeN == 3);
        var r = rig.Last!.Range!;
        Assert.Equal(2, r.Filled);
        Assert.Equal("2026-12-16", Assert.Single(r.Failed).Day);
        Assert.Equal(AutoErrors.UisLogin, r.Failed[0].Code);
        Assert.Equal(new[] { "2026-12-16" }, r.RetryDays);

        // 10분 뒤에도 저절로 다시 하지 않는다
        rig.Store.Settings.Auto.On = false;
        rig.Later(TimeSpan.FromMinutes(10));
        rig.Engine.Tick();
        Assert.Equal(3, Exported(rig).Length);
    }

    [Fact]
    public void AC_17009_3_days_a_range_could_not_fill_are_not_filled_as_missed_days()
    {
        var rig = new Rig();
        rig.Store.Settings.Auto.Missed = true;
        rig.Store.State.AutoOnSince = "2026-12-15";
        rig.Agent.Answer = (cmd, date) => date == "2026-12-16" ? Fail(AutoErrors.UisLogin) : Reads.Day(date!);
        Done(rig, 4);
        rig.Engine.Handle(Range("2026-12-15", "2026-12-17"));
        // 시간표: 놓친 날은 기록 없는 12/18만(기간으로 못 한 12/16은 아님) + 오늘 것
        rig.Engine.Tick();
        Assert.Equal(new[] { "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", Today }, Exported(rig));
    }

    [Fact]
    public void AC_17023_3_two_days_in_a_row_with_the_same_code_end_the_range_and_untried_days_leave_no_rows()
    {
        var rig = new Rig();
        rig.Agent.Answer = (cmd, date) => date == "2026-12-02" || date == "2026-12-03" ? Fail(AutoErrors.UisSlow) : Reads.Day(date!);
        Done(rig, 3);
        rig.Engine.Handle(Range("2026-12-01", "2026-12-05"));

        Assert.Equal(new[] { "2026-12-01", "2026-12-02", "2026-12-03" }, Exported(rig));
        Assert.Null(rig.Day("2026-12-04"));
        Assert.Null(rig.Day("2026-12-05"));
        Assert.DoesNotContain(rig.Store.Lines, l => l.Day == "2026-12-04" || l.Day == "2026-12-05");
        Assert.Equal(TrayPhase.RangeDone, rig.Last!.Phase);
        var r = rig.Last.Range!;
        Assert.Equal(1, r.Filled);
        Assert.Equal(new[] { "2026-12-02", "2026-12-03" }, r.Failed.Select(f => f.Day).ToArray());
        Assert.Equal(new[] { "2026-12-04", "2026-12-05" }, r.NotRun.ToArray());
        Assert.Equal(new[] { "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05" }, r.RetryDays.ToArray());
    }

    [Fact]
    public void AC_17023_3_different_codes_in_a_row_do_not_end_the_range()
    {
        var rig = new Rig();
        rig.Agent.Answer = (cmd, date) => date switch
        {
            "2026-12-02" => Fail(AutoErrors.UisSlow),
            "2026-12-03" => Fail(AutoErrors.UisSave),
            _ => Reads.Day(date!),
        };
        Done(rig, 2);
        rig.Engine.Handle(Range("2026-12-01", "2026-12-04"));
        Assert.Equal(4, Exported(rig).Length);
        Assert.Equal(2, rig.Last!.Range!.Failed.Count);
        Assert.Empty(rig.Last.Range.NotRun);
    }

    [Fact]
    public void AC_17023_3_confirmed_days_are_skipped()
    {
        var rig = new Rig();
        rig.Erp.Reports.Enqueue(Reads.Report("done", cells: 0, days: 0, skipped: 1));
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Handle(Range("2026-12-17", "2026-12-18"));
        Assert.Equal(DayStatus.Skipped, rig.Day("2026-12-17")!.S);
        Assert.Equal(DayStatus.Done, rig.Day("2026-12-18")!.S);
        var r = rig.Last!.Range!;
        Assert.Equal(1, r.Skipped);
        Assert.Equal(1, r.Filled);
        Assert.Empty(r.RetryDays);
    }

    [Fact]
    public void AC_17023_3_while_a_range_runs_other_runs_do_not_start_and_the_schedule_checks_idle_after_it()
    {
        var rig = new Rig();
        Done(rig, 4);
        var during = 0;
        rig.Engine.Changed += st =>
        {
            if (st.Run?.Step != RunStep.Fill || during++ > 0) return;
            rig.Engine.Tick();
            rig.Engine.Handle(UiCommand.Of(UiCommandKind.FillNow));
            rig.Engine.Handle(UiCommand.Of(UiCommandKind.RefreshCodes));
            rig.Engine.Handle(Range("2026-12-01", "2026-12-02"));
        };
        rig.Engine.Handle(Range("2026-12-10", "2026-12-11"));
        Assert.Equal(new[] { "2026-12-10", "2026-12-11" }, Exported(rig));
        Assert.DoesNotContain(rig.Agent.Calls, c => c.cmd == AgentCommand.Codes);
        Assert.Null(rig.Day(Today));

        // 기간이 끝난 뒤 시간표 때: 쉬는지 본다(쓰는 중이면 기다림 → 쉬면 오늘 것)
        rig.Idle.LastInput = rig.Clock.Now;
        rig.Engine.Tick();
        Assert.Equal(TrayPhase.Waiting, rig.Last!.Phase);
        Assert.Equal(2, Exported(rig).Length);
        rig.Later(TimeSpan.FromMinutes(3));
        rig.Engine.Tick();
        Assert.Equal(new[] { "2026-12-10", "2026-12-11", Today }, Exported(rig));
        Assert.Equal(RunHow.Auto, rig.Day(Today)!.How);
    }

    [Fact]
    public void AC_17023_4_running_view_counts_days_and_stop_ends_the_range_with_the_rest_not_done()
    {
        var rig = new Rig();
        rig.Agent.Answer = (cmd, date) => date == "2026-12-02" ? Fail(AutoErrors.UisLogin) : Reads.Day(date!);
        Done(rig, 1);
        int k = 0, n = 0, filled = -1, failed = -1;
        var byPerson = false;
        var phase = TrayPhase.Idle;
        rig.Agent.Before = _ =>
        {
            if (rig.Agent.Exports != 3) return;
            var st = rig.Last!;
            phase = st.Phase;
            byPerson = st.Run!.ByPerson;
            k = st.Range!.K;
            n = st.Range.N;
            filled = st.Range.Filled;
            failed = st.Range.Failed.Count;
            rig.Engine.AskStop();
        };
        rig.Engine.Handle(Range("2026-12-01", "2026-12-05"));

        Assert.Equal(TrayPhase.Running, phase);
        Assert.True(byPerson);
        Assert.Equal(3, k);
        Assert.Equal(5, n);
        Assert.Equal(1, filled);
        Assert.Equal(1, failed);
        Assert.Equal(1, rig.Agent.Cancels);
        Assert.Equal(3, Exported(rig).Length);
        Assert.Equal(DayStatus.Stopped, rig.Day("2026-12-03")!.S);
        Assert.Null(rig.Day("2026-12-04"));
        Assert.Empty(rig.Engine.RetryAt);
        Assert.Equal(TrayPhase.RangeDone, rig.Last!.Phase);
        var r = rig.Last.Range!;
        Assert.True(r.Finished);
        Assert.Equal(new[] { "2026-12-03", "2026-12-04", "2026-12-05" }, r.NotRun.ToArray());
        Assert.Equal(new[] { "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05" }, r.RetryDays.ToArray());
    }

    [Fact]
    public void AC_17023_4_stop_in_the_erp_step_finishes_that_day_and_does_not_start_the_rest()
    {
        var rig = new Rig();
        Done(rig, 3);
        var first = true;
        rig.Engine.Changed += st =>
        {
            if (first && st.Run?.Step == RunStep.Fill)
            {
                first = false;
                rig.Engine.AskStop();
            }
        };
        rig.Engine.Handle(Range("2026-12-01", "2026-12-03"));
        Assert.Equal(0, rig.Agent.Cancels);
        Assert.Equal(DayStatus.Done, rig.Day("2026-12-01")!.S);
        Assert.Equal(new[] { "2026-12-01" }, Exported(rig));
        Assert.Equal(new[] { "2026-12-02", "2026-12-03" }, rig.Last!.Range!.NotRun.ToArray());
    }

    [Fact]
    public void AC_17023_5_retry_range_runs_only_the_given_days_in_order()
    {
        var rig = new Rig();
        Done(rig, 2);
        rig.Engine.Handle(new UiCommand { Kind = UiCommandKind.RetryRange, Days = new[] { "2026-12-07", "2026-12-05" } });
        Assert.Equal(new[] { "2026-12-05", "2026-12-07" }, Exported(rig));
        var r = rig.Last!.Range!;
        Assert.Equal("2026-12-05", r.Start);
        Assert.Equal("2026-12-07", r.End);
        Assert.Equal(2, r.N);
        Assert.Equal(new[] { (1, 2), (2, 2) }, rig.Store.Lines.Where(l => l.Step == LogStep.Done).Select(l => (l.RangeK, l.RangeN)).ToArray());
    }

    [Fact]
    public void AC_17023_5_retry_range_without_days_reruns_the_days_the_last_range_did_not_do()
    {
        var rig = new Rig();
        var firstRound = true;
        rig.Agent.Answer = (cmd, date) => firstRound && (date == "2026-12-02" || date == "2026-12-03") ? Fail(AutoErrors.UisSlow) : Reads.Day(date!);
        Done(rig, 1);
        rig.Engine.Handle(Range("2026-12-01", "2026-12-04"));
        Assert.Equal(new[] { "2026-12-02", "2026-12-03", "2026-12-04" }, rig.Last!.Range!.RetryDays.ToArray());

        firstRound = false;
        rig.Agent.Calls.Clear();
        Done(rig, 3);
        rig.Engine.Handle(UiCommand.Of(UiCommandKind.RetryRange));
        Assert.Equal(new[] { "2026-12-02", "2026-12-03", "2026-12-04" }, Exported(rig));
        Assert.Equal(3, rig.Last!.Range!.Filled);
        Assert.Empty(rig.Last.Range.RetryDays);
    }

    [Fact]
    public void AC_17023_6_each_range_day_is_one_log_line_with_k_of_n_and_holds_only_date_result_and_counts()
    {
        var rig = new Rig();
        Done(rig, 3);
        rig.Engine.Handle(Range("2026-12-17", Today));
        var done = rig.Store.Lines.Where(l => l.Step == LogStep.Done).ToList();
        Assert.Equal(new[] { "2026-12-17", "2026-12-18", Today }, done.Select(l => l.Day).ToArray());
        Assert.Equal(new[] { 1, 2, 3 }, done.Select(l => l.RangeK).ToArray());
        Assert.All(done, l =>
        {
            Assert.Equal(RunHow.Range, l.How);
            Assert.Equal(3, l.RangeN);
        });
        Assert.Single(done.Select(l => l.Run).Distinct());
        var text = string.Join("\n", rig.Store.Lines.Select(l => l.Format()));
        Assert.Contains("\trange:2/3", text);
        Assert.DoesNotContain("7340917", text);
        Assert.DoesNotContain("도수", text);
        Assert.DoesNotContain("MM001", text);
        Assert.Equal(RunHow.Range, rig.Day(Today)!.How);
    }

    [Fact]
    public void AC_17023_3_out_of_range_command_is_ignored()
    {
        var rig = new Rig();
        rig.Engine.Handle(Range("2026-11-01", "2026-12-18"));
        rig.Engine.Handle(Range("2026-12-18", "2026-12-17"));
        rig.Engine.Handle(Range("2026-12-19", "2026-12-20"));
        rig.Engine.Handle(new UiCommand { Kind = UiCommandKind.FillRange, Day = "2026-12-01" });
        Assert.Empty(Exported(rig));
    }

    [Fact]
    public void AC_17014_3_fill_now_fills_the_chosen_day_within_62_days()
    {
        var rig = new Rig();
        Done(rig, 2);
        rig.Engine.Handle(new UiCommand { Kind = UiCommandKind.FillNow, Day = "2026-12-12" });
        Assert.Equal(new[] { "2026-12-12" }, Exported(rig));
        Assert.Equal(RunHow.Now, rig.Day("2026-12-12")!.How);
        // 고른 날이 없거나 고를 수 없는 날이면 채울 날(그날 것 = 오늘)
        rig.Engine.Handle(new UiCommand { Kind = UiCommandKind.FillNow, Day = "2026-12-20" });
        Assert.Equal(new[] { "2026-12-12", Today }, Exported(rig));
    }
}
