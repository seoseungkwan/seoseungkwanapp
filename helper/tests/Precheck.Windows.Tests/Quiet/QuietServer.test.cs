using System;
using System.Net.Sockets;
using System.Threading;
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

    public QuietServerTests()
    {
        server = new DirectServer(Table, NewDispatcher, null, () => Interlocked.Increment(ref crashes), port: port) { QuietPeer = _ => quietNext };
        server.VisitorCame += () => Interlocked.Increment(ref visitors);
        server.Start();
    }

    public void Dispose() => server.Dispose();

    private static Dispatcher NewDispatcher(HostSignal signal)
    {
        var dispatcher = new Dispatcher(Table, null);
        Hello.Register(dispatcher, Table, HelloMode.Direct);
        return dispatcher;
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

    [Fact(DisplayName = "AC-18206.5 조용한 쪽이 앞 연결을 닫자마자 다시 붙다 바쁨을 받은 것은 사람으로 보지 않는다")]
    public void QuietReconnectIsNotAVisitor()
    {
        using var first = Open(quiet: true);
        using var second = Open(quiet: true);
        Assert.Contains("E-BRIDGE-BUSY", second.ReadText());
        Assert.Equal(0, Volatile.Read(ref visitors));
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
