using System;

namespace Precheck.Core.Input;

/// <summary>
/// 환자를 연 뒤 메모 칸이 다 떴는지 본다(memo-input-speed AC-18306.4). 환자 · 진료일이 먼저 바뀌고 메모가 늦게 뜨면,
/// 앞 진료의 메모를 이 진료의 것으로 보거나 아직 안 뜬 칸을 빈칸으로 보고 덮어쓸 수 있다.
/// 결과를 정하지 않는다: 그 뒤 InputRunner가 칸을 다시 읽고 비트 DB에 저장된 글과도 견줘 정한다(AC-18306.5).
/// </summary>
public static class MemoSettle
{
    public const int StillMs = 1000;
    public const int MaxMs = 3000;

    private const int EveryMs = 100;

    /// <param name="read">메모 칸 글(칸이 바뀐 것도 알게 손잡이를 함께). 못 읽으면 null이고, 그동안은 그대로로 치지 않는다.</param>
    public static void Wait(Func<string?> read, IWaitClock clock)
    {
        if (read == null) throw new ArgumentNullException(nameof(read));
        if (clock == null) throw new ArgumentNullException(nameof(clock));

        var started = clock.NowMs;
        string? last = null;
        var since = started;
        while (clock.NowMs - started < MaxMs)
        {
            var now = read();
            if (now == null || !string.Equals(now, last, StringComparison.Ordinal))
            {
                last = now;
                since = clock.NowMs;
            }
            else if (clock.NowMs - since >= StillMs)
            {
                return;
            }
            clock.Sleep(EveryMs);
        }
    }

    /// <summary>칸 글이 바라는 글이 되기를 3초까지 기다리고, 마지막에 읽은 글을 준다(AC-18306.5).</summary>
    public static string? Until(Func<string?> read, Func<string?, bool> expected, IWaitClock clock)
    {
        if (read == null) throw new ArgumentNullException(nameof(read));
        if (expected == null) throw new ArgumentNullException(nameof(expected));
        if (clock == null) throw new ArgumentNullException(nameof(clock));

        var started = clock.NowMs;
        for (;;)
        {
            var now = read();
            if (expected(now) || clock.NowMs - started >= MaxMs) return now;
            clock.Sleep(EveryMs);
        }
    }
}
