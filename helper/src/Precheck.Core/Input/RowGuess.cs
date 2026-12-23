using System;
using System.Collections.Generic;
using System.Linq;

namespace Precheck.Core.Input;

/// <summary>내원내역 기간의 접수 한 줄. At은 접수 시각(yyyyMMddHHmm)이고 모르면 날짜다.</summary>
public sealed class PeriodRow
{
    public PeriodRow(string chart, string day, string at)
    {
        Chart = chart;
        Day = day;
        At = at;
    }

    public string Chart { get; }
    public string Day { get; }
    public string At { get; }
}

/// <summary>내원내역 목록 차례의 후보. 적힌 차례대로 써 본다: 자리가 하나로 정해지는 것이 먼저다.</summary>
public enum RowSort
{
    TimeNewest,
    TimeOldest,
    DayNewestTimeOldest,
    DayOldestTimeNewest,

    /// <summary>날짜만 최근 먼저. 그날 안의 차례는 모른다.</summary>
    DayNewest,
    DayOldest,
    ChartSmallest,
    ChartLargest,
}

/// <summary>
/// 다른 환자가 섞인 검색 목록에서 찾는 줄의 자리를 셈한다(memo-input-speed REQ-18307). 비트 검색은 그 숫자가 든 번호를 모두 보인다.
/// 목록 칸은 읽을 수 없으므로 기간의 접수 줄을 비트와 같은 차례로 늘어놓아 본다. 어느 차례인지는 연 줄로 배운다.
/// 고르기만 한다: 열린 환자와 진료일이 맞는지는 VisitOpener가 본다.
/// </summary>
public sealed class RowGuess
{
    /// <summary>목록 줄 수가 셈한 수와 이만큼(또는 열에 하나) 달라도 셈한다: 묶음을 시작한 뒤 접수가 늘 수 있다.</summary>
    public const int MaxDifference = 3;

    private readonly InputPace pace;
    private readonly IReadOnlyList<PeriodRow> rows;
    private readonly string chart;
    private readonly int count;

    /// <summary>목록에 더 있는 줄 수와 목록에 없는 줄 수. 하나는 늘 0이다.</summary>
    private readonly int extra;
    private readonly int missing;

    private RowGuess(InputPace pace, IReadOnlyList<PeriodRow> rows, string chart, int count)
    {
        this.pace = pace;
        this.rows = rows;
        this.chart = chart;
        this.count = count;
        extra = Math.Max(0, count - rows.Count);
        missing = Math.Max(0, rows.Count - count);
    }

    /// <summary>다른 환자가 섞이지 않았거나 줄 수가 많이 다르면 null(지금 방식).</summary>
    public static RowGuess? For(InputPace? pace, string chart, int count)
    {
        var rows = pace?.CrowdOf(chart);
        if (pace == null || rows == null || Math.Abs(count - rows.Count) > Math.Max(MaxDifference, rows.Count / 10)) return null;
        return new RowGuess(pace, rows, ChartRules.Digits(chart), count);
    }

    /// <summary>그날 줄이 있을 만한 자리 가운데 아직 열 수 있는 첫 줄. 없으면 null.</summary>
    public int? Next(string day, Func<int, bool> free)
    {
        var target = rows.FirstOrDefault(row => row.Chart == chart && row.Day == day);
        if (target == null) return null;
        foreach (var sort in pace.Sorts())
        {
            var (from, to) = RangeOf(sort, target);
            // 새 접수는 최근 쪽에 붙는다
            var expected = Before(sort, target) + (NewestOnTop(sort) ? extra : 0);
            var best = Enumerable.Range(from, Math.Max(0, to - from + 1)).Where(free).OrderBy(row => Math.Abs(row - expected)).ThenBy(row => row).Cast<int?>().FirstOrDefault();
            if (best != null) return best;
        }
        return null;
    }

    /// <summary>그 줄에서 이 환자의 이날이 열렸다: 그 자리가 될 수 없는 차례를 묶음 끝까지 지운다.</summary>
    public void Saw(int row, string seenChart, string seenDay)
    {
        // 하루에 두 번 온 환자면 어느 줄인지 모른다: 어느 것으로도 맞지 않을 때만 지운다
        var seen = rows.Where(entry => entry.Chart == seenChart && entry.Day == seenDay).ToList();
        // 묶음을 시작한 뒤 온 환자다
        if (seen.Count == 0) return;
        pace.DropSorts(sort => seen.All(entry =>
        {
            var (from, to) = RangeOf(sort, entry);
            return row < from || row > to;
        }));
    }

    private (int From, int To) RangeOf(RowSort sort, PeriodRow target)
    {
        var before = Before(sort, target);
        var same = rows.Count(row => Compare(sort, row, target) == 0);
        return (Math.Max(0, before - missing), Math.Min(count - 1, before + same - 1 + extra));
    }

    private int Before(RowSort sort, PeriodRow target) => rows.Count(row => Compare(sort, row, target) < 0);

    private static bool NewestOnTop(RowSort sort) => sort == RowSort.TimeNewest || sort == RowSort.DayNewestTimeOldest || sort == RowSort.DayNewest;

    private static int Compare(RowSort sort, PeriodRow a, PeriodRow b)
    {
        var day = string.CompareOrdinal(a.Day, b.Day);
        var time = string.CompareOrdinal(a.At, b.At);
        switch (sort)
        {
            case RowSort.TimeNewest:
                return -time;
            case RowSort.TimeOldest:
                return time;
            case RowSort.DayNewestTimeOldest:
                return day != 0 ? -day : time;
            case RowSort.DayOldestTimeNewest:
                return day != 0 ? day : -time;
            case RowSort.DayNewest:
                return -day;
            case RowSort.DayOldest:
                return day;
            case RowSort.ChartSmallest:
                return CompareCharts(a.Chart, b.Chart);
            default:
                return -CompareCharts(a.Chart, b.Chart);
        }
    }

    private static int CompareCharts(string a, string b) => a.Length != b.Length ? a.Length.CompareTo(b.Length) : string.CompareOrdinal(a, b);
}
