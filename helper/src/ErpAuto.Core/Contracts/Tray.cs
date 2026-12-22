using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;

namespace ErpAuto.Core.Contracts;

public enum UisLink { Unknown, Ok, NotRunning, NotLoggedIn }

public enum ErpLink { Unknown, LoggedIn, LoginNeeded }

/// <summary>RangeDone = [기간 채우기]가 끝남(알림 '기간 끝', 저절로 닫히지 않음)</summary>
public enum TrayPhase { Idle, Waiting, Running, Done, Failed, RangeDone }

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
    /// <summary>환자 줄을 볼 코드 수(남은 분 셈, AC-17016.2)</summary>
    public int Codes { get; set; }
    /// <summary>환자 줄을 어디까지 봤나(보고서 2, AC-17016.2)</summary>
    public RxStep? Rx { get; set; }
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
    /// <summary>직접 넣을 칸 수(AC-17016.3)</summary>
    public int ManualCells { get; set; }
    /// <summary>늘 있는 하나 말고 그날 더 직접 넣을 칸 이름</summary>
    public System.Collections.Generic.IReadOnlyList<string> ManualNames { get; set; } = System.Array.Empty<string>();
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

/// <summary>기간 채우기의 못 한 날 하나(날 · 까닭 번호)</summary>
public sealed class RangeFail
{
    public string Day { get; set; } = "";
    public string Code { get; set; } = AutoErrors.Agent;
}

/// <summary>
/// 기간 채우기(REQ-17023, 알림 '기간 채우는 중' · '기간 끝'). 날짜 · 수 · 까닭 번호만. 돌리기가 알릴 때마다 새로 만든다(화면이 읽는 동안 바뀌지 않게)
/// </summary>
public sealed class RangeView
{
    /// <summary>첫 날 · 끝 날(yyyy-MM-dd)</summary>
    public string Start { get; set; } = "";
    public string End { get; set; } = "";
    /// <summary>지금 몇째 날(1부터) · 날 수</summary>
    public int K { get; set; }
    public int N { get; set; }
    /// <summary>채운 날(진료 0건인 날 포함)</summary>
    public int Filled { get; set; }
    /// <summary>직접 넣을 칸이 늘 있는 하나보다 많이 남은 날이 있음(AC-17023.5)</summary>
    public bool MoreLeft { get; set; }
    /// <summary>ERP에서 확정돼 건너뛴 날</summary>
    public int Skipped { get; set; }
    public IReadOnlyList<RangeFail> Failed { get; set; } = Array.Empty<RangeFail>();
    /// <summary>안 한 날([멈추기]로 멈춘 날 · 두 날 잇달아 못 해 하지 않은 날)</summary>
    public IReadOnlyList<string> NotRun { get; set; } = Array.Empty<string>();
    public bool Finished { get; set; }

    /// <summary>[못 한 날 다시]로 다시 할 날: 못 한 날 + 안 한 날(옛날부터)</summary>
    public IReadOnlyList<string> RetryDays =>
        Failed.Select(f => f.Day).Concat(NotRun).Distinct(StringComparer.Ordinal).OrderBy(d => d, StringComparer.Ordinal).ToArray();
}

/// <summary>
/// 트레이 화면이 그리는 것 전부(TASK-6 ITrayView는 이것만 받아 그린다). 숫자 값 · 이름은 없고 칸 수 · 상태 · 번호만 있다
/// </summary>
public sealed class TrayState
{
    /// <summary>ErpAuto.props의 판</summary>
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
    /// <summary>기간 채우기 중이거나 끝난 뒤(다른 회차가 시작하면 null)</summary>
    public RangeView? Range { get; set; }
    public IReadOnlyList<LogLine> Log { get; set; } = Array.Empty<LogLine>();
    public IReadOnlyList<CodeRow> Codes { get; set; } = Array.Empty<CodeRow>();
    /// <summary>코드 목록 받은 날(yyyy-MM-dd)</summary>
    public string? CodesAt { get; set; }
    /// <summary>[의사랑에서 다시 받기]가 못 받은 까닭 번호(다음에 받으면 null, 파일에 두지 않음, AC-17015.7)</summary>
    public string? CodesFail { get; set; }
    /// <summary>CodesAt에 다 받은 날수(30 · 91 · 365, 일부만 · 엑셀 · 30일 목록이면 0, AC-17015.13)</summary>
    public int CodesDays { get; set; }
    /// <summary>[의사랑 코드 전부 가져오기]가 도는 중이면(AC-17015.12)</summary>
    public CodesRunView? CodesRun { get; set; }
    /// <summary>마지막 전부 가져오기 · 엑셀 불러오기의 끝(파일에 두지 않음, AC-17015.13)</summary>
    public CodesNote? CodesNote { get; set; }
    /// <summary>웹앱 병원과 짝이 맺어져 있나(spec uis-helper REQ-18102)</summary>
    public bool Paired { get; set; }
}

/// <summary>전부 가져오기 진행: Total 1 = 고른 기간을 한 번에, 4 = 1년을 3개월씩</summary>
public sealed class CodesRunView
{
    public int Done { get; set; }
    public int Total { get; set; } = 1;
    /// <summary>고른 날수(30 · 91 · 365)</summary>
    public int Days { get; set; } = 365;
    public DateTimeOffset StartedAt { get; set; }
}

public enum CodesNoteKind
{
    /// <summary>다 받음</summary>
    Done,
    /// <summary>일부 기간만 받음(Missing)</summary>
    Part,
    /// <summary>못 받음(Code)</summary>
    Fail,
    /// <summary>고른 엑셀이 기간별처방통계가 아님</summary>
    NotRx,
    /// <summary>고른 엑셀을 못 읽음</summary>
    Unreadable,
    /// <summary>고른 엑셀에 코드가 없음</summary>
    Empty,
}

public sealed class CodesNote
{
    public CodesNoteKind Kind { get; set; }
    /// <summary>코드 고르기에 보이는 수</summary>
    public int Count { get; set; }
    /// <summary>새로 들어온 수</summary>
    public int Added { get; set; }
    /// <summary>한도를 넘어 뺀 수</summary>
    public int Cut { get; set; }
    /// <summary>전부 가져오기로 고른 날수(엑셀이면 0)</summary>
    public int Days { get; set; }
    public string? Code { get; set; }
    public IReadOnlyList<DaySpan> Missing { get; set; } = Array.Empty<DaySpan>();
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
    /// <summary>[기간 채우기 시작]: Day ~ End(REQ-17023)</summary>
    FillRange,
    /// <summary>[못 한 날 다시]: Days(없으면 지난 기간의 못 한 날 · 안 한 날)</summary>
    RetryRange,
    /// <summary>[의사랑 코드 전부 가져오기](AC-17015.9)</summary>
    AllCodes,
    /// <summary>[엑셀에서 불러오기]: File(AC-17015.11)</summary>
    LoadCodes,
    /// <summary>[병원 연결 지우기]: 웹앱과 맺은 짝과 이 PC에 둔 불러온 자료(spec uis-helper AC-18102.4)</summary>
    ForgetClinic,
}

/// <summary>화면이 내는 것(TASK-6 → TASK-7)</summary>
public sealed class UiCommand
{
    public UiCommandKind Kind { get; set; }
    /// <summary>SaveSettings</summary>
    public ErpAutoSettings? Settings { get; set; }
    /// <summary>SaveSettings: 창이 보고 있던 설정. 이것과 같은 칸은 이 창에서 안 바꾼 것이라 저장된 값을 그대로 둔다(그 사이 웹에서 바꿨을 수 있음, AC-18114.3 · 18114.5)</summary>
    public ErpAutoSettings? Base { get; set; }
    /// <summary>RetryDay · FillNow · FillRange(시작): yyyy-MM-dd</summary>
    public string? Day { get; set; }
    /// <summary>FillRange: 끝 날 yyyy-MM-dd</summary>
    public string? End { get; set; }
    /// <summary>RetryRange: 다시 할 날들</summary>
    public IReadOnlyList<string>? Days { get; set; }
    /// <summary>ImportSettings · ExportSettings · LoadCodes: 사람이 고른 파일(트레이 안에서만 씀)</summary>
    public string? File { get; set; }

    /// <summary>AllCodes: 어제까지 받을 날수(30 · 91 · 365, AC-17015.15)</summary>
    public int Span { get; set; } = 365;

    public static UiCommand Of(UiCommandKind kind) => new() { Kind = kind };
}

/// <summary>트레이 화면(TASK-6). Show는 아무 스레드에서 불릴 수 있다 — 구현이 화면 스레드로 옮긴다</summary>
public interface ITrayView : IDisposable
{
    event Action<UiCommand>? Command;

    void Show(TrayState state);

    /// <summary>설정 창을 열어 앞으로 부른다(바탕화면 바로 가기 · 둘째 트레이, AC-17010.1 · 17019.9). 아무 스레드에서 불릴 수 있다</summary>
    void Open();

    /// <summary>화면 고리를 돌린다(끝날 때까지 돌아오지 않음)</summary>
    void Run();
}

/// <summary>트레이 돌리기(TASK-7): 시간표 · 일꾼 · ERP 창 · 상태 · 기록</summary>
public interface ITrayRun : IDisposable
{
    event Action<TrayState>? Changed;

    /// <summary>둘째 트레이가 설정 창을 열어 달라고 함(AC-17010.1)</summary>
    event Action? OpenAsked;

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
        run.OpenAsked += view.Open;
    }
}
