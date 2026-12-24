using System;

namespace Precheck.Core.Input;

/// <summary>검색 기다리기의 답. Early는 제목이 앞사람과 같은데도 줄 수가 맞아 일찍 끝냈다는 뜻이다.</summary>
public readonly struct SearchWaited
{
    public SearchWaited(string title, bool early)
    {
        Title = title;
        Early = early;
    }

    public string Title { get; }
    public bool Early { get; }
}

/// <summary>
/// 원본 WaitSearchCount: 내원내역 제목의 결과 수가 바뀌고 0.3초 그대로면 바로, 아니면 1.5초 뒤 읽는다.
/// 더한 것(AC-18301.1): 비트 DB에서 센 그 환자의 줄 수와 제목의 수가 같은 채 0.3초 그대로면, 앞사람과 제목이 같아도 0.5초부터 끝낸다.
/// </summary>
public static class SearchWait
{
    public const int MaxMs = 1500;

    private const int EveryMs = 100;
    private const int MinMs = 500;
    private const int StableMs = 300;

    /// <param name="readTitle">내원내역 창 제목. 못 읽으면 빈 글자.</param>
    /// <param name="before">검색 단추를 누르기 전 제목.</param>
    /// <param name="expected">DB에서 센 줄 수. 모르면 null(지금 방식).</param>
    public static SearchWaited Wait(Func<string> readTitle, IWaitClock clock, string before, int? expected)
    {
        if (readTitle == null) throw new ArgumentNullException(nameof(readTitle));
        if (clock == null) throw new ArgumentNullException(nameof(clock));

        var started = clock.NowMs;
        var last = before;
        var changedAt = -1L;
        while (clock.NowMs - started < MaxMs)
        {
            clock.Sleep(EveryMs);
            var now = readTitle();
            var elapsed = clock.NowMs - started;
            if (!string.Equals(now, last, StringComparison.Ordinal))
            {
                last = now;
                changedAt = elapsed;
                continue;
            }
            if (elapsed < MinMs || elapsed - Math.Max(changedAt, 0) < StableMs) continue;
            var count = ChartRules.SearchCount(now);
            if (changedAt >= 0 && !string.Equals(now, before, StringComparison.Ordinal) && count > 0) return new SearchWaited(now, false);
            if (expected > 0 && count == expected) return new SearchWaited(now, true);
        }
        return new SearchWaited(readTitle(), false);
    }

    /// <summary>날짜를 맞추고 [검색]을 누른 뒤(bit-open AC-19602.2): 창 제목의 기간이 from ~ to이고 제목이 0.3초 그대로면 true. maxMs가 지나거나 stop이 참이면 false.</summary>
    /// <param name="readTitle">내원내역 창 제목. 비트가 바빠 답이 없으면 null.</param>
    public static bool ForPeriod(Func<string?> readTitle, IWaitClock clock, string from, string to, int maxMs, Func<bool> stop)
    {
        if (readTitle == null) throw new ArgumentNullException(nameof(readTitle));
        if (clock == null) throw new ArgumentNullException(nameof(clock));
        if (stop == null) throw new ArgumentNullException(nameof(stop));

        var until = clock.NowMs + maxMs;
        string? last = null;
        var since = clock.NowMs;
        while (true)
        {
            var now = readTitle();
            if (now == null || !string.Equals(now, last, StringComparison.Ordinal))
            {
                last = now;
                since = clock.NowMs;
            }
            else if (clock.NowMs - since >= StableMs && ChartRules.TitlePeriod(now) == (from, to))
            {
                return true;
            }
            if (stop() || clock.NowMs >= until) return false;
            clock.Sleep(EveryMs);
        }
    }
}
