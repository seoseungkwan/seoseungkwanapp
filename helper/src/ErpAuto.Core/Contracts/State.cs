using System;
using System.Collections.Generic;
using System.IO;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace ErpAuto.Core.Contracts;

public enum DayStatus { Done, Zero, Skipped, Stopped, Failed, Partial }

/// <summary>어떻게 돈 회차인가(기록 · 상태 `how`). Range = [기간 채우기](REQ-17023, 사람이 누른 회차 규칙)</summary>
public enum RunHow { Auto, Missed, Now, Retry, Range }

/// <summary>날 하나의 상태. 금액 · 인원 · 이름은 없다(AC-17009.5)</summary>
public sealed class DayState
{
    public DayStatus S { get; set; }
    /// <summary>시도 수 0~3</summary>
    public int Tries { get; set; }
    /// <summary>채운 칸 수</summary>
    public int Cells { get; set; }
    public string? Code { get; set; }
    public RunHow How { get; set; } = RunHow.Auto;
}

/// <summary>state.json(design.md 3절)</summary>
public sealed class ErpAutoState
{
    public string Installed { get; set; } = "";
    public string? AutoOnSince { get; set; }
    public bool FirstNowDone { get; set; }
    /// <summary>ERP 병원 이름 해시(sha256 hex). TASK-12 전까지 늘 null</summary>
    public string? ErpHospitalHash { get; set; }
    public SortedDictionary<string, DayState> Days { get; set; } = new(StringComparer.Ordinal);
}

public static class StateFile
{
    public const string FileName = "state.json";
    public const int KeepDays = 30;
    private static readonly Regex Hash = new("^[0-9a-f]{64}$", RegexOptions.CultureInvariant);

    internal static string Name(DayStatus s) => s switch
    {
        DayStatus.Done => "done",
        DayStatus.Zero => "zero",
        DayStatus.Skipped => "skipped",
        DayStatus.Stopped => "stopped",
        DayStatus.Failed => "failed",
        _ => "partial",
    };

    internal static DayStatus? StatusOf(string? text) => text switch
    {
        "done" => DayStatus.Done,
        "zero" => DayStatus.Zero,
        "skipped" => DayStatus.Skipped,
        "stopped" => DayStatus.Stopped,
        "failed" => DayStatus.Failed,
        "partial" => DayStatus.Partial,
        _ => null,
    };

    internal static string Name(RunHow h) => h switch
    {
        RunHow.Missed => "missed",
        RunHow.Now => "now",
        RunHow.Retry => "retry",
        RunHow.Range => "range",
        _ => "auto",
    };

    internal static RunHow? HowOf(string? text) => text switch
    {
        "auto" => RunHow.Auto,
        "missed" => RunHow.Missed,
        "now" => RunHow.Now,
        "retry" => RunHow.Retry,
        "range" => RunHow.Range,
        _ => null,
    };

    /// <summary>없거나 깨졌으면 오늘 깐 새 상태</summary>
    public static ErpAutoState Read(string dir, string today)
    {
        var path = Path.Combine(dir, FileName);
        if (File.Exists(path))
        {
            try
            {
                var parsed = Parse(File.ReadAllText(path), today);
                if (parsed != null) return parsed;
            }
            catch (IOException) { }
        }
        return new ErpAutoState { Installed = today };
    }

    public static ErpAutoState? Parse(string text, string today)
    {
        try
        {
            using var doc = JsonDocument.Parse(text);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object || !Json.TryInt(root, "v", out var v) || v != 1) return null;
            var installed = Json.Str(root, "installed");
            var st = new ErpAutoState { Installed = Ymd.IsValid(installed) ? installed! : today };
            var since = Json.Str(root, "autoOnSince");
            st.AutoOnSince = Ymd.IsValid(since) ? since : null;
            st.FirstNowDone = Json.TryBool(root, "firstNowDone", out var first) && first;
            var hash = Json.Str(root, "erpHospitalHash");
            st.ErpHospitalHash = hash != null && Hash.IsMatch(hash) ? hash : null;
            if (root.TryGetProperty("days", out var days) && days.ValueKind == JsonValueKind.Object)
            {
                foreach (var p in days.EnumerateObject())
                {
                    if (!Ymd.IsValid(p.Name) || p.Value.ValueKind != JsonValueKind.Object) continue;
                    var s = StatusOf(Json.Str(p.Value, "s"));
                    if (s == null) continue;
                    var day = new DayState { S = s.Value };
                    if (Json.TryInt(p.Value, "tries", out var tries)) day.Tries = Math.Max(0, Math.Min(3, tries));
                    if (Json.TryInt(p.Value, "cells", out var cells)) day.Cells = Math.Max(0, cells);
                    var code = Json.Str(p.Value, "code");
                    day.Code = AutoErrors.IsKnown(code) ? code : null;
                    day.How = HowOf(Json.Str(p.Value, "how")) ?? RunHow.Auto;
                    st.Days[p.Name] = day;
                }
            }
            Prune(st, today);
            return st;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    /// <summary>30일 넘은 날을 지운다</summary>
    public static void Prune(ErpAutoState st, string today)
    {
        var oldest = Ymd.AddDays(today, -KeepDays);
        var drop = new List<string>();
        foreach (var day in st.Days.Keys)
        {
            if (Ymd.Compare(day, oldest) < 0) drop.Add(day);
        }
        foreach (var day in drop) st.Days.Remove(day);
    }

    public static string ToJson(ErpAutoState st, string today)
    {
        Prune(st, today);
        return Json.Write(w =>
        {
            w.WriteStartObject();
            w.WriteNumber("v", 1);
            w.WriteString("installed", st.Installed);
            if (st.AutoOnSince == null) w.WriteNull("autoOnSince"); else w.WriteString("autoOnSince", st.AutoOnSince);
            w.WriteBoolean("firstNowDone", st.FirstNowDone);
            if (st.ErpHospitalHash == null) w.WriteNull("erpHospitalHash"); else w.WriteString("erpHospitalHash", st.ErpHospitalHash);
            w.WriteStartObject("days");
            foreach (var pair in st.Days)
            {
                w.WriteStartObject(pair.Key);
                w.WriteString("s", Name(pair.Value.S));
                w.WriteNumber("tries", pair.Value.Tries);
                w.WriteNumber("cells", pair.Value.Cells);
                if (pair.Value.Code == null) w.WriteNull("code"); else w.WriteString("code", pair.Value.Code);
                w.WriteString("how", Name(pair.Value.How));
                w.WriteEndObject();
            }
            w.WriteEndObject();
            w.WriteEndObject();
        }, pretty: true);
    }

    public static void Write(string dir, ErpAutoState st, string today) => Json.WriteFile(Path.Combine(dir, FileName), ToJson(st, today));
}
