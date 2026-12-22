using System;
using System.Threading;

namespace ErpAuto.Fstat;

/// <summary>일꾼이 아는 FStat 운전기 틀(design.md 6절). 시험은 가짜 운전기를 끼운다</summary>
/// <summary>기간별처방통계 위쪽 표의 세로 밀림 막대에서 누를 자리: 막대 아래 빈 곳(한 쪽) · 위 화살표(조금)</summary>
public enum RxMove { PageDown, LineUp }

public interface IFstatDriver
{
    /// <summary>FStat이 떠 있나 · 판 · 화면 지문(AC-17011.1). 아무것도 누르지 않는다</summary>
    FstatCheck Check();

    /// <summary>보고서 하나(1 ~ 6)를 그날 하루로 검색해 저장 창으로 <paramref name="folder"/>에 받고 그 경로를 돌려준다. 실패는 <see cref="FstatException"/></summary>
    string Export(int report, string date, string folder, CancellationToken cancel);

    /// <summary>
    /// 보고서 2(기간별처방통계) 위쪽 표를 <paramref name="from"/> ~ <paramref name="to"/>로 검색해 받는다(AC-17015.9). 한도는 <paramref name="limit"/>.
    /// <paramref name="settle"/>이 0보다 크면 시작 전에 앞 검색이 끝나고 모르는 창이 닫히기를 그만큼까지 기다리고, 안 끝나면 단계 busy로 던진다
    /// </summary>
    string ExportSpan(string from, string to, string folder, TimeSpan limit, TimeSpan settle, CancellationToken cancel);

    /// <summary>보고서 4 · 6만: 위 표 줄 <paramref name="row"/>(0 ~ 4)를 한 번 클릭하고 아래 표를 다시 받는다. 클릭 조건이 한도 안에 안 맞으면 누르지 않고 null(AC-17022.5)</summary>
    string? PickRow(int report, int row, string folder, CancellationToken cancel);

    /// <summary>위쪽 표(보고서 3 · 5)를 검색하지 않고 지금 화면 그대로 다시 받는다(AC-17022.10). 그 짝의 아래쪽 표를 받은 바로 뒤에만 부른다</summary>
    string Again(int report, string folder, CancellationToken cancel);

    // 같이 있으면 세지 않을 처방(REQ-17024): 보고서 2를 받은 바로 뒤, 그 창이 그대로 떠 있을 때만 부른다

    /// <summary>기간별처방통계 위쪽 표에서 온전히 보이는 줄 수</summary>
    int RxVisible(CancellationToken cancel);

    /// <summary>위쪽 표의 보이는 줄 하나(맨 위 = 0)를 한 번 누른다. 조건(AC-17022.5)이 한도 안에 안 맞으면 누르지 않고 false</summary>
    bool RxClick(int slot, CancellationToken cancel);

    /// <summary>위쪽 표의 세로 밀림 막대를 한 번 누른다. 막대가 없거나 조건이 한도 안에 안 맞으면 false</summary>
    bool RxScroll(RxMove move, CancellationToken cancel);

    /// <summary>아래쪽 표 하나를 받는다: 오른쪽(환자 줄) 또는 왼쪽(날짜별 합, 환자 정보 없음)</summary>
    string RxExport(bool patients, string folder, CancellationToken cancel);

    // 자료 불러오기(spec uis-helper REQ-18103 · 18104). 표 이름은 FstatReports.Pull, 사유 창 글은 FstatNames.PullReason

    /// <summary>
    /// 보고서 표 하나를 그 기간으로 검색해 받는다. 검색한 뒤 두 날짜 칸이 부탁한 기간이 아니면(화면이 바꿈) 받지 않고 E-AUTO-UIS-DATE-SET.
    /// 앞 부탁이 검색 도중에 끝났으면 그 검색이 끝나기를 5분까지 먼저 기다린다
    /// </summary>
    string Sheet(string report, bool lower, string from, string to, string folder, TimeSpan limit, CancellationToken cancel);

    /// <summary>
    /// 검색하지 않고 위쪽 표 줄 <paramref name="row"/>(0 ~ 4)를 한 번 눌러 아래쪽 표를 다시 받는다. 지금 화면이 그 보고서 · 그 기간으로 <see cref="Sheet"/>가
    /// 마지막에 검색한 것이 아니거나 클릭 조건이 한도 안에 안 맞으면 누르지 않고 null
    /// </summary>
    string? SheetRow(string report, int row, string from, string to, string folder, CancellationToken cancel);

    /// <summary><see cref="RxExport"/>와 같은 표를 불러오기로 받는다(기간이라 저장을 더 오래 기다림)</summary>
    string SheetSlip(bool patients, string folder, CancellationToken cancel);

    /// <summary>
    /// 저절로 불러올 때만(spec uis-helper AC-18118.3): 사람이 쓰기 시작했으면 참. 누르기 바로 앞마다 보고 참이면 누르지 않고 E-AUTO-CANCELLED로 던진다.
    /// 이미 누른 저장은 끝까지 한다. null(ERP 회차 · 버튼 불러오기)이면 보지 않는다
    /// </summary>
    Func<bool>? Interrupted { get; set; }

    /// <summary>운전기가 마지막으로 넣은 입력(클릭) 시각(유닉스 ms, 없으면 0)</summary>
    long LastInputAt { get; }

    /// <summary>입력을 넣을 때마다 그 시각</summary>
    event Action<long>? InputSent;
}

public sealed class FstatCheck
{
    public FstatCheck(string fstat, string? version, bool screen, string? why = null)
    {
        Fstat = fstat;
        Version = version;
        Screen = screen;
        Why = why;
    }

    /// <summary>안 된 까닭(정해 둔 낱말): process · window · toolbar · tree · menus. 맞으면 null</summary>
    public string? Why { get; }

    /// <summary>running · login · none</summary>
    public string Fstat { get; }
    public string? Version { get; }
    public bool Screen { get; }
}

public static class FstatCodes
{
    public const string Login = "E-AUTO-UIS-LOGIN";
    public const string Screen = "E-AUTO-UIS-SCREEN";
    public const string Window = "E-AUTO-UIS-WINDOW";
    public const string DateSet = "E-AUTO-UIS-DATE-SET";
    public const string Save = "E-AUTO-UIS-SAVE";
    public const string Slow = "E-AUTO-UIS-SLOW";
    public const string Cancelled = "E-AUTO-CANCELLED";
    /// <summary>의사랑 백업이 끝나기를 한도까지 기다렸는데 안 끝남</summary>
    public const string Backup = "E-AUTO-UIS-BACKUP";
}

/// <summary>번호만 싣는 실패(글 · 경로 · 예외 글 없음, AC-17012.5)</summary>
public sealed class FstatException : Exception
{
    public FstatException(string code) : base(code) { Code = code; }
    public string Code { get; }
    /// <summary>멈춘 단계(정해 둔 낱말: attach · attach-process · attach-window · attach-toolbar · attach-tree · attach-menus ·
    /// menu · tree · form · cond-dura · cond-pickers · cond-oi · cond-cli · search · excel · save-open · save-name · save-press · save-confirm · save-read · click · busy). 글 · 값 없음</summary>
    public string? Step { get; internal set; }
}

public sealed class FstatOptions
{
    public string ProcessName { get; set; } = "FStat";
    /// <summary>보고서 하나 한도(AC-17011.8)</summary>
    public TimeSpan ReportLimit { get; set; } = TimeSpan.FromMinutes(2);
    /// <summary>클릭 조건을 기다리는 한도(AC-17022.5)</summary>
    public TimeSpan ClickWait { get; set; } = TimeSpan.FromSeconds(30);
    /// <summary>저장 창이 뜨고 파일이 생기기를 기다리는 한도</summary>
    public TimeSpan SaveWait { get; set; } = TimeSpan.FromSeconds(15);
    /// <summary>기간 검색(codes-year)의 저장 기다림: 표가 길다(AC-17015.9)</summary>
    public TimeSpan SpanSaveWait { get; set; } = TimeSpan.FromSeconds(60);
    /// <summary>의사랑 백업 알림이 사라지기를 기다리는 한도 · 보는 간격</summary>
    public TimeSpan BackupWait { get; set; } = TimeSpan.FromMinutes(30);
    public TimeSpan BackupPoll { get; set; } = TimeSpan.FromSeconds(2);
    /// <summary>사람이 마우스 · 키를 안 쓴 시간</summary>
    public Func<TimeSpan> IdleTime { get; set; } = Native.IdleTime;
    /// <summary>마지막 입력 틱(GetLastInputInfo)</summary>
    public Func<uint> LastInputTick { get; set; } = Native.LastInputTick;
    /// <summary>단계마다(시험용): menu · tree · form · cond-dura · cond-pickers · cond-oi · cond-cli · search · excel · save-open · save-name · save-press · save-confirm · save-read · click</summary>
    public Action<string>? Stepped { get; set; }
}
