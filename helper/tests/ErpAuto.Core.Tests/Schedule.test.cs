using System;
using ErpAuto.Core.Contracts;
using ErpAuto.Core.Schedule;
using Xunit;

namespace ErpAuto.Core.Tests;

public class ScheduleTests
{
    private static DateTimeOffset Kst(int month, int day, int hour, int minute) => new(2026, month, day, hour, minute, 0, TimeSpan.FromHours(9));

    private static (ErpAutoSettings s, ErpAutoState st) On()
    {
        var s = ErpAutoSettings.Defaults();
        s.Auto.On = true;
        var st = new ErpAutoState { Installed = "2026-12-01", FirstNowDone = true, AutoOnSince = "2026-12-10" };
        return (s, st);
    }

    [Fact]
    public void AC_17007_1_next_fill_time()
    {
        var (s, st) = On();
        // 12/18 금 10:00 → 오늘 19:30
        Assert.Equal(Kst(12, 18, 19, 30), ScheduleRules.NextAt(s, st, Kst(12, 18, 10, 0)));
        Assert.False(ScheduleRules.IsDue(s, st, Kst(12, 18, 10, 0)));
        // 19:30 지났고 오늘 것이 안 끝남 → 오늘 19:30(때 됨)
        Assert.Equal(Kst(12, 18, 19, 30), ScheduleRules.NextAt(s, st, Kst(12, 18, 20, 0)));
        Assert.True(ScheduleRules.IsDue(s, st, Kst(12, 18, 20, 0)));
        // 끝났으면 다음 켜진 요일(토 12/19)
        st.Days["2026-12-18"] = new DayState { S = DayStatus.Done, Tries = 1, Cells = 46, How = RunHow.Auto };
        Assert.Equal(Kst(12, 19, 19, 30), ScheduleRules.NextAt(s, st, Kst(12, 18, 20, 0)));
        // 토가 끝나면 일은 꺼져 있어 월 12/21
        st.Days["2026-12-19"] = new DayState { S = DayStatus.Zero, Tries = 1, How = RunHow.Auto };
        Assert.Equal(Kst(12, 21, 19, 30), ScheduleRules.NextAt(s, st, Kst(12, 19, 20, 0)));
    }

    [Fact]
    public void AC_17007_1_off_or_other_owner_has_no_next()
    {
        var (s, st) = On();
        s.Auto.On = false;
        Assert.Null(ScheduleRules.NextAt(s, st, Kst(12, 18, 10, 0)));
        s.Auto.On = true;
        st.FirstNowDone = false;
        Assert.Null(ScheduleRules.NextAt(s, st, Kst(12, 18, 10, 0)));
        st.FirstNowDone = true;
        s.ScheduleOwner = ScheduleOwner.Helper;
        Assert.Null(ScheduleRules.NextAt(s, st, Kst(12, 18, 10, 0)));
    }

    [Fact]
    public void AC_17007_2_same_day_or_previous_day_and_weekday_of_fill_day()
    {
        var (s, st) = On();
        Assert.Equal("2026-12-19", ScheduleRules.TargetDay(s.Auto, "2026-12-19"));
        s.Auto.Which = FillWhich.PrevDay;
        Assert.Equal("2026-12-18", ScheduleRules.TargetDay(s.Auto, "2026-12-19"));
        // 전날 것: 일요일(12/20) 아침에는 토요일 것을 채운다. 월요일 아침은 일요일 것이라 꺼짐 → 화요일 아침(월요일 것)
        s.Auto.Hour = 8;
        s.Auto.Minute = 0;
        Assert.Equal(Kst(12, 20, 8, 0), ScheduleRules.NextAt(s, st, Kst(12, 20, 7, 0)));
        st.Days["2026-12-19"] = new DayState { S = DayStatus.Done, Tries = 1, How = RunHow.Auto };
        Assert.Equal(Kst(12, 22, 8, 0), ScheduleRules.NextAt(s, st, Kst(12, 20, 9, 0)));
    }

    [Fact]
    public void AC_17007_3_status_line_texts()
    {
        var now = Kst(12, 18, 10, 0);
        Assert.Equal("다음 채우기: 오늘 12/18(금) 19:30", ScheduleText.Next(Kst(12, 18, 19, 30), now));
        Assert.Equal("다음 채우기: 내일 12/19(토) 19:30", ScheduleText.Next(Kst(12, 19, 19, 30), now));
        Assert.Equal("다음 채우기: 12/21(월) 19:30", ScheduleText.Next(Kst(12, 21, 19, 30), now));
        Assert.Equal("다시 해 보기: 오늘 19:45", ScheduleText.Retry(Kst(12, 18, 19, 45), now));
        Assert.Equal("12/18 채우기: PC 쓰는 중이라 기다림 (19:30부터)", ScheduleText.Waiting("2026-12-18", Kst(12, 18, 19, 30)));
        Assert.Equal("저절로 채우기 꺼짐", ScheduleText.Off);
        Assert.Equal("12/19 채우는 중", ScheduleText.Running("2026-12-19"));
        Assert.Equal("다른 프로그램이 시간표를 맡고 있어요", ScheduleText.OtherOwner);
    }

    [Fact]
    public void AC_17007_4_after_wake_or_clock_change_past_time_is_due_now()
    {
        var (s, st) = On();
        Assert.False(ScheduleRules.IsDue(s, st, Kst(12, 18, 19, 0)));
        // 잠들었다 20:10에 깸 → 다시 셈하면 지난 때가 있어 바로 쉬는지 보기로
        Assert.True(ScheduleRules.IsDue(s, st, Kst(12, 18, 20, 10)));
        Assert.Equal(IdleDecision.Start, IdleGate.Decide(Kst(12, 18, 20, 10), Kst(12, 18, 19, 0), locked: false));
    }

    [Fact]
    public void AC_17007_5_run_stops_taking_new_days_after_40_minutes()
    {
        var start = Kst(12, 18, 19, 30);
        Assert.True(ScheduleRules.KeepGoing(start, Kst(12, 18, 20, 9)));
        Assert.False(ScheduleRules.KeepGoing(start, Kst(12, 18, 20, 10)));
        Assert.Equal(TimeSpan.FromMinutes(40), ScheduleRules.RunLimit);
    }

    [Fact]
    public void AC_17008_1_waits_until_two_idle_minutes()
    {
        var now = Kst(12, 18, 19, 31);
        Assert.Equal(IdleDecision.Wait, IdleGate.Decide(now, now.AddSeconds(-119), locked: false));
        Assert.Equal(IdleDecision.Start, IdleGate.Decide(now, now.AddMinutes(-2), locked: false));
        Assert.Equal(TimeSpan.FromMinutes(1), IdleGate.CheckEvery);
        Assert.Equal(TimeSpan.FromMinutes(2), IdleGate.IdleFor);
    }

    [Fact]
    public void AC_17008_2_skip_today_finishes_the_day()
    {
        var (s, st) = On();
        Assert.True(ScheduleRules.IsDue(s, st, Kst(12, 18, 19, 40)));
        ScheduleRules.SkipDay(st, "2026-12-18", RunHow.Auto);
        Assert.Equal(DayStatus.Skipped, st.Days["2026-12-18"].S);
        Assert.False(ScheduleRules.IsDue(s, st, Kst(12, 18, 19, 40)));
    }

    [Fact]
    public void AC_17008_3_input_pauses_only_auto_runs_in_export_step()
    {
        long since = 1_000_000;
        // 사람 입력(since 뒤) → 저절로 회차의 엑셀 받기는 멈춤
        Assert.True(ScheduleRules.PauseForInput(byPerson: false, RunStep.Export, lastInputMs: since + 5000, sinceMs: since, agentInputAtMs: 0));
        // 일꾼이 넣은 입력 뒤 1초 안은 뺀다
        Assert.False(ScheduleRules.PauseForInput(false, RunStep.Export, since + 5900, since, since + 5000));
        Assert.True(ScheduleRules.PauseForInput(false, RunStep.Export, since + 6100, since, since + 5000));
        // 윈도 시각 눈금(16ms) 때문에 우리 누르기가 inputAt보다 조금 앞으로 셈될 수 있다. 그보다 앞이면 사람
        Assert.False(ScheduleRules.PauseForInput(false, RunStep.Export, since + 4960, since, since + 5000));
        Assert.True(ScheduleRules.PauseForInput(false, RunStep.Export, since + 4800, since, since + 5000));
        // 사람이 누른 회차 · ERP 단계는 멈추지 않음
        Assert.False(ScheduleRules.PauseForInput(true, RunStep.Export, since + 5000, since, 0));
        Assert.False(ScheduleRules.PauseForInput(false, RunStep.Fill, since + 5000, since, 0));
        Assert.False(ScheduleRules.PauseForInput(false, RunStep.Export, since - 1, since, 0));
    }

    [Fact]
    public void AC_17008_4_day_change_gives_up_with_not_idle()
    {
        Assert.Null(ScheduleRules.GiveUpCode("2026-12-18", Kst(12, 18, 23, 59), locked: false));
        Assert.Equal("E-AUTO-NOT-IDLE", ScheduleRules.GiveUpCode("2026-12-18", Kst(12, 19, 0, 0), locked: false));
        var (s, st) = On();
        st.AutoOnSince = "2026-12-18";
        st.Days["2026-12-18"] = new DayState { S = DayStatus.Failed, Tries = 0, Code = "E-AUTO-NOT-IDLE", How = RunHow.Auto };
        Assert.Equal(new[] { "2026-12-18", "2026-12-19" }, ScheduleRules.DaysToFill(s, st, Kst(12, 19, 19, 40)));
    }

    [Fact]
    public void AC_17008_5_locked_pc_waits_and_gives_up_as_locked()
    {
        var now = Kst(12, 18, 19, 40);
        Assert.Equal(IdleDecision.Wait, IdleGate.Decide(now, now.AddHours(-3), locked: true));
        Assert.Equal("E-AUTO-LOCKED", ScheduleRules.GiveUpCode("2026-12-18", Kst(12, 19, 0, 1), locked: true));
    }

    [Fact]
    public void AC_17009_1_retry_ten_minutes_up_to_three_tries()
    {
        var now = Kst(12, 18, 19, 35);
        var first = RetryRule.After("E-AUTO-UIS-LOGIN", tries: 1, RunHow.Auto, now);
        Assert.True(first.Retry);
        Assert.Equal(now.AddMinutes(10), first.At);
        Assert.Equal(2, first.Left);
        Assert.Equal("의사랑 통계에 로그인이 안 돼 있어요. 로그인해 두시면 19:45에 다시 해요 (두 번 남음).", RetryRule.Body("E-AUTO-UIS-LOGIN", first));
        var second = RetryRule.After("E-AUTO-UIS-SLOW", tries: 2, RunHow.Retry, now);
        Assert.Equal(1, second.Left);
        Assert.Equal("의사랑 통계가 응답하지 않아요. 19:45에 다시 해요 (한 번 남음).", RetryRule.Body("E-AUTO-UIS-SLOW", second));
        Assert.False(RetryRule.After("E-AUTO-UIS-SLOW", tries: 3, RunHow.Retry, now).Retry);
        // [지금 채우기]는 다시 하지 않음
        Assert.False(RetryRule.After("E-AUTO-UIS-LOGIN", tries: 1, RunHow.Now, now).Retry);
        Assert.Equal(3, RetryRule.MaxTries);
    }

    [Fact]
    public void AC_17009_2_final_failure_texts_and_missed_day()
    {
        var now = Kst(12, 18, 19, 35);
        var plan = RetryRule.After("E-AUTO-UIS-SCREEN", tries: 1, RunHow.Auto, now);
        Assert.False(plan.Retry);
        Assert.Equal("12/18 ERP 마감을 못 채웠어요", RetryRule.FinalTitle("2026-12-18"));
        Assert.Equal("의사랑 통계 화면이 달라 누르지 않았어요. 기록에 까닭을 남겼어요.", RetryRule.FinalBody("E-AUTO-UIS-SCREEN"));
        // 다시 하는 까닭으로 세 번 실패한 날은 놓친 날이 된다(끝나지 않음)
        Assert.False(ScheduleRules.IsFinished(new DayState { S = DayStatus.Failed, Tries = 3, Code = "E-AUTO-UIS-LOGIN" }));
        Assert.True(ScheduleRules.IsFinished(new DayState { S = DayStatus.Failed, Tries = 1, Code = "E-AUTO-UIS-SCREEN" }));
        Assert.True(ScheduleRules.IsFinished(new DayState { S = DayStatus.Stopped }));
        Assert.False(ScheduleRules.IsFinished(new DayState { S = DayStatus.Partial }));
        Assert.False(ScheduleRules.IsFinished(null));
    }

    [Fact]
    public void AC_17009_3_missed_days_oldest_first_after_auto_on_since()
    {
        var (s, st) = On();
        st.AutoOnSince = "2026-12-14";
        st.Days["2026-12-15"] = new DayState { S = DayStatus.Done };
        st.Days["2026-12-16"] = new DayState { S = DayStatus.Partial, Code = "E-AUTO-ERP-SAVE" };
        st.Days["2026-12-17"] = new DayState { S = DayStatus.Stopped };
        // 12/13(일 · 켜기 전) 없음, 12/14(월) 기록 없음, 12/16 부분, 12/18 기록 없음 + 오늘 12/19
        Assert.Equal(new[] { "2026-12-14", "2026-12-16", "2026-12-18", "2026-12-19" }, ScheduleRules.DaysToFill(s, st, Kst(12, 19, 19, 40)));
        // 7일보다 앞은 하지 않음
        st.AutoOnSince = "2026-12-01";
        Assert.DoesNotContain("2026-12-11", ScheduleRules.DaysToFill(s, st, Kst(12, 19, 19, 40)));
        Assert.Contains("2026-12-12", ScheduleRules.DaysToFill(s, st, Kst(12, 19, 19, 40)));
        // 일요일은 꺼져 있어 놓친 날로도 안 함
        Assert.DoesNotContain("2026-12-13", ScheduleRules.DaysToFill(s, st, Kst(12, 19, 19, 40)));
        // 놓친 날 끔 → 그날 것만
        s.Auto.Missed = false;
        Assert.Equal(new[] { "2026-12-19" }, ScheduleRules.DaysToFill(s, st, Kst(12, 19, 19, 40)));
    }

    [Fact]
    public void AC_17009_4_erp_only_failure_retries_fill_only_while_reads_in_memory()
    {
        Assert.Equal(RetryFrom.Fill, RetryRule.From("E-AUTO-ERP-SAVE", haveReads: true));
        Assert.Equal(RetryFrom.Fill, RetryRule.From("E-AUTO-ERP-LOGIN", haveReads: true));
        Assert.Equal(RetryFrom.Export, RetryRule.From("E-AUTO-ERP-SAVE", haveReads: false));
        Assert.Equal(RetryFrom.Export, RetryRule.From("E-AUTO-UIS-LOGIN", haveReads: true));
        Assert.Equal(RetryFrom.Export, RetryRule.From("E-AUTO-NO-VALUES", haveReads: true));
    }
}
