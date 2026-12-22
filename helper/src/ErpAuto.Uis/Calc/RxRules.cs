using System;
using System.Collections.Generic;
using System.Linq;

namespace ErpAuto.Uis;

/** 규칙 하나(AC-17024.3): 이 처방은 같이 있을 처방(하나라도 · All이면 모두)이 한 진료에 있으면 이 줄에 세지 않는다 */
public sealed class RxRule
{
    public RxRule(string key, string code, IReadOnlyList<string> with, bool all)
    {
        Key = key; Code = code; With = with; All = all;
    }

    /** 줄(carm …) */
    public string Key { get; }
    public string Code { get; }
    public IReadOnlyList<string> With { get; }
    public bool All { get; }

    /** 같은 규칙인지 볼 글자: 코드는 맞춘 글자, 같이 있을 처방의 차례는 무시 */
    public string Id => $"{Key}|{UisSettings.CodeKey(Code)}|{All && With.Count > 1}|{string.Join("|", With.Select(UisSettings.CodeKey).OrderBy(c => c, StringComparer.Ordinal))}";
}

/** 줄 · 코드마다 뺄 수. Qty가 null이면 못 알아냄(AC-17024.10) */
public sealed class RxExcluded
{
    public RxExcluded(string key, string code, double? qty)
    {
        Key = key; Code = code; Qty = qty;
    }

    public string Key { get; }
    public string Code { get; }
    public double? Qty { get; }
}

/**
 * 같이 있으면 세지 않을 처방(AC-17024.5 · 17024.8). 그날 표의 줄(RxRead.Lines)과 볼 줄마다의 차트번호별 총투여량으로 뺄 수만 낸다.
 * 하루 검색이라 차트번호가 같으면 한 진료다. 차트번호는 이 셈이 끝나면 버린다
 */
public static class RxRules
{
    /** 설정이 만들 수 있는 규칙인가(AC-17024.4): 규칙을 두는 줄 · 다듬은 코드 글자 */
    public static bool Valid(string key, string code, IReadOnlyList<string> with) =>
        UisSettings.RuleKeys.Contains(key) && with.Concat(new[] { code }).All(c => UisSettings.CleanCode(c) == c);

    /** 그 코드의 줄 번호들(빈칸 · 대소문자 무시). 없으면 빈 목록 */
    internal static List<int> LinesOf(IReadOnlyList<RxRow> lines, string code)
    {
        var key = UisSettings.CodeKey(code);
        return Enumerable.Range(0, lines.Count).Where(i => UisSettings.CodeKey(lines[i].Code) == key).ToList();
    }

    /** 걸릴 수 있는 규칙인가: 이 처방의 총투여량이 있고, 같이 있을 처방이 그날 표에 있음(All이면 모두) */
    private static bool Live(IReadOnlyList<RxRow> lines, RxRule rule)
    {
        var own = LinesOf(lines, rule.Code);
        if (own.Count == 0 || own.All(i => lines[i].Qty == 0d)) return false;
        var there = rule.With.Select(w => LinesOf(lines, w).Count > 0);
        return rule.All ? there.All(x => x) : there.Any(x => x);
    }

    /** 환자 줄 표를 볼 줄 번호(위에서 아래로, 한 번씩) */
    public static IReadOnlyList<int> Needed(IReadOnlyList<RxRow> lines, IReadOnlyList<RxRule> rules) =>
        rules.Where(r => Live(lines, r)).SelectMany(r => new[] { r.Code }.Concat(r.With)).SelectMany(c => LinesOf(lines, c)).Distinct().OrderBy(i => i).ToList();

    /** 그 줄들의 차트번호마다 총투여량. 못 읽은 줄이 하나라도 있으면 null */
    internal static Dictionary<long, double>? ChartsOf(IEnumerable<int> at, IReadOnlyDictionary<int, IReadOnlyDictionary<long, double>?> slips)
    {
        var sum = new Dictionary<long, double>();
        foreach (var i in at)
        {
            if (!slips.TryGetValue(i, out var slip) || slip == null) return null;
            foreach (var p in slip) sum[p.Key] = Calc.AddQty(sum.TryGetValue(p.Key, out var q) ? q : 0, p.Value);
        }
        return sum;
    }

    /** 이 분들 가운데 규칙(모두 한 줄 · 한 코드의 것)에 걸린 분. 같이 있을 처방을 못 읽었으면 null */
    internal static HashSet<long>? Hits(IReadOnlyList<RxRow> lines, IEnumerable<RxRule> group, IReadOnlyDictionary<int, IReadOnlyDictionary<long, double>?> slips, IReadOnlyCollection<long> charts)
    {
        var hit = new HashSet<long>();
        foreach (var rule in group.Where(r => Live(lines, r)))
        {
            var withs = rule.With.Select(w => LinesOf(lines, w)).Where(at => at.Count > 0).Select(at => ChartsOf(at, slips)).ToList();
            if (withs.Any(w => w == null)) return null;
            hit.UnionWith(charts.Where(chart => rule.All ? withs.All(w => w!.ContainsKey(chart)) : withs.Any(w => w!.ContainsKey(chart))));
        }
        return hit;
    }

    /** 줄 · 코드마다 뺄 수. slips에 없거나 null인 줄이 필요했으면 못 알아냄 */
    public static IReadOnlyList<RxExcluded> Count(IReadOnlyList<RxRow> lines, IReadOnlyList<RxRule> rules, IReadOnlyDictionary<int, IReadOnlyDictionary<long, double>?> slips)
    {
        double? Of(IReadOnlyList<RxRule> group)
        {
            if (!group.Any(r => Live(lines, r))) return 0;
            var own = ChartsOf(LinesOf(lines, group[0].Code), slips);
            return own == null ? null : Hits(lines, group, slips, own.Keys)?.Aggregate(0d, (n, chart) => Calc.AddQty(n, own[chart]));
        }
        return rules.GroupBy(r => (r.Key, Code: UisSettings.CodeKey(r.Code))).Select(g => new RxExcluded(g.Key.Key, g.Key.Code, Of(g.ToList()))).ToList();
    }
}

/** 기간별처방통계 아래 표 하나(REQ-17024). Charts = 차트번호마다의 총투여량(오른쪽 표만, 일꾼 안에서만) */
public sealed class RxSlip
{
    private readonly HashSet<string> days;
    private readonly bool ok;

    internal RxSlip(string name, double sum, HashSet<string> days, bool ok, IReadOnlyDictionary<long, double>? charts)
    {
        Name = name; Sum = sum; Charts = charts;
        this.days = days;
        this.ok = ok;
    }

    public static RxSlip? Read(byte[] bytes, bool patients) => UisErpRead.ReadSlip(bytes, patients);

    /** 표 위쪽 [처방] 이름(빈칸 뺌) */
    public string Name { get; }
    /** 총투여량 합(합계 줄 뺌) */
    public double Sum { get; }
    public IReadOnlyDictionary<long, double>? Charts { get; }

    /** 못 읽은 줄이 없고 내원일이 모두 그날 */
    public bool Clean(string date) => Clean(date, date);

    /** 못 읽은 줄이 없고 내원일이 모두 그 기간 안(spec uis-helper REQ-18104) */
    public bool Clean(string from, string to) => ok && days.All(d => string.CompareOrdinal(d, from) >= 0 && string.CompareOrdinal(d, to) <= 0);
}
