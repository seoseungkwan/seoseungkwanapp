using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Sockets;
using System.Threading;
using Precheck.Core.Quiet;
using Precheck.Windows.Quiet;
using Xunit;

namespace Precheck.Windows.Tests.Quiet;

/// <summary>
/// 조용한 올리기 차례(spec quiet-upload REQ-18206): 때 · 조건 · 지켜보기 · 비킴 · 한도. 시계 · 브라우저 · 창구는 모두 가짜다.
/// 가짜 브라우저는 기다린 만큼 가짜 시계(지난 시간 · 지금 시각)를 옮기므로 25분 한도도 바로 잰다.
/// </summary>
public class QuietAgentTests
{
    private static readonly DateTime Noon = new DateTime(2026, 12, 22, 13, 40, 0);
    private static readonly DateTime Slot = new DateTime(2026, 12, 22, 13, 20, 0);

    private sealed class FakeBrowser : IQuietBrowser
    {
        private readonly Rig rig;
        private readonly int dropped;

        public FakeBrowser(Rig rig)
        {
            this.rig = rig;
            dropped = rig.Dropped;
        }

        public bool Killed { get; private set; }

        public bool Owns(TcpClient client) => true;

        public bool WaitForExit(TimeSpan timeout)
        {
            if (rig.Dropped > dropped && rig.LeavesWhenDropped) return true;
            rig.Elapsed += timeout;
            rig.Now += timeout;
            var since = rig.Elapsed - rig.OpenedAt;
            rig.OnTick?.Invoke(since);
            if (rig.DoneAfter is TimeSpan done && since >= done) rig.Gate.MarkDone();
            return rig.ExitAfter is TimeSpan exit && since >= exit;
        }

        public void Dispose() => Killed = true;
    }

    private sealed class Rig
    {
        public DateTime Now = Noon;
        public TimeSpan Elapsed = TimeSpan.FromHours(1);
        public TimeSpan OpenedAt;
        public QuietState State = new QuietState(0);
        public readonly QuietGate Gate = new QuietGate();
        public readonly List<string?> Log = new List<string?>();
        public readonly List<FakeBrowser> Browsers = new List<FakeBrowser>();
        public readonly List<IQuietBrowser?> Peers = new List<IQuietBrowser?>();
        public bool Session;
        public bool Erp;
        public bool Other;
        public bool Working;
        public bool Ready = true;

        /// <summary>올리기 열쇠가 있나. 없으면 오늘만 올리기는 열지 않는다(네 때의 시험에 섞이지 않게 처음은 없음).</summary>
        public bool Key;

        /// <summary>연 쪽마다 오늘만인가.</summary>
        public readonly List<bool> Today = new List<bool>();
        public bool CanSave = true;
        public bool CanStart = true;
        public bool LeavesWhenDropped = true;
        public TimeSpan? ExitAfter = TimeSpan.FromMinutes(4);

        /// <summary>쪽이 끝까지 했다고 알리는 때. null = 알리지 않는다.</summary>
        public TimeSpan? DoneAfter = TimeSpan.FromMinutes(4);
        public int Dropped;
        public Action? OnDrop;
        public int Saves;
        public Action<TimeSpan>? OnTick;
        public QuietAgent Agent;
        private readonly QuietAgentParts parts;

        public Rig()
        {
            // 조용한 쪽은 켜진 지 3초 뒤 열쇠를 받아 간다
            OnTick = since => { if (since >= TimeSpan.FromSeconds(3)) Gate.TryRead(); };
            parts = new QuietAgentParts
            {
                Now = () => Now,
                Elapsed = () => Elapsed,
                LoadState = () => State,
                SaveState = state => { if (!CanSave) return false; Saves++; State = state; return true; },
                HasActiveSession = () => Session,
                IsErpOpen = () => Erp,
                HasOtherHelper = () => Other,
                IsWorking = () => Working,
                IsReady = () => Ready,
                HasKey = () => Key,
                Open = onlyToday =>
                {
                    if (!CanStart) return null;
                    Today.Add(onlyToday);
                    Assert.True(Gate.IsOpen);
                    OpenedAt = Elapsed;
                    var browser = new FakeBrowser(this);
                    Browsers.Add(browser);
                    return browser;
                },
                Watch = browser => Peers.Add(browser),
                Drop = () => { Dropped++; OnDrop?.Invoke(); },
                Gate = Gate,
                Log = (_, code) => Log.Add(code),
            };
            Agent = new QuietAgent(parts);
        }

        /// <summary>도우미가 꺼졌다 켜졌다(적어 둔 상태만 남는다).</summary>
        public void Restart() => Agent = new QuietAgent(parts);

        /// <summary>아무 일 없이 시간이 지났다.</summary>
        public void Pass(TimeSpan time)
        {
            Now += time;
            Elapsed += time;
        }

        public void AssertClosed()
        {
            Assert.All(Browsers, browser => Assert.True(browser.Killed));
            Assert.False(Gate.IsOpen);
            Assert.Null(Peers.LastOrDefault());
        }
    }

    [Fact(DisplayName = "AC-18206.2 때가 되면 한 번 열고, 쪽이 끝까지 했다고 알리고 닫혔으면 그 때는 다시 열지 않는다")]
    public void RunsOnce()
    {
        var rig = new Rig();
        Assert.Equal(QuietStep.Finished, rig.Agent.RunOnce());
        Assert.Equal((Slot, 1, true), (rig.State.Slot!.Value, rig.State.Tries, rig.State.Done));
        rig.AssertClosed();
        rig.Now = Noon.AddHours(2);
        Assert.Equal(QuietStep.NotDue, rig.Agent.RunOnce());
        Assert.Single(rig.Browsers);
        Assert.Empty(rig.Log);
        Assert.Equal(0, rig.Dropped);
    }

    [Fact(DisplayName = "AC-18206.6 끝을 알리지 않고 그냥 닫혔으면 못 끝낸 것이다(E-QUIET-END). 닫힌 때부터 10분 뒤 다시 열고 3번까지다")]
    public void ClosedWithoutDone()
    {
        var rig = new Rig { DoneAfter = null };
        Assert.Equal(QuietStep.Failed, rig.Agent.RunOnce());
        Assert.False(rig.State.Done);
        rig.AssertClosed();
        for (var more = 0; more < 2; more++)
        {
            rig.Now += TimeSpan.FromMinutes(10);
            Assert.Equal(QuietStep.Failed, rig.Agent.RunOnce());
        }
        rig.Now += TimeSpan.FromMinutes(10);
        Assert.Equal(QuietStep.NotDue, rig.Agent.RunOnce());
        Assert.Equal(new[] { QuietErrors.End, QuietErrors.End, QuietErrors.End }, rig.Log);
        Assert.Equal(3, rig.Browsers.Count);
    }

    [Fact(DisplayName = "AC-18206.6 끝을 알렸는데 스스로 닫히지 않으면 잠깐 기다린 뒤 끄고, 끝난 것으로 적는다")]
    public void DoneButStillOpen()
    {
        var rig = new Rig { DoneAfter = TimeSpan.FromMinutes(1), ExitAfter = null };
        var before = rig.Elapsed;
        Assert.Equal(QuietStep.Finished, rig.Agent.RunOnce());
        Assert.InRange(rig.Elapsed - before, TimeSpan.FromMinutes(1), TimeSpan.FromSeconds(75));
        Assert.True(rig.State.Done);
        Assert.Empty(rig.Log);
        rig.AssertClosed();
    }

    [Fact(DisplayName = "AC-18206.2 오래 돌다 비켰어도 다시 여는 10분은 비킨 때부터다(도우미가 꺼졌다 켜져도 같다)")]
    public void RetryCountsFromTheEnd()
    {
        var rig = new Rig { ExitAfter = null, DoneAfter = null };
        rig.OnTick = since =>
        {
            rig.Gate.TryRead();
            if (since >= TimeSpan.FromMinutes(15)) rig.Agent.OnVisitor();
        };
        Assert.Equal(QuietStep.Yielded, rig.Agent.RunOnce());
        var ended = rig.Now;
        Assert.True(ended - Noon >= TimeSpan.FromMinutes(15));
        Assert.Equal(ended, rig.State.LastAt);

        rig.Dropped = 0;
        rig.OnTick = _ => rig.Gate.TryRead();
        foreach (var minutes in new[] { 1, 5, 9 })
        {
            rig.Now = ended.AddMinutes(minutes);
            Assert.Equal((minutes, QuietStep.NotDue), (minutes, rig.Agent.RunOnce()));
        }
        rig.Restart();
        Assert.Equal(QuietStep.NotDue, rig.Agent.RunOnce());
        rig.Now = ended.AddMinutes(10);
        rig.ExitAfter = rig.DoneAfter = TimeSpan.FromMinutes(1);
        Assert.Equal(QuietStep.Finished, rig.Agent.RunOnce());
    }

    [Fact(DisplayName = "AC-18206.1 도우미가 켜진 뒤 10분 전에는 열지 않는다")]
    public void WaitsAfterStart()
    {
        var rig = new Rig { Elapsed = TimeSpan.FromMinutes(9) };
        Assert.Equal(QuietStep.NotDue, rig.Agent.RunOnce());
        rig.Elapsed = TimeSpan.FromMinutes(10);
        Assert.Equal(QuietStep.Finished, rig.Agent.RunOnce());
    }

    [Fact(DisplayName = "AC-18206.3 웹 연결 · ERP 창 · 확장이 켠 도우미 · 비트 입력 중 · 등록 없음이면 열지 않고 세지도 않으며, 풀리면 연다")]
    public void WaitsWhileBusy()
    {
        var blocks = new (string Name, Action<Rig, bool> Set)[]
        {
            ("web", (rig, on) => rig.Session = on),
            ("erp", (rig, on) => rig.Erp = on),
            ("other helper", (rig, on) => rig.Other = on),
            ("bit input", (rig, on) => rig.Working = on),
            ("not ready", (rig, on) => rig.Ready = !on),
        };
        foreach (var (name, set) in blocks)
        {
            var rig = new Rig();
            set(rig, true);
            Assert.Equal((name, QuietStep.Busy), (name, rig.Agent.RunOnce()));
            Assert.Empty(rig.Browsers);
            Assert.Equal(0, rig.Saves);
            set(rig, false);
            Assert.Equal((name, QuietStep.Finished), (name, rig.Agent.RunOnce()));
        }
    }

    [Fact(DisplayName = "AC-18206.5 도는 중 사람이 창구에 붙으려 하면 바로 연결을 끊고 브라우저를 끄며, 못 끝낸 것으로 적어 10분 뒤 다시 연다")]
    public void YieldsToVisitor()
    {
        var rig = new Rig();
        rig.OnTick = since =>
        {
            rig.Gate.TryRead();
            if (since >= TimeSpan.FromSeconds(30) && rig.Dropped == 0)
            {
                rig.Agent.OnVisitor();
                // 시계를 기다리지 않고 그 자리에서 열쇠 문을 닫고 끊는다
                Assert.Equal(1, rig.Dropped);
                Assert.False(rig.Gate.IsOpen);
            }
        };
        Assert.Equal(QuietStep.Yielded, rig.Agent.RunOnce());
        rig.AssertClosed();
        Assert.False(rig.State.Done);
        Assert.Empty(rig.Log);

        var ended = rig.Now;
        rig.Now = ended.AddMinutes(9);
        Assert.Equal(QuietStep.NotDue, rig.Agent.RunOnce());
        rig.Now = ended.AddMinutes(10);
        rig.OnTick = _ => rig.Gate.TryRead();
        rig.Dropped = 0;
        Assert.Equal(QuietStep.Finished, rig.Agent.RunOnce());
    }

    [Fact(DisplayName = "AC-18206.5 도는 중 확장이 도우미를 켜거나 ERP 창이 열려도 비킨다. 끊어도 스스로 안 끝나면 잠깐 기다린 뒤 끈다")]
    public void YieldsToOtherHelper()
    {
        foreach (var erp in new[] { true, false })
        {
            var rig = new Rig { LeavesWhenDropped = false, ExitAfter = null, DoneAfter = null };
            rig.OnTick = since =>
            {
                rig.Gate.TryRead();
                if (since >= TimeSpan.FromSeconds(30)) { rig.Erp = erp; rig.Other = !erp; }
            };
            var before = rig.Elapsed;
            Assert.Equal(QuietStep.Yielded, rig.Agent.RunOnce());
            Assert.Equal(1, rig.Dropped);
            Assert.InRange(rig.Elapsed - before, TimeSpan.FromSeconds(30), TimeSpan.FromSeconds(45));
            rig.AssertClosed();
        }
    }

    [Fact(DisplayName = "AC-18206.5 도는 중이 아닐 때 온 사람은 아무 일도 일으키지 않고, 다음 올리기를 막지도 않는다")]
    public void VisitorWhileIdle()
    {
        var rig = new Rig();
        rig.Agent.OnVisitor();
        Assert.Equal(0, rig.Dropped);
        Assert.Equal(QuietStep.Finished, rig.Agent.RunOnce());
    }

    [Fact(DisplayName = "AC-18206.6 2분 안에 열쇠를 받아 가지 않으면 끄고 E-QUIET-START를 남긴다")]
    public void NoKeyInTwoMinutes()
    {
        var rig = new Rig { OnTick = null, ExitAfter = null, DoneAfter = null };
        var before = rig.Elapsed;
        Assert.Equal(QuietStep.Failed, rig.Agent.RunOnce());
        Assert.InRange(rig.Elapsed - before, TimeSpan.FromMinutes(2), TimeSpan.FromMinutes(2.1));
        Assert.Equal(new[] { QuietErrors.Start }, rig.Log);
        Assert.False(rig.State.Done);
        rig.AssertClosed();
    }

    [Fact(DisplayName = "AC-18206.6 25분이 넘으면 끄고 E-QUIET-TIME을 남긴다")]
    public void TooLong()
    {
        var rig = new Rig { ExitAfter = null, DoneAfter = null };
        var before = rig.Elapsed;
        Assert.Equal(QuietStep.Failed, rig.Agent.RunOnce());
        Assert.InRange(rig.Elapsed - before, TimeSpan.FromMinutes(25), TimeSpan.FromMinutes(25.2));
        Assert.Equal(new[] { QuietErrors.Time }, rig.Log);
        rig.AssertClosed();
    }

    [Fact(DisplayName = "AC-18206.6 열쇠도 안 받고 스스로 끝났거나 브라우저를 켜지 못했으면 못 끝낸 것이다(E-QUIET-START, 3번까지)")]
    public void BrowserDidNotWork()
    {
        var rig = new Rig { OnTick = null, ExitAfter = TimeSpan.FromSeconds(1), DoneAfter = null };
        Assert.Equal(QuietStep.Failed, rig.Agent.RunOnce());
        rig.CanStart = false;
        rig.Now += TimeSpan.FromMinutes(10);
        Assert.Equal(QuietStep.Failed, rig.Agent.RunOnce());
        rig.Now += TimeSpan.FromMinutes(10);
        Assert.Equal(QuietStep.Failed, rig.Agent.RunOnce());
        rig.Now += TimeSpan.FromMinutes(10);
        Assert.Equal(QuietStep.NotDue, rig.Agent.RunOnce());
        Assert.Equal(new[] { QuietErrors.Start, QuietErrors.Start, QuietErrors.Start }, rig.Log);
        rig.AssertClosed();
    }

    [Fact(DisplayName = "AC-18206.2 연 것을 적지 못하면 열지 않는다(되풀이해 열지 않게)")]
    public void NeedsSavedState()
    {
        var rig = new Rig { CanSave = false };
        Assert.Equal(QuietStep.Failed, rig.Agent.RunOnce());
        Assert.Empty(rig.Browsers);
        Assert.Equal(new[] { QuietErrors.State }, rig.Log);
    }

    [Fact(DisplayName = "AC-18207.7 등록만 있고 열쇠가 없어도 네 때는 연다(쪽이 병원을 알아본다). 오늘만 올리기는 열쇠가 있을 때만이다")]
    public void OpensWithoutKey()
    {
        var rig = new Rig { Key = false };
        Assert.Equal(QuietStep.Finished, rig.Agent.RunOnce());
        Assert.Equal(new[] { false }, rig.Today);
        rig.Pass(TimeSpan.FromMinutes(11));
        Assert.Equal(QuietStep.NotDue, rig.Agent.RunOnce());
        rig.Key = true;
        Assert.Equal(QuietStep.Finished, rig.Agent.RunOnce());
        Assert.Equal(new[] { false, true }, rig.Today);
    }

    [Fact(DisplayName = "AC-18208.1 네 때를 끝낸 뒤에는 앞 일이 끝난 지 10분마다 오늘만 올리는 쪽을 열고, 네 때가 되면 그것이 먼저다. 네 때의 상태는 그대로다")]
    public void TodayBetweenSlots()
    {
        var rig = new Rig { Key = true, ExitAfter = TimeSpan.FromMinutes(1), DoneAfter = TimeSpan.FromMinutes(1) };
        Assert.Equal(QuietStep.Finished, rig.Agent.RunOnce());
        var saves = rig.Saves;
        for (var i = 0; i < 3; i++)
        {
            rig.Pass(TimeSpan.FromMinutes(9.9));
            Assert.Equal(QuietStep.NotDue, rig.Agent.RunOnce());
            rig.Pass(TimeSpan.FromMinutes(0.1));
            Assert.Equal(QuietStep.Finished, rig.Agent.RunOnce());
        }
        Assert.Equal(new[] { false, true, true, true }, rig.Today);
        Assert.Equal((Slot, 1, true, saves), (rig.State.Slot!.Value, rig.State.Tries, rig.State.Done, rig.Saves));
        rig.AssertClosed();

        rig.Now = Noon.Date.AddHours(17.7);
        rig.Elapsed += TimeSpan.FromHours(3);
        Assert.Equal(QuietStep.Finished, rig.Agent.RunOnce());
        Assert.False(rig.Today.Last());
        rig.Now = Noon.Date.AddHours(21);
        rig.Elapsed += TimeSpan.FromHours(3);
        rig.State = rig.State.Opened(Noon.Date.AddHours(19).AddMinutes(40), rig.Now.AddHours(-1)).Finished();
        rig.Restart();
        Assert.Equal(QuietStep.NotDue, rig.Agent.RunOnce());
    }

    [Fact(DisplayName = "AC-18208.1 오늘만 올리기도 PC가 쓰이는 동안은 열지 않고, 도는 중 사람이 오면 바로 비킨다. 비킨 것은 못 끝낸 수에 들지 않는다")]
    public void TodayYields()
    {
        var rig = new Rig { Key = true, ExitAfter = TimeSpan.FromMinutes(1), DoneAfter = TimeSpan.FromMinutes(1) };
        rig.Agent.RunOnce();
        rig.Pass(TimeSpan.FromMinutes(10));
        rig.Session = true;
        Assert.Equal(QuietStep.Busy, rig.Agent.RunOnce());
        rig.Session = false;
        rig.OnTick = _ =>
        {
            rig.Gate.TryRead();
            rig.Agent.OnVisitor();
        };
        Assert.Equal(QuietStep.Yielded, rig.Agent.RunOnce());
        Assert.True(rig.Dropped > 0);
        rig.AssertClosed();
        rig.Dropped = 0;
        rig.OnTick = _ => rig.Gate.TryRead();
        rig.Pass(TimeSpan.FromMinutes(10));
        Assert.Equal(QuietStep.Finished, rig.Agent.RunOnce());
    }

    [Fact(DisplayName = "AC-18208.1 오늘만 올리기를 잇달아 못 끝내면 20분 · 40분 · 한 시간 뒤로 늦추고, 한 번 끝내면 다시 10분이다")]
    public void TodayFailsSlowDown()
    {
        var rig = new Rig { Key = true, ExitAfter = TimeSpan.FromMinutes(1), DoneAfter = TimeSpan.FromMinutes(1) };
        rig.Agent.RunOnce();
        rig.DoneAfter = null;
        foreach (var wait in new[] { 10, 20, 40, 60, 60 })
        {
            // 저녁 때가 끼지 않게 시각은 붙들어 두고 지난 시간만 흘린다
            rig.Now = Noon;
            rig.Elapsed += TimeSpan.FromMinutes(wait - 1);
            Assert.Equal((wait, QuietStep.NotDue), (wait, rig.Agent.RunOnce()));
            rig.Elapsed += TimeSpan.FromMinutes(1);
            Assert.Equal((wait, QuietStep.Failed), (wait, rig.Agent.RunOnce()));
        }
        rig.DoneAfter = TimeSpan.FromMinutes(1);
        rig.Now = Noon;
        rig.Elapsed += TimeSpan.FromMinutes(60);
        Assert.Equal(QuietStep.Finished, rig.Agent.RunOnce());
        rig.Elapsed += TimeSpan.FromMinutes(10);
        Assert.Equal(QuietStep.Finished, rig.Agent.RunOnce());
        Assert.True(rig.State.Done);
    }

    [Fact(DisplayName = "AC-18208.1 사람에게 비킨 것은 못 끝낸 수를 세지도 지우지도 않는다")]
    public void YieldKeepsTheWait()
    {
        var rig = new Rig { Key = true, ExitAfter = TimeSpan.FromMinutes(1), DoneAfter = TimeSpan.FromMinutes(1) };
        rig.Agent.RunOnce();
        rig.DoneAfter = null;
        foreach (var wait in new[] { 10, 20 }) Assert.Equal(QuietStep.Failed, RunAfter(rig, wait));
        rig.OnTick = _ => { rig.Gate.TryRead(); rig.Agent.OnVisitor(); };
        Assert.Equal(QuietStep.Yielded, RunAfter(rig, 40));
        rig.OnTick = _ => rig.Gate.TryRead();
        Assert.Equal(QuietStep.NotDue, RunAfter(rig, 39));
        Assert.Equal(QuietStep.Failed, RunAfter(rig, 1));
    }

    [Fact(DisplayName = "AC-18208.1 네 때의 올리기를 끝까지 해도 늘어난 간격이 10분으로 돌아간다")]
    public void SlotClearsTheWait()
    {
        var rig = new Rig { Key = true, ExitAfter = TimeSpan.FromMinutes(1), DoneAfter = TimeSpan.FromMinutes(1) };
        rig.Agent.RunOnce();
        rig.DoneAfter = null;
        foreach (var wait in new[] { 10, 20, 40 }) Assert.Equal(QuietStep.Failed, RunAfter(rig, wait));
        rig.DoneAfter = TimeSpan.FromMinutes(1);
        rig.Now = Noon.Date.AddHours(18);
        Assert.Equal(QuietStep.Finished, rig.Agent.RunOnce());
        Assert.Equal(new[] { false, true, true, true, false }, rig.Today);
        rig.Elapsed += TimeSpan.FromMinutes(10);
        Assert.Equal(QuietStep.Finished, rig.Agent.RunOnce());
        Assert.True(rig.Today.Last());
    }

    /// <summary>저녁 때가 끼지 않게 시각은 붙들어 두고 지난 시간만 흘린 뒤 한 번.</summary>
    private static QuietStep RunAfter(Rig rig, int minutes)
    {
        rig.Now = Noon;
        rig.Elapsed += TimeSpan.FromMinutes(minutes);
        return rig.Agent.RunOnce();
    }

    [Fact(DisplayName = "AC-18206.8 한도를 넘기거나 · 열쇠를 안 받거나 · 브라우저가 먼저 꺼져 끝나도 남은 비트 읽기를 끊은 뒤 새 연결을 받는다. 끝까지 한 것은 끊지 않는다")]
    public void FailureStopsTheRead()
    {
        foreach (var rig in new[]
        {
            new Rig { ExitAfter = null, DoneAfter = null },
            new Rig { OnTick = null, ExitAfter = null, DoneAfter = null },
            new Rig { DoneAfter = null },
        })
        {
            var peersWhenDropped = -1;
            rig.OnDrop = () => peersWhenDropped = rig.Peers.Count(peer => peer == null);
            Assert.Equal(QuietStep.Failed, rig.Agent.RunOnce());
            Assert.Equal(1, rig.Dropped);
            Assert.Equal(0, peersWhenDropped);
            rig.AssertClosed();
        }
        var done = new Rig();
        Assert.Equal(QuietStep.Finished, done.Agent.RunOnce());
        Assert.Equal(0, done.Dropped);
    }

    [Fact(DisplayName = "AC-18206.7 도는 동안만 읽기 문이 열려 있고(새 판 바꾸기가 이것을 보고 미룸), 겹쳐 부르면 바로 돌아오며, 부품이 던져도 창구로 새지 않는다")]
    public void RunningFlag()
    {
        var rig = new Rig();
        var seen = new List<(bool Running, QuietStep Step)>();
        rig.OnTick = _ =>
        {
            rig.Gate.TryRead();
            if (seen.Count > 0) return;
            var step = QuietStep.NotDue;
            var thread = new Thread(() => step = rig.Agent.RunOnce());
            thread.Start();
            thread.Join();
            seen.Add((rig.Gate.IsOpen, step));
        };
        Assert.False(rig.Gate.IsOpen);
        Assert.Equal(QuietStep.Finished, rig.Agent.RunOnce());
        Assert.Equal(new[] { (true, QuietStep.Running) }, seen);

        var broken = new Rig { OnTick = _ => throw new InvalidOperationException("가짜") };
        Assert.Equal(QuietStep.Failed, broken.Agent.RunOnce());
        Assert.Equal(new[] { QuietErrors.Failed }, broken.Log);
        broken.AssertClosed();
    }
}
