using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using Precheck.Core.Protocol;

namespace Precheck.Core.Input;

/// <summary>입력 묶음의 진료 하나(commands.json의 bit.input payload).</summary>
public sealed class InputItem
{
    private static readonly NoteItem[] NoNotes = new NoteItem[0];
    private static readonly string[] NoDx = new string[0];

    public InputItem(string visitKey, string chart, string name, string date, string memo, bool checkedByHand = false, string? replaces = null, string? appends = null,
        IReadOnlyList<NoteItem>? notes = null, IReadOnlyList<string>? dx = null, bool extraOnly = false)
    {
        Notes = notes ?? NoNotes;
        Dx = dx ?? NoDx;
        ExtraOnly = extraOnly;
        CheckedByHand = checkedByHand;
        Replaces = replaces;
        Appends = appends;
        VisitKey = visitKey ?? "";
        Chart = chart ?? "";
        Name = name ?? "";
        Date = date ?? "";
        Memo = memo ?? "";
    }

    public string VisitKey { get; }
    public string Chart { get; }
    public string Name { get; }

    /// <summary>내원일 YYYY-MM-DD.</summary>
    public string Date { get; }

    public string Memo { get; }

    /// <summary>직원이 비트에서 그 진료의 메모 칸을 손으로 확인했다(AC-035.5). 쓰다 멈춘 기록을 푸는 길이다.</summary>
    public bool CheckedByHand { get; }

    /// <summary>사람이 화면에서 승인한 비트 메모(AC-037.1). 칸 글이 이것과 같을 때만 바꾼다. 없으면 null.</summary>
    public string? Replaces { get; }

    /// <summary>
    /// 사람이 [뒤에 붙이기]를 고른 때 화면에서 본 비트 메모(clinic-profile AC-6611.2). 칸 글이 이것과 같을 때만 그 뒤에 줄바꿈 + 우리 메모를 붙인다.
    /// Replaces와 함께 오지 않는다(BatchCheck). 묻지 않기로는 붙이지 않는다: 이 칸이 있는 사람만 붙인다. 없으면 null.
    /// </summary>
    public string? Appends { get; }

    /// <summary>메모 다음에 넣을 처방 단위 특정내역(dx-input AC-18505.1). 사람이 쓴 글이다.</summary>
    public IReadOnlyList<NoteItem> Notes { get; }

    /// <summary>메모 다음에 넣을 상병코드. 우리 점검이 추천한 것 가운데 사람이 고른 것이다.</summary>
    public IReadOnlyList<string> Dx { get; }

    /// <summary>메모는 넣지 않고 특정내역 · 상병만 넣는다(AC-18505.2). 메모 칸도 메모 입력 기록도 건드리지 않는다.</summary>
    public bool ExtraOnly { get; }

    public bool HasExtras => Notes.Count > 0 || Dx.Count > 0;
}

/// <summary>
/// 묶음 검사(AC-017.1): 원본 medicore/secure_bridge.py validate_request(85줄) 규칙 + 500명 + 같은 진료 두 번 없음 + 같은 차트번호·내원일 두 번 없음.
/// 틀리면 E-HELPER-BAD-MESSAGE. 예외 글에는 번호만 들어간다(AC-001.6).
/// </summary>
public static class BatchCheck
{
    public const int MaxItems = 500;
    public const int MaxVisitKey = 64;
    public const int MaxName = 100;
    public const int MaxMemo = 32000;

    /// <summary>승인한 비트 메모의 한도(AC-037.1): 비트에서 읽는 메모 한도(AC-016.1)와 같다.</summary>
    public const int MaxReplaces = 4000;

    /// <summary>뒤에 붙일 비트 메모의 한도(AC-6611.2): replaces와 같다.</summary>
    public const int MaxAppends = 4000;

    public const int MaxNotes = 10;
    public const int MaxDx = 8;

    /// <summary>심평원 JX999 한도(dx-input AC-18502.4): 한글 350자이고 700바이트다. 비트에 들어가는 윈도우 줄바꿈으로 센다.</summary>
    public const int MaxNoteLength = 350;
    public const int MaxNoteBytes = 700;

    private static readonly Regex ChartShape = new Regex(@"^[0-9]{1,20}\z", RegexOptions.CultureInvariant);

    // RxHistoryRead.CodeShape와 같은 허용 목록. 끝은 ChartShape처럼 \z로 맞춘다: C# $는 끝 줄바꿈을 지나게 한다(AC-036.1)
    private static readonly Regex CodeShape = new Regex(@"^[0-9A-Z][0-9A-Z.-]{0,19}\z", RegexOptions.CultureInvariant);

    // 처방코드는 '도수'처럼 한글도 있다. 비트 OdrCod가 char(10)이다
    private static readonly Regex NoteCodeShape = new Regex(@"^[0-9A-Za-z가-힣_.-]{1,10}\z", RegexOptions.CultureInvariant);
    private static readonly Regex DxShape = new Regex(@"^[A-Z][0-9A-Z]{2,7}\z", RegexOptions.CultureInvariant);

    public static void Validate(IReadOnlyList<InputItem> items)
    {
        if (items == null || items.Count == 0 || items.Count > MaxItems) throw Bad();
        var keys = new HashSet<string>(StringComparer.Ordinal);
        var visits = new HashSet<string>(StringComparer.Ordinal);
        foreach (var item in items)
        {
            if (item == null || !ValidItem(item) || !keys.Add(item.VisitKey) || !visits.Add(VisitOnScreen(item))) throw Bad();
        }
    }

    /// <summary>고른 처방코드(AC-036.1). 없어도 된다. PC 확인 창이 웹 글을 믿지 않는 자리라(ADR-016) 한글·제어 문자가 창에 닿지 않는다. 도우미는 코드로 진료를 거르지 않는다.</summary>
    public static void ValidateCode(string? code)
    {
        if (code != null && !CodeShape.IsMatch(code)) throw Bad();
    }

    // 도우미가 비트 화면에서 가릴 수 있는 것은 차트번호(SamePatient)와 내원일(VisitOpener)까지이고, 둘 다 Digits를 글자 그대로 비교한다(앞자리 0도 다른 번호).
    // 메모는 내원(OcmNum)마다 있어, 같은 사람·같은 날 진료가 둘이면 둘째가 첫째 화면을 열어 '이미 입력됨'으로 보이고 진짜 둘째 진료는 빈 채로 남는다.
    internal static string VisitOnScreen(InputItem item) => ChartRules.Digits(item.Chart) + "|" + ChartRules.Digits(item.Date);

    private static bool ValidItem(InputItem item) =>
        item.VisitKey.Length >= 1 && item.VisitKey.Length <= MaxVisitKey
        && ChartShape.IsMatch(item.Chart)
        && ValidName(item.Name)
        && FieldSpec.TryParseDate(item.Date, out _)
        && ValidMemoOf(item)
        && ValidNotes(item.Notes)
        && ValidDx(item.Dx)
        && ValidSeen(item.Replaces, MaxReplaces)
        && ValidSeen(item.Appends, MaxAppends)
        && (item.Replaces == null || item.Appends == null);

    // 원본: 1 <= len(name.strip()) <= 100, 제어 문자(32 미만, 127~159) 없음
    private static bool ValidName(string name) =>
        name.Length <= MaxName && name.Trim().Length >= 1 && !name.Any(IsControl);

    // 원본: 0 < len(memo) <= 32000, 줄바꿈·탭 말고 제어 문자 없음
    private static bool ValidMemo(string memo) =>
        memo.Length >= 1 && memo.Length <= MaxMemo && memo.All(c => !IsControl(c) || c == '\r' || c == '\n' || c == '\t');

    // extraOnly는 메모를 넣지 않는 사람이다: 메모를 바꾸거나 붙이거나 입력 멈춤을 푸는 칸과 함께 올 수 없다
    private static bool ValidMemoOf(InputItem item) =>
        item.ExtraOnly
            ? item.HasExtras && item.Memo.Length == 0 && !item.CheckedByHand && item.Replaces == null && item.Appends == null
            : ValidMemo(item.Memo);

    private static bool ValidNotes(IReadOnlyList<NoteItem> notes) =>
        notes.Count <= MaxNotes
        && notes.All(note => NoteCodeShape.IsMatch(note.Code) && ValidNoteText(note.Text))
        && notes.Select(note => note.Code.ToUpperInvariant()).Distinct(StringComparer.Ordinal).Count() == notes.Count;

    private static bool ValidNoteText(string text)
    {
        var typed = ChartRules.ToWin(text);
        return text.Trim().Length > 0 && ValidMemo(text) && typed.Length <= MaxNoteLength && BitBytes.Of(typed) <= MaxNoteBytes;
    }

    private static bool ValidDx(IReadOnlyList<string> dx) =>
        dx.Count <= MaxDx && dx.All(DxShape.IsMatch) && dx.Distinct(StringComparer.Ordinal).Count() == dx.Count;

    // 화면에서 본 비트 글(replaces·appends)은 칸 글과 견주기만 한다: 창에 보이거나 그대로 칸에 쓰이지 않으므로 글자를 가리지 않는다.
    // 붙일 때 칸에 다시 쓰는 앞 글은 appends가 아니라 바로 앞에 칸에서 읽은 글이다(AC-6611.2). 바꾸기와 붙이기는 한 사람에 하나만이다
    private static bool ValidSeen(string? text, int max) =>
        text == null || (text.Length >= 1 && text.Length <= max);

    private static bool IsControl(char c) => c < 32 || (c >= 127 && c <= 159);

    private static HelperException Bad() => new HelperException(ErrorCodes.BadMessage);
}
