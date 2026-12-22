using System;
using System.Collections.Generic;

namespace ErpAuto.Core.Contracts;

/// <summary>
/// 까닭 번호와 글(spec erp-auto design.md 9절 표). '지금 글'은 알림 본문 · 다시 할 것이 남은 기록 줄,
/// '지난 글'은 끝난 실패 기록 줄 · 마지막 알림, '짧은 글'은 기록 '자세히' 3번
/// </summary>
public static class AutoErrors
{
    public const string UisLogin = "E-AUTO-UIS-LOGIN";
    public const string UisScreen = "E-AUTO-UIS-SCREEN";
    /// <summary>의사랑 백업 안내 창('백업이 진행 중')이 30분 넘게 떠 있음(2026-12-19 의원 PC)</summary>
    public const string UisBackup = "E-AUTO-UIS-BACKUP";
    /// <summary>화면 다름의 단계(운전기 단계 이름 → 번호, 2026-12-19 의원 PC 첫 돌림이 어느 단계인지 몰라 더함). 단계 이름은 정한 낱말뿐</summary>
    public static readonly IReadOnlyDictionary<string, (string Code, string Where)> ScreenSteps = new Dictionary<string, (string, string)>
    {
        ["attach-menus"] = ("E-AUTO-UIS-SCREEN-MENU", "위 단추 줄"),
        ["attach-tree"] = ("E-AUTO-UIS-SCREEN-TREE", "왼쪽 목록"),
        ["menu"] = ("E-AUTO-UIS-SCREEN-MENU", "위 단추 줄"),
        ["tree"] = ("E-AUTO-UIS-SCREEN-TREE", "왼쪽 목록"),
        ["form"] = ("E-AUTO-UIS-SCREEN-FORM", "보고서 창"),
        ["cond-dura"] = ("E-AUTO-UIS-SCREEN-COND-DURA", "검색 기간 칸"),
        ["cond-pickers"] = ("E-AUTO-UIS-SCREEN-COND-DATE", "날짜 칸"),
        ["cond-oi"] = ("E-AUTO-UIS-SCREEN-COND-OI", "외래 · 입원 칸"),
        ["cond-cli"] = ("E-AUTO-UIS-SCREEN-COND-CLI", "진료실 칸"),
        ["search"] = ("E-AUTO-UIS-SCREEN-SEARCH", "검색 단추"),
        ["excel"] = ("E-AUTO-UIS-SCREEN-EXCEL", "엑셀 단추"),
    };

    /// <summary>운전기 단계가 있으면 단계 번호, 없으면 그대로</summary>
    public static string ScreenAt(string code, string? step) =>
        code == UisScreen && step != null && ScreenSteps.TryGetValue(step, out var s) ? s.Code : code;

    /// <summary>저장 단계(운전기 단계 이름 → 번호, AC-17011.16). save-confirm(같은 이름 확인 창)은 E-AUTO-UIS-SAVE 그대로</summary>
    private static readonly IReadOnlyDictionary<string, string> SaveSteps = new Dictionary<string, string>
    {
        ["save-open"] = "E-AUTO-UIS-SAVE-OPEN",
        ["save-name"] = "E-AUTO-UIS-SAVE-NAME",
        ["save-press"] = "E-AUTO-UIS-SAVE-FILE",
        ["save-read"] = "E-AUTO-UIS-READ",
    };

    /// <summary>운전기 번호 + 선 단계 → 관 번호: 화면 다름 · 저장 못 함만 단계로 가르고 나머지는 그대로</summary>
    public static string StepAt(string code, string? step) =>
        code == UisSave && step != null && SaveSteps.TryGetValue(step, out var save) ? save : ScreenAt(code, step);

    /// <summary>받은 환자 엑셀이 PC에 남았을 수 있음: 회차 · 기간을 바로 멈추고 '멈춤' · '기다림'으로 덮지 않는다(AC-17012.6 · 17011.16)</summary>
    public static bool MayRemain(string? code) => code == UisLeft || code == UisSaveFile;

    /// <summary>화면 다름(단계 번호 포함)</summary>
    public static bool IsScreen(string? code) => code != null && (code == UisScreen || code.StartsWith(UisScreen + "-", StringComparison.Ordinal));
    public const string UisWindow = "E-AUTO-UIS-WINDOW";
    public const string UisDateSet = "E-AUTO-UIS-DATE-SET";
    public const string UisSave = "E-AUTO-UIS-SAVE";
    /// <summary>[저장]을 눌렀는데 받는 폴더에 파일이 없음(다운로드 폴더에 저장됐을 수 있음)</summary>
    public const string UisSaveFile = "E-AUTO-UIS-SAVE-FILE";
    /// <summary>저장된 엑셀을 열지 못함</summary>
    public const string UisRead = "E-AUTO-UIS-READ";
    /// <summary>받은 엑셀을 비우지도 지우지도 못함(환자 줄이 남음)</summary>
    public const string UisLeft = "E-AUTO-UIS-LEFT";
    public const string UisSlow = "E-AUTO-UIS-SLOW";
    public const string UisFormat = "E-AUTO-UIS-FORMAT";
    public const string UisWrongDay = "E-AUTO-UIS-WRONG-DAY";
    public const string NoValues = "E-AUTO-NO-VALUES";
    public const string ErpLogin = "E-AUTO-ERP-LOGIN";
    public const string ErpStopped = "E-AUTO-ERP-STOPPED";
    public const string ErpSave = "E-AUTO-ERP-SAVE";
    public const string ErpBlocked = "E-AUTO-ERP-BLOCKED";
    /// <summary>ERP에 안내 창이 떠 있음</summary>
    public const string ErpDialog = "E-AUTO-ERP-DIALOG";
    /// <summary>본사 열람처럼 저장할 수 없는 아이디</summary>
    public const string ErpReadOnly = "E-AUTO-ERP-READ-ONLY";
    /// <summary>ERP 화면에서 넣을 칸을 못 찾음(그날은 아무 칸도 안 바꿈)</summary>
    public const string ErpCells = "E-AUTO-ERP-CELLS";
    public const string ErpButton = "E-AUTO-ERP-BUTTON";
    public const string ErpDate = "E-AUTO-ERP-DATE";
    /// <summary>앞 회차 저장 실패 등으로 저장 안 한 입력이 남아 있음(사람이 적다 만 것일 수 있어 버리지 않는다)</summary>
    public const string ErpDraft = "E-AUTO-ERP-DRAFT";
    public const string ErpTodayOnly = "E-AUTO-ERP-TODAY-ONLY";
    public const string ErpPage = "E-AUTO-ERP-PAGE";
    public const string ErpHospital = "E-AUTO-ERP-HOSPITAL";
    public const string NotIdle = "E-AUTO-NOT-IDLE";
    public const string Locked = "E-AUTO-LOCKED";
    public const string Busy = "E-AUTO-BUSY";
    public const string Agent = "E-AUTO-AGENT";
    public const string Folder = "E-AUTO-FOLDER";
    public const string Cancelled = "E-AUTO-CANCELLED";
    public const string DateRange = "E-AUTO-DATE-RANGE";
    public const string PipeBad = "E-AUTO-PIPE-BAD";
    public const string PipePeer = "E-AUTO-PIPE-PEER";
    public const string UpdateOld = "E-AUTO-UPDATE-OLD";
    public const string UpdateProduct = "E-AUTO-UPDATE-PRODUCT";
    public const string UpdateBad = "E-AUTO-UPDATE-BAD";
    // 자료 불러오기(spec uis-helper): 부탁 하나 · 처방 하나를 못 받은 까닭
    /// <summary>이름 · 총투여량이 같은 처방이 둘 이상이라 어느 줄인지 못 정함</summary>
    public const string PullTwin = "E-AUTO-PULL-TWIN";
    /// <summary>눌렀지만 아래 표가 그 처방인지 확인되지 않음</summary>
    public const string PullUnsure = "E-AUTO-PULL-UNSURE";
    /// <summary>누를 조건이 안 맞아 줄을 누르지 않음</summary>
    public const string PullRow = "E-AUTO-PULL-ROW";
    /// <summary>[지금 채우기]를 한 번도 안 끝낸 도우미를 웹에서 켜려 함(spec uis-helper AC-18114.3 · erp-auto AC-17002.6)</summary>
    public const string First = "E-AUTO-FIRST";

    private sealed class Texts
    {
        public Texts(string now, string past, string shortText, bool retry)
        {
            Now = now;
            Past = past;
            Short = shortText;
            Retry = retry;
        }

        public string Now { get; }
        public string Past { get; }
        public string Short { get; }
        public bool Retry { get; }
    }

    private const string AgentNow = "의사랑을 누르는 도우미를 켜지 못했어요. 프로그램을 다시 깔아 주세요";
    private const string AgentPast = "의사랑을 누르는 도우미를 켜지 못했어요";
    private const string AgentShort = "도우미 못 켬";

    private static Texts Same(string text, string shortText, bool retry) => new(text, text, shortText, retry);

    private static readonly Dictionary<string, Texts> Table = new()
    {
        [UisLogin] = new("의사랑 통계에 로그인이 안 돼 있어요", "의사랑 통계에 로그인이 안 돼 있었어요", "의사랑 통계 로그인 안 됨", true),
        [UisScreen] = Same("의사랑 통계 화면이 달라 누르지 않았어요", "의사랑 통계 화면 다름", false),
        ["E-AUTO-UIS-SCREEN-MENU"] = Same("의사랑 통계 화면이 달라 누르지 않았어요(위 단추 줄)", "화면 다름(위 단추 줄)", false),
        ["E-AUTO-UIS-SCREEN-TREE"] = Same("의사랑 통계 화면이 달라 누르지 않았어요(왼쪽 목록)", "화면 다름(왼쪽 목록)", false),
        ["E-AUTO-UIS-SCREEN-FORM"] = Same("의사랑 통계 화면이 달라 누르지 않았어요(보고서 창)", "화면 다름(보고서 창)", false),
        ["E-AUTO-UIS-SCREEN-COND-DURA"] = Same("의사랑 통계 화면이 달라 누르지 않았어요(검색 기간 칸)", "화면 다름(검색 기간 칸)", false),
        ["E-AUTO-UIS-SCREEN-COND-DATE"] = Same("의사랑 통계 화면이 달라 누르지 않았어요(날짜 칸)", "화면 다름(날짜 칸)", false),
        ["E-AUTO-UIS-SCREEN-COND-OI"] = Same("의사랑 통계 화면이 달라 누르지 않았어요(외래 · 입원 칸)", "화면 다름(외래 · 입원 칸)", false),
        ["E-AUTO-UIS-SCREEN-COND-CLI"] = Same("의사랑 통계 화면이 달라 누르지 않았어요(진료실 칸)", "화면 다름(진료실 칸)", false),
        ["E-AUTO-UIS-SCREEN-SEARCH"] = Same("의사랑 통계 화면이 달라 누르지 않았어요(검색 단추)", "화면 다름(검색 단추)", false),
        ["E-AUTO-UIS-SCREEN-EXCEL"] = Same("의사랑 통계 화면이 달라 누르지 않았어요(엑셀 단추)", "화면 다름(엑셀 단추)", false),
        [UisBackup] = new("의사랑이 백업 중이라 기다리다 멈췄어요", "의사랑이 백업 중이라 기다리다 멈췄었어요", "의사랑 백업 중", true),
        [UisWindow] = Same("의사랑 통계에 모르는 창이 떠서 멈췄어요", "모르는 창", true),
        [UisDateSet] = Same("의사랑 통계에 날짜를 넣지 못했어요", "날짜 못 넣음", true),
        [UisSave] = Same("의사랑 엑셀을 저장하지 못했어요", "엑셀 저장 못 함", true),
        ["E-AUTO-UIS-SAVE-OPEN"] = Same("의사랑 엑셀 저장 창이 뜨지 않았어요", "저장 창 안 뜸", true),
        ["E-AUTO-UIS-SAVE-NAME"] = Same("의사랑 저장 창에 파일 이름을 넣지 못했어요", "파일 이름 못 넣음", true),
        // 다시 하면 다운로드 폴더에 환자 엑셀이 또 쌓일 수 있어 저절로 다시 하지 않는다
        [UisSaveFile] = Same("의사랑에서 [저장]을 눌렀는데 엑셀이 안 생겼어요. 다운로드 폴더에 남은 엑셀이 없는지 봐 주세요", "저장했는데 파일 없음", false),
        [UisRead] = Same("받은 엑셀을 열지 못했어요", "엑셀 못 엶", true),
        [UisLeft] = Same("받은 엑셀을 지우지 못했어요. 한셀 · 엑셀을 모두 닫아 주세요", "엑셀 못 지움", true),
        [UisSlow] = new("의사랑 통계가 응답하지 않아요", "의사랑 통계가 응답하지 않았어요", "의사랑 통계 응답 없음", true),
        [UisFormat] = Same("받은 엑셀 꼴을 읽지 못했어요", "엑셀 꼴 모름", true),
        [UisWrongDay] = Same("받은 엑셀 날짜가 달라 쓰지 않았어요", "엑셀 날짜 다름", true),
        [NoValues] = new("받은 엑셀에 채울 숫자가 없어요", "받은 엑셀에 채울 숫자가 없었어요", "채울 숫자 없음", true),
        [ErpLogin] = new("ERP 로그인이 풀렸어요. ERP 창에서 한 번 로그인해 주세요", "ERP 로그인이 풀려 있었어요", "ERP 로그인 풀림", true),
        [ErpStopped] = new("ERP 창이 응답하지 않아요", "ERP 창이 응답하지 않았어요", "ERP 창 응답 없음", true),
        [ErpSave] = new("ERP에 저장하지 못한 날이 있어요", "ERP에 저장하지 못한 날이 있었어요", "ERP 저장 못 함", true),
        [ErpBlocked] = Same("ERP 화면이 막혀 채우지 못했어요", "ERP 화면 막힘", true),
        [ErpDialog] = new("ERP에 안내 창이 떠 있어 채우지 못했어요. ERP 창에서 닫아 주세요", "ERP에 안내 창이 떠 있어 채우지 못했어요", "ERP 안내 창", true),
        [ErpReadOnly] = Same("저장할 수 없는 ERP 아이디라 채우지 못했어요", "ERP 읽기 전용", false),
        [ErpCells] = Same("ERP 화면에서 넣을 칸을 찾지 못해 채우지 않았어요", "ERP 칸 못 찾음", true),
        [ErpButton] = Same("ERP 화면에서 저장 단추를 찾지 못해 채우지 않았어요", "ERP 저장 단추 없음", true),
        [ErpDate] = Same("채우는 동안 ERP 날짜가 바뀌어 멈췄어요", "ERP 날짜 바뀜", true),
        [ErpDraft] = new("ERP에 저장 안 한 입력이 남아 있어 채우지 못했어요. ERP 창에서 [되살린 입력 버리기]를 눌러 주세요", "ERP에 저장 안 한 입력이 남아 있어 채우지 못했어요", "ERP 저장 안 한 입력", true),
        [ErpTodayOnly] = Same("ERP가 오늘 날짜만 고칠 수 있게 되어 있어 이 날은 못 채웠어요", "ERP 오늘만", false),
        [ErpPage] = new("ERP 창이 마감일지 화면이 아니에요", "ERP 창이 마감일지 화면이 아니었어요", "ERP 다른 화면", true),
        [ErpHospital] = Same("ERP에 로그인한 병원이 처음과 달라 멈췄어요", "ERP 병원 다름", false),
        [NotIdle] = Same("PC를 계속 쓰는 중이라 못 했어요", "PC 쓰는 중", true),
        [Locked] = Same("PC가 잠겨 있어 못 했어요", "PC 잠김", true),
        [Busy] = new("다른 채우기가 도는 중이에요", "다른 채우기가 도는 중이었어요", "다른 채우기 중", true),
        [Agent] = new(AgentNow, AgentPast, AgentShort, true),
        [Folder] = new(AgentNow, AgentPast, AgentShort, true),
        // 기록에만 남는 번호: 화면에는 E-AUTO-AGENT 글
        [Cancelled] = new(AgentNow, AgentPast, AgentShort, true),
        [DateRange] = new(AgentNow, AgentPast, AgentShort, false),
        [PipeBad] = new(AgentNow, AgentPast, AgentShort, true),
        [PipePeer] = new(AgentNow, AgentPast, AgentShort, false),
        [UpdateOld] = new(AgentNow, AgentPast, AgentShort, false),
        [UpdateProduct] = new(AgentNow, AgentPast, AgentShort, false),
        [UpdateBad] = new(AgentNow, AgentPast, AgentShort, false),
        [PullTwin] = Same("이름과 양이 같은 처방이 둘이라 어느 것인지 정하지 못했어요", "같은 처방 둘", false),
        [PullUnsure] = Same("누른 처방이 맞는지 확인하지 못해 쓰지 않았어요", "처방 확인 못 함", true),
        [PullRow] = Same("의사랑 표의 줄을 누르지 못했어요", "줄 못 누름", true),
        [First] = Same("먼저 하루를 채워 ERP 숫자를 확인한 뒤에 켤 수 있어요", "첫 채우기 전", false),
    };

    /// <summary>번호 전부(정한 차례)</summary>
    public static IReadOnlyList<string> All { get; } = new List<string>(Table.Keys);

    public static bool IsKnown(string? code) => code != null && Table.ContainsKey(code);

    private static Texts Of(string code) => Table.TryGetValue(code, out var t) ? t : Table[Agent];

    public static string Now(string code) => Of(code).Now;

    public static string Past(string code) => Of(code).Past;

    public static string Short(string code) => Of(code).Short;

    /// <summary>
    /// 이 까닭이면 10분 뒤 다시 하고 놓친 날로도 채우나(design.md 8절 표). 엑셀 받기 단계 까닭은 `E-AUTO-UIS-SCREEN`만 빼고 다시.
    /// 저장할 수 없는 아이디(`E-AUTO-ERP-READ-ONLY`)는 다시 하지 않는다
    /// </summary>
    public static bool Retryable(string code) => Table.TryGetValue(code, out var t) && t.Retry;

    /// <summary>로그인해 두면 다음에 될 까닭(알림 본문 `로그인해 두시면`)</summary>
    public static bool IsLogin(string code) => code == UisLogin || code == ErpLogin;
}
