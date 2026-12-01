using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Precheck.Core.Bit;
using Precheck.Core.Protocol;
using Precheck.Core.Revisit;
using Precheck.Core.Tests.Protocol;
using Precheck.Core.Tests.Revisit;
using Xunit;

namespace Precheck.Core.Tests.Bit;

/// <summary>
/// 리비짓 넣기 잇기(spec revisit-sync TASK-9): RevisitSql을 Bit/Sql.cs 허용 목록 사슬에 이어 Windows SqlBitDb(ReadOnlyGuard → Sql.ParametersOf)가
/// 돌릴 수 있게 하고, 도우미 입구(Program.cs)와 같은 표(embedded commands.json)에 RevisitCommands.Register를 붙이면 revisit.* 넷이 모두 답한다.
/// 열쇠·병원 번호·이름·전화·주민번호·차트번호는 모두 지어낸 것이다(RevisitFake). 진짜 비트·리비짓에 붙지 않는다.
/// </summary>
public class RevisitHelperTests
{
    private static readonly string[] RevisitNames = { "revisit.status", "revisit.link", "revisit.ping", "revisit.push" };

    /// <summary>문장마다 정해 둔 매개변수를 다 채운 값(글자, 길이 안).</summary>
    private static Dictionary<string, object?> ArgsFor(string sql)
    {
        var args = new Dictionary<string, object?>(StringComparer.Ordinal);
        foreach (var param in RevisitSql.ParametersOf(sql))
        {
            args[param.Name] = param.Name switch
            {
                "@from" => "202610290000",
                "@toNext" => "202610310000",
                "@until" => "202610310000",
                "@hospital" => Synthetic.Scope,
                _ => param.Name == "@c00" ? "1001" : "",
            };
        }
        return args;
    }

    private static string Shape(IEnumerable<SqlParam> parameters) =>
        string.Join(" ", parameters.Select(p => p.Name + ":" + p.Kind + ":" + p.Size));

    // ── AC-9711.4 허용 목록 사슬 ─────────────────────────────────

    [Fact(DisplayName = "AC-9711.4 RevisitSql 두 문장(Visits·Charts)은 Bit/Sql.cs 사슬(Sql.IsAllowed)을 지나고, 정해 둔 매개변수와 함께만 ReadOnlyGuard를 통과한다(청구 Sql.All 밖)")]
    public void RevisitSqlPassesBitAllowList()
    {
        Assert.Equal(new[] { RevisitSql.ChartsSql, RevisitSql.VisitsSql }.OrderBy(s => s, StringComparer.Ordinal), RevisitSql.All.OrderBy(s => s, StringComparer.Ordinal));
        foreach (var sql in RevisitSql.All)
        {
            Assert.True(Sql.IsAllowed(sql), sql);
            Assert.DoesNotContain(sql, Sql.All);

            var args = ArgsFor(sql);
            ReadOnlyGuard.Require(sql);
            ReadOnlyGuard.Require(sql, args);

            var extra = new Dictionary<string, object?>(args) { ["@q"] = "가상" };
            Assert.Equal(BitErrors.ReadFailed, Assert.Throws<BitException>(() => ReadOnlyGuard.Require(sql, extra)).Code);
            var missing = new Dictionary<string, object?>(args);
            missing.Remove("@hospital");
            Assert.Equal(BitErrors.ReadFailed, Assert.Throws<BitException>(() => ReadOnlyGuard.Require(sql, missing)).Code);
            var tooLong = new Dictionary<string, object?>(args) { ["@hospital"] = new string('9', 33) };
            Assert.Equal(BitErrors.ReadFailed, Assert.Throws<BitException>(() => ReadOnlyGuard.Require(sql, tooLong)).Code);
            var notText = new Dictionary<string, object?>(args) { ["@hospital"] = 1 };
            Assert.Equal(BitErrors.ReadFailed, Assert.Throws<BitException>(() => ReadOnlyGuard.Require(sql, notText)).Code);
        }
    }

    [Fact(DisplayName = "AC-9711.4 사슬의 매개변수 표(SqlBitDb가 종류·길이를 붙임)는 RevisitSql 표 그대로: Visits @from·@toNext Char 12·@hospital VarChar 32, Charts @c00~@c99 VarChar 20·@until Char 12·@hospital VarChar 32")]
    public void ChainParametersAreRevisitTable()
    {
        Assert.Equal("@from:Char:12 @toNext:Char:12 @hospital:VarChar:32", Shape(Sql.ParametersOf(RevisitSql.VisitsSql)));
        var charts = Sql.ParametersOf(RevisitSql.ChartsSql);
        Assert.Equal(RevisitSql.ChartSlots + 2, charts.Count);
        Assert.Equal(Enumerable.Range(0, RevisitSql.ChartSlots).Select(i => RevisitSql.Slot(i) + ":VarChar:20"), charts.Take(RevisitSql.ChartSlots).Select(p => p.Name + ":" + p.Kind + ":" + p.Size));
        Assert.Equal("@until:Char:12 @hospital:VarChar:32", Shape(charts.Skip(RevisitSql.ChartSlots)));
        foreach (var sql in RevisitSql.All) Assert.Equal(Shape(RevisitSql.ParametersOf(sql)), Shape(Sql.ParametersOf(sql)));
    }

    public static IEnumerable<object?[]> NotAllowed()
    {
        yield return new object?[] { RevisitSql.VisitsSql + " " };
        yield return new object?[] { RevisitSql.VisitsSql.Replace("\n", "\r\n") };
        yield return new object?[] { RevisitSql.VisitsSql.ToLowerInvariant() };
        yield return new object?[] { RevisitSql.VisitsSql + "; DELETE FROM dbo.OcmInf" };
        yield return new object?[] { RevisitSql.ChartsSql.Replace("LEFT(b.PbsResNum,7)", "b.PbsResNum") };
        yield return new object?[] { RevisitSql.ChartsSql.Replace("@hospital", "'X'") };
        yield return new object?[] { "SELECT b.PbsResNum FROM dbo.PbsInf b" };
    }

    [Theory(DisplayName = "AC-9711.4 사슬을 이은 뒤에도 허용 목록 밖 SQL(고친 글·덧붙인 글·주민번호 전체)은 E-BIT-READ-FAILED로 막힌다")]
    [MemberData(nameof(NotAllowed))]
    public void OtherTextStillRefused(string? sql)
    {
        Assert.False(Sql.IsAllowed(sql));
        Assert.Equal(BitErrors.ReadFailed, Assert.Throws<BitException>(() => ReadOnlyGuard.Require(sql!)).Code);
        Assert.Equal(BitErrors.ReadFailed, Assert.Throws<BitException>(() => Sql.ParametersOf(sql!)).Code);
    }

    [Fact(DisplayName = "AC-9711.4 사슬로 도는 RevisitSql 글: SELECT 하나(; · 주석 · 쓰기·실행 낱말 없음), 주민번호는 LEFT(b.PbsResNum,7)로만, 주소·집 전화·메모 칸 없음")]
    public void ChainedTextIsReadOnlyAndNarrow()
    {
        var forbidden = new Regex(@"\b(INSERT|UPDATE|DELETE|MERGE|EXEC|EXECUTE|DROP|ALTER|CREATE|TRUNCATE|INTO|GRANT|REVOKE|DENY|OPENROWSET|OPENQUERY|BULK|SHUTDOWN|DBCC|BACKUP|RESTORE|WAITFOR)\b|xp_|sp_", RegexOptions.IgnoreCase);
        foreach (var sql in RevisitSql.All)
        {
            Assert.StartsWith("SELECT ", sql, StringComparison.Ordinal);
            Assert.DoesNotContain(";", sql);
            Assert.DoesNotContain("--", sql);
            Assert.DoesNotContain("/*", sql);
            Assert.DoesNotMatch(forbidden, sql);
            var withoutLeft = sql.Replace("LEFT(b.PbsResNum,7)", "");
            Assert.DoesNotContain("ResNum", withoutLeft, StringComparison.OrdinalIgnoreCase);
            foreach (var word in new[] { "Adr", "Addr", "Zip", "TelNum", "HomTel", "PbsTel", "Mmo", "Memo", "BilCmt" })
            {
                Assert.DoesNotContain(word, sql, StringComparison.OrdinalIgnoreCase);
            }
        }
        Assert.Contains("LEFT(b.PbsResNum,7)", RevisitSql.ChartsSql, StringComparison.Ordinal);
    }

    // AC-039.3·AC-1001.1 비트 색인 규칙과 같은 정규식: 표 칸 둘을 잇는 같음 조건에서 한쪽 칸을 RTRIM·NULLIF(RTRIM(…),'')로 감싼 모양
    private static readonly Regex WrappedColumnJoin = new Regex(
        @"(?:NULLIF\(\s*RTRIM\(\s*[A-Za-z]\w*\.\w+\s*\)\s*,\s*''\s*\)|RTRIM\(\s*[A-Za-z]\w*\.\w+\s*\))\s*=\s*[A-Za-z]\w*\.\w+"
        + @"|[A-Za-z]\w*\.\w+\s*=\s*(?:NULLIF\(\s*)?RTRIM\(\s*[A-Za-z]\w*\.\w+\s*\)",
        RegexOptions.CultureInvariant);

    [Fact(DisplayName = "AC-9711.4 사슬에 넣은 문장도 비트 색인 규칙(AC-039.3·AC-1001.1)에 맞다: 감싼 칸으로 다른 표 칸과 잇는 같음 조건이 없다")]
    public void RevisitSqlKeepsIndexRule()
    {
        foreach (var sql in RevisitSql.All)
        {
            var found = WrappedColumnJoin.Match(sql);
            Assert.False(found.Success, found.Success ? found.Value : "");
            var text = Regex.Replace(sql, @"\s+", "");
            Assert.Equal(-1, text.IndexOf("NULLIF(RTRIM(c.OcmChtNum),'')=", StringComparison.OrdinalIgnoreCase));
            Assert.Equal(-1, text.IndexOf("=NULLIF(RTRIM(c.OcmChtNum),'')", StringComparison.OrdinalIgnoreCase));
        }
        Assert.Contains("c.OcmChtNum=b.PbsChtNum", RevisitSql.ChartsSql, StringComparison.Ordinal);
    }

    // ── 도우미 입구와 같은 표에 붙이기 ─────────────────────────────

    /// <summary>Program.cs처럼 embedded 표로 Dispatcher를 만들고 Hello·RevisitCommands를 붙인다(Program은 net48 exe라 여기서 부를 수 없다).</summary>
    private sealed class ProgramLike
    {
        public ProgramLike(RevisitRig rig)
        {
            var table = CommandTable.LoadEmbedded();
            Dispatcher = new Dispatcher(table, (name, code) => Log.Add((name, code)));
            Hello.Register(Dispatcher, table);
            RevisitCommands.Register(Dispatcher, rig.Services);
        }

        public Dispatcher Dispatcher { get; }

        public List<(string? Name, string? Code)> Log { get; } = new List<(string? Name, string? Code)>();

        public StringBuilder All { get; } = new StringBuilder();

        public List<JsonElement> Send(string cmd, string argsJson)
        {
            var sink = new ListSink();
            Dispatcher.Handle(Encoding.UTF8.GetBytes(Requests.Envelope(cmd, argsJson, "r-9")), sink);
            foreach (var m in sink.Messages) All.Append(Encoding.UTF8.GetString(m)).Append('\n');
            return sink.Replies;
        }
    }

    [Fact(DisplayName = "AC-9713.5 도우미 입구와 같은 표(embedded commands.json)에 RevisitCommands.Register를 붙이면 revisit.* 넷 모두 처리기가 있다(모르는 명령 아님), push는 조각 답")]
    public void AllFourAnswerWithEmbeddedTable()
    {
        using var rig = new RevisitRig();
        var program = new ProgramLike(rig);
        var table = CommandTable.LoadEmbedded();
        foreach (var name in RevisitNames) Assert.True(table.Has(name), name);

        var status = Assert.Single(program.Send("revisit.status", "{}"));
        Assert.Equal("result", status.GetProperty("type").GetString());

        var link = Assert.Single(program.Send("revisit.link", "{}"));
        Assert.Equal("result", link.GetProperty("type").GetString());
        Assert.True(link.GetProperty("data").GetProperty("saved").GetBoolean());

        var ping = Assert.Single(program.Send("revisit.ping", "{}"));
        Assert.Equal("result", ping.GetProperty("type").GetString());
        Assert.True(ping.GetProperty("data").GetProperty("ok").GetBoolean());

        var push = program.Send("revisit.push", RevisitRig.Args(RevisitRig.Payload(run: "manual", from: null, to: null, dry: true)));
        Assert.True(push.Count >= 2);
        Assert.All(push.Take(push.Count - 1), reply => Assert.Equal("chunk", reply.GetProperty("type").GetString()));
        Assert.Equal("end", push.Last().GetProperty("type").GetString());

        Assert.DoesNotContain(ErrorCodes.UnknownCommand, program.All.ToString(), StringComparison.Ordinal);
    }

    [Fact(DisplayName = "AC-9713.5 도우미 입구 표로 리비짓 명령이 돌 때 기록 줄은 (명령 이름, 오류 번호)뿐: 열쇠·토큰·이름·전화·주민번호·차트번호 없음")]
    public void LogHasNamesAndCodesOnly()
    {
        using var rig = new RevisitRig();
        var program = new ProgramLike(rig);

        program.Send("revisit.ping", "{}");
        program.Send("revisit.link", "{}");
        program.Send("revisit.status", "{}");
        rig.Server.PingStatus = 403;
        program.Send("revisit.ping", "{}");
        program.Send("revisit.push", RevisitRig.Args(RevisitRig.Payload(run: "manual", from: null, to: null, dry: true)));

        Assert.NotEmpty(program.Log);
        Assert.Contains(("revisit.ping", RevisitErrors.NoKey), program.Log);
        Assert.Contains(("revisit.ping", RevisitErrors.Hospital), program.Log);
        Assert.Contains(("revisit.link", (string?)null), program.Log);
        foreach (var (name, code) in program.Log)
        {
            Assert.Contains(name, RevisitNames);
            Assert.True(code == null || Regex.IsMatch(code, "^E-[A-Z]+(-[A-Z]+)*\\z"), code);
        }
        var logText = string.Join("\n", program.Log.Select(entry => entry.Name + " " + entry.Code));
        foreach (var secret in new[] { RevisitFake.ClientId, RevisitFake.Secret, "FAKE-TOKEN", RevisitFake.Name, RevisitFake.Mobile, RevisitFake.Rrn7, RevisitFake.PcTag })
        {
            Assert.DoesNotContain(secret, logText, StringComparison.Ordinal);
        }
    }
}
