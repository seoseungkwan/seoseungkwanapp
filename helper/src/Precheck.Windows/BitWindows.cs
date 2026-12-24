using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security;
using System.Security.Principal;
using System.Threading;
using Accessibility;
using Precheck.Core.Input;

namespace Precheck.Windows;

/// <summary>
/// 외래진료실 · 내원내역 창을 찾고, 켜고, 되돌리고, 도구 줄의 [외래환자]를 누른다(bit-open REQ-19601). 차례와 기다림은 Core VisitsOpener에 있다.
/// 켜는 것은 등록한 설치 위치의 EXE\BITDoctorOrder.exe 하나이고, 그 프로그램은 관리자 권한을 요구하므로(2026-12-24) 이 도우미가 관리자 토큰일 때만 켠다: 아니면 허락 창이 뜬다.
/// 누르는 것은 [외래환자] 하나이고 접근성(MSAA)의 기본 동작만 쓴다: 마우스 · 키보드 · 초점을 쓰지 않는다. 로그인 창 · 안내 창의 단추를 누르는 길은 없다.
/// </summary>
internal sealed class BitWindows : IBitWindows
{
    /// <summary>도구 줄이 든 칸의 접근성 이름(Infragistics 도구 줄).</summary>
    private const string ToolArea = "DockTop";
    private const string ToolName = "외래환자";
    private const int ToolDepth = 3;

    private const int RolePushButton = 0x2B;
    private const int StateUnavailable = 0x1;
    private const int StateInvisible = 0x8000;
    private const int SW_RESTORE = 9;
    private const int RestoreMs = 2000;
    private const int PollMs = 50;

    /// <summary>단추를 찾는 한도. 실제 비트에서 1.3~2.1초 걸렸다.</summary>
    private const int FindMs = 15000;

    private readonly NativeTarget target;
    private readonly Func<bool> elevated;
    private Thread? worker;

    /// <param name="elevated">이 도우미가 관리자 토큰인가. 시험에서만 바꾼다.</param>
    public BitWindows(NativeTarget target, Func<bool>? elevated = null)
    {
        this.target = target;
        this.elevated = elevated ?? IsAdministrator;
    }

    public bool CanStart => elevated();

    private static bool IsAdministrator()
    {
        try
        {
            using var identity = WindowsIdentity.GetCurrent();
            return new WindowsPrincipal(identity).IsInRole(WindowsBuiltInRole.Administrator);
        }
        catch (Exception e) when (e is SecurityException || e is UnauthorizedAccessException)
        {
            return false;
        }
    }

    public BitWindowsState Look()
    {
        var pids = target.Candidates();
        if (pids.Count == 0) return target.Running() ? BitWindowsState.Unreachable : BitWindowsState.Off;
        if (pids.Count > 1) return BitWindowsState.Several;
        var mains = UChartAutomation.TopWindows(pids, UiFingerprint.OutpatientWindow);
        var lists = UChartAutomation.TopWindows(pids, UiFingerprint.VisitsWindow);
        if (mains.Count > 1 || lists.Count > 1) return BitWindowsState.Several;
        if (mains.Count == 0) return BitWindowsState.Starting;
        if (lists.Count == 1) return BitWindowsState.Both;
        return IsWindowEnabled(mains[0]) ? BitWindowsState.MainOnly : BitWindowsState.MainBlocked;
    }

    public bool Start()
    {
        var exe = target.ExePath;
        if (!CanStart || exe == null) return false;
        try
        {
            using var started = Process.Start(new ProcessStartInfo(exe) { UseShellExecute = true, WorkingDirectory = Path.GetDirectoryName(exe) });
            return true;
        }
        catch (Exception e) when (e is Win32Exception || e is InvalidOperationException || e is IOException)
        {
            return false;
        }
    }

    public bool Restore()
    {
        var restored = false;
        // 본 화면을 되돌리면 함께 숨었던 내원내역이 내려간 채 나올 수 있어 한 번 더 본다
        for (var pass = 0; pass < 2; pass++)
        {
            var pids = target.ProcessIds();
            var down = UChartAutomation.TopWindows(pids, UiFingerprint.OutpatientWindow)
                .Concat(UChartAutomation.TopWindows(pids, UiFingerprint.VisitsWindow)).Where(IsIconic).ToList();
            if (down.Count == 0) return restored;
            foreach (var window in down) ShowWindowAsync(window, SW_RESTORE);
            restored = true;
            var watch = Stopwatch.StartNew();
            while (down.Any(IsIconic) && watch.ElapsedMilliseconds < RestoreMs) Thread.Sleep(PollMs);
        }
        return restored;
    }

    /// <summary>
    /// 찾기와 누르기는 딴 스레드에서 한다: 비트가 바쁘거나 누른 뒤 묻는 창을 띄우면 답이 오지 않는다. 찾은 뒤 누를지는 여기서 정하고(멈췄거나 본 화면이 막혔으면 누르지 않음),
    /// 한도를 넘겨 버린 찾기는 나중에 찾아도 누르지 않는다. 누른 뒤의 답은 기다리지 않는다: 창이 뜨는지로 안다.
    /// </summary>
    public bool PressOutpatients(Func<bool> stop)
    {
        // 앞의 찾기가 아직 비트의 답을 기다리면 또 보내지 않는다
        if (stop() || worker is { IsAlive: true }) return false;
        var mains = UChartAutomation.TopWindows(target.ProcessIds(), UiFingerprint.OutpatientWindow);
        if (mains.Count != 1) return false;
        var main = mains[0];

        var press = new ToolPress(main);
        worker = new Thread(press.Run) { IsBackground = true, Name = "bit-open" };
        worker.SetApartmentState(ApartmentState.STA);
        worker.Start();

        var watch = Stopwatch.StartNew();
        while (!press.Searched.WaitOne(PollMs) && !stop() && watch.ElapsedMilliseconds < FindMs)
        {
        }
        // 찾는 사이에 사람이 눌러 내원내역이 이미 떴거나 다른 창이 앞을 막았을 수 있다: 누르기 바로 앞에 다시 본다(AC-19601.3)
        var go = press.Found && !stop() && Look() == BitWindowsState.MainOnly && IsWindowEnabled(main);
        press.Decide(go);
        return go;
    }

    /// <summary>[외래환자] 한 번 누르기. 스레드 하나가 찾고, 누르라고 할 때만 누른다.</summary>
    private sealed class ToolPress
    {
        private readonly IntPtr main;
        private readonly ManualResetEvent decided = new ManualResetEvent(false);
        private volatile bool found;
        private volatile bool go;

        public ToolPress(IntPtr main) => this.main = main;

        /// <summary>찾기가 끝났다(못 찾은 것도).</summary>
        public ManualResetEvent Searched { get; } = new ManualResetEvent(false);

        public bool Found => found;

        public void Decide(bool press)
        {
            go = press;
            decided.Set();
        }

        public void Run()
        {
            try
            {
                var button = FindButton(main);
                found = button != null;
                Searched.Set();
                if (button == null) return;
                decided.WaitOne();
                if (go) button.Value.Item.accDoDefaultAction(button.Value.Child);
            }
            catch (Exception e) when (e is not OutOfMemoryException)
            {
                // 비트가 닫혔거나 답하지 않았다. 스레드 밖으로 나가면 도우미가 죽는다
            }
            finally
            {
                Searched.Set();
            }
        }
    }

    // ── 접근성 ─────────────────────────────────────────────

    /// <summary>도구 줄에서 이름이 '외래환자'(앞뒤 빈칸 뺌)인 누르기 단추가 하나뿐이고 눌릴 수 있으면 그것. 없거나 여럿이면 null.</summary>
    private static (IAccessible Item, object Child)? FindButton(IntPtr main)
    {
        var windows = new List<IntPtr>();
        EnumChildWindows(main, (window, _) =>
        {
            if (IsWindowVisible(window)) windows.Add(window);
            return true;
        }, IntPtr.Zero);

        var buttons = new List<(IAccessible Item, object Child)>();
        foreach (var window in windows)
        {
            var area = Ask(() => GridColumn.AccessibleOf(window));
            if (area != null && Ask(() => area.get_accName(0)) == ToolArea) Collect(area, ToolDepth, buttons);
        }
        if (buttons.Count != 1) return null;
        var (item, child) = buttons[0];
        // 상태를 못 읽으면 누르지 않는다
        var state = Ask(() => item.get_accState(child)) as int?;
        return state != null && (state & (StateUnavailable | StateInvisible)) == 0 ? (item, child) : null;
    }

    private static void Collect(IAccessible parent, int depth, List<(IAccessible Item, object Child)> buttons)
    {
        foreach (var one in Ask(() => GridColumn.ChildrenInChunks(parent).ToList()) ?? new List<object>())
        {
            // 자식은 개체이거나, 부모에게 번호로 묻는 단순한 것이다
            var item = one as IAccessible ?? parent;
            var child = one is IAccessible ? 0 : one;
            if (Ask(() => item.get_accName(child))?.Trim() == ToolName && Ask(() => (object)GridColumn.RoleOf(item, child)) is RolePushButton) buttons.Add((item, child));
            if (one is IAccessible && depth > 1) Collect(item, depth - 1, buttons);
        }
    }

    /// <summary>접근성에 하나를 묻는다. 답을 못 하는 것은 없는 것으로 본다.</summary>
    private static T? Ask<T>(Func<T?> read) where T : class
    {
        try
        {
            return read();
        }
        catch (Exception e) when (GridColumn.IsAccessError(e))
        {
            return null;
        }
    }

    // ── Win32 ──────────────────────────────────────────────

    private delegate bool EnumProc(IntPtr window, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool EnumChildWindows(IntPtr parent, EnumProc callback, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr window);

    [DllImport("user32.dll")]
    private static extern bool IsWindowEnabled(IntPtr window);

    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr window);

    [DllImport("user32.dll")]
    private static extern bool ShowWindowAsync(IntPtr window, int command);
}
