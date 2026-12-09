using System;
using System.Diagnostics;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using Precheck.Windows;
using Xunit;

namespace Precheck.Windows.Tests.Serve;

/// <summary>
/// 창구에 붙은 프로그램이 도우미와 같은 윈도 사용자인가(helper-direct design.md 4.2, AC-10801.4).
/// TCP 표(GetExtendedTcpTable)에서 상대 끝의 PID를 찾고 그 프로세스 토큰의 사용자 SID를 견준다. 못 찾거나 못 열면 거절이다.
/// 다른 사용자의 연결은 만들 수 없어, 다른 사용자 프로세스(세션 0 서비스·System)의 PID로 SID 견주기를 본다.
/// </summary>
public class LoopbackPeerTests
{
    private static (TcpListener Listener, TcpClient Client, TcpClient Accepted) Connect()
    {
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var client = new TcpClient(AddressFamily.InterNetwork);
        client.Connect(IPAddress.Loopback, ((IPEndPoint)listener.LocalEndpoint).Port);
        var accepted = listener.AcceptTcpClient();
        return (listener, client, accepted);
    }

    [Fact(DisplayName = "AC-10801.4 이 프로세스가 연 루프백 연결은 같은 사용자로 통과한다")]
    public void OwnConnectionPasses()
    {
        var (listener, client, accepted) = Connect();
        try
        {
            Assert.True(LoopbackPeer.SameUser(accepted));
        }
        finally
        {
            accepted.Close();
            client.Close();
            listener.Stop();
        }
    }

    [Fact(DisplayName = "AC-10801.4 TCP 표에서 상대 끝(127.0.0.1:상대 번호 → 127.0.0.1:창구 번호)의 주인은 이 프로세스 PID다")]
    public void OwnerIsThisProcess()
    {
        var (listener, client, accepted) = Connect();
        try
        {
            var clientEnd = (IPEndPoint)client.Client.LocalEndPoint;
            var serverEnd = (IPEndPoint)client.Client.RemoteEndPoint;
            Assert.Equal(Process.GetCurrentProcess().Id, LoopbackPeer.OwnerOf(clientEnd, serverEnd));
            // 방향이 바뀐 줄(서버 쪽 끝)도 이 프로세스다
            Assert.Equal(Process.GetCurrentProcess().Id, LoopbackPeer.OwnerOf(serverEnd, clientEnd));
        }
        finally
        {
            accepted.Close();
            client.Close();
            listener.Stop();
        }
    }

    [Fact(DisplayName = "AC-10801.4 TCP 표에 없는 끝이면 주인을 못 찾는다(null)")]
    public void UnknownConnectionHasNoOwner()
    {
        var a = new IPEndPoint(IPAddress.Loopback, 1);
        var b = new IPEndPoint(IPAddress.Loopback, 2);
        Assert.Null(LoopbackPeer.OwnerOf(a, b));
    }

    [Fact(DisplayName = "AC-10801.4 이 프로세스 PID는 같은 사용자다")]
    public void CurrentProcessSameUser()
    {
        Assert.True(LoopbackPeer.IsSameUser(Process.GetCurrentProcess().Id));
    }

    [Fact(DisplayName = "AC-10801.4 다른 사용자 프로세스(System·세션 0 서비스)나 없는 PID는 같은 사용자가 아니다")]
    public void OtherUsersRejected()
    {
        Assert.False(LoopbackPeer.IsSameUser(0));
        Assert.False(LoopbackPeer.IsSameUser(4));
        Assert.False(LoopbackPeer.IsSameUser(-1));
        Assert.False(LoopbackPeer.IsSameUser(int.MaxValue));

        var services = Process.GetProcesses().Where(p => p.SessionId == 0 && p.Id > 4).Take(5).ToList();
        Assert.NotEmpty(services);
        foreach (var service in services) Assert.False(LoopbackPeer.IsSameUser(service.Id));
    }

    [Fact(DisplayName = "AC-10801.4 닫힌 연결·null이면 던지지 않고 거절한다")]
    public void ClosedConnectionRejected()
    {
        var (listener, client, accepted) = Connect();
        accepted.Close();
        client.Close();
        listener.Stop();
        Assert.False(LoopbackPeer.SameUser(accepted));
        Assert.False(LoopbackPeer.SameUser(null!));
    }
}
