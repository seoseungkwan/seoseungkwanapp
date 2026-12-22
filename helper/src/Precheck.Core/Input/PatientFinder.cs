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
    /// <param name="attempt">인자가 false면 앞 검색 · 줄 수 · 짐작을 하나도 쓰지 않는 지금 방식이다.</param>
    public static ChartOpenResult Open(InputPace? pace, Func<bool, ChartOpenResult> attempt)
    {
        if (attempt == null) throw new ArgumentNullException(nameof(attempt));
        if (pace == null || !pace.Fast) return attempt(false);

        pace.TakeUsed();
        var opened = attempt(true);
        if (!pace.TakeUsed() || opened.Kind != ChartOpenKind.Failed || !ChartRules.IsNotInRows(opened.Message)) return opened;

        pace.TurnOff();
        pace.CountRedo();
        return attempt(false);
    }
}
