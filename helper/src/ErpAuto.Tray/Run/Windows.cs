using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using System.Threading;
using ErpAuto.Core.Contracts;
using ErpAuto.Core.Schedule;
using Microsoft.Win32;
using Precheck.Core.Erp;
using Precheck.Windows.Erp;
using Precheck.Windows.Serve;

namespace ErpAuto.Tray.Run;

// 진짜 윈도 자리(시험은 가짜를 씀). 네트워크(HTTP) 코드는 없다 — ERP 사이트는 브라우저가 연다

internal static class Native
{
    [StructLayout(LayoutKind.Sequential)]
    internal struct LastInputInfo
    {
        public uint CbSize;
        public uint DwTime;
    }

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    internal static extern bool GetLastInputInfo(ref LastInputInfo info);

    [DllImport("user32.dll", SetLastError = true)]
    internal static extern IntPtr OpenInputDesktop(uint flags, [MarshalAs(UnmanagedType.Bool)] bool inherit, uint access);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    internal static extern bool SwitchDesktop(IntPtr desktop);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    internal static extern bool CloseDesktop(IntPtr desktop);

    [DllImport("kernel32.dll")]
    internal static extern uint SetThreadExecutionState(uint flags);

    internal const uint EsContinuous = 0x80000000;
    internal const uint EsSystemRequired = 0x00000001;

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    internal static extern bool GetNamedPipeServerProcessId(IntPtr pipe, out uint processId);

    [DllImport("kernel32.dll", SetLastError = true)]
    internal static extern IntPtr OpenProcess(uint access, [MarshalAs(UnmanagedType.Bool)] bool inherit, uint processId);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    [return: MarshalAs(UnmanagedType.Bool)]
    internal static extern bool QueryFullProcessImageName(IntPtr process, uint flags, StringBuilder name, ref uint size);

    [DllImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    internal static extern bool CloseHandle(IntPtr handle);

    internal const uint ProcessQueryLimited = 0x1000;

    internal delegate bool EnumProc(IntPtr hwnd, IntPtr param);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    internal static extern bool EnumWindows(EnumProc proc, IntPtr param);

    [DllImport("user32.dll")]
    internal static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint processId);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    internal static extern bool IsWindowVisible(IntPtr hwnd);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    internal static extern bool ShowWindow(IntPtr hwnd, int cmd);

    internal const int SwShowMinNoActive = 7;

    internal static string? ImagePath(uint pid)
    {
        var h = OpenProcess(ProcessQueryLimited, false, pid);
        if (h == IntPtr.Zero) return null;
        try
        {
            var sb = new StringBuilder(1024);
            var size = (uint)sb.Capacity;
            return QueryFullProcessImageName(h, 0, sb, ref size) ? sb.ToString(0, (int)size) : null;
        }
        finally
        {
            CloseHandle(h);
        }
    }
}

/// <summary>GetLastInputInfo · 잠김(입력 데스크톱으로 바꿀 수 없으면 잠김)</summary>
internal sealed class Win32Idle : IIdleProbe
{
    public DateTimeOffset LastInput
    {
        get
        {
            var info = new Native.LastInputInfo { CbSize = (uint)Marshal.SizeOf(typeof(Native.LastInputInfo)) };
            if (!Native.GetLastInputInfo(ref info)) return DateTimeOffset.Now;
            var idleMs = unchecked((uint)Environment.TickCount - info.DwTime);
            return DateTimeOffset.Now - TimeSpan.FromMilliseconds(idleMs);
        }
    }

    public bool Locked
    {
        get
        {
            const uint switchDesktop = 0x0100;
            var desk = Native.OpenInputDesktop(0, false, switchDesktop);
            if (desk == IntPtr.Zero) return true;
            try
            {
                return !Native.SwitchDesktop(desk);
            }
            finally
            {
                Native.CloseDesktop(desk);
            }
        }
    }
}

/// <summary>도는 동안 ES_CONTINUOUS | ES_SYSTEM_REQUIRED, 끝나면 ES_CONTINUOUS(같은 스레드에서 부름)</summary>
internal sealed class Win32Awake : IAwake
{
    public void Hold() => Native.SetThreadExecutionState(Native.EsContinuous | Native.EsSystemRequired);

    public void Release() => Native.SetThreadExecutionState(Native.EsContinuous);
}

/// <summary>일꾼 관 붙기 · 예약 작업 부르기</summary>
internal static class AgentPipes
{
    public static string Name()
    {
        using var me = WindowsIdentity.GetCurrent();
        using var self = Process.GetCurrentProcess();
        return $"seoseungkwan-erpauto-agent-{me.User?.Value}-{self.SessionId}";
    }

    public static AgentPipe? Connect()
    {
        var client = new NamedPipeClientStream(".", Name(), PipeDirection.InOut, PipeOptions.None);
        try
        {
            client.Connect(1000);
        }
        catch (Exception e) when (e is TimeoutException || e is IOException || e is UnauthorizedAccessException)
        {
            client.Dispose();
            return null;
        }
        string? exe = null;
        string? owner = null;
        if (Native.GetNamedPipeServerProcessId(client.SafePipeHandle.DangerousGetHandle(), out var pid)) exe = Native.ImagePath(pid);
        try
        {
            owner = (client.GetAccessControl().GetOwner(typeof(SecurityIdentifier)) as SecurityIdentifier)?.Value;
        }
        catch (Exception e) when (e is UnauthorizedAccessException || e is InvalidOperationException || e is IOException || e is IdentityNotMappedException)
        {
            owner = null;
        }
        return new AgentPipe(client, exe, owner);
    }

    /// <summary>예약 작업 `\Seoseungkwan\ErpAuto Agent`(높은 권한, 설치가 적음)를 부른다. UAC 없음</summary>
    public static void StartTask()
    {
        try
        {
            var info = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "schtasks.exe"), "/Run /TN \"" + AgentTask.Path + "\"")
            {
                CreateNoWindow = true,
                UseShellExecute = false,
                WindowStyle = ProcessWindowStyle.Hidden,
            };
            using var process = Process.Start(info);
            process?.WaitForExit(10_000);
        }
        catch (Exception e) when (e is Win32Exception || e is InvalidOperationException || e is IOException) { }
    }
}

/// <summary>%LOCALAPPDATA%\Seoseungkwan\ErpAuto 파일들. 기록은 logs\YYYY-MM.log(날짜 · 결과 · 칸 수만)</summary>
internal sealed class FileStore : IRunStore
{
    private static readonly UTF8Encoding Utf8 = new(false);
    private readonly string dir;

    public FileStore(string dir)
    {
        this.dir = dir;
        Directory.CreateDirectory(dir);
    }

    public ErpAutoSettings ReadSettings() => SettingsFile.Read(dir);

    public void WriteSettings(ErpAutoSettings s) => SettingsFile.Write(dir, s);

    public ErpAutoState ReadState(string today) => StateFile.Read(dir, today);

    public void WriteState(ErpAutoState st, string today) => StateFile.Write(dir, st, today);

    private string Logs => Path.Combine(dir, "logs");

    public void Append(LogLine line)
    {
        Directory.CreateDirectory(Logs);
        File.AppendAllText(Path.Combine(Logs, LogLine.FileName(line.At)), line.Format() + "\n", Utf8);
    }

    public IReadOnlyList<LogLine> Log
    {
        get
        {
            var list = new List<LogLine>();
            try
            {
                if (!Directory.Exists(Logs)) return list;
                foreach (var file in Directory.GetFiles(Logs, "????-??.log").OrderBy(f => f, StringComparer.Ordinal).Reverse().Take(3).Reverse())
                {
                    foreach (var text in File.ReadAllLines(file, Utf8))
                    {
                        var line = LogLine.Parse(text);
                        if (line != null) list.Add(line);
                    }
                }
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            return list.Count > 500 ? list.Skip(list.Count - 500).ToList() : list;
        }
    }

    private string PathOf(string name)
    {
        if (name.IndexOfAny(new[] { '\\', '/', ':' }) >= 0) throw new ArgumentException("이름만", nameof(name));
        return Path.Combine(dir, name);
    }

    public string? ReadText(string name)
    {
        var path = PathOf(name);
        try
        {
            return File.Exists(path) ? File.ReadAllText(path, Utf8) : null;
        }
        catch (IOException)
        {
            return null;
        }
    }

    public void WriteText(string name, string text)
    {
        var path = PathOf(name);
        var tmp = path + ".tmp";
        File.WriteAllText(tmp, text, Utf8);
        if (File.Exists(path)) File.Replace(tmp, path, null);
        else File.Move(tmp, path);
    }
}

/// <summary>
/// 트레이가 쥔 ERP 창(AC-17013.6): 도우미와 같은 길(BrowserFinder · BrowserProcess · --remote-debugging-pipe, 포트 없음),
/// 프로필 `%LOCALAPPDATA%\Seoseungkwan\ErpAuto\erp-browser\<chrome|edge>`. 다 채운 뒤에도 닫지 않고 Win32로 초점 없이 최소화한다
/// </summary>
internal sealed class ErpBrowserPort : IErpPort, IDisposable
{
    private readonly string dataDir;
    private readonly object gate = new();
    private readonly AutoResetEvent signal = new(false);
    private IErpBrowser? browser;
    private CdpClient? cdp;
    private ErpWindow? window;
    private string processName = "chrome";
    private HashSet<int> before = new();
    private TimeSpan skew = TimeSpan.Zero;
    private ErpReport? got;

    public ErpBrowserPort(string dataDir)
    {
        this.dataDir = dataDir;
    }

    private static HashSet<int> Pids(string name)
    {
        var set = new HashSet<int>();
        foreach (var proc in Process.GetProcessesByName(name))
        {
            set.Add(proc.Id);
            proc.Dispose();
        }
        return set;
    }

    private bool Ensure()
    {
        if (window != null && cdp != null && !cdp.IsClosed) return true;
        Close();
        var choice = BrowserFinder.ForThisPc().Find().FirstOrDefault();
        if (choice == null) return false;
        processName = choice.Kind == BrowserFinder.Edge ? "msedge" : "chrome";
        before = Pids(processName);
        browser = BrowserProcess.Start(choice, dataDir);
        if (browser == null) return false;
        cdp = new CdpClient(browser.ToBrowser, browser.FromBrowser);
        window = new ErpWindow(cdp, new ErpWindowParts { Now = () => DateTimeOffset.UtcNow + skew });
        window.Reported += r =>
        {
            lock (gate) got = r;
            signal.Set();
        };
        return true;
    }

    public string? Open(string jobJson, FillOptions options)
    {
        if (!Ensure() || window == null) return ErpErrors.Open;
        lock (gate) got = null;
        signal.Reset();
        return window.Open(jobJson, options);
    }

    public void Minimize()
    {
        var ours = Pids(processName);
        ours.ExceptWith(before);
        if (ours.Count == 0) return;
        Native.EnumWindows((hwnd, _) =>
        {
            Native.GetWindowThreadProcessId(hwnd, out var pid);
            if (ours.Contains((int)pid) && Native.IsWindowVisible(hwnd)) Native.ShowWindow(hwnd, Native.SwShowMinNoActive);
            return true;
        }, IntPtr.Zero);
    }

    public ErpReport? WaitReport(TimeSpan timeout)
    {
        var until = DateTime.UtcNow + timeout;
        while (DateTime.UtcNow < until)
        {
            if (signal.WaitOne(TimeSpan.FromSeconds(5))) break;
            window?.Tick();
        }
        lock (gate) return got;
    }

    /// <summary>쪽지 스크립트 지우기: ErpWindow가 낡은 쪽지를 빼는 길(KeepJob)을 앞당겨 부르고, 그래도 남으면 창을 닫는다</summary>
    public void Drop()
    {
        if (window == null) return;
        skew = ErpWindow.KeepJob + TimeSpan.FromMinutes(1);
        try
        {
            window.Tick();
        }
        finally
        {
            skew = TimeSpan.Zero;
        }
        if (window.HasJob) Close();
    }

    public bool? OnErp()
    {
        if (!Ensure() || cdp == null) return null;
        try
        {
            var result = cdp.Call("Target.getTargets", null, null, TimeSpan.FromSeconds(5));
            if (!result.TryGetProperty("targetInfos", out var infos) || infos.ValueKind != JsonValueKind.Array) return false;
            foreach (var t in infos.EnumerateArray())
            {
                var url = t.TryGetProperty("url", out var u) && u.ValueKind == JsonValueKind.String ? u.GetString() : null;
                if (url != null && url.StartsWith(FillScript.Origin, StringComparison.Ordinal)) return true;
            }
            // [ERP 창 열기]: ERP 쪽이 없으면 마감일지 주소로 새 탭을 연다(로그인은 그 창에서 사람이). 빈 첫 탭은 채우기 쪽지용으로 그대로 둔다
            cdp.Call("Target.createTarget", w => w.WriteString("url", FillScript.ClosingUrl), null, TimeSpan.FromSeconds(5));
            return false;
        }
        catch (CdpException)
        {
            return null;
        }
    }

    private void Close()
    {
        window?.Dispose();
        window = null;
        cdp = null;
        browser?.Dispose();
        browser = null;
    }

    public void Dispose()
    {
        Close();
        signal.Dispose();
    }
}

/// <summary>
/// ITrayRun 구현(spec erp-auto TASK-7). 트레이 Program이 어셈블리에서 찾아 잇는다. 돌리기는 한 일꾼 스레드에서만(SetThreadExecutionState ·
/// 시간표 뮤텍스가 스레드에 붙으므로), 1분마다 · 깸 · 시계 바뀜에 Tick
/// </summary>
public sealed class TrayRun : ITrayRun
{
    private readonly BlockingCollection<Action<RunEngine>> work = new();
    private RunEngine? engine;
    private Thread? worker;
    private Timer? timer;
    private IDisposable? trayLock;
    private SingleInstance? scheduleLock;
    private EventWaitHandle? show;
    private ErpBrowserPort? erp;
    private int disposed;

    public event Action<TrayState>? Changed;

    public void Start()
    {
        if (!TrayGate.First(n => SingleInstance.TryAcquire(n), BringFirst, () => Environment.Exit(0), out trayLock)) return;
        var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        var dir = TrayPaths.DataDir(local);
        // 90일 지난 기록 파일을 켤 때 한 번 지운다(AC-17017.4, TASK-6 Ui/LogPrune)
        try
        {
            Ui.LogPrune.Run(Path.Combine(dir, "logs"), DateTimeOffset.Now);
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { }
        erp = new ErpBrowserPort(dir);
        engine = new RunEngine(new RunParts
        {
            Clock = new SystemClock(),
            Idle = new Win32Idle(),
            Awake = new Win32Awake(),
            Agent = new AgentClient(AgentPipes.Connect, AgentPipes.StartTask, AppDomain.CurrentDomain.BaseDirectory),
            Erp = erp,
            Store = new FileStore(dir),
            OwnSchedule = OwnSchedule,
            Random8 = JobId.Random8,
        });
        engine.Changed += s => Changed?.Invoke(s);
        worker = new Thread(Loop) { IsBackground = true, Name = "ErpAuto.Run" };
        worker.Start();
        show = new EventWaitHandle(false, EventResetMode.AutoReset, TrayGate.ShowEvent);
        var listener = new Thread(() =>
        {
            try
            {
                while (show.WaitOne()) Post(e => e.Publish());
            }
            catch (ObjectDisposedException) { }
        })
        { IsBackground = true, Name = "ErpAuto.Show" };
        listener.Start();
        SystemEvents.PowerModeChanged += OnPower;
        SystemEvents.TimeChanged += OnTime;
        Post(e => e.Publish());
        timer = new Timer(_ => Post(e => e.Tick()), null, TimeSpan.FromSeconds(10), IdleGate.CheckEvery);
    }

    private static void BringFirst()
    {
        try
        {
            if (EventWaitHandle.TryOpenExisting(TrayGate.ShowEvent, out var first))
            {
                using (first) first.Set();
            }
        }
        catch (UnauthorizedAccessException) { }
    }

    private bool OwnSchedule()
    {
        if (scheduleLock != null) return true;
        try
        {
            scheduleLock = SingleInstance.TryAcquire(TrayGate.ScheduleMutex);
        }
        catch (Exception e) when (e is UnauthorizedAccessException || e is IOException || e is WaitHandleCannotBeOpenedException)
        {
            scheduleLock = null;
        }
        return scheduleLock != null;
    }

    private void OnPower(object sender, PowerModeChangedEventArgs e)
    {
        if (e.Mode == PowerModes.Resume) Post(x => x.Tick());
    }

    private void OnTime(object? sender, EventArgs e) => Post(x => x.Tick());

    private void Post(Action<RunEngine> action)
    {
        if (Volatile.Read(ref disposed) != 0 || work.IsAddingCompleted) return;
        try
        {
            work.Add(action);
        }
        catch (InvalidOperationException) { }
    }

    private void Loop()
    {
        foreach (var action in work.GetConsumingEnumerable())
        {
            if (engine == null) continue;
            try
            {
                action(engine);
            }
            catch (Exception)
            {
                // 한 번 못 함: 다음 Tick에 다시 본다(글 · 경로는 남기지 않음). 어떤 예외든 여기서 받아 트레이가 조용히 죽어 저절로 채우기가 멈추지 않게 한다
            }
        }
    }

    public void Handle(UiCommand command)
    {
        if (command == null) return;
        if (command.Kind == UiCommandKind.Stop)
        {
            engine?.AskStop();
            return;
        }
        if (command.Kind == UiCommandKind.Exit)
        {
            System.Windows.Forms.Application.Exit();
            return;
        }
        Post(e => e.Handle(command));
    }

    public void Dispose()
    {
        if (Interlocked.Exchange(ref disposed, 1) != 0) return;
        SystemEvents.PowerModeChanged -= OnPower;
        SystemEvents.TimeChanged -= OnTime;
        timer?.Dispose();
        work.CompleteAdding();
        worker?.Join(TimeSpan.FromSeconds(5));
        show?.Dispose();
        erp?.Dispose();
        scheduleLock?.Dispose();
        trayLock?.Dispose();
    }
}
