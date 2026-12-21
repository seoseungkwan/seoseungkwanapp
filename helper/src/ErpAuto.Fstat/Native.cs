using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

namespace ErpAuto.Fstat;

/// <summary>Win32 몇 개. FStat 표 창에는 위치 · 창 묻기만 한다(막대 정보 묻기는 FStat을 죽인다 — 의원 PC 12:17)</summary>
internal static class Native
{
    public static TimeSpan IdleTime()
    {
        var last = LastInputTick();
        if (last == 0) return TimeSpan.Zero;
        var idle = unchecked((uint)Environment.TickCount - last);
        return TimeSpan.FromMilliseconds(idle);
    }

    public static uint LastInputTick()
    {
        var info = new LASTINPUTINFO { cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO)) };
        return GetLastInputInfo(ref info) ? info.dwTime : 0;
    }

    /// <summary>pid의 보이는 맨 위 창들(주 창 포함). 풍선 도움말 · 그림자처럼 물음이 없는 창은 뺀다(<see cref="FstatNames.IsDecoration"/>)</summary>
    public static List<IntPtr> TopWindows(int pid)
    {
        var list = new List<IntPtr>();
        EnumWindows((hwnd, _) =>
        {
            GetWindowThreadProcessId(hwnd, out var owner);
            if (owner == pid && IsWindowVisible(hwnd) && GetWindowRect(hwnd, out var r) && r.Right > r.Left && r.Bottom > r.Top
                && !FstatNames.IsDecoration(ClassOf(hwnd))) list.Add(hwnd);
            return true;
        }, IntPtr.Zero);
        return list;
    }

    /// <summary>제목이 꼭 <paramref name="title"/>인 보이는 맨 위 창(모든 프로세스)</summary>
    public static List<IntPtr> TitledWindows(string title)
    {
        var list = new List<IntPtr>();
        EnumWindows((hwnd, _) =>
        {
            if (IsWindowVisible(hwnd))
            {
                var text = new StringBuilder(64);
                GetWindowText(hwnd, text, text.Capacity);
                if (text.ToString() == title) list.Add(hwnd);
            }
            return true;
        }, IntPtr.Zero);
        return list;
    }

    /// <summary>pid의 exe가 <paramref name="folder"/> 아래인가</summary>
    public static bool UnderFolder(int pid, string folder)
    {
        var handle = OpenProcess(0x1000 /* PROCESS_QUERY_LIMITED_INFORMATION */, false, pid);
        if (handle == IntPtr.Zero) return false;
        try
        {
            var path = new StringBuilder(1024);
            var size = path.Capacity;
            if (!QueryFullProcessImageName(handle, 0, path, ref size)) return false;
            return path.ToString().StartsWith(folder.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase);
        }
        finally { CloseHandle(handle); }
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int max);
    [DllImport("kernel32.dll")] private static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] private static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder path, ref int size);
    [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr handle);

    public static string ClassOf(IntPtr hwnd)
    {
        var name = new StringBuilder(256);
        GetClassName(hwnd, name, name.Capacity);
        return name.ToString();
    }

    public static bool Alive(IntPtr hwnd) => IsWindow(hwnd) && IsWindowVisible(hwnd);

    public static IntPtr ForegroundRoot()
    {
        var fg = GetForegroundWindow();
        return fg == IntPtr.Zero ? IntPtr.Zero : GetAncestor(fg, 2 /* GA_ROOT */);
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X, Y; }

    [StructLayout(LayoutKind.Sequential)]
    private struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }

    [StructLayout(LayoutKind.Sequential)]
    public struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }

    [StructLayout(LayoutKind.Sequential)]
    public struct INPUT { public uint type; public MOUSEINPUT mi; }

    public const uint BM_CLICK = 0x00F5;
    public const int SW_RESTORE = 9;
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hwnd, int cmd);
    [DllImport("kernel32.dll")] public static extern uint WTSGetActiveConsoleSessionId();
    public const uint WM_COMMAND = 0x0111;
    private const uint WM_SETTEXT = 0x000C;
    private const uint WM_GETTEXT = 0x000D;
    public const uint WM_KEYDOWN = 0x0100;
    public const uint WM_KEYUP = 0x0101;
    public const uint WM_CHAR = 0x0102;
    public const int CBN_EDITCHANGE = 5;
    public const int CBN_SELCHANGE = 1;
    public const uint CB_FINDSTRINGEXACT = 0x0158;
    public const uint CB_SETCURSEL = 0x014E;
    public const uint GW_OWNER = 4;
    public const int VK_LEFT = 0x25;
    public const int VK_RIGHT = 0x27;
    public const int VK_UP = 0x26;
    public const int VK_DOWN = 0x28;
    /// <summary>답이 없는(멈춘) 창이면 기다리지 않고 바로 돌아온다</summary>
    public const uint SMTO_ABORTIFHUNG = 0x0002;
    /// <summary>답을 기다리는 창 말 하나에 기다리는 한도(AC-17011.5). 넘으면 E-AUTO-UIS-SLOW</summary>
    public const uint MessageWaitMs = 2000;
    [DllImport("user32.dll", EntryPoint = "SendMessageTimeoutW", SetLastError = true)]
    private static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam, uint flags, uint timeout, out IntPtr result);
    [DllImport("user32.dll", EntryPoint = "SendMessageTimeoutW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint msg, IntPtr wParam, string lParam, uint flags, uint timeout, out IntPtr result);
    [DllImport("user32.dll", EntryPoint = "SendMessageTimeoutW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint msg, IntPtr wParam, StringBuilder lParam, uint flags, uint timeout, out IntPtr result);
    [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hwnd, uint cmd);
    private const uint GW_HWNDNEXT = 2;
    private const uint GW_CHILD = 5;

    /// <summary>바로 아래 보이는 창들(위치 · 창 갈래만 묻는다)</summary>
    public static IEnumerable<IntPtr> VisibleChildren(IntPtr parent)
    {
        for (var child = GetWindow(parent, GW_CHILD); child != IntPtr.Zero; child = GetWindow(child, GW_HWNDNEXT))
            if (IsWindowVisible(child)) yield return child;
    }
    [DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr hwnd);

    public static IntPtr MakeWParam(int low, int high) => new IntPtr((high << 16) | (low & 0xFFFF));

    /// <summary>
    /// 답을 기다리는 창 말: 2초까지만 기다리고(멈춘 창이면 바로) 답이 없으면 E-AUTO-UIS-SLOW — 일꾼이 FStat을 기다리며 멈추지 않게.
    /// 그 창이 이미 없으면 화면이 바뀐 것이라 E-AUTO-UIS-SCREEN
    /// </summary>
    public static IntPtr Send(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam)
    {
        if (SendMessageTimeout(hwnd, msg, wParam, lParam, SMTO_ABORTIFHUNG, MessageWaitMs, out var result) == IntPtr.Zero)
            throw new FstatException(IsWindow(hwnd) ? FstatCodes.Slow : FstatCodes.Screen);
        return result;
    }

    /// <summary>그 창이 말에 답하나(빈 말 WM_NULL, 2초까지). 아무것도 바꾸지 않는다</summary>
    public static bool Answers(IntPtr hwnd) => SendMessageTimeout(hwnd, 0, IntPtr.Zero, IntPtr.Zero, SMTO_ABORTIFHUNG, MessageWaitMs, out _) != IntPtr.Zero;

    /// <summary><see cref="Send(IntPtr, uint, IntPtr, IntPtr)"/>와 같고 lParam이 글(CB_FINDSTRINGEXACT 등 — 다른 프로세스로는 윈도가 옮겨 줌)</summary>
    public static IntPtr SendText(IntPtr hwnd, uint msg, IntPtr wParam, string text)
    {
        if (SendMessageTimeout(hwnd, msg, wParam, text, SMTO_ABORTIFHUNG, MessageWaitMs, out var result) == IntPtr.Zero)
            throw new FstatException(IsWindow(hwnd) ? FstatCodes.Slow : FstatCodes.Screen);
        return result;
    }

    /// <summary>그 칸에 보이는 글(WM_GETTEXT, 2초까지 — 다른 프로세스 글은 윈도가 옮겨 준다). 표 · 환자 칸에는 부르지 않는다</summary>
    public static string TextOf(IntPtr hwnd)
    {
        var text = new StringBuilder(1024);
        if (SendMessageTimeout(hwnd, WM_GETTEXT, new IntPtr(text.Capacity), text, SMTO_ABORTIFHUNG, MessageWaitMs, out _) == IntPtr.Zero)
            throw new FstatException(IsWindow(hwnd) ? FstatCodes.Slow : FstatCodes.Screen);
        return text.ToString();
    }

    /// <summary>그 칸 하나의 글 바꾸기(WM_SETTEXT). 부르는 곳은 우리 저장 창 파일 이름 칸 · 개인정보 사유 칸 둘뿐이다</summary>
    public static void SetText(IntPtr hwnd, string text) => SendText(hwnd, WM_SETTEXT, IntPtr.Zero, text);

    /// <summary>그 칸 하나에만 키 하나(누름 · 뗌). 전체 입력이 아니다</summary>
    public static void Key(IntPtr hwnd, int vk)
    {
        Send(hwnd, WM_KEYDOWN, new IntPtr(vk), IntPtr.Zero);
        Send(hwnd, WM_KEYUP, new IntPtr(vk), new IntPtr(unchecked((int)0xC0000001)));
    }

    /// <summary>그 칸 하나에만 글자들</summary>
    public static void Chars(IntPtr hwnd, string text)
    {
        foreach (var c in text) Send(hwnd, WM_CHAR, new IntPtr(c), IntPtr.Zero);
    }
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);

    public const uint INPUT_MOUSE = 0;
    public const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    public const uint MOUSEEVENTF_LEFTUP = 0x0004;

    public delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc proc, IntPtr lParam);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int pid);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hwnd);
    /// <summary>창 꺼짐 읽기(창 모양 글자만 봄 — 그 창 화면 줄에 묻지 않음)</summary>
    [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr hwnd, StringBuilder name, int max);
    [DllImport("user32.dll")] private static extern bool GetLastInputInfo(ref LASTINPUTINFO info);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool BringWindowToTop(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool AttachThreadInput(uint attach, uint to, bool on);
    [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] private static extern bool IsHungAppWindow(IntPtr hwnd);

    /// <summary>
    /// 줄 클릭 전 FStat 주 창을 맨 앞으로(REQ-17022). 윈도는 뒤에서 도는 프로그램(예약 작업 일꾼)의 SetForegroundWindow를
    /// 무시하므로 지금 앞 창의 입력 줄에 잠깐 붙었다가(AttachThreadInput) 올리고 바로 뗀다. 키 · 마우스 넣기는 없다
    /// </summary>
    public static void BringForward(IntPtr hwnd)
    {
        // 응답 없는 창에 붙거나 올리면 일꾼이 그 창을 기다리며 멈출 수 있다 → FStat이 응답 없으면 올리지 않고, 앞 창이 응답 없으면 붙지 않는다
        if (IsHungAppWindow(hwnd)) return;
        var fg = GetForegroundWindow();
        var me = GetCurrentThreadId();
        var other = fg == IntPtr.Zero ? 0u : GetWindowThreadProcessId(fg, out _);
        var attached = other != 0 && other != me && !IsHungAppWindow(fg) && AttachThreadInput(me, other, true);
        try
        {
            BringWindowToTop(hwnd);
            SetForegroundWindow(hwnd);
        }
        finally
        {
            if (attached) AttachThreadInput(me, other, false);
        }
    }
    [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern uint GetDoubleClickTime();
    [DllImport("user32.dll", SetLastError = true)] public static extern uint SendInput(uint count, INPUT[] inputs, int size);
}
