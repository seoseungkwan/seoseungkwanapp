using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using ErpAuto.Core.Contracts;
using ErpAuto.Uis;
using ErpAuto.Core.Schedule;

namespace ErpAuto.Tray.Ui;

public enum Tone { Ok, Warn, Bad, Accent }

/// <summary>점 · 글 한 쌍(상태 줄 · 상태 칸 · 기록 결과)</summary>
public sealed class Badge
{
    public Badge(Tone tone, string text)
    {
        Tone = tone;
        Text = text;
    }

    public Tone Tone { get; }
    public string Text { get; }
}

/// <summary>기록 탭 한 줄(AC-17017.1 · 17017.2, design.md 10절)</summary>
public sealed class LogRow
{
    public string Day { get; set; } = "";
    public string When { get; set; } = "";
    public string How { get; set; } = "";
    public Badge Result { get; set; } = new(Tone.Ok, "");
    public string Detail { get; set; } = "";
    /// <summary>끝난 실패 줄에만 [다시 하기]</summary>
    public bool CanRetry { get; set; }
    public string? RetryDay { get; set; }
}

/// <summary>코드 고르기 한 줄. Manual이면 목록에 없는 코드를 직접 넣는 줄(AC-17015.6)</summary>
public sealed class PickRow
{
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public string Qty { get; set; } = "";
    public bool Manual { get; set; }
}

/// <summary>코드 설정 탭 한 줄(웹 SECTIONS_UIS 줄)</summary>
public sealed class CodeLine
{
    public CodeLine(string key, string name, bool count, bool sales)
    {
        Key = key;
        Name = name;
        Count = count;
        Sales = sales;
    }

    public string Key { get; }
    public string Name { get; }
    public bool Count { get; }
    public bool Sales { get; }
    public bool Etc => Key.StartsWith("etc", StringComparison.Ordinal);
}

public sealed class CodeSection
{
    public CodeSection(string title, string about, IReadOnlyList<CodeLine> rows)
    {
        Title = title;
        About = about;
        Rows = rows;
    }

    public string Title { get; }
    public string About { get; }
    public IReadOnlyList<CodeLine> Rows { get; }
}

/// <summary>
/// 트레이 화면 글 한 곳(spec erp-auto design.md 9 · 10절). 시안 글은 시안 그대로, 시안에 없는 상태는 9절 표 글.
/// 모두 순수 — 화면은 이 글을 그리기만 한다
/// </summary>
public static class Texts
{
    public const string Title = "의사랑 도우미";
    public static readonly IReadOnlyList<string> Tabs = new[] { "자동 채우기", "코드 설정", "ERP 연결", "기록" };
    public const string Export = "설정 내보내기";
    public const string Import = "설정 가져오기";
    public const string Save = "저장";
    public const string ExportFileName = "ERP자동마감_설정.json";
    public const int ImportMaxBytes = 64 * 1024;
    public const string ImportBad = "이 파일은 의사랑 도우미 설정 파일이 아니에요.";
    public const string CloseAsk = "저장하지 않은 것이 있어요. 저장할까요?";
    public const string DontSave = "저장 안 함";
    public const string Cancel = "취소";

    public static string VersionLine(string version) => $"판 {version} · 새 판은 저절로 받아요";

    // 자동 채우기 탭(AC-17014.2)
    public const string AutoGroup = "저절로 채우기";
    public const string OnLabel = "켜기";
    public const string On = "켜짐";
    public const string Off = "꺼짐";
    public const string TimeLabel = "채울 시각";
    public const string HourUnit = "시";
    public const string MinuteUnit = "분";
    public const string DaysLabel = "채울 요일";
    public static readonly IReadOnlyList<string> Weekdays = new[] { "월", "화", "수", "목", "금", "토", "일" };
    public const string WhichLabel = "채울 날";
    public const string SameDay = "그날 것";
    public const string PrevDay = "전날 것 (아침에 채울 때)";
    public const string MissedLabel = "놓친 날";
    public const string MissedText = "PC가 꺼져 있었거나 못 한 날도 다음에 채우기 (최근 7일까지)";
    public const string AutoHelp1 = "정한 시각이 되면, PC를 2분 동안 아무도 안 쓸 때 시작해요. 3~5분쯤 걸리고 그동안 의사랑 통계 화면이 저절로 움직여요.";
    public const string AutoHelp2 = "못 하면 10분 뒤에 다시 해요(세 번까지). 그래도 안 되면 기록에 까닭을 남기고 오른쪽 아래에 알려요.";
    public const string NeedFirstNow = AutoSwitch.NeedFirstNow;
    public const string NowGroup = "지금 채우기";
    public const string DateLabel = "날짜";
    public const string FillNow = "지금 채우기";
    public const string NowHelp = "ERP에 이미 적어 둔 날도 새 숫자로 덮어써요.";
    public const int NowMaxBack = 62;

    // 기간 채우기(AC-17023.1 · 17023.2, 시안 range.html)
    public const string OneDay = "하루";
    public const string RangeWord = "기간";
    public const string RangeTilde = "~";
    public const string RangeGo = "기간 채우기 시작";
    public const string RangeHelp1 = "오래된 날부터 하루씩 차례로 의사랑 엑셀을 받아 ERP에 채우고 저장해요. 하루에 3~5분쯤 걸리고, 그동안 의사랑 통계 화면이 저절로 움직여요.";
    public const string RangeHelp2 = "한 번에 31일까지, 오늘까지만 고를 수 있어요. 하루가 못 되면 그날은 기록에 남기고 다음 날로 넘어가요. ERP에 이미 적어 둔 날도 새 숫자로 덮어써요.";
    public const string RangeHelp3 = "오래 걸리니 PC를 안 쓰는 때(점심 · 진료 뒤)에 눌러 주세요.";
    public const string RangeBad = "고를 수 없는 기간이에요 (31일까지 · 오늘까지 · 62일 전부터)";

    /// <summary>걸릴 때: `약 {m}분` · `약 {h}시간` · `약 {h}시간 {m}분`(하루 4분, RangeRule.Minutes)</summary>
    public static string RangeTime(int days, int codes = 0)
    {
        var m = RangeRule.Minutes(days, codes);
        var h = m / 60;
        var rest = m % 60;
        if (h == 0) return $"약 {rest}분";
        return rest == 0 ? $"약 {h}시간" : $"약 {h}시간 {rest}분";
    }

    /// <summary>`18일 · 약 1시간 10분`</summary>
    public static string RangeInfo(int days, int codes = 0) => $"{days}일 · {RangeTime(days, codes)}";

    // 코드 설정 탭(AC-17015.1)
    /// <summary>전부 가져오기의 기간(날수 · 이름, 시안 codes-rules.html ①). 마지막이 처음 값</summary>
    public static readonly IReadOnlyList<(int Days, string Name)> CodeSpans = new[] { (30, "최근 30일"), (91, "최근 3개월"), (365, "최근 1년") };
    public static string Span(int days) => CodeSpans.FirstOrDefault(s => s.Days == days).Name ?? CodeSpans[CodeSpans.Count - 1].Name;
    private static string N(int n) => n.ToString("N0", CultureInfo.InvariantCulture);
    public static string CodesTop(int count) => $"의사랑 코드 목록 {N(count)}개";
    /// <summary>days: 고른 기간을 다 받은 날이면 `(12/21 최근 1년 받음)`(AC-17015.13)</summary>
    public static string CodesAt(string? ymd, int days) => ymd == null || !Ymd.IsValid(ymd) ? "(아직 안 받음)" : $"({Ymd.MonthDay(ymd)} {(days > 0 ? Span(days) + " " : "")}받음)";
    /// <summary>[의사랑에서 다시 받기]가 못 받음(AC-17015.7)</summary>
    public static string CodesFailed(string code) => code == AutoErrors.NoValues ? "최근 사흘 처방이 없어 받은 코드가 없어요" : $"못 받았어요: {AutoErrors.Short(code)} ({code})";
    public const string RefreshCodes = "의사랑에서 다시 받기";
    public const string AllCodes = "의사랑 코드 전부 가져오기";
    public const string LoadCodes = "엑셀에서 불러오기";
    public const string CodesHelp = "전부 가져오기: 고른 기간의 기간별처방통계 위쪽 표만 받아요. 환자 표는 받지 않아요.\n"
        + "어느 쪽이든 이미 골라 둔 코드는 그대로예요. 목록에 없는 코드는 [고르기]에서 직접 적어 넣을 수 있어요.";
    public const string CodesFilter = "엑셀 파일 (*.xls;*.xlsx)|*.xls;*.xlsx|모든 파일 (*.*)|*.*";
    private const string Kept = "목록은 그대로예요.";

    /// <summary>전부 가져오기가 도는 중 글(AC-17015.12)</summary>
    public static string CodesRunning(CodesRunView run, DateTimeOffset now)
    {
        if (run.Total > 1) return $"1년을 한 번에 못 받아 3개월씩 나눠 받는 중이에요 ({Math.Min(run.Done + 1, run.Total)}/{run.Total})";
        var m = (int)(now - run.StartedAt).TotalMinutes;
        return Span(run.Days) + "을 한 번에 받는 중이에요." + (m < 1 ? "" : $" {m}분째예요.");
    }

    /// <summary>전부 가져오기 · 엑셀 불러오기의 끝 글(AC-17015.13)</summary>
    public static Badge CodesNoteLine(CodesNote n)
    {
        var cut = n.Cut > 0 ? $" 코드가 너무 많아 {N(n.Cut)}개는 뺐어요." : "";
        (string Text, Tone Tone) line = n.Kind switch
        {
            CodesNoteKind.Done => ($"코드 {N(n.Count)}개가 목록에 있어요. " + (n.Added > 0 ? $"{N(n.Added)}개가 새로 들어왔어요." : "새로 들어온 코드는 없어요.") + cut, Tone.Ok),
            CodesNoteKind.Part => ($"4번 가운데 {4 - n.Missing.Count}번만 받았어요. 받은 코드는 목록에 넣었어요. 못 받은 때: "
                + string.Join(", ", n.Missing.Select(d => $"{d.From} ~ {d.To}")) + cut, Tone.Warn),
            CodesNoteKind.NotRx => ("기간별처방통계 엑셀이 아니에요. " + Kept, Tone.Bad),
            CodesNoteKind.Unreadable => ("엑셀을 읽지 못했어요. " + Kept, Tone.Bad),
            CodesNoteKind.Empty => ("엑셀에 처방 코드가 없어요. " + Kept, Tone.Bad),
            _ => (n.Code switch
            {
                AutoErrors.NoValues => Span(n.Days) + " 처방이 없어 받은 코드가 없어요. ",
                AutoErrors.Cancelled => "멈췄어요. ",
                _ => $"못 받았어요: {AutoErrors.Short(n.Code ?? AutoErrors.Agent)} ({n.Code ?? AutoErrors.Agent}). ",
            } + Kept, Tone.Bad),
        };
        return new Badge(line.Tone, line.Text);
    }

    public const string CountHead = "건수로 셀 코드";
    public const string SalesHead = "매출로 셀 코드";
    public const string RowHead = "줄";
    public const string NoCodes = "고른 코드 없음";
    public const string NoLine = "—";
    public const string PickButton = "고르기";
    public const string EtcHint = "ERP 줄 이름";

    public static readonly IReadOnlyList<CodeSection> Sections = new[]
    {
        new CodeSection("치료별 건수 · 매출",
            "건수는 고른 코드의 총투여량을 더해 업무일지 1 진료 · 치료현황에, 매출은 고른 코드의 총액을 더해 업무일지 2 치료별 매출에 채워요.",
            new[]
            {
                new CodeLine("carm", "씨암", true, true), new CodeLine("sono", "SONO", true, true),
                new CodeLine("arthro", "관절조영", true, true), new CodeLine("manual", "도수", true, true),
                new CodeLine("eswt", "충격파", true, true), new CodeLine("pt", "물리치료", false, true),
                new CodeLine("etc1", "기타1", false, true), new CodeLine("etc2", "기타2", false, true),
                new CodeLine("etc3", "기타3", false, true), new CodeLine("etc4", "기타4", false, true),
            }),
        new CodeSection("진료 · 치료현황만", "고른 코드의 총투여량을 더해 업무일지 1 진료 · 치료현황에 채워요.",
            new[]
            {
                new CodeLine("manualConsult", "도수상담", true, false), new CodeLine("lipus", "리푸스", true, false),
                new CodeLine("nail", "손발톱케어", true, false), new CodeLine("ct", "CT", true, false),
                new CodeLine("surgery", "수술", true, false),
            }),
        new CodeSection("운영 지표 · 환자현황",
            "ESWT Standard · Radial · 물리치료내원은 고른 코드의 총투여량을 더해 채워요. 물리치료내원은 일일수입통계 재진수에서 빼서 재진을 채워요.\n주사1회환자는 의사랑 합계로 셀 수 없어 ERP에서 직접 넣어요. 신환주사환자 · 신환주사건수는 씨암 · SONO 건수 코드로 세어 채워요.",
            new[]
            {
                new CodeLine("eswtStd", "ESWT Standard", true, false), new CodeLine("eswtRadial", "ESWT Radial", true, false),
                new CodeLine("ptVisit", "물리치료내원", true, false),
            }),
    };

    // 같이 있으면 세지 않을 처방(AC-17024.1 · 17024.2, 시안 codes-rules.html ② ③)
    public const string RuleAbout = "같은 환자가 같은 날 정한 처방을 함께 받았으면, 그 처방은 없는 것으로 보고 세요 (예: LA272는 LA274와 같이 있으면 안 셈).";
    public const string RuleHead = "같이 있으면 세지 않을 처방";
    public const string NoRules = "규칙이 없으면 모두 세요";
    public const string AddRule = "+ 규칙 넣기";
    public const string RemoveRule = "빼기";
    public static readonly string RulesFull = $"규칙은 {UisSettings.MaxRules}개까지예요.";
    public const string RuleOwn = "이 처방";
    public const string RuleWith = "같이 있을 처방";
    public const string RuleAll = "모두 있을 때만";
    public const string RuleOk = "넣기";
    public static string RuleTitle(string row) => $"{row} · {RuleHead}";
    public static string WithTitle(string row) => $"{row} · {RuleWith} 고르기";

    public static string RuleLine(RxRule r) =>
        $"— {string.Join(" · ", r.With)} " + (r.With.Count < 2 ? "같이 있으면" : r.All ? "모두 있으면" : "하나라도 있으면") + " 안 셈";

    public static string RuleHelp(CodeLine row, string? code)
    {
        var where = row.Count && row.Sales ? "건수와 매출에" : row.Count ? "건수에" : "매출에";
        var own = code == null ? "이 처방은" : code + Josa.Of(code, "은/는");
        return $"같은 환자가 같은 날 '{RuleWith}'을 받았으면 {own} {row.Name} {where} 넣지 않아요. 같은 환자의 다른 {row.Name} 처방은 그대로 세요.";
    }

    /// <summary>다듬은 코드 설정(AC-17024.3). 모양이 아니면 빈 설정</summary>
    public static UisErpSettings CodeSettings(string? codesJson)
    {
        if (codesJson == null) return UisSettings.Empty();
        try
        {
            using var doc = JsonDocument.Parse(codesJson);
            return UisSettings.Read(doc.RootElement);
        }
        catch (JsonException) { return UisSettings.Empty(); }
    }

    /// <summary>규칙만 바꾼 codes JSON(다시 읽을 때 다듬어진다: 똑같은 규칙은 하나로, 줄마다 20개까지)</summary>
    public static string WithRules(string? codesJson, Func<IReadOnlyList<RxRule>, IEnumerable<RxRule>> change)
    {
        var s = CodeSettings(codesJson);
        return new UisErpSettings(s.Counts, s.Sales, s.EtcNames, change(s.Rules).ToList()).ToJson().ToJsonString();
    }

    /// <summary>저장 · 내보내기 전: 줄에서 뺀 코드의 규칙 등을 버린다(AC-17024.3). 규칙이 없으면 그대로</summary>
    public static string? TidyRules(string? codesJson) => Excludes(codesJson) == null ? codesJson : WithRules(codesJson, r => r);

    /// <summary>codes JSON의 규칙 칸 글자 그대로. 없으면 null</summary>
    private static string? Excludes(string? codesJson)
    {
        if (codesJson == null) return null;
        try
        {
            using var doc = JsonDocument.Parse(codesJson);
            return doc.RootElement.ValueKind == JsonValueKind.Object && doc.RootElement.TryGetProperty("excludes", out var e) ? e.GetRawText() : null;
        }
        catch (JsonException) { return null; }
    }

    /// <summary>칩 줄이기(AC-17015.5): 셋까지 다, 넘으면 앞 둘 + `외 n`</summary>
    public static IReadOnlyList<string> Chips(IReadOnlyList<string> codes) =>
        codes.Count <= 3 ? codes.ToArray() : new[] { codes[0], codes[1], $"외 {codes.Count - 2}" };

    // 코드 고르기(AC-17015.3 · 17015.6)
    public const int PickMax = 20;
    public static string PickTitle(string row, bool count) => $"{row} · {(count ? "건수로" : "매출로")} 셀 코드 고르기";
    public static string Found(int n) => $"찾은 코드 {n}개";
    public static string PickOk(int n) => $"고르기 ({n}개)";
    public const string Close = "닫기";
    public static readonly IReadOnlyList<string> PickHeads = new[] { "", "코드", "이름", "최근 30일 총투여량" };
    public static string NotInList(string code) => $"{code} (목록에 없음)";

    private static readonly Regex CodePattern = new(@"^\S(?: ?\S)*$", RegexOptions.CultureInvariant);

    /// <summary>웹 `cleanCode` 그대로: 다듬은 코드, 쓸 수 없으면 null</summary>
    public static string? CleanCode(string? text)
    {
        if (text == null) return null;
        var code = Regex.Replace(text.Trim(), " {2,}", " ");
        return code.Length <= 20 && CodePattern.IsMatch(code) ? code : null;
    }

    /// <summary>코드가 같은지는 맞춘 글자로 본다(AC-17004.7)</summary>
    public static bool SameCode(string a, string b) => UisSettings.CodeKey(a) == UisSettings.CodeKey(b);

    public static IReadOnlyList<PickRow> PickRows(IReadOnlyList<CodeRow> codes, string? query)
    {
        var q = (query ?? "").Trim();
        var key = UisSettings.CodeKey(q);
        var found = codes
            .Where(c => q.Length == 0
                || UisSettings.CodeKey(c.Code).IndexOf(key, StringComparison.Ordinal) >= 0
                || c.Name.IndexOf(q, StringComparison.OrdinalIgnoreCase) >= 0)
            .Select(c => new PickRow { Code = c.Code, Name = c.Name, Qty = c.Old ? NoLine : c.Qty.ToString("0.##", CultureInfo.InvariantCulture) })
            .ToList();
        var manual = CleanCode(q);
        if (manual != null && !codes.Any(c => SameCode(c.Code, manual)))
        {
            found.Insert(0, new PickRow { Code = manual, Name = NotInList(manual), Qty = "", Manual = true });
        }
        return found;
    }

    // ERP 연결 탭(AC-17014.4)
    public const string ErpGroup = "ERP 창";
    public const string StateLabel = "상태";
    public const string OpenErp = "ERP 창 열기";
    public const string ErpHelp1 = "처음 한 번만 이 창에서 ERP에 로그인해 주세요. 로그인은 이 PC의 ERP 창에만 남고, 이 프로그램은 비밀번호를 저장하지 않아요.";
    public const string ErpHelp2 = "로그인이 풀리면 채우지 못하고 오른쪽 아래에 알려요.";
    public const string UisGroup = "의사랑";
    public const string StatLabel = "통계";
    public const string UisHelp1 = "의사랑 비밀번호는 저장하지 않아요. 퇴근 전에 의사랑에 로그인해 둔 채로 두면 돼요.";
    public const string UisHelp2 = "의사랑에서는 통계 화면의 보통 단추(검색 · 엑셀)만 눌러요. 의사랑 안의 자료는 바꾸지 않아요.";

    // 웹앱 병원과 맺은 짝(spec uis-helper REQ-18102)
    public const string ClinicGroup = "웹앱";
    public const string ClinicLabel = "병원 연결";
    public const string ForgetClinic = "병원 연결 지우기";
    public const string ClinicHelp = "웹앱에서 의사랑 자료를 불러오면 그 병원과 연결돼요. 불러온 자료는 이 PC에 잠가 두고, 다른 병원에는 보이지 않아요.";
    public const string ForgetAsk = "이 PC에 둔 병원 연결과 불러온 자료를 지울까요?\n다음에 웹앱에서 자료를 다시 불러와야 해요. ERP 코드 설정과 시간표는 그대로 있어요.";
    public static Badge ClinicPill(bool paired) => paired ? new Badge(Tone.Ok, "● 연결됨") : new Badge(Tone.Warn, "● 연결 전");

    public static string CheckedAt(DateTimeOffset at) => $"{Ymd.MonthDay(Ymd.Today(at))} {Ymd.Clock(at)}에 확인";

    public static Badge ErpPill(ErpLink erp) => erp switch
    {
        ErpLink.LoggedIn => new Badge(Tone.Ok, "● 로그인됨"),
        ErpLink.LoginNeeded => new Badge(Tone.Bad, "● 로그인 필요"),
        _ => new Badge(Tone.Warn, "● 확인 전"),
    };

    public static Badge UisPill(UisLink uis) => uis switch
    {
        UisLink.Ok => new Badge(Tone.Ok, "● 로그인됨"),
        UisLink.NotRunning => new Badge(Tone.Bad, "● 켜져 있지 않음"),
        UisLink.NotLoggedIn => new Badge(Tone.Bad, "● 로그인 필요"),
        _ => new Badge(Tone.Warn, "● 확인 전"),
    };

    // 위 상태 줄
    public static Badge UisStatus(UisLink uis) => uis switch
    {
        UisLink.Ok => new Badge(Tone.Ok, "통계 로그인됨"),
        UisLink.NotRunning => new Badge(Tone.Bad, "통계가 켜져 있지 않아요"),
        UisLink.NotLoggedIn => new Badge(Tone.Bad, "통계에 로그인이 안 돼 있어요"),
        _ => new Badge(Tone.Warn, "확인 전"),
    };

    public static Badge ErpStatus(ErpLink erp) => erp switch
    {
        ErpLink.LoggedIn => new Badge(Tone.Ok, "로그인됨"),
        ErpLink.LoginNeeded => new Badge(Tone.Bad, "로그인이 풀렸어요"),
        _ => new Badge(Tone.Warn, "확인 전"),
    };

    // 알림(AC-17016.1 ~ 17016.4)
    public const string SkipToday = "오늘은 건너뛰기";
    public const string StartNow = "지금 시작";
    public const string Stop = "멈추기";
    public const string ShowLog = "기록 보기";
    public const string OpenErpShort = "ERP 열기";
    public const string RetryNow = "지금 다시";
    public const string RetryDay = "다시 하기";

    public static string WaitHead(string day) => $"의사랑 도우미 · {Ymd.MonthDay(day)} 채우기 기다리는 중";
    public const string WaitBody = "PC를 쓰는 중이라 기다리고 있어요. 2분 동안 아무도 안 쓰면 시작해요.";
    public static string RunHead(string day) => $"의사랑 도우미 · {Ymd.MonthDay(day)} 채우는 중";

    public static readonly IReadOnlyList<string> ReportNames = new[]
    {
        "일일수입통계", "기간별처방통계", "내원일별환자현황 위쪽 표", "내원일별환자현황 아래쪽 표", "예약환자통계 위쪽 표", "예약환자통계 아래쪽 표",
    };

    public static string ExportStep(RunView run) => $"의사랑 엑셀 받기 {Math.Min(run.ReportsDone + 1, run.ReportsTotal)}/{run.ReportsTotal}";
    /// <summary>지금 받는 보고서 이름. 환자 줄을 보는 동안에는 몇째 처방인지도(AC-17016.2)</summary>
    public static string ExportName(RunView run) =>
        ReportName(Math.Min(run.ReportsDone + 1, run.ReportsTotal)) + (run.ReportsDone == 1 && run.Rx is RxStep rx ? $" · 처방 {rx.At}/{rx.Of}" : "");
    public static string ReportName(int n) => n >= 1 && n <= ReportNames.Count ? ReportNames[n - 1] : "";
    public const string PlanStep = "마감 숫자 계산";
    public const string FillStep = "ERP에 채우기";

    private const string StopInFill = "ERP에 채우는 중이에요. 이 단계가 끝나면 멈춰요.";
    private const string PersonHelp = "직접 시작해서 마우스와 키보드를 써도 멈추지 않아요. 다만 쉬지 않고 쓰면 못 채우는 칸이 생겨요. 의사랑 통계 화면은 만지지 마세요.";

    /// <summary>남은 분(AC-17016.2): 받기 단계면 (받을 수 − 다 받은 수) × 30초 + 1분(보고서 2 전이면 환자 줄을 볼 코드 수 × 6초, 보는 중이면 남은 줄 × 12초도)을 분으로 올림, 셈 · ERP 단계면 1분</summary>
    public static int MinutesLeft(RunView run)
    {
        if (run.Step != RunStep.Export) return 1;
        var left = Math.Max(0, run.ReportsTotal - run.ReportsDone);
        var walk = run.ReportsDone >= 2 ? 0 : run.Rx is RxStep rx ? (rx.Of - rx.At + 1) * RangeRule.SecondsPerCode * 2 : run.Codes * RangeRule.SecondsPerCode;
        return (left * 30 + 60 + walk + 59) / 60;
    }

    public static string RunHelp(RunView run)
    {
        if (run.StopAsked && run.Step == RunStep.Fill) return StopInFill;
        var n = MinutesLeft(run);
        return run.ByPerson
            ? $"{PersonHelp} 약 {n}분 남음."
            : $"마우스와 키보드를 만지지 마세요. 만지면 잠깐 멈췄다가 이어서 해요. 약 {n}분 남음.";
    }

    // 기간 채우는 중 · 기간 끝 알림(AC-17023.4 · 17023.5, 시안 rangerun · rangedone)
    private static string Span(RangeView r) => $"({Mmdd(r.Start)} ~ {Mmdd(r.End)})";
    public static string RangeRunHead(RangeView r) => $"의사랑 도우미 · 기간 채우는 중 {Span(r)}";
    public static string RangeDayLine(RangeView r, string day) => $"날 {r.K}/{r.N} · {DayText(day)}";
    public static string RangeCounts(RangeView r) => $"채움 {r.Filled} · 못 함 {r.Failed.Count}";

    /// <summary>사람이 누른 회차 글(AC-17016.2), 남은 때는 남은 날(그날 포함)</summary>
    public static string RangeRunHelp(RunView run, RangeView r)
    {
        if (run.StopAsked && run.Step == RunStep.Fill) return StopInFill;
        return $"{PersonHelp} {RangeTime(Math.Max(1, r.N - r.K + 1), run.Codes)} 남음.";
    }

    /// <summary>진행 막대 0~100: 기간 전체(끝난 날 + 그날 진행)</summary>
    public static int RangeProgress(RunView run, RangeView r)
    {
        if (r.N <= 0) return Progress(run);
        var done = Math.Max(0, Math.Min(r.N, r.K) - 1) * 100 + Progress(run);
        return Math.Max(0, Math.Min(100, (int)Math.Round(done / (double)r.N, MidpointRounding.AwayFromZero)));
    }

    public static string RangeDoneHead(RangeView r) => $"기간 채우기를 마쳤어요 {Span(r)}";
    public static string RangeFilled(int n) => $"채움 {n}일";
    public static string RangeSkipped(int n) => $"건너뜀 {n}일";
    public static string RangeFailed(int n) => $"못 함 {n}일";
    /// <summary>못 한 날 줄은 다섯까지, 넘으면 `외 {n}일`</summary>
    public const int RangeFailLines = 5;
    public static string RangeMore(int n) => $"외 {n}일";
    public static string RangeNotRun(int n) => $"남은 {n}일은 하지 않았어요.";
    /// <summary>끝 줄. 환자 엑셀이 남았을 수 있는 날이 있으면 '모두 지웠어요'를 뺀다(AC-17023.5)</summary>
    public static string RangeEnd(RangeView r) =>
        (r.Failed.Any(f => AutoErrors.MayRemain(f.Code)) ? "" : "받은 엑셀은 모두 지웠어요. ") + $"직접 넣을 칸은 날마다 {ManualNames.Count}개씩 남아요({ManualLine()})." + (r.MoreLeft ? " 더 남은 날은 기록에서 봐 주세요." : "");
    public const string RetryRange = "못 한 날 다시";

    /// <summary>진행 막대 0~100(시안 3/6 = 38)</summary>
    public static int Progress(RunView run) => run.Step switch
    {
        RunStep.Export => (int)Math.Round(run.ReportsDone * 75.0 / Math.Max(1, run.ReportsTotal), MidpointRounding.AwayFromZero),
        RunStep.Plan => 80,
        _ => 90,
    };

    public static string DoneHead(string day) => $"{Ymd.MonthDay(day)} ERP 마감을 채웠어요";
    public static string DoneBody(DoneView d) => $"칸 {d.Cells}개를 채웠어요. 받은 엑셀은 지웠어요.";
    public static string ManualHead(int n) => $"직접 넣을 칸 {n}개:";
    public static readonly IReadOnlyList<string> ManualNames = new[] { "주사1회환자" };

    /// <summary>직접 넣을 칸 이름 줄: 받지 않은 보고서 줄 이름을 이어 붙이고 다섯 넘으면 `외 n개`</summary>
    public static string ManualLine(IReadOnlyList<string>? extra = null)
    {
        var all = ManualNames.Concat(extra ?? Array.Empty<string>()).ToList();
        return all.Count <= 5 ? string.Join(" · ", all) : string.Join(" · ", all.Take(5)) + $" 외 {all.Count - 5}개";
    }

    public static string BlankLine(int n) => $"엑셀이 없어 비운 칸 {n}개";
    public static string FailHead(string day) => $"{Ymd.MonthDay(day)} ERP 마감을 못 채웠어요";

    private static bool FailFinal(FailView f) => f.Final || f.RetryAt == null || f.Left <= 0;

    public static string FailBody(FailView f)
    {
        if (FailFinal(f)) return $"{AutoErrors.Past(f.Code)}. 기록에 까닭을 남겼어요.";
        var login = AutoErrors.IsLogin(f.Code) ? "로그인해 두시면 " : "";
        var left = f.Left >= 2 ? "두" : "한";
        return $"{AutoErrors.Now(f.Code)}. {login}{Ymd.Clock(f.RetryAt!.Value)}에 다시 해요 ({left} 번 남음).";
    }

    public static IReadOnlyList<string> FailButtons(FailView f) => FailFinal(f) ? new[] { ShowLog, RetryNow } : new[] { SkipToday, RetryNow };

    /// <summary>다 채움은 10초 뒤 저절로 닫힘(AC-17016.5)</summary>
    public const int DoneCloseMs = 10_000;

    // 기록 탭(AC-17017.1 · 17017.2)
    public static readonly IReadOnlyList<string> LogHeads = new[] { "채운 날", "언제", "어떻게", "결과", "자세히" };
    public const string LogNote = "🔒 기록에는 날짜 · 결과 · 칸 수만 남아요. 받은 엑셀은 이 PC 안에서 읽은 뒤 바로 지우고, 밖으로 보내지 않아요.";

    /// <summary>`12/01`(두 자리 달 / 두 자리 날, 시안 range.html)</summary>
    public static string Mmdd(string ymd) => ymd.Substring(5, 2) + "/" + ymd.Substring(8, 2);

    public static string DayText(string ymd) => $"{Mmdd(ymd)} ({Weekdays[Ymd.Weekday(ymd) - 1]})";
    public static string WhenText(DateTimeOffset at) => $"{Ymd.MonthDay(Ymd.Today(at))} {Ymd.Clock(at)}";

    private static bool IsFail(string status) => AutoErrors.IsKnown(status);

    /// <summary>기간 줄은 날마다 한 줄(AC-17023.6), 그 밖은 회차마다 한 줄</summary>
    private static string RowKey(LogLine l) =>
        l.How == RunHow.Range ? l.Run.ToString(CultureInfo.InvariantCulture) + "|" + l.Day : l.Run.ToString(CultureInfo.InvariantCulture);

    private static bool RetryLeft(LogLine l) =>
        IsFail(l.Status) && (l.How == RunHow.Auto || l.How == RunHow.Retry) && AutoErrors.Retryable(l.Status) && l.Try < 3;

    /// <summary>회차마다 마지막 줄(기간 채우기는 날마다), 옛날 것부터</summary>
    public static IReadOnlyList<LogLine> LastLines(IReadOnlyList<LogLine> lines) => lines
        .Where(l => l.Day != null && l.Status != "-") // 끝나지 않은 회차의 수 줄(AC-17017.5)은 결과가 아니다
        .GroupBy(RowKey, StringComparer.Ordinal)
        .Select(g => g.OrderBy(l => l.At).Last())
        .OrderBy(l => l.At)
        .ToList();

    // 웹 ERP 마감 탭의 까닭 글(spec uis-helper AC-18114.4). 못 채운 까닭은 AutoErrors 글 그대로
    public const string RunSkipped = "ERP에서 확정된 날이에요";
    public const string RunZero = "진료가 없는 날이에요";
    public const string RunStopped = "멈췄어요";
    /// <summary>웹앱이 자료를 불러오는 동안의 '다음' 글(spec uis-helper AC-18105.4)</summary>
    public const string Pulling = "웹앱에서 의사랑 자료를 불러오는 중이에요. 저절로 채우기는 끝난 뒤에 해요.";
    /// <summary>새 판을 넘기는 동안의 '다음' 글(spec uis-helper REQ-18116)</summary>
    public const string Updating = "새 판으로 바꾸는 중이에요. 잠깐 뒤 저절로 다시 켜져요.";

    /// <summary>회차마다 한 줄(그 회차의 마지막 줄, 기간 채우기는 날마다), 최근 것이 위</summary>
    public static IReadOnlyList<LogRow> LogRows(IReadOnlyList<LogLine> lines)
    {
        var runs = LastLines(lines);
        var rows = new List<LogRow>();
        for (var i = 0; i < runs.Count; i++)
        {
            var l = runs[i];
            var before = runs.Take(i).Where(p => p.Day == l.Day).ToList();
            rows.Add(Row(l, before, lines));
        }
        rows.Reverse();
        return rows;
    }

    private static LogRow Row(LogLine l, IReadOnlyList<LogLine> before, IReadOnlyList<LogLine> all)
    {
        var fail = IsFail(l.Status);
        var left = RetryLeft(l);
        var row = new LogRow { Day = DayText(l.Day!), When = WhenText(l.At), How = HowText(l, left) };
        if (fail && left) row.Result = new Badge(Tone.Warn, $"못 함 · {Ymd.Clock(l.At.AddMinutes(10))} 다시");
        else if (fail) row.Result = new Badge(Tone.Bad, "못 함");
        else if (l.Status == "skipped") row.Result = new Badge(Tone.Ok, "건너뜀");
        else row.Result = new Badge(Tone.Ok, l.Cells > 0 ? $"채움 · 칸 {l.Cells}개" : "채움");

        if (fail)
        {
            row.Detail = left ? AutoErrors.Now(l.Status) : AutoErrors.Past(l.Status);
            row.CanRetry = !left;
            row.RetryDay = left ? null : l.Day;
        }
        else if (l.WaitedMinutes > 0) row.Detail = $"PC를 쓰는 중이라 {l.WaitedMinutes}분 기다렸다가 함";
        else if (before.Count > 0 && IsFail(before[before.Count - 1].Status))
            row.Detail = $"처음엔 {AutoErrors.Short(before[before.Count - 1].Status)} → 10분 뒤 다시";
        else if (l.How == RunHow.Missed)
            row.Detail = all.Any(p => p.Day == l.Day && p.Run != l.Run) ? "그날 못 했음" : "그날 PC가 꺼져 있었음";
        else if (l.Status == "skipped") row.Detail = "ERP에서 확정된 날이라 건너뜀";
        else if (l.How == RunHow.Now) row.Detail = $"직접 넣을 칸 {l.NotPut}개 남음";
        // 저절로 · 기간 채우기: 10절 6번은 직접 넣을 칸이 늘 있는 한 칸보다 많을 때만(AC-17016.3 · 17023.6)
        else if (l.NotPut > ManualNames.Count) row.Detail = $"직접 넣을 칸 {l.NotPut}개 남음";
        else row.Detail = $"엑셀 {l.Files}개 받음 · 읽은 뒤 지움";
        // 기다린 날 · 다시 한 날 · 놓친 날에 가려지지 않게 뒤에 잇는다(10절)
        var put = $"직접 넣을 칸 {l.NotPut}개 남음";
        if (!fail && l.NotPut > ManualNames.Count && row.Detail != put) row.Detail += " · " + put;
        return row;
    }

    private static string HowText(LogLine l, bool left) => l.How switch
    {
        RunHow.Missed => "놓친 날",
        RunHow.Now => "지금 채우기",
        RunHow.Range => $"기간 채우기 ({l.RangeK}/{l.RangeN})",
        _ => l.Try switch
        {
            <= 1 => left ? "저절로 (첫 번째)" : "저절로",
            2 => "저절로 (두 번째)",
            _ => "저절로 (세 번째)",
        },
    };

    /// <summary>
    /// [설정 가져오기](AC-17002.4): 64KiB까지만, 같은 다듬기(SettingsFile.Parse)를 지난 것만. `on` · `scheduleOwner`는 지금 것 그대로.
    /// 모양이 아니면 null(화면은 ImportBad를 보이고 아무것도 바꾸지 않음)
    /// </summary>
    public static ErpAutoSettings? ImportSettings(byte[] bytes, ErpAutoSettings current)
    {
        if (bytes.Length > ImportMaxBytes) return null;
        string text;
        try { text = new UTF8Encoding(false, true).GetString(bytes).TrimStart('\uFEFF'); }
        catch (ArgumentException) { return null; }
        var parsed = SettingsFile.Parse(text);
        if (parsed == null) return null;
        parsed.Auto.On = current.Auto.On;
        parsed.ScheduleOwner = current.ScheduleOwner;
        return parsed;
    }

    /// <summary>파일에서 64KiB + 1까지만 읽는다</summary>
    public static byte[]? ReadImport(string path)
    {
        try
        {
            using var f = File.OpenRead(path);
            var buf = new byte[ImportMaxBytes + 1];
            var n = 0;
            int got;
            while (n < buf.Length && (got = f.Read(buf, n, buf.Length - n)) > 0) n += got;
            Array.Resize(ref buf, n);
            return buf;
        }
        catch (IOException) { return null; }
        catch (UnauthorizedAccessException) { return null; }
    }

    /// <summary>codes JSON(웹 UisErpSettings)에서 한 줄의 코드들</summary>
    public static IReadOnlyList<string> CodesOf(string? codesJson, string key, bool count)
    {
        if (codesJson == null) return Array.Empty<string>();
        try
        {
            using var doc = JsonDocument.Parse(codesJson);
            if (!doc.RootElement.TryGetProperty(count ? "counts" : "sales", out var side) || side.ValueKind != JsonValueKind.Object) return Array.Empty<string>();
            if (!side.TryGetProperty(key, out var arr) || arr.ValueKind != JsonValueKind.Array) return Array.Empty<string>();
            return arr.EnumerateArray().Where(e => e.ValueKind == JsonValueKind.String).Select(e => e.GetString()!).ToArray();
        }
        catch (JsonException) { return Array.Empty<string>(); }
    }

    public static string EtcName(string? codesJson, string key)
    {
        if (codesJson == null) return "";
        try
        {
            using var doc = JsonDocument.Parse(codesJson);
            return doc.RootElement.TryGetProperty("etcNames", out var names) && names.ValueKind == JsonValueKind.Object
                && names.TryGetProperty(key, out var n) && n.ValueKind == JsonValueKind.String ? n.GetString()! : "";
        }
        catch (JsonException) { return ""; }
    }

    private static System.Text.Json.Nodes.JsonObject? Parsed(string? json)
    {
        try { return json == null ? null : System.Text.Json.Nodes.JsonNode.Parse(json) as System.Text.Json.Nodes.JsonObject; }
        catch (JsonException) { return null; }
    }

    /// <summary>기타 줄 이름만 바꾼 codes JSON(AC-17015.4)</summary>
    public static string WithEtcName(string? codesJson, string key, string name)
    {
        // 다른 칸은 글자 그대로 둔다(뺐다가 도로 넣을 코드의 규칙이 사라지지 않게, WithCodes와 같음)
        var o = Parsed(codesJson) ?? UisSettings.Empty().ToJson();
        if (o["etcNames"] is not System.Text.Json.Nodes.JsonObject names) o["etcNames"] = names = new System.Text.Json.Nodes.JsonObject();
        names[key] = name;
        return o.ToJsonString();
    }

    /// <summary>한 줄의 코드를 바꾼 codes JSON(줄마다 20개까지). 규칙 칸은 그대로 둔다</summary>
    public static string WithCodes(string? codesJson, string key, bool count, IReadOnlyList<string> codes)
    {
        var counts = new SortedDictionary<string, List<string>>(StringComparer.Ordinal);
        var sales = new SortedDictionary<string, List<string>>(StringComparer.Ordinal);
        var etc = new SortedDictionary<string, string>(StringComparer.Ordinal);
        foreach (var s in Sections)
        {
            foreach (var r in s.Rows)
            {
                if (r.Count) counts[r.Key] = CodesOf(codesJson, r.Key, true).ToList();
                if (r.Sales) sales[r.Key] = CodesOf(codesJson, r.Key, false).ToList();
                if (r.Etc) etc[r.Key] = EtcName(codesJson, r.Key);
            }
        }
        (count ? counts : sales)[key] = codes.Take(PickMax).ToList();
        using var ms = new MemoryStream();
        using (var w = new Utf8JsonWriter(ms))
        {
            w.WriteStartObject();
            w.WriteNumber("v", 1);
            void Side(string name, SortedDictionary<string, List<string>> d)
            {
                w.WriteStartObject(name);
                foreach (var p in d.Where(p => p.Value.Count > 0))
                {
                    w.WriteStartArray(p.Key);
                    foreach (var c in p.Value) w.WriteStringValue(c);
                    w.WriteEndArray();
                }
                w.WriteEndObject();
            }
            Side("counts", counts);
            Side("sales", sales);
            w.WriteStartObject("etcNames");
            foreach (var p in etc) w.WriteString(p.Key, p.Value);
            w.WriteEndObject();
            if (Excludes(codesJson) is string excludes)
            {
                w.WritePropertyName("excludes");
                w.WriteRawValue(excludes);
            }
            w.WriteEndObject();
        }
        return Encoding.UTF8.GetString(ms.ToArray());
    }
}

/// <summary>기록 지우기(AC-17017.4): 트레이가 켜질 때 90일 지난 달 파일(`yyyy-MM.log`)을 지운다(TASK-7이 켤 때 부름)</summary>
public static class LogPrune
{
    private static readonly Regex Name = new(@"^(\d{4})-(\d{2})\.log$", RegexOptions.CultureInvariant);

    public static IReadOnlyList<string> Run(string dir, DateTimeOffset now)
    {
        var gone = new List<string>();
        if (!Directory.Exists(dir)) return gone;
        var limit = Ymd.ToKst(now).Date.AddDays(-90);
        foreach (var path in Directory.GetFiles(dir, "*.log"))
        {
            var m = Name.Match(Path.GetFileName(path));
            if (!m.Success) continue;
            var y = int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture);
            var mo = int.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture);
            if (mo < 1 || mo > 12) continue;
            if (new DateTime(y, mo, DateTime.DaysInMonth(y, mo)) >= limit) continue;
            try
            {
                File.Delete(path);
                gone.Add(Path.GetFileName(path));
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
        return gone;
    }
}
