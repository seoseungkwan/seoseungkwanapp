using System;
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
using ErpAuto.Tray.Run.Door;
using ErpAuto.Tray.Run.Update;
using Microsoft.Win32;
using Precheck.Core.Erp;
using Precheck.Core.Quiet;
using Precheck.Windows;
using Precheck.Windows.Erp;
using Precheck.Windows.PhoneHost;
using Precheck.Windows.Quiet;
using Precheck.Windows.Serve;

namespace ErpAuto.Tray.Run;

// 진짜 윈도 자리(시험은 가짜를 씀). 네트워크 코드는 여기에 없다 — ERP 사이트는 브라우저가 열고, 웹앱 창구는 Run/Door, 새 판 받기는 Run/Update에만 있다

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
    internal const int SwRestore = 9;

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    internal static extern bool IsIconic(IntPtr hwnd);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    internal static extern bool SetForegroundWindow(IntPtr hwnd);

    [DllImport("user32.dll")]
    internal static extern IntPtr GetForegroundWindow();

    internal const uint AnyProcess = 0xFFFFFFFF;

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    internal static extern bool AllowSetForegroundWindow(uint processId);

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
public static class AgentPipes
{
    public static string Name()
    {
        using var me = WindowsIdentity.GetCurrent();
        using var self = Process.GetCurrentProcess();
        return $"seoseungkwan-erpauto-agent-{me.User?.Value}-{self.SessionId}";
    }

    public static AgentPipe? Connect() => Connect(Name());

    /// <summary>
    /// 이름의 관에 붙는다(트레이는 Name(), 시험은 저만의 이름). 못 붙으면 null.
    /// 비동기로 연다(AC-17016.2): 동기 손잡이는 I/O를 하나씩 해서, 읽는 스레드가 일꾼 답을 기다리는 동안 cancel 쓰기가 그 뒤에 줄 서고
    /// 끊기(Dispose)도 걸린 읽기를 풀지 못한다
    /// </summary>
    public static AgentPipe? Connect(string name)
    {
        var client = new NamedPipeClientStream(".", name, PipeDirection.InOut, PipeOptions.Asynchronous);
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
public sealed class FileStore : IRunStore
{
    private static readonly UTF8Encoding Utf8 = new(false);
    private readonly string dir;

    public FileStore(string dir)
    {
        this.dir = dir;
        Directory.CreateDirectory(dir);
    }

    /// <summary>마지막으로 읽었거나 쓴 설정(파일을 끝내 못 읽을 때 이것으로)</summary>
    private string? lastSettings;

    public ErpAutoSettings ReadSettings()
    {
        try
        {
            var s = SettingsFile.Read(dir);
            lastSettings = SettingsFile.ToJson(s);
            return s;
        }
        catch (IOException) when (lastSettings != null)
        {
            return SettingsFile.Parse(lastSettings) ?? throw new IOException(SettingsFile.FileName);
        }
    }

    public void WriteSettings(ErpAutoSettings s)
    {
        SettingsFile.Write(dir, s);
        lastSettings = SettingsFile.ToJson(s);
    }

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
    private TimeSpan skew = TimeSpan.Zero;
    private ErpReport? got;
    /// <summary>지금 넣은 쪽지가 폰으로 채우기(FillOptions.Steps)다</summary>
    private bool stepped;

    public ErpBrowserPort(string dataDir)
    {
        this.dataDir = dataDir;
    }

    /// <summary>이 프로그램이 켠 브라우저의 프로세스 번호. 없으면 null</summary>
    public int? BrowserId => (browser as BrowserProcess)?.Id;

    /// <summary>ERP 창이 지금 떠 있나(사람이 닫았으면 아님)</summary>
    public bool IsOpen => cdp is { IsClosed: false };

    private bool Ensure()
    {
        if (window != null && cdp != null && !cdp.IsClosed) return true;
        Close();
        var choice = BrowserFinder.ForThisPc().Find().FirstOrDefault();
        if (choice == null) return false;
        browser = BrowserProcess.Start(choice, dataDir);
        if (browser == null) return false;
        cdp = new CdpClient(browser.ToBrowser, browser.FromBrowser);
        window = new ErpWindow(cdp, new ErpWindowParts { Now = () => DateTimeOffset.UtcNow + skew });
        window.Reported += r =>
        {
            lock (gate) got = r;
            signal.Set();
        };
        window.Stepped += step => Stepped?.Invoke(step);
        window.Lost += Cut;
        return true;
    }

    public event Action<FillStep>? Stepped;
    public event Action? Lost;

    private void Cut()
    {
        Lost?.Invoke();
        signal.Set();
    }

    public string? Open(string jobJson, FillOptions options)
    {
        if (!Ensure() || window == null) return ErpErrors.Open;
        lock (gate) got = null;
        signal.Reset();
        stepped = options.Steps;
        return window.Open(jobJson, options);
    }

    public void Minimize() => EachWindow(hwnd => Native.ShowWindow(hwnd, Native.SwShowMinNoActive));

    /// <summary>[ERP 창 열기]: 채운 뒤 내려 둔 창을 되돌려 앞으로(AC-17013.12)</summary>
    private void Raise() => EachWindow(hwnd =>
    {
        if (Native.IsIconic(hwnd)) Native.ShowWindow(hwnd, Native.SwRestore);
        Native.SetForegroundWindow(hwnd);
    });

    /// <summary>이 프로그램이 켠 브라우저의 보이는 창마다. 직원이 쓰는 크롬 · 엣지 창은 건드리지 않는다(AC-17013.12)</summary>
    private void EachWindow(Action<IntPtr> act)
    {
        if (browser is not BrowserProcess ours) return;
        Native.EnumWindows((hwnd, _) =>
        {
            Native.GetWindowThreadProcessId(hwnd, out var pid);
            if ((int)pid == ours.Id && Native.IsWindowVisible(hwnd)) act(hwnd);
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
            // 사람이 창을 닫아 관이 끊기면 창에서는 아무 소식도 없다: 폰에는 바로 '결과 모름'으로
            if (!stepped || IsOpen) continue;
            Cut();
            break;
        }
        lock (gate) return got;
    }

    /// <summary>쪽지 스크립트 지우기: ErpWindow가 낡은 쪽지를 빼는 길(KeepJob)을 앞당겨 부르고, 그래도 남으면 창을 닫는다</summary>
    public void Drop()
    {
        if (window == null) return;
        if (stepped)
        {
            window.Drop();
            return;
        }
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

    public void Halt()
    {
        try
        {
            window?.Halt();
        }
        catch (ObjectDisposedException) { } // 그새 창이 닫혔다: 멈출 것이 없다
    }

    public void ToFront()
    {
        window?.ToFront();
        Raise();
    }

    public bool? OnErp()
    {
        if (!Ensure() || cdp == null) return null;
        try
        {
            var on = ErpTabs.LookOrOpen(cdp, TimeSpan.FromSeconds(5));
            Raise();
            return on;
        }
        catch (CdpException)
        {
            return null;
        }
    }

    public bool? Signed()
    {
        if (cdp == null || cdp.IsClosed) return null;
        try
        {
            return ErpTabs.Look(cdp, TimeSpan.FromSeconds(5));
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
/// ITrayRun 구현(spec erp-auto TASK-7). 트레이 Program이 어셈블리에서 찾아 잇는다. 돌리기는 한 일꾼 스레드(RunQueue)에서만(SetThreadExecutionState ·
/// 시간표 뮤텍스가 스레드에 붙으므로), 1분마다 · 깸 · 시계 바뀜에 Tick
/// </summary>
public sealed class TrayRun : ITrayRun
{
    private RunQueue? queue;
    private Timer? timer;
    private IDisposable? trayLock;
    private SingleInstance? scheduleLock;
    private EventWaitHandle? show;
    private ErpBrowserPort? erp;
    private DoorServer? door;
    private TrayUpdate? update;
    /// <summary>화면 줄(새 판으로 바꾸려고 끝낼 때)</summary>
    private SynchronizationContext? ui;
    private int disposed;

    public event Action<TrayState>? Changed;
    public event Action? OpenAsked;

    public void Start()
    {
        if (!TrayGate.First(n => SingleInstance.TryAcquire(n), BringFirst, () => Environment.Exit(0), out trayLock)) return;
        ui = SynchronizationContext.Current;
        var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        var dir = TrayPaths.DataDir(local);
        // 90일 지난 기록 파일을 켤 때 한 번 지운다(AC-17017.4, TASK-6 Ui/LogPrune)
        try
        {
            Ui.LogPrune.Run(Path.Combine(dir, "logs"), DateTimeOffset.Now);
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { }
        erp = new ErpBrowserPort(dir);
        var idle = new Win32Idle();
        var agent = new AgentClient(AgentPipes.Connect, AgentPipes.StartTask, AppDomain.CurrentDomain.BaseDirectory);
        var engine = new RunEngine(new RunParts
        {
            Clock = new SystemClock(),
            Idle = idle,
            Awake = new Win32Awake(),
            Agent = agent,
            Erp = erp,
            Store = new FileStore(dir),
            OwnSchedule = OwnSchedule,
            Random8 = JobId.Random8,
        });
        engine.Changed += s =>
        {
            s.Paired = door?.Paired ?? false;
            Changed?.Invoke(s);
        };
        var run = new RunQueue(engine);
        queue = run;
        door = new DoorServer(new DoorParts
        {
            Engine = engine,
            Queue = run,
            Link = agent,
            Idle = idle,
            Store = new PullStore(Path.Combine(dir, "store"), new DpapiProtector(Encoding.UTF8.GetBytes(PullStore.Entropy))),
            PairChanged = engine.PublishSafe,
            Update = () => (TrayState.ProductVersion, update?.Applying ?? false),
            OnHello = () => update?.OnHello(),
            QuietLock = new DpapiProtector(UploadKeyStore.EntropyBytes),
            OpenQuiet = () => QuietBrowser.Start(BrowserFinder.ForThisPc().Find(), dir, DoorServer.Table, page: QuietBrowser.UisPagePath),
            OpenPhone = (window, kind) => PhoneHostBrowser.Start(BrowserFinder.ForThisPc().Find(), kind, dir, DoorServer.Table, window, PhoneHostBrowser.UisPagePath),
        });
        update = new TrayUpdate(new TrayUpdateParts
        {
            DataDir = dir,
            Queue = run,
            Free = () => door.Free(TrayUpdate.QuietWeb) && !WindowInUse(idle),
            ErpOpen = () => erp.IsOpen,
            Hand = agent.HandUpdate,
            Pause = door.Host.TryPause,
            Resume = door.Host.Resume,
            Exit = Leave,
        });
        show = new EventWaitHandle(false, EventResetMode.AutoReset, TrayGate.ShowEvent);
        var listener = new Thread(() =>
        {
            try
            {
                while (show.WaitOne()) OpenAsked?.Invoke();
            }
            catch (ObjectDisposedException) { }
        })
        { IsBackground = true, Name = "ErpAuto.Show" };
        listener.Start();
        SystemEvents.PowerModeChanged += OnPower;
        SystemEvents.TimeChanged += OnTime;
        run.Post(e => e.Publish());
        door.Start();
        TrayUpdate.SayReady(dir, TrayState.ProductVersion);
        // 준비 신호가 먼저다: ERP 창이 늦게 떠도 새 판이 되돌려지지 않는다
        if (TrayUpdate.TakeErpMark(dir, DateTimeOffset.Now)) run.Post(e => e.ReopenErp(TimeSpan.FromSeconds(15), TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(1)));
        update.Start();
        door.Quiet.Start();
        // 켜 둔 늘 연결이면 화면 없이 다시 켠다(spec phone-erp-uis AC-20002.2)
        door.Host.Start();
        timer = new Timer(_ => run.Tick(), null, TimeSpan.FromSeconds(10), IdleGate.CheckEvery);
    }

    /// <summary>
    /// 사람이 우리 창을 쓰는 중(새 판으로 바꾸면 닫히므로 미룬다): 저장 안 한 설정이 있거나, 설정 창 · ERP 창이 맨 앞이고 5분 안에 손댐
    /// </summary>
    private bool WindowInUse(IIdleProbe idle)
    {
        try
        {
            if (System.Windows.Forms.Application.OpenForms.OfType<Ui.SettingsForm>().Any(f => f.Visible && f.Dirty)) return true;
        }
        catch (InvalidOperationException)
        {
            // 보는 사이에 창이 열리거나 닫힘
            return true;
        }
        Native.GetWindowThreadProcessId(Native.GetForegroundWindow(), out var pid);
        using var self = Process.GetCurrentProcess();
        if (pid != self.Id && pid != erp?.BrowserId) return false;
        return DateTimeOffset.Now - idle.LastInput < TrayUpdate.QuietWeb;
    }

    /// <summary>새 판을 받은 일꾼이 이 트레이가 끝나기를 기다린다: 화면 줄에서 보통처럼 끝내고, 10초 안에 안 끝나면 바로 끝낸다</summary>
    private void Leave()
    {
        new Thread(() =>
        {
            Thread.Sleep(10_000);
            Environment.Exit(0);
        })
        { IsBackground = true, Name = "ErpAuto.Leave" }.Start();
        if (ui != null) ui.Post(_ => System.Windows.Forms.Application.Exit(), null);
        else System.Windows.Forms.Application.Exit();
    }

    private static void BringFirst()
    {
        try
        {
            // 첫째가 막 켜지는 중이면 신호가 아직 없다 → 5초까지 다시 본다(AC-17010.1)
            EventWaitHandle? first = null;
            for (var i = 0; i < 50 && !EventWaitHandle.TryOpenExisting(TrayGate.ShowEvent, out first); i++) Thread.Sleep(100);
            if (first != null)
            {
                // 사람이 방금 누른 쪽은 이 프로세스라, 첫째 창이 앞으로 나올 수 있게 넘겨준다
                Native.AllowSetForegroundWindow(Native.AnyProcess);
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
        if (e.Mode == PowerModes.Resume) queue?.Tick();
    }

    private void OnTime(object? sender, EventArgs e) => queue?.Tick();

    public void Handle(UiCommand command)
    {
        if (command == null) return;
        if (command.Kind == UiCommandKind.Exit)
        {
            System.Windows.Forms.Application.Exit();
            return;
        }
        if (Volatile.Read(ref disposed) != 0) return;
        if (command.Kind == UiCommandKind.ForgetClinic)
        {
            door?.Forget();
            return;
        }
        queue?.Handle(command);
    }

    public void Dispose()
    {
        if (Interlocked.Exchange(ref disposed, 1) != 0) return;
        SystemEvents.PowerModeChanged -= OnPower;
        SystemEvents.TimeChanged -= OnTime;
        timer?.Dispose();
        update?.Dispose();
        door?.Dispose();
        queue?.Dispose();
        show?.Dispose();
        erp?.Dispose();
        scheduleLock?.Dispose();
        trayLock?.Dispose();
    }
}
