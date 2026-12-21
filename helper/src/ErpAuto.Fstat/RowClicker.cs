using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading;

namespace ErpAuto.Fstat;

/// <summary>
/// 위 표 FGridOne 줄 한 번 클릭(REQ-17022). 진짜 마우스 누르기 한 번(입력 한 번에 누름 + 뗌)이고 두 번 누르기는 하지 않는다.
/// 사람 입력이 3초 없고 · FStat이 맨 앞이고 · 누를 자리가 FGridOne 창일 때만 누르고, 커서를 제자리로 돌린다
/// </summary>
public static class RowClicker
{
    public const int Rows = 5;
    public const int HeaderHeight = 18;
    public const int RowHeight = 19;
    /// <summary>첫 줄 가운데(표 위에서). 사람 클릭 자리(의원 PC 12:19): 머리 줄 약 18 · 줄 약 19 · 첫 줄 가운데 y 27</summary>
    public const int FirstRow = 27;
    public const int Left = 60;
    public static readonly TimeSpan Quiet = TimeSpan.FromSeconds(3);
    /// <summary>기간별처방통계(보고서 2) 위쪽 표의 줄 높이(의원 PC 2026-12-21 점검 4: 머리 줄 18 · 줄 18)</summary>
    public const int RxRowHeight = 18;

    /// <summary>보고서 2 위쪽 표에서 온전히 보이는 줄 수(아래 테두리 2px 뺌)</summary>
    public static int RxVisible(int height) => Math.Max(0, (height - 2 - HeaderHeight) / RxRowHeight);

    /// <summary>보고서 2 위쪽 표의 보이는 줄 자리(AC-17024.6): x = 표 왼쪽 + 60, y = 표 위 + 27부터 18씩</summary>
    public static Point RxPoint(int left, int top, int height, int slot)
    {
        if (slot < 0 || slot >= RxVisible(height)) throw new ArgumentOutOfRangeException(nameof(slot));
        return new Point(left + Left, top + FirstRow + RxRowHeight * slot);
    }

    /// <summary>x = 표 왼쪽 + 60, y = 표 위 + 27부터 19씩(의원 PC 사람 클릭 자리). 표 밖이면 거절</summary>
    public static Point PointOf(int left, int top, int width, int height, int row)
    {
        if (row < 0 || row >= Rows) throw new ArgumentOutOfRangeException(nameof(row));
        var x = left + Left;
        var y = top + FirstRow + RowHeight * row;
        if (x >= left + width || y >= top + height) throw new ArgumentOutOfRangeException(nameof(row));
        return new Point(x, y);
    }

    /// <summary>
    /// 조건이 맞을 때까지 기다렸다가 한 번 누른다. 한도 안에 안 맞으면 false(누르지 않음).
    /// 두 번 누르기 틈을 기다린 뒤와 커서를 옮긴 뒤에 조건을 다시 본다 — 그사이 사람이 만지거나 다른 창이 앞에 오면 누르지 않고 커서를 돌린 뒤 계속 기다린다
    /// </summary>
    internal static bool PressRow(IntPtr main, IntPtr grid, int row, FstatOptions options, Action checkStop, ref long lastClickTick, out long sentAt)
    {
        sentAt = 0;
        var until = DateTime.UtcNow + options.ClickWait;
        var asked = false;
        while (DateTime.UtcNow < until)
        {
            checkStop();
            if (!asked && options.IdleTime() >= Quiet)
            {
                Native.BringForward(main);
                asked = true;
            }
            if (Ready(main, grid, row, options, out _))
            {
                // 앞 클릭과 붙어 두 번 누르기가 되지 않게 두 번 누르기 시간보다 길게 띄운다
                var gap = (long)Native.GetDoubleClickTime() + 150;
                var since = Environment.TickCount - lastClickTick;
                if (lastClickTick != 0 && since >= 0 && since < gap) Thread.Sleep((int)(gap - since));
                checkStop();
                if (Ready(main, grid, row, options, out var point)
                    && Send(point, () => Ready(main, grid, row, options, out var again) && again == point, out sentAt))
                {
                    lastClickTick = Environment.TickCount;
                    return true;
                }
            }
            Thread.Sleep(200);
        }
        return false;
    }

    /// <summary>
    /// 보고서 2 위쪽 표의 줄이나 밀림 막대 한 자리를 한 번 누른다(AC-17024.6). 조건은 PressRow와 같고, 우리가 방금 넣은 누르기(<paramref name="own"/>)는
    /// 사람 입력으로 치지 않는다 — 그 뒤 사람이 조금이라도 만지면 다시 3초를 기다린다
    /// </summary>
    internal static bool PressPoint(IntPtr main, IntPtr target, Func<Point?> at, FstatOptions options, Action checkStop, ref long lastClickTick, ref uint own, out long sentAt)
    {
        sentAt = 0;
        var mine = own;
        bool Still() => (mine != 0 && options.LastInputTick() == mine) || options.IdleTime() >= Quiet;
        Point? Here()
        {
            if (!Still() || Native.ForegroundRoot() != main || at() is not Point p) return null;
            return Native.WindowFromPoint(new Native.POINT { X = p.X, Y = p.Y }) == target ? p : null;
        }
        var until = DateTime.UtcNow + options.ClickWait;
        var asked = false;
        while (DateTime.UtcNow < until)
        {
            checkStop();
            if (!asked && Still())
            {
                Native.BringForward(main);
                asked = true;
            }
            if (Here() != null)
            {
                var gap = (long)Native.GetDoubleClickTime() + 150;
                var since = Environment.TickCount - lastClickTick;
                if (lastClickTick != 0 && since >= 0 && since < gap) Thread.Sleep((int)(gap - since));
                checkStop();
                uint sent = 0;
                if (Here() is Point point && Send(point, () => Here() == point, out sentAt, () => sent = options.LastInputTick()))
                {
                    lastClickTick = Environment.TickCount;
                    own = sent;
                    return true;
                }
            }
            Thread.Sleep(200);
        }
        return false;
    }

    private static bool Ready(IntPtr main, IntPtr grid, int row, FstatOptions options, out Point point)
    {
        point = Point.Empty;
        if (options.IdleTime() < Quiet) return false;
        if (Native.ForegroundRoot() != main) return false;
        if (!Native.GetWindowRect(grid, out var r)) return false;
        try { point = PointOf(r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top, row); }
        catch (ArgumentOutOfRangeException) { return false; }
        var hit = Native.WindowFromPoint(new Native.POINT { X = point.X, Y = point.Y });
        return hit == grid;
    }

    /// <summary>커서를 그 자리로 옮기고, 조건을 한 번 더 본 뒤 맞을 때만 누른다. 누르든 말든 커서는 제자리로(커서 옮기기는 사람 입력 시각을 바꾸지 않음)</summary>
    private static bool Send(Point point, Func<bool> stillReady, out long sentAt, Action? sent = null)
    {
        // 트레이가 사람 입력과 견주는 시각이라 누르기보다 앞이어야 한다(AC-17008.3)
        sentAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        Native.GetCursorPos(out var saved);
        try
        {
            Native.SetCursorPos(point.X, point.Y);
            Thread.Sleep(30);
            if (!stillReady()) return false;
            var inputs = new[]
            {
                new Native.INPUT { type = Native.INPUT_MOUSE, mi = new Native.MOUSEINPUT { dwFlags = Native.MOUSEEVENTF_LEFTDOWN } },
                new Native.INPUT { type = Native.INPUT_MOUSE, mi = new Native.MOUSEINPUT { dwFlags = Native.MOUSEEVENTF_LEFTUP } },
            };
            Native.SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(Native.INPUT)));
            sent?.Invoke();
            Thread.Sleep(150);
            return true;
        }
        finally
        {
            Native.SetCursorPos(saved.X, saved.Y);
        }
    }
}
