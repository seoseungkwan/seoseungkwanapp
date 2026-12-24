using System;
using System.Collections.Generic;
using System.IO;
using ErpAuto.Core.Contracts;
using Precheck.Core.Erp;

namespace ErpAuto.Tray.Run;

// 트레이 돌리기(spec erp-auto TASK-7)가 바깥과 닿는 자리. 시험은 가짜를, exe는 Windows.cs의 진짜를 넣는다

public interface IRunClock
{
    DateTimeOffset Now { get; }
}

/// <summary>마지막 사람 입력(GetLastInputInfo) · 잠김</summary>
public interface IIdleProbe
{
    DateTimeOffset LastInput { get; }
    bool Locked { get; }
}

/// <summary>도는 동안 잠들지 않게(SetThreadExecutionState)</summary>
public interface IAwake
{
    void Hold();
    void Release();
}

/// <summary>일꾼과 말하기(관 말 design.md 4절). 실패는 `{ Ok = false, Code }` 답으로 돌려준다</summary>
public interface IAgentLink
{
    /// <summary>date = export의 날짜 · codes-year의 날수(글자) · 그 밖은 null. rules = export에 실을 규칙(AC-17024.4)</summary>
    AgentReply Call(AgentCommand command, string? date, Action<AgentReply>? progress, IReadOnlyList<ExportRule>? rules = null, IReadOnlyList<ExportGroup>? treats = null);

    /// <summary>도는 일을 지금 멈춘다: 같은 관에 `cancel`, 못 쓰면 관을 끊는다(일꾼은 끊김을 cancel과 같이 함, AC-17011.8). 아무 스레드에서</summary>
    void Cancel();
}

/// <summary>트레이가 쥔 ERP 창(ErpWindow)</summary>
public interface IErpPort
{
    /// <summary>쪽지를 넣고 마감일지를 연다. 열었으면 null</summary>
    string? Open(string jobJson, FillOptions options);

    /// <summary>브라우저 맨 위 창을 초점 없이 최소화(SW_SHOWMINNOACTIVE)</summary>
    void Minimize();

    /// <summary>`report:`를 기다린다. 오지 않으면 null</summary>
    ErpReport? WaitReport(TimeSpan timeout);

    /// <summary>넣은 쪽지 스크립트를 지운다(쪽지 버림)</summary>
    void Drop();

    /// <summary>폰으로 채우기(FillOptions.Steps)의 걸음. 브라우저 읽기 스레드에서 오므로 받는 쪽은 거기서 이 창을 부르지 않는다(spec phone-erp-uis AC-20006.2)</summary>
    event Action<FillStep>? Stepped;

    /// <summary>폰으로 채우기가 결과 없이 끊겼다(창 닫힘 · 화면 죽음). Stepped와 같은 스레드에서 온다</summary>
    event Action? Lost;

    /// <summary>폰으로 채우기에 멈추기를 부탁한다: 채우는 중이면 그날 저장까지 하고 멈춘다. 아무 스레드에서(읽기 스레드는 뺌)</summary>
    void Halt();

    /// <summary>ERP 창을 앞으로 부른다(사람이 로그인하게)</summary>
    void ToFront();

    /// <summary>Target.getTargets의 탭 주소가 ERP로 시작하나. 창이 없으면 null</summary>
    bool? OnErp();

    /// <summary>창을 열거나 앞으로 부르지 않고 보기만: ERP 탭이 로그인된 화면이면 참, 로그인 화면이면 거짓, 탭이 없거나 못 보면 null</summary>
    bool? Signed();
}

/// <summary>%LOCALAPPDATA%\Seoseungkwan\ErpAuto 파일들</summary>
public interface IRunStore
{
    ErpAutoSettings ReadSettings();
    void WriteSettings(ErpAutoSettings s);
    ErpAutoState ReadState(string today);
    void WriteState(ErpAutoState st, string today);
    void Append(LogLine line);
    IReadOnlyList<LogLine> Log { get; }
    /// <summary>codes.json · held.json 같은 작은 글 파일(이름만, 경로 아님)</summary>
    string? ReadText(string name);
    void WriteText(string name, string text);
}

public sealed class RunParts
{
    public IRunClock Clock { get; set; } = new SystemClock();
    public IIdleProbe Idle { get; set; } = null!;
    public IAwake Awake { get; set; } = null!;
    public IAgentLink Agent { get; set; } = null!;
    public IErpPort Erp { get; set; } = null!;
    public IRunStore Store { get; set; } = null!;
    /// <summary>시간표 뮤텍스 `Global\Seoseungkwan.ErpAuto.Schedule`를 쥐었나(AC-17010.2)</summary>
    public Func<bool> OwnSchedule { get; set; } = () => true;
    /// <summary>쪽지 번호 뒤 무작위 8자</summary>
    public Func<string> Random8 { get; set; } = JobId.Random8;
}

public sealed class SystemClock : IRunClock
{
    public DateTimeOffset Now => DateTimeOffset.Now;
}

/// <summary>설치 자리 · 데이터 자리(AC-17013.6)</summary>
public static class TrayPaths
{
    public static string DataDir(string localAppData) => Path.Combine(localAppData, "Seoseungkwan", "ErpAuto");

    /// <summary>`%LOCALAPPDATA%\Seoseungkwan\ErpAuto\erp-browser\<chrome|edge>`</summary>
    public static string ErpProfile(string localAppData, string kind) => Path.Combine(DataDir(localAppData), "erp-browser", kind);
}
