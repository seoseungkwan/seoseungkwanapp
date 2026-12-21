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
using ErpAuto.Fstat;
using Xunit;

namespace ErpAuto.Windows.Tests.Agent;

// spec erp-auto TASK-5 REQ-17003 · REQ-17010: 관 서버 · 명령 · 끊김 = cancel · 숫자 · 번호만
public class PipeTests
{
    /// <summary>답을 보낸 바로 뒤 0.2초 멈칫하는 관(바쁜 PC에서 일꾼 스레드가 밀리는 때를 늘 만든다)</summary>
    private sealed class LaggingStream : Stream
    {
        private readonly Stream _inner;
        public LaggingStream(Stream inner) => _inner = inner;
        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => true;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
        public override int Read(byte[] buffer, int offset, int count) => _inner.Read(buffer, offset, count);
        public override void Write(byte[] buffer, int offset, int count) => _inner.Write(buffer, offset, count);
        public override void Flush()
        {
            _inner.Flush();
            Thread.Sleep(200);
        }
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
    }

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

        public Wire(FakeDriver driver, Action<AgentOptions>? change = null, bool lagging = false)
        {
            Driver = driver;
            Folders = AgentKit.Folders(Temp);
            var name = "erpauto-test-" + Guid.NewGuid().ToString("N");
            _server = AgentPipe.Create(name, AgentKit.Me);
            var waiting = _server.WaitForConnectionAsync();
            Client = new NamedPipeClientStream(".", name, PipeDirection.InOut, PipeOptions.Asynchronous);
            Client.Connect(5000);
            waiting.Wait(5000);
            var options = new AgentOptions(driver, Folders) { Reader = AgentKit.FakeReader, Today = () => AgentKit.Today };
            change?.Invoke(options);
            var session = new AgentSession(lagging ? new LaggingStream(_server) : _server, options);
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

    [Theory]
    [InlineData("ptVisit", "MM010", "LA274")]   // 물리치료내원에는 규칙이 없다
    [InlineData("nope", "MM010", "LA274")]
    [InlineData("carm", "12345678901234567890X", "LA274")]
    [InlineData("carm", " A", "LA274")]
    [InlineData("carm", "MM010", "A  B")]
    public void AC_17024_4_rules_the_settings_could_not_make_are_refused(string key, string code, string with)
    {
        var driver = new FakeDriver();
        using var wire = new Wire(driver);
        wire.Send(AgentMessages.Request(7, AgentCommand.Export, AgentKit.Day, new[] { new ExportRule(key, code, new[] { with }, false) }));
        var reply = wire.Final(7);
        Assert.Equal(AutoErrors.PipeBad, reply.Code);
        Assert.Empty(driver.Exports);
    }

    [Theory]
    [InlineData("injection", "A1")] // 주사는 일꾼이 씨암 · SONO로 센다
    [InlineData("ct", "A1")]
    [InlineData("carm", " A1")]
    [InlineData("carm", "12345678901234567890X")]
    public void AC_17025_2_rows_the_settings_could_not_make_are_refused(string key, string code)
    {
        var driver = new FakeDriver();
        using var wire = new Wire(driver);
        wire.Send(AgentMessages.Request(7, AgentCommand.Export, AgentKit.Day, null, new[] { new ExportGroup(key, new[] { code }) }));
        Assert.Equal(AutoErrors.PipeBad, wire.Final(7).Code);
        wire.Send(AgentMessages.Request(8, AgentCommand.Export, AgentKit.Day, null, new[] { new ExportGroup("carm", new[] { "A1" }), new ExportGroup("carm", new[] { "A2" }) }));
        Assert.Equal(AutoErrors.PipeBad, wire.Final(8).Code);
        Assert.Empty(driver.Exports);
    }

    [Fact]
    public void AC_17025_2_rows_reach_the_run_through_the_pipe()
    {
        // 그날 표에 없는 코드라 아무것도 누르지 않고 0으로 답한다
        using var wire = new Wire(new FakeDriver());
        wire.Send(AgentMessages.Request(7, AgentCommand.Export, AgentKit.Day, null, new[] { new ExportGroup("carm", new[] { "NONE" }) }));
        Assert.Contains("\"treats\":[{\"key\":\"carm\",\"fresh\":0,\"rest\":0}],\"injection\":{\"fresh\":0,\"qty\":0}", wire.Final(7).Files!.Single(f => f.Report == 2).ReadJson);
    }

    [Fact]
    public void AC_17024_4_rules_reach_the_run_through_the_pipe()
    {
        // 그날 표에 없는 코드라 아무것도 누르지 않고 0으로 답한다
        using var wire = new Wire(new FakeDriver());
        wire.Send(AgentMessages.Request(7, AgentCommand.Export, AgentKit.Day, new[] { new ExportRule("carm", "MM001", new[] { "NONE" }, false) }));
        var two = wire.Final(7).Files!.Single(f => f.Report == 2);
        Assert.Contains("\"excluded\":[{\"key\":\"carm\",\"code\":\"MM001\",\"qty\":0}]", two.ReadJson);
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
    public void AC_17012_6_reply_is_left_when_rows_stay_and_next_run_refuses_until_they_are_gone()
    {
        using var wire = new Wire(new FakeDriver { Hold = FileShare.Read });
        try
        {
            wire.Send(Export(7, AgentKit.Day));
            var reply = wire.Final(7);
            Assert.False(reply.Ok);
            Assert.Equal("E-AUTO-UIS-LEFT", reply.Code);
            var asked = wire.Driver.Exports.Count;

            // 아직 잡혀 있음: 새 엑셀을 받지 않는다
            wire.Send(Export(8, AgentKit.Day));
            Assert.Equal("E-AUTO-UIS-LEFT", wire.Final(8).Code);
            Assert.Equal(asked, wire.Driver.Exports.Count);
        }
        finally { foreach (var h in wire.Driver.Held) h.Dispose(); }

        // 한셀을 닫은 뒤: 남은 것을 지우고 다시 받는다
        wire.Driver.Hold = null;
        wire.Driver.Plan(1, AgentKit.Income());
        wire.Send(Export(9, AgentKit.Day));
        Assert.True(wire.Final(9).Ok);
        Assert.Empty(Directory.GetFileSystemEntries(wire.Folders.Out));
    }

    [Fact]
    public void AC_17015_2_codes_reply_carries_the_day()
    {
        using var wire = new Wire(new FakeDriver());
        wire.Send(AgentMessages.Request(5, AgentCommand.Codes, null));
        var reply = wire.Final(5);
        Assert.True(reply.Ok);
        Assert.Equal(AgentKit.Day, reply.Date);
        Assert.NotEmpty(reply.Rows!);
    }

    [Fact]
    public void AC_17015_2_fatal_failure_after_report_2_carries_only_its_code_rows_on_the_fail_reply()
    {
        // 의원 PC 13:25: 보고서 3에서 의사랑 백업을 30분 기다리다 회차 전체가 멈춤. 읽은 보고서 2의 코드 줄은 실패 답에 싣는다
        var driver = new FakeDriver();
        driver.Fail[3] = FstatCodes.Backup;
        using var wire = new Wire(driver);
        wire.Send(Export(21, AgentKit.Day));
        var reply = wire.Final(21);
        Assert.False(reply.Ok);
        Assert.Equal(AutoErrors.UisBackup, reply.Code);
        Assert.Null(reply.Files);
        Assert.NotNull(reply.Rows);
        Assert.Equal(new[] { "MM001", "AA222" }, reply.Rows!.Select(r => r.Code).ToArray());
        Assert.Equal(new[] { "물리치료", "주사" }, reply.Rows!.Select(r => r.Name).ToArray());
        Assert.Equal(new[] { 2.0, 1.5 }, reply.Rows!.Select(r => r.Qty).ToArray());
        // 실패 답은 번호와 코드 줄(코드 · 이름 · 총투여량 · 총액)뿐: 가짜 환자 글 · 경로 · 파일 이름이 없다(AC-17003.3)
        var all = string.Join("\n", wire.Lines);
        foreach (var fake in AgentKit.FakeTexts) Assert.DoesNotContain(fake, all);
        Assert.DoesNotContain(".xls", all);
        Assert.DoesNotContain(wire.Temp.Replace("\\", "\\\\"), all);
        Assert.Equal(5000, reply.Rows!.First(r => r.Code == "MM001").Amount); // 총액도 그대로(AC-17015.14)
        var fail = wire.Lines.Last();
        using (var doc = System.Text.Json.JsonDocument.Parse(fail))
        {
            Assert.Equal(new[] { "v", "id", "ok", "code", "rows" }, doc.RootElement.EnumerateObject().Select(p => p.Name).ToArray());
            foreach (var row in doc.RootElement.GetProperty("rows").EnumerateArray())
                Assert.Equal(new[] { "code", "name", "qty", "amount" }, row.EnumerateObject().Select(p => p.Name).ToArray());
        }
        Assert.Empty(Directory.GetFileSystemEntries(wire.Folders.Out));
    }

    [Fact]
    public void AC_17015_2_login_or_stop_after_report_2_carries_the_rows_and_a_failure_before_it_has_none()
    {
        var login = new FakeDriver();
        login.Fail[4] = FstatCodes.Login;
        using (var wire = new Wire(login))
        {
            wire.Send(Export(22, AgentKit.Day));
            var reply = wire.Final(22);
            Assert.Equal(AutoErrors.UisLogin, reply.Code);
            Assert.NotNull(reply.Rows);
            Assert.Equal(new[] { "MM001", "AA222" }, reply.Rows!.Select(r => r.Code).ToArray());
        }

        // [멈추기]: 보고서 3을 받는 중 cancel
        var stop = new FakeDriver { BlockOn = 3 };
        using (var wire = new Wire(stop))
        {
            wire.Send(Export(23, AgentKit.Day));
            Assert.True(stop.Blocking.Wait(10000));
            wire.Send(AgentMessages.Request(24, AgentCommand.Cancel));
            AgentReply? stopped = null;
            while (stopped == null)
            {
                var r = AgentMessages.ParseReply(wire.Next())!;
                if (!r.IsProgress && r.Id == 23) stopped = r;
            }
            Assert.Equal(AutoErrors.Cancelled, stopped.Code);
            Assert.NotNull(stopped.Rows);
            Assert.Equal(new[] { "MM001", "AA222" }, stopped.Rows!.Select(r => r.Code).ToArray());
        }

        // 보고서 2를 읽기 전 멈춤: 코드 줄 없이 번호만
        var early = new FakeDriver();
        early.Fail[1] = FstatCodes.Backup;
        using (var wire = new Wire(early))
        {
            wire.Send(Export(25, AgentKit.Day));
            var reply = wire.Final(25);
            Assert.Equal(AutoErrors.UisBackup, reply.Code);
            Assert.Null(reply.Rows);
            Assert.Equal("{\"v\":1,\"id\":25,\"ok\":false,\"code\":\"E-AUTO-UIS-BACKUP\"}", wire.Lines.Last());
        }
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

    [Fact]
    public void AC_17015_9_codes_year_answers_with_codes_and_the_span_only()
    {
        using var wire = new Wire(new FakeDriver(), o => o.SpanReader = (bytes, from, to) => AgentKit.FakeReader(bytes, to));
        wire.Send(AgentMessages.Request(12, AgentCommand.CodesYear, "365"));
        var reply = wire.Final(12);
        Assert.True(reply.Ok, reply.Code);
        Assert.Equal("MM001", Assert.Single(reply.Rows!).Code);
        Assert.Equal(Ymd.AddDays(AgentKit.Today, -365), reply.From);
        Assert.Equal(Ymd.AddDays(AgentKit.Today, -1), reply.To);
        foreach (var fake in AgentKit.FakeTexts) Assert.DoesNotContain(wire.Lines, l => l.Contains(fake));
        Assert.All(wire.Driver.Written, f => Assert.False(File.Exists(f)));
    }

    [Fact]
    public void AC_17003_3_a_request_right_after_the_last_reply_is_not_refused_as_busy()
    {
        // 마지막 답을 받자마자 다음 일을 부탁해도(기간 채우기 · 전부 가져오기 다음) 끝나는 중인 앞일 때문에 BUSY가 되지 않는다
        using var wire = new Wire(new FakeDriver(), o =>
        {
            o.TakeLock = () => new MemoryStream();
            o.SpanReader = (bytes, from, to) => AgentKit.FakeReader(bytes, to);
        }, lagging: true);
        for (var id = 1; id <= 3; id++)
        {
            wire.Send(AgentMessages.Request(id, AgentCommand.CodesYear, "365"));
            Assert.Equal((id, (string?)null), (id, wire.Final(id).Code));
        }
    }

    [Fact]
    public void AC_17003_3_lock_that_cannot_be_opened_still_answers()
    {
        // 다른 권한이 만든 잠금은 열 때 예외가 난다. 답 없이 끝나면 트레이가 끝없이 기다린다
        using var wire = new Wire(new FakeDriver(), o => o.TakeLock = () => throw new UnauthorizedAccessException());
        wire.Send(Export(12, AgentKit.Day));
        Assert.Equal("E-AUTO-AGENT", wire.Final(12).Code);
        Assert.Empty(wire.Driver.Exports);
    }
}
