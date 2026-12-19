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
/// 날짜마다 그날 처방 코드 줄을 두고 최근 30일 것을 웹 uisCodes(UisCodes.Of)와 같이 묶어 rows(2,000줄까지)에 둔다. 환자 값은 없다
/// </summary>
public static class CodesFile
{
    public const string FileName = "codes.json";
    public const int Days = 30;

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
        return root.ToJsonString();
    }

    /// <summary>최근 30일을 묶은 코드 고르기 목록(많은 차례 2,000개까지). at = 마지막으로 받은 날</summary>
    public static List<CodeRow> Group(string? json, string today, out string? at)
    {
        var days = ReadDays(json);
        Prune(days, today);
        at = days.Count == 0 ? null : days.Keys.Last();
        return GroupDays(days).Select(r => new CodeRow { Code = r.Code, Name = r.Name ?? "", Qty = r.Qty }).ToList();
    }

    /// <summary>기간별처방통계(보고서 2) 읽은 것에서 그날 코드 줄</summary>
    public static IReadOnlyList<DayCode> Of(RxRead rx) => rx.Rows.Select(r => new DayCode(r.Code, r.Name ?? "", r.Qty, r.Amount)).ToList();
}
