using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;

namespace Precheck.Core.Input;

/// <summary>표 칸 글만 보고 줄과 열을 고른다(AC-18507.1 · AC-18508.1). 하나로 정할 수 없으면 null이고, 부르는 쪽은 비트를 건드리지 않는다.</summary>
public static class GridPick
{
    /// <summary>제목이 그 글과 똑같은 열 하나.</summary>
    public static int? Column(IReadOnlyList<string> captions, string caption) => Only(captions, text => string.Equals(text.Trim(), caption, StringComparison.Ordinal));

    /// <summary>코드가 같은 줄 하나(대소문자를 가리지 않는다). 둘 이상이면 어느 줄인지 모른다.</summary>
    public static int? RowOf(IReadOnlyList<string> cells, string code) => Only(cells, text => SameCode(text, code));

    /// <summary>마지막 글 다음 줄. 중간의 빈 줄에는 넣지 않는다. 빈 줄이 없으면 null이다.</summary>
    public static int? NextEmpty(IReadOnlyList<string> cells)
    {
        var next = 0;
        for (var row = 0; row < cells.Count; row++)
        {
            if (cells[row].Trim().Length > 0) next = row + 1;
        }
        return next < cells.Count ? next : (int?)null;
    }

    public static bool SameCode(string? text, string code) => string.Equals((text ?? "").Trim(), code.Trim(), StringComparison.OrdinalIgnoreCase);

    /// <summary>상병 칸 글을 우리 코드 모양으로: 앞뒤 빈칸과 점을 뺀다.</summary>
    public static string DxCode(string? cell) => (cell ?? "").Replace(".", "").Trim();

    /// <summary>표의 상병이 비트에 저장된 상병과 같은가. 다르면 덜 떴거나 저장 안 한 고침이 있다: [저장]이 그것까지 굳힌다.</summary>
    public static bool SameDx(IReadOnlyList<string> cells, IReadOnlyList<string> stored)
    {
        List<string> Sorted(IEnumerable<string> codes) => codes.Select(code => DxCode(code).ToUpperInvariant()).Where(code => code.Length > 0).OrderBy(code => code, StringComparer.Ordinal).ToList();
        return Sorted(cells).SequenceEqual(Sorted(stored), StringComparer.Ordinal);
    }

    /// <summary>넣은 코드가 앞의 상병을 덮지 않고 한 줄로 들어갔고, 비트가 상병명칭을 채웠나.</summary>
    public static bool DxTaken(IReadOnlyList<string> before, IReadOnlyList<string> after, IReadOnlyList<string> names, string code)
    {
        var codes = after.Select(DxCode).ToList();
        var row = RowOf(codes, code);
        if (row == null || row.Value >= names.Count || names[row.Value].Trim().Length == 0) return false;
        for (var index = 0; index < before.Count; index++)
        {
            var was = DxCode(before[index]);
            if (was.Length > 0 && (index >= codes.Count || !SameCode(codes[index], was))) return false;
        }
        return true;
    }

    private static int? Only(IReadOnlyList<string> cells, Func<string, bool> matches)
    {
        int? found = null;
        for (var index = 0; index < cells.Count; index++)
        {
            if (!matches(cells[index] ?? "")) continue;
            if (found != null) return null;
            found = index;
        }
        return found;
    }
}

/// <summary>처방 우클릭 메뉴에서 누를 항목(사용자 2026-12-22 사진: '특정내역(분만/기타)').</summary>
public static class MenuPick
{
    private const string Note = "특정내역";

    public static int? NoteItem(IReadOnlyList<string> names)
    {
        var found = Enumerable.Range(0, names.Count).Where(index => (names[index] ?? "").Trim().StartsWith(Note, StringComparison.Ordinal)).ToList();
        return found.Count == 1 ? found[0] : (int?)null;
    }
}

/// <summary>특정내역 창이 넣으려는 처방의 창인지(AC-18507.2).</summary>
public static class NoteWindowRules
{
    /// <summary>줄번호단위 기타내역. 이 구분만 쓴다.</summary>
    public const string PlainNote = "JX999";
    private const string PlainName = "기타내역";

    private static readonly Regex Line = new Regex(@"^\s*줄번호단위\s*\((?<code>[^()]+)\)\s*\z", RegexOptions.CultureInvariant);
    private static readonly Regex Plain = new Regex(@"(?<![0-9A-Z])JX999(?![0-9A-Z])", RegexOptions.CultureInvariant | RegexOptions.IgnoreCase);

    public static bool IsFor(string? tabText, string code)
    {
        var match = Line.Match(tabText ?? "");
        return match.Success && code.Trim().Length > 0 && GridPick.SameCode(match.Groups["code"].Value, code);
    }

    /// <summary>구분이 JX999인가. 번호 없이 이름만 보이는 칸이면 '기타내역'이다(이 창의 줄번호단위에서는 JX999뿐).</summary>
    public static bool IsPlainNote(string? kindText) =>
        Plain.IsMatch(kindText ?? "") || string.Equals(string.Concat((kindText ?? "").Where(c => !char.IsWhiteSpace(c))), PlainName, StringComparison.Ordinal);
}

/// <summary>
/// [저장] 뒤 비트가 띄우는 창(AC-18508.2). 사용자 2026-12-22 '저장만 예 나머진 아니요, 닫기' · '멈추지마':
/// 저장을 묻는 창은 [예], 처음 보는 물음도 나머지는 [아니요]다. 단추가 예 · 아니요 · 취소 · 확인이 아니면 고르지 않는다. 제목은 보지 않는다(비트 프로세스가 [저장] 뒤 새로 띄운 창만 온다).
/// </summary>
public static class SaveDialogRules
{
    private const string SaveAsk = "저장하시겠습니까?";

    /// <summary>이 말이 들어 있으면 끝이 저장이어도 [아니요]다: 차트 저장이 아니라 수납 · 출력 · 취소를 묻는 것이다.</summary>
    private static readonly string[] NotSave = { "수납대기", "출력", "취소", "삭제", "산정특례" };

    /// <summary>늘 뜨는 창의 글: 경고가 아니다.</summary>
    private static readonly string[] Usual =
    {
        SaveAsk,
        "수납완료된환자입니다.변경된금액으로수납대기에표시하시겠습니까?",
        "출력하시겠습니까?",
        "저장되었습니다.",
        "저장하였습니다.",
        "저장했습니다.",
    };

    private static readonly string[] Yes = { "예(&Y)", "예" };
    private static readonly string[] No = { "아니요(&N)", "아니오(&N)", "아니요", "아니오" };
    private static readonly string[] Ok = { "확인" };
    private static readonly string[] Cancel = { "취소" };

    /// <summary>누를 단추의 번호. 단추를 모르는 창이면 null.</summary>
    public static int? Button(IReadOnlyList<string> texts, IReadOnlyList<string> buttons)
    {
        var said = Said(texts);
        if (said.Length == 0) return null;
        int? At(string[] names)
        {
            var found = Enumerable.Range(0, buttons.Count).Where(index => names.Contains((buttons[index] ?? "").Trim(), StringComparer.Ordinal)).ToList();
            return found.Count == 1 ? found[0] : (int?)null;
        }
        var yes = At(Yes);
        var no = At(No);
        var ok = At(Ok);
        var cancel = At(Cancel);
        if (new[] { yes, no, ok, cancel }.Count(index => index != null) != buttons.Count) return null;
        if (yes != null && no != null && ok == null) return IsSave(said) ? yes : no;
        if (ok != null && yes == null && no == null) return cancel == null || IsSave(said) ? ok : cancel;
        return null;
    }

    /// <summary>
    /// 단추 글과 윈도우 단추 번호가 짝이 맞는가(확인 1 · 취소 2 · 예 6 · 아니요 7). 안 맞으면 우리가 아는 창이 아니다.
    /// [확인]만 있는 창에서는 윈도우가 그 단추를 2로 매긴다.
    /// </summary>
    public static bool IsPair(string? label, int id, int buttons)
    {
        var text = (label ?? "").Trim();
        if (Yes.Contains(text, StringComparer.Ordinal)) return id == 6;
        if (No.Contains(text, StringComparer.Ordinal)) return id == 7;
        if (Ok.Contains(text, StringComparer.Ordinal)) return id == 1 || (id == 2 && buttons == 1);
        return Cancel.Contains(text, StringComparer.Ordinal) && id == 2;
    }

    /// <summary>늘 뜨는 창이 아닌가(약 경고 등). 정해 둔 답을 하되 사람이 나중에 보게 알린다.</summary>
    public static bool IsWarning(IReadOnlyList<string> texts) => Said(texts) is var said && !Usual.Contains(said, StringComparer.Ordinal) && !said.Contains("산정특례");

    private static string Said(IReadOnlyList<string> texts) => string.Concat(texts.Select(Squash));

    private static bool IsSave(string said) => said.EndsWith(SaveAsk, StringComparison.Ordinal) && !NotSave.Any(said.Contains);

    /// <summary>[저장] 뒤 뜨는 'DUR 점검 에러' 창인가(2026-12-22 실제 비트에서 이름을 읽음).</summary>
    public static bool IsDurError(string? name, string? title) =>
        string.Equals(name, "fErrorMessage", StringComparison.Ordinal) && string.Equals(Squash(title), "DUR점검에러", StringComparison.Ordinal);

    /// <summary>그 창의 [저장]인가(사용자 2026-12-22 "지금뜨는화면 나오면 저장 눌러"). [취소] · [도움말]은 누르지 않는다.</summary>
    public static bool IsDurSave(string? name, string? label) =>
        string.Equals(name, "btnOK", StringComparison.Ordinal) && string.Equals(Squash(label), "저장", StringComparison.Ordinal);

    /// <summary>[저장] 뒤 뜨는 원외처방전 미리보기 창인가(2026-12-22 실제 비트에서 이름을 읽음).</summary>
    public static bool IsSlip(string? name, string? title) =>
        string.Equals(name, "fOOutSlip", StringComparison.Ordinal) && string.Equals(Squash(title), "원외처방전", StringComparison.Ordinal);

    /// <summary>그 창의 [닫기]인가. [인쇄] · [취소]는 누르지 않는다.</summary>
    public static bool IsSlipClose(string? name, string? label) =>
        string.Equals(name, "btnClose", StringComparison.Ordinal) && string.Equals(Squash(label), "닫기", StringComparison.Ordinal);

    private static string Squash(string? text) => string.Concat((text ?? "").Where(c => !char.IsWhiteSpace(c)));
}

/// <summary>글자를 치는 사이 한 번 볼 때의 다음 걸음.</summary>
public enum TypingStep
{
    /// <summary>외래진료실이 맨 앞이고 초점이 그 표 안: 친다.</summary>
    Go,

    /// <summary>비트 자동 완성 창이 잠깐 맨 앞 · 초점을 쥐고 있다: 돌아올 때까지 기다린다.</summary>
    Wait,

    /// <summary>초점이 다른 칸 · 다른 창이거나 너무 오래 안 돌아온다: 치지 않고 멈춘다.</summary>
    Stop,
}

/// <summary>
/// 치는 사이 초점 판단(의원 도구 묶음 처방의 규칙을 옮김, 2026-12-19 실제 비트에서 확인).
/// 비트는 코드 칸에 첫 글자가 들어가면 자동 완성 창을 띄우고 0.3초쯤 초점을 가져갔다 돌려준다. 그 창이나 창이 바뀌는 틈이면 기다리고, 다른 칸 · 다른 창이면 곧바로 멈춘다.
/// </summary>
public static class TypingFocus
{
    public const int AutoCompleteWaitMs = 1500;

    /// <param name="switching">창을 바꾸는 틈: 맨 앞이 본창(또는 없음)이고 초점이 비었거나 본창 자체에 있다.</param>
    public static TypingStep Next(bool inGrid, bool frontIsMain, bool autoComplete, bool switching, long waitedMs)
    {
        if (inGrid && frontIsMain) return TypingStep.Go;
        if (waitedMs >= AutoCompleteWaitMs) return TypingStep.Stop;
        // 틈에는 다른 칸이 초점을 쥔 것이 아니다. 자동 완성 창이 뜨는 중이거나 막 물러나는 중일 수 있어 기다린다: 치는 것은 늘 Go일 때뿐이다
        return autoComplete || switching ? TypingStep.Wait : TypingStep.Stop;
    }

    /// <summary>
    /// index번째 글자를 친 뒤 칸 글: 그 글자까지 보이면 Shown, 바로 앞 글자까지만 보이면 Missing(자동 완성 창이 뜨는 순간에 친 글자는 그 창이 먹어 버린다).
    /// 다른 모양이면 Other: 여기서 정하지 않고, Enter 앞에서 칸 글이 코드와 같은지로 정한다.
    /// </summary>
    public static TypedChar Seen(string code, int index, string? cell)
    {
        if (cell == null) return TypedChar.Other;
        if (GridPick.SameCode(cell, code.Substring(0, index + 1))) return TypedChar.Shown;
        return GridPick.SameCode(cell, code.Substring(0, index)) ? TypedChar.Missing : TypedChar.Other;
    }
}

public enum TypedChar
{
    Shown,
    Missing,
    Other,
}

/// <summary>화면 자리.</summary>
public readonly struct ScreenRect
{
    public ScreenRect(int left, int top, int width, int height)
    {
        Left = left;
        Top = top;
        Width = width;
        Height = height;
    }

    public int Left { get; }
    public int Top { get; }
    public int Width { get; }
    public int Height { get; }

    public int CenterX => Left + Width / 2;
    public int CenterY => Top + Height / 2;
    public bool IsEmpty => Width <= 0 || Height <= 0;

    /// <summary>
    /// 비트 쪽 좌표(접근성)의 자리를 실제 화면 자리로: 부모의 두 자리 비율로 바꾼다. 비트가 화면 배율을 모르는 프로그램이면 두 좌표가 다르다. 부모 크기를 모르면 빈 자리.
    /// </summary>
    public static ScreenRect ToScreen(ScreenRect part, ScreenRect whole, ScreenRect wholeOnScreen)
    {
        if (whole.IsEmpty || wholeOnScreen.IsEmpty) return default;
        int X(long v) => (int)Math.Round((double)v * wholeOnScreen.Width / whole.Width, MidpointRounding.AwayFromZero);
        int Y(long v) => (int)Math.Round((double)v * wholeOnScreen.Height / whole.Height, MidpointRounding.AwayFromZero);
        return new ScreenRect(wholeOnScreen.Left + X(part.Left - whole.Left), wholeOnScreen.Top + Y(part.Top - whole.Top), X(part.Width), Y(part.Height));
    }

    /// <summary>두 자리가 겹치는 부분. 안 겹치거나 어느 쪽이든 크기가 없으면 빈 자리.</summary>
    public ScreenRect Overlap(ScreenRect other)
    {
        if (IsEmpty || other.IsEmpty) return default;
        var left = Math.Max(Left, other.Left);
        var top = Math.Max(Top, other.Top);
        var both = new ScreenRect(left, top, Math.Min(Left + Width, other.Left + other.Width) - left, Math.Min(Top + Height, other.Top + other.Height) - top);
        return both.IsEmpty ? default : both;
    }

    /// <summary>그 자리의 가운데가 이 자리 안인가. 어느 쪽이든 크기가 없으면 아니다.</summary>
    public bool HasCenterOf(ScreenRect other) =>
        !IsEmpty && !other.IsEmpty && other.CenterX >= Left && other.CenterX < Left + Width && other.CenterY >= Top && other.CenterY < Top + Height;
}
