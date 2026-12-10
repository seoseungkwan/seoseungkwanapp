using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using Precheck.Core.Update;
using Precheck.Windows.Serve;
using Precheck.Windows.Update;
using Xunit;

namespace Precheck.Windows.Tests.Update;

/// <summary>
/// 새 판으로 바꾸기 · 되돌리기(helper-direct design.md 7.3, AC-10810.1~.4). 임시 폴더의 가짜 설치 폴더(가짜 exe · dll)와
/// 가짜 창구 · 가짜 켜기(새 도우미 프로세스 대신)만 쓴다. 파일 일은 진짜 파일 부품(UpdateFiles)을 쓰고, 중간 실패는 감싼 부품으로 일으킨다.
/// 준비됨 신호는 진짜 이름 있는 이벤트(Local\ 시험마다 새 이름)다.
/// </summary>
public sealed class UpdateApplierTests : IDisposable
{
    private const string OldVersion = "0.18.2";
    private const string NewVersion = "0.19.0";

    private readonly TempRoot temp = new TempRoot();

    public UpdateApplierTests()
    {
        temp.SeedOldInstall();
    }

    public void Dispose() => temp.Dispose();

    private static IReadOnlyList<PackageFile> NewFiles() => new[]
    {
        new PackageFile("PrecheckHelper.exe", Encoding.UTF8.GetBytes("new exe")),
        new PackageFile("PrecheckHelper.exe.config", Encoding.UTF8.GetBytes("new config")),
        new PackageFile("Precheck.Core.dll", Encoding.UTF8.GetBytes("new core")),
        new PackageFile("Precheck.Windows.dll", Encoding.UTF8.GetBytes("new windows")),
    };

    /// <summary>진짜 파일 부품을 감싸 n번째 이름 바꾸기·복사에서 실패한다.</summary>
    private sealed class FaultyFiles : IUpdateFiles
    {
        private readonly IUpdateFiles inner = new UpdateFiles();
        private int copies;
        private int moves;

        public int FailCopyAt { get; set; }

        public int FailMoveAt { get; set; }

        public bool FileExists(string path) => inner.FileExists(path);
        public bool DirectoryExists(string path) => inner.DirectoryExists(path);
        public void CreateDirectory(string path) => inner.CreateDirectory(path);
        public void WriteAllBytes(string path, byte[] bytes) => inner.WriteAllBytes(path, bytes);
        public void DeleteFile(string path) => inner.DeleteFile(path);
        public void DeleteDirectory(string path) => inner.DeleteDirectory(path);
        public IReadOnlyList<string> FileNames(string directory) => inner.FileNames(directory);

        public void Move(string from, string to)
        {
            if (++moves == FailMoveAt) throw new IOException("가짜: 다른 프로그램이 쓰는 중");
            inner.Move(from, to);
        }

        public void Copy(string from, string to)
        {
            if (++copies == FailCopyAt)
            {
                // 반쯤 쓰다 실패한 것처럼 대상 파일을 남긴다
                File.WriteAllText(to, "반쯤 쓴 파일");
                throw new IOException("가짜: 디스크 가득 참");
            }
            inner.Copy(from, to);
        }
    }

    private sealed class FakeProcess : IUpdateProcess
    {
        public bool Exited { get; set; }
        public int Kills { get; private set; }
        public bool Disposed { get; private set; }

        public bool HasExited => Exited;

        public void Kill()
        {
            Kills++;
            Exited = true;
        }

        public bool WaitForExit(TimeSpan timeout) => Exited;

        public void Dispose() => Disposed = true;
    }

    /// <summary>가짜 창구·잠금·켜기. 부른 차례를 모은다.</summary>
    private sealed class Rig
    {
        public readonly List<string> Calls = new List<string>();
        public readonly List<(string? Cmd, string? Code)> Log = new List<(string? Cmd, string? Code)>();
        public readonly List<ProcessStartInfo> Launched = new List<ProcessStartInfo>();
        public Func<bool> Session = () => false;
        public bool WorkFree = true;
        public bool Reacquire = true;
        public bool LaunchFails;
        public Action<ProcessStartInfo, FakeProcess>? OnLaunch;
        public FakeProcess? Process;
        public TimeSpan ReadyTimeout = TimeSpan.FromSeconds(5);

        public UpdateApplyParts Parts() => new UpdateApplyParts
        {
            HasActiveSession = () => { Calls.Add("session?"); return Session(); },
            TryWorkLock = () =>
            {
                Calls.Add("work?");
                return WorkFree ? new Releaser(() => Calls.Add("work-released")) : null;
            },
            StopListening = () => Calls.Add("stop"),
            StartListening = () => Calls.Add("start"),
            ReleaseServeLock = () => Calls.Add("release-serve"),
            ReacquireServeLock = () => { Calls.Add("reacquire-serve"); return Reacquire; },
            Launch = info =>
            {
                Calls.Add("launch");
                Launched.Add(info);
                if (LaunchFails) return null;
                Process = new FakeProcess();
                OnLaunch?.Invoke(info, Process);
                return Process;
            },
            ReadyTimeout = ReadyTimeout,
            Log = (cmd, code) => Log.Add((cmd, code)),
        };
    }

    private sealed class Releaser : IDisposable
    {
        private readonly Action released;
        public Releaser(Action released) { this.released = released; }
        public void Dispose() => released();
    }

    /// <summary>켜진 새 도우미 흉내: 인자의 --ready 이름으로 진짜 준비됨 신호를 켠다.</summary>
    private static void SignalReady(ProcessStartInfo info, FakeProcess process)
    {
        var args = info.Arguments.Split(' ');
        var name = args[Array.IndexOf(args, "--ready") + 1];
        Assert.True(ReadySignal.Set(name));
    }

    private UpdateApplier Applier(Rig rig, IUpdateFiles? files = null) => new UpdateApplier(temp.Install, files ?? new UpdateFiles(), rig.Parts());

    private Dictionary<string, string> Untouchable() =>
        TempRoot.Snapshot(temp.InInstall("data")).ToDictionary(p => "data\\" + p.Key, p => p.Value)
            .Concat(TempRoot.Snapshot(temp.InInstall("logs")).ToDictionary(p => "logs\\" + p.Key, p => p.Value))
            .Concat(TempRoot.Snapshot(temp.Outside).ToDictionary(p => "outside\\" + p.Key, p => p.Value))
            .Concat(new[] { "com.seoseungkwan.precheck.json", "uninstall.ps1", "Obsolete.dll" }.ToDictionary(n => n, n => temp.Read(temp.InInstall(n))))
            .ToDictionary(p => p.Key, p => p.Value);

    private void AssertOldInstallBack()
    {
        Assert.Equal("old exe", temp.Read(temp.InInstall("PrecheckHelper.exe")));
        Assert.Equal("old config", temp.Read(temp.InInstall("PrecheckHelper.exe.config")));
        Assert.Equal("old core", temp.Read(temp.InInstall("Precheck.Core.dll")));
        Assert.False(File.Exists(temp.InInstall("Precheck.Windows.dll")), "새 판에만 있던 파일은 지운다");
        Assert.Empty(Directory.GetFiles(temp.Install, "*.old"));
        Assert.False(Directory.Exists(temp.InInstall("update")), "풀어 둔 update\\ 폴더는 지운다");
    }

    // ── AC-10810.2 바꾸기 ────────────────────────────────────────

    [Fact(DisplayName = "AC-10810.2 창구를 닫고 → 하나만 잠금을 놓고 → 바뀔 파일을 *.old로 이름 바꾼 뒤 새 파일을 넣고 → 새 도우미를 켜고 → 준비됨 신호를 받으면 Ready")]
    public void SwapsAndSignals()
    {
        var rig = new Rig();
        var filesAtLaunch = new Dictionary<string, string>();
        rig.OnLaunch = (info, process) =>
        {
            foreach (var name in new[] { "PrecheckHelper.exe", "PrecheckHelper.exe.config", "Precheck.Core.dll", "Precheck.Windows.dll" })
            {
                filesAtLaunch[name] = temp.Read(temp.InInstall(name));
            }
            SignalReady(info, process);
        };

        var outcome = Applier(rig).Apply(OldVersion, NewVersion, NewFiles());

        Assert.Equal(ApplyOutcome.Ready, outcome);
        Assert.Equal(new[] { "session?", "work?", "stop", "session?", "release-serve", "launch", "work-released" }, rig.Calls);
        // 켤 때는 이미 새 파일이 다 들어가 있다
        Assert.Equal("new exe", filesAtLaunch["PrecheckHelper.exe"]);
        Assert.Equal("new config", filesAtLaunch["PrecheckHelper.exe.config"]);
        Assert.Equal("new core", filesAtLaunch["Precheck.Core.dll"]);
        Assert.Equal("new windows", filesAtLaunch["Precheck.Windows.dll"]);
        // 옛 파일은 *.old로 남아 새 도우미가 1분 뒤 지운다
        Assert.Equal("old exe", temp.Read(temp.InInstall("PrecheckHelper.exe.old")));
        Assert.Equal("old config", temp.Read(temp.InInstall("PrecheckHelper.exe.config.old")));
        Assert.Equal("old core", temp.Read(temp.InInstall("Precheck.Core.dll.old")));
        Assert.False(File.Exists(temp.InInstall("Precheck.Windows.dll.old")), "없던 파일은 .old가 없다");
        Assert.Equal("new exe", temp.Read(temp.InInstall("update", NewVersion, "PrecheckHelper.exe")));
        Assert.Equal(0, rig.Process!.Kills);
        Assert.Empty(rig.Log);
    }

    [Fact(DisplayName = "AC-10810.2 새 도우미는 설치 폴더의 PrecheckHelper.exe를 창 없이 --serve --after-update <옛 판> --ready <이벤트 이름>으로 켠다")]
    public void LaunchArguments()
    {
        var rig = new Rig { OnLaunch = SignalReady };

        Assert.Equal(ApplyOutcome.Ready, Applier(rig).Apply(OldVersion, NewVersion, NewFiles()));

        var info = Assert.Single(rig.Launched);
        Assert.Equal(temp.InInstall("PrecheckHelper.exe"), info.FileName);
        Assert.Equal(temp.Install, info.WorkingDirectory);
        Assert.False(info.UseShellExecute);
        Assert.True(info.CreateNoWindow);
        Assert.Equal("1", info.EnvironmentVariables[HiddenStart.MarkerVariable]);
        var args = info.Arguments.Split(' ');
        Assert.Equal(new[] { "--serve", "--after-update", OldVersion, "--ready" }, args.Take(4));
        Assert.StartsWith(ReadySignal.Prefix, args[4], StringComparison.Ordinal);
        Assert.Equal(@"Local\SeoseungkwanPrecheckHelper.Ready.", ReadySignal.Prefix);
        var parsed = ServeArgs.Parse(args);
        Assert.NotNull(parsed);
        Assert.Equal(OldVersion, parsed!.AfterUpdate);
        Assert.Equal(args[4], parsed.Ready);
    }

    [Fact(DisplayName = "AC-10810.2 앞서 남은 *.old · update\\<판> 폴더가 있어도 지우고 다시 바꾼다")]
    public void StaleLeftoversReplaced()
    {
        temp.Write(temp.InInstall("PrecheckHelper.exe.old"), "더 옛 exe");
        temp.Write(temp.InInstall("update", NewVersion, "junk.dll"), "지난번 반쯤 푼 것");
        var rig = new Rig { OnLaunch = SignalReady };

        Assert.Equal(ApplyOutcome.Ready, Applier(rig).Apply(OldVersion, NewVersion, NewFiles()));

        Assert.Equal("old exe", temp.Read(temp.InInstall("PrecheckHelper.exe.old")));
        Assert.False(File.Exists(temp.InInstall("update", NewVersion, "junk.dll")));
    }

    [Fact(DisplayName = "AC-10810.2 새 도우미를 기다리는 한도는 30초다")]
    public void ReadyTimeoutIs30Seconds()
    {
        Assert.Equal(TimeSpan.FromSeconds(30), UpdateApplier.DefaultReadyTimeout);
        Assert.Equal(TimeSpan.FromSeconds(30), new UpdateApplyParts().ReadyTimeout);
    }

    // ── AC-10810.1 바꾸지 않을 때 ────────────────────────────────

    [Fact(DisplayName = "AC-10810.1 웹 연결이 있으면 아무것도 건드리지 않고 Busy(10분 뒤 다시)")]
    public void BusyWhenSession()
    {
        var before = TempRoot.Snapshot(temp.Root);
        var rig = new Rig { Session = () => true };

        Assert.Equal(ApplyOutcome.Busy, Applier(rig).Apply(OldVersion, NewVersion, NewFiles()));

        Assert.Equal(new[] { "session?" }, rig.Calls);
        Assert.Equal(before, TempRoot.Snapshot(temp.Root));
        Assert.Equal(TimeSpan.FromMinutes(10), UpdateAgent.Tick);
    }

    [Fact(DisplayName = "AC-10810.1 도우미가 일하는 중(일 잠금 Local\\SeoseungkwanPrecheckHelper.Work를 바로 못 잡음)이면 창구도 파일도 그대로 Busy")]
    public void BusyWhenWorking()
    {
        var before = TempRoot.Snapshot(temp.Root);
        var rig = new Rig { WorkFree = false };

        Assert.Equal(ApplyOutcome.Busy, Applier(rig).Apply(OldVersion, NewVersion, NewFiles()));

        Assert.Equal(new[] { "session?", "work?" }, rig.Calls);
        Assert.Equal(before, TempRoot.Snapshot(temp.Root));
        Assert.Equal(@"Local\SeoseungkwanPrecheckHelper.Work", Precheck.Core.Input.WorkLock.MutexName);
    }

    [Fact(DisplayName = "AC-10810.1 창구를 닫는 사이 웹 연결이 붙었으면 창구를 다시 열고 파일은 그대로 Busy")]
    public void BusyWhenSessionSlipsIn()
    {
        var before = TempRoot.Snapshot(temp.Root);
        var asked = 0;
        var rig = new Rig();
        rig.Session = () => ++asked > 1;

        Assert.Equal(ApplyOutcome.Busy, Applier(rig).Apply(OldVersion, NewVersion, NewFiles()));

        Assert.Equal(new[] { "session?", "work?", "stop", "session?", "start", "work-released" }, rig.Calls);
        Assert.Equal(before, TempRoot.Snapshot(temp.Root));
    }

    [Fact(DisplayName = "AC-10810.1 진짜 일 잠금: 다른 쪽이 Work 잠금을 쥐고 있으면 바로(기다리지 않고) Busy")]
    public void RealWorkLockHeld()
    {
        var name = @"Local\SeoseungkwanPrecheckTest.Work." + Guid.NewGuid().ToString("N");
        using var holder = new HeldMutex(name);
        var parts = new Rig().Parts();
        parts.TryWorkLock = () => Precheck.Core.Input.WorkLock.TryAcquire(TimeSpan.Zero, name);

        var watch = Stopwatch.StartNew();
        Assert.Equal(ApplyOutcome.Busy, new UpdateApplier(temp.Install, new UpdateFiles(), parts).Apply(OldVersion, NewVersion, NewFiles()));
        Assert.True(watch.Elapsed < TimeSpan.FromSeconds(2));
    }

    // ── AC-10810.3 되돌리기 ──────────────────────────────────────

    [Theory(DisplayName = "AC-10810.3 복사가 중간에 실패하면 새 도우미를 켜지 않고 *.old를 되돌리고 하나만 잠금·창구를 다시 잡는다(E-UPDATE-APPLY)")]
    [InlineData(1)]
    [InlineData(2)]
    [InlineData(4)]
    public void CopyFailureRollsBack(int failAt)
    {
        var keep = Untouchable();
        var rig = new Rig { OnLaunch = SignalReady };

        var outcome = Applier(rig, new FaultyFiles { FailCopyAt = failAt }).Apply(OldVersion, NewVersion, NewFiles());

        Assert.Equal(ApplyOutcome.RolledBack, outcome);
        Assert.DoesNotContain("launch", rig.Calls);
        Assert.Equal(new[] { "release-serve", "reacquire-serve", "start", "work-released" }, rig.Calls.SkipWhile(c => c != "release-serve"));
        Assert.Contains((null, UpdateRunErrors.Apply), rig.Log);
        AssertOldInstallBack();
        Assert.Equal(keep, Untouchable());
    }

    [Fact(DisplayName = "AC-10810.3 이름 바꾸기가 중간에 실패해도(파일이 잡혀 있음) 앞서 바꾼 파일을 되돌린다")]
    public void RenameFailureRollsBack()
    {
        var rig = new Rig { OnLaunch = SignalReady };

        Assert.Equal(ApplyOutcome.RolledBack, Applier(rig, new FaultyFiles { FailMoveAt = 3 }).Apply(OldVersion, NewVersion, NewFiles()));

        Assert.DoesNotContain("launch", rig.Calls);
        AssertOldInstallBack();
    }

    [Fact(DisplayName = "AC-10810.3 30초(시험은 짧게) 안에 준비됨 신호가 없으면 새 도우미를 끄고 되돌리고 창구를 다시 연다(E-UPDATE-READY)")]
    public void NoReadySignalRollsBack()
    {
        var keep = Untouchable();
        var rig = new Rig { ReadyTimeout = TimeSpan.FromMilliseconds(400) };

        var watch = Stopwatch.StartNew();
        var outcome = Applier(rig).Apply(OldVersion, NewVersion, NewFiles());

        Assert.Equal(ApplyOutcome.RolledBack, outcome);
        Assert.True(watch.Elapsed >= TimeSpan.FromMilliseconds(350), "한도까지 기다린다");
        Assert.Equal(1, rig.Process!.Kills);
        Assert.True(rig.Process.Disposed);
        Assert.Equal(new[] { "launch", "reacquire-serve", "start", "work-released" }, rig.Calls.SkipWhile(c => c != "launch"));
        Assert.Contains((null, UpdateRunErrors.Ready), rig.Log);
        AssertOldInstallBack();
        Assert.Equal(keep, Untouchable());
    }

    [Fact(DisplayName = "AC-10810.3 새 도우미가 신호 없이 먼저 끝나면 한도를 다 기다리지 않고 되돌린다")]
    public void EarlyExitRollsBack()
    {
        var rig = new Rig { ReadyTimeout = TimeSpan.FromSeconds(20), OnLaunch = (_, process) => process.Exited = true };

        var watch = Stopwatch.StartNew();
        Assert.Equal(ApplyOutcome.RolledBack, Applier(rig).Apply(OldVersion, NewVersion, NewFiles()));

        Assert.True(watch.Elapsed < TimeSpan.FromSeconds(5));
        AssertOldInstallBack();
    }

    [Fact(DisplayName = "AC-10810.3 새 도우미를 켜지 못하면 되돌리고 창구를 다시 연다(E-UPDATE-APPLY)")]
    public void LaunchFailureRollsBack()
    {
        var rig = new Rig { LaunchFails = true };

        Assert.Equal(ApplyOutcome.RolledBack, Applier(rig).Apply(OldVersion, NewVersion, NewFiles()));

        Assert.Contains((null, UpdateRunErrors.Apply), rig.Log);
        Assert.Contains("start", rig.Calls);
        AssertOldInstallBack();
    }

    [Fact(DisplayName = "AC-10810.3 되돌린 뒤 하나만 잠금을 다시 못 잡으면(다른 창구 도우미가 있음) 창구를 열지 않고 Lost(이 도우미는 끝난다)")]
    public void LostWhenServeLockTaken()
    {
        var rig = new Rig { LaunchFails = true, Reacquire = false };

        Assert.Equal(ApplyOutcome.Lost, Applier(rig).Apply(OldVersion, NewVersion, NewFiles()));

        Assert.DoesNotContain("start", rig.Calls);
        Assert.Contains((null, UpdateRunErrors.Rollback), rig.Log);
        AssertOldInstallBack();
    }

    [Theory(DisplayName = "AC-10810.3 받은 파일 이름이 설치 폴더 바로 아래 이름이 아니거나 판이 X.Y.Z가 아니면 아무것도 바꾸지 않고 되돌림으로 본다")]
    [InlineData("..\\evil.dll", NewVersion)]
    [InlineData("data\\x.dll", NewVersion)]
    [InlineData("C:\\x.dll", NewVersion)]
    [InlineData("", NewVersion)]
    [InlineData("PrecheckHelper.exe", "..\\..")]
    [InlineData("PrecheckHelper.exe", "0.19")]
    public void BadInputsRejected(string name, string version)
    {
        var before = TempRoot.Snapshot(temp.Root);
        var rig = new Rig { OnLaunch = SignalReady };
        var files = new[] { new PackageFile("PrecheckHelper.exe", new byte[] { 1 }), new PackageFile(name, new byte[] { 2 }) };
        if (name == "PrecheckHelper.exe") files = new[] { files[0] };

        Assert.Equal(ApplyOutcome.RolledBack, Applier(rig).Apply(OldVersion, version, files));

        Assert.DoesNotContain("launch", rig.Calls);
        Assert.DoesNotContain("release-serve", rig.Calls);
        Assert.Equal(before, TempRoot.Snapshot(temp.Root));
    }

    // ── AC-10810.4 건드리지 않는 곳 ──────────────────────────────

    [Fact(DisplayName = "AC-10810.4 바꾸기가 끝나도 data\\ · logs\\ · 등록 파일 · 새 판에 없는 파일 · 설치 폴더 밖은 바이트까지 그대로다")]
    public void SuccessTouchesOnlyProgramFiles()
    {
        var keep = Untouchable();
        var rig = new Rig { OnLaunch = SignalReady };

        Assert.Equal(ApplyOutcome.Ready, Applier(rig).Apply(OldVersion, NewVersion, NewFiles()));

        Assert.Equal(keep, Untouchable());
        var top = Directory.GetFiles(temp.Install).Select(Path.GetFileName).OrderBy(n => n, StringComparer.OrdinalIgnoreCase).ToArray();
        Assert.Equal(new[]
        {
            "com.seoseungkwan.precheck.json", "Obsolete.dll", "Precheck.Core.dll", "Precheck.Core.dll.old", "Precheck.Windows.dll",
            "PrecheckHelper.exe", "PrecheckHelper.exe.config", "PrecheckHelper.exe.config.old", "PrecheckHelper.exe.old", "uninstall.ps1",
        }, top);
        Assert.Equal(new[] { "data", "logs", "update" }, Directory.GetDirectories(temp.Install).Select(Path.GetFileName).OrderBy(n => n));
    }

    [Fact(DisplayName = "AC-10810.4 새 도우미는 1분 뒤 설치 폴더 바로 아래 *.exe.old · *.exe.config.old · *.dll.old와 update\\ 폴더만 지운다(data\\ · logs\\ · 밖은 그대로)")]
    public void CleanupRemovesOnlyLeftovers()
    {
        var rig = new Rig { OnLaunch = SignalReady };
        Assert.Equal(ApplyOutcome.Ready, Applier(rig).Apply(OldVersion, NewVersion, NewFiles()));
        temp.Write(temp.InInstall("notes.txt.old"), "우리 것이 아닌 .old");
        var keep = Untouchable();

        Assert.True(AfterUpdate.Cleanup(temp.Install, new UpdateFiles()));

        Assert.Equal(TimeSpan.FromMinutes(1), AfterUpdate.CleanupDelay);
        Assert.Equal(keep, Untouchable());
        Assert.Empty(Directory.GetFiles(temp.Install, "*.exe.old"));
        Assert.Empty(Directory.GetFiles(temp.Install, "*.dll.old"));
        Assert.Empty(Directory.GetFiles(temp.Install, "*.exe.config.old"));
        Assert.True(File.Exists(temp.InInstall("notes.txt.old")));
        Assert.True(File.Exists(temp.InInstall("data", "Precheck.Core.dll.old")));
        Assert.True(File.Exists(Path.Combine(temp.Outside, "PrecheckHelper.exe.old")));
        Assert.False(Directory.Exists(temp.InInstall("update")));
        Assert.Equal("new exe", temp.Read(temp.InInstall("PrecheckHelper.exe")));
    }
}

/// <summary>다른 스레드가 쥐고 있는 이름 있는 뮤텍스(일하는 중인 다른 도우미 흉내).</summary>
internal sealed class HeldMutex : IDisposable
{
    private readonly System.Threading.ManualResetEventSlim release = new System.Threading.ManualResetEventSlim(false);
    private readonly System.Threading.Thread thread;

    public HeldMutex(string name)
    {
        using var held = new System.Threading.ManualResetEventSlim(false);
        thread = new System.Threading.Thread(() =>
        {
            using var mutex = new System.Threading.Mutex(false, name);
            mutex.WaitOne();
            held.Set();
            release.Wait();
            mutex.ReleaseMutex();
        }) { IsBackground = true };
        thread.Start();
        held.Wait();
    }

    public void Dispose()
    {
        release.Set();
        thread.Join();
        release.Dispose();
    }
}
