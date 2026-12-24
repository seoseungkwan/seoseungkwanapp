using System;
using System.Collections.Generic;

namespace Precheck.Core.Input;

/// <summary>
/// 비트 화면과의 경계. 윈도우에서는 Precheck.Windows.UChartAutomation(FlaUI·Win32), 시험에서는 가짜.
/// 메모 칸을 바꾸는 길은 ReplaceMemoSelection·SetMemoValue 둘뿐이고 InputRunner(MemoWriter)만 부른다.
/// 비트를 켜고 내원내역을 여는 길은 OpenVisits 하나이고, 지문을 보기 전에 한 번만 부른다(bit-open REQ-19601).
/// 내원내역의 두 날짜 칸을 고치는 길은 SetListPeriod 하나이고, [확인] 뒤 첫 사람 앞에서 한 번만 부른다(input-period REQ-19101).
/// </summary>
public interface IChartUi : IDisposable
{
    /// <summary>외래진료실이 꺼져 있으면 켜고, 내원내역이 없으면 [외래환자]를 눌러 연다(VisitsOpener). 열렸으면 null, 못 열었으면 까닭. stop이 참이면 그 뒤로 켜거나 누르지 않고 끝낸다.</summary>
    string? OpenVisits(Func<bool> stop, Action? opening = null);

    /// <summary>지문 읽기. 읽기만 한다(확인 창 전에 부른다).</summary>
    FingerprintResult CheckFingerprint();

    /// <summary>저장 안 한 처방 창이 떠 있는가. 읽기만 한다.</summary>
    bool HasUnsavedRxDialog();

    /// <summary>
    /// 저장 안 한 처방 창의 [확인]을 누르고, 창이 닫히고 화면이 자리 잡을 때까지 기다린다(AC-017.12). 못 누르면([확인] 단추가 없음) false다. [취소]를 누르는 길은 없다.
    /// 입력 묶음 안에서만 부른다. 쓰다 멈춘 사람과 같은 묶음의 그 뒷사람이면 부르지 않는다.
    /// </summary>
    bool PressUnsavedRxOk();

    /// <summary>내원내역에서 차트번호로 찾아 그 진료일의 내원을 연다(원본 OpenPatientRange). pressUnsavedRx가 false면(쓰다 멈춘 사람과 같은 묶음의 그 뒷사람) 저장 안 한 처방 창을 누르지 않고 UnsavedRx로 끝난다(AC-017.12).</summary>
    ChartOpenResult OpenPatient(string chart, string name, string date, bool pressUnsavedRx);

    /// <summary>외래진료실 창과 칸을 찾아 둔다(원본 Locate). 아래 읽기·쓰기는 찾아 둔 칸을 쓴다.</summary>
    ChartLocate Locate();

    /// <summary>찾아 둔 칸에서 지금 화면의 환자·진료일을 읽는다(원본 CheckRange의 재료).</summary>
    ChartRead ReadTarget();

    /// <summary>내원내역의 조회 기간·처방코드 칸(원본 ReadListFilter).</summary>
    ListFilter ReadListFilter();

    /// <summary>
    /// 내원내역의 시작 · 끝 날짜 칸을 이 기간으로 맞추고 [검색]을 눌러 목록까지 그 기간으로 바꾼다(input-period AC-19101.6, bit-open REQ-19602). 맞췄으면 null, 못 맞췄으면 까닭.
    /// stop이 참이면 다음 키 · 단추를 보내지 않고 끝낸다. 검색 종류는 '차트번호', 검색 칸은 빈칸이 된다. 처방코드 · 상병과 그 밖의 거르기는 고치지 않는다.
    /// </summary>
    string? SetListPeriod(string from, string to, Func<bool> stop);

    /// <summary>메모 칸 글. 읽지 못했으면 null이다. 빈칸과 다르다.</summary>
    string? ReadMemo();

    bool IsMemoEditable();

    /// <summary>메모 칸 전체 선택(원본 EM_SETSEL). 글은 바꾸지 않는다.</summary>
    void SelectAllMemo();

    /// <summary>선택한 곳을 바꾼다(원본 EM_REPLACESEL).</summary>
    void ReplaceMemoSelection(string text);

    bool IsValuePatternSupported();

    /// <summary>값 패턴으로 쓴다(원본 ValuePattern.SetValue). EM_REPLACESEL이 안 먹었을 때만.</summary>
    void SetMemoValue(string text);

    /// <summary>
    /// 임시저장 단추를 누르고 0.7초 쉰다. 못 누르면 false. 그동안 saved가 참이면(비트 DB와 화면 칸이 넣은 글과 같음) 일찍 끝낸다(SaveWait, memo-input-speed AC-18304.1).
    /// </summary>
    bool ClickSave(Func<bool> saved);

    /// <summary>저장을 누른 때부터 0.7초가 되도록 남은 만큼만 쉰다(AC-18304.4). 이미 지났으면 바로 돌아온다.</summary>
    void RestAfterSave();

    /// <summary>메모 칸 글이 바라는 글이 되기를 3초까지 기다린다(memo-input-speed AC-18306.5). 기다리는 동안 화면이 바뀔 수 있어 글은 주지 않는다: 부르는 쪽이 환자를 다시 확인하고 읽는다.</summary>
    void WaitMemo(Func<string?, bool> expected);

    /// <summary>이 묶음의 빠른 길 재료(memo-input-speed). 사람을 열기 전에 한 번 준다. 주지 않으면 지금 방식이다.</summary>
    void UsePace(InputPace pace);
}

public enum ChartOpenKind
{
    Opened,
    Failed,
    UnsavedRx,
    UiChanged,
}

/// <summary>환자 열기 결과. Message는 원본 문구다(건너뜀 이유·fatal 판단에 쓴다).</summary>
public sealed class ChartOpenResult
{
    private static readonly string[] NoFields = new string[0];

    private ChartOpenResult(ChartOpenKind kind, string message, IReadOnlyList<string> fields, bool viewMode = false)
    {
        Kind = kind;
        Message = message ?? "";
        Fields = fields;
        ViewMode = viewMode;
    }

    public ChartOpenKind Kind { get; }
    public string Message { get; }
    public IReadOnlyList<string> Fields { get; }

    /// <summary>이 사람을 여는 동안 조회 모드 안내창을 눌렀다(AC-036.4). 메모 칸이 입력을 받지 않으면 그 사람만 확인 필요다(AC-036.5).</summary>
    public bool ViewMode { get; }

    /// <summary>안내창을 눌렀다는 표시만 더한 복사본.</summary>
    public ChartOpenResult InViewMode() => new ChartOpenResult(Kind, Message, Fields, true);

    public static ChartOpenResult Opened(string message) => new ChartOpenResult(ChartOpenKind.Opened, message, NoFields);

    public static ChartOpenResult Failed(string message) => new ChartOpenResult(ChartOpenKind.Failed, message, NoFields);

    public static ChartOpenResult UnsavedRx(string message) => new ChartOpenResult(ChartOpenKind.UnsavedRx, message, NoFields);

    public static ChartOpenResult UiChanged(string message, IReadOnlyList<string> fields) => new ChartOpenResult(ChartOpenKind.UiChanged, message, fields);
}

/// <summary>외래진료실 찾기 결과. Fields는 없거나 여럿인 칸 ID.</summary>
public sealed class ChartLocate
{
    private static readonly string[] NoFields = new string[0];

    private ChartLocate(bool ok, string? error, IReadOnlyList<string> fields)
    {
        Ok = ok;
        Error = error;
        Fields = fields;
    }

    public bool Ok { get; }
    public string? Error { get; }
    public IReadOnlyList<string> Fields { get; }

    public static ChartLocate Found() => new ChartLocate(true, null, NoFields);

    public static ChartLocate NotFound(string error) => new ChartLocate(false, error, NoFields);

    public static ChartLocate Missing(string error, IReadOnlyList<string> fields) => new ChartLocate(false, error, fields);
}

/// <summary>지금 화면의 환자·진료일. Owned는 칸들이 등록한 비트 프로세스 것인가(원본 OwnsControls).</summary>
public sealed class ChartRead
{
    public ChartRead(bool owned, string chart, string name, string? identityError, string? workDate, string? workDateError)
    {
        Owned = owned;
        Chart = chart ?? "";
        Name = name ?? "";
        IdentityError = identityError;
        WorkDate = workDate;
        WorkDateError = workDateError;
    }

    public bool Owned { get; }
    public string Chart { get; }
    public string Name { get; }
    public string? IdentityError { get; }

    /// <summary>열린 내원의 진료일(dtpWorkDate). 못 읽으면 null.</summary>
    public string? WorkDate { get; }

    public string? WorkDateError { get; }
}

/// <summary>
/// 내원내역의 조회 기간(원본 range_bridge ListFilter). Code는 처방코드 칸, 칸이 없으면 null. CodeExcept는 제외 체크, 칸이 없거나 못 읽으면 null(AC-036.2).
/// Elsewhere는 날짜 칸이 잠겨 있고 지금 목록(창 제목)의 기간이 칸과 다르다는 뜻이다: [당일]처럼 본 목록이라 칸만으로는 어느 날을 찾을지 모른다(2026-12-24 실제 비트).
/// </summary>
public sealed class ListFilter
{
    public ListFilter(string? from, string? to, string? code, bool? codeExcept, string? error, bool elsewhere = false)
    {
        From = from;
        To = to;
        Code = code;
        CodeExcept = codeExcept;
        Error = error;
        Elsewhere = elsewhere;
    }

    public bool Elsewhere { get; }

    public string? From { get; }
    public string? To { get; }
    public string? Code { get; }
    public bool? CodeExcept { get; }
    public string? Error { get; }
}

/// <summary>화면의 환자(원본 ReadIdentity).</summary>
public sealed class ChartIdentity
{
    public ChartIdentity(string chart, string name, string? error)
    {
        Chart = chart ?? "";
        Name = name ?? "";
        Error = error;
    }

    public string Chart { get; }
    public string Name { get; }
    public string? Error { get; }
}
