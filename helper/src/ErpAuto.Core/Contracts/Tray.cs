using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;

namespace ErpAuto.Core.Contracts;

public enum UisLink { Unknown, Ok, NotRunning, NotLoggedIn }

public enum ErpLink { Unknown, LoggedIn, LoginNeeded }

public enum TrayPhase { Idle, Waiting, Running, Done, Failed }

public enum RunStep { Export, Plan, Fill }

/// <summary>채우는 중(알림 '채우는 중' · 상태 줄)</summary>
public sealed class RunView
{
    public string Day { get; set; } = "";
    public RunStep Step { get; set; }
    public int ReportsDone { get; set; }
    public int ReportsTotal { get; set; } = 6;
    /// <summary>사람이 누른 회차([지금 시작] · [지금 채우기] · [지금 다시] · [다시 하기]) — 입력으로 멈추지 않음</summary>
    public bool ByPerson { get; set; }
    public int MinutesLeft { get; set; }
    /// <summary>ERP 단계에서 [멈추기]를 누름</summary>
    public bool StopAsked { get; set; }
    public RunHow How { get; set; }
}

/// <summary>쉬기를 기다리는 중(알림 '기다리는 중')</summary>
public sealed class WaitView
{
    public string Day { get; set; } = "";
    public DateTimeOffset Since { get; set; }
}

/// <summary>다 채움(알림 '다 채움')</summary>
public sealed class DoneView
{
    public string Day { get; set; } = "";
    public int Cells { get; set; }
    /// <summary>직접 넣을 칸 수</summary>
    public int ManualCells { get; set; }
    /// <summary>엑셀이 없어 비운 칸 수</summary>
    public int BlankCells { get; set; }
    public int Warnings { get; set; }
}

/// <summary>못 함(알림 '못 함')</summary>
public sealed class FailView
{
    public string Day { get; set; } = "";
    public string Code { get; set; } = AutoErrors.Agent;
    public DateTimeOffset? RetryAt { get; set; }
    public int Left { get; set; }
    public bool Final { get; set; }
}

/// <summary>
/// 트레이 화면이 그리는 것 전부(TASK-6 ITrayView는 이것만 받아 그린다). 숫자 값 · 이름은 없고 칸 수 · 상태 · 번호만 있다
/// </summary>
public sealed class TrayState
{
    /// <summary>ErpAuto.props의 판(1.0.0)</summary>
    public static string ProductVersion { get; } =
        typeof(TrayState).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion ?? "0.0.0";

    public string Version { get; set; } = ProductVersion;
    public ErpAutoSettings Settings { get; set; } = ErpAutoSettings.Defaults();
    /// <summary>firstNowDone — 켜기를 켤 수 있나(AC-17002.6)</summary>
    public bool CanTurnOn { get; set; }
    public UisLink Uis { get; set; }
    public ErpLink Erp { get; set; }
    public DateTimeOffset? ErpCheckedAt { get; set; }
    /// <summary>상태 줄 '다음' 글(ScheduleText)</summary>
    public string NextLine { get; set; } = "";
    public TrayPhase Phase { get; set; }
    public RunView? Run { get; set; }
    public WaitView? Wait { get; set; }
    public DoneView? Done { get; set; }
    public FailView? Fail { get; set; }
    public IReadOnlyList<LogLine> Log { get; set; } = Array.Empty<LogLine>();
    public IReadOnlyList<CodeRow> Codes { get; set; } = Array.Empty<CodeRow>();
    /// <summary>코드 목록 받은 날(yyyy-MM-dd)</summary>
    public string? CodesAt { get; set; }
}

public enum UiCommandKind
{
    SaveSettings,
    TurnOn,
    TurnOff,
    FillNow,
    StartNow,
    SkipToday,
    Stop,
    RetryNow,
    RetryDay,
    OpenErpWindow,
    RefreshCodes,
    ImportSettings,
    ExportSettings,
    Exit,
}

/// <summary>화면이 내는 것(TASK-6 → TASK-7)</summary>
public sealed class UiCommand
{
    public UiCommandKind Kind { get; set; }
    /// <summary>SaveSettings</summary>
    public ErpAutoSettings? Settings { get; set; }
    /// <summary>RetryDay: yyyy-MM-dd</summary>
    public string? Day { get; set; }
    /// <summary>ImportSettings · ExportSettings: 사람이 고른 파일(트레이 안에서만 씀)</summary>
    public string? File { get; set; }

    public static UiCommand Of(UiCommandKind kind) => new() { Kind = kind };
}

/// <summary>트레이 화면(TASK-6). Show는 아무 스레드에서 불릴 수 있다 — 구현이 화면 스레드로 옮긴다</summary>
public interface ITrayView : IDisposable
{
    event Action<UiCommand>? Command;

    void Show(TrayState state);

    /// <summary>화면 고리를 돌린다(끝날 때까지 돌아오지 않음)</summary>
    void Run();
}

/// <summary>트레이 돌리기(TASK-7): 시간표 · 일꾼 · ERP 창 · 상태 · 기록</summary>
public interface ITrayRun : IDisposable
{
    event Action<TrayState>? Changed;

    void Start();

    void Handle(UiCommand command);
}

/// <summary>트레이 Program이 화면 · 돌리기 구현을 어셈블리에서 찾아 잇는다(TASK-6 · 7이 서로 몰라도 되게)</summary>
public static class TrayWiring
{
    /// <summary>T를 구현한 공개 클래스가 꼭 하나여야 한다(빈 생성자)</summary>
    public static T Create<T>(IEnumerable<Type> types) where T : class
    {
        var found = types
            .Where(t => t.IsClass && !t.IsAbstract && typeof(T).IsAssignableFrom(t) && t.GetConstructor(Type.EmptyTypes) != null)
            .ToList();
        if (found.Count != 1) throw new InvalidOperationException($"{typeof(T).Name} 구현이 {found.Count}개다(하나여야 함)");
        return (T)Activator.CreateInstance(found[0])!;
    }

    public static T Create<T>(Assembly assembly) where T : class => Create<T>(assembly.GetTypes());

    public static void Connect(ITrayView view, ITrayRun run)
    {
        view.Command += run.Handle;
        run.Changed += view.Show;
    }
}
