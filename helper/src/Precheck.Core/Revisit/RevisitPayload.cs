using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;
using Precheck.Core.Protocol;

namespace Precheck.Core.Revisit;

/// <summary>
/// revisit.push payload {v:1, run, from?, to?, dry, tagNames, tags}(spec revisit-sync AC-9711.1, design.md 3-9·4-1 1).
/// 명령 표 검사 뒤에도 여기서 한 번 더 모두 본다. 틀리면 ProtocolException(E-HELPER-BAD-MESSAGE) — 열쇠·비트·리비짓을 건드리기 전.
/// </summary>
public sealed class RevisitPayload
{
    public const int MaxDays = 400;
    public const int MaxCharts = 50_000;
    public const int MaxTags = 10;

    private static readonly string[] Runs = { "first", "open", "evening", "manual" };
    private static readonly HashSet<string> Fields = new HashSet<string>(StringComparer.Ordinal) { "v", "run", "from", "to", "dry", "tagNames", "tags" };
    private static readonly Regex ChartShape = new Regex("^[0-9]{1,20}\\z", RegexOptions.CultureInvariant);
    private static readonly Regex TagShape = new Regex("^\\S{1,20}\\z", RegexOptions.CultureInvariant);

    private readonly Dictionary<string, int[]> tags;

    private RevisitPayload(string run, DateTime? from, DateTime? to, bool dry, IReadOnlyList<string> tagNames, Dictionary<string, int[]> tags)
    {
        Run = run;
        From = from;
        To = to;
        Dry = dry;
        TagNames = tagNames;
        this.tags = tags;
    }

    public string Run { get; }

    public DateTime? From { get; }

    public DateTime? To { get; }

    public bool Dry { get; }

    public IReadOnlyList<string> TagNames { get; }

    /// <summary>차트번호 → 꼬리표 번호(오름차순·겹침 없음).</summary>
    public IReadOnlyDictionary<string, int[]> Tags => tags;

    /// <summary>그 차트의 관리 꼬리표 이름(tagNames 차례). 없으면 빈 목록.</summary>
    public IReadOnlyList<string> NamesOf(string chart) =>
        chart != null && tags.TryGetValue(chart, out var numbers) ? numbers.Select(n => TagNames[n]).ToArray() : new string[0];

    /// <summary>payload 객체를 읽고 검사한다. today는 한국 오늘(기간 끝은 오늘까지).</summary>
    public static RevisitPayload Read(JsonElement payload, DateTime today)
    {
        if (payload.ValueKind != JsonValueKind.Object) throw Bad();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var property in payload.EnumerateObject())
        {
            if (!Fields.Contains(property.Name) || !seen.Add(property.Name)) throw Bad();
        }

        if (!payload.TryGetProperty("v", out var v) || v.ValueKind != JsonValueKind.Number || !v.TryGetInt32(out var version) || version != 1) throw Bad();
        var run = Text(payload, "run");
        if (run == null || !Runs.Contains(run)) throw Bad();
        if (!payload.TryGetProperty("dry", out var dryValue) || (dryValue.ValueKind != JsonValueKind.True && dryValue.ValueKind != JsonValueKind.False)) throw Bad();

        var from = Date(payload, "from");
        var to = Date(payload, "to");
        if (from.HasValue != to.HasValue) throw Bad();
        if (from.HasValue)
        {
            if (from.Value > to!.Value || to.Value > today.Date || (to.Value - from.Value).Days > MaxDays) throw Bad();
        }
        else if (run == "first")
        {
            throw Bad();
        }

        var names = TagNamesOf(payload);
        var tags = TagsOf(payload, names.Count);
        return new RevisitPayload(run, from, to, dryValue.GetBoolean(), names, tags);
    }

    private static ProtocolException Bad() => new ProtocolException(ErrorCodes.BadMessage);

    private static string? Text(JsonElement obj, string name)
    {
        if (!obj.TryGetProperty(name, out var value) || !Envelope.TryGetString(value, out var text)) return null;
        return text;
    }

    private static DateTime? Date(JsonElement obj, string name)
    {
        if (!obj.TryGetProperty(name, out var value)) return null;
        if (!Envelope.TryGetString(value, out var text) || !FieldSpec.TryParseDate(text, out var day)) throw Bad();
        return day.Date;
    }

    private static List<string> TagNamesOf(JsonElement payload)
    {
        if (!payload.TryGetProperty("tagNames", out var array) || array.ValueKind != JsonValueKind.Array || array.GetArrayLength() > MaxTags) throw Bad();
        var names = new List<string>();
        foreach (var item in array.EnumerateArray())
        {
            if (!Envelope.TryGetString(item, out var name) || name == null || !TagShape.IsMatch(name) || !FieldSpec.IsWellFormedUtf16(name)) throw Bad();
            if (names.Contains(name, StringComparer.Ordinal)) throw Bad();
            names.Add(name);
        }
        return names;
    }

    private static Dictionary<string, int[]> TagsOf(JsonElement payload, int count)
    {
        if (!payload.TryGetProperty("tags", out var obj) || obj.ValueKind != JsonValueKind.Object) throw Bad();
        var tags = new Dictionary<string, int[]>(StringComparer.Ordinal);
        foreach (var property in obj.EnumerateObject())
        {
            if (!ChartShape.IsMatch(property.Name) || tags.ContainsKey(property.Name)) throw Bad();
            if (tags.Count >= MaxCharts) throw Bad();
            var value = property.Value;
            if (value.ValueKind != JsonValueKind.Array || value.GetArrayLength() == 0 || value.GetArrayLength() > count) throw Bad();
            var numbers = new int[value.GetArrayLength()];
            var i = 0;
            foreach (var item in value.EnumerateArray())
            {
                if (item.ValueKind != JsonValueKind.Number || !item.TryGetInt32(out var n) || n < 0 || n >= count) throw Bad();
                if (i > 0 && n <= numbers[i - 1]) throw Bad();
                numbers[i++] = n;
            }
            tags[property.Name] = numbers;
        }
        return tags;
    }
}
