using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Precheck.Core.Protocol;
using Precheck.Windows.Serve;
using Xunit;

namespace Precheck.Windows.Tests.Serve;

/// <summary>
/// 창구 모드가 늘 하나만 켜져 있기(helper-direct design.md 4.2, AC-10802.2·.3): 이름 있는 잠금, 죽으면 숨긴 새 도우미를 켜되 한 시간에 3번까지,
/// 시작 프로그램이 켠 콘솔 창은 숨긴 새 도우미로 바꿔 켜고 끝나기, --serve 인자, 켜기 차례. 시험용 잠금 이름·임시 파일만 쓴다.
/// </summary>
public class ServeLifecycleTests
{
    private static readonly CommandTable Table = CommandTable.LoadEmbedded();

    private static T OnOtherThread<T>(Func<T> work)
    {
        T result = default!;
        var thread = new Thread(() => result = work());
        thread.Start();
        Assert.True(thread.Join(10_000));
        return result;
    }

    private static string TestLockName() => @"Local\SeoseungkwanPrecheckTest.Serve." + Guid.NewGuid().ToString("N");

    // ── 하나만 (SingleInstance) ──────────────────────────────────

    [Fact(DisplayName = "AC-10802.2 창구 모드 잠금 이름은 Local\\SeoseungkwanPrecheckHelper.Serve다")]
    public void ServeLockName()
    {
        Assert.Equal(@"Local\SeoseungkwanPrecheckHelper.Serve", SingleInstance.ServeName);
    }

    [Fact(DisplayName = "AC-10802.2 먼저 잡은 쪽이 있으면 뒤에 잡으려는 쪽은 바로 못 잡고(null), 놓으면 다시 잡힌다")]
    public void OnlyOneHolder()
    {
        var name = TestLockName();
        var first = SingleInstance.TryAcquire(name);
        Assert.NotNull(first);

        var watch = Stopwatch.StartNew();
        Assert.Null(SingleInstance.TryAcquire(name));
        Assert.Null(OnOtherThread(() => SingleInstance.TryAcquire(name)));
        Assert.True(watch.Elapsed < TimeSpan.FromSeconds(2), "기다리지 않고 바로 끝나야 한다");

        first!.Dispose();
        using var again = SingleInstance.TryAcquire(name);
        Assert.NotNull(again);
    }

    [Fact(DisplayName = "AC-10802.2 잡은 스레드가 아닌 스레드에서 놓아도 되고 두 번 놓아도 된다")]
    public void ReleaseFromAnyThread()
    {
        var name = TestLockName();
        var held = SingleInstance.TryAcquire(name)!;
        OnOtherThread(() => { held.Dispose(); return 0; });
        held.Dispose();
        using var again = SingleInstance.TryAcquire(name);
        Assert.NotNull(again);
    }

    [Fact(DisplayName = "AC-10802.2 잡은 쪽이 놓지 않고 죽으면(버려진 잠금) 다음 쪽이 잡는다")]
    public void AbandonedLockTaken()
    {
        var name = TestLockName();
        var thread = new Thread(() =>
        {
            var mutex = new Mutex(false, name);
            mutex.WaitOne();
            // 놓지 않고 끝난다
        });
        thread.Start();
        thread.Join();

        using var taken = SingleInstance.TryAcquire(name);
        Assert.NotNull(taken);
    }

    // ── 다시 켜기 한도 (RestartBudget) ────────────────────────────

    private sealed class Clock
    {
        public DateTime Now = new DateTime(2026, 12, 10, 3, 0, 0, DateTimeKind.Utc);
        public DateTime Read() => Now;
    }

    private static string TempFile()
    {
        var dir = Path.Combine(Path.GetTempPath(), "precheck-restart-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        return Path.Combine(dir, RestartBudget.FileName);
    }

    [Fact(DisplayName = "AC-10802.2 (설계 4.2) 죽어서 다시 켜기는 한 시간에 3번까지, 넘으면 쉬고, 한 시간이 지나면 다시 된다")]
    public void ThreePerHour()
    {
        var file = TempFile();
        var clock = new Clock();
        try
        {
            Assert.Equal(3, RestartBudget.MaxPerHour);
            Assert.Equal("serve-restarts.txt", RestartBudget.FileName);
            for (var i = 0; i < 3; i++)
            {
                Assert.True(new RestartBudget(file, clock.Read).TryTake());
                clock.Now = clock.Now.AddMinutes(10);
            }
            Assert.False(new RestartBudget(file, clock.Read).TryTake());

            clock.Now = clock.Now.AddMinutes(31);
            Assert.True(new RestartBudget(file, clock.Read).TryTake());
            Assert.False(new RestartBudget(file, clock.Read).TryTake());
        }
        finally
        {
            Directory.Delete(Path.GetDirectoryName(file)!, true);
        }
    }

    [Fact(DisplayName = "AC-10802.2 (설계 4.2) 기록 파일이 없거나 깨졌으면 빈 것으로 보고, 시계가 크게 앞섰던 기록은 세지 않는다")]
    public void BrokenFileStartsEmpty()
    {
        var file = TempFile();
        var clock = new Clock();
        try
        {
            File.WriteAllText(file, "깨진 줄\nabc\n" + clock.Now.AddHours(5).Ticks + "\n");
            Assert.True(new RestartBudget(file, clock.Read).TryTake());
            Assert.True(new RestartBudget(file, clock.Read).TryTake());
            Assert.True(new RestartBudget(file, clock.Read).TryTake());
            Assert.False(new RestartBudget(file, clock.Read).TryTake());
        }
        finally
        {
            Directory.Delete(Path.GetDirectoryName(file)!, true);
        }
    }

    [Fact(DisplayName = "AC-10802.2 (설계 4.2) 기록을 쓸 수 없으면 다시 켜지 않는다(세지 못한 채 끝없이 켜지 않게)")]
    public void UnwritableRefuses()
    {
        var dir = Path.Combine(Path.GetTempPath(), "precheck-restart-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Path.Combine(dir, RestartBudget.FileName));
        try
        {
            Assert.False(new RestartBudget(Path.Combine(dir, RestartBudget.FileName), new Clock().Read).TryTake());
        }
        finally
        {
            Directory.Delete(dir, true);
        }
    }

    // ── --serve 인자 (ServeArgs) ─────────────────────────────────

    [Fact(DisplayName = "AC-10802.3 시작 프로그램 값의 --serve로 창구 모드를 알아보고 크롬의 호출 origin은 네이티브 모드다")]
    public void ServeDetected()
    {
        Assert.True(ServeArgs.IsServe(new[] { "--serve" }));
        Assert.True(ServeArgs.IsServe(new[] { "--serve", "--after-update", "0.18.2", "--ready", @"Local\X" }));
        Assert.False(ServeArgs.IsServe(new[] { "chrome-extension://" + Table.ExtensionId + "/" }));
        Assert.False(ServeArgs.IsServe(new[] { "chrome-extension://" + Table.ExtensionId + "/", "--serve" }));
        Assert.False(ServeArgs.IsServe(new string[0]));
        Assert.False(ServeArgs.IsServe(null!));
    }

    [Fact(DisplayName = "AC-10802.3 --serve 뒤 --after-update <판> --ready <이벤트 이름>을 읽는다(새 판 바꾸기 자리, 순서 상관없음)")]
    public void ServeArgsParsed()
    {
        var plain = ServeArgs.Parse(new[] { "--serve" });
        Assert.NotNull(plain);
        Assert.Null(plain!.AfterUpdate);
        Assert.Null(plain.Ready);

        var update = ServeArgs.Parse(new[] { "--serve", "--ready", @"Local\SeoseungkwanPrecheckHelper.Ready.abc", "--after-update", "0.18.2" });
        Assert.Equal("0.18.2", update!.AfterUpdate);
        Assert.Equal(@"Local\SeoseungkwanPrecheckHelper.Ready.abc", update.Ready);
    }

    [Theory(DisplayName = "AC-10802.3 틀린 --serve 인자는 받지 않는다(null)")]
    [InlineData("--serve", "--after-update")]
    [InlineData("--serve", "--after-update", "1.2")]
    [InlineData("--serve", "--after-update", "1.2.3", "--after-update", "1.2.4")]
    [InlineData("--serve", "--ready")]
    [InlineData("--serve", "--ready", "has space")]
    [InlineData("--serve", "--unknown")]
    [InlineData("--serve", "extra")]
    [InlineData("chrome-extension://abc/")]
    public void BadServeArgs(params string[] args)
    {
        Assert.Null(ServeArgs.Parse(args));
    }

    // ── 콘솔 창 숨기기 (HiddenStart) ─────────────────────────────

    private sealed class Launcher
    {
        public readonly List<ProcessStartInfo> Started = new List<ProcessStartInfo>();
        public bool Result = true;

        public bool Start(ProcessStartInfo info)
        {
            Started.Add(info);
            return Result;
        }
    }

    private const string Exe = @"C:\Users\가상\AppData\Local\Seoseungkwan\PrecheckHelper\PrecheckHelper.exe";

    [Fact(DisplayName = "AC-10802.2 콘솔 창이 있으면(시작 프로그램이 켬) 같은 인자로 창 없는 새 도우미를 켜고 이 프로세스는 끝난다")]
    public void ConsoleRelaunchedHidden()
    {
        var launcher = new Launcher();
        var args = new[] { "--serve", "--ready", @"Local\X" };

        Assert.True(HiddenStart.RelaunchIfConsole(Exe, args, () => new IntPtr(42), _ => null, launcher.Start));

        var info = Assert.Single(launcher.Started);
        Assert.Equal(Exe, info.FileName);
        Assert.Equal(@"--serve --ready Local\X", info.Arguments);
        Assert.False(info.UseShellExecute);
        Assert.True(info.CreateNoWindow);
        Assert.Equal(Path.GetDirectoryName(Exe), info.WorkingDirectory);
        Assert.Equal("1", info.EnvironmentVariables[HiddenStart.MarkerVariable]);
    }

    [Fact(DisplayName = "AC-10802.2 콘솔 창이 없으면(창 없이 켜짐) 다시 켜지 않고 이 프로세스가 창구를 맡는다")]
    public void NoConsoleContinues()
    {
        var launcher = new Launcher();
        Assert.False(HiddenStart.RelaunchIfConsole(Exe, new[] { "--serve" }, () => IntPtr.Zero, _ => null, launcher.Start));
        Assert.Empty(launcher.Started);
    }

    [Fact(DisplayName = "AC-10802.2 이미 숨겨 켠 도우미(표시 환경 변수)는 콘솔이 보여도 다시 켜지 않는다(끝없이 켜지 않게)")]
    public void MarkerStopsLoop()
    {
        var launcher = new Launcher();
        Assert.False(HiddenStart.RelaunchIfConsole(Exe, new[] { "--serve" }, () => new IntPtr(42),
            name => name == HiddenStart.MarkerVariable ? "1" : null, launcher.Start));
        Assert.Empty(launcher.Started);
    }

    [Fact(DisplayName = "AC-10802.2 숨긴 새 도우미를 켜지 못하면 이 프로세스가 그대로 창구를 맡는다")]
    public void RelaunchFailureContinues()
    {
        var launcher = new Launcher { Result = false };
        Assert.False(HiddenStart.RelaunchIfConsole(Exe, new[] { "--serve" }, () => new IntPtr(42), _ => null, launcher.Start));
        Assert.Single(launcher.Started);
    }

    [Fact(DisplayName = "AC-10802.2 인자는 빈칸·따옴표를 윈도 명령 줄 규칙대로 감싼다")]
    public void ArgumentsQuoted()
    {
        Assert.Equal("--serve --ready \"Local\\a b\" \"x\\\"y\" \"\"", HiddenStart.Info(Exe, new[] { "--serve", "--ready", @"Local\a b", "x\"y", "" }).Arguments);
        Assert.Equal("\"C:\\a b\\\\\"", HiddenStart.Info(Exe, new[] { @"C:\a b\" }).Arguments);
    }

    [Fact(DisplayName = "AC-10802.2 숨긴 켜기(ProcessStartInfo)로 진짜 프로그램이 돈다(cmd /c exit 7)")]
    public void HiddenInfoRuns()
    {
        var cmd = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "cmd.exe");
        using var process = Process.Start(HiddenStart.Info(cmd, new[] { "/c", "exit", "7" }));
        Assert.NotNull(process);
        Assert.True(process!.WaitForExit(15_000));
        Assert.Equal(7, process.ExitCode);
    }

    // ── 켜기 차례 (ServeRun) ─────────────────────────────────────

    private sealed class Holder : IDisposable
    {
        private readonly Action released;
        public Holder(Action released) { this.released = released; }
        public void Dispose() => released();
    }

    private sealed class Rig
    {
        public readonly List<string> Calls = new List<string>();
        public readonly List<(string? Cmd, string? Code)> Log = new List<(string? Cmd, string? Code)>();
        public Action? Crash;
        public DirectServer? Server;
        public bool Relaunch;
        public bool Lock = true;
        public bool HealThrows;
        public bool Budget = true;
        public bool Replaced = true;

        private void Add(string call) { lock (Calls) Calls.Add(call); }

        private string State() => Server == null ? "none" : Server.IsListening ? "listening" : "closed";

        public ServeRunParts Parts() => new ServeRunParts
        {
            RelaunchHidden = () => { Add("relaunch?"); return Relaunch; },
            AcquireLock = () => { Add("lock"); return Lock ? new Holder(() => Add("release:" + State())) : null; },
            Heal = () => { Add("heal"); if (HealThrows) throw new UnauthorizedAccessException("가짜"); },
            StartServer = crash =>
            {
                Add("start");
                Crash = crash;
                Server = new DirectServer(Table, _ => new Dispatcher(Table), port: Ports.Free());
                Server.Start();
                return Server;
            },
            Started = server => Add("started"),
            TakeRestart = () => { Add("budget:" + State()); return Budget; },
            StartReplacement = () => { Add("replace"); return Replaced; },
            Log = (cmd, code) => { lock (Log) Log.Add((cmd, code)); },
        };

        public int RunAndCrash()
        {
            var run = Task.Run(() => ServeRun.Run(Parts()));
            Assert.True(Wait.For(() => Crash != null));
            Assert.False(run.Wait(200), "죽기 전에는 끝나지 않는다");
            Crash!();
            Assert.True(run.Wait(10_000));
            return run.Result;
        }
    }

    [Fact(DisplayName = "AC-10802.2 (설계 4.2) 죽으면 창구를 닫고 → 잠금을 놓고 → 한도를 보고 → 숨긴 새 도우미를 켠 뒤 끝난다(새 도우미가 '하나 더'로 끝나지 않게)")]
    public void CrashRestartOrder()
    {
        var rig = new Rig();
        Assert.Equal(1, rig.RunAndCrash());
        Assert.Equal(new[] { "relaunch?", "lock", "heal", "start", "started", "release:closed", "budget:closed", "replace" }, rig.Calls);
        Assert.False(rig.Server!.IsListening);
    }

    [Fact(DisplayName = "AC-10802.2 (설계 4.2) 한 시간 한도를 넘었으면 새 도우미를 켜지 않고 기록 E-DIRECT-RESTART-LIMIT만 남기고 끝난다")]
    public void CrashOverBudget()
    {
        var rig = new Rig { Budget = false };
        Assert.Equal(1, rig.RunAndCrash());
        Assert.DoesNotContain("replace", rig.Calls);
        Assert.Contains((null, ServeErrors.RestartLimit), rig.Log);
    }

    [Fact(DisplayName = "AC-10802.2 (설계 4.2) 새 도우미를 켜지 못하면 기록 E-DIRECT-RESTART를 남긴다")]
    public void ReplacementFailureLogged()
    {
        var rig = new Rig { Replaced = false };
        Assert.Equal(1, rig.RunAndCrash());
        Assert.Contains((null, ServeErrors.Restart), rig.Log);
    }

    [Fact(DisplayName = "AC-10802.2 콘솔 창이라 숨긴 새 도우미를 켰으면 잠금도 잡지 않고 바로 끝난다(코드 0)")]
    public void RelaunchedExitsAtOnce()
    {
        var rig = new Rig { Relaunch = true };
        Assert.Equal(0, ServeRun.Run(rig.Parts()));
        Assert.Equal(new[] { "relaunch?" }, rig.Calls);
    }

    [Fact(DisplayName = "AC-10802.2 이미 창구 모드 도우미가 있으면 뒤에 켠 것은 바로 끝난다(코드 0, 고치기·창구 없음)")]
    public void SecondInstanceExits()
    {
        var rig = new Rig { Lock = false };
        Assert.Equal(0, ServeRun.Run(rig.Parts()));
        Assert.Equal(new[] { "relaunch?", "lock" }, rig.Calls);
    }

    [Fact(DisplayName = "AC-10802.3 시작 프로그램·호스트 등록 고치기가 실패해도 기록 E-DIRECT-AUTOSTART만 남기고 창구는 연다")]
    public void HealFailureStillServes()
    {
        var rig = new Rig { HealThrows = true };
        Assert.Equal(1, rig.RunAndCrash());
        Assert.Contains("start", rig.Calls);
        Assert.Contains((null, ServeErrors.AutoStart), rig.Log);
    }
}
