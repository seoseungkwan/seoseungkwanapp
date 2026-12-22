using System;

namespace Precheck.Core.Input;

/// <summary>
/// 임시저장을 누른 뒤의 기다림(memo-input-speed AC-18304). 원본은 늘 0.7초를 쉬었다. 저장된 것이 보이면 일찍 끝내고, 끝내 안 보이면 0.7초 그대로다.
/// 결과를 정하지 않는다: 저장됐는지는 InputRunner가 화면 칸을 다시 읽어 정한다.
/// </summary>
public static class SaveWait
{
    public const int MaxMs = 700;

    private const int MinMs = 150;
    private const int EveryMs = 100;

    /// <summary>저장된 것을 보았으면 true, 0.7초가 지났으면 false.</summary>
    public static bool Wait(IWaitClock clock, Func<bool> saved)
    {
        if (clock == null) throw new ArgumentNullException(nameof(clock));
        if (saved == null) throw new ArgumentNullException(nameof(saved));

        var started = clock.NowMs;
        clock.Sleep(MinMs);
        // 0.7초가 되면 더 읽지 않는다: DB를 여는 동안에도 시간이 간다
        for (var left = started + MaxMs - clock.NowMs; left > 0; left = started + MaxMs - clock.NowMs)
        {
            if (saved()) return true;
            left = started + MaxMs - clock.NowMs;
            if (left > 0) clock.Sleep((int)Math.Min(EveryMs, left));
        }
        return false;
    }

    /// <summary>저장을 누른 때(startedMs)부터 0.7초가 되도록 남은 만큼만 쉰다.</summary>
    public static void Rest(IWaitClock clock, long startedMs)
    {
        if (clock == null) throw new ArgumentNullException(nameof(clock));
        var left = startedMs + MaxMs - clock.NowMs;
        if (left > 0) clock.Sleep((int)Math.Min(MaxMs, left));
    }
}
