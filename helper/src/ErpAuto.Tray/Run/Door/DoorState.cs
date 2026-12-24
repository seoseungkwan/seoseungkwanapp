using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Ui;
using ErpAuto.Uis;

namespace ErpAuto.Tray.Run.Door;

/// <summary>uis.state를 만들 재료(RunEngine.Facts). 날짜 · 수 · 번호뿐이고 환자 값이 없다</summary>
public sealed class DoorFacts
{
    public string Today { get; set; } = "";
    public ErpAutoSettings Settings { get; set; } = ErpAutoSettings.Defaults();
    public bool CanTurnOn { get; set; }
    public UisLink Uis { get; set; }
    /// <summary>null · pull · erp · codes</summary>
    public string? Busy { get; set; }
    public RunView? Run { get; set; }
    public RangeView? Range { get; set; }
    /// <summary>ERP 단계면 3 ~ 5, 아니면 0</summary>
    public int FillStep { get; set; }
    public UisErpSettings Codes { get; set; } = UisSettings.Empty();
    public IReadOnlyList<LogLine> Log { get; set; } = Array.Empty<LogLine>();
}

/// <summary>웹이 읽는 도우미 상태(spec uis-helper design.md 2.3). 칸은 웹 uisProtocol.ts isState와 꼭 같아야 한다</summary>
public static class DoorState
{
    /// <summary>기록은 이만큼 지난 날까지(AC-18114.4)</summary>
    private const int LogDays = 30;
    private const int MaxRuns = 500, MaxCells = 10_000, MaxWhy = 200;

    public static JsonObject Of(DoorFacts f, (string Version, bool Applying) update, (bool On, bool Due) quiet) => new()
    {
        ["v"] = 1,
        ["busy"] = f.Busy,
        ["fstat"] = f.Uis switch { UisLink.Ok => "running", UisLink.NotLoggedIn => "login", UisLink.NotRunning => "none", _ => "unknown" },
        ["erp"] = new JsonObject
        {
            ["auto"] = Auto(f),
            ["codes"] = f.Codes.Counts.Values.Concat(f.Codes.Sales.Values).SelectMany(c => c).Select(UisSettings.CodeKey).Distinct(StringComparer.Ordinal).Count(),
            ["run"] = Run(f),
            ["runs"] = Runs(f),
        },
        ["update"] = new JsonObject { ["version"] = update.Version, ["applying"] = update.Applying },
        ["quiet"] = new JsonObject { ["on"] = quiet.On, ["due"] = quiet.Due },
    };

    private static JsonObject Auto(DoorFacts f)
    {
        var a = f.Settings.Auto;
        return new JsonObject
        {
            ["on"] = a.On && f.CanTurnOn,
            ["hour"] = a.Hour,
            ["minute"] = a.Minute,
            ["days"] = new JsonArray(a.Days.Select(d => (JsonNode)JsonValue.Create(d)!).ToArray()),
            ["which"] = a.Which == FillWhich.PrevDay ? "yesterday" : "today",
            ["missed"] = a.Missed,
        };
    }

    /// <summary>1 엑셀 받기 · 2 숫자 세기 · 3 ERP 창 열기 · 4 칸 채우기 · 5 저장 확인</summary>
    private static JsonObject? Run(DoorFacts f)
    {
        if (f.Run == null || f.Busy != "erp") return null;
        var range = f.Range;
        return new JsonObject
        {
            ["from"] = range?.Start ?? f.Run.Day,
            ["to"] = range?.End ?? f.Run.Day,
            ["day"] = f.Run.Day,
            ["step"] = f.Run.Step switch { RunStep.Export => 1, RunStep.Plan => 2, _ => Math.Max(3, f.FillStep) },
            ["pct"] = range == null ? Texts.Progress(f.Run) : Texts.RangeProgress(f.Run, range),
        };
    }

    private static JsonArray Runs(DoorFacts f)
    {
        var oldest = Ymd.AddDays(f.Today, -LogDays);
        var last = Texts.LastLines(f.Log).Where(l => Ymd.Compare(Ymd.Today(l.At), oldest) >= 0).ToList();
        return new JsonArray(last.Skip(Math.Max(0, last.Count - MaxRuns)).Select(l => (JsonNode)One(l)).ToArray());
    }

    private static JsonObject One(LogLine l)
    {
        var code = AutoErrors.IsKnown(l.Status) ? l.Status : l.Status == "stopped" ? AutoErrors.Cancelled : null;
        var (result, why) = l.Status switch
        {
            "done" => ("filled", null),
            "zero" => ("skipped", Texts.RunZero),
            "skipped" => ("skipped", Texts.RunSkipped),
            "stopped" => ("failed", Texts.RunStopped),
            // ERP에 넣긴 했으나 저장까지 확인하지 못함(칸 수가 있음)
            _ => (l.Cells > 0 ? "part" : "failed", AutoErrors.Past(code ?? AutoErrors.Agent)),
        };
        return new JsonObject
        {
            ["date"] = l.Day,
            ["at"] = Ymd.ToKst(l.At).ToString("yyyy-MM-dd'T'HH:mm:sszzz", System.Globalization.CultureInfo.InvariantCulture),
            ["by"] = l.How switch { RunHow.Now => "now", RunHow.Range => "span", RunHow.Missed => "late", _ => "auto" },
            ["result"] = result,
            // 채운 날의 0 = 칸 수를 모름(폰으로 채운 여러 날, spec phone-erp-uis AC-20006.5)
            ["cells"] = (result == "filled" || result == "part") && l.Cells > 0 ? Math.Min(MaxCells, l.Cells) : null,
            ["code"] = code,
            ["why"] = why is { Length: > MaxWhy } ? why.Substring(0, MaxWhy) : why,
        };
    }
}
