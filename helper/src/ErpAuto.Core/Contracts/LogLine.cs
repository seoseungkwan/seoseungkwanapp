using System;
using System.Globalization;
using System.Text.RegularExpressions;
using ErpAuto.Core.Schedule;

namespace ErpAuto.Core.Contracts;

public enum LogStep { Wait, Export, Plan, Fill, Done }

/// <summary>
/// 기록 파일 `logs\YYYY-MM.log` 한 줄(design.md 10절, 탭 구분 14칸). 칸은 정한 낱말 · 날짜 · 번호 · 수뿐이라
/// 금액 · 인원 · 파일 이름 · 경로 · 창 제목 · 병원 이름 · 칸 값이 들어갈 자리가 없다(AC-17017.3)
/// </summary>
public sealed class LogLine
{
    public DateTimeOffset At { get; set; }
    public int Run { get; set; }
    public LogStep Step { get; set; }
    /// <summary>채운 날(없으면 null → `-`)</summary>
    public string? Day { get; set; }
    /// <summary>보고서 번호 0~6(0 = 보고서 아님)</summary>
    public int Report { get; set; }
    /// <summary>상태 번호: 날 상태 낱말(`done` …) · 까닭 번호(`E-AUTO-…`) · `-`</summary>
    public string Status { get; set; } = "-";
    public int Files { get; set; }
    public int Cells { get; set; }
    public int NotPut { get; set; }
    public int Blank { get; set; }
    public int WaitedMinutes { get; set; }
    public long Ms { get; set; }
    public int Try { get; set; }
    public RunHow How { get; set; }
    /// <summary>[기간 채우기]의 몇째 날(How = Range일 때만, 1 ≤ k ≤ n ≤ 31). 기록 칸 `range:{k}/{n}` — 기간의 시작 · 끝은 두지 않는다(AC-17023.6)</summary>
    public int RangeK { get; set; }
    /// <summary>[기간 채우기]의 날 수</summary>
    public int RangeN { get; set; }

    private const string TimeFormat = "yyyy-MM-dd'T'HH:mm:sszzz";
    private static readonly Regex Steps = new("^(wait|export|plan|fill|done)$", RegexOptions.CultureInvariant);
    private static readonly Regex RangeHow = new("^range:([1-9][0-9]?)/([1-9][0-9]?)$", RegexOptions.CultureInvariant);

    private static bool RangeOk(int k, int n) => n >= 1 && n <= RangeRule.MaxDays && k >= 1 && k <= n;

    private string HowField(CultureInfo c)
    {
        if (How != RunHow.Range) return StateFile.Name(How);
        if (!RangeOk(RangeK, RangeN)) throw new ArgumentException("기간 칸은 1 ≤ k ≤ n ≤ 31");
        return "range:" + RangeK.ToString(c) + "/" + RangeN.ToString(c);
    }

    public static bool IsStatus(string? text) =>
        text == "-" || StateFile.StatusOf(text) != null || AutoErrors.IsKnown(text);

    private static string StepName(LogStep s) => s.ToString().ToLowerInvariant();

    private static int Count(int n) => n < 0 ? throw new ArgumentException("수는 0 이상") : n;

    public string Format()
    {
        if (!IsStatus(Status)) throw new ArgumentException("상태 칸은 정한 낱말 · 까닭 번호만");
        if (Day != null && !Ymd.IsValid(Day)) throw new ArgumentException("날짜 칸은 yyyy-MM-dd만");
        if (Report < 0 || Report > 6) throw new ArgumentException("보고서 번호는 0~6");
        var c = CultureInfo.InvariantCulture;
        return string.Join("\t",
            Ymd.ToKst(At).ToString(TimeFormat, c),
            Count(Run).ToString(c),
            StepName(Step),
            Day ?? "-",
            Report.ToString(c),
            Status,
            Count(Files).ToString(c),
            Count(Cells).ToString(c),
            Count(NotPut).ToString(c),
            Count(Blank).ToString(c),
            Count(WaitedMinutes).ToString(c),
            (Ms < 0 ? 0 : Ms).ToString(c),
            Count(Try).ToString(c),
            HowField(c));
    }

    /// <summary>한 줄을 다시 읽는다. 모양이 아니면 null(기록 탭은 그 줄을 건너뜀)</summary>
    public static LogLine? Parse(string line)
    {
        var f = line.Split('\t');
        if (f.Length != 14) return null;
        var c = CultureInfo.InvariantCulture;
        if (!DateTimeOffset.TryParseExact(f[0], TimeFormat, c, DateTimeStyles.None, out var at)) return null;
        if (!Steps.IsMatch(f[2])) return null;
        if (f[3] != "-" && !Ymd.IsValid(f[3])) return null;
        if (!IsStatus(f[5])) return null;
        int rangeK = 0, rangeN = 0;
        var range = RangeHow.Match(f[13]);
        RunHow? how;
        if (range.Success)
        {
            rangeK = int.Parse(range.Groups[1].Value, NumberStyles.None, c);
            rangeN = int.Parse(range.Groups[2].Value, NumberStyles.None, c);
            if (!RangeOk(rangeK, rangeN)) return null;
            how = RunHow.Range;
        }
        else
        {
            how = StateFile.HowOf(f[13]);
            // 기록의 기간 줄은 늘 `range:{k}/{n}`(상태 파일만 `range`)
            if (how == null || how == RunHow.Range) return null;
        }
        foreach (var i in new[] { 1, 4, 6, 7, 8, 9, 10, 12 })
        {
            if (!int.TryParse(f[i], NumberStyles.None, c, out _)) return null;
        }
        if (!long.TryParse(f[11], NumberStyles.None, c, out var ms)) return null;
        int N(int i) => int.Parse(f[i], NumberStyles.None, c);
        if (N(4) > 6) return null;
        return new LogLine
        {
            At = at,
            Run = N(1),
            Step = (LogStep)Enum.Parse(typeof(LogStep), f[2], ignoreCase: true),
            Day = f[3] == "-" ? null : f[3],
            Report = N(4),
            Status = f[5],
            Files = N(6),
            Cells = N(7),
            NotPut = N(8),
            Blank = N(9),
            WaitedMinutes = N(10),
            Ms = ms,
            Try = N(12),
            How = how.Value,
            RangeK = rangeK,
            RangeN = rangeN,
        };
    }

    /// <summary>`2026-12.log`(한국 달)</summary>
    public static string FileName(DateTimeOffset at) => Ymd.ToKst(at).ToString("yyyy-MM", CultureInfo.InvariantCulture) + ".log";
}
