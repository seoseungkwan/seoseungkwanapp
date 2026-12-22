using System;
using System.Collections.Generic;
using System.Linq;

namespace ErpAuto.Uis;

/** 치료별 신환을 셀 줄 하나(AC-17025.2): 줄(carm …)과 그 줄의 코드 */
public sealed class RxGroup
{
    public RxGroup(string key, IReadOnlyList<string> codes)
    {
        Key = key; Codes = codes;
    }

    public string Key { get; }
    public IReadOnlyList<string> Codes { get; }
}

/** 줄마다 그 처방을 받은 서로 다른 분: 신환 · 신환이 아닌 모두. 둘 다 null이면 못 알아냄(AC-17025.6) */
public sealed class RxTreat
{
    public RxTreat(string key, long? fresh, long? rest)
    {
        Key = key; Fresh = fresh; Rest = rest;
    }

    public string Key { get; }
    public long? Fresh { get; }
    public long? Rest { get; }
}

/** 신환주사(AC-17025.5): 씨암 · SONO 코드를 받은 신환 수와 그분들의 총투여량. 둘 다 null이면 못 알아냄 */
public sealed class RxInjection
{
    public RxInjection(long? fresh, double? qty)
    {
        Fresh = fresh; Qty = qty;
    }

    public long? Fresh { get; }
    public double? Qty { get; }
}

/**
 * 치료별 신환 · 재진과 신환주사(REQ-17025). 그날 표의 줄(RxRead.Lines)과 볼 줄마다의 차트번호별 총투여량, 내원일별환자현황의 신규 표시로 줄마다 수만 낸다.
 * 하루 검색이라 차트번호가 같으면 한 분이다. 차트번호는 이 셈이 끝나면 버린다
 */
public static class RxTreats
{
    /** 건수로 셀 코드로 세는 다섯 줄 */
    internal static readonly string[] CountKeys = { "carm", "sono", "arthro", "manual", "eswt" };
    /** 신환주사로 보는 줄(AC-17025.5) */
    internal static readonly string[] ShotKeys = { "carm", "sono" };
    private static readonly string[] Keys = CountKeys.Concat(UisSettings.EtcKeys).ToArray();

    /** 그 줄에서 셀 코드: 다섯 줄은 건수 코드, 기타 줄은 ERP 줄 이름이 있을 때 매출 코드(AC-17025.1). 세지 않는 줄이면 빈 목록 */
    private static List<string> CodesOf(UisErpSettings s, string key)
    {
        var groups = CountKeys.Contains(key) ? s.Counts : Calc.Squeeze(s.EtcNames[key]).Length > 0 ? s.Sales : null;
        return groups != null && groups.TryGetValue(key, out var codes)
            ? codes.GroupBy(UisSettings.CodeKey, StringComparer.Ordinal).Select(g => g.First()).ToList()
            : new List<string>();
    }

    internal static bool Picked(UisErpSettings s, string key) => CodesOf(s, key).Count > 0;

    /** 코드 설정에서 셀 줄 */
    public static IReadOnlyList<RxGroup> Of(UisErpSettings s) => Keys.Where(k => Picked(s, k)).Select(k => new RxGroup(k, CodesOf(s, k))).ToList();

    /** 환자 줄을 볼 코드 수(셀 줄 + 규칙, 같은 코드는 하나). 남은 분 셈에만 쓴다 */
    public static int LineCodes(UisErpSettings s) =>
        Of(s).SelectMany(g => g.Codes).Concat(s.Rules.SelectMany(r => r.With.Concat(new[] { r.Code }))).Select(UisSettings.CodeKey).Distinct(StringComparer.Ordinal).Count();

    /** 설정이 만들 수 있는 줄인가(AC-17025.2): 줄 이름 아홉, 줄마다 하나, 다듬은 코드 1 ~ 20개 */
    public static bool Valid(IReadOnlyList<RxGroup> groups) =>
        groups.Select(g => g.Key).Distinct().Count() == groups.Count
        && groups.All(g => Keys.Contains(g.Key) && g.Codes.Count >= 1 && g.Codes.Count <= UisSettings.MaxCodes && g.Codes.All(c => UisSettings.CleanCode(c) == c));

    /** 그 코드의 줄 가운데 총투여량이 0이 아닌 것(못 읽은 줄은 넣음) */
    private static List<int> Used(IReadOnlyList<RxRow> lines, string code) => RxRules.LinesOf(lines, code).Where(i => lines[i].Qty != 0d).ToList();

    private static List<RxRule> RulesOf(IReadOnlyList<RxRule> rules, string key, string code) =>
        rules.Where(r => r.Key == key && UisSettings.CodeKey(r.Code) == UisSettings.CodeKey(code)).ToList();

    /** 환자 줄 표를 볼 줄 번호(위에서 아래로, 한 번씩, AC-17025.3) */
    public static IReadOnlyList<int> Needed(IReadOnlyList<RxRow> lines, IReadOnlyList<RxGroup> groups, IReadOnlyList<RxRule> rules) =>
        groups.SelectMany(g => g.Codes.SelectMany(c => Used(lines, c).Concat(RxRules.Needed(lines, RulesOf(rules, g.Key, c))))).Distinct().OrderBy(i => i).ToList();

    /** 줄마다 신환 · 재진과 신환주사. visits = 내원일별환자현황의 차트번호 → 신규인가(못 받았으면 null) */
    public static (IReadOnlyList<RxTreat> Treats, RxInjection? Injection) Count(IReadOnlyList<RxRow> lines, IReadOnlyList<RxGroup> groups, IReadOnlyList<RxRule> rules,
        IReadOnlyDictionary<int, IReadOnlyDictionary<long, double>?> slips, IReadOnlyDictionary<long, bool>? visits)
    {
        // 그 줄에서 세는 코드 → 받은 분마다의 총투여량(0보다 큰 분만, 규칙에 걸린 분은 뺌). 하나라도 모르면 null
        Dictionary<string, Dictionary<long, double>>? Taken(RxGroup g)
        {
            var taken = new Dictionary<string, Dictionary<long, double>>(StringComparer.Ordinal);
            foreach (var code in g.Codes)
            {
                var at = Used(lines, code);
                if (at.Count == 0) continue;
                var own = RxRules.ChartsOf(at, slips);
                var hit = own == null ? null : RxRules.Hits(lines, RulesOf(rules, g.Key, code), slips, own.Keys);
                if (hit == null) return null;
                taken[UisSettings.CodeKey(code)] = own!.Where(p => p.Value > 0 && !hit.Contains(p.Key)).ToDictionary(p => p.Key, p => p.Value);
            }
            return taken;
        }
        // 신규인지 모르는 분이 하나라도 있으면 못 알아냄(AC-17025.6)
        bool Known(IEnumerable<long> charts) => charts.All(c => visits != null && visits.ContainsKey(c));

        var by = groups.ToDictionary(g => g.Key, Taken);
        var treats = groups.Select(g =>
        {
            var people = by[g.Key]?.Values.SelectMany(p => p.Keys).Distinct().ToList();
            if (people == null || !Known(people)) return new RxTreat(g.Key, null, null);
            var fresh = people.Count(c => visits![c]);
            return new RxTreat(g.Key, fresh, people.Count - fresh);
        }).ToList();

        var shots = groups.Where(g => ShotKeys.Contains(g.Key)).Select(g => by[g.Key]).ToList();
        if (shots.Count == 0) return (treats, null);
        if (shots.Any(s => s == null) || !Known(shots.SelectMany(s => s!.Values).SelectMany(p => p.Keys))) return (treats, new RxInjection(null, null));
        // 두 줄에 다 고른 코드는 한 번만
        var mine = shots.SelectMany(s => s!.SelectMany(c => c.Value.Select(p => (Code: c.Key, Chart: p.Key, Qty: p.Value)))).Distinct().Where(x => visits![x.Chart]).ToList();
        return (treats, new RxInjection(mine.Select(x => x.Chart).Distinct().Count(), mine.Aggregate(0d, (n, x) => Calc.AddQty(n, x.Qty))));
    }
}
