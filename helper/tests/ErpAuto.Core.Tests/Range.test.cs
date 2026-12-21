using System;
using System.Text.Json;
using ErpAuto.Core.Contracts;
using ErpAuto.Core.Schedule;
using Xunit;

namespace ErpAuto.Core.Tests;

// spec erp-auto TASK-14 기간 채우기(REQ-17023): 기간 고르기 규칙 · 사람이 누른 회차 규칙 · 기록 · 상태 칸
public class RangeTests
{
    private static DateTimeOffset Kst(int month, int day, int hour, int minute) => new(2026, month, day, hour, minute, 0, TimeSpan.FromHours(9));

    [Fact]
    public void AC_17023_2_default_range_is_the_first_of_the_month_to_yesterday()
    {
        Assert.Equal("2026-12-18", RangeRule.DefaultEnd("2026-12-19"));
        Assert.Equal("2026-12-01", RangeRule.DefaultStart("2026-12-18"));
        // 1일에 열면 지난달 1일 ~ 말일
        Assert.Equal("2026-11-30", RangeRule.DefaultEnd("2026-12-01"));
        Assert.Equal("2026-11-01", RangeRule.DefaultStart("2026-11-30"));
        Assert.Equal(18, RangeRule.Count("2026-12-01", "2026-12-18"));
        Assert.Equal(1, RangeRule.Count("2026-12-18", "2026-12-18"));
        Assert.Equal(0, RangeRule.Count("2026-12-18", "2026-12-17"));
    }

    [Fact]
    public void AC_17023_2_limits_are_62_days_back_today_start_before_end_and_31_days()
    {
        const string today = "2026-12-19";
        Assert.Equal(31, RangeRule.MaxDays);
        Assert.Equal(62, RangeRule.BackDays);
        Assert.True(RangeRule.IsValid("2026-12-01", "2026-12-18", today));
        Assert.True(RangeRule.IsValid("2026-12-19", "2026-12-19", today));
        // 62일 전부터 · 31일까지
        Assert.True(RangeRule.IsValid("2026-10-18", "2026-11-17", today));
        Assert.False(RangeRule.IsValid("2026-12-19", "2026-12-20", today));
        Assert.False(RangeRule.IsValid("2026-10-17", "2026-10-20", today));
        Assert.False(RangeRule.IsValid("2026-12-10", "2026-12-09", today));
        Assert.False(RangeRule.IsValid("2026-11-01", "2026-12-02", today));
        Assert.False(RangeRule.IsValid(null, "2026-12-02", today));
        Assert.False(RangeRule.IsValid("2026-12-01", null, today));
        Assert.False(RangeRule.IsValid("2026-12-1", "2026-12-02", today));
    }

    [Fact]
    public void AC_17023_2_time_is_four_minutes_a_day_rounded_to_ten_minutes()
    {
        Assert.Equal(4, RangeRule.MinutesPerDay);
        Assert.Equal(4, RangeRule.Minutes(1));
        Assert.Equal(8, RangeRule.Minutes(2));
        Assert.Equal(10, RangeRule.Minutes(3));
        Assert.Equal(20, RangeRule.Minutes(4));
        Assert.Equal(50, RangeRule.Minutes(13));
        Assert.Equal(60, RangeRule.Minutes(15));
        Assert.Equal(70, RangeRule.Minutes(18));
        Assert.Equal(120, RangeRule.Minutes(31));
        // 환자 줄을 볼 코드 하나에 6초(분으로 반올림)
        Assert.Equal(4, RangeRule.Minutes(1, 4));
        Assert.Equal(5, RangeRule.Minutes(1, 5));
        Assert.Equal(110, RangeRule.Minutes(18, 20));
    }

    [Fact]
    public void AC_17023_3_range_days_go_oldest_first_and_a_range_day_is_not_retried()
    {
        Assert.Equal(new[] { "2026-11-30", "2026-12-01", "2026-12-02" }, RangeRule.Days("2026-11-30", "2026-12-02"));
        Assert.Empty(RangeRule.Days("2026-12-02", "2026-12-01"));
        var now = Kst(12, 19, 15, 0);
        Assert.False(RetryRule.After(AutoErrors.UisLogin, tries: 1, RunHow.Range, now).Retry);
        Assert.False(RetryRule.After(AutoErrors.ErpStopped, tries: 1, RunHow.Range, now).Retry);
        // 저절로 회차는 그대로 다시 한다
        Assert.True(RetryRule.After(AutoErrors.UisLogin, tries: 1, RunHow.Auto, now).Retry);
    }

    [Fact]
    public void AC_17009_3_days_a_range_could_not_fill_are_not_missed_days()
    {
        var s = ErpAutoSettings.Defaults();
        s.Auto.On = true;
        var st = new ErpAutoState { Installed = "2026-12-01", FirstNowDone = true, AutoOnSince = "2026-12-14" };
        st.Days["2026-12-15"] = new DayState { S = DayStatus.Failed, Tries = 1, Code = AutoErrors.UisLogin, How = RunHow.Range };
        st.Days["2026-12-16"] = new DayState { S = DayStatus.Partial, Tries = 1, Code = AutoErrors.ErpSave, How = RunHow.Range };
        st.Days["2026-12-17"] = new DayState { S = DayStatus.Failed, Tries = 1, Code = AutoErrors.UisLogin, How = RunHow.Auto };
        // 12/14 기록 없음 · 12/15 · 12/16 기간으로 못 함(뺌) · 12/17 저절로 못 함 · 12/18 기록 없음 + 오늘
        Assert.Equal(new[] { "2026-12-14", "2026-12-17", "2026-12-18", "2026-12-19" }, ScheduleRules.DaysToFill(s, st, Kst(12, 19, 19, 40)));
    }

    [Fact]
    public void AC_17023_6_state_how_of_a_range_day_is_range()
    {
        var st = new ErpAutoState { Installed = "2026-12-01" };
        st.Days["2026-12-05"] = new DayState { S = DayStatus.Failed, Tries = 1, Code = AutoErrors.UisScreen, How = RunHow.Range };
        var text = StateFile.ToJson(st, "2026-12-19");
        using (var doc = JsonDocument.Parse(text))
        {
            Assert.Equal("range", doc.RootElement.GetProperty("days").GetProperty("2026-12-05").GetProperty("how").GetString());
        }
        var back = StateFile.Parse(text, "2026-12-19")!;
        Assert.Equal(RunHow.Range, back.Days["2026-12-05"].How);
    }

    private static LogLine RangeLine() => new()
    {
        At = new DateTimeOffset(2026, 12, 19, 15, 22, 0, TimeSpan.FromHours(9)),
        Run = 3, Step = LogStep.Done, Day = "2026-12-06", Report = 0, Status = "done",
        Files = 6, Cells = 46, NotPut = 3, Blank = 0, WaitedMinutes = 0, Ms = 240000, Try = 1,
        How = RunHow.Range, RangeK = 6, RangeN = 18,
    };

    [Fact]
    public void AC_17023_6_log_how_field_is_range_k_of_n_with_numbers_only()
    {
        var text = RangeLine().Format();
        Assert.Equal("2026-12-19T15:22:00+09:00\t3\tdone\t2026-12-06\t0\tdone\t6\t46\t3\t0\t0\t240000\t1\trange:6/18", text);
        Assert.Equal(14, text.Split('\t').Length);
        var back = LogLine.Parse(text)!;
        Assert.Equal(RunHow.Range, back.How);
        Assert.Equal(6, back.RangeK);
        Assert.Equal(18, back.RangeN);
        Assert.Equal(text, back.Format());
        // 수 말고는 받지 않는다 · 1 ≤ k ≤ n ≤ 31
        foreach (var bad in new[] { "range", "range:0/3", "range:4/3", "range:1/32", "range:a/b", "range:1/3 x", "range:01/3", "range:-1/3" })
        {
            Assert.Null(LogLine.Parse(text.Replace("range:6/18", bad)));
        }
        var line = RangeLine();
        line.RangeK = 0;
        Assert.Throws<ArgumentException>(() => line.Format());
        line.RangeK = 19;
        Assert.Throws<ArgumentException>(() => line.Format());
        line.RangeK = 1;
        line.RangeN = 32;
        Assert.Throws<ArgumentException>(() => line.Format());
        // 다른 회차는 그대로
        var auto = RangeLine();
        auto.How = RunHow.Auto;
        Assert.EndsWith("\tauto", auto.Format());
    }
}
