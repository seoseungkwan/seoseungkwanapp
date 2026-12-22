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

/// <summary>[저장] 뒤 비트가 묻는 창(AC-18508.2). 정해 둔 두 글이고 단추가 예 · 아니요 둘일 때만 [아니요]의 자리를 돌려준다.</summary>
public static class SaveDialogRules
{
    public const string Title = "비트U차트";

    private static readonly string[] Known =
    {
        "수납완료된환자입니다.변경된금액으로수납대기에표시하시겠습니까?",
        "출력하시겠습니까?",
    };

    private static readonly string[] Yes = { "예(&Y)", "예" };
    private static readonly string[] No = { "아니요(&N)", "아니오(&N)", "아니요", "아니오" };

    public static int? NoButton(string? title, IReadOnlyList<string> texts, IReadOnlyList<string> buttons)
    {
        if (!string.Equals((title ?? "").Trim(), Title, StringComparison.Ordinal)) return null;
        var said = texts.Select(Squash).Where(text => text.Length > 0).ToList();
        if (said.Count != 1 || !Known.Contains(said[0], StringComparer.Ordinal)) return null;
        if (buttons.Count != 2) return null;
        var no = Enumerable.Range(0, 2).Where(index => No.Contains((buttons[index] ?? "").Trim(), StringComparer.Ordinal)).ToList();
        return no.Count == 1 && Yes.Contains((buttons[1 - no[0]] ?? "").Trim(), StringComparer.Ordinal) ? no[0] : (int?)null;
    }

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
/// 비트는 코드 칸에 첫 글자가 들어가면 자동 완성 창을 띄우고 0.3초쯤 초점을 가져갔다 돌려준다. 그 창일 때만 기다리고, 다른 곳이면 곧바로 멈춘다.
/// </summary>
public static class TypingFocus
{
    public const int AutoCompleteWaitMs = 1500;

    /// <param name="switching">창을 바꾸는 틈: 맨 앞이 본창(또는 없음)이고 초점이 비었거나 본창 자체에 있다.</param>
    /// <param name="sawAutoComplete">이번 기다림에서 자동 완성 창을 이미 봤다.</param>
    public static TypingStep Next(bool inGrid, bool frontIsMain, bool autoComplete, bool switching, bool sawAutoComplete, long waitedMs)
    {
        if (inGrid && frontIsMain) return TypingStep.Go;
        if (waitedMs >= AutoCompleteWaitMs) return TypingStep.Stop;
        if (autoComplete) return TypingStep.Wait;
        return switching && sawAutoComplete ? TypingStep.Wait : TypingStep.Stop;
    }
}

/// <summary>비트를 맨 앞으로 가져오는 마지막 길: 사람처럼 제목 줄을 한 번 누를 자리.</summary>
public static class FrontRules
{
    private const int IconSidePx = 120;
    private const int ButtonSidePx = 220;
    private const int StepX = 40;
    private const int StepY = 6;
    private const int DepthPx = 30;

    /// <param name="isTitle">그 점이 그 창의 제목 줄이고 다른 창에 가려 있지 않은가.</param>
    public static (int X, int Y)? TitleSpot(ScreenRect window, ScreenRect screen, Func<int, int, bool> isTitle)
    {
        var seen = window.Overlap(screen);
        if (seen.IsEmpty) return null;
        for (var y = seen.Top + StepY; y < seen.Top + Math.Min(DepthPx, seen.Height); y += StepY)
        {
            for (var x = seen.Left + IconSidePx; x < seen.Left + seen.Width - ButtonSidePx; x += StepX)
            {
                if (isTitle(x, y)) return (x, y);
            }
        }
        return null;
    }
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
