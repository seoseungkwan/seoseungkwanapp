using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using ErpAuto.Core.Contracts;
using Precheck.Core.Erp;

namespace ErpAuto.Tray.Run;

/// <summary>받은 report → 그날 상태(design.md 8절 표)</summary>
public sealed class DayOutcome
{
    public DayOutcome(DayStatus status, string? code, bool retry, int cells = 0, int missed = 0, bool held = false)
    {
        Status = status;
        Code = code;
        Retry = retry;
        Cells = cells;
        Missed = missed;
        Held = held;
    }

    public DayStatus Status { get; }
    public string? Code { get; }
    /// <summary>10분 뒤 다시 하나</summary>
    public bool Retry { get; }
    public int Cells { get; }
    /// <summary>못 넣은 칸 수</summary>
    public int Missed { get; }
    /// <summary>readOnly로 막힘: 다시 하지 않고 놓친 날로도 채우지 않음(TASK-1이 남긴 틈)</summary>
    public bool Held { get; }

    public static DayOutcome Fail(string code) => new(DayStatus.Failed, code, AutoErrors.Retryable(code));
}

public static class ReportMap
{
    public static DayOutcome Of(ErpReport? r)
    {
        if (r == null) return new DayOutcome(DayStatus.Failed, AutoErrors.ErpStopped, true);
        switch (r.Status)
        {
            case "done":
                if (r.Failed > 0) return new DayOutcome(DayStatus.Partial, AutoErrors.ErpSave, true, r.Cells, r.Missed);
                if (r.Days == 0 && r.Skipped > 0) return new DayOutcome(DayStatus.Skipped, null, false, r.Cells, r.Missed);
                return new DayOutcome(DayStatus.Done, null, false, r.Cells, r.Missed);
            case "failed":
                return new DayOutcome(DayStatus.Partial, AutoErrors.ErpSave, true, r.Cells, r.Missed);
            case "blocked":
                if (r.Why == "todayOnly") return new DayOutcome(DayStatus.Failed, AutoErrors.ErpTodayOnly, false, r.Cells, r.Missed);
                if (r.Why == "readOnly") return new DayOutcome(DayStatus.Failed, AutoErrors.ErpReadOnly, false, r.Cells, r.Missed, held: true);
                return new DayOutcome(DayStatus.Failed, Blocked(r.Why), true, r.Cells, r.Missed);
            case "stopped":
                return new DayOutcome(DayStatus.Stopped, null, false, r.Cells, r.Missed);
            case "login":
                return new DayOutcome(DayStatus.Failed, AutoErrors.ErpLogin, true);
            case "hospital":
                return new DayOutcome(DayStatus.Failed, AutoErrors.ErpHospital, false);
            default:
                return new DayOutcome(DayStatus.Failed, AutoErrors.ErpPage, true);
        }
    }

    /// <summary>막힌 까닭 → 번호(AC-17013.11)</summary>
    private static string Blocked(string why) => why switch
    {
        "dialog" => AutoErrors.ErpDialog,
        "cellsMissing" => AutoErrors.ErpCells,
        "noSaveBar" or "noSaveButton" => AutoErrors.ErpButton,
        "dateChanged" => AutoErrors.ErpDate,
        "draft" => AutoErrors.ErpDraft,
        _ => AutoErrors.ErpBlocked,
    };
}

/// <summary>쪽지 번호 `auto-<yyyy-MM-dd>-<무작위 8자>`</summary>
public static class JobId
{
    private const string Letters = "abcdefghijklmnopqrstuvwxyz0123456789";
    private static readonly Regex Eight = new("^[a-z0-9]{8}$", RegexOptions.CultureInvariant);

    public static string Random8()
    {
        var bytes = new byte[8];
        using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(bytes);
        var sb = new StringBuilder(8);
        foreach (var b in bytes) sb.Append(Letters[b % Letters.Length]);
        return sb.ToString();
    }

    public static string Make(string day, Func<string> random8)
    {
        if (!Ymd.IsValid(day)) throw new ArgumentException("날짜는 yyyy-MM-dd", nameof(day));
        var tail = random8();
        if (!Eight.IsMatch(tail)) tail = Random8();
        return $"auto-{day}-{tail}";
    }
}

/// <summary>관 상대 확인(AC-17003.5): 설치 폴더의 ErpAutoAgent.exe이고 관 주인이 Administrators일 때만</summary>
public static class PeerRule
{
    public const string Administrators = "S-1-5-32-544";
    public const string AgentExe = "ErpAutoAgent.exe";

    public static string? Check(string? serverExe, string installDir, string? ownerSid)
    {
        if (ownerSid != Administrators || string.IsNullOrEmpty(serverExe)) return AutoErrors.PipePeer;
        try
        {
            var expected = Path.GetFullPath(Path.Combine(installDir, AgentExe));
            return string.Equals(Path.GetFullPath(serverExe), expected, StringComparison.OrdinalIgnoreCase) ? null : AutoErrors.PipePeer;
        }
        catch (Exception e) when (e is ArgumentException || e is NotSupportedException || e is PathTooLongException)
        {
            return AutoErrors.PipePeer;
        }
    }
}

/// <summary>일꾼 예약 작업(AC-17019.3, 설치가 적음 — TASK-8)</summary>
public static class AgentTask
{
    public const string Name = "ErpAuto Agent";
    public const string Path = @"\Seoseungkwan\ErpAuto Agent";
}

/// <summary>트레이 하나 · 시간표 하나(AC-17010.1 · 17010.2)</summary>
public static class TrayGate
{
    public const string TrayMutex = @"Local\Seoseungkwan.ErpAuto.Tray";
    public const string ScheduleMutex = @"Global\Seoseungkwan.ErpAuto.Schedule";
    /// <summary>둘째 트레이가 첫째를 앞으로 부르는 신호</summary>
    public const string ShowEvent = @"Local\Seoseungkwan.ErpAuto.Tray.Show";

    /// <summary>첫째면 잠금을 쥐고 true. 둘째면 첫째를 앞으로 부르고 끝낸다</summary>
    public static bool First(Func<string, IDisposable?> tryAcquire, Action bringFirst, Action exit, out IDisposable? held)
    {
        held = tryAcquire(TrayMutex);
        if (held != null) return true;
        bringFirst();
        exit();
        return false;
    }
}
