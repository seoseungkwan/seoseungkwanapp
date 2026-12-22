using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Net.Sockets;
using System.Threading;
using Precheck.Core.Bit;
using Precheck.Core.Input;
using Precheck.Core.Protocol;
using Precheck.Windows.Serve;
using Precheck.Windows.Tests.Serve;
using Xunit;

namespace Precheck.Windows.Tests.Quiet;

/// <summary>창구가 조용한 쪽과 사람을 가린다(spec quiet-upload AC-18206.5). 127.0.0.1 실제 소켓이고, 누구 연결인지는 시험이 정한다.</summary>
public sealed class QuietServerTests : IDisposable
{
    private static readonly CommandTable Table = CommandTable.LoadEmbedded();

    private readonly int port = Ports.Free();
    private readonly DirectServer server;
    private int crashes;
    private int visitors;
    private volatile bool quietNext;
    private readonly LongBit bit = new LongBit();

    public QuietServerTests()
    {
        server = new DirectServer(Table, NewDispatcher, null, () => Interlocked.Increment(ref crashes), port: port) { QuietPeer = _ => quietNext };
        server.VisitorCame += () => Interlocked.Increment(ref visitors);
        server.Start();
    }

    public void Dispose() => server.Dispose();

    private Dispatcher NewDispatcher(HostSignal signal)
    {
        var dispatcher = new Dispatcher(Table, null);
        Hello.Register(dispatcher, Table, HelloMode.Direct);
        // 도우미(HelperServices.Create)와 같은 이음: 조용한 연결의 비트만 멈출 수 있게 감싼다
        IBitConnector connector = signal.QuietStop is CancellationToken stop ? new StoppableConnector(bit, stop) : bit;
        dispatcher.Register("bit.check", (request, sink) =>
        {
            using var session = connector.Open("");
            for (var i = 0; i < 3; i++) ReadOnlyGuard.Query(session, Sql.ScopesSql, new Dictionary<string, object?>(), TimeSpan.FromSeconds(150));
            sink.Send(Envelope.Result(request.Id, new { read = true }));
        });
        return dispatcher;
    }

    /// <summary>문장 하나가 오래 도는 비트. 끊어 달라고 하거나 시험이 풀어 줘야 끝난다.</summary>
    private sealed class LongBit : IBitConnector, IBitSession
    {
        private readonly ManualResetEventSlim cancelled = new ManualResetEventSlim();

        public readonly ManualResetEventSlim Finish = new ManualResetEventSlim();
        public int Started;
        public int Cancels;

        public BitTarget Target => new BitTarget("", "", "");

        public IBitSession Open(string installPath) => this;

        public IReadOnlyList<IReadOnlyList<object?>> Query(string sql, IReadOnlyDictionary<string, object?> args, TimeSpan timeout)
        {
            Interlocked.Increment(ref Started);
            if (WaitHandle.WaitAny(new[] { cancelled.WaitHandle, Finish.WaitHandle }, timeout) != 1) throw new BitException(BitErrors.ReadFailed);
            return new List<IReadOnlyList<object?>>();
        }

        public void CancelQuery()
        {
            Interlocked.Increment(ref Cancels);
            cancelled.Set();
        }

        public void Dispose()
        {
        }
    }

    /// <summary>웹의 다시 붙기(src/lib/bridge/busyRetry.ts, 모두 12초)대로 붙어 본다. 자리를 받으면 그 연결.</summary>
    private WsClient? ComeAsPerson()
    {
        foreach (var pause in new[] { 0, 300, 700, 1000, 1000, 2000, 2000, 2000, 3000 })
        {
            Thread.Sleep(pause);
            var client = Open(quiet: false);
            if (Say(client) is string answer && answer.Contains("\"result\"")) return client;
            client.Dispose();
        }
        return null;
    }

    private WsClient Open(bool quiet)
    {
        quietNext = quiet;
        var (client, head) = WsClient.Open(port, Table);
        Assert.StartsWith("HTTP/1.1 101 ", head);
        return client;
    }

    private static string? Say(WsClient client)
    {
        client.SendText(WsClient.Envelope(Table, "hello", "h-1"));
        return client.ReadText();
    }

    [Fact(DisplayName = "AC-18206.5 조용한 쪽이 쥔 동안 사람이 오면(바쁨으로 닫혀도) 알리고, 끊으면 자리가 비어 사람이 다시 붙는다. 도우미는 다시 켜지지 않는다")]
    public void VisitorGetsTheSeat()
    {
        using var quiet = Open(quiet: true);
        Assert.Contains("\"result\"", Say(quiet));
        Assert.Equal(0, Volatile.Read(ref visitors));

        using (var refused = Open(quiet: false))
        {
            Assert.Contains("E-BRIDGE-BUSY", refused.ReadText());
        }
        Assert.Equal(1, Volatile.Read(ref visitors));

        server.DropQuiet();
        Assert.True(quiet.ServerClosed());
        Assert.True(Wait.For(() => !server.HasActiveSession));
        using var person = Open(quiet: false);
        Assert.Contains("\"result\"", Say(person));
        Assert.Equal(2, Volatile.Read(ref visitors));
        Assert.Equal(0, Volatile.Read(ref crashes));
    }

    [Fact(DisplayName = "AC-18206.5 조용한 쪽이 앞 연결을 닫자마자 다시 붙으면 앞 자리가 풀리기를 기다렸다 받는다(바쁨도 사람도 아니다)")]
    public void QuietReconnectWaitsForItsOwnSeat()
    {
        using var first = Open(quiet: true);
        using var second = Open(quiet: true);
        second.SendText(WsClient.Envelope(Table, "hello", "h-1"));
        Thread.Sleep(300);
        first.Dispose();
        Assert.Contains("\"result\"", second.ReadText());
        Assert.Equal(0, Volatile.Read(ref visitors));
    }

    [Fact(DisplayName = "AC-18206.5 비키기로 한 뒤에는 그 조용한 브라우저의 새 연결을 거절하고(자리가 비어 있어도 · 기다리던 것도), 새 브라우저를 알리면 풀린다")]
    public void RefusesQuietAfterDrop()
    {
        using var first = Open(quiet: true);
        Assert.Contains("\"result\"", Say(first));
        using var waiting = Open(quiet: true);
        server.DropQuiet();
        Assert.Contains("E-BRIDGE-BUSY", waiting.ReadText());
        Assert.True(Wait.For(() => !server.HasActiveSession));
        using (var again = Open(quiet: true))
        {
            Assert.Contains("E-BRIDGE-BUSY", again.ReadText());
        }
        Assert.False(server.HasActiveSession);
        using (var person = Open(quiet: false))
        {
            Assert.Contains("\"result\"", Say(person));
        }

        Assert.True(Wait.For(() => !server.HasActiveSession));
        server.QuietPeer = _ => quietNext;
        using var next = Open(quiet: true);
        Assert.Contains("\"result\"", Say(next));
    }

    [Fact(DisplayName = "AC-18206.8 조용한 쪽이 긴 비트 읽기(문장 하나 150초)를 하는 중에 사람이 와도 12초 안에 자리를 받는다. 도는 문장은 끊기고 다음 문장은 시작하지 않는다")]
    public void LongReadLetsPeopleIn()
    {
        // 도우미에서 QuietAgent가 하는 일: 사람이 오면 끊는다
        server.VisitorCame += server.DropQuiet;
        using var quiet = Open(quiet: true);
        quiet.SendText(WsClient.Envelope(Table, "bit.check", "b-1"));
        Assert.True(Wait.For(() => Volatile.Read(ref bit.Started) == 1));

        var clock = Stopwatch.StartNew();
        using var person = ComeAsPerson();
        Assert.NotNull(person);
        Assert.InRange(clock.Elapsed, TimeSpan.Zero, TimeSpan.FromSeconds(12));
        Assert.Equal((1, 1), (Volatile.Read(ref bit.Started), Volatile.Read(ref bit.Cancels)));
        Assert.Equal(0, Volatile.Read(ref crashes));
    }

    [Fact(DisplayName = "AC-18206.8 사람 연결의 비트 읽기에는 멈춤 신호가 없다: 끊기를 불러도 끝까지 읽는다")]
    public void PeopleReadToTheEnd()
    {
        using var person = Open(quiet: false);
        person.SendText(WsClient.Envelope(Table, "bit.check", "b-1"));
        Assert.True(Wait.For(() => Volatile.Read(ref bit.Started) == 1));
        server.DropQuiet();
        Thread.Sleep(200);
        bit.Finish.Set();
        Assert.Contains("\"read\":true", person.ReadText());
        Assert.Equal((3, 0), (Volatile.Read(ref bit.Started), Volatile.Read(ref bit.Cancels)));
    }

    [Fact(DisplayName = "AC-18206.5 끊기는 조용한 쪽의 연결만 끊는다: 사람이 쥔 연결은 그대로이고, 조용한 쪽이 없으면 아무 일도 없다")]
    public void DropNeverTouchesPeople()
    {
        server.DropQuiet();
        using var person = Open(quiet: false);
        Assert.Contains("\"result\"", Say(person));
        server.DropQuiet();
        Assert.Contains("\"result\"", Say(person));
        Assert.True(server.HasActiveSession);
    }

    [Fact(DisplayName = "AC-18206.5 누구 연결인지 가리다 던지면 사람으로 본다(사람을 막지 않는 쪽이 안전)")]
    public void UnknownIsAPerson()
    {
        server.QuietPeer = _ => throw new SocketException();
        using var client = Open(quiet: true);
        Assert.Contains("\"result\"", Say(client));
        Assert.Equal(1, Volatile.Read(ref visitors));
        server.DropQuiet();
        Assert.Contains("\"result\"", Say(client));
    }
}
