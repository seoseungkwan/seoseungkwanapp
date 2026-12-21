using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace ErpAuto.Uis;

// 웹 src/lib/erp/settings.ts readUisSettings · uisProblems(etcProblems) · cleanCode · text.ts oneLine 그대로 (spec erp-auto AC-17002.3 · AC-17015.4)

/** 의사랑 코드 설정. 묶음 차례 = 웹 UIS_COUNT_KEYS · UIS_SALES_KEYS 차례, 빈 묶음은 칸이 없다 */
public sealed class UisErpSettings
{
    public UisErpSettings(IReadOnlyDictionary<string, List<string>> counts, IReadOnlyDictionary<string, List<string>> sales, IReadOnlyDictionary<string, string> etcNames,
        IReadOnlyList<RxRule>? rules = null)
    {
        Counts = counts;
        Sales = sales;
        EtcNames = etcNames;
        Rules = rules ?? Array.Empty<RxRule>();
    }

    public IReadOnlyDictionary<string, List<string>> Counts { get; }
    public IReadOnlyDictionary<string, List<string>> Sales { get; }
    /** etc1 ~ etc4 */
    public IReadOnlyDictionary<string, string> EtcNames { get; }
    /** 같이 있으면 세지 않을 처방(AC-17024.3). 줄 차례(UisSettings.RuleKeys) → 넣은 차례. 웹에는 없다 */
    public IReadOnlyList<RxRule> Rules { get; }

    public JsonObject ToJson()
    {
        static JsonObject Groups(IReadOnlyDictionary<string, List<string>> groups, IEnumerable<string> keys)
        {
            var o = new JsonObject();
            foreach (var key in keys)
                if (groups.TryGetValue(key, out var codes)) o[key] = new JsonArray(codes.Select(c => (JsonNode)JsonValue.Create(c)!).ToArray());
            return o;
        }
        var names = new JsonObject();
        foreach (var key in UisSettings.EtcKeys) names[key] = EtcNames[key];
        var o = new JsonObject
        {
            ["v"] = 1,
            ["counts"] = Groups(Counts, UisSettings.CountKeys),
            ["sales"] = Groups(Sales, UisSettings.SalesKeys),
            ["etcNames"] = names,
        };
        if (Rules.Count == 0) return o;
        var excludes = new JsonObject();
        foreach (var group in Rules.GroupBy(r => r.Key))
            excludes[group.Key] = new JsonArray(group.Select(r => (JsonNode)new JsonObject
            {
                ["code"] = r.Code,
                ["with"] = new JsonArray(r.With.Select(c => (JsonNode)JsonValue.Create(c)!).ToArray()),
                ["all"] = r.All,
            }).ToArray());
        o["excludes"] = excludes;
        return o;
    }
}

/** [저장] 전에 알리는 것 하나: 어느 줄(etc1 ~ etc4)의 무엇 */
public sealed class SettingProblem
{
    public SettingProblem(string row, string text)
    {
        Row = row;
        Text = text;
    }

    public string Row { get; }
    public string Text { get; }
}

public static class UisSettings
{
    public static readonly string[] CountKeys = { "carm", "sono", "arthro", "manual", "eswt", "manualConsult", "lipus", "nail", "ct", "surgery", "eswtStd", "eswtRadial", "ptVisit" };
    public static readonly string[] SalesKeys = { "carm", "sono", "arthro", "manual", "eswt", "pt", "etc1", "etc2", "etc3", "etc4" };
    public static readonly string[] EtcKeys = { "etc1", "etc2", "etc3", "etc4" };
    /** 규칙을 둘 수 있는 17줄: 건수 · 매출 줄 모두에서 물리치료내원만 뺌(비트용 EXCLUDE_KEYS와 같음, AC-17024.1) */
    public static readonly string[] RuleKeys = CountKeys.Concat(SalesKeys).Distinct().Where(k => k != "ptVisit").ToArray();
    public const int MaxRules = 20;
    public const int MaxWith = 5;

    public const int MaxCodes = 20;
    public const int MaxEtcName = 20;
    private const int MaxCodeLength = 20;

    private static readonly Regex CodePattern = new Regex(@"^\S(?: ?\S)*\z", RegexOptions.CultureInvariant);
    private static readonly Regex Spaces2 = new Regex(" {2,}", RegexOptions.CultureInvariant);
    private static readonly Regex OneLineSpaces = new Regex(@"[\s\u0000-\u001f\u007f-\u009f]+", RegexOptions.CultureInvariant);
    private static readonly Regex HighEnd = new Regex(@"[\ud800-\udbff]\z", RegexOptions.CultureInvariant);

    /** 업무일지 2 치료별 건수 · 치료별 매출의 고정 줄 이름(웹 ETC_CLASH_ROWS) */
    private static readonly string[] FixedRows = { "씨암(주사)", "SONO(주사)", "관절조영", "도수", "충격파", "씨암", "SONO", "물리치료" };

    internal static readonly IReadOnlyDictionary<string, string> GroupNames = new Dictionary<string, string>
    {
        ["carm"] = "씨암", ["sono"] = "SONO", ["arthro"] = "관절조영", ["manual"] = "도수", ["eswt"] = "충격파", ["pt"] = "물리치료",
        ["etc1"] = "기타1", ["etc2"] = "기타2", ["etc3"] = "기타3", ["etc4"] = "기타4", ["manualConsult"] = "도수상담", ["lipus"] = "리푸스",
        ["nail"] = "손발톱케어", ["ct"] = "CT", ["surgery"] = "수술", ["eswtStd"] = "ESWT Standard", ["eswtRadial"] = "ESWT Radial",
        ["injection"] = "주사", ["ptVisit"] = "물리치료내원",
    };

    public static UisErpSettings Empty() =>
        new UisErpSettings(new Dictionary<string, List<string>>(), new Dictionary<string, List<string>>(), EtcKeys.ToDictionary(k => k, _ => ""));

    /** 웹 readUisSettings: 모양이 아니면 처음 값, 모르는 칸 · 틀린 코드 글자 · 겹친 코드는 버린다 */
    public static UisErpSettings Read(JsonElement raw)
    {
        if (raw.ValueKind != JsonValueKind.Object || !raw.TryGetProperty("v", out var v) || v.ValueKind != JsonValueKind.Number || v.GetDouble() != 1) return Empty();
        var counts = Groups(Prop(raw, "counts"), CountKeys);
        var sales = Groups(Prop(raw, "sales"), SalesKeys);
        return new UisErpSettings(counts, sales, Names(Prop(raw, "etcNames")), RulesOf(Prop(raw, "excludes"), counts, sales));
    }

    /** 맞춘 글자(AC-17004.7): 의사랑이 엑셀에 끊어 적은 빈칸을 모두 빼고 대문자로. 같은 코드인지는 늘 이것으로 본다 */
    public static string CodeKey(string? code) => code == null ? "" : AnySpace.Replace(code, "").ToUpperInvariant();

    private static readonly Regex AnySpace = new Regex(@"\s+", RegexOptions.CultureInvariant);

    /** 그 줄에 고른 코드(건수 → 매출 차례, 맞춘 글자가 같으면 앞엣것 하나) */
    public static IReadOnlyList<string> Picked(UisErpSettings s, string key) => Picked(s.Counts, s.Sales, key);

    private static List<string> Picked(IReadOnlyDictionary<string, List<string>> counts, IReadOnlyDictionary<string, List<string>> sales, string key) =>
        new[] { counts, sales }.SelectMany(g => g.TryGetValue(key, out var codes) ? codes : new List<string>()).GroupBy(CodeKey).Select(g => g.First()).ToList();

    /** 규칙 다듬기(AC-17024.3) */
    private static List<RxRule> RulesOf(JsonElement? raw, Dictionary<string, List<string>> counts, Dictionary<string, List<string>> sales)
    {
        var output = new List<RxRule>();
        if (!raw.HasValue) return output;
        foreach (var key in RuleKeys)
        {
            if (!raw.Value.TryGetProperty(key, out var list) || list.ValueKind != JsonValueKind.Array) continue;
            var picked = new HashSet<string>(Picked(counts, sales, key).Select(CodeKey), StringComparer.Ordinal);
            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (var item in list.EnumerateArray())
            {
                if (seen.Count >= MaxRules) break;
                if (item.ValueKind != JsonValueKind.Object) continue;
                var code = item.TryGetProperty("code", out var c) && c.ValueKind == JsonValueKind.String ? CleanCode(c.GetString() ?? "") : null;
                if (code == null || !picked.Contains(CodeKey(code)) || !item.TryGetProperty("with", out var w)) continue;
                var with = CleanList(w, int.MaxValue).GroupBy(CodeKey).Select(g => g.First()).Where(x => CodeKey(x) != CodeKey(code)).Take(MaxWith).ToList();
                var rule = new RxRule(key, code, with, item.TryGetProperty("all", out var all) && all.ValueKind == JsonValueKind.True);
                if (with.Count > 0 && seen.Add(rule.Id)) output.Add(rule);
            }
        }
        return output;
    }

    /** 코드 글자(가운데 빈칸은 하나까지, 20자까지). 쓸 수 없으면 null */
    public static string? CleanCode(string text)
    {
        var code = Spaces2.Replace(text.Trim(), " ");
        return code.Length <= MaxCodeLength && CodePattern.IsMatch(code) ? code : null;
    }

    public static string CleanEtcName(string text) => OneLine(text, MaxEtcName);

    /** 웹 text.ts oneLine */
    internal static string OneLine(string text, int max)
    {
        var tidy = OneLineSpaces.Replace(text, " ").Trim();
        var cut = tidy.Length > max ? tidy.Substring(0, max) : tidy;
        return HighEnd.Replace(cut, "").Trim();
    }

    /** 웹 uisProblems = etcProblems(etcNames, sales) */
    public static IReadOnlyList<SettingProblem> Problems(UisErpSettings s) => EtcProblems(s.EtcNames, s.Sales);

    /** 기타 줄마다 하나씩: 코드를 골랐는데 이름이 빔 → 고정 줄 이름과 같음 → 다른 기타 줄과 같음 */
    public static IReadOnlyList<SettingProblem> EtcProblems(IReadOnlyDictionary<string, string> names, IReadOnlyDictionary<string, List<string>> codes)
    {
        var fixedNames = new HashSet<string>(FixedRows.Select(NameKey), StringComparer.Ordinal);
        var problems = new List<SettingProblem>();
        foreach (var key in EtcKeys)
        {
            var name = CleanEtcName(names[key]);
            var row = GroupNames[key];
            if (name.Length == 0)
            {
                if (codes.TryGetValue(key, out var picked) && picked.Count > 0)
                    problems.Add(new SettingProblem(key, $"{row}에 코드를 골랐는데 ERP 줄 이름이 비어 있어요. 업무일지 2 줄 이름과 똑같이 넣어 주세요."));
                continue;
            }
            if (fixedNames.Contains(NameKey(name)))
            {
                problems.Add(new SettingProblem(key, $"{row} 줄 이름 ‘{name}’{Josa.Of(name, "은/는")} 업무일지 2에 이미 있는 줄 이름이에요. 다른 이름을 넣어 주세요."));
                continue;
            }
            var twins = EtcKeys.Where(other => NameKey(names[other]) == NameKey(name)).ToList();
            if (twins.Count < 2) continue;
            var first = CleanEtcName(names[twins[0]]);
            var rows = string.Join(" · ", twins.Select(other => GroupNames[other]));
            problems.Add(new SettingProblem(key, $"{rows} 줄 이름이 ‘{first}’{Josa.Of(first, "로/으로")} 같아요. 서로 다르게 넣어 주세요."));
        }
        return problems;
    }

    private static string NameKey(string name) => CleanEtcName(name).ToLowerInvariant();

    private static JsonElement? Prop(JsonElement o, string name) =>
        o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.Object ? p : (JsonElement?)null;

    private static Dictionary<string, List<string>> Groups(JsonElement? raw, IEnumerable<string> keys)
    {
        var groups = new Dictionary<string, List<string>>();
        foreach (var key in keys)
        {
            var codes = raw.HasValue && raw.Value.TryGetProperty(key, out var list) ? CleanList(list, MaxCodes) : new List<string>();
            if (codes.Count > 0) groups[key] = codes;
        }
        return groups;
    }

    private static List<string> CleanList(JsonElement raw, int max)
    {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var output = new List<string>();
        if (raw.ValueKind != JsonValueKind.Array) return output;
        foreach (var item in raw.EnumerateArray())
        {
            var text = item.ValueKind == JsonValueKind.String ? CleanCode(item.GetString() ?? "") : null;
            if (text == null || seen.Contains(text.ToUpperInvariant()) || output.Count >= max) continue;
            seen.Add(text.ToUpperInvariant());
            output.Add(text);
        }
        return output;
    }

    private static Dictionary<string, string> Names(JsonElement? raw)
    {
        var names = EtcKeys.ToDictionary(k => k, _ => "");
        foreach (var key in EtcKeys)
            if (raw.HasValue && raw.Value.TryGetProperty(key, out var name) && name.ValueKind == JsonValueKind.String) names[key] = CleanEtcName(name.GetString() ?? "");
        return names;
    }
}

/** 웹 src/lib/calendar/josa.ts 그대로 */
internal static class Josa
{
    public static string Of(string word, string pair)
    {
        var f = FinalOf(word);
        bool has = f != 'n';
        switch (pair)
        {
            case "이/가": return has ? "이" : "가";
            case "을/를": return has ? "을" : "를";
            case "은/는": return has ? "은" : "는";
            case "와/과": return has ? "과" : "와";
            default: return f == 'o' ? "으로" : "로";
        }
    }

    /** n = 받침 없음 · r = ㄹ · o = 그 밖 */
    private static char FinalOf(string word)
    {
        var text = word.TrimEnd();
        if (text.Length == 0) return 'n';
        char last = text[text.Length - 1];
        if (char.IsLowSurrogate(last)) return 'n';
        switch (last)
        {
            case '0': case '3': case '6': return 'o';
            case '1': case '7': case '8': return 'r';
            case '2': case '4': case '5': case '9': return 'n';
        }
        if (last < '\uac00' || last > '\ud7a3') return 'n';
        int jong = (last - 0xac00) % 28;
        return jong == 0 ? 'n' : jong == 8 ? 'r' : 'o';
    }
}
