using System;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using Precheck.Windows.Erp;

namespace Precheck.Windows.Quiet;

/// <summary>
/// 딸린 것까지 한 묶음(윈도 Job)으로 켜고 끄는 프로그램 하나(spec quiet-upload AC-18206.6). 크롬은 프로그램 여럿을 딸려 켜므로 맨 앞 하나만 끄면 남는다.
/// 묶음에는 '손잡이가 닫히면 모두 끝냄'을 걸어 두어, 이 도우미가 어떻게 끝나든(새 판 바꾸기 · 죽음) 남지 않는다. 우리가 켠 것 밖은 건드리지 않는다.
/// </summary>
public sealed class JobProcess : IQuietBrowser
{
    private const int BasicAccountingInformation = 1;
    private const int ExtendedLimitInformation = 9;
    private const uint KillOnJobClose = 0x00002000;
    private const uint ProcessQueryLimitedInformation = 0x1000;

    private readonly object gate = new object();
    private readonly CleanProcess process;
    private IntPtr job;

    private JobProcess(CleanProcess process, IntPtr job)
    {
        this.process = process;
        this.job = job;
    }

    /// <summary>켠다. 켜지 못하거나 묶지 못하면 null(묶지 못한 것은 바로 끈다).</summary>
    public static JobProcess? Start(string exe, string arguments)
    {
        var job = CreateJobObject(IntPtr.Zero, null);
        if (job == IntPtr.Zero) return null;
        var limits = new ExtendedLimits { Basic = new BasicLimits { LimitFlags = KillOnJobClose } };
        CleanProcess? process = null;
        try
        {
            if (SetInformationJobObject(job, ExtendedLimitInformation, ref limits, Marshal.SizeOf(typeof(ExtendedLimits))))
            {
                process = CleanProcess.StartBound(exe, arguments, started => AssignProcessToJobObject(job, started));
            }
            return process == null ? null : new JobProcess(process, job);
        }
        finally
        {
            if (process == null) CloseHandle(job);
        }
    }

    /// <summary>묶음에 남은 프로그램이 하나도 없나(맨 앞 것이 끝나도 딸린 것이 잠깐 더 산다). 놓은 묶음은 비었다.</summary>
    public bool IsEmpty
    {
        get
        {
            lock (gate)
            {
                return job == IntPtr.Zero
                    || (QueryInformationJobObject(job, BasicAccountingInformation, out var counts, Marshal.SizeOf(typeof(BasicAccounting)), IntPtr.Zero) && counts.ActiveProcesses == 0);
            }
        }
    }

    /// <summary>묶음의 것을 모두 끝낸다. 손잡이는 놓지 않아 끝났는지 볼 수 있다. 우리가 켠 것 밖은 건드리지 않는다.</summary>
    public void Kill()
    {
        lock (gate)
        {
            if (job != IntPtr.Zero) TerminateJobObject(job, 1);
        }
    }

    /// <summary>맨 앞 프로그램이 끝날 때까지 기다린다. 끝났으면 true.</summary>
    public bool WaitForExit(TimeSpan timeout) => process.WaitForExit(timeout);

    /// <summary>그 번호의 프로그램이 이 묶음에 있나.</summary>
    public bool Contains(int processId)
    {
        var other = OpenProcess(ProcessQueryLimitedInformation, false, processId);
        if (other == IntPtr.Zero) return false;
        try
        {
            lock (gate)
            {
                // 닫힌 묶음을 0으로 물으면 윈도는 '아무 묶음에나 있나'로 답한다
                return job != IntPtr.Zero && IsProcessInJob(other, job, out var inside) && inside;
            }
        }
        finally
        {
            CloseHandle(other);
        }
    }

    public bool Owns(TcpClient client) => LoopbackPeer.ProcessOf(client) is int id && Contains(id);

    /// <summary>묶음을 놓는다. 거기 남은 것은 윈도가 모두 끝낸다.</summary>
    public void Dispose()
    {
        lock (gate)
        {
            if (job != IntPtr.Zero) CloseHandle(job);
            job = IntPtr.Zero;
        }
        process.Dispose();
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BasicLimits
    {
        public long PerProcessUserTimeLimit;
        public long PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize;
        public UIntPtr MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass;
        public uint SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BasicAccounting
    {
        public long TotalUserTime;
        public long TotalKernelTime;
        public long ThisPeriodTotalUserTime;
        public long ThisPeriodTotalKernelTime;
        public uint TotalPageFaultCount;
        public uint TotalProcesses;
        public uint ActiveProcesses;
        public uint TotalTerminatedProcesses;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct IoCounters
    {
        public ulong ReadOperationCount;
        public ulong WriteOperationCount;
        public ulong OtherOperationCount;
        public ulong ReadTransferCount;
        public ulong WriteTransferCount;
        public ulong OtherTransferCount;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ExtendedLimits
    {
        public BasicLimits Basic;
        public IoCounters Io;
        public UIntPtr ProcessMemoryLimit;
        public UIntPtr JobMemoryLimit;
        public UIntPtr PeakProcessMemoryUsed;
        public UIntPtr PeakJobMemoryUsed;
    }

    [DllImport("kernel32.dll", EntryPoint = "CreateJobObjectW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr CreateJobObject(IntPtr attributes, string? name);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetInformationJobObject(IntPtr job, int infoClass, ref ExtendedLimits info, int length);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool QueryInformationJobObject(IntPtr job, int infoClass, out BasicAccounting info, int length, IntPtr returned);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool TerminateJobObject(IntPtr job, uint exitCode);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsProcessInJob(IntPtr process, IntPtr job, [MarshalAs(UnmanagedType.Bool)] out bool result);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint access, [MarshalAs(UnmanagedType.Bool)] bool inherit, int processId);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CloseHandle(IntPtr handle);
}
