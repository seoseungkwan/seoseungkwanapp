using System;
using System.Collections.Generic;

namespace Precheck.Core.Input;

/// <summary>
/// 차트번호 검색 한 번의 줄들. 연 줄의 진료일을 기억하고 다음에 열 줄을 고른다(AC-18302 · AC-18303.2). 다른 환자가 섞인 목록은 RowGuess가 자리를 셈한다(REQ-18307).
/// 고르기만 한다: 열린 환자와 진료일이 맞는지는 VisitOpener가 지금처럼 본다.
/// </summary>
public sealed class PatientRows
{
    private readonly InputPace? pace;
    private readonly IReadOnlyList<string>? days;
    private readonly string?[] known;
    private readonly string chart;
    private readonly RowGuess? guess;

    /// <summary>다른 환자가 열린 줄의 표시. 날짜가 아니라 어느 날과도 같지 않다.</summary>
    private const string Other = "-";

    private const int BatchUnchangedMs = 6000;
    private const int BatchAfterDialogMs = 4000;

    public PatientRows(int count, InputPace? pace, string chart)
    {
        Count = count;
        this.pace = pace;
        this.chart = ChartRules.Digits(chart);
        known = new string?[Math.Max(count, 0)];
        var all = pace?.DaysOf(chart);
        // 줄 수가 DB의 내원 수와 다르면(처방코드로 거른 목록 등) 짐작하지 않는다(AC-18302.3)
        // 다른 환자가 섞이는 번호면 수가 우연히 같아도 그 환자만의 목록이 아니다(AC-18307.4)
        days = all != null && all.Count == count && pace!.RowsOf(chart) == count ? all : null;
        guess = RowGuess.For(pace, chart, count);
    }

    public int Count { get; }

    /// <summary>
    /// 줄을 열었는데 화면이 그대로일 때, 그 줄이 지금 떠 있는 날이라고 보기까지(AC-18301.4). 묶음에서는 같은 환자를 잇대어 넣어 늘 이 경우다.
    /// 짧으면 늦게 열리는 줄을 '다른 날'로 보고 지나친다. 묶음의 세 값은 화면 훑기가 느려 저절로 기다리던 만큼이다. 묶음 재료가 없으면 원본 값이다.
    /// </summary>
    public int SameVisitMs => pace == null ? OpenWaiter.SameVisitMs : BatchUnchangedMs;

    /// <summary>다른 환자가 떠 있는데 화면이 그대로일 때.</summary>
    public int OtherPatientMs => pace == null ? OpenWaiter.OtherPatientMs : BatchUnchangedMs;

    /// <summary>확인 창이 닫힌 뒤에도 화면이 그대로일 때.</summary>
    public int AfterDialogMs => pace == null ? OpenWaiter.AfterDialogMs : BatchAfterDialogMs;

    /// <summary>마지막으로 연 줄. 다음 줄로 갈 때 ↑로 되돌릴 수를 센다.</summary>
    public int Previous { get; private set; }

    /// <summary>다음에 열 줄. 이번에 연 줄(tried)은 다시 고르지 않는다. 더 없으면 null.</summary>
    public int? Next(string date, ICollection<int> tried)
    {
        if (tried == null) throw new ArgumentNullException(nameof(tried));
        var wanted = ChartRules.Digits(date);
        for (var row = 0; row < Count; row++)
        {
            if (!tried.Contains(row) && known[row] == wanted) return row;
        }
        for (var row = 0; row < Count; row++)
        {
            if (tried.Contains(row) || known[row] != null || Guess(row) != wanted) continue;
            pace?.UsedFast();
            return row;
        }
        // 여는 차례만 바꾸고 줄을 빼지 않으므로 빠른 길로 치지 않는다: 모두 열어도 없으면 정말 없다(AC-18307.2)
        if (guess?.Next(wanted, row => !tried.Contains(row) && known[row] == null) is int likely) return likely;
        for (var row = 0; row < Count; row++)
        {
            if (!tried.Contains(row) && known[row] == null) return row;
        }
        return null;
    }

    /// <summary>그 줄을 열었다. 전에 기억한 날짜는 지운다: 무엇이 열렸는지는 화면을 보고 다시 적는다.</summary>
    public void Opening(int row)
    {
        Previous = row;
        known[row] = null;
        pace?.CountRow();
    }

    /// <summary>그 줄에서 그날이 열렸다. 차례를 배우거나, 배운 차례와 다르면 짐작을 끈다.</summary>
    public void Note(int row, string? day)
    {
        var digits = ChartRules.Digits(day);
        if (digits.Length == 0) return;
        known[row] = digits;
        if (days == null || pace == null || pace.Order == VisitOrder.Off) return;

        var oldest = ChartRules.Digits(days[row]) == digits;
        var newest = ChartRules.Digits(days[Count - 1 - row]) == digits;
        var fits = pace.Order == VisitOrder.OldestFirst ? oldest : pace.Order == VisitOrder.NewestFirst ? newest : oldest || newest;
        if (!fits) pace.StopGuessing();
        else if (oldest != newest) pace.Learn(oldest ? VisitOrder.OldestFirst : VisitOrder.NewestFirst);
    }

    /// <summary>
    /// 그 줄에서 이 환자의 이날이 열렸다. 목록 차례를 배우고, 다른 환자면 같은 목록에서 다시 열지 않는다(AC-18307.3).
    /// 그 줄이 열린 것이 분명할 때만 부른다: 화면이 바뀌었고, 앞줄이 늦게 열린 것이 아닐 때.
    /// </summary>
    public void Saw(int row, string? seenChart, string? seenDay)
    {
        var seen = ChartRules.Digits(seenChart);
        var day = ChartRules.Digits(seenDay);
        if (seen.Length == 0 || day.Length == 0) return;
        if (seen != chart) known[row] = Other;
        guess?.Saw(row, seen, day);
    }

    private string? Guess(int row)
    {
        if (days == null || pace == null) return null;
        switch (pace.Order)
        {
            case VisitOrder.OldestFirst:
                return ChartRules.Digits(days[row]);
            case VisitOrder.NewestFirst:
                return ChartRules.Digits(days[Count - 1 - row]);
            default:
                return null;
        }
    }
}
