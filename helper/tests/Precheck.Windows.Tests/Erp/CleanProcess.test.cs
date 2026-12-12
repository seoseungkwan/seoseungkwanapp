using System;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Net;
using System.Net.Sockets;
using System.Text;
using Precheck.Windows.Erp;
using Xunit;

namespace Precheck.Windows.Tests.Erp;

/// <summary>다른 시험이 같은 때에 Process.Start로 프로그램을 켜면 여기서 연 소켓 · 관이 그리로 넘어가 잰 값이 흔들린다: 혼자 돈다.</summary>
[CollectionDefinition("erp-handles", DisableParallelization = true)]
public class ErpHandles
{
}

/// <summary>
/// 손잡이를 물려주지 않고 켜기(spec erp-tab AC-11416.1 · .3, design.md 6-2 CleanProcess): 창구 도우미의 듣기 소켓이 ERP 창 도우미 · 크롬에 넘어가면
/// 창구가 죽은 뒤에도 47613이 잡혀 청구까지 멈춘다. 진짜 소켓 · 진짜 프로세스로 잰다(이 PC, 빈 번호).
/// </summary>
[Collection("erp-handles")]
public class CleanProcessTests
{
    private static string System32(string name) => Path.Combine(Environment.SystemDirectory, name);

    /// <summary>30초쯤 살아 있는 조용한 자식.</summary>
    private static readonly string Ping = System32("ping.exe");
    private const string PingArguments = "-n 30 127.0.0.1";

    /// <summary>창구처럼 혼자 듣는다(DirectServer와 같은 ExclusiveAddressUse).</summary>
    private static TcpListener Listen(int port)
    {
        var listener = new TcpListener(IPAddress.Loopback, port) { ExclusiveAddressUse = true };
        listener.Start();
        return listener;
    }

    private static bool CanListen(int port)
    {
        try
        {
            Listen(port).Stop();
            return true;
        }
        catch (SocketException)
        {
            return false;
        }
    }

    [Fact(DisplayName = "AC-11416.1 듣는 소켓을 연 채 켠 자식이 살아 있어도, 부모가 소켓을 닫으면 같은 번호를 바로 다시 연다")]
    public void PortIsFree()
    {
        var listener = Listen(0);
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        using var child = CleanProcess.Start(Ping, PingArguments, hidden: true);
        try
        {
            Assert.NotNull(child);
            listener.Stop();

            Assert.False(child!.HasExited);
            Assert.True(CanListen(port));
            Assert.False(child.HasExited);
        }
        finally
        {
            listener.Stop();
            child?.Kill();
        }
    }

    [Fact(DisplayName = "AC-11416.1 견줌: 지금 길(Process.Start)로 켜면 자식이 소켓을 물려받아 같은 번호를 열지 못한다(위 시험이 진짜로 재는지)")]
    public void ProcessStartHoldsPort()
    {
        var listener = Listen(0);
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        using var child = Process.Start(new ProcessStartInfo(Ping, PingArguments) { UseShellExecute = false, CreateNoWindow = true })!;
        try
        {
            listener.Stop();
            Assert.False(CanListen(port));
        }
        finally
        {
            child.Kill();
            child.WaitForExit(10_000);
        }
        Assert.True(CanListen(port));
    }

    [Fact(DisplayName = "AC-11416.1 AC-11416.3 크롬 켜기 꼴: 관 손잡이 둘만 넘어가 그 관으로 말하고, 함께 열려 있던 소켓과 다른 관은 넘어가지 않는다")]
    public void OnlyTwoHandles()
    {
        var listener = Listen(0);
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        using var toChild = new AnonymousPipeServerStream(PipeDirection.Out, HandleInheritability.Inheritable);
        using var fromChild = new AnonymousPipeServerStream(PipeDirection.In, HandleInheritability.Inheritable);
        // 물려줄 수 있게 열려 있지만 목록에 없는 관: 자식이 받으면 쓰는 쪽을 닫아도 끝(0)이 오지 않는다
        using var other = new AnonymousPipeServerStream(PipeDirection.In, HandleInheritability.Inheritable);

        var script = "$i=New-Object IO.Pipes.AnonymousPipeClientStream([IO.Pipes.PipeDirection]::In,'" + toChild.GetClientHandleAsString() + "');"
            + "$o=New-Object IO.Pipes.AnonymousPipeClientStream([IO.Pipes.PipeDirection]::Out,'" + fromChild.GetClientHandleAsString() + "');"
            + "while(($b=$i.ReadByte()) -ge 0){$o.WriteByte($b+1);$o.Flush()}";
        var arguments = "-NoProfile -NonInteractive -EncodedCommand " + Convert.ToBase64String(Encoding.Unicode.GetBytes(script));
        using var child = CleanProcess.Start(System32(@"WindowsPowerShell\v1.0\powershell.exe"), arguments, hidden: true,
            toChild.ClientSafePipeHandle, fromChild.ClientSafePipeHandle);
        try
        {
            Assert.NotNull(child);
            toChild.DisposeLocalCopyOfClientHandle();
            fromChild.DisposeLocalCopyOfClientHandle();
            other.DisposeLocalCopyOfClientHandle();
            listener.Stop();

            toChild.WriteByte(41);
            toChild.Flush();
            Assert.Equal(42, fromChild.ReadByte());

            Assert.True(CanListen(port));
            Assert.Equal(-1, other.ReadByte());
            Assert.False(child!.HasExited);

            // 관을 놓으면 자식이 스스로 끝난다(크롬도 그렇다)
            toChild.Dispose();
            Assert.True(child.WaitForExit(TimeSpan.FromSeconds(15)));
            Assert.True(child.HasExited);
        }
        finally
        {
            listener.Stop();
            child?.Kill();
        }
    }

    [Fact(DisplayName = "AC-11416.1 없는 exe면 null, 끄기는 우리가 켠 그 프로그램 하나만이고 두 번 불러도 된다")]
    public void StartAndKill()
    {
        Assert.Null(CleanProcess.Start(@"C:\없는 폴더\없음.exe", "", hidden: true));

        using var child = CleanProcess.Start(Ping, PingArguments, hidden: true);
        Assert.NotNull(child);
        Assert.True(child!.Id > 0);
        Assert.False(child.WaitForExit(TimeSpan.FromMilliseconds(50)));
        child.Kill();
        Assert.True(child.WaitForExit(TimeSpan.FromSeconds(10)));
        child.Kill();
    }
}
