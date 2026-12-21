using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using ErpAuto.Core.Contracts;

namespace ErpAuto.Core.Schedule;

/// <summary>
/// 시간표 순수 규칙(design.md 7절). 시계는 인자로만 받는다(가짜 시계 시험). 사람 입력 · 잠김은 부르는 쪽이 재어 넘긴다
/// </summary>
public static class ScheduleRules
{
    /// <summary>회차 하나 한도(AC-17007.5)</summary>
    public static readonly TimeSpan RunLimit = TimeSpan.FromMinutes(40);
    /// <summary>놓친 날 채우기는 최근 7일까지</summary>
    public const int MissedDays = 7;
    /// <summary>일꾼이 넣은 입력 뒤 이 안의 입력은 사람 입력으로 보지 않는다</summary>
    public const long AgentInputGraceMs = 1000;

    /// <summary>회차가 도는 날에 채울 날: 그날 것 = 그날, 전날 것 = 어제(AC-17007.2)</summary>
    public static string TargetDay(AutoSettings auto, string runDay) =>
        auto.Which == FillWhich.PrevDay ? Ymd.AddDays(runDay, -1) : runDay;

    /// <summary>끝난 날 = done · zero · skipped · stopped · 다시 하지 않는 failed</summary>
    public static bool IsFinished(DayState? day)
    {
        if (day == null) return false;
        return day.S switch
        {
            DayStatus.Done or DayStatus.Zero or DayStatus.Skipped or DayStatus.Stopped => true,
            DayStatus.Failed => day.Code == null || !AutoErrors.Retryable(day.Code),
            _ => false,
        };
    }

    private static bool Finished(ErpAutoState st, string day) => st.Days.TryGetValue(day, out var d) && IsFinished(d);

    /// <summary>
    /// 다음 채울 때(AC-17007.1). 꺼짐 · 켤 수 없음 · 다른 쪽이 맡음 · 켜진 요일 없음이면 null.
    /// 오늘 시각이 지났어도 채울 날이 끝나지 않았으면 오늘 그 시각(이미 지남 = 때 됨)
    /// </summary>
    public static DateTimeOffset? NextAt(ErpAutoSettings s, ErpAutoState st, DateTimeOffset now)
    {
        if (!AutoSwitch.IsOn(s, st) || s.ScheduleOwner != ScheduleOwner.Standalone) return null;
        var today = Ymd.Today(now);
        for (var k = 0; k <= 8; k++)
        {
            var runDay = Ymd.AddDays(today, k);
            var target = TargetDay(s.Auto, runDay);
            if (!s.Auto.Days.Contains(Ymd.Weekday(target))) continue;
            var at = Ymd.At(runDay, s.Auto.Hour, s.Auto.Minute);
            if (k == 0 && now >= at && Finished(st, target)) continue;
            return at;
        }
        return null;
    }

    /// <summary>때 됨: 다음 때가 지금이거나 지남(깸 · 시계 바뀜 뒤에도 다시 부르면 됨, AC-17007.4)</summary>
    public static bool IsDue(ErpAutoSettings s, ErpAutoState st, DateTimeOffset now)
    {
        var next = NextAt(s, st, now);
        return next != null && next.Value <= now;
    }

    /// <summary>
    /// 이번 회차에 채울 날(옛날부터, AC-17009.3): 놓친 날 켬이면 최근 7일 안 · autoOnSince부터 · 켜진 요일 · 끝나지 않은 날
    /// (기간 채우기로 못 한 날은 빼고 — 사람이 누른 일이라 놓친 날이 되지 않음, AC-17023.3), 그 뒤 오늘 채울 날(끝나지 않았으면)
    /// </summary>
    public static IReadOnlyList<string> DaysToFill(ErpAutoSettings s, ErpAutoState st, DateTimeOffset now)
    {
        var today = Ymd.Today(now);
        var target = TargetDay(s.Auto, today);
        var list = new List<string>();
        if (s.Auto.Missed && st.AutoOnSince != null)
        {
            for (var d = Ymd.AddDays(today, -MissedDays); Ymd.Compare(d, target) < 0; d = Ymd.AddDays(d, 1))
            {
                if (Ymd.Compare(d, st.AutoOnSince) < 0) continue;
                if (!s.Auto.Days.Contains(Ymd.Weekday(d))) continue;
                if (Finished(st, d)) continue;
                if (st.Days.TryGetValue(d, out var was) && was.How == RunHow.Range) continue;
                list.Add(d);
            }
        }
        if (!Finished(st, target)) list.Add(target);
        return list;
    }

    /// <summary>[오늘은 건너뛰기](AC-17008.2): 그날을 건너뜀으로 끝낸다</summary>
    public static void SkipDay(ErpAutoState st, string day, RunHow how)
    {
        st.Days.TryGetValue(day, out var old);
        st.Days[day] = new DayState { S = DayStatus.Skipped, Tries = old?.Tries ?? 0, How = how };
    }

    /// <summary>GetLastInputInfo는 16ms 눈금이라 같은 입력이 조금 앞 시각으로 셈될 수 있다</summary>
    private const long TickSlackMs = 50;

    /// <summary>
    /// 사람 입력으로 멈추나(AC-17008.3): 저절로 시작한 회차의 엑셀 받기 단계에서만. 일꾼이 알린 inputAt 뒤 1초 안의 입력은 뺀다
    /// </summary>
    public static bool PauseForInput(bool byPerson, RunStep step, long lastInputMs, long sinceMs, long agentInputAtMs)
    {
        if (byPerson || step != RunStep.Export) return false;
        if (lastInputMs <= sinceMs) return false;
        if (agentInputAtMs > 0 && lastInputMs >= agentInputAtMs - TickSlackMs && lastInputMs - agentInputAtMs <= AgentInputGraceMs) return false;
        return true;
    }

    /// <summary>
    /// 기다리던 날이 지났나(AC-17008.4 · 17008.5): 회차를 시작하려던 날이 지나면 `E-AUTO-NOT-IDLE`(잠김이면 `E-AUTO-LOCKED`), 아니면 null
    /// </summary>
    public static string? GiveUpCode(string runDay, DateTimeOffset now, bool locked)
    {
        if (Ymd.Compare(Ymd.Today(now), runDay) <= 0) return null;
        return locked ? AutoErrors.Locked : AutoErrors.NotIdle;
    }

    /// <summary>40분 안이면 다음 날을 시작해도 된다(AC-17007.5)</summary>
    public static bool KeepGoing(DateTimeOffset runStart, DateTimeOffset now) => now - runStart < RunLimit;
}

/// <summary>
/// [기간 채우기] 고르기 규칙(AC-17023.2): 오늘부터 62일 전까지 · 시작 ≤ 끝 · 31일까지. 걸릴 때는 하루 4분, 10분 미만이 아니면 10분 단위 반올림
/// </summary>
public static class RangeRule
{
    public const int MaxDays = 31;
    /// <summary>[지금 채우기]와 같은 62일(AC-17014.3)</summary>
    public const int BackDays = 62;
    public const int MinutesPerDay = 4;

    /// <summary>처음 끝 날 = 어제</summary>
    public static string DefaultEnd(string today) => Ymd.AddDays(today, -1);

    /// <summary>처음 시작 날 = 끝 날이 든 달의 1일</summary>
    public static string DefaultStart(string end) => end.Substring(0, 8) + "01";

    private static DateTime Date(string ymd) => DateTime.ParseExact(ymd, "yyyy-MM-dd", CultureInfo.InvariantCulture);

    /// <summary>시작 ~ 끝 날 수(끝 포함). 시작이 끝 뒤면 0</summary>
    public static int Count(string start, string end) => Ymd.Compare(start, end) > 0 ? 0 : (int)(Date(end) - Date(start)).TotalDays + 1;

    public static bool IsValid(string? start, string? end, string today)
    {
        if (!Ymd.IsValid(start) || !Ymd.IsValid(end)) return false;
        if (Ymd.Compare(end!, today) > 0 || Ymd.Compare(start!, Ymd.AddDays(today, -BackDays)) < 0) return false;
        var n = Count(start!, end!);
        return n >= 1 && n <= MaxDays;
    }

    /// <summary>시작부터 끝까지 옛날 날부터 하루씩</summary>
    public static IReadOnlyList<string> Days(string start, string end)
    {
        var list = new List<string>();
        for (var d = start; Ymd.Compare(d, end) <= 0 && list.Count <= MaxDays; d = Ymd.AddDays(d, 1)) list.Add(d);
        return list;
    }

    /// <summary>환자 줄을 볼 코드 하나에 드는 초(의원 PC에서 12초쯤, 그날 쓰는 것은 절반쯤으로 봄)</summary>
    public const int SecondsPerCode = 6;

    /// <summary>걸릴 분: 하루 4분(+ 환자 줄을 볼 코드 수 × 6초), 10분 미만이면 그대로, 아니면 10분 단위 반올림(18일 → 70)</summary>
    public static int Minutes(int days, int codes = 0)
    {
        var m = Math.Max(0, days) * (MinutesPerDay + (codes * SecondsPerCode + 30) / 60);
        return m < 10 ? m : (int)Math.Round(m / 10.0, MidpointRounding.AwayFromZero) * 10;
    }
}

public enum IdleDecision { Start, Wait }

/// <summary>PC를 쓰는 중인지 보기(AC-17008.1 · 17008.5)</summary>
public static class IdleGate
{
    public static readonly TimeSpan IdleFor = TimeSpan.FromMinutes(2);
    public static readonly TimeSpan CheckEvery = TimeSpan.FromMinutes(1);

    public static IdleDecision Decide(DateTimeOffset now, DateTimeOffset lastInput, bool locked)
    {
        if (locked) return IdleDecision.Wait;
        return now - lastInput >= IdleFor ? IdleDecision.Start : IdleDecision.Wait;
    }
}

public enum RetryFrom { Export, Fill }

/// <summary>다시 하기 계획</summary>
public sealed class RetryPlan
{
    public RetryPlan(bool retry, DateTimeOffset? at, int left)
    {
        Retry = retry;
        At = at;
        Left = left;
    }

    public bool Retry { get; }
    public DateTimeOffset? At { get; }
    /// <summary>남은 시도 수</summary>
    public int Left { get; }
}

/// <summary>다시 하기 규칙(AC-17009.1 · 17009.2 · 17009.4)</summary>
public static class RetryRule
{
    public const int MaxTries = 3;
    public static readonly TimeSpan Wait = TimeSpan.FromMinutes(10);

    private static readonly HashSet<string> FillOnly = new()
    {
        AutoErrors.ErpSave, AutoErrors.ErpBlocked, AutoErrors.ErpDialog, AutoErrors.ErpReadOnly, AutoErrors.ErpCells,
        AutoErrors.ErpButton, AutoErrors.ErpDate, AutoErrors.ErpDraft, AutoErrors.ErpLogin, AutoErrors.ErpPage, AutoErrors.ErpStopped,
    };

    /// <summary>tries = 이번 실패까지 그날 시도 수. [지금 채우기] · [기간 채우기]는 다시 하지 않는다</summary>
    public static RetryPlan After(string code, int tries, RunHow how, DateTimeOffset now)
    {
        var left = Math.Max(0, MaxTries - tries);
        if (how == RunHow.Now || how == RunHow.Range || !AutoErrors.Retryable(code) || left == 0) return new RetryPlan(false, null, 0);
        return new RetryPlan(true, now + Wait, left);
    }

    /// <summary>ERP 채우기만 실패했고 받은 것이 메모리에 있으면 채우기만 다시(AC-17009.4)</summary>
    public static RetryFrom From(string code, bool haveReads) =>
        haveReads && FillOnly.Contains(code) ? RetryFrom.Fill : RetryFrom.Export;

    private static string LeftText(int left) => left == 1 ? "한 번 남음" : left == 2 ? "두 번 남음" : $"{left}번 남음";

    /// <summary>못 함 알림 본문: `{지금 글}. {로그인해 두시면 }{시각}에 다시 해요 ({두|한} 번 남음).`</summary>
    public static string Body(string code, RetryPlan plan)
    {
        if (!plan.Retry || plan.At == null) return FinalBody(code);
        var login = AutoErrors.IsLogin(code) ? "로그인해 두시면 " : "";
        return $"{AutoErrors.Now(code)}. {login}{Ymd.Clock(plan.At.Value)}에 다시 해요 ({LeftText(plan.Left)}).";
    }

    /// <summary>마지막 못 함 알림 머리</summary>
    public static string FinalTitle(string day) => $"{Ymd.MonthDay(day)} ERP 마감을 못 채웠어요";

    /// <summary>마지막 못 함 알림 본문</summary>
    public static string FinalBody(string code) => $"{AutoErrors.Past(code)}. 기록에 까닭을 남겼어요.";
}

/// <summary>상태 줄 '다음' 글(AC-17007.3, design.md 7 · 9절)</summary>
public static class ScheduleText
{
    public const string Off = "저절로 채우기 꺼짐";
    public const string OtherOwner = "다른 프로그램이 시간표를 맡고 있어요";

    private static string DayWord(DateTimeOffset at, DateTimeOffset now, bool withDate)
    {
        var day = Ymd.Today(at);
        var today = Ymd.Today(now);
        if (day == today) return withDate ? $"오늘 {Ymd.Short(day)}" : "오늘";
        if (day == Ymd.AddDays(today, 1)) return withDate ? $"내일 {Ymd.Short(day)}" : "내일";
        return Ymd.Short(day);
    }

    /// <summary>`다음 채우기: 오늘 12/18(금) 19:30` · `내일 12/19(토) 19:30` · `12/21(월) 19:30`</summary>
    public static string Next(DateTimeOffset at, DateTimeOffset now) => $"다음 채우기: {DayWord(at, now, true)} {Ymd.Clock(at)}";

    /// <summary>`다시 해 보기: 오늘 19:45`</summary>
    public static string Retry(DateTimeOffset at, DateTimeOffset now) => $"다시 해 보기: {DayWord(at, now, false)} {Ymd.Clock(at)}";

    /// <summary>`12/19 채우기: PC 쓰는 중이라 기다림 (19:30부터)`</summary>
    public static string Waiting(string day, DateTimeOffset since) => $"{Ymd.MonthDay(day)} 채우기: PC 쓰는 중이라 기다림 ({Ymd.Clock(since)}부터)";

    /// <summary>`12/19 채우는 중`</summary>
    public static string Running(string day) => $"{Ymd.MonthDay(day)} 채우는 중";
}
