using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;
using Precheck.Core.Protocol;
using Precheck.Windows.Erp;
using Precheck.Windows.Quiet;
using Precheck.Windows.Tests.Serve;
using Xunit;

namespace Precheck.Windows.Tests.Quiet;

/// <summary>
/// 조용한 브라우저 켜기 · 끄기(spec quiet-upload AC-18206.4 · .6). 인자는 글로 보고, 딸린 것까지 끄기는 진짜 프로세스(cmd → ping, powershell)로 잰다.
/// 진짜 크롬은 켜지 않는다(2026-12-22에 손으로 재 봄, design.md 1절).
/// </summary>
[Collection("erp-handles")]
public class QuietBrowserTests
{
    /// <summary>프로그램이 켜지기를 기다리는 한도. PC가 바쁘면 cmd → powershell이 20초를 넘기도 한다.</summary>
    private const int LaunchMs = 90_000;

    private static string System32(string name) => Path.Combine(Environment.SystemDirectory, name);

    private static bool Alive(int id)
    {
        try
        {
            using var process = Process.GetProcessById(id);
            return !process.HasExited;
        }
        catch (ArgumentException)
        {
            return false;
        }
    }

    /// <summary>자식(ping)을 하나 더 켜는 cmd. 켜진 ping의 번호까지 준다.</summary>
    private static (JobProcess Job, int[] Children) Tree()
    {
        var before = Process.GetProcessesByName("PING").Select(p => p.Id).ToArray();
        var job = JobProcess.Start(System32("cmd.exe"), "/d /c ping -n 300 127.0.0.1 >nul") ?? throw new InvalidOperationException("켜지 못했다");
        var children = Array.Empty<int>();
        Assert.True(Wait.For(() => (children = Process.GetProcessesByName("PING").Select(p => p.Id).Except(before).Where(job.Contains).ToArray()).Length > 0, LaunchMs));
        return (job, children);
    }

    [Fact(DisplayName = "AC-18206.4 AC-18208.4 여는 주소는 명령 표 origin + /quiet 또는 /quiet?only=today 둘뿐이고, 창 없는 방식 · 전용 프로필이다. 그 밖에 받는 주소가 없다")]
    public void Arguments()
    {
        var table = CommandTable.LoadEmbedded();
        var profile = QuietBrowser.ProfileFolder(@"C:\data dir", BrowserFinder.Chrome);
        Assert.Equal(@"C:\data dir\quiet-browser\chrome", profile);
        Assert.Equal(@"C:\data dir\quiet-browser\edge", QuietBrowser.ProfileFolder(@"C:\data dir", BrowserFinder.Edge));
        Assert.ThrowsAny<ArgumentException>(() => QuietBrowser.ProfileFolder(@"C:\data dir", "other"));
        Assert.ThrowsAny<ArgumentException>(() => QuietBrowser.ProfileFolder("data", BrowserFinder.Chrome));

        var arguments = QuietBrowser.Arguments(table, profile);
        Assert.StartsWith("\"--user-data-dir=" + profile + "\" --headless=new ", arguments);
        Assert.EndsWith(" " + table.Origin + "/quiet", arguments);
        // AC-18208.4 오늘만 올리는 주소는 이것 하나 더다
        Assert.Equal(arguments + "?only=today", QuietBrowser.Arguments(table, profile, onlyToday: true));
        Assert.Equal(1, arguments.Split(' ').Count(part => part.StartsWith("http", StringComparison.Ordinal)));
        Assert.Contains(" --disable-features=LocalNetworkAccessChecks ", arguments);
        foreach (var never in new[] { "--no-sandbox", "--disable-web-security", "--remote-debugging", "--allow-running-insecure-content", "--ignore-certificate" })
        {
            Assert.DoesNotContain(never, arguments);
        }
    }

    [Fact(DisplayName = "AC-18206.4 크롬 → 엣지 차례로 켜 보고 둘 다 없으면 켜지 않는다")]
    public void NoBrowser()
    {
        var table = CommandTable.LoadEmbedded();
        Assert.Null(QuietBrowser.Start(Array.Empty<BrowserChoice>(), Path.GetTempPath(), table));
        var missing = new BrowserChoice(BrowserFinder.Chrome, @"C:\없는 폴더\chrome.exe");
        var folder = Path.Combine(Path.GetTempPath(), "quiet-test-" + Guid.NewGuid().ToString("N"));
        try
        {
            Assert.Null(QuietBrowser.Start(new[] { missing }, folder, table));
        }
        finally
        {
            if (Directory.Exists(folder)) Directory.Delete(folder, true);
        }
    }

    [Fact(DisplayName = "AC-18206.6 놓으면(도우미가 죽은 것과 같음) 우리가 켠 것과 그것이 켠 것까지 모두 끝나고, 다른 프로그램은 그대로다")]
    public void KillsWholeTree()
    {
        using var stranger = Process.Start(new ProcessStartInfo(System32("ping.exe"), "-n 300 127.0.0.1") { UseShellExecute = false, CreateNoWindow = true })!;
        try
        {
            var (job, children) = Tree();
            using (job)
            {
                Assert.False(job.Contains(stranger.Id));
                Assert.False(job.WaitForExit(TimeSpan.Zero));
            }
            Assert.True(Wait.For(() => !children.Any(Alive)));
            Assert.False(stranger.HasExited);
        }
        finally
        {
            stranger.Kill();
        }
    }

    [Fact(DisplayName = "AC-18206.5 창구에 붙은 것이 우리가 켠 브라우저(딸린 것)인지 가린다: 이 프로세스의 연결은 아니다")]
    public void KnowsItsOwnConnection()
    {
        var listener = new TcpListener(IPAddress.Loopback, 0) { ExclusiveAddressUse = true };
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        var script = "$c=New-Object Net.Sockets.TcpClient('127.0.0.1'," + port + ");Start-Sleep 30";
        var arguments = "/d /c powershell -NoProfile -NonInteractive -EncodedCommand " + Convert.ToBase64String(Encoding.Unicode.GetBytes(script));
        try
        {
            using var job = JobProcess.Start(System32("cmd.exe"), arguments);
            Assert.NotNull(job);
            Assert.True(Wait.For(listener.Pending, LaunchMs));
            using (var theirs = listener.AcceptTcpClient()) Assert.True(job!.Owns(theirs));

            using var client = new TcpClient();
            client.Connect(IPAddress.Loopback, port);
            using var mine = listener.AcceptTcpClient();
            Assert.False(job!.Owns(mine));
        }
        finally
        {
            listener.Stop();
        }
    }
}
