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

    private static readonly Regex Line = new Regex(@"^\s*줄번호단위\s*\((?<code>[^()]+)\)\s*\z", RegexOptions.CultureInvariant);
    private static readonly Regex Plain = new Regex(@"^\s*\[?\s*JX999(?![0-9A-Z])", RegexOptions.CultureInvariant | RegexOptions.IgnoreCase);

    public static bool IsFor(string? tabText, string code)
    {
        var match = Line.Match(tabText ?? "");
        return match.Success && code.Trim().Length > 0 && GridPick.SameCode(match.Groups["code"].Value, code);
    }

    public static bool IsPlainNote(string? kindText) => Plain.IsMatch(kindText ?? "");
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
