using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Pipes;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using ErpAuto.Agent;
using ErpAuto.Core.Contracts;
using ErpAuto.Fstat;
using Xunit;

namespace ErpAuto.Windows.Tests.Agent;

// spec uis-helper TASK-2 REQ-18103 · 18104 · AC-18101.5: 일꾼이 의사랑 표 하나 · 처방 환자 줄을 받아 관으로 넘긴다.
// 관 답만 보고 확인한다(진짜 관 + 시험용 운전기). 엑셀 글 · 이름 · 번호는 모두 지어낸 것
public class PullTests
{
    private const string From = "2026-10-01", To = AgentKit.Day;

    /// <summary>부탁 하나의 답 전부</summary>
    private sealed class Got
    {
        public readonly List<PullFile> Files = new();
        public readonly List<PullReply> Misses = new();
        public readonly List<AgentReply> Progress = new();
        public readonly List<string> Lines = new();
        public int Pieces;
        /// <summary>null = 다 됨, 아니면 멈춘 번호</summary>
        public string? Code;
    }

    private sealed class Wire : IDisposable
    {
        public readonly string Temp = AgentKit.NewTemp();
        public readonly RunFolders Folders;
        public readonly NamedPipeClientStream Client;
        public readonly Task Served;
        private readonly NamedPipeServerStream _server;
        /// <summary>읽기만 모아 읽는다. PipeLine.Read는 한 바이트씩 읽어 관을 바로 주면 조각 하나에 1초쯤 걸린다</summary>
        private readonly BufferedStream _reading;

        public Wire(IFstatDriver driver, Func<long>? lastInput = null)
        {
            Folders = AgentKit.Folders(Temp);
            var name = "erpauto-test-" + Guid.NewGuid().ToString("N");
            _server = AgentPipe.Create(name, AgentKit.Me);
            var waiting = _server.WaitForConnectionAsync();
            Client = new NamedPipeClientStream(".", name, PipeDirection.InOut, PipeOptions.Asynchronous);
            Client.Connect(5000);
            waiting.GetAwaiter().GetResult();
            _reading = new BufferedStream(Client, 64 * 1024);
            // 이 PC에서 도는 진짜 일꾼 · 다른 시험의 잠금과 섞이지 않게 잠금은 바꿔 넣는다
            var options = new AgentOptions(driver, Folders) { Reader = AgentKit.FakeReader, Today = () => AgentKit.Today, TakeLock = () => new MemoryStream(), Pause = _ => { } };
            if (lastInput != null) options.LastInput = lastInput;
            Served = Task.Run(new AgentSession(_server, options).Run);
        }

        public bool Ended() => Served.Wait(10000);

        public string[] Left => Directory.GetFileSystemEntries(Folders.Out);

        public void Send(string line) => PipeLine.Write(Client, line);

        public string Next()
        {
            var line = PipeLine.Read(_reading, PipeLine.ReplyMax) ?? throw new EndOfStreamException();
            Assert.True(Encoding.UTF8.GetByteCount(line) < PipeLine.ReplyMax);
            return line;
        }

        /// <summary>끝 답까지 읽는다. first = 첫 조각을 받은 때 하는 일</summary>
        public Got Read(int id, Action? first = null)
        {
            var got = new Got();
            var join = new PullFileJoin();
            for (;;)
            {
                var line = Next();
                var reply = PullMessages.ReadReply(line);
                Assert.NotNull(reply);
                if (reply!.Id != id) continue;
                if (reply.Kind != PullReplyKind.Piece) got.Lines.Add(line); // 조각 말고는 환자 값이 없어야 한다
                switch (reply.Kind)
                {
                    case PullReplyKind.Piece:
                        if (got.Pieces++ == 0) first?.Invoke();
                        join.Take(reply);
                        break;
                    case PullReplyKind.File:
                        got.Files.Add(join.Take(reply)!);
                        break;
                    case PullReplyKind.Miss:
                        got.Misses.Add(reply);
                        break;
                    case PullReplyKind.Progress:
                        got.Progress.Add(AgentMessages.ParseReply(line)!);
                        break;
                    default:
                        got.Code = reply.Why;
                        Assert.All(AgentKit.FakeTexts, t => Assert.All(got.Lines, l => Assert.DoesNotContain(t, l)));
                        Assert.All(got.Lines, l => Assert.DoesNotContain(".xls", l));
                        return got;
                }
            }
        }

        public Got Ask(string request, int id = 7)
        {
            Send(request);
            return Read(id);
        }

        public void Dispose()
        {
            Client.Dispose();
            Ended();
            _server.Dispose();
            AgentKit.Wipe(Temp);
        }
    }

    private static string Sheet(string report, string grid, string from = From, string to = To, int? pick = null) => PullMessages.SheetRequest(7, report, grid, from, to, pick);

    // ---- 표 하나(REQ-18103) ----

    [Theory(DisplayName = "AC-18103.1 부탁한 보고서 · 표 · 기간 그대로 받아 바이트를 넘기고, 넘길 때 파일은 이미 없다")]
    [InlineData("income", "upper", To)]
    [InlineData("income", "lower", To)]
    [InlineData("rx", "upper", From)]
    [InlineData("visits", "upper", From)]
    [InlineData("visits", "lower", From)]
    [InlineData("rsv", "upper", From)]
    [InlineData("rsv", "lower", From)]
    public void AC_18103_1_one_sheet(string report, string grid, string from)
    {
        var driver = new FakeDriver();
        using var wire = new Wire(driver);
        wire.Send(Sheet(report, grid, from));
        var left = new[] { "아직 안 봄" };
        var got = wire.Read(7, () => left = driver.Written.Where(File.Exists).ToArray());
        Assert.Null(got.Code);
        Assert.Empty(left);
        Assert.Equal(new[] { $"{report} {grid} {from}~{To}" }, driver.Sheets);
        Assert.Equal(AgentKit.SheetFile(from, To), Assert.Single(got.Files).Bytes);
        Assert.Null(got.Files[0].Code);
        Assert.Empty(got.Misses);
        Assert.Equal((1, 1), (got.Progress.Last().Done, got.Progress.Last().Total));
        Assert.Empty(wire.Left);
        Assert.Empty(driver.Exports); // ERP 회차 길이 아니다
        // 기간이면 표가 길어 한도가 더 길다
        Assert.Equal(from == To ? 2 : 3, Assert.Single(driver.SheetLimits).TotalMinutes);
    }

    [Fact(DisplayName = "AC-18103.1 큰 엑셀은 여러 조각으로 가고 그대로 이어진다")]
    public void AC_18103_1_a_big_sheet_goes_in_pieces()
    {
        var book = Big(3 * PullMessages.PieceBytes + 12345);
        var driver = new FakeDriver { SheetBook = (_, _, _, _) => book };
        using var wire = new Wire(driver);
        var got = wire.Ask(Sheet("visits", "lower"));
        Assert.Null(got.Code);
        Assert.Equal(4, got.Pieces);
        Assert.Equal(book, Assert.Single(got.Files).Bytes);
        // 같은 관에서 이어 또 받을 수 있다
        Assert.Single(wire.Ask(Sheet("visits", "upper")).Files);
    }

    private static byte[] Big(int size)
    {
        var bytes = Enumerable.Repeat((byte)' ', size).ToArray();
        var head = AgentKit.SheetFile(From, To);
        head.CopyTo(bytes, 0);
        for (var i = head.Length; i < size; i += 997) bytes[i] = (byte)('a' + i % 26);
        return bytes;
    }

    [Theory(DisplayName = "AC-18103.2 정한 보고서 · 표가 아니면 아무것도 누르지 않고 거절한다")]
    [InlineData("rx", "lower", null)]
    [InlineData("export", "upper", null)]
    [InlineData("income", "middle", null)]
    [InlineData("visits", "upper", 0)]
    [InlineData("visits", "lower", 5)]
    public void AC_18103_2_other_sheets_are_refused(string report, string grid, int? pick)
    {
        var driver = new FakeDriver();
        using var wire = new Wire(driver);
        var got = wire.Ask(Sheet(report, grid, pick: pick));
        Assert.Equal(AutoErrors.PipeBad, got.Code);
        Assert.Empty(driver.Sheets);
        Assert.Empty(driver.SheetRows);
    }

    [Fact(DisplayName = "AC-18103.2 ERP 마감 회차는 지금처럼 여섯 표만 받고 불러오기 길을 쓰지 않는다")]
    public void AC_18103_2_the_closing_run_is_the_same_six()
    {
        var driver = new FakeDriver();
        using var wire = new Wire(driver);
        wire.Send(AgentMessages.Request(9, AgentCommand.Export, AgentKit.Day));
        AgentReply reply;
        do reply = AgentMessages.ParseReply(wire.Next())!; while (reply.IsProgress);
        Assert.True(reply.Ok);
        Assert.Equal(new[] { 1, 2, 3, 4, 5, 6 }, driver.Exports.Select(e => e.Report));
        Assert.Empty(driver.Sheets);
        Assert.Empty(driver.SheetRows);
        Assert.Equal(new[] { "Upper", "Upper", "Upper", "Lower", "Upper", "Lower" }, FstatReports.All.Select(r => r.Excel.ToString()));
    }

    [Theory(DisplayName = "AC-18103.2 보고서 이름 → 화면 이름: 일일수입통계 아래쪽은 불러오기 목록에만 있다")]
    [InlineData("income", false, 1, "일일수입통계")]
    [InlineData("income", true, 1, "일일수입통계")]
    [InlineData("rx", false, 2, "기간별처방통계")]
    [InlineData("visits", false, 3, "내원일별환자현황")]
    [InlineData("visits", true, 4, "내원일별환자현황")]
    [InlineData("rsv", false, 5, "예약환자통계")]
    [InlineData("rsv", true, 6, "예약환자통계")]
    public void AC_18103_2_pull_names(string report, bool lower, int no, string tree)
    {
        var r = FstatReports.Pull(report, lower);
        Assert.Equal((no, tree, lower), (r.No, r.Tree, r.Lower));
        Assert.Throws<ArgumentOutOfRangeException>(() => FstatReports.Pull("rx", true));
        Assert.Throws<ArgumentOutOfRangeException>(() => FstatReports.Pull("export", false));
    }

    [Theory(DisplayName = "AC-18103.3 기간이 틀리면 아무것도 누르지 않고 거절한다")]
    [InlineData("visits", "2026-12-18", "2026-12-17")]
    [InlineData("visits", "2019-12-31", "2020-01-01")]
    [InlineData("visits", "2026-09-17", "2026-12-18")] // 93일
    [InlineData("visits", "2026-12-18", "2026-12-20")] // 오늘 뒤
    [InlineData("rsv", "2026-12-20", "2027-03-22")] // 예약도 92일까지
    public void AC_18103_3_bad_spans(string report, string from, string to)
    {
        var driver = new FakeDriver();
        using var wire = new Wire(driver);
        Assert.Equal(AutoErrors.PipeBad, wire.Ask(Sheet(report, "upper", from, to)).Code);
        Assert.Empty(driver.Sheets);
        if (report == "rsv") return;
        var table = Table();
        using var rx = new Wire(table);
        Assert.Equal(AutoErrors.PipeBad, rx.Ask(PullMessages.RxRequest(7, from, to)).Code);
        Assert.Empty(table.Sheets);
    }

    [Fact(DisplayName = "AC-18103.3 92일과 앞날의 예약은 된다")]
    public void AC_18103_3_good_spans()
    {
        using var wire = new Wire(new FakeDriver());
        Assert.Null(wire.Ask(Sheet("visits", "upper", "2026-09-18", "2026-12-18")).Code);
        Assert.Null(wire.Ask(Sheet("rsv", "lower", "2026-12-20", "2027-01-31")).Code);
    }

    [Theory(DisplayName = "AC-18103.1 화면이 날짜를 다르게 바꿨으면 그 표를 넘기지 않고 실패로 답한다")]
    [InlineData("income", "upper", To, To, AutoErrors.UisWrongDay)] // 기간을 넣었는데 하루만 조회됨
    [InlineData("income", "lower", "2026-09-30", To, AutoErrors.UisWrongDay)]
    [InlineData("visits", "lower", "2026-11-11", "2026-11-11", null)] // 아래쪽 표는 골라진 줄의 날만 적힐 수 있다
    [InlineData("rsv", "upper", From, To, null)]
    public void AC_18103_1_changed_dates(string report, string grid, string shownFrom, string shownTo, string? code)
    {
        var driver = new FakeDriver { SheetBook = (_, _, _, _) => AgentKit.SheetFile(shownFrom, shownTo) };
        using var wire = new Wire(driver);
        var got = wire.Ask(Sheet(report, grid));
        Assert.Equal(code, got.Code);
        Assert.Equal(code == null ? 1 : 0, got.Files.Count);
        if (code != null) Assert.Equal(0, got.Pieces);
        Assert.Empty(wire.Left);
    }

    [Fact(DisplayName = "AC-18103.1 조회일이 적히지 않은 표는 그대로 넘기고, 운전기가 날짜 칸이 다르다고 하면 넘기지 않는다")]
    public void AC_18103_1_no_date_label()
    {
        var driver = new FakeDriver { SheetBook = (_, _, _, _) => FakeTable.Book(new string[0], "가나|다라", new[] { "1|2" }) };
        using var wire = new Wire(driver);
        Assert.Single(wire.Ask(Sheet("income", "lower")).Files);
        driver.SheetFail = FstatCodes.DateSet;
        var got = wire.Ask(Sheet("income", "lower"));
        Assert.Equal((AutoErrors.UisDateSet, 0), (got.Code, got.Pieces));
    }

    [Fact(DisplayName = "AC-18103.4 pick은 검색하지 않고 그 줄을 누른 아래 표를 넘긴다")]
    public void AC_18103_4_a_picked_row()
    {
        var driver = new FakeDriver { RowBook = row => AgentKit.SheetFile("2026-11-0" + (row + 1), "2026-11-0" + (row + 1)) };
        using var wire = new Wire(driver);
        var got = wire.Ask(Sheet("visits", "lower", pick: 2));
        Assert.Null(got.Code);
        Assert.Equal(AgentKit.SheetFile("2026-11-03", "2026-11-03"), Assert.Single(got.Files).Bytes);
        Assert.Equal(new[] { $"visits 2 {From}~{To}" }, driver.SheetRows);
        Assert.Empty(driver.Sheets);
        Assert.Contains(got.Progress, p => p.InputAt == 1_700_000_000_002); // 우리가 누른 시각(사람 입력과 가르기)
    }

    [Fact(DisplayName = "AC-18103.4 누를 조건이 안 맞으면 누르지 않고 miss로 답한다")]
    public void AC_18103_4_a_row_that_cannot_be_pressed()
    {
        var driver = new FakeDriver();
        using var wire = new Wire(driver);
        var got = wire.Ask(Sheet("rsv", "lower", pick: 4));
        Assert.Null(got.Code);
        Assert.Empty(got.Files);
        Assert.Equal(AutoErrors.PullRow, Assert.Single(got.Misses).Why);
    }

    [Theory(DisplayName = "AC-18103.5 중간에 실패하면 번호만 답하고 파일이 남지 않는다")]
    [InlineData(FstatCodes.Save, "save-press", "E-AUTO-UIS-SAVE-FILE")]
    [InlineData(FstatCodes.Window, null, "E-AUTO-UIS-WINDOW")]
    [InlineData(FstatCodes.Login, null, "E-AUTO-UIS-LOGIN")]
    [InlineData(null, null, "E-AUTO-AGENT")] // 모르는 예외: 글을 싣지 않는다
    public void AC_18103_5_a_failure_leaves_nothing(string? fail, string? step, string want)
    {
        var driver = new FakeDriver { SheetFail = fail, SheetStep = step };
        if (fail == null) driver.Throw = new InvalidOperationException("C:\\secret\\" + AgentKit.FakeTexts[0]);
        using var wire = new Wire(driver);
        var got = wire.Ask(Sheet("visits", "lower"));
        Assert.Equal((want, 0, 0), (got.Code, got.Pieces, got.Misses.Count));
        Assert.DoesNotContain("secret", string.Join("\n", got.Lines));
        Assert.Empty(wire.Left);
    }

    [Fact(DisplayName = "AC-18103.5 못 지운 엑셀이 있으면 넘기지 않고 남았다고 답한다")]
    public void AC_18103_5_a_held_file_is_not_handed_over()
    {
        var driver = new FakeDriver { Hold = FileShare.Read };
        using var wire = new Wire(driver);
        try
        {
            var got = wire.Ask(Sheet("visits", "lower"));
            Assert.Equal((AutoErrors.UisLeft, 0), (got.Code, got.Pieces));
        }
        finally { foreach (var h in driver.Held) h.Dispose(); }
    }

    [Fact(DisplayName = "AC-18103.5 받는 중에 멈추면 멈춤으로 답하고 파일이 없다. 도는 동안 온 부탁은 바쁨이다")]
    public void AC_18103_5_cancel_while_receiving()
    {
        var driver = new FakeDriver { SheetBlocks = true };
        using var wire = new Wire(driver);
        wire.Send(Sheet("visits", "lower"));
        Assert.True(driver.Blocking.Wait(10000));
        Assert.Equal(AutoErrors.Busy, wire.Ask(PullMessages.RxRequest(8, From, To), 8).Code);
        wire.Send(AgentMessages.Request(11, AgentCommand.Cancel));
        Assert.Equal(AutoErrors.Cancelled, wire.Read(7).Code);
        Assert.Single(driver.Sheets);
        Assert.Empty(wire.Left);
    }

    [Fact(DisplayName = "AC-18103.5 넘기는 중에 멈추면 남은 조각을 보내지 않는다")]
    public void AC_18103_5_cancel_while_handing_over()
    {
        var book = Big(40 * PullMessages.PieceBytes);
        using var wire = new Wire(new FakeDriver { SheetBook = (_, _, _, _) => book });
        wire.Send(Sheet("visits", "lower"));
        var got = wire.Read(7, () => wire.Send(AgentMessages.Request(11, AgentCommand.Cancel)));
        Assert.Equal(AutoErrors.Cancelled, got.Code);
        Assert.Empty(got.Files);
        Assert.InRange(got.Pieces, 1, 39);
    }

    [Fact(DisplayName = "AC-18103.5 관이 끊기면 멈추고 회차 폴더를 지운다")]
    public void AC_18103_5_a_broken_pipe_cancels()
    {
        var driver = new FakeDriver { SheetBlocks = true };
        using var wire = new Wire(driver);
        wire.Send(Sheet("visits", "lower"));
        Assert.True(driver.Blocking.Wait(10000));
        wire.Client.Dispose();
        Assert.True(wire.Ended());
        Assert.True(driver.SawCancel);
        Assert.Empty(wire.Left);
    }

    [Fact(DisplayName = "AC-18103.6 사유 글: 불러오기 것과 ERP 마감 것이 따로 정해져 있다")]
    public void AC_18103_6_reasons()
    {
        Assert.Equal("병원 통계 집계(자동, 엑셀은 읽은 뒤 바로 지움)", FstatNames.PullReason);
        Assert.Equal("ERP 마감일지 집계(자동, 읽은 뒤 바로 지움)", FstatNames.PrivacyReason);
    }

    // ---- 저절로 불러올 때 돌아온 사람(AC-18118.3) ----

    [Theory(DisplayName = "AC-18118.3 since가 있는 부탁만 누르기 바로 앞마다 사람 입력을 본다. 일꾼이 스스로 넣은 입력은 사람이 아니다")]
    [InlineData(1000L, 1000L, null)] // since 뒤 입력 없음
    [InlineData(1000L, 1001L, AutoErrors.NotIdle)] // 검색 도는 사이 사람이 씀
    [InlineData(null, 9000L, null)] // 버튼으로 부른 것은 보지 않는다
    public void AC_18118_3_person_comes_back(long? since, long input, string? code)
    {
        var last = 0L;
        var driver = new FakeDriver();
        driver.Searching = () => last = input;
        using var wire = new Wire(driver, () => last);
        var got = wire.Ask(PullMessages.SheetRequest(7, "visits", "upper", From, To, since: since));
        Assert.Equal(code, got.Code);
        Assert.Equal(code == null ? 1 : 0, driver.Pressed);
        Assert.Equal(code == null ? 1 : 0, got.Files.Count);
        Assert.Empty(wire.Left);
        // 다음 부탁(ERP 회차 포함)에 남지 않는다
        Assert.Null(driver.Interrupted);
    }

    [Theory(DisplayName = "AC-18118.3 일꾼이 누른 뒤 1초 안의 입력은 제 것으로 보고, 그 뒤 입력이면 멈춘다")]
    [InlineData(900, null)]
    [InlineData(1100, AutoErrors.NotIdle)]
    public void AC_18118_3_own_input(int later, string? code)
    {
        var last = 0L;
        var driver = new FakeDriver();
        driver.Searching = () =>
        {
            driver.Sent(1_700_000_000_000);
            last = driver.LastInputAt + later;
        };
        using var wire = new Wire(driver, () => last);
        Assert.Equal(code, wire.Ask(PullMessages.SheetRequest(7, "visits", "upper", From, To, since: 1000)).Code);
    }

    [Fact(DisplayName = "AC-18118.3 처방 환자 줄도 보고, 도중에 [멈추기]로 멈춘 것은 그대로 멈춤이다")]
    public void AC_18118_3_rx_and_cancel()
    {
        var last = 0L;
        var table = Table();
        table.Clicking = () => last = 5000;
        using (var wire = new Wire(table, () => last))
            Assert.Equal(AutoErrors.NotIdle, wire.Ask(PullMessages.RxRequest(7, From, To, since: 1000)).Code);
        Assert.Null(table.Interrupted);

        var others = new FakeDriver { SheetBlocks = true };
        using var stopped = new Wire(others, () => 0);
        stopped.Send(PullMessages.SheetRequest(7, "visits", "upper", From, To, since: 1000));
        Assert.True(others.Blocking.Wait(10000));
        stopped.Send(AgentMessages.Request(11, AgentCommand.Cancel));
        Assert.Equal(AutoErrors.Cancelled, stopped.Read(7).Code);
    }

    [Theory(DisplayName = "AC-18118.3 since 모양이 틀리면 거절한다(다른 부탁에는 없는 칸)")]
    [InlineData("sheet", "0")]
    [InlineData("sheet", "-5")]
    [InlineData("sheet", "\"1000\"")]
    [InlineData("rx", "1.5")]
    [InlineData("export", "1000")]
    public void AC_18118_3_bad_since(string cmd, string since)
    {
        var ask = cmd switch
        {
            "sheet" => PullMessages.SheetRequest(7, "visits", "upper", From, To),
            "rx" => PullMessages.RxRequest(7, From, To),
            _ => AgentMessages.Request(7, AgentCommand.Export, To),
        };
        var parsed = AgentMessages.ParseRequest(ask.Substring(0, ask.Length - 1) + $",\"since\":{since}}}");
        Assert.Null(parsed.Request);
        Assert.Equal(AutoErrors.PipeBad, parsed.Code);
        var good = AgentMessages.ParseRequest(cmd == "rx" ? PullMessages.RxRequest(7, From, To, since: 1234567890123) : PullMessages.SheetRequest(7, "visits", "upper", From, To, since: 1234567890123));
        Assert.Equal(1234567890123, good.Request!.Since);
    }

    // ---- 처방 환자 줄(REQ-18104) ----

    private static FakeTable.Row R(string code, string name, params (long, double)[] patients) => new() { Code = code, Name = name, Patients = patients };

    /// <summary>줄마다 이름 · 총투여량 · 환자가 다른 표. 볼 줄만 바꿔 넣는다</summary>
    private static FakeTable Table(int count = 45, params (int At, FakeTable.Row Row)[] put)
    {
        var rows = Enumerable.Range(0, count).Select(i => R("C" + i, "처방 " + i, (1000 + i, 1), (2000 + i, i + 1))).ToList();
        foreach (var (at, row) in put) rows[at] = row;
        return new FakeTable(rows);
    }

    private static Got Rx(FakeTable table, params string[] codes)
    {
        using var wire = new Wire(table);
        var got = wire.Ask(PullMessages.RxRequest(7, From, To, codes));
        Assert.Empty(wire.Left);
        // 넘긴 환자 줄은 모두 그 코드의 줄이다: 다른 처방의 환자가 하나도 섞이지 않는다
        foreach (var file in got.Files.Skip(1))
        {
            var row = table.Rows.Single(r => r.Code == file.Code);
            Assert.Equal((row.Name, (double?)row.Qty), (file.Name, file.Qty));
            var text = Encoding.UTF8.GetString(file.Bytes);
            Assert.All(row.Patients, p => Assert.Contains($"<tr><td>{p.Chart}</td>", text));
            Assert.All(table.Rows.Where(r => r != row).SelectMany(r => r.Patients).Where(p => row.Patients.All(q => q.Chart != p.Chart)),
                p => Assert.DoesNotContain($"<tr><td>{p.Chart}</td>", text));
        }
        return got;
    }

    [Fact(DisplayName = "AC-18104.1 위 표를 통째로 넘긴 뒤 줄마다 눌러 환자 줄 표를 코드 · 이름 · 총투여량과 넘긴다")]
    public void AC_18104_1_every_row_of_a_span()
    {
        var table = Table();
        var got = Rx(table);
        Assert.Null(got.Code);
        Assert.Empty(got.Misses);
        Assert.Equal(new[] { $"rx upper {From}~{To}" }, table.Sheets);
        Assert.Equal(table.TopFile(), got.Files[0].Bytes);
        Assert.Null(got.Files[0].Code);
        Assert.Equal(table.Rows.Select(r => r.Code), got.Files.Skip(1).Select(f => f.Code));
        // 진행: 위 표 하나 + 줄 수. 우리가 누른 시각도 간다
        Assert.Equal((46, 46), (got.Progress.Last().Done, got.Progress.Last().Total));
        Assert.Contains(got.Progress, p => p.InputAt == 1_700_000_000_001);
        Assert.Equal(table.Exports.Count, table.Slips); // 아래 두 표는 불러오기 사유 글로만
    }

    [Fact(DisplayName = "AC-18104.1 아래 표가 늦게 바뀌어도 바뀐 것을 본 뒤에만 넘긴다")]
    public void AC_18104_1_a_slow_screen()
    {
        var table = Table(8);
        table.Lag = 1;
        var got = Rx(table);
        Assert.Empty(got.Misses);
        Assert.Equal(8, got.Files.Count - 1);
    }

    [Fact(DisplayName = "AC-18104.1 처방이 한 줄뿐인 표도 눌러 확인하고 넘긴다")]
    public void AC_18104_1_a_single_row()
    {
        var table = Table(1);
        Assert.Equal(new[] { null, "C0" }, Rx(table).Files.Select(f => f.Code));
        Assert.Single(table.Clicks);
        // 처방이 하나도 없으면 위 표만 넘긴다
        var none = Table(0);
        var got = Rx(none);
        Assert.Null(got.Code);
        Assert.Single(got.Files);
        Assert.Empty(none.Clicks);
    }

    [Fact(DisplayName = "AC-18104.1 왼쪽 표의 날이 기간 밖이거나 합이 위 표와 다르면 넘기지 않고 다음 줄로 간다")]
    public void AC_18104_1_a_left_table_that_does_not_fit()
    {
        var outside = Table(12);
        outside.Outside = line => line == 5;
        var got = Rx(outside);
        Assert.Null(got.Code);
        Assert.Equal((11, "C5", "처방 5", AutoErrors.PullUnsure), (got.Files.Count - 1, Assert.Single(got.Misses).Code, got.Misses[0].Name, got.Misses[0].Why));

        var moved = Table(12); // 검색한 뒤 처방이 더 들어감(진료 중)
        moved.Since = line => line is 3 or 7 ? 1 : 0;
        got = Rx(moved);
        Assert.Equal(new[] { "C3", "C7" }, got.Misses.Select(m => m.Code));
        Assert.All(got.Misses, m => Assert.Equal(AutoErrors.PullUnsure, m.Why));
        Assert.Equal(10, got.Files.Count - 1);
    }

    [Fact(DisplayName = "AC-18104.1 환자 줄 표만 늦게 바뀌면 다른 처방의 환자 줄을 넘기지 않는다")]
    public void AC_18104_1_a_late_right_table()
    {
        var late = Table(8);
        late.RightLag = 1; // 한 번 더 받으면 맞다
        Assert.Equal(8, Rx(late).Files.Count - 1);

        // 끝내 안 바뀜: 이름이 다른 줄도, 이름이 같고 양만 다른 옆줄도
        var stuck = Table(8, (2, R("A", "도수 치료", (1, 3))), (3, R("B", "도수 치료", (2, 5))));
        stuck.RightLag = 9;
        var got = Rx(stuck, "A", "B");
        Assert.Null(got.Code);
        Assert.Single(got.Files);
        Assert.Equal(new[] { "A", "B" }, got.Misses.Select(m => m.Code));
        Assert.All(got.Misses, m => Assert.Equal(AutoErrors.PullUnsure, m.Why));
    }

    [Theory(DisplayName = "AC-18104.1 위 표의 조회일이 부탁한 기간과 다르거나 처방 표가 아니면 아무것도 넘기지 않고 실패로 끝난다")]
    [InlineData("[조회일] " + To + " ~ " + To, "코드|처방명칭|총투여량|총액", AutoErrors.UisWrongDay)]
    [InlineData("[조회일] " + From + " ~ " + To, "가나|다라|마바|사아", AutoErrors.UisFormat)]
    public void AC_18104_1_a_top_table_that_is_not_ours(string label, string header, string want)
    {
        using var wire = new Wire(new FakeDriver { SheetBook = (_, _, _, _) => FakeTable.Book(new[] { label }, header, new[] { "A|처방|1|100" }) });
        var got = wire.Ask(PullMessages.RxRequest(7, From, To));
        Assert.Equal((want, 0), (got.Code, got.Pieces));
    }

    [Fact(DisplayName = "AC-18104.2 이름 · 양이 같은 두 줄도 앞뒤의 하나뿐인 줄로 자리가 정해지면 제 환자 줄로 넘긴다")]
    public void AC_18104_2_twins_that_can_be_told_apart()
    {
        var table = Table(12, (4, R("A", "씨암 주사", (1, 4))), (5, R("B", "씨암 주사", (2, 4))));
        var got = Rx(table);
        Assert.Empty(got.Misses);
        Assert.Equal(12, got.Files.Count - 1);
    }

    [Fact(DisplayName = "AC-18104.2 정하지 못한 겹치는 코드는 miss(코드 · 이름 · 까닭)로 알리고 다음 줄로 간다")]
    public void AC_18104_2_twins_that_cannot_be_told_apart()
    {
        // 하나뿐인 줄이 없다: 셋 다 겹침
        var all = new FakeTable(new[] { R("A", "씨암 주사", (1, 4)), R("B", "씨암 주사", (2, 4)), R("C", "씨암 주사", (3, 4)) });
        var got = Rx(all);
        Assert.Null(got.Code);
        Assert.Single(got.Files);
        Assert.Equal(new[] { "A", "B", "C" }, got.Misses.Select(m => m.Code));
        Assert.All(got.Misses, m => Assert.Equal(("씨암 주사", AutoErrors.PullTwin), (m.Name, m.Why)));
        Assert.DoesNotContain(all.Exports, e => e.Patients);

        // 겹치는 줄을 누를 때마다 표가 밀린다: 쌍둥이의 환자 줄을 넘기지 않고(Rx가 봄), 다음 줄은 받는다
        var moved = Table(60, (4, R("A", "씨암 주사", (1, 4))), (5, R("B", "씨암 주사", (2, 4))));
        moved.Drift = n => n < 9 ? 1 : 0;
        got = Rx(moved, "A", "B", "C30");
        Assert.Null(got.Code);
        Assert.Contains("C30", got.Files.Select(f => f.Code));
        Assert.All(got.Misses, m => Assert.Equal(AutoErrors.PullTwin, m.Why));
    }

    [Fact(DisplayName = "AC-18104.2 누르지 못한 줄은 까닭과 함께 miss이고, 누를 수 없는 채면 남은 줄도 기다리지 않고 miss다")]
    public void AC_18104_2_rows_that_cannot_be_pressed()
    {
        var one = Table(12);
        one.Stuck = line => line == 6;
        var got = Rx(one);
        Assert.Equal(("C6", AutoErrors.PullRow), (Assert.Single(got.Misses).Code, got.Misses[0].Why));
        Assert.Equal(11, got.Files.Count - 1);

        var busy = Table(12);
        busy.ClickWorks = false;
        got = Rx(busy);
        Assert.Null(got.Code);
        Assert.Equal(12, got.Misses.Count);
        Assert.All(got.Misses, m => Assert.Equal(AutoErrors.PullRow, m.Why));
        Assert.InRange(busy.Clicks.Count, 1, 3);
        Assert.Equal((13, 13), (got.Progress.Last().Done, got.Progress.Last().Total));

        var noBar = Table(60); // 밀림 막대가 없음: 보이는 줄은 받는다
        noBar.BarWorks = false;
        got = Rx(noBar, "C3", "C50");
        Assert.Equal(new[] { null, "C3" }, got.Files.Select(f => f.Code));
        Assert.Equal(("C50", AutoErrors.PullRow), (Assert.Single(got.Misses).Code, got.Misses[0].Why));
    }

    [Fact(DisplayName = "AC-18104.2 받기를 띄엄띄엄 못 해도 그 줄만 miss이고, 받다 남은 파일은 없다")]
    public void AC_18104_2_scattered_failures_do_not_end_the_walk()
    {
        var table = Table(30);
        table.FailExport = n => n % 15 == 14 ? FstatCodes.Save : null;
        var got = Rx(table);
        Assert.Null(got.Code);
        Assert.InRange(got.Misses.Count, 3, 6);
        Assert.Equal(30, got.Misses.Count + got.Files.Count - 1);

        var window = Table(30); // 모르는 창이 떠 있음: 몇 번 보고 그만한다
        window.FailExport = _ => FstatCodes.Window;
        got = Rx(window);
        Assert.Equal(30, got.Misses.Count);
        Assert.InRange(window.Exports.Count, 1, 3);
    }

    [Fact(DisplayName = "AC-18104.2 아래 표를 도무지 못 받는 줄이 있어도 나머지 줄은 받고, 그 뒤 겹치는 줄은 짐작하지 않는다")]
    public void AC_18104_2_a_broken_row_does_not_end_the_walk()
    {
        var table = Table(20, (12, R("A", "씨암 주사", (1, 4))), (13, R("B", "씨암 주사", (2, 4))));
        table.Broken = line => line == 5;
        var got = Rx(table);
        Assert.Null(got.Code);
        Assert.Contains("C5", got.Misses.Select(m => m.Code));
        Assert.Equal(new[] { "A", "B" }, got.Misses.Where(m => m.Why == AutoErrors.PullTwin).Select(m => m.Code));
        Assert.InRange(got.Misses.Count, 3, 4);
        Assert.Equal(20, got.Misses.Count + got.Files.Count - 1);
    }

    [Theory(DisplayName = "AC-18104.2 회차를 멈추는 번호면 남은 줄을 miss로 지어내지 않고 실패로 끝난다")]
    [InlineData(FstatCodes.Login, "E-AUTO-UIS-LOGIN")]
    [InlineData(FstatCodes.Backup, "E-AUTO-UIS-BACKUP")]
    [InlineData(FstatCodes.Cancelled, "E-AUTO-CANCELLED")]
    public void AC_18104_2_stopping_codes(string code, string want)
    {
        var table = Table(12);
        table.FailExport = n => n == 9 ? code : null;
        var got = Rx(table);
        Assert.Equal(want, got.Code);
        Assert.Empty(got.Misses);
        Assert.InRange(got.Files.Count, 2, 6);
        Assert.Equal(10, table.Exports.Count);
    }

    [Fact(DisplayName = "AC-18104.3 codes가 오면 그 코드의 줄만 환자 줄을 받고 위 표는 통째로 넘긴다")]
    public void AC_18104_3_only_the_asked_codes()
    {
        var table = Table(45, (40, R("CRYO*ESWT10 00", "충격파", (7, 3))));
        var got = Rx(table, "c3", "cryo*eswt1000", "없는코드");
        Assert.Null(got.Code);
        Assert.Empty(got.Misses);
        Assert.Equal(new[] { null, "C3", "CRYO*ESWT10 00" }, got.Files.Select(f => f.Code));
        Assert.Equal(table.TopFile(), got.Files[0].Bytes);
        Assert.Equal(new[] { 3, 40 }, table.Exports.Where(e => e.Patients).Select(e => e.Line).Distinct());
        Assert.Equal(3, got.Progress.Last().Total);
    }

    [Theory(DisplayName = "AC-18104.2 겹치는 이름 · 늦게 바뀌는 표 · 못 받는 줄을 마구 섞어도 다른 처방의 환자 줄은 한 번도 넘기지 않는다")]
    [InlineData(20261222, 0)] // 제때 바뀌는 화면
    [InlineData(20261223, 1)] // 늦게 바뀌거나 한 박자 늦은 화면 · 못 받는 줄 · 진료 중에 바뀐 줄
    public void AC_18104_2_never_another_prescription(int seed, int bad)
    {
        var random = new Random(seed);
        int given = 0, missed = 0;
        var temp = AgentKit.NewTemp();
        try
        {
            using var run = AgentKit.Folders(temp).Create();
            for (var round = 0; round < 40; round++)
            {
                var count = random.Next(1, 90);
                var rows = Enumerable.Range(0, count).Select(i => random.Next(4) == 0
                    ? R("C" + i, "겹침 " + random.Next(3), (10000 + i, random.Next(1, 4)))
                    : R("C" + i, "처방 " + i, (10000 + i, 1), (20000 + i, 2))).ToList();
                var table = new FakeTable(rows) { Page = random.Next(35, 38), Arrow = random.Next(1, 4) };
                if (bad == 1)
                {
                    table.Lag = random.Next(0, 3);
                    table.RightLag = random.Next(0, 3);
                    table.Behind = random.Next(6) == 0;
                    var (broken, moved, outside) = (random.Next(count * 2), random.Next(count * 2), random.Next(count * 2));
                    table.Broken = line => line == broken;
                    table.Since = line => line == moved ? 1 : 0;
                    table.Outside = line => line == outside;
                }
                (table.From, table.To) = (From, To);
                var lines = ((ErpAuto.Uis.RxRead)ErpAuto.Uis.UisErpRead.ReadCodes(table.TopFile(), AgentKit.Today, new ErpAuto.Uis.YmdSpan(From, To)).Read!).Lines;
                var seen = new List<int>();
                RxPatients.Pull(table, run, From, To, lines, Enumerable.Range(0, count).ToList(), CancellationToken.None, _ => { }, (i, bytes, why) =>
                {
                    seen.Add(i);
                    Assert.Equal(bytes == null, why != null);
                    if (bytes == null) { missed++; return; }
                    given++;
                    Assert.Contains($"<tr><td>{10000 + i}</td>", Encoding.UTF8.GetString(bytes));
                });
                Assert.Equal(Enumerable.Range(0, count), seen);
            }
            Assert.Empty(Directory.GetFiles(run.Path));
        }
        finally { AgentKit.Wipe(temp); }
        Assert.True(given > missed * (bad == 1 ? 1 : 20), $"넘긴 표 {given} · 못 넘긴 줄 {missed}");
    }

    [Fact(DisplayName = "AC-18104.4 하루짜리 규칙 셈은 지금 길 그대로다(한도 10분 · 불러오기 사유 글을 쓰지 않음)")]
    public void AC_18104_4_the_one_day_walk_is_unchanged()
    {
        Assert.Equal(10, RxPatients.Limit.TotalMinutes);
        Assert.Equal(6, RxPatients.ExtraLimit.TotalMinutes);
        var table = Table(12, (3, R("OWN", "씨암 주사", (1, 1), (2, 1))), (7, R("WITH", "조영제", (2, 3))));
        var temp = AgentKit.NewTemp();
        try
        {
            using var run = AgentKit.Folders(temp).Create();
            var rule = new ErpAuto.Uis.RxRule("carm", "OWN", new[] { "WITH" }, false);
            Assert.Equal(1, Assert.Single(RxPatients.Run(table, run, AgentKit.Day, table.Lines(), new[] { rule }, CancellationToken.None)).Qty);
        }
        finally { AgentKit.Wipe(temp); }
        Assert.NotEmpty(table.Exports);
        Assert.Equal(0, table.Slips);
        Assert.Empty(table.Sheets);
    }

    // ---- 울타리 ----

    [Fact(DisplayName = "AC-18101.5 일꾼과 일꾼이 싣는 것에는 네트워크 코드가 없다")]
    public void AC_18101_5_no_network_in_the_agent()
    {
        var agent = typeof(AgentSession).Assembly;
        var own = new[] { agent }.Concat(agent.GetReferencedAssemblies().Where(a => a.Name.StartsWith("ErpAuto.", StringComparison.Ordinal)).Select(Assembly.Load)).ToList();
        Assert.Equal(new[] { "ErpAuto.Core", "ErpAuto.Fstat", "ErpAuto.Uis", "ErpAutoAgent" }, own.Select(a => a.GetName().Name).OrderBy(n => n, StringComparer.Ordinal));
        Assert.All(own, a => Assert.DoesNotContain(a.GetReferencedAssemblies(), r => r.Name.StartsWith("System.Net", StringComparison.Ordinal)));
        // 창구(127.0.0.1:47614)는 트레이에만 있다
        foreach (var name in new[] { "ErpAuto.Agent", "ErpAuto.Core", "ErpAuto.Fstat", "ErpAuto.Uis" })
            foreach (var file in Directory.GetFiles(Path.Combine(AgentKit.Root(), "helper", "src", name), "*.cs"))
                Assert.DoesNotMatch(@"System\.Net\.\w|HttpListener|HttpClient|WebSocket|TcpClient|TcpListener|47614", File.ReadAllText(file));
    }
}
