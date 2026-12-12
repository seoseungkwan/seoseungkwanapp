using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Precheck.Core.Protocol;

namespace Precheck.Core.Erp;

/// <summary>
/// 채울 숫자 쪽지 다시 보기(spec erp-tab AC-11415.3, design.md 5-1). 웹 · ERP 화면 프로그램의 readFillJob(src/lib/erp/fillJob.ts)과 같은 규칙이고
/// 같은 보기 파일(fillJob.cases.test.json)로 시험한다: 판 · 칸 자리 모양 · 날짜(서로 다름, 날짜 차례, 366일까지) · 값(정수 글자 15자리까지) · 이름 길이를
/// 모두 보고, 모르는 칸이 하나라도 있으면 null. 글자 길이는 UTF-16 단위(웹 String.length와 같다). 도우미만 더 보는 것: 2MB까지, 같은 열쇠 두 번 · 짝 없는 대리쌍.
/// 돌려주는 글은 본 값만으로 다시 쓴 JSON이다(받은 글자를 그대로 넘기지 않는다).
/// </summary>
public static class FillJobCheck
{
    /// <summary>받는 쪽지의 크기 한도(UTF-8 바이트).</summary>
    public const int MaxBytes = 2 * 1024 * 1024;

    private const int MaxCells = 300;
    private const int MaxDays = 366;
    private const int MaxId = 64;
    private const int MaxHospital = 60;
    private const int MaxName = 40;

    /// <summary>자바스크립트 안전한 정수의 끝(2^53 - 1).</summary>
    private const double MaxSafeInteger = 9007199254740991;

    private static readonly Regex Value = new Regex(@"^-?[0-9]{1,15}\z", RegexOptions.CultureInvariant);

    /// <summary>맞는 쪽지면 다시 쓴 JSON, 하나라도 틀리면 null.</summary>
    public static string? Read(string? json)
    {
        if (string.IsNullOrEmpty(json) || Encoding.UTF8.GetByteCount(json!) > MaxBytes) return null;
        try
        {
            using var document = JsonDocument.Parse(json!, Envelope.DocumentOptions);
            return Read(document.RootElement);
        }
        catch (Exception e) when (e is JsonException || e is ArgumentException)
        {
            // JSON이 아니거나 글 안에 짝 없는 대리쌍이 있다
            return null;
        }
    }

    /// <summary>맞는 쪽지면 다시 쓴 JSON, 하나라도 틀리면 null.</summary>
    public static string? Read(JsonElement job)
    {
        if (job.ValueKind != JsonValueKind.Object || Encoding.UTF8.GetByteCount(job.GetRawText()) > MaxBytes) return null;
        try
        {
            using var buffer = new MemoryStream();
            using (var writer = new Utf8JsonWriter(buffer, Envelope.WriterOptions))
            {
                if (!Copy(job, writer)) return null;
            }
            return Encoding.UTF8.GetString(buffer.ToArray());
        }
        catch (InvalidOperationException)
        {
            // 열쇠에 짝 없는 대리쌍 이스케이프(\ud83d 등): 글자로 풀 수 없다
            return null;
        }
    }

    private static bool Copy(JsonElement job, Utf8JsonWriter writer)
    {
        if (!Fields(job, out var f, "v", "id", "hospital", "source", "madeAt", "cells", "days")) return false;
        if (!Whole(f["v"], out var version) || version != 1) return false;
        if (!Text(f["id"], MaxId, out var id) || !Text(f["hospital"], MaxHospital, out var hospital)) return false;
        if (!Envelope.TryGetString(f["source"], out var source) || (source != "bit" && source != "uisarang")) return false;
        if (!Whole(f["madeAt"], out var madeAt) || madeAt < 0) return false;

        writer.WriteStartObject();
        writer.WriteNumber("v", 1);
        writer.WriteString("id", id);
        writer.WriteString("hospital", hospital);
        writer.WriteString("source", source);
        writer.WriteNumber("madeAt", madeAt);
        writer.WriteStartArray("cells");
        if (!Cells(f["cells"], writer, out var count)) return false;
        writer.WriteEndArray();
        writer.WriteStartArray("days");
        if (!Days(f["days"], count, writer)) return false;
        writer.WriteEndArray();
        writer.WriteEndObject();
        return true;
    }

    private static bool Cells(JsonElement cells, Utf8JsonWriter writer, out int count)
    {
        count = cells.ValueKind == JsonValueKind.Array ? cells.GetArrayLength() : 0;
        if (count < 1 || count > MaxCells) return false;
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var cell in cells.EnumerateArray())
        {
            if (cell.ValueKind != JsonValueKind.Object || !cell.TryGetProperty("j", out var kind) || !Whole(kind, out var journal)) return false;
            var names = journal == 1 ? new[] { "box", "row" }
                : journal != 2 ? null
                : cell.TryGetProperty("field", out _) ? new[] { "field" } : new[] { "card", "row", "col" };
            if (names == null || !Fields(cell, out var f, new[] { "j" }.Concat(names).ToArray())) return false;

            writer.WriteStartObject();
            writer.WriteNumber("j", journal);
            // 이름에는 제어 글자가 없어 \0으로 이으면 자리마다 다른 열쇠가 된다(칸 꼴은 이름 수로 갈린다)
            var key = journal.ToString(System.Globalization.CultureInfo.InvariantCulture);
            foreach (var name in names)
            {
                if (!Text(f[name], MaxName, out var text)) return false;
                writer.WriteString(name, text);
                key += "\0" + text;
            }
            writer.WriteEndObject();
            if (!seen.Add(key)) return false;
        }
        return true;
    }

    private static bool Days(JsonElement days, int cells, Utf8JsonWriter writer)
    {
        if (days.ValueKind != JsonValueKind.Array || days.GetArrayLength() < 1 || days.GetArrayLength() > MaxDays) return false;
        var last = "";
        foreach (var day in days.EnumerateArray())
        {
            if (!Fields(day, out var f, "date", "zero", "values")) return false;
            if (!Envelope.TryGetString(f["date"], out var date) || !FieldSpec.TryParseDate(date, out var parsed) || parsed.Year < 1900) return false;
            if (string.CompareOrdinal(date, last) <= 0) return false;
            last = date;
            var zero = f["zero"].ValueKind;
            if (zero != JsonValueKind.True && zero != JsonValueKind.False) return false;
            var values = f["values"];
            if (values.ValueKind != JsonValueKind.Array || values.GetArrayLength() != cells) return false;

            writer.WriteStartObject();
            writer.WriteString("date", date);
            writer.WriteBoolean("zero", zero == JsonValueKind.True);
            writer.WriteStartArray("values");
            foreach (var value in values.EnumerateArray())
            {
                if (value.ValueKind == JsonValueKind.Null)
                {
                    writer.WriteNullValue();
                    continue;
                }
                if (!Envelope.TryGetString(value, out var text) || !Value.IsMatch(text)) return false;
                writer.WriteStringValue(text);
            }
            writer.WriteEndArray();
            writer.WriteEndObject();
        }
        return true;
    }

    /// <summary>열쇠가 정해 둔 것과 꼭 같은가(모자라도 · 더 있어도 · 두 번 있어도 거짓).</summary>
    private static bool Fields(JsonElement value, out Dictionary<string, JsonElement> fields, params string[] names)
    {
        fields = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        if (value.ValueKind != JsonValueKind.Object) return false;
        foreach (var property in value.EnumerateObject())
        {
            if (!names.Contains(property.Name) || fields.ContainsKey(property.Name)) return false;
            fields[property.Name] = property.Value;
        }
        return fields.Count == names.Length;
    }

    /// <summary>웹 Number.isSafeInteger와 같은 정수(1.0도 1이다).</summary>
    private static bool Whole(JsonElement value, out long number)
    {
        number = 0;
        if (value.ValueKind != JsonValueKind.Number || !value.TryGetDouble(out var parsed)) return false;
        if (!(Math.Abs(parsed) <= MaxSafeInteger) || Math.Floor(parsed) != parsed) return false;
        number = (long)parsed;
        return true;
    }

    /// <summary>빈칸뿐이 아니고 제어 글자(줄 바꿈 · 탭 포함)가 없는 글.</summary>
    private static bool Text(JsonElement value, int max, out string text) =>
        Envelope.TryGetString(value, out text) && text.Length <= max && !text.Any(IsControl) && !text.All(IsBlank);

    private static bool IsControl(char c) => c <= '\u001f' || (c >= '\u007f' && c <= '\u009f');

    /// <summary>웹 trim이 빈칸으로 보는 글자(제어 글자는 위에서 걸렀다). char.IsWhiteSpace에 없는 U+FEFF를 더한다.</summary>
    private static bool IsBlank(char c) => c == '﻿' || char.IsWhiteSpace(c);
}
