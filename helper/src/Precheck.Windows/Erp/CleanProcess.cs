using System;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

namespace Precheck.Windows.Erp;

/// <summary>
/// 물려줄 손잡이를 딱 정해 프로그램 켜기(spec erp-tab AC-11416.1 · .3, design.md 6-2). 윈도 CreateProcess를 바로 부른다.
/// - 손잡이를 주지 않으면 하나도 물려주지 않는다(bInheritHandles = false) — 창 맡은 도우미(--erp) 켜기
/// - 주면 그것만 물려준다(PROC_THREAD_ATTRIBUTE_HANDLE_LIST) — 크롬에 관 손잡이 둘
/// Process.Start(HiddenStart.Info)는 이 프로세스의 물려줄 수 있는 손잡이를 모두 넘긴다. 창구의 듣기 소켓까지 넘어가, ERP 창이 떠 있는 동안 창구가 죽었다 켜지면
/// 47613을 다시 잡지 못해 청구까지 멈춘다(2026-12-12 검토에서 잼, CleanProcess.test.cs가 견준다).
/// </summary>
public sealed class CleanProcess : IDisposable
{
    private const uint CreateSuspended = 0x00000004;
    private const uint BelowNormalPriority = 0x00004000;
    private const uint CreateNoWindow = 0x08000000;
    private const uint CreateUnicodeEnvironment = 0x00000400;
    private const uint ExtendedStartupInfoPresent = 0x00080000;
    private static readonly IntPtr HandleListAttribute = new IntPtr(0x00020002);
    private const uint WaitObject0 = 0;

    private readonly object gate = new object();
    private IntPtr handle;

    private CleanProcess(IntPtr handle, int id)
    {
        this.handle = handle;
        Id = id;
    }

    public int Id { get; }

    /// <summary>켠다. 켜지 못하면 null. 일하는 폴더는 exe 폴더다.</summary>
    /// <param name="exe">exe 절대 경로.</param>
    /// <param name="arguments">exe 뒤의 인자 글(빈칸이 든 인자는 부르는 쪽이 따옴표로 싼다).</param>
    /// <param name="hidden">콘솔 창 없이(CREATE_NO_WINDOW).</param>
    /// <param name="inherit">물려줄 손잡이(물려줄 수 있게 만든 것). 없으면 하나도 물려주지 않는다.</param>
    public static CleanProcess? Start(string exe, string arguments, bool hidden, params SafeHandle[] inherit) =>
        Launch(exe, arguments, hidden ? CreateNoWindow : 0, inherit, null);

    /// <summary>
    /// 멈춘 채 켜서 bind(프로세스 손잡이)로 묶은 뒤 돌린다(윈도 Job, spec quiet-upload AC-18206.6) — 묶기 전에 딸린 것이 빠져나가지 않는다.
    /// 콘솔 창 없이 · 물려주는 손잡이 없이 · 낮은 차례로(진료 프로그램이 먼저다). bind가 false면 끄고 null.
    /// </summary>
    internal static CleanProcess? StartBound(string exe, string arguments, Func<IntPtr, bool> bind) =>
        Launch(exe, arguments, CreateNoWindow | BelowNormalPriority | CreateSuspended, new SafeHandle[0], bind ?? throw new ArgumentNullException(nameof(bind)));

    private static CleanProcess? Launch(string exe, string arguments, uint options, SafeHandle[] inherit, Func<IntPtr, bool>? bind)
    {
        if (string.IsNullOrEmpty(exe) || !Path.IsPathRooted(exe) || exe.IndexOf('"') >= 0) throw new ArgumentException("exe는 절대 경로다", nameof(exe));
        if (arguments == null) throw new ArgumentNullException(nameof(arguments));
        if (inherit == null) throw new ArgumentNullException(nameof(inherit));

        var line = new StringBuilder("\"" + exe + "\"" + (arguments.Length == 0 ? "" : " " + arguments));
        var flags = CreateUnicodeEnvironment | options;
        var folder = Path.GetDirectoryName(exe);
        var startup = new StartupInfoEx();
        ProcessInformation started;
        bool ok;
        if (inherit.Length == 0)
        {
            startup.StartupInfo.Size = Marshal.SizeOf(typeof(StartupInfo));
            ok = CreateProcess(exe, line, IntPtr.Zero, IntPtr.Zero, false, flags, IntPtr.Zero, folder, ref startup, out started);
        }
        else
        {
            startup.StartupInfo.Size = Marshal.SizeOf(typeof(StartupInfoEx));
            using var list = new HandleList(inherit);
            startup.AttributeList = list.Pointer;
            ok = CreateProcess(exe, line, IntPtr.Zero, IntPtr.Zero, true, flags | ExtendedStartupInfoPresent, IntPtr.Zero, folder, ref startup, out started);
        }
        if (!ok) return null;
        var process = new CleanProcess(started.Process, started.ProcessId);
        if (bind != null)
        {
            if (bind(started.Process))
            {
                ResumeThread(started.Thread);
            }
            else
            {
                process.Kill();
                process.Dispose();
                process = null;
            }
        }
        CloseHandle(started.Thread);
        return process;
    }

    public bool HasExited => WaitForExit(TimeSpan.Zero);

    /// <summary>끝날 때까지 기다린다. 끝났으면 true.</summary>
    public bool WaitForExit(TimeSpan timeout)
    {
        lock (gate)
        {
            return handle == IntPtr.Zero || WaitForSingleObject(handle, (uint)Math.Max(0, Math.Min(int.MaxValue, timeout.TotalMilliseconds))) == WaitObject0;
        }
    }

    /// <summary>우리가 켠 이 프로그램 하나만 끈다. 이미 끝났으면 아무것도 하지 않는다.</summary>
    public void Kill()
    {
        lock (gate)
        {
            if (handle != IntPtr.Zero && !HasExited) TerminateProcess(handle, 1);
        }
    }

    /// <summary>손잡이만 놓는다(프로그램은 그대로 돈다).</summary>
    public void Dispose()
    {
        lock (gate)
        {
            if (handle != IntPtr.Zero) CloseHandle(handle);
            handle = IntPtr.Zero;
        }
    }

    /// <summary>물려줄 손잡이 목록(STARTUPINFOEX의 속성 하나). CreateProcess가 끝날 때까지 살아 있어야 한다.</summary>
    private sealed class HandleList : IDisposable
    {
        private readonly SafeHandle[] handles;
        private readonly bool[] held;
        private IntPtr values;
        private bool ready;

        public HandleList(SafeHandle[] handles)
        {
            this.handles = handles;
            held = new bool[handles.Length];
            values = Marshal.AllocHGlobal(IntPtr.Size * handles.Length);
            try
            {
                for (var i = 0; i < handles.Length; i++)
                {
                    handles[i].DangerousAddRef(ref held[i]);
                    Marshal.WriteIntPtr(values, i * IntPtr.Size, handles[i].DangerousGetHandle());
                }
                var size = IntPtr.Zero;
                InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref size);
                Pointer = Marshal.AllocHGlobal(size);
                if (!InitializeProcThreadAttributeList(Pointer, 1, 0, ref size)) throw new Win32Exception();
                ready = true;
                if (!UpdateProcThreadAttribute(Pointer, 0, HandleListAttribute, values, new IntPtr(IntPtr.Size * handles.Length), IntPtr.Zero, IntPtr.Zero))
                {
                    throw new Win32Exception();
                }
            }
            catch
            {
                Dispose();
                throw;
            }
        }

        public IntPtr Pointer { get; private set; }

        public void Dispose()
        {
            if (ready) DeleteProcThreadAttributeList(Pointer);
            ready = false;
            Marshal.FreeHGlobal(Pointer);
            Pointer = IntPtr.Zero;
            Marshal.FreeHGlobal(values);
            values = IntPtr.Zero;
            for (var i = 0; i < handles.Length; i++)
            {
                if (held[i]) handles[i].DangerousRelease();
                held[i] = false;
            }
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct StartupInfo
    {
        public int Size;
        public IntPtr Reserved;
        public IntPtr Desktop;
        public IntPtr Title;
        public int X;
        public int Y;
        public int XSize;
        public int YSize;
        public int XCountChars;
        public int YCountChars;
        public int FillAttribute;
        public int Flags;
        public short ShowWindow;
        public short Reserved2Size;
        public IntPtr Reserved2;
        public IntPtr StdInput;
        public IntPtr StdOutput;
        public IntPtr StdError;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct StartupInfoEx
    {
        public StartupInfo StartupInfo;
        public IntPtr AttributeList;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ProcessInformation
    {
        public IntPtr Process;
        public IntPtr Thread;
        public int ProcessId;
        public int ThreadId;
    }

    [DllImport("kernel32.dll", EntryPoint = "CreateProcessW", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CreateProcess(string applicationName, StringBuilder commandLine, IntPtr processAttributes, IntPtr threadAttributes,
        [MarshalAs(UnmanagedType.Bool)] bool inheritHandles, uint creationFlags, IntPtr environment, string? currentDirectory,
        ref StartupInfoEx startupInfo, out ProcessInformation processInformation);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr attribute, IntPtr value, IntPtr size, IntPtr previous, IntPtr returnSize);

    [DllImport("kernel32.dll")]
    private static extern void DeleteProcThreadAttributeList(IntPtr list);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern uint ResumeThread(IntPtr thread);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool TerminateProcess(IntPtr handle, uint exitCode);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CloseHandle(IntPtr handle);
}
