using System;
using System.Collections.Generic;
using System.Linq;
using Precheck.Core.Claim;

namespace Precheck.Core.Revisit;

/// <summary>고른 후보(차트번호 차례)와 dry 숫자.</summary>
public sealed class RevisitChoice
{
    private readonly IReadOnlyDictionary<string, string> visits;

    public RevisitChoice(IReadOnlyList<string> charts, IReadOnlyDictionary<string, string> visits)
    {
        Charts = charts ?? throw new ArgumentNullException(nameof(charts));
        this.visits = visits ?? throw new ArgumentNullException(nameof(visits));
        Visit = charts.Count(visits.ContainsKey);
    }

    /// <summary>후보 차트번호(숫자 길이 → 글자 차례).</summary>
    public IReadOnlyList<string> Charts { get; }

    public int Picked => Charts.Count;

    /// <summary>기간 안에 온 후보 수.</summary>
    public int Visit { get; }

    public int TagOnly => Picked - Visit;

    public int Batches => RevisitBatch.Batches(Picked);

    public bool IsVisit(string chart) => chart != null && visits.ContainsKey(chart);

    /// <summary>그 차트가 기간 안에 마지막으로 온 날(yyyyMMdd). 기간 안에 오지 않았으면 빈 글.</summary>
    public string PeriodDay(string chart) => chart != null && visits.TryGetValue(chart, out var day) ? day : "";
}

/// <summary>
/// 후보 고르기(spec revisit-sync AC-9711.1, design.md 4-1). 후보 = V ∪ T ∪ X:
/// V = 기간 안 센 접수가 있고 그 PC 기록보다 늦게 온 차트(기록이 없거나 기록의 마지막 내원일 &lt; 기간 안 마지막 날),
/// T = 꼬리표 묶음이 기록과 다른 차트(차례 무시, tags에 있는 차트 + 기록에 꼬리표가 있는 차트),
/// X = 기록이 '못 보냄'이고 오늘 아직 다시 보지 않은 차트(하루 한 번 다시 읽음 — 같은 날 되풀이로 more가 끝나지 않는 것을 막음).
/// </summary>
public static class RevisitPick
{
    public static RevisitChoice Choose(RevisitPayload payload, IReadOnlyDictionary<string, string> visits, RevisitSent sent, DateTime today)
    {
        if (payload == null) throw new ArgumentNullException(nameof(payload));
        if (visits == null) throw new ArgumentNullException(nameof(visits));
        if (sent == null) throw new ArgumentNullException(nameof(sent));
        var day = ClaimText.Day(today.Date);
        var picked = new HashSet<string>(StringComparer.Ordinal);

        foreach (var pair in visits)
        {
            if (!sent.Charts.TryGetValue(pair.Key, out var record) || string.CompareOrdinal(record.Day ?? "", pair.Value) < 0) picked.Add(pair.Key);
        }

        foreach (var chart in payload.Tags.Keys.Concat(sent.Charts.Where(p => p.Value.Tags != null && p.Value.Tags.Count > 0).Select(p => p.Key)))
        {
            if (picked.Contains(chart)) continue;
            var before = sent.Charts.TryGetValue(chart, out var record) ? record.Tags : null;
            if (!SameTags(payload.NamesOf(chart), before)) picked.Add(chart);
        }

        foreach (var pair in sent.Charts)
        {
            if (!pair.Value.Ok && string.CompareOrdinal(pair.Value.Sent ?? "", day) < 0) picked.Add(pair.Key);
        }

        var charts = picked.ToList();
        charts.Sort(CompareCharts);
        return new RevisitChoice(charts, visits);
    }

    /// <summary>꼬리표 묶음이 같은가(차례 무시, null은 빈 묶음).</summary>
    public static bool SameTags(IReadOnlyCollection<string>? a, IReadOnlyCollection<string>? b)
    {
        var left = new HashSet<string>(a ?? (IReadOnlyCollection<string>)new string[0], StringComparer.Ordinal);
        var right = new HashSet<string>(b ?? (IReadOnlyCollection<string>)new string[0], StringComparer.Ordinal);
        return left.SetEquals(right);
    }

    /// <summary>차트번호 차례: 길이가 짧은 것 먼저, 같은 길이는 글자(서수) 차례.</summary>
    public static int CompareCharts(string? a, string? b)
    {
        var x = a ?? "";
        var y = b ?? "";
        var byLength = x.Length.CompareTo(y.Length);
        return byLength != 0 ? byLength : string.CompareOrdinal(x, y);
    }
}
