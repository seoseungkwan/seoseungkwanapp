using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Threading;
using Precheck.Core.Update;
using Precheck.Windows.Update;
using Xunit;

namespace Precheck.Windows.Tests.Update;

/// <summary>
/// 새 판 알아보기 차례(helper-direct design.md 7.2·7.3, AC-10808.1 · AC-10810.1 · AC-10810.3): 켜진 지 2분, 그 뒤 5분마다, hello 때 마지막 확인이
/// 1분 넘었으면(뒤에서, hello를 막지 않음). 새 판은 받아 검사한 뒤 바꾸기에 넘기고, 바쁘면 1분 뒤 다시(다시 받지 않음), 되돌렸으면 24시간 건너뛴다.
/// 시계 · 상태 파일 · 받기 · 바꾸기는 모두 가짜다(진짜 네트워크 · 진짜 설치 폴더 없음). 서명은 시험 안에서 만든 열쇠다.
/// </summary>
public class UpdateAgentTests
{
    private static readonly DateTimeOffset Start = new DateTimeOffset(2026, 12, 10, 0, 0, 0, TimeSpan.Zero);

    private sealed class Rig
    {
        public DateTimeOffset Now = Start;
        public byte[]? Saved;
        public int ManifestReads;
        public int ZipReads;
        public readonly List<(string Version, int Files)> Applied = new List<(string Version, int Files)>();
        public readonly List<(string? Cmd, string? Code)> Log = new List<(string? Cmd, string? Code)>();
        public int Exits;
        public TestRelease Release = new TestRelease("0.19.0", ("PrecheckHelper.exe", "new exe"), ("Precheck.Core.dll", "new core"));
        public Func<byte[]>? Manifest;
        public Func<byte[]>? Zip;
        public Queue<ApplyOutcome> Outcomes = new Queue<ApplyOutcome>();
        public ManualResetEventSlim? ManifestGate;

        public UpdateAgentParts Parts() => new UpdateAgentParts
        {
            CurrentVersion = "0.18.2",
            Now = () => Now,
            LoadState = () => UpdateState.Load(Saved),
            SaveState = state => { Saved = state.ToJson(); return true; },
            FetchManifest = () =>
            {
                Interlocked.Increment(ref ManifestReads);
                ManifestGate?.Wait();
                return Manifest != null ? Manifest() : Release.Manifest;
            },
            FetchZip = manifest =>
            {
                ZipReads++;
                Assert.Equal(Release.Version, manifest.Version);
                return Zip != null ? Zip() : Release.Zip;
            },
            PublicKey = TestRelease.PublicKey,
            Apply = (manifest, files) =>
            {
                Applied.Add((manifest.Version, files.Count));
                return Outcomes.Count > 0 ? Outcomes.Dequeue() : ApplyOutcome.Busy;
            },
            Exit = () => Exits++,
            Log = (cmd, code) => { lock (Log) Log.Add((cmd, code)); },
        };

        public UpdateState State => UpdateState.Load(Saved);

        public UpdateAgent Agent() => new UpdateAgent(Parts(), Start);
    }

    // ── AC-10808.1 언제 알아보나 ────────────────────────────────

    [Fact(DisplayName = "AC-10808.1 켜진 지 2분 전에는 시계로 알아보지 않고, 2분이 되면 알림 파일을 한 번 읽고 그 시각을 상태 파일에 적는다")]
    public void FirstCheckAfterTwoMinutes()
    {
        var rig = new Rig { Outcomes = new Queue<ApplyOutcome>(new[] { ApplyOutcome.Busy }) };
        using var agent = rig.Agent();

        rig.Now = Start.AddSeconds(119);
        Assert.Equal(UpdateStep.NotDue, agent.RunOnce(UpdateCheckReason.Timer));
        Assert.Equal(0, rig.ManifestReads);

        rig.Now = Start.AddMinutes(2);
        agent.RunOnce(UpdateCheckReason.Timer);
        Assert.Equal(1, rig.ManifestReads);
        Assert.Equal(Start.AddMinutes(2), rig.State.LastCheck);
        Assert.Equal(UpdateState.FirstDelay, UpdateAgent.FirstDelay);
        Assert.Equal(TimeSpan.FromMinutes(2), UpdateAgent.FirstDelay);
    }

    [Fact(DisplayName = "AC-10808.1 그 뒤에는 5분마다 알아본다(1분마다 깨지만 5분이 안 됐으면 읽지 않는다)")]
    public void EveryFiveMinutes()
    {
        var rig = new Rig { Manifest = () => new TestRelease("0.18.2").Manifest };
        using var agent = rig.Agent();

        rig.Now = Start.AddMinutes(2);
        Assert.Equal(UpdateStep.NoUpdate, agent.RunOnce(UpdateCheckReason.Timer));
        for (var minutes = 3; minutes < 7; minutes++)
        {
            rig.Now = Start.AddMinutes(minutes);
            Assert.Equal(UpdateStep.NotDue, agent.RunOnce(UpdateCheckReason.Timer));
        }
        Assert.Equal(1, rig.ManifestReads);

        rig.Now = Start.AddMinutes(7);
        Assert.Equal(UpdateStep.NoUpdate, agent.RunOnce(UpdateCheckReason.Timer));
        Assert.Equal(2, rig.ManifestReads);
        Assert.Equal(TimeSpan.FromMinutes(1), UpdateAgent.Tick);
    }

    [Fact(DisplayName = "AC-10808.1 hello 때는 마지막 확인이 1분 넘었을 때만 알아본다")]
    public void HelloAfterOneMinute()
    {
        var rig = new Rig { Manifest = () => new TestRelease("0.18.2").Manifest };
        using var agent = rig.Agent();

        rig.Now = Start.AddMinutes(2);
        agent.RunOnce(UpdateCheckReason.Timer);
        rig.Now = Start.AddMinutes(3);
        Assert.Equal(UpdateStep.NotDue, agent.RunOnce(UpdateCheckReason.Hello));
        Assert.Equal(1, rig.ManifestReads);

        rig.Now = Start.AddMinutes(3).AddSeconds(1);
        Assert.Equal(UpdateStep.NoUpdate, agent.RunOnce(UpdateCheckReason.Hello));
        Assert.Equal(2, rig.ManifestReads);
    }

    [Fact(DisplayName = "AC-10808.1 hello는 막지 않는다: 알림 파일 읽기가 멈춰 있어도 OnHello는 바로 돌아오고, 뒤에서 한 번만 돈다")]
    public void HelloNeverBlocks()
    {
        var rig = new Rig { ManifestGate = new ManualResetEventSlim(false), Manifest = () => new TestRelease("0.18.2").Manifest, Now = Start.AddMinutes(1) };
        using var agent = rig.Agent();

        var watch = Stopwatch.StartNew();
        Assert.True(agent.OnHello());
        Assert.False(agent.OnHello(), "이미 뒤에서 도는 중이면 하나 더 돌리지 않는다");
        Assert.True(watch.Elapsed < TimeSpan.FromMilliseconds(500), "hello 처리를 막으면 안 된다");
        Assert.True(Until.True(() => Volatile.Read(ref rig.ManifestReads) == 1));

        rig.ManifestGate.Set();
        // 앞 일이 끝나면 다시 받아 주지만, 방금 확인했으니(1시간 안) 다시 읽지 않는다
        Assert.True(Until.True(() => agent.OnHello()));
        Thread.Sleep(200);
        Assert.Equal(1, Volatile.Read(ref rig.ManifestReads));
        Assert.Equal(Start.AddMinutes(1), rig.State.LastCheck);
    }

    [Fact(DisplayName = "AC-10808.1 시계(Start)는 처음 2분 뒤에 깨고 그 뒤 정한 간격마다 깬다(시험은 짧은 간격)")]
    public void TimerDrivesChecks()
    {
        var rig = new Rig { Manifest = () => new TestRelease("0.18.2").Manifest, Now = Start.AddMinutes(3) };
        using var agent = rig.Agent();

        agent.Start(TimeSpan.FromMilliseconds(50), TimeSpan.FromMilliseconds(50));

        Assert.True(Until.True(() => Volatile.Read(ref rig.ManifestReads) == 1));
        Thread.Sleep(300);
        Assert.Equal(1, Volatile.Read(ref rig.ManifestReads));
        rig.Now = Start.AddHours(7);
        Assert.True(Until.True(() => Volatile.Read(ref rig.ManifestReads) == 2));
    }

    [Fact(DisplayName = "AC-10808.1 알림 파일을 못 읽거나(E-UPDATE-NET) 모양이 틀리면(E-UPDATE-MANIFEST) 기록만 남기고, 뜻밖의 예외도 밖으로 던지지 않는다")]
    public void CheckFailuresLogged()
    {
        var rig = new Rig { Manifest = () => throw new UpdateFetchException(UpdateRunErrors.Net) };
        using (var agent = rig.Agent())
        {
            rig.Now = Start.AddMinutes(2);
            Assert.Equal(UpdateStep.Failed, agent.RunOnce(UpdateCheckReason.Timer));
        }
        Assert.Contains((null, UpdateRunErrors.Net), rig.Log);

        rig = new Rig { Manifest = () => new byte[] { (byte)'{', (byte)'}' } };
        using (var agent = rig.Agent())
        {
            rig.Now = Start.AddMinutes(2);
            Assert.Equal(UpdateStep.Failed, agent.RunOnce(UpdateCheckReason.Timer));
        }
        Assert.Contains((null, UpdateErrors.Manifest), rig.Log);

        rig = new Rig { Manifest = () => throw new InvalidOperationException("가짜 버그") };
        using (var agent = rig.Agent())
        {
            rig.Now = Start.AddMinutes(2);
            Assert.Equal(UpdateStep.Failed, agent.RunOnce(UpdateCheckReason.Timer));
        }
        Assert.Contains((null, UpdateRunErrors.Failed), rig.Log);
        Assert.Equal(0, rig.ZipReads);
    }

    [Fact(DisplayName = "AC-10809.4 인터넷이 끊겨 알림 파일을 잇달아 못 읽어도 기록은 처음 한 번만, 읽힌 뒤 다시 끊기면 또 한 번")]
    public void RepeatedCheckFailureLoggedOnce()
    {
        var online = false;
        var rig = new Rig { Manifest = () => online ? new TestRelease("0.18.2").Manifest : throw new UpdateFetchException(UpdateRunErrors.Net) };
        using var agent = rig.Agent();
        void At(int minutes, bool on)
        {
            online = on;
            rig.Now = Start.AddMinutes(minutes);
            agent.RunOnce(UpdateCheckReason.Timer);
        }

        At(2, false);
        At(7, false);
        At(12, false);
        Assert.Single(rig.Log);
        At(17, true);
        At(22, false);
        Assert.Equal(5, rig.ManifestReads);
        Assert.Equal(2, rig.Log.Count);
    }

    [Fact(DisplayName = "AC-10808.3 알림 파일 판이 지금 판보다 높지 않으면 zip을 받지 않는다")]
    public void NotNewerDoesNothing()
    {
        foreach (var version in new[] { "0.18.2", "0.18.1", "0.9.9" })
        {
            var rig = new Rig { Manifest = () => new TestRelease(version).Manifest, Now = Start.AddMinutes(2) };
            using var agent = rig.Agent();
            Assert.Equal(UpdateStep.NoUpdate, agent.RunOnce(UpdateCheckReason.Timer));
            Assert.Equal(0, rig.ZipReads);
            Assert.Empty(rig.Applied);
        }
    }

    [Fact(DisplayName = "AC-10809.4 받은 zip이 검사에서 세 번 떨어지면 그 판은 1시간 받지 않는다(기록에는 오류 번호만)")]
    public void ThreeFailuresSkip()
    {
        var rig = new Rig();
        rig.Zip = () => new byte[] { 1, 2, 3 };
        using var agent = rig.Agent();

        for (var i = 0; i < 3; i++)
        {
            rig.Now = Start.AddMinutes(2 + 5 * i);
            Assert.Equal(UpdateStep.Failed, agent.RunOnce(UpdateCheckReason.Timer));
        }
        Assert.Equal(3, rig.ZipReads);
        Assert.Equal(3, rig.Log.Count(l => l.Code == UpdateErrors.Hash));

        rig.Now = Start.AddMinutes(71);
        Assert.Equal(UpdateStep.Skipped, agent.RunOnce(UpdateCheckReason.Timer));
        Assert.Equal(3, rig.ZipReads);
        rig.Now = Start.AddMinutes(76);
        Assert.Equal(UpdateStep.Failed, agent.RunOnce(UpdateCheckReason.Timer));
        Assert.Equal(4, rig.ZipReads);
        Assert.Empty(rig.Applied);

        var downloadFails = new Rig { Zip = () => throw new UpdateFetchException(UpdateRunErrors.Size), Now = Start.AddMinutes(2) };
        using var second = downloadFails.Agent();
        Assert.Equal(UpdateStep.Failed, second.RunOnce(UpdateCheckReason.Timer));
        Assert.Equal(1, downloadFails.State.FailureCount("0.19.0"));
        Assert.Contains((null, UpdateRunErrors.Size), downloadFails.Log);
    }

    // ── AC-10810.1 바쁘면 1분 뒤 ────────────────────────────────

    [Fact(DisplayName = "AC-10810.1 검사를 지난 새 판은 바꾸기에 넘기고, 바쁘면(Busy) 쥐고 있다가 1분 뒤 다시 넘긴다(다시 받지 않음). 준비되면 이 도우미는 끝난다")]
    public void BusyRetriesWithoutDownload()
    {
        var rig = new Rig { Outcomes = new Queue<ApplyOutcome>(new[] { ApplyOutcome.Busy, ApplyOutcome.Busy, ApplyOutcome.Ready }) };
        using var agent = rig.Agent();

        rig.Now = Start.AddMinutes(2);
        Assert.Equal(UpdateStep.Busy, agent.RunOnce(UpdateCheckReason.Timer));
        Assert.True(agent.HasPending);
        rig.Now = Start.AddMinutes(3);
        Assert.Equal(UpdateStep.Busy, agent.RunOnce(UpdateCheckReason.Timer));
        rig.Now = Start.AddMinutes(4);
        Assert.Equal(UpdateStep.Updated, agent.RunOnce(UpdateCheckReason.Timer));

        Assert.Equal(1, rig.ManifestReads);
        Assert.Equal(1, rig.ZipReads);
        Assert.Equal(new[] { ("0.19.0", 2), ("0.19.0", 2), ("0.19.0", 2) }, rig.Applied);
        Assert.Equal(1, rig.Exits);

        rig.Now = Start.AddHours(9);
        Assert.Equal(UpdateStep.NotDue, agent.RunOnce(UpdateCheckReason.Timer));
        Assert.False(agent.OnHello());
        Assert.Equal(1, rig.ManifestReads);
    }

    [Fact(DisplayName = "AC-10810.1 hello로 받은 새 판도 웹 연결 중이면 바꾸지 않고(Busy) 다음 1분 시계 때 다시 넘긴다")]
    public void HelloFindsThenTimerApplies()
    {
        var rig = new Rig { Now = Start.AddMinutes(1), Outcomes = new Queue<ApplyOutcome>(new[] { ApplyOutcome.Busy, ApplyOutcome.Ready }) };
        using var agent = rig.Agent();

        Assert.Equal(UpdateStep.Busy, agent.RunOnce(UpdateCheckReason.Hello));
        rig.Now = Start.AddMinutes(2);
        Assert.Equal(UpdateStep.Updated, agent.RunOnce(UpdateCheckReason.Timer));
        Assert.Equal(1, rig.ZipReads);
    }

    // ── AC-10810.3 되돌렸으면 24시간 ─────────────────────────────

    [Fact(DisplayName = "AC-10810.3 바꾸기가 되돌려졌으면 그 판을 24시간 건너뛰고(상태 파일), 24시간 뒤에 다시 받는다")]
    public void RolledBackSkipsDay()
    {
        var rig = new Rig { Outcomes = new Queue<ApplyOutcome>(new[] { ApplyOutcome.RolledBack, ApplyOutcome.Busy }) };
        using var agent = rig.Agent();

        rig.Now = Start.AddMinutes(2);
        Assert.Equal(UpdateStep.RolledBack, agent.RunOnce(UpdateCheckReason.Timer));
        Assert.False(agent.HasPending);
        Assert.True(rig.State.IsSkipped("0.19.0", Start.AddHours(23)));
        Assert.Equal(0, rig.Exits);

        rig.Now = Start.AddMinutes(2).AddHours(6);
        Assert.Equal(UpdateStep.Skipped, agent.RunOnce(UpdateCheckReason.Timer));
        rig.Now = Start.AddMinutes(4).AddHours(6);
        Assert.Equal(UpdateStep.NotDue, agent.RunOnce(UpdateCheckReason.Timer));
        Assert.Equal(1, rig.ZipReads);

        rig.Now = Start.AddMinutes(3).AddHours(24);
        Assert.Equal(UpdateStep.Busy, agent.RunOnce(UpdateCheckReason.Timer));
        Assert.Equal(2, rig.ZipReads);
    }

    [Fact(DisplayName = "AC-10810.3 되돌린 뒤 하나만 잠금을 다시 못 잡았으면(Lost) 24시간 건너뛰기를 적고 이 도우미는 끝난다")]
    public void LostExits()
    {
        var rig = new Rig { Now = Start.AddMinutes(2), Outcomes = new Queue<ApplyOutcome>(new[] { ApplyOutcome.Lost }) };
        using var agent = rig.Agent();

        Assert.Equal(UpdateStep.Lost, agent.RunOnce(UpdateCheckReason.Timer));
        Assert.Equal(1, rig.Exits);
        Assert.True(rig.State.IsSkipped("0.19.0", Start.AddHours(1)));
    }
}
