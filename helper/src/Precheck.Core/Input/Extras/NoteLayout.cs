using System;
using System.Collections.Generic;
using System.Linq;

namespace Precheck.Core.Input;

/// <summary>
/// 특정내역 창의 모양 둘(AC-18507.5). 병원 PC마다 비트를 업데이트한 때가 달라 둘 다 쓴다(사용자 2026-12-24 "전버전이랑 지금버전 둘다 되게해야해").
/// 판 번호가 아니라 창에 보이는 칸 이름으로 가른다. 하나로 가르지 못하면 모르는 창이다.
/// </summary>
public sealed class NoteLayout
{
    /// <summary>전 판: 구분은 펼침 칸, [추가]와 [수정]이 따로, 목록에서 고른 줄을 고친다.</summary>
    public static readonly NoteLayout Split = new NoteLayout("cbxRefCod", "cbxRefCod", "btnModify", single: false);

    /// <summary>
    /// 새 판(2026-12-24 실제 비트에서 이름을 읽음): 구분은 목록이고 고른 구분은 읽기 칸에 보인다. 단추 하나의 글이 '추가(Ctrl+S)' · '수정(Ctrl+S)'으로 바뀌고,
    /// 고른 줄이 아니라 글 칸에 올라온 것을 고친다(목록은 두 번 눌러야 올라온다).
    /// </summary>
    public static readonly NoteLayout Single = new NoteLayout("txtHelp", "lstRefCod", "btnAdd", single: true);

    private static readonly NoteLayout[] All = { Split, Single };
    private static readonly string[] Common = { "tabpLin", "txtLinCmt", "btnClose" };
    private const string Add = "btnAdd";
    private const string List = "ctgPrtInf";

    private readonly bool single;

    private NoteLayout(string kind, string kinds, string modify, bool single)
    {
        Kind = kind;
        Kinds = kinds;
        Modify = modify;
        this.single = single;
    }

    /// <summary>지금 고른 구분의 글이 보이는 칸.</summary>
    public string Kind { get; }

    /// <summary>구분을 고르는 칸.</summary>
    public string Kinds { get; }

    /// <summary>있던 글을 바꿀 때 누르는 단추.</summary>
    public string Modify { get; }

    /// <summary>단추 하나가 [추가] · [수정]을 겸하는 새 판인가.</summary>
    public bool OneButton => single;

    /// <summary>쓰는 칸. 새로 넣는 때는 [추가], 바꾸는 때는 [수정]과 아래 목록이 있어야 한다.</summary>
    public IReadOnlyList<string> Parts(bool replacing) =>
        Common.Concat(new[] { Kind, Kinds }).Concat(replacing ? new[] { Modify, List } : new[] { Add }).Distinct(StringComparer.Ordinal).ToList();

    /// <summary>창에 보이는 칸 이름으로 모양을 가른다. 쓰는 칸이 모두 하나씩 있고 다른 모양의 칸이 없어야 한다.</summary>
    public static NoteLayout? Of(IReadOnlyList<string> visible, bool replacing)
    {
        int Count(string name) => visible.Count(one => string.Equals(one, name, StringComparison.Ordinal));
        var fits = All.Where(layout => Count(layout.Kinds) > 0).ToList();
        if (fits.Count != 1) return null;
        var found = fits[0];
        if (found.OneButton && Count(Split.Modify) > 0) return null;
        return found.Parts(replacing).All(name => Count(name) == 1) ? found : null;
    }

    /// <summary>그 단추를 눌러도 되나(AC-18507.6). 전 판은 단추가 따로라 글을 보지 않는다.</summary>
    public bool CanPress(string? label, bool replacing) =>
        !single || string.Concat((label ?? "").Where(c => !char.IsWhiteSpace(c))).StartsWith(replacing ? "수정" : "추가", StringComparison.Ordinal);

    /// <summary>구분 고르기 칸에서 JX999 줄. 새 판 목록은 자주 쓰는 것과 전체에 두 번 나올 수 있어 맨 앞 것, 전 판은 하나뿐일 때만이다.</summary>
    public int? PlainRow(IReadOnlyList<string> texts)
    {
        var rows = Enumerable.Range(0, texts.Count).Where(row => NoteWindowRules.IsPlainNote(texts[row])).ToList();
        return rows.Count == 1 || (single && rows.Count > 1) ? rows[0] : (int?)null;
    }
}
