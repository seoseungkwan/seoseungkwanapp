using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Precheck.Core.Input;

namespace Precheck.Windows;

internal enum TypeResult
{
    Ok,

    /// <summary>한 글자도 보내지 않았다: 비트 화면은 그대로다.</summary>
    Nothing,

    /// <summary>보내다 초점이 벗어났거나 칸 글이 다르다: Enter를 누르지 않았다.</summary>
    Broken,
}

/// <summary>
/// 비트 표에 글자를 치고 화면을 누르는 Win32 부분(dx-input REQ-18507 · REQ-18508). 의원 도구의 묶음 처방 넣기(2026-12-18~21 실제 비트에서 확인)를 옮겼다.
/// 글자는 유니코드로 하나씩 보내 한글 입력기 상태와 상관없고, 글자마다 초점이 그 표 안인지 본 뒤에만 다음 글자를 보낸다(다른 칸에 쳐지지 않게).
/// 누르기는 그 점의 창이 누르려는 창일 때만 한다. 창 글은 견주기만 하고 남기지 않는다.
/// </summary>
internal static class ScreenInput
{
    private const string FormsClass = "WindowsForms10.";
    private const string FormsEdit = "WindowsForms10.EDIT.";

    private const uint WmNull = 0x0000;
    private const uint WmGetText = 0x000D;
    private const uint WmGetTextLength = 0x000E;
    private const uint SmtoAbortIfHung = 0x0002;
    private const uint InputMouse = 0;
    private const uint InputKeyboard = 1;
    private const uint KeyUp = 0x0002;
    private const uint Unicode = 0x0004;
    private const uint MouseLeftDown = 0x0002;
    private const uint MouseLeftUp = 0x0004;
    private const uint MouseRightDown = 0x0008;
    private const uint MouseRightUp = 0x0010;
    private const ushort VkReturn = 0x0D;
    private const ushort VkEscape = 0x1B;
    private const uint GaRoot = 2;
    private const uint PmNoRemove = 0x0000;

    private const int MaxText = 50000;
    private const uint MessageWaitMs = 1000;
    private const uint BusyProbeMs = 200;
    private const int SyncRounds = 3;
    private const int FocusTries = 3;
    private const int FocusWaitMs = 50;
    private const int StableMs = 150;
    private const int StablePollMs = 15;
    private const int EditorWaitMs = 500;
    private const int LostWaitMs = 400;
    private const int PollMs = 50;
    private const int FocusPollMs = 20;
    private const int KeysUpWaitMs = 2000;
    private const int FrontWaitMs = 500;

    /// <summary>화면 배율 때문에 한두 점 어긋나 보일 수 있다.</summary>
    private const int CursorSlackPx = 2;

    /// <summary>Shift · Ctrl · Alt · Win. 누른 채로 치면 다른 단축키가 된다.</summary>
    private static readonly int[] Modifiers = { 0x10, 0x11, 0x12, 0x5B, 0x5C };

    private delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);

    // ── 창 보기 ────────────────────────────────────────────

    /// <summary>
    /// 비트 창 스레드가 쌓인 메시지를 처리하게 한다(빈 메시지 세 번). 그 뒤 본 초점 · 글이 지금 모습이다. 1초 안에 답이 없으면 false.
    /// </summary>
    public static bool Settle(IntPtr window)
    {
        for (var i = 0; i < SyncRounds; i++)
        {
            if (SendMessageTimeout(window, WmNull, IntPtr.Zero, IntPtr.Zero, SmtoAbortIfHung, MessageWaitMs, out _) == IntPtr.Zero) return false;
        }
        return true;
    }

    public static bool Responsive(IntPtr window) =>
        SendMessageTimeout(window, WmNull, IntPtr.Zero, IntPtr.Zero, SmtoAbortIfHung, BusyProbeMs, out _) != IntPtr.Zero;

    public static string ClassOf(IntPtr window)
    {
        var name = new StringBuilder(256);
        return GetClassName(window, name, name.Capacity) > 0 ? name.ToString() : "";
    }

    public static bool IsForms(IntPtr window) => ClassOf(window).StartsWith(FormsClass, StringComparison.Ordinal);

    /// <summary>칸 글(WM_GETTEXT). 못 읽으면 null이다: 빈 칸으로 보지 않는다.</summary>
    public static string? TextOf(IntPtr window)
    {
        if (SendMessageTimeout(window, WmGetTextLength, IntPtr.Zero, IntPtr.Zero, SmtoAbortIfHung, MessageWaitMs, out var size) == IntPtr.Zero) return null;
        var length = (int)Math.Min(size.ToInt64(), MaxText);
        if (length <= 0) return "";
        var text = new StringBuilder(length + 1);
        return SendMessageTimeout(window, WmGetText, new IntPtr(text.Capacity), text, SmtoAbortIfHung, MessageWaitMs, out _) == IntPtr.Zero ? null : text.ToString();
    }

    public static ScreenRect WindowOnScreen(IntPtr window) =>
        GetWindowRect(window, out var r) ? new ScreenRect(r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top) : default;

    /// <summary>그 창이 가장 많이 걸친 모니터의 자리. 화면에 없는 창이면 빈 자리.</summary>
    public static ScreenRect MonitorOf(IntPtr window)
    {
        var info = new MonitorInfo { Size = Marshal.SizeOf(typeof(MonitorInfo)) };
        var monitor = MonitorFromWindow(window, 0);
        if (monitor == IntPtr.Zero || !GetMonitorInfo(monitor, ref info)) return default;
        var r = info.Monitor;
        return new ScreenRect(r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top);
    }

    public static ScreenRect ClientOnScreen(IntPtr window)
    {
        if (!GetClientRect(window, out var client)) return default;
        var origin = new Point();
        return ClientToScreen(window, ref origin) ? new ScreenRect(origin.X, origin.Y, client.Right - client.Left, client.Bottom - client.Top) : default;
    }

    public static List<IntPtr> ChildrenOf(IntPtr window)
    {
        var children = new List<IntPtr>();
        EnumChildWindows(window, (child, _) =>
        {
            children.Add(child);
            return true;
        }, IntPtr.Zero);
        return children;
    }

    // ── 맨 앞 · 초점 ───────────────────────────────────────

    /// <summary>그 창을 맨 앞으로. 내원내역에서 환자를 연 뒤라 다른 비트 창이 맨 앞일 수 있다.</summary>
    public static bool BringToFront(IntPtr window)
    {
        if (GetForegroundWindow() == window) return true;
        SetForegroundWindow(window);
        if (WaitFront(window)) return true;
        // 윈도우가 앞으로 가져오기를 막으면 맨 앞 창의 입력에 잠깐 붙어서 한 번 더 한다
        var front = GetWindowThreadProcessId(GetForegroundWindow(), out _);
        var self = GetCurrentThreadId();
        PeekMessage(out _, IntPtr.Zero, 0, 0, PmNoRemove);
        if (front == 0 || !AttachThreadInput(self, front, true)) return false;
        try
        {
            BringWindowToTop(window);
            SetForegroundWindow(window);
        }
        finally
        {
            AttachThreadInput(self, front, false);
        }
        return WaitFront(window);
    }

    private static bool WaitFront(IntPtr window)
    {
        for (var waited = 0; waited <= FrontWaitMs; waited += PollMs)
        {
            if (GetForegroundWindow() == window) return true;
            Thread.Sleep(PollMs);
        }
        return false;
    }

    public static bool WaitModifiersUp()
    {
        for (var waited = 0; waited <= KeysUpWaitMs; waited += PollMs)
        {
            if (!Array.Exists(Modifiers, key => (GetAsyncKeyState(key) & 0x8000) != 0)) return true;
            Thread.Sleep(PollMs);
        }
        return false;
    }

    /// <summary>초점을 그 표(또는 그 안)에 두고 0.15초 이어서 머무는지 본다. 비트가 늦게 초점을 옮기면 다시 둔다(세 번까지).</summary>
    public static bool HoldFocus(IntPtr grid)
    {
        var thread = GetWindowThreadProcessId(grid, out _);
        if (thread == 0) return false;
        for (var attempt = 0; attempt < FocusTries; attempt++)
        {
            if (!Settle(grid)) return false;
            if (!Inside(grid, FocusOf(thread)) && !PlaceFocus(thread, grid)) continue;
            if (Stays(thread, grid)) return true;
        }
        return false;
    }

    private static bool PlaceFocus(uint thread, IntPtr grid)
    {
        // AttachThreadInput은 두 스레드 모두 메시지 줄이 있어야 된다
        PeekMessage(out _, IntPtr.Zero, 0, 0, PmNoRemove);
        var self = GetCurrentThreadId();
        if (!AttachThreadInput(self, thread, true)) return false;
        try
        {
            SetFocus(grid);
        }
        finally
        {
            AttachThreadInput(self, thread, false);
        }
        Thread.Sleep(FocusWaitMs);
        return Settle(grid) && Inside(grid, FocusOf(thread));
    }

    private static bool Stays(uint thread, IntPtr grid)
    {
        for (var waited = 0; waited < StableMs; waited += StablePollMs)
        {
            Thread.Sleep(StablePollMs);
            if (!Settle(grid) || !Inside(grid, FocusOf(thread))) return false;
        }
        return true;
    }

    private static bool Inside(IntPtr grid, IntPtr focus) => focus != IntPtr.Zero && (focus == grid || IsChild(grid, focus));

    private static IntPtr FocusOf(uint thread)
    {
        var info = new GuiThreadInfo { Size = Marshal.SizeOf(typeof(GuiThreadInfo)) };
        return GetGUIThreadInfo(thread, ref info) ? info.Focus : IntPtr.Zero;
    }

    /// <summary>마지막으로 치지 못한 까닭(창 종류 · 자리만, 글 없음). 가짜 비트 시험이 읽는다.</summary>
    internal static string Trace { get; set; } = "";

    /// <summary>지금 그 표에 쳐도 되는가. 비트 자동 완성 창이 잠깐 쥐고 있으면 돌아올 때까지 1.5초까지 기다린다(판단은 Core TypingFocus).</summary>
    private static bool CanType(uint thread, IntPtr grid, IntPtr main, Func<IntPtr, bool> isAutoComplete)
    {
        var clock = Stopwatch.StartNew();
        var waited = false;
        for (;;)
        {
            // 맨 앞을 먼저 보고 초점을 마지막에 본다: 글자를 보내기 바로 앞이 초점 확인이 되게
            var front = GetForegroundWindow();
            var focus = FocusOf(thread);
            var inGrid = Inside(grid, focus);
            var held = false;
            var switching = false;
            if (!(inGrid && front == main))
            {
                held = isAutoComplete(front) || (focus != IntPtr.Zero && isAutoComplete(GetAncestor(focus, GaRoot)));
                switching = (front == main || front == IntPtr.Zero) && (focus == IntPtr.Zero || focus == main);
            }
            var step = TypingFocus.Next(inGrid, front == main, held, switching, clock.ElapsedMilliseconds);
            if (step == TypingStep.Stop)
            {
                Trace = $"front {ClassOf(front)} main {front == main} focus {ClassOf(focus)} inGrid {inGrid} held {held} ms {clock.ElapsedMilliseconds}";
                return false;
            }
            if (step == TypingStep.Go)
            {
                if (!waited || (Stays(thread, grid) && GetForegroundWindow() == main)) return true;
                if (clock.ElapsedMilliseconds >= TypingFocus.AutoCompleteWaitMs) return false;
            }
            else
            {
                waited = true;
            }
            Thread.Sleep(FocusPollMs);
        }
    }

    // ── 표의 편집 칸 ───────────────────────────────────────

    /// <summary>표 안에 보이는 편집 칸. 없으면 Zero.</summary>
    public static IntPtr EditorOf(IntPtr grid) =>
        ChildrenOf(grid).Find(child =>
        {
            if (!IsWindowVisible(child)) return false;
            var kind = ClassOf(child);
            return string.Equals(kind, "Edit", StringComparison.OrdinalIgnoreCase) || kind.StartsWith(FormsEdit, StringComparison.OrdinalIgnoreCase);
        });

    /// <summary>쓰던 글이 열려 있지 않다. 글을 못 읽으면 있는 것으로 본다: 줄을 옮기면 그 글이 칸에 들어가 버린다.</summary>
    public static bool EditorClean(IntPtr grid)
    {
        var editor = EditorOf(grid);
        return editor == IntPtr.Zero || TextOf(editor)?.Trim().Length == 0;
    }

    // ── 글자 ───────────────────────────────────────────────

    /// <summary>글자를 하나씩 친다. 편집 칸이 보이면 그 글이 코드와 같아야 Ok다. Enter는 누르지 않는다.</summary>
    public static TypeResult TypeChars(string code, IntPtr grid, IntPtr main, Func<IntPtr, bool> isAutoComplete)
    {
        var thread = GetWindowThreadProcessId(grid, out _);
        for (var i = 0; i < code.Length; i++)
        {
            // 자동 완성 창이 뜨는 순간에 친 글자는 칸에 안 남을 수 있다: 칸이 그대로면 한 번만 다시 친다
            for (var again = false; ; again = true)
            {
                if (!CanType(thread, grid, main, isAutoComplete)) return i == 0 && !again ? TypeResult.Nothing : TypeResult.Broken;
                var sent = SendCount(Key(0, code[i], Unicode), Key(0, code[i], Unicode | KeyUp));
                if (sent != 2) return i == 0 && sent == 0 && !again ? TypeResult.Nothing : TypeResult.Broken;
                if (!Settle(grid) || !CanType(thread, grid, main, isAutoComplete)) return TypeResult.Broken;
                if (again || !Lost(grid, code, i)) break;
            }
        }
        for (var waited = 0; ; waited += PollMs)
        {
            var editor = EditorOf(grid);
            if (editor == IntPtr.Zero || GridPick.SameCode(TextOf(editor), code)) return TypeResult.Ok;
            if (waited >= EditorWaitMs) return TypeResult.Broken;
            Thread.Sleep(PollMs);
        }
    }

    /// <summary>친 글자가 0.4초를 기다려도 칸에 안 나타났나. 편집 칸이 안 보이거나 칸 글이 다른 모양이면 아니다.</summary>
    private static bool Lost(IntPtr grid, string code, int index)
    {
        for (var waited = 0; ; waited += FocusPollMs)
        {
            var editor = EditorOf(grid);
            if (editor == IntPtr.Zero || TypingFocus.Seen(code, index, TextOf(editor)) != TypedChar.Missing) return false;
            if (waited >= LostWaitMs) return Settle(grid);
            Thread.Sleep(FocusPollMs);
        }
    }

    public static bool PressEnter(IntPtr grid, IntPtr main, Func<IntPtr, bool> isAutoComplete)
    {
        if (!CanType(GetWindowThreadProcessId(grid, out _), grid, main, isAutoComplete)) return false;
        return Tap(VkReturn);
    }

    /// <summary>Esc 한 번. 맨 앞이 그 창들 가운데 하나일 때만 누른다.</summary>
    public static bool PressEscape(params IntPtr[] fronts) => Array.IndexOf(fronts, GetForegroundWindow()) >= 0 && Tap(VkEscape);

    private static bool Tap(ushort key)
    {
        var scan = (ushort)MapVirtualKey(key, 0);
        return Send(Key(key, scan, 0), Key(key, scan, KeyUp));
    }

    // ── 마우스 ─────────────────────────────────────────────

    public static bool RightClick(IntPtr owner, int x, int y) => Click(owner, x, y, MouseRightDown, MouseRightUp);

    public static bool LeftClick(IntPtr owner, int x, int y) => Click(owner, x, y, MouseLeftDown, MouseLeftUp);

    /// <summary>두 번 누르기: 첫 번째는 LeftClick과 똑같이 확인하고, 바로 이어 한 번 더 누른다.</summary>
    public static bool DoubleClick(IntPtr owner, int x, int y) => LeftClick(owner, x, y) && Send(MouseKey(MouseLeftDown)) && SendAfterDown(MouseLeftUp);

    /// <summary>그 점의 창이 owner이거나 그 안일 때만 누른다: 다른 창이 가리고 있으면 누르지 않고 false다.</summary>
    private static bool Click(IntPtr owner, int x, int y, uint down, uint up)
    {
        if (!SetCursorPos(x, y)) return false;
        Thread.Sleep(FocusWaitMs);
        var hit = WindowFromPoint(new Point { X = x, Y = y });
        if (hit != owner && !IsChild(owner, hit)) return false;
        // 그사이 사람이 마우스를 움직였으면 다른 자리가 눌린다
        if (!GetCursorPos(out var now) || Math.Abs(now.X - x) > CursorSlackPx || Math.Abs(now.Y - y) > CursorSlackPx) return false;
        return Send(MouseKey(down)) && SendAfterDown(up);
    }

    private static bool SendAfterDown(uint up)
    {
        Thread.Sleep(FocusPollMs);
        return Send(MouseKey(up));
    }

    public static (int X, int Y)? Cursor() => GetCursorPos(out var point) ? (point.X, point.Y) : ((int, int)?)null;

    public static void MoveCursor((int X, int Y)? point)
    {
        if (point != null) SetCursorPos(point.Value.X, point.Value.Y);
    }

    private static bool Send(params Input[] inputs) => SendCount(inputs) == inputs.Length;

    private static int SendCount(params Input[] inputs) => (int)SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(Input)));

    private static Input Key(ushort key, ushort scan, uint flags) =>
        new Input { Type = InputKeyboard, Union = new InputUnion { Keyboard = new KeyboardInput { Key = key, Scan = scan, Flags = flags } } };

    private static Input MouseKey(uint flags) => new Input { Type = InputMouse, Union = new InputUnion { Mouse = new MouseInput { Flags = flags } } };

    // ── Win32 ──────────────────────────────────────────────

    [StructLayout(LayoutKind.Sequential)]
    private struct Point
    {
        public int X;
        public int Y;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Rect
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Input
    {
        public uint Type;
        public InputUnion Union;
    }

    // 마우스 칸이 가장 커서 공용체 크기를 맞춘다
    [StructLayout(LayoutKind.Explicit)]
    private struct InputUnion
    {
        [FieldOffset(0)]
        public MouseInput Mouse;

        [FieldOffset(0)]
        public KeyboardInput Keyboard;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MouseInput
    {
        public int X;
        public int Y;
        public uint Data;
        public uint Flags;
        public uint Time;
        public IntPtr Extra;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct KeyboardInput
    {
        public ushort Key;
        public ushort Scan;
        public uint Flags;
        public uint Time;
        public IntPtr Extra;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct GuiThreadInfo
    {
        public int Size;
        public uint Flags;
        public IntPtr Active;
        public IntPtr Focus;
        public IntPtr Capture;
        public IntPtr MenuOwner;
        public IntPtr MoveSize;
        public IntPtr Caret;
        public Rect CaretRect;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Message
    {
        public IntPtr Window;
        public uint Id;
        public IntPtr WParam;
        public IntPtr LParam;
        public uint Time;
        public int X;
        public int Y;
    }

    [DllImport("user32.dll")]
    private static extern bool EnumChildWindows(IntPtr parent, EnumProc callback, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr window);

    [DllImport("user32.dll")]
    private static extern bool GetWindowRect(IntPtr window, out Rect rect);

    [StructLayout(LayoutKind.Sequential)]
    private struct MonitorInfo
    {
        public int Size;
        public Rect Monitor;
        public Rect Work;
        public uint Flags;
    }

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromWindow(IntPtr window, uint flags);

    [DllImport("user32.dll", EntryPoint = "GetMonitorInfoW")]
    private static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);

    [DllImport("user32.dll")]
    private static extern bool GetClientRect(IntPtr window, out Rect rect);

    [DllImport("user32.dll")]
    private static extern bool ClientToScreen(IntPtr window, ref Point point);

    [DllImport("user32.dll")]
    private static extern bool IsChild(IntPtr parent, IntPtr window);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "GetClassNameW")]
    private static extern int GetClassName(IntPtr window, StringBuilder name, int max);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);

    [DllImport("user32.dll")]
    private static extern bool GetGUIThreadInfo(uint thread, ref GuiThreadInfo info);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr window);

    [DllImport("user32.dll")]
    private static extern bool BringWindowToTop(IntPtr window);

    [DllImport("user32.dll")]
    private static extern IntPtr GetAncestor(IntPtr window, uint flags);

    [DllImport("user32.dll")]
    private static extern bool AttachThreadInput(uint attach, uint attachTo, bool on);

    [DllImport("user32.dll")]
    private static extern IntPtr SetFocus(IntPtr window);

    [DllImport("user32.dll", EntryPoint = "PeekMessageW")]
    private static extern bool PeekMessage(out Message message, IntPtr window, uint first, uint last, uint remove);

    [DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();

    [DllImport("user32.dll")]
    private static extern short GetAsyncKeyState(int key);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint count, Input[] inputs, int size);

    [DllImport("user32.dll", EntryPoint = "MapVirtualKeyW")]
    private static extern uint MapVirtualKey(uint code, uint mapType);

    [DllImport("user32.dll")]
    private static extern IntPtr WindowFromPoint(Point point);

    [DllImport("user32.dll")]
    private static extern bool GetCursorPos(out Point point);

    [DllImport("user32.dll")]
    private static extern bool SetCursorPos(int x, int y);

    [DllImport("user32.dll", EntryPoint = "SendMessageTimeoutW")]
    private static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr wParam, IntPtr lParam, uint flags, uint timeout, out IntPtr result);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "SendMessageTimeoutW")]
    private static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr wParam, StringBuilder lParam, uint flags, uint timeout, out IntPtr result);
}
