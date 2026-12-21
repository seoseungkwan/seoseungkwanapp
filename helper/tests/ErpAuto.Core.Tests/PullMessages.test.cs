using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using ErpAuto.Core.Contracts;
using Xunit;

namespace ErpAuto.Core.Tests;

/// <summary>spec uis-helper TASK-1: 자료 불러오기 관 말(sheet · rx)과 창구 명령 표. 값은 모두 지어낸 것</summary>
public class PullMessagesTests
{
    private const string Today = "2026-12-22";

    [Fact]
    public void AC_18103_2_sheet_and_rx_requests_round_trip()
    {
        var sheet = AgentMessages.ParseRequest(PullMessages.SheetRequest(5, "visits", "lower", "2026-12-01", "2026-12-21", 3)).Request!;
        Assert.Equal(AgentCommand.Sheet, sheet.Command);
        Assert.Equal(("visits", "lower", "2026-12-01", "2026-12-21", (int?)3), (sheet.Report, sheet.Grid, sheet.From, sheet.To, sheet.Pick));
        var plain = AgentMessages.ParseRequest(PullMessages.SheetRequest(6, "income", "lower", "2026-12-21", "2026-12-21")).Request!;
        Assert.Null(plain.Pick);
        var rx = AgentMessages.ParseRequest(PullMessages.RxRequest(7, "2026-12-01", "2026-12-21", new[] { "MM070", "가-1" })).Request!;
        Assert.Equal(AgentCommand.Rx, rx.Command);
        Assert.Equal(new[] { "MM070", "가-1" }, rx.Codes);
        Assert.Empty(AgentMessages.ParseRequest(PullMessages.RxRequest(8, "2026-12-01", "2026-12-21")).Request!.Codes);
    }

    [Theory]
    [InlineData("\"report\":\"rx\",\"grid\":\"lower\"")] // 기간별처방통계 아래는 rx 명령으로만
    [InlineData("\"report\":\"abc\",\"grid\":\"upper\"")]
    [InlineData("\"report\":\"visits\",\"grid\":\"middle\"")]
    [InlineData("\"report\":\"visits\"")]
    [InlineData("\"report\":\"visits\",\"grid\":\"lower\",\"pick\":5")]
    [InlineData("\"report\":\"visits\",\"grid\":\"lower\",\"pick\":-1")]
    [InlineData("\"report\":\"visits\",\"grid\":\"upper\",\"pick\":0")]
    [InlineData("\"report\":\"visits\",\"grid\":\"lower\",\"path\":\"C:\\\\x\"")]
    public void AC_18103_2_unknown_report_grid_pick_is_pipe_bad(string body)
    {
        var parsed = AgentMessages.ParseRequest("{\"v\":1,\"id\":1,\"cmd\":\"sheet\"," + body + ",\"from\":\"2026-12-01\",\"to\":\"2026-12-01\"}");
        Assert.Null(parsed.Request);
        Assert.Equal("E-AUTO-PIPE-BAD", parsed.Code);
    }

    [Fact]
    public void AC_18104_3_codes_are_limited()
    {
        string With(string codes) => "{\"v\":1,\"id\":1,\"cmd\":\"rx\",\"from\":\"2026-12-01\",\"to\":\"2026-12-01\",\"codes\":" + codes + "}";
        Assert.Null(AgentMessages.ParseRequest(With("[1]")).Request);
        Assert.Null(AgentMessages.ParseRequest(With("[\"\"]")).Request);
        Assert.Null(AgentMessages.ParseRequest(With("[" + string.Join(",", Enumerable.Repeat("\"A\"", PullMessages.MaxCodes + 1)) + "]")).Request);
        Assert.NotNull(AgentMessages.ParseRequest(With("[]")).Request);
    }

    [Theory]
    [InlineData("visits", "2026-12-01", "2026-12-22", true)]
    [InlineData("visits", "2026-12-01", "2026-12-23", false)] // 오늘 뒤
    [InlineData("rsv", "2026-12-22", "2027-01-21", true)]     // 예약은 앞날
    [InlineData("rsv", "2026-12-22", "2027-03-24", false)]    // 92일 넘음
    [InlineData("income", "2026-12-02", "2026-12-01", false)]
    [InlineData("rx", "2026-09-22", "2026-12-22", true)]      // 92일
    [InlineData("rx", "2026-09-21", "2026-12-22", false)]
    [InlineData("visits", "2019-12-31", "2020-01-01", false)]
    [InlineData("visits", "12/01", "2026-12-01", false)]
    public void AC_18103_3_span_limits(string report, string from, string to, bool ok) =>
        Assert.Equal(ok ? null : "E-AUTO-PIPE-BAD", PullMessages.CheckSpan(report, from, to, Today));

    [Fact]
    public void AC_18103_1_pieces_fit_one_line_and_join_back()
    {
        var bytes = Enumerable.Range(0, PullMessages.PieceBytes * 2 + 7).Select(i => (byte)(i % 251)).ToArray();
        var lines = PullMessages.File(9, 2, bytes, "MM070", "도수", 12.5).ToList();
        Assert.All(lines, l => Assert.True(Encoding.UTF8.GetByteCount(l) + 1 <= PipeLine.ReplyMax));
        var join = new PullFileJoin();
        PullFile? file = null;
        foreach (var line in lines) file = join.Take(PullMessages.ReadReply(line)!) ?? file;
        Assert.Equal(bytes, file!.Bytes);
        Assert.Equal(("MM070", "도수", (double?)12.5), (file.Code, file.Name, file.Qty));
    }

    [Fact]
    public void AC_18103_1_broken_pieces_are_refused()
    {
        var bytes = Enumerable.Range(0, PullMessages.PieceBytes + 1).Select(i => (byte)i).ToArray();
        var lines = PullMessages.File(9, 0, bytes).ToList();
        var join = new PullFileJoin();
        Assert.Throws<InvalidDataException>(() => { foreach (var line in lines.Skip(1)) join.Take(PullMessages.ReadReply(line)!); });
        var other = PullMessages.File(9, 0, new byte[] { 1, 2, 3 }).ToList();
        var mixed = new PullFileJoin();
        mixed.Take(PullMessages.ReadReply(other[0])!);
        Assert.Throws<InvalidDataException>(() => mixed.Take(PullMessages.ReadReply(PullMessages.File(9, 0, new byte[] { 1, 2, 4 }).Last())!));
    }

    [Fact]
    public void AC_18104_2_miss_and_end_replies()
    {
        var miss = PullMessages.ReadReply(PullMessages.Miss(3, "E-AUTO-PULL-TWIN", "MM070", "도수"))!;
        Assert.Equal((PullReplyKind.Miss, "MM070", "도수", "E-AUTO-PULL-TWIN"), (miss.Kind, miss.Code, miss.Name, miss.Why));
        Assert.Equal(PullReplyKind.Done, PullMessages.ReadReply(AgentMessages.Ok(3))!.Kind);
        var fail = PullMessages.ReadReply(AgentMessages.Fail(3, "E-AUTO-UIS-LOGIN"))!;
        Assert.Equal((PullReplyKind.Fail, "E-AUTO-UIS-LOGIN"), (fail.Kind, fail.Why));
        Assert.Equal(PullReplyKind.Progress, PullMessages.ReadReply(AgentMessages.Progress(3, 1, 4, 2, 0))!.Kind);
        Assert.Null(PullMessages.ReadReply("{\"v\":1,\"id\":3,\"type\":\"other\"}"));
        Assert.Null(PullMessages.ReadReply("not json"));
        foreach (var code in PullMessages.MissCodes) Assert.True(AutoErrors.IsKnown(code), code);
    }

    [Fact]
    public void AC_18101_1_door_table_is_embedded_with_its_own_port()
    {
        using var doc = JsonDocument.Parse(DoorTable.EmbeddedBytes());
        Assert.Equal("ws://127.0.0.1:47614", doc.RootElement.GetProperty("directUrl").GetString());
        var names = doc.RootElement.GetProperty("commands").EnumerateObject().Select(p => p.Name).ToList();
        Assert.Contains("uis.pull.next", names);
        Assert.DoesNotContain(names, n => n.StartsWith("bit.", StringComparison.Ordinal));
    }
}
