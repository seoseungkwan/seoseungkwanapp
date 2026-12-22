using System;

namespace Precheck.Core.Input;

/// <summary>바로 앞 검색. 창 · 검색칸 글 · 제목 · 기간이 모두 그대로일 때만 다시 쓴다(AC-18303.2).</summary>
public sealed class LastSearch
{
    private readonly string chart;
    private readonly long window;
    private readonly string title;
    private readonly string period;

    /// <param name="chart">차트번호(숫자만). 검색칸에 넣은 글이다.</param>
    /// <param name="period">조회 기간과 처방코드 칸. 하나라도 바뀌면 다른 검색이다.</param>
    public LastSearch(string chart, long window, string title, string period, PatientRows rows)
    {
        this.chart = chart ?? "";
        this.window = window;
        this.title = title ?? "";
        this.period = period ?? "";
        Rows = rows ?? throw new ArgumentNullException(nameof(rows));
    }

    public PatientRows Rows { get; }

    public bool Matches(string wantedChart, long nowWindow, string nowTitle, string nowBox, string nowPeriod) =>
        chart.Length > 0
        && title.Length > 0
        && window == nowWindow
        && string.Equals(chart, wantedChart, StringComparison.Ordinal)
        && string.Equals(chart, nowBox, StringComparison.Ordinal)
        && string.Equals(title, nowTitle, StringComparison.Ordinal)
        && string.Equals(period, nowPeriod, StringComparison.Ordinal);
}

/// <summary>
/// 한 사람 찾기: 빠른 길로 줄을 모두 열어도 그 내원이 없으면 한 번만 지금 방식으로 다시 하고, 그 묶음의 나머지도 지금 방식으로 한다(AC-18301.3).
/// 저장 안 한 처방 · 목록 가려짐 · 초점 잃음 · 시간 지남 · 칸 못 찾음은 다시 해도 같으므로 그대로 끝낸다.
/// </summary>
public static class PatientFinder
{
    /// <param name="attempt">첫 인자가 false면 앞 검색 · 줄 수 · 짐작을 하나도 쓰지 않는 지금 방식이다. 둘째는 이 사람을 시작한 때다: 두 번이 150초를 나눠 쓴다.</param>
    public static ChartOpenResult Open(InputPace? pace, IVisitRowScreen screen, IWaitClock clock, Func<bool, long, ChartOpenResult> attempt)
    {
        if (screen == null) throw new ArgumentNullException(nameof(screen));
        if (clock == null) throw new ArgumentNullException(nameof(clock));
        if (attempt == null) throw new ArgumentNullException(nameof(attempt));

        var started = clock.NowMs;
        if (pace == null || !pace.Fast) return attempt(false, started);

        pace.TakeUsed();
        var opened = attempt(true, started);
        if (!pace.TakeUsed() || opened.Kind != ChartOpenKind.Failed || !ChartRules.IsNotInRows(opened.Message)) return opened;

        pace.TurnOff();
        bool TimeUp() => clock.NowMs - started > VisitOpener.MaxPersonMs;
        if (TimeUp() || !ScreenSettle.Wait(screen, clock) || TimeUp()) return opened;
        pace.CountRedo();
        return attempt(false, started);
    }
}

/// <summary>
/// 되돌아가기 전에 화면이 멎었는지 본다(AC-18301.4). 앞에서 누른 줄이 늦게 열리는 중에 다른 줄을 누르면 연 것으로 본 뒤에 화면이 바뀌고,
/// 막 뜬 화면을 '이미 열려 있음'으로 받으면 열린 뒤 0.7초 확인이 빠진다.
/// </summary>
public static class ScreenSettle
{
    public const int StillMs = 2000;
    public const int MaxMs = 10000;

    private const int EveryMs = 150;

    /// <summary>환자와 진료일이 2초 동안 그대로면 true. 확인 창이 떠 있거나 못 읽거나 계속 바뀌어 10초가 지나면 false.</summary>
    public static bool Wait(IVisitRowScreen screen, IWaitClock clock)
    {
        if (screen == null) throw new ArgumentNullException(nameof(screen));
        if (clock == null) throw new ArgumentNullException(nameof(clock));

        var started = clock.NowMs;
        string? last = null;
        var since = started;
        while (clock.NowMs - started < MaxMs)
        {
            var now = Key(screen);
            if (now == null || !string.Equals(now, last, StringComparison.Ordinal))
            {
                last = now;
                since = clock.NowMs;
            }
            else if (clock.NowMs - since >= StillMs)
            {
                return true;
            }
            clock.Sleep(EveryMs);
        }
        return false;
    }

    private static string? Key(IVisitRowScreen screen)
    {
        if (screen.ReadDialog() != DialogState.None) return null;
        var identity = screen.ReadIdentity();
        var work = screen.ReadWorkDate();
        if (identity.Error == null && identity.Chart.Length > 0 && !string.IsNullOrEmpty(work)) return identity.Chart + "|" + identity.Name + "|" + work;
        screen.Relocate();
        return null;
    }
}
