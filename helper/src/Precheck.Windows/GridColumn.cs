using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using Accessibility;
using Precheck.Core.Input;

namespace Precheck.Windows;

/// <summary>
/// 비트 표(C1 FlexGrid)의 한 열을 접근성(MSAA)으로 읽는다(dx-input AC-18507.1 · AC-18508.1). 의원 도구의 처방 표 읽기(2026-12-19 실제 비트에서 확인)를 옮기고 열 제목을 인자로 받게 했다.
/// 칸 글은 코드를 견주는 데만 쓰고 어디에도 남기지 않는다. 어느 줄인지는 Core GridPick이 정한다.
/// </summary>
internal sealed class GridColumn
{
    private const uint ObjIdClient = 0xFFFFFFFC;
    private const int RoleRow = 0x1C;
    private const int StateSelected = 0x2;
    private const int StateInvisible = 0x8000;
    private const int StateSelectable = 0x200000;
    private const int SelTakeFocus = 0x1;
    private const int SelTakeSelection = 0x2;

    /// <summary>빈 줄이 이만큼 이어지면 그 아래는 보지 않는다: 줄은 위에서부터 이어 들고, 표에 빈 줄이 500개까지 있어 다 보면 느리다.</summary>
    private const int EmptyRunToStop = 30;
    private const int ChunkSize = 48;
    private const int SelectWaitMs = 600;
    private const int PollMs = 30;

    private static readonly Guid AccessibleId = new Guid("618736E0-3C3D-11CF-810C-00AA00389B71");

    private readonly IntPtr window;
    private readonly IAccessible grid;
    private readonly List<IAccessible> cells;

    private GridColumn(IntPtr window, IAccessible grid, List<IAccessible> cells, List<string> texts, List<string> others)
    {
        this.window = window;
        this.grid = grid;
        this.cells = cells;
        Texts = texts;
        Others = others;
    }

    /// <summary>고를 수 있는 줄의 칸 글, 위에서부터.</summary>
    public IReadOnlyList<string> Texts { get; }

    /// <summary>같은 줄의 둘째 열 글(also를 줬을 때만, Texts와 같은 차례).</summary>
    public IReadOnlyList<string> Others { get; }

    /// <summary>제목이 caption인 열을 읽는다. 표나 열을 하나로 찾지 못하거나 읽다 실패하면 null이다.</summary>
    public static GridColumn? Read(IntPtr window, string caption, string? also = null)
    {
        try
        {
            var grid = AccessibleOf(window);
            if (grid == null) return null;
            int? column = null;
            int? second = null;
            var cells = new List<IAccessible>();
            var texts = new List<string>();
            var others = new List<string>();
            var emptyRun = 0;
            foreach (var child in ChildrenInChunks(grid))
            {
                if (child is not IAccessible row || RoleOf(row) != RoleRow) continue;
                if (column == null)
                {
                    // 첫 줄은 머리글이다: 칸 값이 열 제목이다
                    var captions = Children(row, 0, int.MaxValue).Select(cell => cell is IAccessible header ? ValueOf(header) : "").ToList();
                    column = GridPick.Column(captions, caption);
                    if (also != null) second = GridPick.Column(captions, also);
                    if (column == null || (also != null && second == null)) return null;
                    continue;
                }
                // 한 줄이라도 못 읽으면 어느 줄이 비었는지 모른다: 모두 못 읽은 것으로 한다
                var one = Children(row, column.Value, 1);
                if (one.Count != 1 || one[0] is not IAccessible found) return null;
                var state = StateOf(found);
                if ((state & StateSelectable) == 0 || (state & StateInvisible) != 0) continue;
                var text = ValueOf(found);
                cells.Add(found);
                texts.Add(text);
                if (second != null)
                {
                    var next = Children(row, second.Value, 1);
                    if (next.Count != 1 || next[0] is not IAccessible other) return null;
                    others.Add(ValueOf(other));
                }
                emptyRun = text.Trim().Length > 0 ? 0 : emptyRun + 1;
                if (emptyRun >= EmptyRunToStop) break;
            }
            return column == null ? null : new GridColumn(window, grid, cells, texts, others);
        }
        catch (Exception e) when (IsAccessError(e))
        {
            return null;
        }
    }

    /// <summary>그 줄의 칸을 고른다(가려진 줄이면 표가 스스로 그 줄로 옮겨 간다). 골라졌으면 true. 글을 넣지 않는다.</summary>
    public bool Select(int row)
    {
        try
        {
            cells[row].accSelect(SelTakeFocus | SelTakeSelection, 0);
        }
        catch (Exception e) when (IsAccessError(e))
        {
            return false;
        }
        for (var waited = 0; waited <= SelectWaitMs; waited += PollMs)
        {
            ScreenInput.Settle(window);
            if (IsSelected(row)) return true;
            Thread.Sleep(PollMs);
        }
        return false;
    }

    public bool IsSelected(int row)
    {
        try
        {
            return (StateOf(cells[row]) & StateSelected) != 0;
        }
        catch (Exception e) when (IsAccessError(e))
        {
            return false;
        }
    }

    /// <summary>그 칸의 실제 화면 자리. 못 읽으면 빈 자리. 부를 때마다 다시 읽는다: 표가 움직일 수 있다.</summary>
    public ScreenRect Place(int row)
    {
        try
        {
            return ScreenRect.ToScreen(LocationOf(cells[row]), LocationOf(grid), ScreenInput.ClientOnScreen(window));
        }
        catch (Exception e) when (IsAccessError(e))
        {
            return default;
        }
    }

    // ── 접근성 ─────────────────────────────────────────────

    internal static IAccessible? AccessibleOf(IntPtr window) =>
        AccessibleObjectFromWindow(window, ObjIdClient, AccessibleId, out var found) == 0 ? found as IAccessible : null;

    internal static ScreenRect LocationOf(IAccessible item)
    {
        item.accLocation(out var left, out var top, out var width, out var height, 0);
        return new ScreenRect(left, top, width, height);
    }

    internal static int RoleOf(IAccessible item, object? child = null) => item.get_accRole(child ?? 0) is int role ? role : 0;

    /// <summary>접근성 · COM 호출이 낼 수 있는 오류(비트 쪽이 닫힘 · 못 함 · 빈 포인터 · 모르는 값 모양). 이 밖의 오류는 부르는 쪽이 잡는다.</summary>
    internal static bool IsAccessError(Exception e) =>
        e is ExternalException || e is InvalidCastException || e is NotImplementedException || e is ArgumentException || e is InvalidComObjectException
        || e is UnauthorizedAccessException || e is NullReferenceException || e is InvalidOleVariantTypeException || e is MarshalDirectiveException;

    private static int StateOf(IAccessible item) => item.get_accState(0) is int state ? state : 0;

    /// <summary>칸 글. 못 읽은 칸을 빈 칸으로 보면 그 위에 덮어쓸 수 있어 예외를 그대로 둔다.</summary>
    private static string ValueOf(IAccessible item) => item.get_accValue(0) ?? "";

    internal static IEnumerable<object> ChildrenInChunks(IAccessible parent)
    {
        var total = parent.accChildCount;
        for (var start = 0; start < total; start += ChunkSize)
        {
            var part = Children(parent, start, ChunkSize);
            if (part.Count == 0) yield break;
            foreach (var child in part) yield return child;
        }
    }

    private static List<object> Children(IAccessible parent, int start, int count)
    {
        var total = parent.accChildCount;
        if (start >= total) return new List<object>();
        var take = Math.Min(count, total - start);
        var items = new object[take];
        return AccessibleChildren(parent, start, take, items, out var got) != 0 ? new List<object>() : items.Take(got).ToList();
    }

    [DllImport("oleacc.dll")]
    private static extern int AccessibleObjectFromWindow(IntPtr window, uint objectId, [MarshalAs(UnmanagedType.LPStruct)] Guid riid, [MarshalAs(UnmanagedType.Interface)] out object accessible);

    [DllImport("oleacc.dll")]
    private static extern int AccessibleChildren(IAccessible parent, int start, int count, [Out] object[] children, out int obtained);
}
