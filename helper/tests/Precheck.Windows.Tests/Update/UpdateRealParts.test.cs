using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;
using Precheck.Core.Update;
using Precheck.Windows.Serve;
using Precheck.Windows.Update;
using Xunit;

namespace Precheck.Windows.Tests.Update;

/// <summary>
/// 새 판 바꾸기의 진짜 윈도 부품(helper-direct design.md 7.3): 돌고 있는 exe 이름 바꾸기, 준비됨 이벤트, 하나만 잠금 놓기·다시 잡기,
/// 창 없이 켠 프로세스 끄기, 상태 파일, 새 도우미의 준비됨 신호. 임시 폴더와 시험용 이름(잠금·이벤트)만 쓴다.
/// </summary>
public sealed class UpdateRealPartsTests : IDisposable
{
    private readonly TempRoot temp = new TempRoot();

    public void Dispose() => temp.Dispose();

    private static string SystemExe(string name) => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), name);

    // ── 돌고 있는 exe 이름 바꾸기 ───────────────────────────────

    [Fact(DisplayName = "AC-10810.2 진짜 파일: 돌고 있는 exe(설치 폴더의 PrecheckHelper.exe 자리)도 *.old로 이름을 바꾸고 새 파일을 넣을 수 있다")]
    public void RenameRunningExe()
    {
        var exe = temp.InInstall("PrecheckHelper.exe");
        File.Copy(SystemExe("cmd.exe"), exe);
        var info = new ProcessStartInfo(exe, "/c pause")
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            WorkingDirectory = temp.Install,
        };
        using var running = Process.Start(info)!;
        try
        {
            Thread.Sleep(300);
            Assert.False(running.HasExited, "옛 도우미 흉내가 돌고 있어야 한다");
            var files = new UpdateFiles();
            temp.Write(temp.InInstall("staged.exe"), "new exe");

            files.Move(exe, exe + ".old");
            files.Copy(temp.InInstall("staged.exe"), exe);

            Assert.Equal("new exe", temp.Read(exe));
            Assert.True(File.Exists(exe + ".old"));
            Assert.False(running.HasExited);
            // 돌고 있는 동안 옛 파일은 지우지 못한다(그래서 새 도우미가 옛 도우미가 끝난 1분 뒤에 지운다)
            Assert.ThrowsAny<Exception>(() => files.DeleteFile(exe + ".old"));
        }
        finally
        {
            running.StandardInput.Close();
            if (!running.WaitForExit(10_000)) running.Kill();
            running.WaitForExit(10_000);
        }
        new UpdateFiles().DeleteFile(exe + ".old");
        Assert.False(File.Exists(exe + ".old"));
    }

    [Fact(DisplayName = "AC-10810.2 진짜 파일: 지우기를 허락해 열어 둔 dll(윈도가 불러온 dll과 같은 열기)도 이름을 바꿀 수 있고, 대상이 있으면 이름 바꾸기·복사는 덮어쓰지 않는다")]
    public void RenameOpenFile()
    {
        var dll = temp.InInstall("Precheck.Core.dll");
        temp.Write(dll, "old core");
        var files = new UpdateFiles();
        using (new FileStream(dll, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete))
        {
            files.Move(dll, dll + ".old");
        }
        Assert.Equal("old core", temp.Read(dll + ".old"));

        temp.Write(dll, "new core");
        Assert.ThrowsAny<IOException>(() => files.Move(dll, dll + ".old"));
        Assert.ThrowsAny<IOException>(() => files.Copy(dll + ".old", dll));
        Assert.Equal("new core", temp.Read(dll));
    }

    [Fact(DisplayName = "AC-10810.4 진짜 파일: update\\ 폴더가 다른 곳을 가리키는 연결(junction)이면 연결만 지우고 가리키는 곳은 그대로 둔다")]
    public void JunctionNotFollowed()
    {
        var target = Path.Combine(temp.Outside, "target");
        temp.Write(Path.Combine(target, "PrecheckHelper.exe.old"), "밖");
        var link = temp.InInstall("update");
        var mk = Process.Start(new ProcessStartInfo(SystemExe("cmd.exe"), "/c mklink /J \"" + link + "\" \"" + target + "\"")
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
        })!;
        Assert.True(mk.WaitForExit(10_000));
        Assert.Equal(0, mk.ExitCode);

        Assert.True(AfterUpdate.Cleanup(temp.Install, new UpdateFiles()));

        Assert.False(Directory.Exists(link));
        Assert.Equal("밖", temp.Read(Path.Combine(target, "PrecheckHelper.exe.old")));
    }

    // ── 준비됨 신호 ──────────────────────────────────────────────

    [Fact(DisplayName = "AC-10810.2 준비됨 신호: 옛 도우미가 만든 이름 있는 이벤트를 새 도우미가 켜면 기다리던 쪽이 깬다. 우리 이름이 아니거나 없는 이벤트는 켜지 않는다")]
    public void ReadySignalRoundTrip()
    {
        using var ready = ReadySignal.CreateNew();
        Assert.StartsWith(ReadySignal.Prefix, ready.Name, StringComparison.Ordinal);
        Assert.NotNull(ServeArgs.Parse(new[] { "--serve", "--ready", ready.Name }));
        Assert.False(ready.Wait(TimeSpan.FromMilliseconds(50)));

        var other = new Thread(() => Assert.True(ReadySignal.Set(ready.Name)));
        other.Start();
        Assert.True(ready.Wait(TimeSpan.FromSeconds(5)));
        other.Join();

        Assert.False(ReadySignal.Set(ReadySignal.Prefix + Guid.NewGuid().ToString("N")));
        Assert.False(ReadySignal.Set(@"Local\SomebodyElse.Event"));
        Assert.False(ReadySignal.Set(""));
        using var second = ReadySignal.CreateNew();
        Assert.NotEqual(ready.Name, second.Name);
    }

    [Fact(DisplayName = "AC-10810.2 새 도우미(--after-update)는 창구가 들은 뒤에야 준비됨 신호를 켜고, 한도 안에 듣지 못하면 켜지 않는다")]
    public void SignalOnlyWhenListening()
    {
        using var ready = ReadySignal.CreateNew();
        var listening = false;
        var timer = new Timer(_ => Volatile.Write(ref listening, true), null, 300, Timeout.Infinite);
        try
        {
            var watch = Stopwatch.StartNew();
            Assert.True(AfterUpdate.SignalWhenListening(() => Volatile.Read(ref listening), ready.Name, TimeSpan.FromSeconds(5)));
            Assert.True(watch.Elapsed >= TimeSpan.FromMilliseconds(250));
            Assert.True(ready.Wait(TimeSpan.Zero));
        }
        finally
        {
            timer.Dispose();
        }

        using var never = ReadySignal.CreateNew();
        Assert.False(AfterUpdate.SignalWhenListening(() => false, never.Name, TimeSpan.FromMilliseconds(200)));
        Assert.False(never.Wait(TimeSpan.Zero));
        Assert.True(AfterUpdate.ListenWait < UpdateApplier.DefaultReadyTimeout, "옛 도우미가 포기하기 전에 끝난다");
    }

    // ── 하나만 잠금 놓기 · 다시 잡기 ─────────────────────────────

    private static string TestLockName() => @"Local\SeoseungkwanPrecheckTest.Serve." + Guid.NewGuid().ToString("N");

    [Fact(DisplayName = "AC-10810.2 AC-10810.3 하나만 잠금 칸: 처음 잡기 → 놓기(새 도우미가 잡을 수 있음) → 다시 잡기 → 창구 모드가 끝날 때 놓기")]
    public void ServeLockSlotCycle()
    {
        var name = TestLockName();
        var slot = new ServeLockSlot(() => SingleInstance.TryAcquire(name));
        var held = slot.Acquire();
        Assert.NotNull(held);
        Assert.True(slot.IsHeld);
        Assert.Null(SingleInstance.TryAcquire(name));

        var released = new Thread(slot.Release);
        released.Start();
        released.Join();
        Assert.False(slot.IsHeld);
        using (var newcomer = SingleInstance.TryAcquire(name))
        {
            Assert.NotNull(newcomer);
            Assert.False(slot.Reacquire(TimeSpan.FromMilliseconds(300)), "새 도우미가 쥐고 있으면 다시 못 잡는다");
        }

        Assert.True(slot.Reacquire(TimeSpan.FromSeconds(5)));
        Assert.True(slot.IsHeld);
        Assert.Null(SingleInstance.TryAcquire(name));

        held!.Dispose();
        Assert.False(slot.IsHeld);
        using var after = SingleInstance.TryAcquire(name);
        Assert.NotNull(after);
        Assert.Null(slot.Acquire());
    }

    [Fact(DisplayName = "AC-10802.2 하나만 잠금 칸: 이미 다른 창구 모드가 쥐고 있으면 처음 잡기는 null(뒤에 켠 것은 바로 끝)")]
    public void ServeLockSlotBusy()
    {
        var name = TestLockName();
        using var other = SingleInstance.TryAcquire(name);
        var slot = new ServeLockSlot(() => SingleInstance.TryAcquire(name));
        Assert.Null(slot.Acquire());
        Assert.False(slot.IsHeld);
    }

    // ── 창 없이 켠 새 도우미 끄기 ────────────────────────────────

    [Fact(DisplayName = "AC-10810.3 진짜 프로세스: 창 없이 켠 프로그램을 끄고 끝날 때까지 기다린다. 켜지 못하면 null")]
    public void ProcessKill()
    {
        using (var process = UpdateProcess.Start(HiddenStart.Info(SystemExe("PING.EXE"), new[] { "-n", "30", "127.0.0.1" })))
        {
            Assert.NotNull(process);
            Assert.False(process!.HasExited);
            process.Kill();
            Assert.True(process.WaitForExit(TimeSpan.FromSeconds(10)));
            Assert.True(process.HasExited);
            process.Kill();
        }

        Assert.Null(UpdateProcess.Start(HiddenStart.Info(temp.InInstall("없는.exe"), new[] { "--serve" })));
    }

    // ── 상태 파일 data\update-state.json ─────────────────────────

    [Fact(DisplayName = "AC-10808.1 상태 파일 data\\update-state.json: 마지막 확인 시각·건너뛰기를 적고 다시 읽는다. 없거나 깨졌으면 처음부터, 임시 파일을 남기지 않는다")]
    public void StateFileRoundTrip()
    {
        var data = temp.InInstall("data");
        var file = new UpdateStateFile(data);
        Assert.Equal(Path.Combine(data, "update-state.json"), file.FilePath);
        Assert.Null(file.Load().LastCheck);

        var now = new DateTimeOffset(2026, 12, 10, 3, 0, 0, TimeSpan.Zero);
        var state = file.Load();
        state.MarkChecked(now);
        state.SkipFor("0.19.0", now, UpdateState.SkipSpan);
        Assert.True(file.Save(state));

        var again = new UpdateStateFile(data).Load();
        Assert.Equal(now, again.LastCheck);
        Assert.True(again.IsSkipped("0.19.0", now.AddHours(23)));
        Assert.Equal(new[] { "update-state.json" }, Array.ConvertAll(Directory.GetFiles(data), Path.GetFileName));

        File.WriteAllText(file.FilePath, "{깨짐", Encoding.UTF8);
        Assert.Null(file.Load().LastCheck);
    }

    [Fact(DisplayName = "AC-10808.1 상태 파일을 쓸 수 없으면 false(도우미는 멈추지 않는다)")]
    public void StateFileUnwritable()
    {
        var data = temp.InInstall("data");
        Directory.CreateDirectory(Path.Combine(data, "update-state.json"));
        var file = new UpdateStateFile(data);
        Assert.False(file.Save(file.Load()));
        Assert.Null(file.Load().LastCheck);
    }
}
