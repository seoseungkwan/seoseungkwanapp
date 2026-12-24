using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Precheck.Core.Bit;
using Precheck.Core.Input;
using Precheck.Core.Protocol;
using Precheck.Core.Update;
using Precheck.Windows.Serve;
using Precheck.Windows.Tests.Serve;
using Precheck.Windows.Tests.Update;
using Precheck.Windows.Update;
using Xunit;

namespace Precheck.Windows.Tests.PhoneAlways;

/// <summary>
/// 창구의 폰 자리(spec phone-always REQ-19703). 127.0.0.1의 빈 번호에 실제 소켓으로 붙고, 누구의 연결인지는 시험이 정한다(진짜 크롬 · 비트 없음).
/// </summary>
public sealed class DirectServerPhoneTests : IDisposable
{
    private static readonly CommandTable Table = CommandTable.LoadEmbedded();

    private readonly object browser = new object();
    private readonly int port = Ports.Free();
    private readonly DirectServer server;
    private readonly ConcurrentQueue<HostSignal> signals = new ConcurrentQueue<HostSignal>();
    private readonly ConcurrentDictionary<int, bool> phonePorts = new ConcurrentDictionary<int, bool>();
    private readonly ManualResetEventSlim finish = new ManualResetEventSlim();
    private volatile bool quietNext;
    private volatile bool peerThrows;
    private int visitors;
    private int crashes;
    private int running;

    public DirectServerPhoneTests()
    {
        server = new DirectServer(Table, NewDispatcher, null, () => Interlocked.Increment(ref crashes), port: port)
        {
            QuietPeer = _ => quietNext,
            PhonePeer = client => peerThrows
                ? throw new InvalidOperationException("가짜")
                : IsPhone(client) ? browser : null,
        };
        server.VisitorCame += () => Interlocked.Increment(ref visitors);
        server.Start();
    }

    public void Dispose()
    {
        finish.Set();
        server.Dispose();
    }

    private Dispatcher NewDispatcher(HostSignal signal)
    {
        signals.Enqueue(signal);
        var dispatcher = new Dispatcher(Table, null);
        Hello.Register(dispatcher, Table, HelloMode.Direct);
        // 오래 도는 명령 하나(시험이 풀어 줄 때까지)
        dispatcher.Register("bit.check", (request, sink) =>
        {
            Interlocked.Increment(ref running);
            finish.Wait(20_000);
            Interlocked.Decrement(ref running);
            sink.Send(Envelope.Result(request.Id, new { read = true }));
        });
        return dispatcher;
    }

    private WsClient Open(bool phone)
    {
        WsClient client;
        // 창구는 붙자마자 누구인지 묻는다: 붙기와 적기를 한 덩어리로 묶어, 적기 전에 물으면 기다리게 한다
        lock (phonePorts)
        {
            client = new WsClient(port);
            if (phone) phonePorts[((System.Net.IPEndPoint)client.Tcp.Client.LocalEndPoint).Port] = true;
        }
        client.SendHead(Table.Origin, WsClient.HostOf(Table));
        Assert.StartsWith("HTTP/1.1 101 ", client.ReadHead());
        return client;
    }

    private bool IsPhone(System.Net.Sockets.TcpClient client)
    {
        lock (phonePorts) return phonePorts.ContainsKey(((System.Net.IPEndPoint)client.Client.RemoteEndPoint).Port);
    }

    private static string? Say(WsClient client, string cmd = "hello")
    {
        client.SendText(WsClient.Envelope(Table, cmd, "h-1"));
        return client.ReadText();
    }

    private HostSignal LastSignal() => signals.ToArray().Last();

    [Fact(DisplayName = "AC-19703.1 AC-19703.2 전용 브라우저의 연결은 사람 자리와 따로 앉는다: 어느 쪽이 먼저 붙어도 둘 다 바쁨 없이 답을 받는다")]
    public void TwoSeats()
    {
        using (var phone = Open(phone: true))
        {
            Assert.Contains("\"result\"", Say(phone));
            Assert.Same(browser, LastSignal().PhoneSeat);
            using var person = Open(phone: false);
            Assert.Contains("\"result\"", Say(person));
            Assert.Null(LastSignal().PhoneSeat);
            Assert.Contains("\"result\"", Say(phone));
        }
        Assert.True(Wait.For(() => !server.HasActiveSession && !server.PhoneIsWorking));

        using var first = Open(phone: false);
        Assert.Contains("\"result\"", Say(first));
        using var second = Open(phone: true);
        Assert.Contains("\"result\"", Say(second));
        Assert.Equal(0, Volatile.Read(ref crashes));
    }

    [Fact(DisplayName = "AC-19703.1 다른 프로세스의 연결은 폰 자리에 앉지 못한다: 사람 자리만 청하고 차 있으면 바쁨이다. 누구 것인지 알 수 없어도(예외) 사람으로 본다")]
    public void OthersNeverGetThePhoneSeat()
    {
        using var person = Open(phone: false);
        Assert.Contains("\"result\"", Say(person));
        using (var other = Open(phone: false)) Assert.Contains("E-BRIDGE-BUSY", other.ReadText());

        peerThrows = true;
        using (var unknown = Open(phone: true)) Assert.Contains("E-BRIDGE-BUSY", unknown.ReadText());
        Assert.All(signals, signal => Assert.Null(signal.PhoneSeat));
    }

    [Fact(DisplayName = "AC-19703.3 폰 자리만 앉아 있으면 웹 연결이 없는 것이고, 붙어도 조용한 올리기를 비키게 하지 않는다")]
    public void PhoneIsNotAVisitor()
    {
        using var phone = Open(phone: true);
        Assert.Contains("\"result\"", Say(phone));
        Assert.False(server.HasActiveSession);
        Assert.Equal(0, Volatile.Read(ref visitors));

        quietNext = true;
        using var quiet = Open(phone: false);
        Assert.Contains("\"result\"", Say(quiet));
        Assert.Contains("\"result\"", Say(phone));
        // 사람에게 비키며 조용한 연결을 끊어도 폰 자리는 그대로다
        server.DropQuiet();
        Assert.True(quiet.ServerClosed());
        Assert.Contains("\"result\"", Say(phone));
    }

    [Fact(DisplayName = "AC-19703.3 폰 자리가 명령을 처리하는 동안만 일하는 중이다(연결이 끊겨도 그 명령이 끝날 때까지). 그동안에도 사람 자리는 답을 받는다")]
    public void WorkingOnlyDuringCommands()
    {
        Assert.False(server.PhoneIsWorking);
        var phone = Open(phone: true);
        Assert.Contains("\"result\"", Say(phone));
        Assert.True(Wait.For(() => !server.PhoneIsWorking));

        phone.SendText(WsClient.Envelope(Table, "bit.check", "b-1"));
        Assert.True(Wait.For(() => Volatile.Read(ref running) == 1));
        Assert.True(server.PhoneIsWorking);
        Assert.False(server.HasActiveSession);

        using var person = Open(phone: false);
        Assert.Contains("\"result\"", Say(person));

        phone.Abort();
        Thread.Sleep(200);
        Assert.True(server.PhoneIsWorking);
        finish.Set();
        Assert.True(Wait.For(() => !server.PhoneIsWorking));
        phone.Dispose();
    }

    [Theory(DisplayName = "AC-19601.5 명령을 처리하느라 읽지 않는 동안에도 브라우저가 닫힌 것을 안다: 바로 끊김(FIN · RST)과 닫겠다는 글(close). 다음 명령이 와 있는 것은 끊김이 아니다")]
    [InlineData("abort", false)]
    [InlineData("shutdown", false)]
    [InlineData("close", false)]
    [InlineData("abort", true)]
    [InlineData("shutdown", true)]
    public void PeerGoneWhileWorking(string how, bool waiting)
    {
        using var phone = Open(phone: true);
        Assert.Contains("\"result\"", Say(phone));
        var signal = LastSignal();
        phone.SendText(WsClient.Envelope(Table, "bit.check", "b-1"));
        Assert.True(Wait.For(() => Volatile.Read(ref running) == 1));
        // 이어 주는 쪽 · 카드는 넣는 동안에도 2 · 3초마다 묻는다: 읽지 않은 글이 앞에 있어도 안다
        if (waiting) phone.SendText(WsClient.Envelope(Table, "hello", "h-2"));
        Thread.Sleep(100);
        Assert.False(signal.IsGone);
        Assert.False(signal.ConnectionLost);

        if (how == "abort") phone.Abort();
        else if (how == "shutdown") phone.Tcp.Client.Shutdown(SocketShutdown.Send);
        else phone.Tcp.GetStream().Write(new byte[] { 0x88, 0x80, 1, 2, 3, 4 }, 0, 6);
        Assert.True(Wait.For(() => signal.IsGone));
        // 넣기는 지금처럼 30분 이어 간다: 닫힘으로 보지 않는다
        Assert.False(signal.StdinClosed);
    }

    [Fact(DisplayName = "AC-19601.5 명령을 처리하는 동안 다음 명령이 와 기다리는 것은 끊김이 아니다")]
    public void WaitingCommandIsNotGone()
    {
        using var phone = Open(phone: true);
        Assert.Contains("\"result\"", Say(phone));
        var signal = LastSignal();
        phone.SendText(WsClient.Envelope(Table, "bit.check", "b-1"));
        Assert.True(Wait.For(() => Volatile.Read(ref running) == 1));
        phone.SendText(WsClient.Envelope(Table, "hello", "h-2"));
        Thread.Sleep(200);
        Assert.False(signal.IsGone);
    }

    [Fact(DisplayName = "AC-19703.1 이어 주는 쪽이 다시 열리면 앞 폰 연결의 자리가 풀리기를 5초까지 기다렸다 앉고, 안 풀리면 바쁨이다")]
    public void PhoneReconnectWaits()
    {
        var first = Open(phone: true);
        Assert.Contains("\"result\"", Say(first));
        using (var second = Open(phone: true))
        {
            second.SendText(WsClient.Envelope(Table, "hello", "h-1"));
            Thread.Sleep(300);
            first.Dispose();
            Assert.Contains("\"result\"", second.ReadText());

            var watch = Stopwatch.StartNew();
            using var third = Open(phone: true);
            Assert.Contains("E-BRIDGE-BUSY", third.ReadText());
            Assert.True(watch.Elapsed >= TimeSpan.FromSeconds(4), watch.Elapsed.ToString());
        }
    }
}

/// <summary>AC-19703.4 비트 DLL 차례(VendorTurn). 비트 DLL 대신 가짜 일로 본다.</summary>
public class VendorTurnTests
{
    private static readonly TimeSpan Long = TimeSpan.FromSeconds(20);

    [Fact(DisplayName = "AC-19703.4 두 자리가 같은 때 비트 DLL을 읽으면 한 번에 하나만 돌고, 뒤의 것은 실패가 아니라 차례를 기다린다")]
    public void OneAtATime()
    {
        var turn = new VendorTurn();
        var inside = 0;
        var most = 0;
        var gate = new object();
        int Work()
        {
            lock (gate) most = Math.Max(most, ++inside);
            Thread.Sleep(60);
            lock (gate) inside--;
            return 1;
        }
        var results = new ConcurrentBag<int>();
        var all = Enumerable.Range(0, 6).Select(i => Task.Run(() => results.Add(i % 2 == 0 ? turn.Read(Work, Long) : turn.Hold(Work, Long)))).ToArray();
        Assert.True(Wait.For(() => all.All(task => task.IsCompleted), 60_000));
        Assert.Equal(6, results.Sum());
        Assert.Equal(1, most);
    }

    [Fact(DisplayName = "AC-19703.4 시간을 넘긴 읽기는 화면이 진짜 끝날 때까지 차례를 쥔다: 다음 읽기와 겹치지 않는다. 끝내 안 끝나면 차례만 넘긴다")]
    public void TimedOutReadKeepsItsTurn()
    {
        var turn = new VendorTurn(stuckAfter: TimeSpan.FromSeconds(30));
        using var release = new ManualResetEventSlim();
        Assert.Equal(BitErrors.ReadFailed, Assert.Throws<BitException>(() => turn.Read(() => { release.Wait(20_000); return 1; }, TimeSpan.FromMilliseconds(100))).Code);
        // 앞 화면이 아직 돌고 있다: 차례를 못 받으면 돌리지 않고 읽기 실패다
        var ran = false;
        Assert.Equal(BitErrors.ReadFailed, Assert.Throws<BitException>(() => turn.Read(() => { ran = true; return 1; }, TimeSpan.FromMilliseconds(100))).Code);
        Assert.False(ran);
        release.Set();
        Assert.Equal(2, turn.Read(() => 2, Long));

        var stuck = new VendorTurn(stuckAfter: TimeSpan.FromMilliseconds(200));
        using var never = new ManualResetEventSlim();
        Assert.Throws<BitException>(() => stuck.Read(() => { never.Wait(20_000); return 1; }, TimeSpan.FromMilliseconds(50)));
        Assert.Equal(3, stuck.Read(() => 3, Long));
        // 늦게 끝난 앞 화면이 남의 차례를 풀지 않는다
        var held = 0;
        var holding = Task.Run(() => held = stuck.Hold(() => { never.Set(); Thread.Sleep(400); return 4; }, Long));
        Assert.True(never.Wait(20_000));
        Thread.Sleep(100);
        Assert.Throws<BitException>(() => stuck.Hold(() => 5, TimeSpan.FromMilliseconds(50)));
        Assert.True(Wait.For(() => holding.IsCompleted, 20_000));
        Assert.Equal(4, held);
    }

    [Fact(DisplayName = "AC-19703.4 비트 DLL에서 접속 글자를 읽는 짧은 일도 같은 차례다: 다른 자리의 통계 화면이 도는 동안 나란히 부르지 않고, 앞서 읽어 둔 것을 쓴다")]
    public void ConnectionReadTakesTheSameTurn()
    {
        var turn = new VendorTurn();
        var kept = new VendorKept(turn, TimeSpan.FromMilliseconds(300));
        var reads = 0;
        string Read() => "값" + ++reads;
        Assert.Equal("값1", kept.Read("A", Read));
        // 차례가 비어 있으면 늘 새로 읽는다: 비트의 접속 설정이 바뀌면 다음 읽기부터 따라간다
        Assert.Equal("값2", kept.Read("A", Read));

        using var inside = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        var screen = Task.Run(() => turn.Read(() => { inside.Set(); release.Wait(20_000); return 1; }, Long));
        Assert.True(inside.Wait(20_000));
        var watch = Stopwatch.StartNew();
        Assert.Equal("값2", kept.Read("A", Read));
        Assert.True(watch.ElapsedMilliseconds < 250, watch.ElapsedMilliseconds.ToString());
        // 읽어 둔 것이 없으면 차례를 기다리고, 한도를 넘기면 나란히 부르지 않고 실패다
        Assert.Equal(BitErrors.ReadFailed, Assert.Throws<BitException>(() => kept.Read("B", Read)).Code);
        Assert.Equal(2, reads);
        release.Set();
        Assert.True(Wait.For(() => screen.IsCompleted, 20_000));
        Assert.Equal("값3", kept.Read("B", Read));
        // 읽기에 실패하면 옛것을 쓰지 않고 그 실패를 알린다. 차례는 놓는다
        Assert.Throws<BitException>(() => kept.Read("A", () => throw new BitException(BitErrors.DbFailed)));
        Assert.Equal("값4", kept.Read("A", Read));
    }

    [Fact(DisplayName = "AC-19703.4 폰을 이어 주는 쪽이 띄운 비트 로그인 창은 한도가 지나면 [취소]처럼 닫혀 차례를 놓는다: 아무도 없는 PC에 남아 사람의 읽기를 막지 않는다")]
    public void UnattendedLoginCloses()
    {
        Assert.True(VendorLogin.PhoneLimit < StatsScreens.ReadTimeout);
        System.Windows.Forms.DialogResult? answer = null;
        var thread = new Thread(() => answer = VendorLogin.Limited(() =>
        {
            using var form = new System.Windows.Forms.Form { ShowInTaskbar = false, Opacity = 0, StartPosition = System.Windows.Forms.FormStartPosition.Manual, Location = new System.Drawing.Point(-2000, -2000) };
            return form.ShowDialog();
        }, TimeSpan.FromMilliseconds(500)));
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        Assert.True(thread.Join(30_000));
        Assert.Equal(System.Windows.Forms.DialogResult.Cancel, answer);
        // 사람 연결은 한도가 없다(지금 그대로)
        Assert.Equal(7, VendorLogin.Limited(() => 7, null));
    }

    [Fact(DisplayName = "AC-19703.4 안에서 난 오류는 번호 그대로이고, 실패해도 차례를 놓는다")]
    public void FailureReleases()
    {
        var turn = new VendorTurn();
        Assert.Equal(BitErrors.ExportFailed, Assert.Throws<BitException>(() => turn.Read<int>(() => throw new InvalidOperationException("가상환자01"), Long)).Code);
        Assert.Equal(BitErrors.NotFound, Assert.Throws<BitException>(() => turn.Hold<int>(() => throw new BitException(BitErrors.NotFound), Long)).Code);
        Assert.Equal(1, turn.Read(() => 1, Long));
    }
}

/// <summary>AC-19703.5 새 판으로 바뀔 때 · 죽어서 다시 켤 때 전용 브라우저를 닫고 켜는 차례. 가짜 설치 폴더 · 가짜 켜기만 쓴다.</summary>
public sealed class PhoneHostUpdateTests : IDisposable
{
    private readonly TempRoot temp = new TempRoot();
    private readonly List<string> calls = new List<string>();

    public PhoneHostUpdateTests()
    {
        temp.SeedOldInstall();
    }

    public void Dispose() => temp.Dispose();

    private sealed class DoneProcess : IUpdateProcess
    {
        public bool HasExited => false;
        public void Kill() { }
        public bool WaitForExit(TimeSpan timeout) => true;
        public void Dispose() { }
    }

    private sealed class Releaser : IDisposable
    {
        public void Dispose() { }
    }

    private UpdateApplyParts Parts(bool ready)
    {
        return new UpdateApplyParts
        {
            HasActiveSession = () => false,
            TryWorkLock = () => new Releaser(),
            PauseHost = () => { calls.Add("pause"); return true; },
            ResumeHost = () => calls.Add("resume"),
            StopListening = () => calls.Add("stop"),
            StartListening = () => calls.Add("start"),
            ReleaseServeLock = () => calls.Add("release-serve"),
            ReacquireServeLock = () => { calls.Add("reacquire-serve"); return true; },
            Launch = info =>
            {
                calls.Add("launch");
                var args = info.Arguments.Split(' ');
                if (ready) ReadySignal.Set(args[Array.IndexOf(args, "--ready") + 1]);
                return new DoneProcess();
            },
            ReadyTimeout = TimeSpan.FromMilliseconds(300),
        };
    }

    private ApplyOutcome Apply(UpdateApplyParts parts) => new UpdateApplier(temp.Install, new UpdateFiles(), parts).Apply("0.18.2", "0.19.0", new[]
    {
        new PackageFile("PrecheckHelper.exe", Encoding.UTF8.GetBytes("new exe")),
        new PackageFile("Precheck.Core.dll", Encoding.UTF8.GetBytes("new core")),
    });

    [Fact(DisplayName = "AC-19703.5 새 판으로 바뀔 때는 하나만 잠금을 놓기 앞에 전용 브라우저를 닫고, 새 도우미가 준비되면 옛 도우미는 다시 켜지 않는다")]
    public void PausesBeforeSwap()
    {
        Assert.Equal(ApplyOutcome.Ready, Apply(Parts(ready: true)));
        Assert.Equal(new[] { "pause", "stop", "release-serve", "launch" }, calls);
    }

    [Fact(DisplayName = "AC-19703.5 새 도우미가 준비되지 않아 되돌리면 창구를 다시 연 뒤 전용 브라우저도 다시 켠다")]
    public void ResumesAfterRollback()
    {
        Assert.Equal(ApplyOutcome.RolledBack, Apply(Parts(ready: false)));
        Assert.Equal(new[] { "pause", "stop", "release-serve", "launch", "reacquire-serve", "start", "resume" }, calls);
    }

    [Fact(DisplayName = "AC-19703.5 되돌린 뒤 하나만 잠금을 다시 잡지 못하면(다른 도우미가 맡음) 전용 브라우저를 켜지 않는다")]
    public void LostDoesNotResume()
    {
        var parts = Parts(ready: false);
        parts.ReacquireServeLock = () => false;
        Assert.Equal(ApplyOutcome.Lost, Apply(parts));
        Assert.DoesNotContain("resume", calls);
    }

    [Fact(DisplayName = "AC-19703.3 폰 자리가 일하는 중이라 닫지 못하면 창구도 파일도 그대로 Busy이고, 창구를 닫는 사이 웹이 붙었으면 전용 브라우저를 다시 켠다")]
    public void BusyPaths()
    {
        var before = TempRoot.Snapshot(temp.Root);
        var parts = Parts(ready: true);
        parts.PauseHost = () => { calls.Add("pause"); return false; };
        Assert.Equal(ApplyOutcome.Busy, Apply(parts));
        Assert.Equal(new[] { "pause" }, calls);
        Assert.Equal(before, TempRoot.Snapshot(temp.Root));

        calls.Clear();
        parts = Parts(ready: true);
        var asked = 0;
        parts.HasActiveSession = () => ++asked > 1;
        Assert.Equal(ApplyOutcome.Busy, Apply(parts));
        Assert.Equal(new[] { "pause", "stop", "start", "resume" }, calls);
        Assert.Equal(before, TempRoot.Snapshot(temp.Root));
    }

    [Fact(DisplayName = "AC-19703.5 부품을 주지 않은 쪽(다른 도우미)은 지금 그대로 바꾼다")]
    public void DefaultsDoNothing()
    {
        var parts = new UpdateApplyParts();
        Assert.True(parts.PauseHost());
        parts.ResumeHost();
    }

    [Fact(DisplayName = "AC-19703.5 창구가 죽어 새 도우미를 켤 때는 창구를 닫고 → 전용 브라우저를 닫고 → 하나만 잠금을 놓은 뒤에 켠다: 두 도우미가 같은 자리를 함께 켜지 않는다")]
    public void CrashStopsHostBeforeReplacement()
    {
        Action? crash = null;
        DirectServer? server = null;
        void Add(string call) { lock (calls) calls.Add(call); }
        var run = Task.Run(() => ServeRun.Run(new ServeRunParts
        {
            AcquireLock = () => new Held(() => Add("release")),
            StartServer = crashed =>
            {
                crash = crashed;
                server = new DirectServer(CommandTable.LoadEmbedded(), _ => new Dispatcher(CommandTable.LoadEmbedded()), port: Ports.Free());
                server.Start();
                return server;
            },
            Stopping = () => Add("stopping:" + (server!.IsListening ? "listening" : "closed")),
            TakeRestart = () => true,
            StartReplacement = () => { Add("replace"); return true; },
        }));
        Assert.True(Wait.For(() => crash != null));
        crash!();
        Assert.True(Wait.For(() => run.IsCompleted, 10_000));
        Assert.Equal(new[] { "stopping:closed", "release", "replace" }, calls);
    }

    private sealed class Held : IDisposable
    {
        private readonly Action released;
        public Held(Action released) { this.released = released; }
        public void Dispose() => released();
    }
}
