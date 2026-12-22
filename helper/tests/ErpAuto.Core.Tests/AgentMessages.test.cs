using System;
using System.IO;
using System.Linq;
using System.Text;
using ErpAuto.Core.Contracts;
using Xunit;

namespace ErpAuto.Core.Tests;

public class AgentMessagesTests
{
    [Fact]
    public void AC_17003_1_only_five_commands()
    {
        Assert.Equal(new[] { "check", "export", "codes", "cancel", "update", "codes-year", "sheet", "rx" }, AgentMessages.Commands);
        Assert.Equal(AgentCommand.Check, AgentMessages.ParseRequest("{\"v\":1,\"id\":1,\"cmd\":\"check\"}").Request!.Command);
        var export = AgentMessages.ParseRequest("{\"v\":1,\"id\":7,\"cmd\":\"export\",\"date\":\"2026-12-18\"}").Request!;
        Assert.Equal(AgentCommand.Export, export.Command);
        Assert.Equal(7, export.Id);
        Assert.Equal("2026-12-18", export.Date);
        Assert.Equal(AgentCommand.Codes, AgentMessages.ParseRequest("{\"v\":1,\"id\":2,\"cmd\":\"codes\"}").Request!.Command);
        Assert.Equal(AgentCommand.Cancel, AgentMessages.ParseRequest("{\"v\":1,\"id\":3,\"cmd\":\"cancel\"}").Request!.Command);
    }

    [Theory]
    [InlineData("{\"v\":1,\"id\":1,\"cmd\":\"run\"}")]
    [InlineData("{\"v\":1,\"id\":1,\"cmd\":\"check\",\"path\":\"C:\\\\x\"}")]
    [InlineData("{\"v\":1,\"id\":1,\"cmd\":\"export\",\"date\":\"2026-12-18\",\"script\":\"x\"}")]
    [InlineData("{\"v\":1,\"id\":1,\"cmd\":\"export\"}")]
    [InlineData("{\"v\":1,\"id\":1,\"cmd\":\"export\",\"date\":\"12/18\"}")]
    [InlineData("{\"v\":2,\"id\":1,\"cmd\":\"check\"}")]
    [InlineData("{\"v\":1,\"id\":0,\"cmd\":\"check\"}")]
    [InlineData("{\"v\":1,\"cmd\":\"check\"}")]
    [InlineData("not json")]
    [InlineData("[1]")]
    [InlineData("{\"v\":1,\"id\":1,\"cmd\":\"update\",\"version\":\"1.0.1\",\"sha256\":\"a\",\"sig\":\"b\",\"zip\":\"AA==\"}")]
    public void AC_17003_1_unknown_command_or_field_is_pipe_bad(string line)
    {
        var parsed = AgentMessages.ParseRequest(line);
        Assert.Null(parsed.Request);
        Assert.Equal("E-AUTO-PIPE-BAD", parsed.Code);
    }

    [Fact]
    public void AC_17003_1_update_shape_only_when_allowed()
    {
        var line = "{\"v\":1,\"id\":1,\"cmd\":\"update\",\"version\":\"1.0.1\",\"sha256\":\"ab\",\"sig\":\"cd\",\"zip\":\"AA==\"}";
        var parsed = AgentMessages.ParseRequest(line, allowUpdate: true);
        Assert.Equal(AgentCommand.Update, parsed.Request!.Command);
        Assert.Equal("1.0.1", parsed.Request.Version);
    }

    [Theory]
    [InlineData("2026-12-20", "E-AUTO-DATE-RANGE")]
    [InlineData("2026-10-17", "E-AUTO-DATE-RANGE")]
    [InlineData("2026-10-18", null)]
    [InlineData("2026-12-19", null)]
    public void AC_17003_2_export_date_range(string date, string? code)
    {
        Assert.Equal(code, AgentMessages.CheckExportDate(date, "2026-12-19"));
    }

    [Fact]
    public void AC_17003_1_replies_round_trip_and_fail_has_only_code()
    {
        Assert.Equal("{\"v\":1,\"id\":4,\"ok\":false,\"code\":\"E-AUTO-BUSY\"}", AgentMessages.Fail(4, "E-AUTO-BUSY"));
        var check = AgentMessages.ParseReply(AgentMessages.CheckReply(1, FstatState.Running, "6.0.0.9", true))!;
        Assert.True(check.Ok);
        Assert.Equal(FstatState.Running, check.Fstat);
        Assert.Equal("6.0.0.9", check.FstatVersion);
        var progress = AgentMessages.ParseReply(AgentMessages.Progress(2, 3, 6, 4, 1234))!;
        Assert.True(progress.IsProgress);
        Assert.Equal(3, progress.Done);
        Assert.Equal(1234, progress.InputAt);
        Assert.Null(progress.Rx);
        // 환자 줄을 보는 동안(AC-17003.4): 수 넷만
        var walk = AgentMessages.Progress(2, 1, 6, 2, 1234, new RxStep(3, 12, 2, 1));
        Assert.EndsWith("\"rx\":{\"at\":3,\"of\":12,\"unread\":2,\"moved\":1}}", walk);
        var rx = AgentMessages.ParseReply(walk)!.Rx!;
        Assert.Equal((3, 12, 2, 1), (rx.At, rx.Of, rx.Unread, rx.Moved));
        Assert.Null(AgentMessages.ParseReply(walk.Replace("\"of\":12", "\"of\":\"가짜\"")));
        var files = new[] { new ExportFile { Report = 1, ReadJson = "{\"kind\":\"income\"}" }, new ExportFile { Report = 5, Code = "E-AUTO-UIS-SCREEN" } };
        var export = AgentMessages.ParseReply(AgentMessages.ExportReply(2, files))!;
        Assert.Equal(2, export.Files!.Count);
        Assert.Equal("{\"kind\":\"income\"}", export.Files[0].ReadJson);
        Assert.Equal("E-AUTO-UIS-SCREEN", export.Files[1].Code);
        var codes = AgentMessages.ParseReply(AgentMessages.CodesReply(3, new[] { new CodeRow { Code = "AA100", Name = "가짜 처방", Qty = 2.5, Amount = 489510 } }))!;
        Assert.Equal(("가짜 처방", 489510L), (codes.Rows![0].Name, codes.Rows[0].Amount));
        var fail = AgentMessages.ParseReply(AgentMessages.Fail(9, "E-AUTO-UIS-LOGIN"))!;
        Assert.False(fail.Ok);
        Assert.Equal("E-AUTO-UIS-LOGIN", fail.Code);
        Assert.Null(AgentMessages.ParseReply("{\"v\":1,\"id\":1,\"ok\":false,\"code\":\"E-AUTO-X\",\"message\":\"C:\\\\가짜\"}"));
    }

    [Fact]
    public void AC_17003_3_fail_reply_carries_only_the_code_and_the_report_2_code_rows()
    {
        // 명세 고침 8(AC-17015.2): 실패 답은 번호와, 보고서 2를 읽었으면 그 코드 줄(코드 · 이름 · 총투여량)만
        var line = "{\"v\":1,\"id\":9,\"ok\":false,\"code\":\"E-AUTO-UIS-BACKUP\",\"rows\":[{\"code\":\"MM001\",\"name\":\"물리치료\",\"qty\":2,\"amount\":5000},{\"code\":\"AA222\",\"name\":\"주사\",\"qty\":1.5,\"amount\":0}]}";
        var fail = AgentMessages.ParseReply(line);
        Assert.NotNull(fail);
        Assert.False(fail!.Ok);
        Assert.Equal("E-AUTO-UIS-BACKUP", fail.Code);
        Assert.Equal(new[] { "MM001", "AA222" }, fail.Rows!.Select(r => r.Code).ToArray());
        Assert.Equal("주사", fail.Rows![1].Name);
        Assert.Equal(1.5, fail.Rows![1].Qty);
        Assert.Equal(new[] { 5000L, 0L }, fail.Rows!.Select(r => r.Amount).ToArray());
        Assert.Null(fail.Files);

        // 그 밖의 칸(글 · 파일 · 경로)은 실패 답에 여전히 없다
        Assert.Null(AgentMessages.ParseReply("{\"v\":1,\"id\":9,\"ok\":false,\"code\":\"E-AUTO-UIS-BACKUP\",\"rows\":[],\"message\":\"C:\\\\가짜\"}"));
        Assert.Null(AgentMessages.ParseReply("{\"v\":1,\"id\":9,\"ok\":false,\"code\":\"E-AUTO-UIS-BACKUP\",\"files\":[]}"));
        Assert.Null(AgentMessages.ParseReply("{\"v\":1,\"id\":9,\"ok\":false,\"code\":\"E-AUTO-UIS-BACKUP\",\"rows\":[{\"code\":\"MM001\",\"name\":\"x\"}]}"));
        Assert.Null(AgentMessages.ParseReply("{\"v\":1,\"id\":9,\"ok\":false,\"code\":\"E-AUTO-UIS-BACKUP\",\"rows\":[{\"code\":\"MM001\",\"name\":\"x\",\"qty\":1,\"amount\":1,\"path\":\"C:\\\\x.xls\"}]}"));
        // 총액이 없거나 원 정수가 아닌 줄은 받지 않는다(0원으로 바꾸지 않게, AC-17015.14)
        Assert.Null(AgentMessages.ParseReply("{\"v\":1,\"id\":3,\"ok\":true,\"rows\":[{\"code\":\"MM001\",\"name\":\"x\",\"qty\":1}]}"));
        Assert.Null(AgentMessages.ParseReply("{\"v\":1,\"id\":3,\"ok\":true,\"rows\":[{\"code\":\"MM001\",\"name\":\"x\",\"qty\":1,\"amount\":\"5\"}]}"));
        // 코드 줄이 없으면 지금 모양 그대로
        Assert.Equal("{\"v\":1,\"id\":4,\"ok\":false,\"code\":\"E-AUTO-BUSY\"}", AgentMessages.Fail(4, "E-AUTO-BUSY"));
    }

    [Fact]
    public void AC_17003_7_pipe_line_reads_up_to_max()
    {
        var data = Encoding.UTF8.GetBytes("{\"a\":\"가\"}\n{\"b\":1}\n");
        using var ok = new MemoryStream(data);
        Assert.Equal("{\"a\":\"가\"}", PipeLine.Read(ok, 64));
        Assert.Equal("{\"b\":1}", PipeLine.Read(ok, 64));
        Assert.Null(PipeLine.Read(ok, 64));

        using var big = new MemoryStream(Encoding.UTF8.GetBytes(new string('x', 100) + "\n"));
        Assert.Throws<InvalidDataException>(() => PipeLine.Read(big, 64));

        using var cut = new MemoryStream(Encoding.UTF8.GetBytes("{\"a\":1}"));
        Assert.Throws<InvalidDataException>(() => PipeLine.Read(cut, 64));

        Assert.Equal(256 * 1024, PipeLine.RequestMax);
        Assert.Equal(64 * 1024 * 1024, PipeLine.UpdateMax);
        Assert.Equal(1024 * 1024, PipeLine.ReplyMax);
    }

    [Fact]
    public void AC_17003_7_request_over_64k_is_refused_unless_update()
    {
        var line = "{\"v\":1,\"id\":1,\"cmd\":\"check\",\"pad\":\"" + new string('x', 70 * 1024) + "\"}";
        Assert.Equal("E-AUTO-PIPE-BAD", AgentMessages.ParseRequest(line).Code);
        using var output = new MemoryStream();
        PipeLine.Write(output, "{\"v\":1}");
        Assert.Equal("{\"v\":1}\n", Encoding.UTF8.GetString(output.ToArray()));
        Assert.Throws<InvalidDataException>(() => PipeLine.Write(new MemoryStream(), "a\nb"));
    }

    [Fact]
    public void AC_17003_1_codes_year_has_only_days_and_its_reply_round_trips()
    {
        foreach (var days in new[] { 30, 91, 365 })
        {
            var asked = AgentMessages.ParseRequest(AgentMessages.Request(7, AgentCommand.CodesYear, days.ToString())).Request!;
            Assert.Equal((AgentCommand.CodesYear, days), (asked.Command, asked.Days));
        }
        foreach (var bad in new[] { "", ",\"days\":90", ",\"days\":\"365\"", ",\"days\":365.5", ",\"days\":null", ",\"days\":0" })
            Assert.Equal("E-AUTO-PIPE-BAD", AgentMessages.ParseRequest("{\"v\":1,\"id\":7,\"cmd\":\"codes-year\"" + bad + "}").Code);
        Assert.Equal("E-AUTO-PIPE-BAD", AgentMessages.ParseRequest("{\"v\":1,\"id\":7,\"cmd\":\"codes-year\",\"days\":365,\"from\":\"2025-12-21\"}").Code);

        var rows = new[] { new CodeRow { Code = "MM001", Name = "물리치료", Qty = 2 } };
        var whole = AgentMessages.ParseReply(AgentMessages.YearReply(7, "2025-12-21", "2026-12-20", rows, new DaySpan[0], null, 0))!;
        Assert.True(whole.Ok);
        Assert.Equal(("2025-12-21", "2026-12-20", 0, (string?)null), (whole.From, whole.To, whole.Missing.Count, whole.Code));
        Assert.Equal("MM001", Assert.Single(whole.Rows!).Code);
        var part = AgentMessages.ParseReply(AgentMessages.YearReply(7, "2025-12-21", "2026-12-20", rows, new[] { new DaySpan("2026-03-22", "2026-06-20") }, "E-AUTO-UIS-SLOW", 0))!;
        Assert.Equal(("2026-03-22", "2026-06-20"), (Assert.Single(part.Missing).From, part.Missing[0].To));
        Assert.Equal("E-AUTO-UIS-SLOW", part.Code);
        // 날짜 꼴이 아닌 기간은 받지 않는다
        Assert.Null(AgentMessages.ParseReply("{\"v\":1,\"id\":7,\"ok\":true,\"from\":\"x\",\"to\":\"2026-12-20\",\"rows\":[]}"));
    }

    [Fact]
    public void AC_17015_10_five_thousand_codes_fit_in_one_reply()
    {
        var rows = Enumerable.Range(0, 5000).Select(i => new CodeRow { Code = "ZZ" + i.ToString("D8"), Name = new string('가', 40), Qty = 123456.5, Amount = 123_456_789 });
        var line = AgentMessages.YearReply(7, "2025-12-21", "2026-12-20", rows, new DaySpan[0], null, 0);
        Assert.True(System.Text.Encoding.UTF8.GetByteCount(line) + 1 <= PipeLine.ReplyMax);
    }
    // ---- 치료별 신환(REQ-17025) ----

    [Fact]
    public void AC_17025_2_treats_go_with_export()
    {
        var treats = new[] { new ExportGroup("carm", new[] { "LA274", "MM010 100/100" }), new ExportGroup("etc1", new[] { "K1" }) };
        var got = AgentMessages.ParseRequest(AgentMessages.Request(3, AgentCommand.Export, "2026-12-18", null, treats)).Request!;
        Assert.Equal(new[] { "carm|LA274,MM010 100/100", "etc1|K1" }, got.Treats.Select(t => $"{t.Key}|{string.Join(",", t.Codes)}"));
        Assert.Empty(got.Rules);
        // 셀 줄이 없으면 칸도 없다(앞 판과 같은 글)
        Assert.Equal("{\"v\":1,\"id\":3,\"cmd\":\"export\",\"date\":\"2026-12-18\"}", AgentMessages.Request(3, AgentCommand.Export, "2026-12-18", null, new ExportGroup[0]));
        Assert.Empty(AgentMessages.ParseRequest(AgentMessages.Request(3, AgentCommand.Export, "2026-12-18")).Request!.Treats);
    }

    [Theory]
    [InlineData("export", "{}")]
    [InlineData("export", "[]")]
    [InlineData("export", "[1]")]
    [InlineData("export", "[{\"key\":\"carm\",\"codes\":[]}]")]
    [InlineData("export", "[{\"key\":\"carm\",\"codes\":[1]}]")]
    [InlineData("export", "[{\"key\":\"carm\",\"codes\":[\"\"]}]")]
    [InlineData("export", "[{\"key\":\"\",\"codes\":[\"A\"]}]")]
    [InlineData("export", "[{\"key\":\"carm\"}]")]
    [InlineData("export", "[{\"key\":\"carm\",\"codes\":[\"A\"],\"path\":\"x\"}]")]
    [InlineData("codes", "[{\"key\":\"carm\",\"codes\":[\"A\"]}]")]
    public void AC_17025_2_bad_treats_are_pipe_bad(string cmd, string treats)
    {
        var date = cmd == "export" ? ",\"date\":\"2026-12-18\"" : "";
        var parsed = AgentMessages.ParseRequest("{\"v\":1,\"id\":3,\"cmd\":\"" + cmd + "\"" + date + ",\"treats\":" + treats + "}");
        Assert.Null(parsed.Request);
        Assert.Equal("E-AUTO-PIPE-BAD", parsed.Code);
    }

    [Fact]
    public void AC_17025_2_too_many_treats_are_pipe_bad_and_the_most_fit()
    {
        var code = new string('가', 20);
        ParsedRequest Of(int rows, int codes) => AgentMessages.ParseRequest(AgentMessages.Request(3, AgentCommand.Export, "2026-12-18",
            Enumerable.Range(0, AgentMessages.MaxRules).Select(i => new ExportRule("manualConsult", code, Enumerable.Repeat(code, 5).ToArray(), false)).ToArray(),
            Enumerable.Range(0, rows).Select(i => new ExportGroup("etc" + i, Enumerable.Repeat(code, codes).ToArray())).ToArray()));
        Assert.Equal(9, Of(9, 20).Request!.Treats.Count);
        Assert.Equal("E-AUTO-PIPE-BAD", Of(10, 1).Code);
        Assert.Equal("E-AUTO-PIPE-BAD", Of(1, 21).Code);
    }

    // ---- 같이 있으면 세지 않을 처방(REQ-17024) ----

    [Fact]
    public void AC_17024_4_rules_go_with_export()
    {
        var rules = new[] { new ExportRule("carm", "CRYO*ESWT10 00", new[] { "LA274", "MM010 100/100" }, true), new ExportRule("ct", "CT1", new[] { "A" }, false) };
        var line = AgentMessages.Request(3, AgentCommand.Export, "2026-12-18", rules);
        var got = AgentMessages.ParseRequest(line).Request!;
        Assert.Equal(new[] { "carm|CRYO*ESWT10 00|LA274,MM010 100/100|True", "ct|CT1|A|False" }, got.Rules.Select(r => $"{r.Key}|{r.Code}|{string.Join(",", r.With)}|{r.All}"));
        // 규칙이 없으면 칸도 없다(앞 판과 같은 글)
        Assert.Equal("{\"v\":1,\"id\":3,\"cmd\":\"export\",\"date\":\"2026-12-18\"}", AgentMessages.Request(3, AgentCommand.Export, "2026-12-18", new ExportRule[0]));
        Assert.Empty(AgentMessages.ParseRequest(AgentMessages.Request(3, AgentCommand.Export, "2026-12-18")).Request!.Rules);
    }

    [Fact]
    public void AC_17003_7_the_most_rules_fit_in_one_request()
    {
        var code = new string('가', 20); // 코드 한도 20글자, 한글 3바이트
        var rules = Enumerable.Range(0, AgentMessages.MaxRules).Select(i => new ExportRule("manualConsult", code, Enumerable.Repeat(code, 5).ToArray(), false)).ToArray();
        var line = AgentMessages.Request(3, AgentCommand.Export, "2026-12-18", rules);
        Assert.InRange(Encoding.UTF8.GetByteCount(line), 64 * 1024, PipeLine.RequestMax);
        Assert.Equal(340, AgentMessages.ParseRequest(line).Request!.Rules.Count);
    }

    [Theory]
    [InlineData("{}")]
    [InlineData("[]")]
    [InlineData("[1]")]
    [InlineData("[{\"key\":\"carm\",\"code\":\"A\",\"with\":[],\"all\":false}]")]
    [InlineData("[{\"key\":\"carm\",\"code\":\"A\",\"with\":[\"1\",\"2\",\"3\",\"4\",\"5\",\"6\"],\"all\":false}]")]
    [InlineData("[{\"key\":\"carm\",\"code\":\"A\",\"with\":[1],\"all\":false}]")]
    [InlineData("[{\"key\":\"carm\",\"code\":\"\",\"with\":[\"B\"],\"all\":false}]")]
    [InlineData("[{\"key\":\"carm\",\"code\":\"A\",\"with\":[\"B\"]}]")]
    [InlineData("[{\"key\":\"carm\",\"code\":\"A\",\"with\":[\"B\"],\"all\":1}]")]
    [InlineData("[{\"key\":\"carm\",\"code\":\"A\",\"with\":[\"B\"],\"all\":false,\"path\":\"x\"}]")]
    public void AC_17024_4_bad_rules_are_pipe_bad(string rules)
    {
        var parsed = AgentMessages.ParseRequest("{\"v\":1,\"id\":3,\"cmd\":\"export\",\"date\":\"2026-12-18\",\"rules\":" + rules + "}");
        Assert.Null(parsed.Request);
        Assert.Equal("E-AUTO-PIPE-BAD", parsed.Code);
    }

    [Fact]
    public void AC_17024_4_rules_only_with_export()
    {
        Assert.Null(AgentMessages.ParseRequest("{\"v\":1,\"id\":3,\"cmd\":\"codes\",\"rules\":[{\"key\":\"carm\",\"code\":\"A\",\"with\":[\"B\"],\"all\":false}]}").Request);
        var many = Enumerable.Range(0, 341).Select(i => new ExportRule("carm", "A" + i, new[] { "B" }, false)).ToArray();
        Assert.Equal("E-AUTO-PIPE-BAD", AgentMessages.ParseRequest(AgentMessages.Request(3, AgentCommand.Export, "2026-12-18", many)).Code);
    }
}
