using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using ErpAuto.Agent;
using ErpAuto.Core.Contracts;
using ErpAuto.Fstat;
using ErpAuto.Tray.Run;
using ErpAuto.Uis;
using ErpAuto.Windows.Tests.Agent;
using ErpAuto.Windows.Tests.TrayRun;
using Xunit;

namespace ErpAuto.Windows.Tests.CodesYear;

/// <summary>의사랑 코드 전부 가져오기 · 엑셀에서 불러오기(spec erp-auto TASK-17). 의사랑 흉내 프로그램은 켜지 않는다. 값은 모두 지어낸 것</summary>
public class CodesYearTests
{
    private const string Today = "2026-12-19";
    /// <summary>나눠 받기 전에 앞 검색 · 모르는 창이 끝나기를 기다리는 시간</summary>
    private static readonly TimeSpan Settle = TimeSpan.FromMinutes(5);

    // ---- 일꾼: 1년 한 번 → 안 되면 3개월씩 ----

    private static ErpUisFile Read(byte[] bytes, string from, string to) => AgentKit.FakeReader(bytes, to);

    private static YearRead Year(FakeDriver driver, List<(int done, int total)>? steps = null, CancellationToken cancel = default, SpanReader? reader = null, int days = 365)
    {
        var temp = AgentKit.NewTemp();
        using var run = AgentKit.Folders(temp).Create();
        try
        {
            return ExportRun.Year(driver, run, reader ?? Read, Today, days, cancel, (done, total, report, at) => { Assert.Equal(2, report); steps?.Add((done, total)); });
        }
        finally
        {
            Assert.Empty(Directory.GetFiles(run.Path)); // 받은 엑셀은 남지 않는다(AC-17012.3)
        }
    }

    [Fact]
    public void AC_17015_9_one_search_covers_the_last_365_days()
    {
        var driver = new FakeDriver();
        var steps = new List<(int, int)>();
        var read = Year(driver, steps);
        var span = Assert.Single(driver.Spans);
        Assert.Equal(("2025-12-19", "2026-12-18", TimeSpan.FromMinutes(5), TimeSpan.Zero), span);
        Assert.Equal(("2025-12-19", "2026-12-18"), (read.From, read.To));
        Assert.Equal("MM001", Assert.Single(read.Rows).Code);
        Assert.Empty(read.Missing);
        Assert.Null(read.Code);
        Assert.Equal(new[] { (0, 1), (1, 1) }, steps);
    }

    [Theory]
    [InlineData(FstatCodes.Slow)]
    [InlineData(FstatCodes.DateSet)]
    [InlineData(FstatCodes.Window)]
    [InlineData(FstatCodes.Screen)]
    public void AC_17015_9_a_failed_year_is_split_into_four_quarters_and_merged(string code)
    {
        var driver = new FakeDriver
        {
            SpanFail = (from, to) => from == "2025-12-19" && to == "2026-12-18" ? code : null,
            SpanRows = (from, to) => new[] { new RxLine("SAME", "같은 코드", 1, 100), new RxLine("Q" + to.Substring(5, 2), "그때 코드", 1, 10) },
        };
        var steps = new List<(int, int)>();
        var read = Year(driver, steps);
        Assert.Equal(new[]
        {
            ("2025-12-19", "2026-12-18", TimeSpan.FromMinutes(5), TimeSpan.Zero),
            ("2026-09-19", "2026-12-18", TimeSpan.FromMinutes(3), Settle),
            ("2026-06-20", "2026-09-18", TimeSpan.FromMinutes(3), Settle),
            ("2026-03-21", "2026-06-19", TimeSpan.FromMinutes(3), Settle),
            ("2025-12-19", "2026-03-20", TimeSpan.FromMinutes(3), Settle),
        }, driver.Spans);
        Assert.Equal(new[] { "Q03", "Q06", "Q09", "Q12", "SAME" }, read.Rows.Select(r => r.Code).OrderBy(c => c, StringComparer.Ordinal));
        Assert.Equal(4, read.Rows.Single(r => r.Code == "SAME").Qty);
        Assert.Empty(read.Missing);
        Assert.Null(read.Code);
        Assert.Equal(new[] { (0, 1), (0, 4), (1, 4), (2, 4), (3, 4), (4, 4) }, steps);
    }

    [Fact]
    public void AC_17015_9_quarters_that_fail_are_named_and_the_rest_is_kept()
    {
        var driver = new FakeDriver { SpanFail = (from, to) => from == "2025-12-19" && to == "2026-12-18" ? FstatCodes.Slow : from == "2026-03-21" ? FstatCodes.DateSet : null };
        var read = Year(driver);
        Assert.Equal(("2026-03-21", "2026-06-19"), (Assert.Single(read.Missing).From, read.Missing[0].To));
        Assert.Equal("E-AUTO-UIS-DATE-SET", read.Code);
        Assert.Single(read.Rows);
        Assert.Equal(2, driver.Spans.Count(s => s.From == "2026-03-21")); // 끝에 한 번 더 해 본 뒤에만 못 받은 때
    }

    [Fact]
    public void AC_17015_9_nothing_received_ends_with_the_last_code()
    {
        var driver = new FakeDriver { SpanFail = (from, to) => to == "2026-12-18" ? FstatCodes.Slow : FstatCodes.DateSet };
        Assert.Equal("E-AUTO-UIS-DATE-SET", Assert.Throws<AgentException>(() => Year(driver)).Code);
        Assert.Equal(9, driver.Spans.Count);
    }

    [Fact]
    public void AC_17015_9_a_quarter_that_failed_once_is_received_again_at_the_end()
    {
        var tries = 0;
        var driver = new FakeDriver
        {
            SpanFail = (from, to) => from == "2025-12-19" && to == "2026-12-18" ? FstatCodes.Slow : from == "2026-03-21" && tries++ == 0 ? FstatCodes.Save : null,
            SpanRows = (from, to) => new[] { new RxLine("Q" + to.Substring(5, 2), "그때 코드", 1, 10) },
        };
        var read = Year(driver);
        Assert.Equal(new[] { "Q03", "Q06", "Q09", "Q12" }, read.Rows.Select(r => r.Code).OrderBy(c => c, StringComparer.Ordinal));
        Assert.Empty(read.Missing);
        Assert.Null(read.Code);
    }

    [Theory]
    [InlineData(FstatCodes.Login, "E-AUTO-UIS-LOGIN")]
    [InlineData(FstatCodes.Backup, "E-AUTO-UIS-BACKUP")]
    [InlineData(FstatCodes.Cancelled, "E-AUTO-CANCELLED")]
    public void AC_17015_9_login_backup_and_stop_are_not_split(string code, string want)
    {
        var driver = new FakeDriver { SpanFail = (_, _) => code };
        Assert.Equal(want, Assert.Throws<AgentException>(() => Year(driver)).Code);
        Assert.Single(driver.Spans);
    }

    [Fact]
    public void AC_17015_9_login_lost_in_the_middle_drops_everything()
    {
        var driver = new FakeDriver { SpanFail = (from, to) => from == "2025-12-19" && to == "2026-12-18" ? FstatCodes.Slow : from == "2026-03-21" ? FstatCodes.Login : null };
        Assert.Equal("E-AUTO-UIS-LOGIN", Assert.Throws<AgentException>(() => Year(driver)).Code);
        Assert.Equal(4, driver.Spans.Count);
    }

    [Fact]
    public void AC_17015_9_a_year_without_any_code_is_received_not_failed()
    {
        var none = new FakeDriver { SpanRows = (_, _) => new RxLine[0] };
        Assert.Equal("E-AUTO-NO-VALUES", Assert.Throws<AgentException>(() => Year(none)).Code);
        Assert.Single(none.Spans); // 0건이면 나눠 받지 않는다
        // 나눠 받을 때 0건인 석 달은 못 받은 때가 아니다
        var opened = new FakeDriver
        {
            SpanFail = (from, to) => from == "2025-12-19" && to == "2026-12-18" ? FstatCodes.Slow : null,
            SpanRows = (from, to) => from == "2026-09-19" ? new[] { new RxLine("MM001", "물리치료", 2, 5000) } : new RxLine[0],
        };
        var read = Year(opened);
        Assert.Empty(read.Missing);
        Assert.Single(read.Rows);
    }

    [Fact]
    public void AC_17015_10_more_than_five_thousand_codes_are_cut_from_the_smallest_and_counted()
    {
        var driver = new FakeDriver { SpanRows = (_, _) => Enumerable.Range(0, 5003).Select(i => new RxLine("Z" + i.ToString("D5"), new string('가', 90), 1, 10_000 - i)).ToArray() };
        var read = Year(driver);
        Assert.Equal((5000, 3), (read.Rows.Count, read.Cut));
        Assert.Equal("Z00000", read.Rows[0].Code);
        Assert.Equal(40, read.Rows[0].Name.Length);
        var line = AgentMessages.YearReply(7, read.From, read.To, read.Rows, read.Missing, read.Code, read.Cut);
        Assert.True(Encoding.UTF8.GetByteCount(line) + 1 <= PipeLine.ReplyMax);
        Assert.Equal(3, AgentMessages.ParseReply(line)!.Cut);
    }

    [Fact]
    public void AC_17015_9_a_search_that_never_ends_stops_the_rest()
    {
        var driver = new FakeDriver { SpanFail = (_, _) => FstatCodes.Slow, SpanStep = "busy" };
        Assert.Equal("E-AUTO-UIS-SLOW", Assert.Throws<AgentException>(() => Year(driver)).Code);
        Assert.Equal(2, driver.Spans.Count);
    }

    [Fact]
    public void AC_17015_9_files_left_by_a_failed_search_are_removed_before_the_next_one()
    {
        var seen = new List<int>();
        FakeDriver driver = null!;
        driver = new FakeDriver { SpanLeaves = true, SpanFail = (from, to) => from == "2025-12-19" && to == "2026-12-18" ? FstatCodes.Save : null };
        Assert.Single(Year(driver).Rows); // 끝에 빈 폴더인지는 Year가 본다
    }

    [Fact]
    public void AC_17015_9_a_file_of_another_span_is_not_used()
    {
        ErpUisFile Wrong(byte[] bytes, string from, string to) => from == "2025-12-19" && to == "2026-12-18" ? ErpUisFile.Refused("E-AUTO-UIS-WRONG-DAY", "rx", null) : Read(bytes, from, to);
        var driver = new FakeDriver();
        Assert.Single(Year(driver, reader: Wrong).Rows);
        Assert.Equal(5, driver.Spans.Count);
    }

    // ---- 엑셀 읽기 ----

    private static byte[] Book(string label, params string[] rows) => Encoding.UTF8.GetBytes(
        "<html><meta charset=\"utf-8\"><table><tr><td>" + label + "</td></tr><tr><td>코드</td><td>처방명칭</td><td>총투여량</td><td>총액</td></tr>"
        + string.Concat(rows.Select(r => "<tr><td>" + string.Join("</td><td>", r.Split('|')) + "</td></tr>")) + "</table></html>");

    [Fact]
    public void AC_17015_9_the_year_file_must_say_the_asked_span()
    {
        var bytes = Book("[조회일] 2025-12-19 ~ 2026-12-18", "MM001|물리치료|1,204|3,000,000", "AA222|주사|3.5|70,000");
        var ok = UisErpRead.ReadCodes(bytes, Today, new YmdSpan("2025-12-19", "2026-12-18"));
        Assert.Equal("read", ok.Status);
        Assert.Equal(new[] { "MM001", "AA222" }, ((RxRead)ok.Read!).Rows.Select(r => r.Code));
        Assert.Equal("E-AUTO-UIS-WRONG-DAY", UisErpRead.ReadCodes(bytes, Today, new YmdSpan("2026-09-19", "2026-12-18")).Code);
        Assert.NotEqual("read", UisErpRead.ReadCodes(Book("기간 없음", "MM001|물리치료|1|1"), Today, new YmdSpan("2025-12-19", "2026-12-18")).Status);
    }

    [Fact]
    public void AC_17015_9_a_strange_line_is_skipped_alone()
    {
        var strange = new string('9', 300);
        var file = UisErpRead.ReadCodes(Book("[조회일] 2026-12-18 ~ 2026-12-18", strange + "|이상한 줄|1|1", "MM001|물리치료|1|1"), Today, null);
        Assert.Equal("MM001", Assert.Single(((RxRead)file.Read!).Rows).Code);
    }

    // ---- 트레이: codes.json ----

    private static CodeRow Row(string code, string name = "주사", double qty = 1, long amount = 0) => new() { Code = code, Name = name, Qty = qty, Amount = amount };

    private static UiCommand All(int days = 365) => new() { Kind = UiCommandKind.AllCodes, Span = days };

    private static AgentReply YearOk(params CodeRow[] rows) => new() { Ok = true, From = "2025-12-18", To = "2026-12-17", Rows = rows };

    [Fact]
    public void AC_17015_10_year_codes_join_the_list_and_never_touch_the_picked_codes()
    {
        var rig = new Rig { OwnSchedule = false };
        rig.Agent.Answer = (cmd, date) => cmd == AgentCommand.CodesYear ? YearOk(Row("OLD1", qty: 900), Row("INJ9", "새 이름", 50)) : new AgentReply { Ok = true, Date = "2026-12-18", Rows = new[] { Row("INJ9", "주사", 3) } };
        rig.Engine.Handle(UiCommand.Of(UiCommandKind.RefreshCodes));
        var before = rig.Store.ReadSettings().CodesJson;
        rig.Engine.Handle(All());
        Assert.Equal(new[] { "INJ9", "OLD1" }, rig.Last!.Codes.Select(c => c.Code));
        Assert.Equal((false, 3d), (rig.Last.Codes[0].Old, rig.Last.Codes[0].Qty)); // 최근 30일 것은 30일 양 그대로
        Assert.True(rig.Last.Codes[1].Old);
        Assert.Equal((CodesNoteKind.Done, 2, 1), (rig.Last.CodesNote!.Kind, rig.Last.CodesNote.Count, rig.Last.CodesNote.Added));
        Assert.Equal(before, rig.Store.ReadSettings().CodesJson);
        Assert.Equal(365, rig.Last.CodesDays);
        Assert.Equal((AgentCommand.CodesYear, "365"), rig.Agent.Calls.Last());

        // 날마다 받는 것이 전부 받은 목록을 지우지 않고, 다시 받아도 없어지지 않는다
        rig.Engine.Handle(UiCommand.Of(UiCommandKind.RefreshCodes));
        Assert.Contains(rig.Last!.Codes, c => c.Code == "OLD1");
        rig.Agent.Answer = (cmd, date) => YearOk(Row("NEW2"));
        rig.Engine.Handle(All());
        Assert.Equal(new[] { "INJ9", "NEW2", "OLD1" }, rig.Last!.Codes.Select(c => c.Code).OrderBy(c => c, StringComparer.Ordinal));
    }

    [Fact]
    public void AC_17015_10_year_codes_stay_after_thirty_days()
    {
        var json = CodesFile.PutAll(null, new[] { Row("OLD1") }, 365, "2026-01-01", out var added);
        Assert.Equal(1, added);
        json = CodesFile.Put(json, "2026-12-18", new[] { new DayCode("INJ9", "주사", 3, 0) }, Today);
        Assert.Equal(new[] { "INJ9", "OLD1" }, CodesFile.Group(json, Today, out var at).Select(c => c.Code));
        Assert.Equal("2026-12-18", at);
    }

    [Fact]
    public void AC_17015_13_partial_and_failed_years_say_so_and_keep_the_list()
    {
        var rig = new Rig { OwnSchedule = false };
        var part = YearOk(Row("A1"));
        part.Missing = new[] { new DaySpan("2026-03-20", "2026-06-18") };
        part.Code = AutoErrors.UisSlow;
        rig.Agent.Answer = (_, _) => part;
        rig.Engine.Handle(All());
        Assert.Equal((CodesNoteKind.Part, "2026-03-20"), (rig.Last!.CodesNote!.Kind, rig.Last.CodesNote.Missing.Single().From));
        Assert.Equal(0, rig.Last.CodesDays);
        Assert.Equal("A1", Assert.Single(rig.Last.Codes).Code);

        // [멈추기]였어도 엑셀이 남았을 수 있으면 그 번호로(AC-17012.6)
        rig.Agent.Answer = (_, _) => new AgentReply { Ok = false, Code = AutoErrors.UisLeft };
        rig.Engine.Handle(All());
        Assert.Equal(AutoErrors.UisLeft, rig.Last!.CodesNote!.Code);
        rig.Agent.Answer = (_, _) => new AgentReply { Ok = false, Code = AutoErrors.UisLogin };
        rig.Engine.Handle(All());
        Assert.Equal((CodesNoteKind.Fail, AutoErrors.UisLogin), (rig.Last!.CodesNote!.Kind, rig.Last.CodesNote.Code));
        Assert.Equal(UisLink.NotLoggedIn, rig.Last.Uis);
        Assert.Equal("A1", Assert.Single(rig.Last.Codes).Code);
        Assert.Null(rig.Last.CodesRun);
    }

    // ---- 기간 고르기 · 총액 · 대소문자 ----

    [Theory]
    [InlineData(30, "2026-11-19")]
    [InlineData(91, "2026-09-19")]
    public void AC_17015_15_a_short_period_is_one_search_and_one_more_try(int days, string from)
    {
        var tries = 0;
        var driver = new FakeDriver { SpanFail = (_, _) => tries++ == 0 ? FstatCodes.Slow : null };
        var steps = new List<(int, int)>();
        var read = Year(driver, steps, days: days);
        Assert.Equal(new[] { (from, "2026-12-18", TimeSpan.FromMinutes(3), TimeSpan.Zero), (from, "2026-12-18", TimeSpan.FromMinutes(3), Settle) }, driver.Spans);
        Assert.Equal((from, "2026-12-18"), (read.From, read.To));
        Assert.Empty(read.Missing);
        Assert.Null(read.Code);
        Assert.Equal(new[] { (0, 1), (1, 1) }, steps);

        var never = new FakeDriver { SpanFail = (_, _) => FstatCodes.DateSet };
        Assert.Equal("E-AUTO-UIS-DATE-SET", Assert.Throws<AgentException>(() => Year(never, days: days)).Code);
        Assert.Equal(2, never.Spans.Count);
    }

    [Fact]
    public void AC_17015_15_a_short_period_keeps_the_year_codes()
    {
        var rig = new Rig { OwnSchedule = false };
        rig.Agent.Answer = (_, _) => YearOk(Row("OLD1"));
        rig.Engine.Handle(All());
        rig.Agent.Answer = (_, _) => YearOk(Row("NEW2"));
        rig.Engine.Handle(All(30));
        Assert.Equal((AgentCommand.CodesYear, "30"), rig.Agent.Calls.Last());
        Assert.Equal(new[] { "NEW2", "OLD1" }, rig.Last!.Codes.Select(c => c.Code));
        Assert.Equal((30, 30), (rig.Last.CodesDays, rig.Last.CodesNote!.Days));
    }

    [Fact]
    public void AC_17015_14_upper_and_lower_case_codes_are_one_with_both_sums()
    {
        var book = Book("[조회일] 2026-12-20 ~ 2026-12-20", "LA347|주사|1|28,450", "la347|주사|2|56,900", "#A154050|처방|21|489,510");
        var rows = ((RxRead)UisErpRead.ReadCodes(book, "2026-12-21", null).Read!).Rows;
        Assert.Equal(new[] { ("LA347", 3d, 85350L), ("#A154050", 21d, 489510L) }, rows.Select(r => (r.Code, r.Qty, r.Amount)));
        var sent = AgentMessages.ParseReply(AgentMessages.CodesReply(1, Year(new FakeDriver(), reader: (_, _, _) => UisErpRead.ReadCodes(book, "2026-12-21", null)).Rows))!;
        Assert.Equal(new[] { ("#A154050", 489510L), ("LA347", 85350L) }, sent.Rows!.Select(r => (r.Code, r.Amount)));
    }

    [Fact]
    public void AC_17015_14_codes_json_keeps_the_amount_of_every_way()
    {
        static Dictionary<string, long> Amounts(string json, string part)
        {
            using var doc = System.Text.Json.JsonDocument.Parse(json);
            var at = doc.RootElement;
            foreach (var key in part.Split('/')) at = at.GetProperty(key);
            return at.EnumerateArray().ToDictionary(r => r.GetProperty("code").GetString()!, r => r.GetProperty("amount").GetInt64());
        }
        var rig = new Rig { OwnSchedule = false };
        rig.Agent.Answer = (cmd, _) => cmd == AgentCommand.CodesYear ? YearOk(Row("OLD1", amount: 700)) : new AgentReply { Ok = true, Date = "2026-12-18", Rows = new[] { Row("AA1", amount: 10), Row("ZZ9", amount: 489510) } };
        rig.Engine.Handle(UiCommand.Of(UiCommandKind.RefreshCodes));
        rig.Engine.Handle(All());
        var json = rig.Store.ReadText(CodesFile.FileName)!;
        Assert.Equal(489510, Amounts(json, "days/2026-12-18")["ZZ9"]);
        Assert.Equal(489510, Amounts(json, "rows")["ZZ9"]);
        Assert.Equal(700, Amounts(json, "all/rows")["OLD1"]);
        Assert.Equal(new[] { "ZZ9", "AA1", "OLD1" }, rig.Last!.Codes.Select(c => c.Code)); // 총액 큰 차례(전에는 0이라 글자 차례였다)

        WithFile(Book("[조회일] 2026-12-20 ~ 2026-12-20", "LA347|주사|1|28,450", "la347|주사|2|56,900"), file =>
        {
            var other = new Rig { OwnSchedule = false };
            other.Engine.Handle(new UiCommand { Kind = UiCommandKind.LoadCodes, File = file });
            Assert.Equal(85350, Amounts(other.Store.ReadText(CodesFile.FileName)!, "all/rows")["LA347"]);
        });
    }

    // ---- 도는 중 · 멈추기 ----

    [Fact]
    public void AC_17015_12_running_view_counts_and_stop_reaches_the_agent()
    {
        var rig = new Rig { OwnSchedule = false };
        var views = new List<(int, int)>();
        rig.Agent.Steps = new List<AgentReply> { new() { IsProgress = true, Done = 0, Total = 1, Report = 2 }, new() { IsProgress = true, Done = 1, Total = 4, Report = 2 } };
        rig.Agent.Before = i =>
        {
            if (i == 1)
            {
                Assert.True(rig.Engine.Busy);
                rig.Engine.Tick(); // 도는 동안 시간표는 시작하지 않는다
                rig.Engine.Handle(UiCommand.Of(UiCommandKind.FillNow));
                Assert.Equal((0, 1), (rig.Last!.CodesRun!.Done, rig.Last.CodesRun.Total));
                Assert.NotEqual(default, rig.Last.CodesRun.StartedAt);
                Assert.True(rig.Awake.Held); // 잠들지 않게
                rig.Engine.AskStop();
            }
        };
        rig.Agent.Answer = (_, _) => YearOk(Row("A1"));
        rig.Engine.Handle(All());
        Assert.Equal(1, rig.Agent.Cancels);
        Assert.Equal(0, rig.Agent.Exports);
        Assert.Null(rig.Last!.CodesRun);
        Assert.Empty(rig.Last.Codes);
        Assert.Equal((CodesNoteKind.Fail, AutoErrors.Cancelled), (rig.Last.CodesNote!.Kind, rig.Last.CodesNote.Code));
        Assert.False(rig.Engine.Busy);
    }

    // ---- 엑셀에서 불러오기 ----

    private static void WithFile(byte[] bytes, Action<string> body)
    {
        var dir = AgentKit.NewTemp();
        Directory.CreateDirectory(dir);
        var file = Path.Combine(dir, "내가 저장한 것.xls");
        File.WriteAllBytes(file, bytes);
        try { body(file); }
        finally { Directory.Delete(dir, true); }
    }

    [Fact]
    public void AC_17015_11_a_saved_excel_joins_the_list_and_the_file_is_left_alone()
    {
        var book = Book("[조회일] 2024-01-01 ~ 2026-12-18", "MM001|물리치료|1,204|3,000,000", "AA222|주사|3.5|70,000");
        WithFile(book, file =>
        {
            // 한셀이 열어 둔 파일도 읽는다
            using var held = new FileStream(file, FileMode.Open, FileAccess.ReadWrite, FileShare.ReadWrite);
            var rig = new Rig { OwnSchedule = false };
            rig.Engine.Handle(new UiCommand { Kind = UiCommandKind.LoadCodes, File = file });
            Assert.Equal(new[] { "MM001", "AA222" }, rig.Last!.Codes.Select(c => c.Code));
            Assert.Equal((CodesNoteKind.Done, 2, 2), (rig.Last.CodesNote!.Kind, rig.Last.CodesNote.Count, rig.Last.CodesNote.Added));
            Assert.Equal(0, rig.Last.CodesDays);
            Assert.Empty(rig.Agent.Calls); // 의사랑이 꺼져 있어도 된다
            held.Dispose();
            Assert.Equal(book, File.ReadAllBytes(file));
            Assert.DoesNotContain("내가 저장한 것", rig.Store.ReadText(CodesFile.FileName)!);
        });
    }

    [Fact]
    public void AC_17015_12_an_answer_that_comes_after_stop_is_thrown_away()
    {
        var rig = new Rig { OwnSchedule = false };
        rig.Agent.LateOk = true; // 마지막 파일까지 읽은 뒤 멈추기가 닿음: 일꾼은 받았다고 답한다
        rig.Agent.Steps = new List<AgentReply> { new() { IsProgress = true, Done = 0, Total = 1, Report = 2 } };
        rig.Agent.Before = _ => rig.Engine.AskStop();
        rig.Agent.Answer = (_, _) => YearOk(Row("A1"));
        rig.Engine.Handle(All());
        Assert.Equal(1, rig.Agent.Cancels);
        Assert.Null(rig.Store.ReadText(CodesFile.FileName));
        Assert.Equal((CodesNoteKind.Fail, "E-AUTO-CANCELLED"), (rig.Last!.CodesNote!.Kind, rig.Last.CodesNote.Code));
        // 다음 번은 앞 멈추기에 걸리지 않는다
        rig.Agent.Before = null;
        rig.Engine.Handle(All());
        Assert.Equal(CodesNoteKind.Done, rig.Last!.CodesNote!.Kind);
    }

    [Fact]
    public void AC_17015_12_a_list_that_cannot_be_written_is_told()
    {
        var rig = new Rig { OwnSchedule = false };
        rig.Store.CannotWrite = CodesFile.FileName;
        rig.Agent.Answer = (_, _) => YearOk(Row("A1"));
        rig.Engine.Handle(All());
        Assert.Null(rig.Last!.CodesRun);
        Assert.Equal(CodesNoteKind.Fail, rig.Last.CodesNote!.Kind);
        Assert.False(rig.Engine.Busy);
    }

    [Fact]
    public void AC_17015_11_a_wrong_or_broken_file_changes_nothing()
    {
        CodesNoteKind Load(byte[] bytes)
        {
            var kind = CodesNoteKind.Done;
            WithFile(bytes, file =>
            {
                var rig = new Rig { OwnSchedule = false };
                rig.Engine.Handle(new UiCommand { Kind = UiCommandKind.LoadCodes, File = file });
                Assert.Empty(rig.Last!.Codes);
                Assert.Null(rig.Store.ReadText(CodesFile.FileName));
                kind = rig.Last.CodesNote!.Kind;
            });
            return kind;
        }
        var patients = Encoding.UTF8.GetBytes("<html><meta charset=\"utf-8\"><table><tr><td>차트번호</td><td>주민등록번호</td><td>신규환자</td></tr><tr><td>1</td><td>가짜</td><td>Y</td></tr></table></html>");
        Assert.Equal(CodesNoteKind.NotRx, Load(patients));
        Assert.Equal(CodesNoteKind.Unreadable, Load(new byte[] { 1, 2, 3 }));
        Assert.Equal(CodesNoteKind.Empty, Load(Book("[조회일] 2026-12-18 ~ 2026-12-18")));
        var gone = new Rig { OwnSchedule = false };
        gone.Engine.Handle(new UiCommand { Kind = UiCommandKind.LoadCodes, File = Path.Combine(AgentKit.NewTemp(), "없음.xls") });
        Assert.Equal(CodesNoteKind.Unreadable, gone.Last!.CodesNote!.Kind);
    }
}
