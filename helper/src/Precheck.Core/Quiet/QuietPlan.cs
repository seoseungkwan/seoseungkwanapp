using System;
using System.Linq;

namespace Precheck.Core.Quiet;

/// <summary>
/// 조용한 올리기를 여는 때 셈(spec quiet-upload AC-18206.1 · .2, design.md 5절). 순수하다: 시계와 상태는 부르는 쪽이 넣는다.
/// 아침 진료 전 · 점심 · 일찍 끄는 병원의 저녁 · 늦게까지 켜 두는 병원의 저녁. 놓친 때는 가장 늦은 때 하나로 묶인다.
/// </summary>
public static class QuietPlan
{
    /// <summary>도우미가 켜진 뒤 이만큼은 열지 않는다(PC를 막 켠 아침이 가장 바쁘다).</summary>
    public static readonly TimeSpan FirstDelay = TimeSpan.FromMinutes(10);

    /// <summary>못 끝낸 때를 다시 여는 간격. 비켰거나 실패해 멈춘 때부터 잰다.</summary>
    public static readonly TimeSpan RetryAfter = TimeSpan.FromMinutes(10);

    /// <summary>한 때에 여는 수 한도.</summary>
    public const int MaxTries = 3;

    public const int MaxLateMinutes = 14;

    /// <summary>오늘만 올리기(AC-18208.1)를 여는 시간대. 끝 시각은 들지 않는다.</summary>
    private static readonly TimeSpan TodayFrom = TimeSpan.FromHours(8);

    private static readonly TimeSpan TodayTo = TimeSpan.FromHours(21);

    private static readonly TimeSpan TodayMaxWait = TimeSpan.FromHours(1);

    private static readonly TimeSpan[] Times = { new TimeSpan(6, 0, 0), new TimeSpan(13, 20, 0), new TimeSpan(17, 40, 0), new TimeSpan(19, 40, 0) };

    /// <summary>지금 열 때. 없으면 null.</summary>
    /// <param name="now">그 PC의 지금 시각.</param>
    /// <param name="upFor">도우미가 켜진 뒤 지난 시간.</param>
    /// <param name="state">지금까지 연 기록.</param>
    public static DateTime? Due(DateTime now, TimeSpan upFor, QuietState state)
    {
        if (state == null) throw new ArgumentNullException(nameof(state));
        if (upFor < FirstDelay) return null;
        // 앞날의 것으로 적혀 있으면(시계가 뒤로 감) 기다리지 않는다
        if (state.LastAt is DateTime last && last <= now && now - last < RetryAfter) return null;
        var slot = Latest(now.AddMinutes(-state.LateMinutes));
        return state.Slot == slot && (state.Done || state.Tries >= MaxTries) ? (DateTime?)null : slot;
    }

    /// <summary>오늘만 올리기를 열 때인가. 네 때(Due)가 아닐 때만 묻는다.</summary>
    /// <param name="now">그 PC의 지금 시각.</param>
    /// <param name="upFor">도우미가 켜진 뒤 지난 시간.</param>
    /// <param name="sinceLast">마지막 조용한 일이 끝난 뒤 지난 시간. 도우미가 켜진 뒤 한 번도 안 했으면 null.</param>
    /// <param name="fails">오늘만 올리기를 잇달아 못 끝낸 수.</param>
    public static bool IsTodayDue(DateTime now, TimeSpan upFor, TimeSpan? sinceLast, int fails) =>
        upFor >= FirstDelay && now.TimeOfDay >= TodayFrom && now.TimeOfDay < TodayTo && !(sinceLast is TimeSpan past && past < TodayWait(fails));

    /// <summary>앞 일이 끝난 뒤 쉬는 시간: 10분, 잇달아 못 끝내면 20분 · 40분 · 한 시간까지(안 되는 PC에서 브라우저를 자꾸 켜지 않게).</summary>
    public static TimeSpan TodayWait(int fails) => fails >= 3 ? TodayMaxWait : TimeSpan.FromMinutes(10 << Math.Max(fails, 0));

    private static DateTime Latest(DateTime now)
    {
        var passed = Times.Where(time => time <= now.TimeOfDay).ToArray();
        return passed.Length > 0 ? now.Date + passed.Last() : now.Date.AddDays(-1) + Times.Last();
    }
}
