using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Net;
using System.Net.Sockets;
using System.Text.Json;
using System.Threading;
using Precheck.Core.Input;
using Precheck.Core.Protocol;
using Precheck.Windows.Serve;
using Xunit;

namespace Precheck.Windows.Tests.Serve;

/// <summary>
/// 바로 잇기 창구 서버(helper-direct design.md 4.2, AC-10801.1·.4·.5·AC-10803.1): 이 PC 안 127.0.0.1의 빈 번호에 실제로 열고
/// 실제 소켓으로 붙는다. 같은 사용자 검사는 진짜 LoopbackPeer(이 프로세스 = 같은 사용자)이거나, 거절을 보려고 끼운 가짜다.
/// 비트·확장·브라우저는 쓰지 않는다. 명령 처리기는 hello(창구 모양) 또는 시험이 끼운 가짜다.
/// </summary>
public sealed class DirectServerTests : IDisposable
{
    private static readonly CommandTable Table = CommandTable.LoadEmbedded();

    private readonly ConcurrentQueue<(string? Cmd, string? Code)> log = new ConcurrentQueue<(string? Cmd, string? Code)>();
    private readonly ConcurrentQueue<HostSignal> signals = new ConcurrentQueue<HostSignal>();
    private readonly List<DirectServer> servers = new List<DirectServer>();
    private int dispatchers;
    private int crashes;

    public void Dispose()
    {
        foreach (var server in servers) server.Dispose();
    }

    private void Log(string? cmd, string? code) => log.Enqueue((cmd, code));

    private bool Logged(string code)
    {
        foreach (var line in log)
        {
            if (line.Code == code) return true;
        }
        return false;
    }

    private Dispatcher HelloDispatcher(HostSignal signal)
    {
        Interlocked.Increment(ref dispatchers);
        signals.Enqueue(signal);
        var dispatcher = new Dispatcher(Table, Log);
        Hello.Register(dispatcher, Table, HelloMode.Direct);
        return dispatcher;
    }

    private DirectServer Server(int port, Func<HostSignal, Dispatcher>? factory = null, Func<TcpClient, bool>? sameUser = null,
        TimeSpan? handshakeTimeout = null, TimeSpan? retryDelay = null)
    {
        var server = new DirectServer(Table, factory ?? HelloDispatcher, Log, () => Interlocked.Increment(ref crashes),
            port: port, sameUser: sameUser, handshakeTimeout: handshakeTimeout, retryDelay: retryDelay);
        servers.Add(server);
        return server;
    }

    private static JsonElement Json(string text) => JsonDocument.Parse(text).RootElement.Clone();

    private static void AssertHello(WsClient client, string id = "h-1")
    {
        client.SendText(WsClient.Envelope(Table, "hello", id));
        var reply = Json(client.ReadText() ?? throw new InvalidOperationException("hello 답이 없다"));
        Assert.Equal("result", reply.GetProperty("type").GetString());
        Assert.Equal(id, reply.GetProperty("id").GetString());
        Assert.Equal("direct", reply.GetProperty("data").GetProperty("link").GetString());
    }

    [Fact(DisplayName = "AC-10801.1 창구는 127.0.0.1의 그 번호에서만 듣는다: 끝점은 127.0.0.1, 127.0.0.2·::1로는 붙지 않는다")]
    public void LoopbackOnly()
    {
        var port = Ports.Free();
        var server = Server(port);
        server.Start();

        Assert.True(server.IsListening);
        Assert.Equal(new IPEndPoint(IPAddress.Loopback, port), server.Endpoint);
        Assert.Equal(Table.DirectPort, new DirectServer(Table, HelloDispatcher).Port);

        using (var other = new TcpClient(AddressFamily.InterNetwork))
        {
            Assert.ThrowsAny<SocketException>(() => other.Connect(IPAddress.Parse("127.0.0.2"), port));
        }
        if (Socket.OSSupportsIPv6)
        {
            using var six = new TcpClient(AddressFamily.InterNetworkV6);
            Assert.ThrowsAny<SocketException>(() => six.Connect(IPAddress.IPv6Loopback, port));
        }
        foreach (var address in Dns.GetHostAddresses(Dns.GetHostName()))
        {
            if (address.AddressFamily != AddressFamily.InterNetwork || IPAddress.IsLoopback(address)) continue;
            using var lan = new TcpClient(AddressFamily.InterNetwork);
            Assert.ThrowsAny<SocketException>(() => lan.Connect(address, port));
        }
    }

    [Fact(DisplayName = "AC-10801.1 창구 번호는 혼자 쓴다(ExclusiveAddressUse): 연 동안 다른 소켓이 127.0.0.1의 그 번호를 잡지 못하고(주소 다시 쓰기로도), 남이 0.0.0.0으로 들어도 127.0.0.1 연결은 창구로 온다")]
    public void PortIsExclusive()
    {
        var port = Ports.Free();
        var server = Server(port);
        server.Start();

        var same = new TcpListener(IPAddress.Loopback, port);
        Assert.ThrowsAny<SocketException>(() => same.Start());
        var reuse = new TcpListener(IPAddress.Loopback, port);
        reuse.Server.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, true);
        Assert.ThrowsAny<SocketException>(() => reuse.Start());

        // 윈도는 0.0.0.0의 같은 번호를 남에게 열어 주지만, 127.0.0.1로 오는 연결은 더 좁게 묶인 창구가 받는다
        var any = new TcpListener(IPAddress.Any, port);
        try
        {
            any.Start();
        }
        catch (SocketException)
        {
            any = null;
        }
        try
        {
            var (client, head) = WsClient.Open(port, Table);
            using (client)
            {
                Assert.StartsWith("HTTP/1.1 101 ", head);
                AssertHello(client);
            }
            if (any != null) Assert.False(any.Pending());
        }
        finally
        {
            any?.Stop();
        }
    }

    [Fact(DisplayName = "AC-10801.1 AC-10801.4 AC-10801.6 실제 루프백 연결: 같은 사용자(이 프로세스)·맞는 Origin·Host면 hello를 주고받는다(창구 모양 link:'direct')")]
    public void HelloRoundTrip()
    {
        var port = Ports.Free();
        var server = Server(port);
        server.Start();

        var (client, head) = WsClient.Open(port, Table);
        using (client)
        {
            Assert.StartsWith("HTTP/1.1 101 ", head);
            AssertHello(client);
            AssertHello(client, "h-2");
            Assert.True(server.HasActiveSession);
        }
        Assert.True(Wait.For(() => !server.HasActiveSession));
    }

    [Fact(DisplayName = "AC-10801.1 옛 주소 Origin(oldOrigin)도 받는다")]
    public void OldOriginAccepted()
    {
        var port = Ports.Free();
        Server(port).Start();

        var (client, head) = WsClient.Open(port, Table, origin: Table.OldOrigin);
        using (client)
        {
            Assert.StartsWith("HTTP/1.1 101 ", head);
            AssertHello(client);
        }
    }

    [Fact(DisplayName = "AC-10801.2 AC-10801.1 Origin이 틀리면 403으로 닫고 명령을 하나도 받지 않는다(세션 자리도 잡지 않는다)")]
    public void WrongOriginForbidden()
    {
        var port = Ports.Free();
        var server = Server(port);
        server.Start();

        var (client, head) = WsClient.Open(port, Table, origin: "https://evil.example");
        using (client)
        {
            Assert.StartsWith("HTTP/1.1 403 ", head);
            Assert.True(client.ServerClosed());
        }
        Assert.False(server.HasActiveSession);

        // 뒤에 오는 바른 연결은 바쁨 없이 붙는다
        var (good, okHead) = WsClient.Open(port, Table);
        using (good)
        {
            Assert.StartsWith("HTTP/1.1 101 ", okHead);
            AssertHello(good);
        }
    }

    [Fact(DisplayName = "AC-10801.3 AC-10801.1 Host가 시험 번호(실제로 붙은 번호)여도 표의 127.0.0.1:47613이 아니면 403")]
    public void HostMustBeTableHost()
    {
        var port = Ports.Free();
        Server(port).Start();

        var (client, head) = WsClient.Open(port, Table, host: "127.0.0.1:" + port);
        using (client) Assert.StartsWith("HTTP/1.1 403 ", head);
    }

    [Fact(DisplayName = "AC-10801.4 같은 사용자 검사가 거절하면 손잡기 답 없이 닫고 처리기도 만들지 않는다, 기록은 E-DIRECT-USER")]
    public void OtherUserClosed()
    {
        var port = Ports.Free();
        var seen = 0;
        var server = Server(port, sameUser: _ => { Interlocked.Increment(ref seen); return false; });
        server.Start();

        var (client, head) = WsClient.Open(port, Table);
        using (client)
        {
            Assert.Equal("", head);
        }
        Assert.Equal(1, Volatile.Read(ref seen));
        Assert.Equal(0, Volatile.Read(ref dispatchers));
        Assert.True(Wait.For(() => Logged(ServeErrors.OtherUser)));
        Assert.False(server.HasActiveSession);
    }

    [Fact(DisplayName = "AC-10801.4 같은 사용자 검사가 던져도 거절로 본다(닫힌 쪽이 안전)")]
    public void SameUserThrowingRejects()
    {
        var port = Ports.Free();
        Server(port, sameUser: _ => throw new InvalidOperationException("가짜")).Start();

        var (client, head) = WsClient.Open(port, Table);
        using (client) Assert.Equal("", head);
        Assert.Equal(0, Volatile.Read(ref dispatchers));
    }

    [Fact(DisplayName = "AC-10801.5 붙은 연결이 있으면 두 번째는 {v,id:'',type:'error',code:'E-BRIDGE-BUSY'}와 1013 닫기를 받고, 첫째가 끝나면 다시 붙는다")]
    public void SecondConnectionBusy()
    {
        var port = Ports.Free();
        var server = Server(port);
        server.Start();

        var (first, head1) = WsClient.Open(port, Table);
        Assert.StartsWith("HTTP/1.1 101 ", head1);
        AssertHello(first);

        var (second, head2) = WsClient.Open(port, Table);
        using (second)
        {
            Assert.StartsWith("HTTP/1.1 101 ", head2);
            var error = Json(second.ReadText() ?? throw new InvalidOperationException("바쁨 오류가 없다"));
            Assert.Equal("error", error.GetProperty("type").GetString());
            Assert.Equal("", error.GetProperty("id").GetString());
            Assert.Equal("E-BRIDGE-BUSY", error.GetProperty("code").GetString());
            var close = second.ReadFrame();
            Assert.NotNull(close);
            Assert.Equal(0x8, close!.Opcode);
            Assert.Equal((ushort)1013, close.CloseCode);
        }
        AssertHello(first, "h-again");

        first.Dispose();
        Assert.True(Wait.For(() => !server.HasActiveSession));

        var (third, head3) = WsClient.Open(port, Table);
        using (third)
        {
            Assert.StartsWith("HTTP/1.1 101 ", head3);
            AssertHello(third);
        }
    }

    [Fact(DisplayName = "AC-10801.1 손잡기를 정해 둔 시간 안에 끝내지 않으면 닫고, 손잡기를 지난 연결은 오래 쉬어도 닫지 않는다")]
    public void HandshakeTimeoutOnlyBeforeUpgrade()
    {
        var port = Ports.Free();
        Server(port, handshakeTimeout: TimeSpan.FromMilliseconds(300)).Start();

        using (var silent = new WsClient(port))
        {
            Assert.True(silent.ServerClosed());
        }

        var (client, head) = WsClient.Open(port, Table);
        using (client)
        {
            Assert.StartsWith("HTTP/1.1 101 ", head);
            Thread.Sleep(900);
            AssertHello(client);
        }
    }

    [Fact(DisplayName = "AC-10801.1 번호를 다른 프로그램이 쓰면 E-DIRECT-PORT를 남기고 다시 잡아 보다가, 비면 연다")]
    public void PortTakenRetries()
    {
        var port = Ports.Free();
        var blocker = new TcpListener(IPAddress.Loopback, port) { ExclusiveAddressUse = true };
        blocker.Start();
        var server = Server(port, retryDelay: TimeSpan.FromMilliseconds(100));
        try
        {
            server.Start();
            Assert.False(server.IsListening);
            Assert.True(Wait.For(() => Logged(ServeErrors.Port)));
        }
        finally
        {
            blocker.Stop();
        }

        Assert.True(Wait.For(() => server.IsListening));
        var (client, head) = WsClient.Open(port, Table);
        using (client)
        {
            Assert.StartsWith("HTTP/1.1 101 ", head);
            AssertHello(client);
        }
    }

    [Fact(DisplayName = "AC-10801.5 (새 판 바꾸기 자리) Stop하면 새 연결을 받지 않고 붙은 세션은 그대로, Start하면 다시 받는다")]
    public void StopAndRestart()
    {
        var port = Ports.Free();
        var server = Server(port);
        server.Start();

        var (first, head) = WsClient.Open(port, Table);
        using (first)
        {
            Assert.StartsWith("HTTP/1.1 101 ", head);
            server.Stop();
            Assert.False(server.IsListening);
            Assert.Null(server.Endpoint);
            using (var refused = new TcpClient(AddressFamily.InterNetwork))
            {
                Assert.ThrowsAny<SocketException>(() => refused.Connect(IPAddress.Loopback, port));
            }
            Assert.True(server.HasActiveSession);
            AssertHello(first);
        }
        Assert.True(Wait.For(() => !server.HasActiveSession));

        server.Start();
        Assert.True(server.IsListening);
        var (again, againHead) = WsClient.Open(port, Table);
        using (again)
        {
            Assert.StartsWith("HTTP/1.1 101 ", againHead);
            AssertHello(again);
        }
    }

    /// <summary>bit.input처럼: 끊긴 연결의 답(ReplyGoneException)은 버리고 일을 이어 간다(AC-10803.1)</summary>
    private static void KeepSending(IReplySink sink, byte[] reply)
    {
        try
        {
            sink.Send(reply);
        }
        catch (ReplyGoneException)
        {
        }
    }

    [Fact(DisplayName = "AC-10801.8 bit.input이 아닌 명령이 도는 중 연결이 끊기면 그 명령은 다음 답에서 멈추고 자리를 놓아 새 연결이 곧바로 hello를 받는다(바쁨 아님, 다시 켜기 없음)")]
    public void LossStopsOtherCommandsAndFreesTheSeat()
    {
        var port = Ports.Free();
        var stopped = new ManualResetEventSlim(false);
        var slow = 1;

        Dispatcher Factory(HostSignal signal)
        {
            var dispatcher = new Dispatcher(Table, Log);
            dispatcher.Register(Hello.Name, (request, sink) =>
            {
                if (Interlocked.Exchange(ref slow, 0) == 0)
                {
                    sink.Send(Envelope.Result(request.Id, new { link = "direct" }));
                    return;
                }
                try
                {
                    for (var i = 0; i < 1000; i++)
                    {
                        sink.Send(Envelope.Progress(request.Id, i % 500, 500));
                        Thread.Sleep(20);
                    }
                }
                finally
                {
                    stopped.Set();
                }
            });
            return dispatcher;
        }

        var server = Server(port, Factory);
        server.Start();

        var (first, head) = WsClient.Open(port, Table);
        Assert.StartsWith("HTTP/1.1 101 ", head);
        first.SendText(WsClient.Envelope(Table, "hello", "slow-1"));
        Assert.NotNull(first.ReadText());
        first.Abort();

        Assert.True(stopped.Wait(10_000), "끊긴 뒤에도 명령이 멈추지 않았다");
        Assert.True(Wait.For(() => !server.HasActiveSession));

        var (second, head2) = WsClient.Open(port, Table);
        using (second)
        {
            Assert.StartsWith("HTTP/1.1 101 ", head2);
            AssertHello(second, "after");
        }
        Assert.Equal(0, Volatile.Read(ref crashes));
    }

    [Fact(DisplayName = "AC-10803.1 처리기가 도는 중 연결이 끊기면 처리기는 (bit.input처럼 끊긴 답을 버리면) 끝까지 돌고(답은 버림) 그 연결 신호에 끊김이 남되 30분 전에는 닫힘이 아니다, 끝날 때까지 새 연결은 바쁨")]
    public void LossDuringCommandKeepsHandlerRunning()
    {
        var port = Ports.Free();
        var lost = new ManualResetEventSlim(false);
        var release = new ManualResetEventSlim(false);
        var finished = new ManualResetEventSlim(false);
        var slow = 1;
        HostSignal? seen = null;
        var sendsAfterLoss = 0;

        Dispatcher Factory(HostSignal signal)
        {
            var dispatcher = new Dispatcher(Table, Log);
            dispatcher.Register(Hello.Name, (request, sink) =>
            {
                if (Interlocked.Exchange(ref slow, 0) == 0)
                {
                    sink.Send(Envelope.Result(request.Id, new { link = "direct" }));
                    return;
                }
                seen = signal;
                for (var i = 0; i < 500 && !signal.ConnectionLost; i++)
                {
                    KeepSending(sink, Envelope.Progress(request.Id, i, 500));
                    Thread.Sleep(20);
                }
                if (signal.ConnectionLost) lost.Set();
                release.Wait(15_000);
                for (var i = 0; i < 5; i++)
                {
                    KeepSending(sink, Envelope.Progress(request.Id, i, 5));
                    sendsAfterLoss++;
                }
                KeepSending(sink, Envelope.Result(request.Id, new { link = "direct" }));
                finished.Set();
            });
            return dispatcher;
        }

        var server = Server(port, Factory);
        server.Start();

        var (first, head) = WsClient.Open(port, Table);
        Assert.StartsWith("HTTP/1.1 101 ", head);
        first.SendText(WsClient.Envelope(Table, "hello", "slow-1"));
        Assert.NotNull(first.ReadText());
        first.Abort();

        Assert.True(lost.Wait(10_000), "끊김이 신호에 남지 않았다");
        Assert.NotNull(seen);
        Assert.True(seen!.ConnectionLost);
        Assert.False(seen.StdinClosed);
        Assert.True(server.HasActiveSession);

        var (second, head2) = WsClient.Open(port, Table);
        using (second)
        {
            Assert.StartsWith("HTTP/1.1 101 ", head2);
            var error = Json(second.ReadText() ?? throw new InvalidOperationException("바쁨 오류가 없다"));
            Assert.Equal("E-BRIDGE-BUSY", error.GetProperty("code").GetString());
        }

        release.Set();
        Assert.True(finished.Wait(10_000), "처리기가 끝까지 돌지 않았다");
        Assert.Equal(5, sendsAfterLoss);
        Assert.True(Wait.For(() => !server.HasActiveSession));
        Assert.Equal(0, Volatile.Read(ref crashes));

        var (third, head3) = WsClient.Open(port, Table);
        using (third)
        {
            Assert.StartsWith("HTTP/1.1 101 ", head3);
            AssertHello(third, "after");
        }
    }

    [Fact(DisplayName = "AC-10803.1 연결마다 새 신호(30분 기다림)와 새 처리기 묶음을 만든다: 묻지 않기 같은 연결 상태가 다음 페이지로 넘어가지 않는다")]
    public void FreshPartsPerConnection()
    {
        var port = Ports.Free();
        var server = Server(port);
        server.Start();

        // 첫 페이지: 붙었다가 닫는다
        var (first, head1) = WsClient.Open(port, Table);
        using (first)
        {
            Assert.StartsWith("HTTP/1.1 101 ", head1);
            AssertHello(first);
        }
        Assert.True(Wait.For(() => !server.HasActiveSession));

        // 새로 고친 페이지: 붙어 있는 동안 앞 연결의 끊김이 넘어오지 않는다
        var (second, head2) = WsClient.Open(port, Table);
        using (second)
        {
            Assert.StartsWith("HTTP/1.1 101 ", head2);
            AssertHello(second);

            Assert.Equal(2, Volatile.Read(ref dispatchers));
            var all = signals.ToArray();
            Assert.Equal(2, all.Length);
            Assert.NotSame(all[0], all[1]);
            all[0].MarkConnectionLost();
            Assert.True(all[0].ConnectionLost);
            Assert.False(all[0].StdinClosed);
            Assert.False(all[1].ConnectionLost);
            Assert.False(all[1].StdinClosed);
        }
    }

    [Fact(DisplayName = "AC-10802.2 (설계 4.2) 처리기가 뜻밖의 예외로 죽으면 그 연결만 1011로 닫고 죽음을 한 번 알린다")]
    public void CrashReported()
    {
        var port = Ports.Free();
        Dispatcher Factory(HostSignal signal)
        {
            var dispatcher = new Dispatcher(Table, Log);
            dispatcher.Register(Hello.Name, (request, sink) => throw new InvalidOperationException("가짜 버그"));
            return dispatcher;
        }
        var server = Server(port, Factory);
        server.Start();

        var (client, head) = WsClient.Open(port, Table);
        using (client)
        {
            Assert.StartsWith("HTTP/1.1 101 ", head);
            client.SendText(WsClient.Envelope(Table, "hello", "boom"));
            var close = client.ReadFrame();
            Assert.NotNull(close);
            Assert.Equal(0x8, close!.Opcode);
            Assert.Equal((ushort)1011, close.CloseCode);
        }
        Assert.True(Wait.For(() => Volatile.Read(ref crashes) == 1));
        Assert.True(Wait.For(() => !server.HasActiveSession));
    }

    [Fact(DisplayName = "AC-10801.1 처리기 묶음 만들기가 던지면 그 연결만 닫고 창구는 계속 듣는다")]
    public void FactoryFailureClosesOnlyThatConnection()
    {
        var port = Ports.Free();
        var first = 1;
        var server = Server(port, signal =>
        {
            if (Interlocked.Exchange(ref first, 0) == 1) throw new InvalidOperationException("가짜");
            return HelloDispatcher(signal);
        });
        server.Start();

        var (broken, brokenHead) = WsClient.Open(port, Table);
        using (broken) Assert.Equal("", brokenHead);

        var (client, head) = WsClient.Open(port, Table);
        using (client)
        {
            Assert.StartsWith("HTTP/1.1 101 ", head);
            AssertHello(client);
        }
        Assert.True(server.IsListening);
    }

    [Fact(DisplayName = "AC-10801.1 Dispose하면 듣기를 멈추고 다시 Start할 수 없다")]
    public void DisposeStops()
    {
        var port = Ports.Free();
        var server = Server(port);
        server.Start();
        server.Dispose();
        Assert.False(server.IsListening);
        Assert.Throws<ObjectDisposedException>(() => server.Start());
    }
}
