#pragma warning disable xUnit1031 // 관 끊김 시험은 일꾼 쪽 끝을 막고 기다린다
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Pipes;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using ErpAuto.Agent;
using ErpAuto.Core.Contracts;
using Xunit;

namespace ErpAuto.Windows.Tests.Agent;

// spec erp-auto TASK-5 REQ-17003 · REQ-17010: 관 서버 · 명령 · 끊김 = cancel · 숫자 · 번호만
public class PipeTests
{
    /// <summary>같은 프로세스 안 진짜 관 하나: 서버 쪽은 AgentSession, 손님은 시험</summary>
    private sealed class Wire : IDisposable
    {
        public readonly string Temp = AgentKit.NewTemp();
        public readonly FakeDriver Driver;
        public readonly RunFolders Folders;
        public readonly NamedPipeClientStream Client;
        public readonly Task Served;
        public readonly List<string> Lines = new();
        private readonly NamedPipeServerStream _server;

        public Wire(FakeDriver driver)
        {
            Driver = driver;
            Folders = AgentKit.Folders(Temp);
            var name = "erpauto-test-" + Guid.NewGuid().ToString("N");
            _server = AgentPipe.Create(name, AgentKit.Me);
            var waiting = _server.WaitForConnectionAsync();
            Client = new NamedPipeClientStream(".", name, PipeDirection.InOut, PipeOptions.Asynchronous);
            Client.Connect(5000);
            waiting.Wait(5000);
            var session = new AgentSession(_server, new AgentOptions(driver, Folders) { Reader = AgentKit.FakeReader, Today = () => AgentKit.Today });
            Served = Task.Run(session.Run);
        }

        public void Send(string line) => PipeLine.Write(Client, line);

        public string Next()
        {
            var line = PipeLine.Read(Client, PipeLine.ReplyMax) ?? throw new EndOfStreamException();
            Lines.Add(line);
            return line;
        }

        /// <summary>마지막 답(진행 아님)까지 읽음</summary>
        public AgentReply Final(int id)
        {
            for (;;)
            {
                var reply = AgentMessages.ParseReply(Next())!;
                Assert.NotNull(reply);
                if (!reply.IsProgress && reply.Id == id) return reply;
            }
        }

        public void Dispose()
        {
            Client.Dispose();
            Served.Wait(10000);
            _server.Dispose();
            AgentKit.Wipe(Temp);
        }
    }

    private static string Export(int id, string date) => AgentMessages.Request(id, AgentCommand.Export, date);

    [Fact]
    public void AC_17003_6_pipe_name_and_security_text()
    {
        Assert.Equal("seoseungkwan-erpauto-agent-S-1-5-21-1-2-3-1001-2", AgentPipe.NameFor("S-1-5-21-1-2-3-1001", 2));
        var sddl = AgentPipe.Sddl("S-1-5-21-1-2-3-1001");
        Assert.Contains("(A;;GRGW;;;S-1-5-21-1-2-3-1001)", sddl);
        Assert.Contains("(D;;GA;;;NU)", sddl);
        Assert.Contains("S:(ML;;NW;;;ME)", sddl);
        Assert.DoesNotContain(";;;WD)", sddl);
        Assert.DoesNotContain(";;;BU)", sddl);
        var src = File.ReadAllText(Path.Combine(AgentKit.Root(), "helper", "src", "ErpAuto.Agent", "AgentPipe.cs"));
        Assert.Contains("FILE_FLAG_FIRST_PIPE_INSTANCE", src);
        Assert.Contains("PIPE_REJECT_REMOTE_CLIENTS", src);
    }

    [Fact]
    public void AC_17003_6_first_instance_only_one_client()
    {
        var name = "erpauto-test-" + Guid.NewGuid().ToString("N");
        using var first = AgentPipe.Create(name, AgentKit.Me);
        Assert.ThrowsAny<IOException>(() => AgentPipe.Create(name, AgentKit.Me));
    }

    [Fact]
    public void AC_17003_6_peer_rule_install_folder_exe_same_session()
    {
        var app = @"C:\Program Files (x86)\Seoseungkwan\ErpAuto\app";
        Assert.True(PeerRule.Ok(app + @"\ErpAuto.exe", 2, app, 2));
        Assert.True(PeerRule.Ok(app.ToUpperInvariant() + @"\erpauto.EXE", 2, app, 2));
        Assert.False(PeerRule.Ok(app + @"\ErpAuto.exe", 3, app, 2));
        Assert.False(PeerRule.Ok(@"C:\Users\x\Downloads\ErpAuto.exe", 2, app, 2));
        Assert.False(PeerRule.Ok(app + @"\..\ErpAuto.exe", 2, app, 2));
        Assert.False(PeerRule.Ok(null, 2, app, 2));
    }

    [Fact]
    public void AC_17003_3_export_reply_numbers_only_no_patient_text_or_path()
    {
        using var wire = new Wire(new FakeDriver().Plan(4, AgentKit.VisitPatients(4), AgentKit.VisitPatients(10)));
        wire.Send(Export(7, AgentKit.Day));
        var reply = wire.Final(7);
        Assert.True(reply.Ok);
        Assert.Equal(6, reply.Files!.Count);
        var all = string.Join("\n", wire.Lines);
        foreach (var fake in AgentKit.FakeTexts) Assert.DoesNotContain(fake, all);
        Assert.DoesNotContain(".xls", all);
        Assert.DoesNotContain(wire.Temp.Replace("\\", "\\\\"), all);
        Assert.DoesNotContain("Seoseungkwan", all);
        Assert.Contains("\"type\":\"progress\"", all);
        Assert.Empty(Directory.GetFileSystemEntries(wire.Folders.Out));
    }

    [Fact]
    public void AC_17003_3_exception_text_never_on_pipe()
    {
        var driver = new FakeDriver { Throw = new InvalidOperationException("C:\\secret\\김가짜환자.xls") };
        using var wire = new Wire(driver);
        wire.Send(Export(3, AgentKit.Day));
        var reply = wire.Final(3);
        Assert.False(reply.Ok);
        Assert.Equal("E-AUTO-AGENT", reply.Code);
        Assert.DoesNotContain("secret", string.Join("\n", wire.Lines));
        Assert.DoesNotContain("김가짜환자", string.Join("\n", wire.Lines));
    }

    [Fact]
    public void AC_17003_3_check_codes_and_refusals()
    {
        using var wire = new Wire(new FakeDriver());
        wire.Send(AgentMessages.Request(1, AgentCommand.Check));
        var check = wire.Final(1);
        Assert.True(check.Ok);
        Assert.Equal(FstatState.Running, check.Fstat);

        wire.Send(AgentMessages.Request(2, AgentCommand.Codes));
        var codes = wire.Final(2);
        Assert.True(codes.Ok);
        Assert.Equal(new[] { "MM001", "AA222" }, codes.Rows!.Select(r => r.Code).ToArray());
        Assert.Equal(2, codes.Rows![0].Qty);
        Assert.Contains((2, "2026-12-18"), wire.Driver.Exports);

        wire.Send("{\"v\":1,\"id\":3,\"cmd\":\"update\",\"version\":\"1\",\"sha256\":\"a\",\"sig\":\"b\",\"zip\":\"c\"}");
        Assert.Equal("E-AUTO-PIPE-BAD", wire.Final(3).Code);
        wire.Send("{\"v\":1,\"id\":4,\"cmd\":\"export\",\"date\":\"2026-12-18\",\"path\":\"C:\\\\x\"}");
        Assert.Equal("E-AUTO-PIPE-BAD", wire.Final(4).Code);
        wire.Send(Export(5, "2026-12-20"));
        Assert.Equal("E-AUTO-DATE-RANGE", wire.Final(5).Code);
    }

    [Fact]
    public void AC_17003_8_broken_pipe_cancels_and_removes_run_folder()
    {
        var driver = new FakeDriver { BlockOn = 2 };
        var wire = new Wire(driver);
        wire.Send(Export(9, AgentKit.Day));
        Assert.True(driver.Blocking.Wait(10000));
        wire.Client.Dispose();
        Assert.True(wire.Served.Wait(10000));
        Assert.True(driver.SawCancel);
        Assert.Empty(Directory.GetFileSystemEntries(wire.Folders.Out));
        wire.Dispose();
    }

    [Fact]
    public void AC_17003_8_cancel_command_stops_export()
    {
        var driver = new FakeDriver { BlockOn = 2 };
        using var wire = new Wire(driver);
        wire.Send(Export(10, AgentKit.Day));
        Assert.True(driver.Blocking.Wait(10000));
        wire.Send(AgentMessages.Request(11, AgentCommand.Cancel));
        var seen = new Dictionary<int, AgentReply>();
        while (seen.Count < 2)
        {
            var r = AgentMessages.ParseReply(wire.Next())!;
            if (!r.IsProgress) seen[r.Id] = r;
        }
        Assert.True(seen[11].Ok);
        Assert.Equal("E-AUTO-CANCELLED", seen[10].Code);
        Assert.Empty(Directory.GetFileSystemEntries(wire.Folders.Out));
    }

    [Fact]
    public void AC_17010_3_busy_when_fstat_mutex_held()
    {
        using var held = new ManualResetEventSlim(false);
        using var release = new ManualResetEventSlim(false);
        var holder = new Thread(() =>
        {
            using var m = new Mutex(false, FstatLock.Name);
            m.WaitOne();
            held.Set();
            release.Wait(20000);
            m.ReleaseMutex();
        });
        holder.Start();
        Assert.True(held.Wait(10000));
        try
        {
            using var wire = new Wire(new FakeDriver());
            wire.Send(Export(12, AgentKit.Day));
            Assert.Equal("E-AUTO-BUSY", wire.Final(12).Code);
            Assert.Empty(wire.Driver.Exports);
        }
        finally
        {
            release.Set();
            holder.Join(10000);
        }
        Assert.Equal(@"Global\Seoseungkwan.ErpAuto.Fstat", FstatLock.Name);
    }
}
