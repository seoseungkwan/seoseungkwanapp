using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using Precheck.Core.Input;

namespace Precheck.Windows;

/// <summary>
/// 창구 모드 bit.input의 크롬 창 내리기·올리기(helper-direct design.md 4.2, AC-10803.2). 네이티브 모드는 확장이 창을 다루므로 쓰지 않는다.
/// 명령이 올 때(작업 잠금을 잡기 직전, CaptureBefore) 맨 앞 창을 보고 그 창 프로세스 이름이 chrome이면 기억한다. 첫 진행 직전(진행 창을 열기 직전,
/// LowerBefore) 그 창을 내리고, 입력이 끝나 진행 창을 닫을 때(성공·실패·끊김 모두) 올린다. 크롬이 아니면 아무 창도 건드리지 않는다.
/// 창 일이 실패해도 입력을 막지 않는다. 한 연결의 명령은 차례로 오므로 상태는 하나다.
/// </summary>
public sealed class BrowserWindow
{
    public const string ChromeProcess = "chrome";

    private const int ShowMinimize = 6;
    private const int ShowRestore = 9;

    private readonly Func<IntPtr> foreground;
    private readonly Func<IntPtr, string?> processName;
    private readonly Action<IntPtr> minimize;
    private readonly Action<IntPtr> restore;
    private readonly object gate = new object();
    private IntPtr captured;
    private IntPtr lowered;

    public BrowserWindow(Func<IntPtr> foreground, Func<IntPtr, string?> processName, Action<IntPtr> minimize, Action<IntPtr> restore)
    {
        this.foreground = foreground ?? throw new ArgumentNullException(nameof(foreground));
        this.processName = processName ?? throw new ArgumentNullException(nameof(processName));
        this.minimize = minimize ?? throw new ArgumentNullException(nameof(minimize));
        this.restore = restore ?? throw new ArgumentNullException(nameof(restore));
    }

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr window, int command);

    [DllImport("user32.dll")]
    private static extern bool IsWindow(IntPtr window);

    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr window);

    /// <summary>진짜 바탕화면: GetForegroundWindow·창 프로세스 이름·ShowWindow(최소화·되돌리기).</summary>
    public static BrowserWindow ForDesktop() => new BrowserWindow(
        GetForegroundWindow,
        WindowProcessName,
        window => ShowWindow(window, ShowMinimize),
        window =>
        {
            // 넣는 사이에 사람이 다시 올려 둔 창은 그대로 둔다(크게 편 창이 작아지지 않게)
            if (IsWindow(window) && IsIconic(window)) ShowWindow(window, ShowRestore);
        });

    private static string? WindowProcessName(IntPtr window)
    {
        GetWindowThreadProcessId(window, out var processId);
        if (processId == 0) return null;
        using var process = Process.GetProcessById((int)processId);
        return process.ProcessName;
    }

    /// <summary>작업 잠금을 잡기 직전에 맨 앞 창을 본다(명령이 온 때).</summary>
    public Func<IDisposable?> CaptureBefore(Func<IDisposable?> tryLock)
    {
        if (tryLock == null) throw new ArgumentNullException(nameof(tryLock));
        return () =>
        {
            Capture();
            return tryLock();
        };
    }

    /// <summary>진행 창을 열기 직전(첫 진행 직전)에 기억한 크롬 창을 내리고, 그 진행 창을 닫을 때 올린다.</summary>
    public Func<int, IProgressWindow> LowerBefore(Func<int, IProgressWindow> open)
    {
        if (open == null) throw new ArgumentNullException(nameof(open));
        return total =>
        {
            Lower();
            try
            {
                return new Restoring(open(total), this);
            }
            catch
            {
                Restore();
                throw;
            }
        };
    }

    private void Capture()
    {
        IntPtr window;
        try
        {
            window = foreground();
            if (window != IntPtr.Zero && !string.Equals(processName(window), ChromeProcess, StringComparison.OrdinalIgnoreCase)) window = IntPtr.Zero;
        }
        catch (Exception)
        {
            window = IntPtr.Zero;
        }
        lock (gate)
        {
            captured = window;
            lowered = IntPtr.Zero;
        }
    }

    private void Lower()
    {
        IntPtr window;
        lock (gate)
        {
            window = captured;
            captured = IntPtr.Zero;
            if (window == IntPtr.Zero || lowered != IntPtr.Zero) return;
        }
        try
        {
            minimize(window);
        }
        catch (Exception)
        {
            return;
        }
        lock (gate) lowered = window;
    }

    private void Restore()
    {
        IntPtr window;
        lock (gate)
        {
            window = lowered;
            lowered = IntPtr.Zero;
        }
        if (window == IntPtr.Zero) return;
        try
        {
            restore(window);
        }
        catch (Exception)
        {
            // 창이 닫혔거나 못 올려도 입력 결과는 그대로다
        }
    }

    /// <summary>진행 창을 그대로 쓰고, 닫을 때 한 번 크롬을 올린다.</summary>
    private sealed class Restoring : IProgressWindow
    {
        private readonly IProgressWindow inner;
        private readonly BrowserWindow owner;
        private bool restored;

        public Restoring(IProgressWindow inner, BrowserWindow owner)
        {
            this.inner = inner;
            this.owner = owner;
        }

        public bool StopPressed => inner.StopPressed;

        public void Update(int done, int total) => inner.Update(done, total);

        public void Dispose()
        {
            try
            {
                inner.Dispose();
            }
            finally
            {
                if (!restored)
                {
                    restored = true;
                    owner.Restore();
                }
            }
        }
    }
}
