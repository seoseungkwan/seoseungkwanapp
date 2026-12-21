using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;

namespace ErpAuto.Core.Contracts;

public enum FillWhich { SameDay, PrevDay }

public enum ScheduleOwner { Standalone, Helper }

/// <summary>저절로 채우기 설정(design.md 3절 `auto`)</summary>
public sealed class AutoSettings
{
    public bool On { get; set; }
    public int Hour { get; set; } = 19;
    public int Minute { get; set; } = 30;
    /// <summary>채울 요일 1=월 … 7=일(채울 날의 요일)</summary>
    public IReadOnlyList<int> Days { get; set; } = new[] { 1, 2, 3, 4, 5, 6 };
    public FillWhich Which { get; set; } = FillWhich.SameDay;
    public bool Missed { get; set; } = true;
}

/// <summary>settings.json(design.md 3절). 비밀번호 · 로그인 · 병원 이름 · 경로 칸은 없다(AC-17002.5)</summary>
public sealed class ErpAutoSettings
{
    public AutoSettings Auto { get; set; } = new();
    /// <summary>웹 UisErpSettings 모양의 원 JSON(다듬기는 TASK-5 UisSettings.Read). 없으면 고른 코드 없음</summary>
    public string? CodesJson { get; set; }
    public ScheduleOwner ScheduleOwner { get; set; } = ScheduleOwner.Standalone;

    public static ErpAutoSettings Defaults() => new();
}

/// <summary>settings.json 읽기 · 쓰기(AC-17002.1 · 17002.2)</summary>
public static class SettingsFile
{
    public const string FileName = "settings.json";
    public const string BadName = "settings.bad.json";

    /// <summary>파일이 없거나 모양이 아니면 처음 값. 다른 프로그램이 쥐고 있어 끝내 못 읽으면 IOException(처음 값으로 알고 저장하면 코드 · 규칙이 지워진다)</summary>
    public static ErpAutoSettings Read(string dir)
    {
        var path = Path.Combine(dir, FileName);
        if (!File.Exists(path)) return ErpAutoSettings.Defaults();
        string text;
        for (var n = 0; ; n++)
        {
            try
            {
                text = File.ReadAllText(path);
                break;
            }
            catch (IOException) when (n < 8) { System.Threading.Thread.Sleep(100); }
        }
        var parsed = Parse(text);
        if (parsed != null) return parsed;
        var bad = Path.Combine(dir, BadName);
        try
        {
            if (File.Exists(bad)) File.Delete(bad);
            File.Move(path, bad);
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        return ErpAutoSettings.Defaults();
    }

    /// <summary>글을 다듬어 읽는다. 모양이 아니면 null</summary>
    public static ErpAutoSettings? Parse(string text)
    {
        try
        {
            using var doc = JsonDocument.Parse(text);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return null;
            if (!Json.TryInt(root, "v", out var v) || v != 1) return null;
            var s = ErpAutoSettings.Defaults();
            if (root.TryGetProperty("auto", out var auto) && auto.ValueKind == JsonValueKind.Object) ReadAuto(auto, s.Auto);
            if (root.TryGetProperty("codes", out var codes) && codes.ValueKind == JsonValueKind.Object) s.CodesJson = codes.GetRawText();
            if (Json.Str(root, "scheduleOwner") == "helper") s.ScheduleOwner = ScheduleOwner.Helper;
            return s;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static void ReadAuto(JsonElement auto, AutoSettings a)
    {
        if (Json.TryBool(auto, "on", out var on)) a.On = on;
        if (Json.TryInt(auto, "hour", out var hour) && hour >= 0 && hour <= 23) a.Hour = hour;
        if (Json.TryInt(auto, "minute", out var minute) && minute >= 0 && minute <= 59) a.Minute = minute / 5 * 5;
        if (auto.TryGetProperty("days", out var days) && days.ValueKind == JsonValueKind.Array)
        {
            var list = new SortedSet<int>();
            foreach (var d in days.EnumerateArray())
            {
                if (d.ValueKind == JsonValueKind.Number && d.TryGetInt32(out var n) && n >= 1 && n <= 7) list.Add(n);
            }
            a.Days = list.ToArray();
        }
        var which = Json.Str(auto, "which");
        if (which == "prevDay") a.Which = FillWhich.PrevDay;
        else if (which == "sameDay") a.Which = FillWhich.SameDay;
        if (Json.TryBool(auto, "missed", out var missed)) a.Missed = missed;
    }

    public static string ToJson(ErpAutoSettings s) => Json.Write(w =>
    {
        w.WriteStartObject();
        w.WriteNumber("v", 1);
        w.WritePropertyName("auto");
        WriteAuto(w, s.Auto);
        if (s.CodesJson != null)
        {
            w.WritePropertyName("codes");
            using var codes = JsonDocument.Parse(s.CodesJson);
            codes.RootElement.WriteTo(w);
        }
        w.WriteString("scheduleOwner", s.ScheduleOwner == ScheduleOwner.Helper ? "helper" : "standalone");
        w.WriteEndObject();
    }, pretty: true);

    internal static void WriteAuto(Utf8JsonWriter w, AutoSettings a)
    {
        w.WriteStartObject();
        w.WriteBoolean("on", a.On);
        w.WriteNumber("hour", a.Hour);
        w.WriteNumber("minute", a.Minute);
        w.WriteStartArray("days");
        foreach (var d in a.Days) w.WriteNumberValue(d);
        w.WriteEndArray();
        w.WriteString("which", a.Which == FillWhich.PrevDay ? "prevDay" : "sameDay");
        w.WriteBoolean("missed", a.Missed);
        w.WriteEndObject();
    }

    public static void Write(string dir, ErpAutoSettings s) => Json.WriteFile(Path.Combine(dir, FileName), ToJson(s));
}

/// <summary>켜기 문(AC-17002.6): 사람이 [지금 채우기]로 하루를 끝낸 뒤에만 켤 수 있다</summary>
public static class AutoSwitch
{
    public const string NeedFirstNow = "먼저 [지금 채우기]로 하루를 채워 ERP 숫자를 확인해 주세요.";

    public sealed class Result
    {
        public Result(bool ok, string? message)
        {
            Ok = ok;
            Message = message;
        }

        public bool Ok { get; }
        public string? Message { get; }
    }

    public static Result TurnOn(ErpAutoSettings s, ErpAutoState st, string today)
    {
        if (!st.FirstNowDone) return new Result(false, NeedFirstNow);
        s.Auto.On = true;
        st.AutoOnSince = today;
        return new Result(true, null);
    }

    public static void TurnOff(ErpAutoSettings s, ErpAutoState st)
    {
        s.Auto.On = false;
        st.AutoOnSince = null;
    }

    /// <summary>파일이 켬이어도 firstNowDone이 없으면 꺼짐으로 본다</summary>
    public static bool IsOn(ErpAutoSettings s, ErpAutoState st) => s.Auto.On && st.FirstNowDone;
}
