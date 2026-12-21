using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using ErpAuto.Core.Contracts;
using ErpAuto.Uis;

namespace ErpAuto.Tray.Run;

/// <summary>하루 코드 줄(코드 · 이름 · 총투여량 · 총액 — 총액은 묶는 차례에만 씀)</summary>
public sealed class DayCode
{
    public DayCode(string code, string name, double qty, long amount)
    {
        Code = code;
        Name = name;
        Qty = qty;
        Amount = amount;
    }

    public string Code { get; }
    public string Name { get; }
    public double Qty { get; }
    public long Amount { get; }
}

/// <summary>
/// codes.json(AC-17015.2): `{ v: 1, at, days: { "yyyy-MM-dd": [{ code, name, qty, amount }] }, rows: [{ code, name, qty }] }`.
/// `all: { at, year, rows }` = 전부 가져오기 · 엑셀에서 불러온 코드(30일이 지나도 남음, AC-17015.10).
/// 날짜마다 그날 처방 코드 줄을 두고 최근 30일 것을 웹 uisCodes(UisCodes.Of)와 같이 묶어 rows(2,000줄까지)에 둔다. 환자 값은 없다
/// </summary>
public static class CodesFile
{
    public const string FileName = "codes.json";
    public const int Days = 30;
    /// <summary>[엑셀에서 불러오기]로 읽는 가장 큰 파일(읽기 코드의 한도와 같음)</summary>
    public const int MaxBytes = 50 * 1024 * 1024;

    private static SortedDictionary<string, List<DayCode>> ReadDays(string? json)
    {
        var days = new SortedDictionary<string, List<DayCode>>(StringComparer.Ordinal);
        if (string.IsNullOrEmpty(json)) return days;
        try
        {
            using var doc = JsonDocument.Parse(json!);
            if (!doc.RootElement.TryGetProperty("days", out var d) || d.ValueKind != JsonValueKind.Object) return days;
            foreach (var p in d.EnumerateObject())
            {
                if (!Ymd.IsValid(p.Name) || p.Value.ValueKind != JsonValueKind.Array) continue;
                var list = new List<DayCode>();
                foreach (var r in p.Value.EnumerateArray())
                {
                    if (r.ValueKind != JsonValueKind.Object) continue;
                    var code = r.TryGetProperty("code", out var c) && c.ValueKind == JsonValueKind.String ? c.GetString() : null;
                    if (string.IsNullOrEmpty(code)) continue;
                    var name = r.TryGetProperty("name", out var n) && n.ValueKind == JsonValueKind.String ? n.GetString() ?? "" : "";
                    var qty = r.TryGetProperty("qty", out var q) && q.ValueKind == JsonValueKind.Number ? q.GetDouble() : 0;
                    var amount = r.TryGetProperty("amount", out var a) && a.ValueKind == JsonValueKind.Number && a.TryGetInt64(out var av) ? av : 0;
                    list.Add(new DayCode(code!, name, qty, amount));
                }
                days[p.Name] = list;
            }
        }
        catch (JsonException) { }
        return days;
    }

    private static void Prune(SortedDictionary<string, List<DayCode>> days, string today)
    {
        var oldest = Ymd.AddDays(today, -Days);
        foreach (var day in days.Keys.Where(d => Ymd.Compare(d, oldest) < 0).ToList()) days.Remove(day);
    }

    private static List<UisCodeRow> GroupDays(SortedDictionary<string, List<DayCode>> days) =>
        UisCodes.Of(days.Select(p => (ErpUisRead)new RxRead(p.Key, p.Value.Select(c => new RxLine(c.Code, c.Name, c.Qty, c.Amount)).ToList(), null, Array.Empty<string>())));

    /// <summary>그날 줄을 넣고(바꾸고) 30일 넘은 날을 뺀 새 글</summary>
    public static string Put(string? json, string day, IEnumerable<DayCode> rows, string today)
    {
        var days = ReadDays(json);
        days[day] = rows.ToList();
        Prune(days, today);
        var daysNode = new JsonObject();
        foreach (var p in days)
        {
            daysNode[p.Key] = new JsonArray(p.Value.Select(c => (JsonNode)new JsonObject
            {
                ["code"] = c.Code,
                ["name"] = c.Name,
                ["qty"] = c.Qty,
                ["amount"] = c.Amount,
            }).ToArray());
        }
        var grouped = GroupDays(days);
        var root = new JsonObject
        {
            ["v"] = 1,
            ["at"] = days.Count == 0 ? null : days.Keys.Last(),
            ["days"] = daysNode,
            ["rows"] = new JsonArray(grouped.Select(r => (JsonNode)new JsonObject { ["code"] = r.Code, ["name"] = r.Name ?? "", ["qty"] = r.Qty }).ToArray()),
        };
        if (ReadAll(json) is AllCodes all) root["all"] = all.ToNode();
        return root.ToJsonString();
    }

    /// <summary>전부 가져오기 · 엑셀로 받은 코드: 받은 날 · 1년을 다 받았나 · 줄</summary>
    private sealed class AllCodes
    {
        public AllCodes(string at, bool year, List<CodeRow> rows)
        {
            At = at;
            Year = year;
            Rows = rows;
        }

        public string At { get; }
        public bool Year { get; }
        public List<CodeRow> Rows { get; }

        public JsonObject ToNode() => new JsonObject
        {
            ["at"] = At,
            ["year"] = Year,
            ["rows"] = new JsonArray(Rows.Select(r => (JsonNode)new JsonObject { ["code"] = r.Code, ["name"] = r.Name, ["qty"] = r.Qty }).ToArray()),
        };
    }

    private static AllCodes? ReadAll(string? json)
    {
        if (string.IsNullOrEmpty(json)) return null;
        try
        {
            using var doc = JsonDocument.Parse(json!);
            if (doc.RootElement.ValueKind != JsonValueKind.Object || !doc.RootElement.TryGetProperty("all", out var all) || all.ValueKind != JsonValueKind.Object) return null;
            var at = all.TryGetProperty("at", out var a) && a.ValueKind == JsonValueKind.String ? a.GetString() : null;
            if (!Ymd.IsValid(at) || !all.TryGetProperty("rows", out var rows) || rows.ValueKind != JsonValueKind.Array) return null;
            var list = new List<CodeRow>();
            foreach (var r in rows.EnumerateArray())
            {
                if (r.ValueKind != JsonValueKind.Object) continue;
                var code = r.TryGetProperty("code", out var c) && c.ValueKind == JsonValueKind.String ? c.GetString() : null;
                if (string.IsNullOrEmpty(code)) continue;
                list.Add(new CodeRow
                {
                    Code = code!,
                    Name = r.TryGetProperty("name", out var n) && n.ValueKind == JsonValueKind.String ? n.GetString() ?? "" : "",
                    Qty = r.TryGetProperty("qty", out var q) && q.ValueKind == JsonValueKind.Number ? q.GetDouble() : 0,
                });
            }
            return new AllCodes(at!, all.TryGetProperty("year", out var y) && y.ValueKind == JsonValueKind.True, list);
        }
        catch (JsonException) { return null; }
    }

    /// <summary>
    /// 전부 가져오기 · 엑셀로 받은 코드를 합친 새 글(AC-17015.10): 새로 받은 것이 앞(이름 · 양은 새것), 전에 있던 나머지가 뒤. 없어지는 코드는 없다.
    /// 날마다 받은 줄은 그대로 둔다. added = 코드 고르기에 새로 보이는 수
    /// </summary>
    public static string PutAll(string? json, IEnumerable<CodeRow> rows, bool year, string today, out int added)
    {
        var before = Group(json, today, out _).Count;
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var merged = new List<CodeRow>();
        foreach (var r in rows.Concat(ReadAll(json)?.Rows ?? new List<CodeRow>()))
        {
            if (r.Code.Length > 0 && seen.Add(r.Code)) merged.Add(r);
        }
        JsonObject root;
        try
        {
            root = (string.IsNullOrEmpty(json) ? null : JsonNode.Parse(json!)) as JsonObject ?? new JsonObject();
        }
        catch (JsonException)
        {
            root = new JsonObject();
        }
        root["v"] = 1;
        root["all"] = new AllCodes(today, year, merged).ToNode();
        var text = root.ToJsonString();
        added = Group(text, today, out _).Count - before;
        return text;
    }

    /// <summary>위 줄의 받은 때(AC-17015.13): 30일 목록의 마지막 날과 `all`을 받은 날 가운데 늦은 쪽. year = 그것이 1년을 다 받은 `all`</summary>
    public static string? ReceivedAt(string? json, string? daysAt, out bool year)
    {
        var all = ReadAll(json);
        var useAll = all != null && (daysAt == null || Ymd.Compare(all.At, daysAt) >= 0);
        year = useAll && all!.Year;
        return useAll ? all!.At : daysAt;
    }

    /// <summary>코드 고르기 목록: 최근 30일을 묶은 것(많은 차례 2,000개까지) 다음에 `all`에만 있는 코드(Old, 모두). at = 30일 목록의 마지막 날</summary>
    public static List<CodeRow> Group(string? json, string today, out string? at)
    {
        var days = ReadDays(json);
        Prune(days, today);
        at = days.Count == 0 ? null : days.Keys.Last();
        var list = GroupDays(days).Select(r => new CodeRow { Code = r.Code, Name = r.Name ?? "", Qty = r.Qty }).ToList();
        if (ReadAll(json) is AllCodes all)
        {
            var seen = new HashSet<string>(list.Select(r => r.Code), StringComparer.Ordinal);
            foreach (var r in all.Rows)
            {
                if (!seen.Add(r.Code)) continue;
                r.Old = true;
                list.Add(r);
            }
        }
        return list;
    }

    /// <summary>기간별처방통계(보고서 2) 읽은 것에서 그날 코드 줄</summary>
    public static IReadOnlyList<DayCode> Of(RxRead rx) => rx.Rows.Select(r => new DayCode(r.Code, r.Name ?? "", r.Qty, r.Amount)).ToList();
}
