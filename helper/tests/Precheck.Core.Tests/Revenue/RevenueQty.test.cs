using System;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Precheck.Core.Bit;
using Precheck.Core.Protocol;
using Precheck.Core.Revenue;
using Precheck.Core.Tests.Bit;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Revenue;

/// <summary>
/// REQ-17701(spec inv-bit-out) 날 단위 처방 줄의 총투여량(도우미 0.28.0). 가짜 DB는 문장 글자로 답을 고른다(RevenueFakes).
/// 날 단위 답 줄은 [날(yyyyMMdd), 코드, 줄 수, 금액, 빠진 값 수, 총투여량] 여섯 칸이다. 금액 · 건수 · 양 · 코드는 모두 지어낸 것이다.
/// </summary>
public class RevenueQtyTests
{
    /// <summary>Codes에 MissingValues 뒤로 더한 총투여량 칸(design.md §2 글자 그대로).</summary>
    internal const string QtyColumn =
        "CAST(SUM(CASE WHEN o.OdrOutCod = 'XX' THEN 0 ELSE CAST(o.OdrQty AS decimal(18,5)) * (CASE WHEN o.OdrTms > 1 THEN o.OdrTms ELSE 1 END) * o.OdrDay END) AS decimal(28,5)) AS Qty";

    /// <summary>날 단위 문장의 끝 SELECT(총투여량 칸 c.Qty까지).</summary>
    internal const string DayEnd = "SELECT c.Day, c.Code, c.Lines, c.Amount, c.MissingValues, c.Qty FROM Codes c";

    private const string First = "2026-10-30";
    private const string Last = "2026-10-31";

    private static readonly CommandTable Table = CommandTable.LoadEmbedded();

    private static DateTime D(string text) => DateTime.ParseExact(text, "yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static RevenueResult Read(FakeDb db, bool withQty, string from = First, string to = Last) =>
        RevenueDays.Read(db, Synthetic.Scope, D(from), D(to), withQty);

    /// <summary>날 단위 답 한 줄(여섯 칸): 날 · 코드 · 줄 수 · 금액 · 빠진 값 수 · 총투여량.</summary>
    private static object?[] Q(object? day, string? code, long lines, decimal? amount, decimal? qty, long missing = 0) =>
        new object?[] { day, code, lines, amount, missing, qty };

    /// <summary>dayCodes 한 줄을 글자로: 칸마다 |로(null은 "null").</summary>
    private static string Line(object?[] row) =>
        string.Join("|", row.Select(cell => cell == null ? "null" : Convert.ToString(cell, CultureInfo.InvariantCulture)));

    private static string[] Lines(FakeDb db, bool withQty = true, string from = First, string to = Last) =>
        Read(db, withQty, from, to).DayCodes.Select(Line).ToArray();

    private static string Squash(string sql) => Regex.Replace(sql, @"\s+", " ").Trim();

    /// <summary>문장의 'FROM dbo.OdrInf o'부터 'GROUP BY' 앞까지(WHERE 전부).</summary>
    private static string WhereOf(string sql)
    {
        var text = Squash(sql);
        var start = text.IndexOf("FROM dbo.OdrInf o", StringComparison.Ordinal);
        var end = text.IndexOf("GROUP BY", StringComparison.Ordinal);
        Assert.True(start > 0 && end > start);
        return text.Substring(start, end - start);
    }

    private static FakeDb Db(params object?[][] dayRows)
    {
        var db = RevenueFake.Quiet(new FakeDb());
        RevenueFake.Codes(db, RevenueFake.Code("MM101", 4, 46200.9m, name: "가상 처방"));
        RevenueFake.DayCodes(db, dayRows);
        return db;
    }

    /// <summary>Program처럼 명령 표 + revenue.days 처리기로 메시지 하나를 처리하고 data를 돌려준다.</summary>
    private static (JsonElement Data, string Text) Handle(string args, params object?[][] dayRows)
    {
        using var rig = new Rig().Registered();
        RevenueFake.Quiet(rig.Session);
        RevenueFake.Codes(rig.Session, RevenueFake.Code("MM101", 4, 46200.9m, name: "가상 처방"));
        RevenueFake.DayCodes(rig.Session, dayRows);
        var sink = new ListSink();
        var dispatcher = new Dispatcher(Table, (_, _) => { });
        RevenueCommands.Register(dispatcher, rig.Services);
        dispatcher.Handle(Encoding.UTF8.GetBytes(Requests.Envelope("revenue.days", args)), sink);
        var reply = Assert.Single(sink.Replies);
        Assert.Equal("result", reply.GetProperty("type").GetString());
        return (reply.GetProperty("data").Clone(), string.Concat(sink.Messages.Select(Encoding.UTF8.GetString)));
    }

    private static readonly object?[][] Sample =
    {
        Q("20261002", "MM101", 1, 1200.9m, null),
        Q("20261001", "MM101", 3, 45000.4m, 12.3456m),
        Q("20261001", "CARM1", 2, null, 0.5m, missing: 1),
    };

    private const string Period = "\"from\":\"2026-10-01\",\"to\":\"2026-10-02\"";

    // ---- AC-17701.1 다섯째 칸 ---------------------------------------------------------------------

    [Fact(DisplayName = "AC-17701.1 qty: true면 dayCodes 줄마다 다섯째 칸에 총투여량(소수 셋째 자리 반올림, .0005는 0에서 먼 쪽), 칸은 double 또는 null")]
    public void FifthCellIsRoundedQty()
    {
        var db = Db(
            Q("20261030", "MM101", 3, 45000.4m, 12.3456m),
            Q("20261030", "CARM1", 2, 1000m, 0.0005m),
            Q("20261030", "INJ1", 1, 10m, 2.5m),
            Q("20261030", "PT1", 1, 1m, 1.0004m),
            Q("20261031", "MM101", 1, 100m, 0m),
            Q("20261031", "NEAR", 1, 1m, 2.0015m));

        Assert.Equal(new[]
        {
            "2026-10-30|CARM1|2|1000|0.001",
            "2026-10-30|INJ1|1|10|2.5",
            "2026-10-30|MM101|3|45000|12.346",
            "2026-10-30|PT1|1|1|1",
            "2026-10-31|MM101|1|100|0",
            "2026-10-31|NEAR|1|1|2.002",
        }, Lines(db));
        Assert.All(Read(db, true).DayCodes, row =>
        {
            Assert.Equal(5, row.Length);
            Assert.IsType<double>(row[4]);
        });
    }

    [Fact(DisplayName = "AC-17701.1 음수 · 10억 넘음 · null 총투여량은 그 줄만 null이고 실패하지 않는다(10억은 그대로, 반올림해 0이 되는 -0.0004는 0)")]
    public void UnrepresentableQtyIsNull()
    {
        var db = Db(
            Q("20261030", "MINUS", 1, 1m, -1m),
            Q("20261030", "HUGE", 1, 1m, 1000000000.001m),
            Q("20261030", "MOST", 1, 1m, 1000000000m),
            Q("20261030", "ROUND", 1, 1m, 1000000000.0004m),
            Q("20261030", "NONE", 1, 1m, null),
            Q("20261030", "TINY", 1, 1m, -0.0004m));

        Assert.Equal(new[]
        {
            "2026-10-30|HUGE|1|1|null",
            "2026-10-30|MINUS|1|1|null",
            "2026-10-30|MOST|1|1|1000000000",
            "2026-10-30|NONE|1|1|null",
            "2026-10-30|ROUND|1|1|1000000000",
            "2026-10-30|TINY|1|1|0",
        }, Lines(db, true, First, First));
        var tiny = Read(db, true, First, First).DayCodes.Single(row => (string)row[1]! == "TINY");
        Assert.Equal("0", JsonSerializer.Serialize(tiny[4]));
    }

    [Fact(DisplayName = "AC-17701.1 qty: true여도 넷째 칸까지와 days · codes는 qty 없을 때와 글자까지 같다")]
    public void FirstFourCellsAndDaysCodesStay()
    {
        var with = Read(Db(Sample), true, "2026-10-01", "2026-10-02");
        var without = Read(Db(Sample), false, "2026-10-01", "2026-10-02");

        Assert.Equal(JsonSerializer.Serialize(without.Days), JsonSerializer.Serialize(with.Days));
        Assert.Equal(JsonSerializer.Serialize(without.Codes), JsonSerializer.Serialize(with.Codes));
        Assert.Equal(
            JsonSerializer.Serialize(without.DayCodes),
            JsonSerializer.Serialize(with.DayCodes.Select(row => row.Take(4).ToArray())));
        Assert.Equal(3, with.DayCodes.Count);
    }

    [Fact(DisplayName = "AC-17701.1 revenue.days args qty: true면 답 JSON dayCodes는 [날짜, 코드, 건수, 금액|null, 총투여량|null] 줄이고 days · codes는 qty 없을 때와 글자까지 같다")]
    public void QtyReplyShape()
    {
        var with = Handle("{" + Period + ",\"qty\":true}", Sample);
        var without = Handle("{" + Period + "}", Sample);

        Assert.Equal(
            "[[\"2026-10-01\",\"CARM1\",2,null,0.5],[\"2026-10-01\",\"MM101\",3,45000,12.346],[\"2026-10-02\",\"MM101\",1,1200,null]]",
            with.Data.GetProperty("dayCodes").GetRawText());
        Assert.Equal(new[] { "days", "codes", "dayCodes" }, with.Data.EnumerateObject().Select(p => p.Name));
        Assert.Equal(without.Data.GetProperty("days").GetRawText(), with.Data.GetProperty("days").GetRawText());
        Assert.Equal(without.Data.GetProperty("codes").GetRawText(), with.Data.GetProperty("codes").GetRawText());
    }

    [Fact(DisplayName = "AC-17701.1 AC-17701.3 qty: true일 때 날 단위 답 뒤쪽에 가짜 차트번호 · 이름이 섞여 와도 읽는 여섯 칸만 보고 답에 없다")]
    public void QtyReplyCarriesNoPatientText()
    {
        var reply = Handle("{\"from\":\"2026-10-30\",\"to\":\"2026-10-30\",\"qty\":true}",
            new object?[] { "20261030", "MM101", 1L, 100m, 0L, 2m, Fake.Chart, Fake.Name });

        Assert.Equal("[[\"2026-10-30\",\"MM101\",1,100,2]]", reply.Data.GetProperty("dayCodes").GetRawText());
        Assert.DoesNotContain(Fake.Chart, reply.Text);
        Assert.DoesNotContain(Fake.Name, reply.Text);
    }

    public static TheoryData<string, object?[]> BrokenQtyRows() => new TheoryData<string, object?[]>
    {
        { "총투여량 칸 없음", new object?[] { "20261030", "MM101", 1L, 100m, 0L } },
        { "총투여량 숫자 아님", new object?[] { "20261030", "MM101", 1L, 100m, 0L, "not a number" } },
    };

    [Theory(DisplayName = "AC-17701.1 qty: true인데 날 단위 답에 총투여량 칸이 없거나 숫자가 아니면 일부만 답하지 않고 E-BIT-READ-FAILED")]
    [MemberData(nameof(BrokenQtyRows))]
    public void BrokenQtyIsReadFailed(string what, object?[] row)
    {
        Assert.NotEmpty(what);
        var db = Db(row);
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => Read(db, true, First, First)).Code);
    }

    // ---- AC-17701.2 qty 없음 · false ----------------------------------------------------------------

    [Fact(DisplayName = "AC-17701.2 qty가 없거나 false면 답 JSON은 지금과 똑같다(dayCodes 줄마다 칸 넷, 총투여량 없음)")]
    public void NoQtyReplyIsUnchanged()
    {
        var absent = Handle("{" + Period + "}", Sample);
        var off = Handle("{" + Period + ",\"qty\":false}", Sample);

        Assert.Equal(
            "[[\"2026-10-01\",\"CARM1\",2,null],[\"2026-10-01\",\"MM101\",3,45000],[\"2026-10-02\",\"MM101\",1,1200]]",
            absent.Data.GetProperty("dayCodes").GetRawText());
        Assert.Equal(absent.Data.GetRawText(), off.Data.GetRawText());
    }

    [Fact(DisplayName = "AC-17701.2 RevenueDays.Read를 withQty 없이 부르면 dayCodes 줄은 칸 넷이다(총투여량이 있어도)")]
    public void ReadWithoutQtyHasFourCells()
    {
        var db = Db(Sample);
        var rows = RevenueDays.Read(db, Synthetic.Scope, D("2026-10-01"), D("2026-10-02")).DayCodes;

        Assert.Equal(new[] { "2026-10-01|CARM1|2|null", "2026-10-01|MM101|3|45000", "2026-10-02|MM101|1|1200" }, rows.Select(Line));
        Assert.All(rows, row => Assert.Equal(4, row.Length));
    }

    [Fact(DisplayName = "AC-17701.2 qty가 참거짓이 아니면(\"true\" 글자 · 1) 명령 표가 막는다(E-HELPER-BAD-MESSAGE, 비트를 열지 않음)")]
    public void NonBoolQtyIsRefused()
    {
        foreach (var bad in new[] { "\"true\"", "1" })
        {
            using var rig = new Rig().Registered();
            RevenueFake.Quiet(rig.Session);
            var sink = new ListSink();
            var dispatcher = new Dispatcher(Table, (_, _) => { });
            RevenueCommands.Register(dispatcher, rig.Services);
            dispatcher.Handle(Encoding.UTF8.GetBytes(Requests.Envelope("revenue.days", "{" + Period + ",\"qty\":" + bad + "}")), sink);

            var reply = Assert.Single(sink.Replies);
            Assert.Equal("error", reply.GetProperty("type").GetString());
            Assert.Equal("E-HELPER-BAD-MESSAGE", reply.GetProperty("code").GetString());
            Assert.Empty(rig.Connector.Opened);
        }
    }

    // ---- AC-17701.3 문장 글자 -----------------------------------------------------------------------

    [Fact(DisplayName = "AC-17701.3 CodeAmountsByDay는 Codes의 MissingValues 뒤에 총투여량 칸 하나(Qty)와 끝 SELECT의 c.Qty만 더했고, WHERE · 건수 · 금액 · 빠진 값 식은 CodeAmounts와 글자까지 같다")]
    public void DayStatementAddsOnlyQty()
    {
        var old = Squash(RevenueSql.CodeAmounts);
        const string Head = "WITH Codes AS ( SELECT RTRIM(o.OdrCod) AS Code,";
        const string Group = "GROUP BY RTRIM(o.OdrCod))";
        Assert.StartsWith(Head, old, StringComparison.Ordinal);
        var body = old.Substring(Head.Length, old.IndexOf(Group, StringComparison.Ordinal) - Head.Length);
        Assert.Single(Regex.Matches(body, Regex.Escape(" AS MissingValues FROM dbo.OdrInf o ")).Cast<Match>());

        var expected = "WITH Codes AS ( SELECT LEFT(o.OdrDtm,8) AS Day, RTRIM(o.OdrCod) AS Code,"
            + body.Replace(" AS MissingValues FROM dbo.OdrInf o ", " AS MissingValues, " + QtyColumn + " FROM dbo.OdrInf o ")
            + "GROUP BY LEFT(o.OdrDtm,8), RTRIM(o.OdrCod)) " + DayEnd;
        Assert.Equal(expected, Squash(RevenueSql.CodeAmountsByDay));
        Assert.Equal(WhereOf(RevenueSql.CodeAmounts), WhereOf(RevenueSql.CodeAmountsByDay));
        Assert.Single(Regex.Matches(RevenueSql.CodeAmountsByDay, @"\bAS Qty\b").Cast<Match>());
    }

    [Fact(DisplayName = "AC-17701.3 총투여량 식은 1회 양 × max(횟수, 1) × 일수이고 원외처방(OdrOutCod 'XX')은 0, 환자 칸(차트번호 · 이름 · 환자 표)을 읽지 않는다")]
    public void QtyFormulaReadsNoPatientColumns()
    {
        var sql = Squash(RevenueSql.CodeAmountsByDay);
        Assert.Contains("CASE WHEN o.OdrOutCod = 'XX' THEN 0 ELSE CAST(o.OdrQty AS decimal(18,5)) * (CASE WHEN o.OdrTms > 1 THEN o.OdrTms ELSE 1 END) * o.OdrDay END", sql, StringComparison.Ordinal);
        Assert.EndsWith(") " + DayEnd, sql, StringComparison.Ordinal);
        foreach (var word in new[] { "SeeMst", "SeeKorNam", "Nam", "Cht", "Pbs", "SELECT TOP" }) Assert.DoesNotContain(word, sql, StringComparison.Ordinal);
    }

    [Fact(DisplayName = "AC-17701.3 총투여량을 더한 CodeAmountsByDay도 읽기 문장 하나이고 매개변수 @from · @to · @hospital 셋으로 관문을 지난다")]
    public void QtyStatementPassesGuard()
    {
        var sql = RevenueSql.CodeAmountsByDay;
        Assert.True(Sql.IsAllowed(sql));
        Assert.DoesNotContain(";", sql, StringComparison.Ordinal);
        Assert.DoesNotContain("--", sql, StringComparison.Ordinal);
        Assert.Equal(new[] { "@from:Char:12", "@to:Char:12", "@hospital:VarChar:32" }, RevenueSql.Parameters[sql].Select(p => p.Name + ":" + p.Kind + ":" + p.Size));
        Assert.Equal(new[] { "@from", "@hospital", "@to" }, Regex.Matches(sql, @"@\w+").Cast<Match>().Select(m => m.Value).Distinct().OrderBy(n => n, StringComparer.Ordinal));
    }

    // ---- AC-17701.4 합치기 · _REST ------------------------------------------------------------------

    [Fact(DisplayName = "AC-17701.4 같은 날 같은 코드(앞뒤 공백 뗌)를 합치면 총투여량도 더한 뒤 반올림하고, 하나라도 null이면 null, 다른 날은 따로")]
    public void MergedCodesAddQty()
    {
        var db = Db(
            Q("20261030", "도수", 2, 1000m, 1.25m),
            Q("20261030", " 도수 ", 3, 2000m, 2.5m),
            Q("20261030", "SMALL", 1, 1m, 0.0004m),
            Q("20261030", "SMALL ", 1, 1m, 0.0004m),
            Q("20261030", " SMALL", 1, 1m, 0.0004m),
            Q("20261030", "SONO1", 1, 5000m, 1m, missing: 1),
            Q("20261031", "도수", 1, 10m, 1m),
            Q("20261031", "도수 ", 1, 10m, null));

        Assert.Equal(new[]
        {
            "2026-10-30|SMALL|3|3|0.001",
            "2026-10-30|SONO1|1|null|1",
            "2026-10-30|도수|5|3000|3.75",
            "2026-10-31|도수|2|20|null",
        }, Lines(db));
    }

    [Fact(DisplayName = "AC-17701.4 모양이 틀린 코드 · _REST가 그날 _REST로 접히면 총투여량도 더하고, 하나라도 null이면 null")]
    public void RestAddsQty()
    {
        var db = Db(
            Q("20261030", "A B", 1, 100m, 1.1m),
            Q("20261030", "X!", 2, 200m, 2.2m),
            Q("20261030", "_REST", 3, 300m, 3.3m),
            Q("20261030", "OK-1", 1, 1m, 9m),
            Q("20261031", "X!", 1, 10m, 1m),
            Q("20261031", "Y?", 1, 10m, null));

        Assert.Equal(new[]
        {
            "2026-10-30|OK-1|1|1|9",
            "2026-10-30|_REST|6|600|6.6",
            "2026-10-31|_REST|2|20|null",
        }, Lines(db));
    }

    [Fact(DisplayName = "AC-17701.4 하루 301개라 금액 작은 두 코드가 그날 _REST로 접히면 _REST 총투여량은 그 둘의 합이고, 남은 코드의 총투여량은 그대로")]
    public void OverflowRestAddsQty()
    {
        var rows = Enumerable.Range(1, 301).Select(i => Q("20261030", "C" + i, 1, i * 10m, i / 100m)).ToArray();
        var lines = Read(Db(rows), true, First, First).DayCodes;

        Assert.Equal(300, lines.Count);
        Assert.Equal("2026-10-30|_REST|2|30|0.03", Line(lines.Single(row => (string)row[1]! == "_REST")));
        Assert.Equal("2026-10-30|C301|1|3010|3.01", Line(lines.Single(row => (string)row[1]! == "C301")));
    }
}
