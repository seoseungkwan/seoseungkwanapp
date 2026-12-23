using System;
using System.Collections.Generic;
using System.Linq;
using Precheck.Core.Protocol;

namespace Precheck.Core.Input;

/// <summary>내원내역 목록의 줄 차례. 비트 목록 칸은 읽을 수 없어 열어 본 줄의 진료일로 배운다(AC-18302.1).</summary>
public enum VisitOrder
{
    Unknown,
    OldestFirst,
    NewestFirst,

    /// <summary>짐작이 틀렸다: 그 묶음에서는 더 짐작하지 않는다(AC-18302.2).</summary>
    Off,
}

/// <summary>
/// 묶음 하나의 빠른 길 재료(memo-input-speed). 비트 DB에서 센 그 환자의 진료일들과, 배운 줄 차례와, 잰 숫자를 둔다.
/// 빠른 길이 어긋나면 TurnOff로 그 묶음 끝까지 지금 방식으로 돌아간다. 환자 확인(이름 · 차트번호 · 진료일)은 여기서 줄이지 않는다.
/// </summary>
public sealed class InputPace
{
    private readonly IReadOnlyDictionary<string, IReadOnlyList<string>>? days;
    private readonly IReadOnlyList<PeriodRow> arrivals = Array.Empty<PeriodRow>();
    private readonly List<RowSort> sorts = Enum.GetValues(typeof(RowSort)).Cast<RowSort>().ToList();
    private readonly string from;
    private readonly string to;
    private bool used;

    /// <param name="days">차트번호(숫자만) → 내원내역 기간 안 진료일(옛날 → 최근, 같은 날 둘이면 두 번). 뒤에 접수 시각이 붙어도 된다(yyyyMMddHHmm). 모르면 null.</param>
    /// <param name="from">그 기간의 첫날(내원내역 칸 글 그대로).</param>
    /// <param name="to">그 기간의 끝날.</param>
    public InputPace(IReadOnlyDictionary<string, IReadOnlyList<string>>? days, string? from = null, string? to = null)
    {
        if (days != null)
        {
            this.days = days.ToDictionary(patient => patient.Key, patient => (IReadOnlyList<string>)patient.Value.Select(DayOf).ToList(), StringComparer.Ordinal);
            arrivals = days.SelectMany(patient => patient.Value.Select(at => new PeriodRow(patient.Key, ChartRules.Digits(DayOf(at)), ChartRules.Digits(at)))).ToList();
        }
        this.from = from ?? "";
        this.to = to ?? "";
    }

    /// <summary>지금 내원내역 기간이 묶음을 시작한 때와 같은가. 다르면 센 줄 수가 맞지 않는다(AC-18301.5).</summary>
    public bool Covers(string? nowFrom, string? nowTo) =>
        string.Equals(from, nowFrom ?? "", StringComparison.Ordinal) && string.Equals(to, nowTo ?? "", StringComparison.Ordinal);

    public bool Fast { get; private set; } = true;

    public VisitOrder Order { get; private set; }

    /// <summary>검색 단추를 누른 수.</summary>
    public int Searches { get; private set; }

    /// <summary>줄 수가 맞아 일찍 끝낸 검색 수.</summary>
    public int Early { get; private set; }

    /// <summary>앞 검색을 다시 쓴 수.</summary>
    public int Reused { get; private set; }

    /// <summary>지금 방식으로 되돌아간 수.</summary>
    public int Redone { get; private set; }

    /// <summary>연 줄 수.</summary>
    public int Rows { get; private set; }

    /// <summary>연 사람(진료) 수.</summary>
    public int People { get; private set; }

    /// <summary>저장된 것을 DB로 보고 일찍 넘어간 수.</summary>
    public int SavedSeen { get; private set; }

    /// <summary>그 환자의 진료일들. 모르거나 빠른 길을 껐으면 null.</summary>
    public IReadOnlyList<string>? DaysOf(string chart) =>
        Fast && days != null && days.TryGetValue(ChartRules.Digits(chart), out var list) ? list : null;

    /// <summary>
    /// 검색 결과로 기다릴 줄 수. 비트 검색은 그 숫자가 든 번호를 모두 보이므로, 다른 환자가 섞이는 번호면 null이다: 그 환자 줄 수가 앞사람의 목록과 우연히 같으면
    /// 옛 목록을 새 목록으로 본다(AC-18307.4). 모르거나 빠른 길을 껐어도 null.
    /// </summary>
    public int? RowsOf(string chart)
    {
        var own = DaysOf(chart);
        return own != null && Found(chart).Count == own.Count ? own.Count : null;
    }

    /// <summary>그 번호로 검색하면 나올 접수 줄들. 다른 환자가 섞이지 않거나, 모르거나, 목록이 날짜 차례가 아니라고 본 뒤면 null.</summary>
    public IReadOnlyList<PeriodRow>? CrowdOf(string chart)
    {
        var own = DaysOf(chart);
        if (own == null || Order == VisitOrder.Off) return null;
        var found = Found(chart);
        return found.Count > own.Count ? found : null;
    }

    /// <summary>아직 맞을 수 있는 목록 차례(AC-18307.1). 한 환자의 목록에서 배운 날짜 차례와 반대인 것은 뺀다.</summary>
    public IReadOnlyList<RowSort> Sorts() => sorts.Where(sort => !Against(sort)).ToList();

    /// <summary>맞지 않는 차례를 묶음 끝까지 지운다.</summary>
    public void DropSorts(Predicate<RowSort> wrong) => sorts.RemoveAll(wrong);

    /// <summary>그 환자의 그날 내원 수. 빠른 길을 껐어도 답하고, 모르면 0이다(AC-18302.4).</summary>
    public int VisitsOn(string chart, string date)
    {
        if (days == null || !days.TryGetValue(ChartRules.Digits(chart), out var list)) return 0;
        var wanted = ChartRules.Digits(date);
        return list.Count(day => string.Equals(ChartRules.Digits(day), wanted, StringComparison.Ordinal));
    }

    /// <summary>차례를 배운다. 한번 배웠거나 껐으면 바꾸지 않는다.</summary>
    public void Learn(VisitOrder order)
    {
        if (Order == VisitOrder.Unknown) Order = order;
    }

    public void StopGuessing() => Order = VisitOrder.Off;

    public void TurnOff()
    {
        Fast = false;
        Order = VisitOrder.Off;
    }

    /// <summary>이 사람을 찾는 데 빠른 길(일찍 끝낸 검색 · 앞 검색 다시 쓰기 · 줄 짐작)을 썼다.</summary>
    public void UsedFast() => used = true;

    /// <summary>빠른 길을 썼는지 읽고 지운다.</summary>
    public bool TakeUsed()
    {
        var was = used;
        used = false;
        return was;
    }

    public void CountSearch(bool early)
    {
        Searches++;
        if (!early) return;
        Early++;
        UsedFast();
    }

    public void CountReuse()
    {
        Reused++;
        UsedFast();
    }

    public void CountRedo() => Redone++;

    public void CountRow() => Rows++;

    public void CountPerson() => People++;

    public void CountSaved() => SavedSeen++;

    /// <summary>진단 기록에 남길 숫자(AC-18305.1).</summary>
    public IReadOnlyDictionary<string, long> Counts(long ms) => new Dictionary<string, long>
    {
        [InputCounts.People] = People,
        [InputCounts.Ms] = ms,
        [InputCounts.Searches] = Searches,
        [InputCounts.Early] = Early,
        [InputCounts.Reused] = Reused,
        [InputCounts.Redone] = Redone,
        [InputCounts.Rows] = Rows,
        [InputCounts.Saved] = SavedSeen,
    };

    private static string DayOf(string at)
    {
        var digits = ChartRules.Digits(at);
        return digits.Length > 8 ? digits.Substring(0, 8) : at;
    }

    private IReadOnlyList<PeriodRow> Found(string chart)
    {
        var digits = ChartRules.Digits(chart);
        return arrivals.Where(row => row.Chart.IndexOf(digits, StringComparison.Ordinal) >= 0).ToList();
    }

    private bool Against(RowSort sort)
    {
        switch (sort)
        {
            case RowSort.TimeNewest:
            case RowSort.DayNewestTimeOldest:
            case RowSort.DayNewest:
                return Order == VisitOrder.OldestFirst;
            case RowSort.TimeOldest:
            case RowSort.DayOldestTimeNewest:
            case RowSort.DayOldest:
                return Order == VisitOrder.NewestFirst;
            default:
                return false;
        }
    }
}
