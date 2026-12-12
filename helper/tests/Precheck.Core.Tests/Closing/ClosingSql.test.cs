using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using Precheck.Core.Bit;
using Precheck.Core.Closing;
using Precheck.Core.Revenue;
using Precheck.Core.Stats;
using Precheck.Core.Tests.Bit;
using Precheck.Core.Tests.Revenue;
using Xunit;

namespace Precheck.Core.Tests.Closing;

/// <summary>
/// spec erp-tab TASK-2(REQ-11401). ERP 도우미(feat-erp-pick helper-erp)의 시험을 옮긴 것이다. 주석의 AC-36xx·37xx와 'design.md 3-2' 같은 말은 그때 명세(erp-closing-fill·erp-closing-range)의 번호다.
/// AC-11401.5 마감일지 문장은 모두 SELECT 하나이고 읽기 관문 사슬(Bit/Sql.cs → ClosingSql.IsAllowed·ParametersOf)이 매개변수 표와 함께 받는다.
/// 표 밖·틀린 매개변수는 DB에 닿기 전에 E-BIT-READ-FAILED.
/// AC-11401.6 새 문장은 이름·전화·주민번호·주소·메모 칸을 읽지 않고, 차트번호·생년월일을 결과 칸으로 내지 않는다(그날 번호·만 나이로 바꿔 낸다).
/// </summary>
public class ClosingSqlTests
{
    private static readonly Regex Forbidden = new Regex(
        @"\b(INSERT|UPDATE|DELETE|MERGE|EXEC|EXECUTE|DROP|ALTER|CREATE|TRUNCATE|INTO|GRANT|REVOKE|DENY|OPENROWSET|OPENQUERY|BULK|SHUTDOWN|DBCC|BACKUP|RESTORE|WAITFOR)\b|xp_|sp_",
        RegexOptions.IgnoreCase);

    private static readonly string[] CodeSlots = Enumerable.Range(0, 20).Select(i => "@c" + i).ToArray();

    private static string Squash(string sql) => Regex.Replace(sql, @"\s+", " ").Trim();

    private static Dictionary<string, object?> ValidArgs(string sql) =>
        Sql.ParametersOf(sql).ToDictionary(
            parameter => parameter.Name,
            parameter => (object?)(parameter.Name == "@hospital" ? Synthetic.Scope
                : parameter.Size == 8 ? ClosingFake.DayKey
                : parameter.Size == 12 ? ClosingFake.DayKey + "0000"
                : "CARM1"));

    private static string Shape(string sql) =>
        string.Join(" ", ClosingSql.Parameters[sql].Select(p => p.Name + ":" + p.Kind + "(" + p.Size + ")"));

    // ---- AC-3606.1 읽기 문장 하나·허용 표 ------------------------------------------------------------

    [Fact(DisplayName = "AC-11401.5 새 문장 9개(design.md 3-2, TASK-16 CodeListSql 포함)는 모두 읽기 문장 하나다(SELECT·WITH 시작, WITH면 ') SELECT ', ;·주석·쓰기 낱말 없음)")]
    public void StatementsAreSingleReads()
    {
        Assert.Equal(9, ClosingFake.Statements.Distinct(StringComparer.Ordinal).Count());
        Assert.Equal(
            ClosingFake.Statements.OrderBy(sql => sql, StringComparer.Ordinal),
            ClosingSql.Parameters.Keys.OrderBy(sql => sql, StringComparer.Ordinal));
        foreach (var sql in ClosingFake.Statements)
        {
            Assert.True(sql.StartsWith("SELECT ", StringComparison.Ordinal) || sql.StartsWith("WITH ", StringComparison.Ordinal), sql);
            if (sql.StartsWith("WITH ", StringComparison.Ordinal)) Assert.Contains(") SELECT ", Squash(sql), StringComparison.Ordinal);
            Assert.DoesNotContain(";", sql, StringComparison.Ordinal);
            Assert.DoesNotContain("--", sql, StringComparison.Ordinal);
            Assert.DoesNotContain("/*", sql, StringComparison.Ordinal);
            Assert.DoesNotMatch(Forbidden, sql);
        }
    }

    [Fact(DisplayName = "AC-11401.5 매개변수 표 = 문장 속 @이름, design.md 3-2 그대로(@day·@nextDay Char 8, @from·@to Char 12, @hospital VarChar 32, 주사 코드 @c0~@c19 VarChar 20, 메모 목록은 없음, 코드 목록 @first·@last Char 8)")]
    public void ParameterTableMatchesStatements()
    {
        foreach (var sql in ClosingFake.Statements)
        {
            var named = Regex.Matches(sql, @"@[A-Za-z][A-Za-z0-9]*").Cast<Match>().Select(m => m.Value).Distinct().OrderBy(n => n, StringComparer.Ordinal);
            Assert.Equal(named, ClosingSql.Parameters[sql].Select(p => p.Name).OrderBy(n => n, StringComparer.Ordinal));
        }

        Assert.Equal("@day:Char(8) @from:Char(12) @to:Char(12) @hospital:VarChar(32)", Shape(ClosingSql.DayVisitsSql));
        Assert.Equal("@from:Char(12) @to:Char(12) @hospital:VarChar(32)", Shape(ClosingSql.DayCodesSql));
        Assert.Equal(
            "@from:Char(12) @to:Char(12) @hospital:VarChar(32) " + string.Join(" ", CodeSlots.Select(slot => slot + ":VarChar(20)")),
            Shape(ClosingSql.InjectionFirstSql));
        Assert.Equal("@day:Char(8) @nextDay:Char(8) @hospital:VarChar(32)", Shape(ClosingSql.MoneyExtraSql));
        Assert.Equal("@from:Char(12) @to:Char(12) @hospital:VarChar(32)", Shape(ClosingSql.InpatientSql));
        Assert.Equal("@from:Char(12) @to:Char(12) @hospital:VarChar(32)", Shape(ClosingSql.ReservationKindsSql));
        Assert.Equal("@from:Char(12) @to:Char(12) @hospital:VarChar(32)", Shape(ClosingSql.ReservationPatientsSql));
        Assert.Equal("", Shape(ClosingSql.MemoKindsSql));
        Assert.Equal("@from:Char(12) @to:Char(12) @first:Char(8) @last:Char(8) @hospital:VarChar(32)", Shape(ClosingFake.CodeListSql));
    }

    [Fact(DisplayName = "AC-11401.5 읽기 관문 사슬(Sql.IsAllowed·ReadOnlyGuard)이 마감 문장을 정해 둔 매개변수와 함께 통과시키고 Sql.ParametersOf는 ClosingSql 표를 돌려준다")]
    public void GuardPassesClosingStatements()
    {
        foreach (var sql in ClosingFake.Statements)
        {
            Assert.True(Sql.IsAllowed(sql));
            ReadOnlyGuard.Require(sql);
            ReadOnlyGuard.Require(sql, ValidArgs(sql));
            Assert.Same(ClosingSql.Parameters[sql], Sql.ParametersOf(sql));
            Assert.Same(ClosingSql.Parameters[sql], ClosingSql.ParametersOf(sql));
        }
    }

    public static IEnumerable<object?[]> ChangedStatements()
    {
        foreach (var sql in ClosingFake.Statements)
        {
            yield return new object?[] { sql + " " };
            yield return new object?[] { sql + "; DELETE FROM dbo.OcmInf" };
            yield return new object?[] { sql.ToLowerInvariant() };
        }
        yield return new object?[] { ClosingSql.DayVisitsSql.Replace("@hospital", "'SYNTHETIC'") };
        yield return new object?[] { ClosingSql.ReservationKindsSql.Replace("@hospital", "'SYNTHETIC'") };
    }

    [Theory(DisplayName = "AC-11401.5 글자를 고친 새 문장은 DB에 닿기 전에 E-BIT-READ-FAILED로 막는다")]
    [MemberData(nameof(ChangedStatements))]
    public void GuardRefusesChangedStatements(string sql)
    {
        Assert.False(Sql.IsAllowed(sql));
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(sql)).Code);
        var db = new FakeDb();
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Query(db, sql, new Dictionary<string, object?>(), TimeSpan.FromSeconds(1))).Code);
        Assert.Empty(db.Calls);
    }

    [Fact(DisplayName = "AC-11401.5 매개변수가 빠지거나·더해지거나·글자가 아니거나·길면 막는다(DB에 닿지 않는다)")]
    public void GuardRefusesBadArguments()
    {
        foreach (var sql in ClosingFake.Statements.Where(sql => ClosingSql.Parameters[sql].Length > 0))
        {
            var missing = ValidArgs(sql);
            missing.Remove(missing.Keys.First());
            var extra = ValidArgs(sql);
            extra["@daily"] = "1";
            var notText = ValidArgs(sql);
            notText[notText.Keys.First()] = 20261109;
            var tooLong = ValidArgs(sql);
            tooLong["@hospital"] = new string('S', 33);

            foreach (var args in new[] { missing, extra, notText, tooLong })
            {
                var db = new FakeDb();
                Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Query(db, sql, args, TimeSpan.FromSeconds(1))).Code);
                Assert.Empty(db.Calls);
            }
        }

        var longCode = ValidArgs(ClosingSql.InjectionFirstSql);
        longCode["@c3"] = new string('C', 21);
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(ClosingSql.InjectionFirstSql, longCode)).Code);
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() =>
            ReadOnlyGuard.Require(ClosingSql.MemoKindsSql, new Dictionary<string, object?> { ["@day"] = ClosingFake.DayKey })).Code);
    }

    [Fact(DisplayName = "AC-11401.5 마감 문장은 청구 Sql.All·매출·통계 목록에 끼지 않고(사슬의 한 갈래일 뿐), ClosingSql은 제 문장만 알며, 다른 목록은 그대로 허용된다")]
    public void OtherListsUntouched()
    {
        foreach (var sql in ClosingFake.Statements)
        {
            Assert.DoesNotContain(sql, Sql.All);
            Assert.False(RevenueSql.Parameters.ContainsKey(sql));
            Assert.False(StatsSql.IsAllowed(sql));
        }
        Assert.DoesNotContain(ClosingSql.FindCodesSql, Sql.All);
        foreach (var sql in RevenueSql.Parameters.Keys.Concat(Sql.All).Concat(new[] { Sql.TrendTotalsSql, StatsSql.CodeNamesSql }))
        {
            Assert.True(Sql.IsAllowed(sql));
            Assert.False(ClosingSql.IsAllowed(sql));
            Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ClosingSql.ParametersOf(sql)).Code);
        }
        foreach (var sql in new[] { null, "", "SELECT 1", "SELECT PbsPatNam FROM dbo.PbsInf" })
        {
            Assert.False(Sql.IsAllowed(sql));
            Assert.False(ClosingSql.IsAllowed(sql));
            Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ClosingSql.ParametersOf(sql)).Code);
        }
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => Sql.ParametersOf("SELECT 1")).Code);
    }

    [Fact(DisplayName = "AC-11401.5 ClosingDay·ClosingCodes(Read·Find)가 DB에 보낸 문장은 모두 읽기 관문(ReadOnlyGuard)이 받는 문장이고 매개변수가 그 문장의 표와 같다")]
    public void ReadsGoThroughGuard()
    {
        var rig = new DayRig()
            .Visit("V001", 1, "1", 40, 1000m, "CARM1", "KK090")
            .Visit("V002", 2, "4", 50, 2000m, "AA222");
        rig.Read(
            ClosingFake.Group("carm", "CARM1"),
            ClosingFake.Group("injection", "KK090"),
            ClosingFake.Group("ptVisit", "AA222"));
        var codes = ClosingFake.Quiet();
        ClosingCodes.Read(codes, Synthetic.Scope, ClosingFake.Day);

        var find = new FakeDb();
        find.Answer(ClosingSql.FindCodesSql, _ => new[] { new object?[] { "CARM1", "C-arm 유도" } });
        ClosingCodes.Find(find, "ca", ClosingFake.Day);

        foreach (var call in rig.Db.Calls.Concat(codes.Calls).Concat(find.Calls))
        {
            Assert.True(Sql.IsAllowed(call.Sql));
            ReadOnlyGuard.Require(call.Sql, call.Args);
        }
        foreach (var sql in ClosingFake.Statements.Where(sql => sql != ClosingSql.MemoKindsSql && sql != ClosingFake.CodeListSql)) Assert.Contains(sql, rig.Db.Sqls);
        Assert.Equal(new[] { ClosingFake.CodeListSql, ClosingSql.MemoKindsSql }, codes.Sqls);
        Assert.Equal(new[] { ClosingSql.FindCodesSql }, find.Sqls);
    }

    // ---- closing.findCodes 문장(ErpReadGuard.test.cs에서 옮김) ------------------------------------------

    private static Dictionary<string, object?> FindArgs() => new Dictionary<string, object?>
    {
        ["@day"] = ClosingFake.DayKey,
        ["@starts"] = "CA%",
        ["@contains"] = "%CA%",
    };

    [Fact(DisplayName = "AC-11401.5 FindCodesSql도 읽기 관문 사슬을 지나고(ClosingSql.FindParameters) 매개변수는 @day Char(8)·@starts·@contains VarChar(62) 셋뿐이다")]
    public void FindCodesStatementPasses()
    {
        var sql = ClosingSql.FindCodesSql;
        Assert.Single(ClosingSql.FindParameters);
        Assert.True(ClosingSql.IsAllowed(sql));
        Assert.True(Sql.IsAllowed(sql));
        Assert.Same(ClosingSql.FindParameters[sql], Sql.ParametersOf(sql));
        Assert.Equal("@day:Char(8) @starts:VarChar(62) @contains:VarChar(62)",
            string.Join(" ", Sql.ParametersOf(sql).Select(p => p.Name + ":" + p.Kind + "(" + p.Size + ")")));

        // 문장 속 @이름 = 매개변수 표
        var named = Regex.Matches(sql, @"@[A-Za-z][A-Za-z0-9]*").Cast<Match>().Select(m => m.Value).Distinct().OrderBy(n => n, StringComparer.Ordinal);
        Assert.Equal(named, Sql.ParametersOf(sql).Select(p => p.Name).OrderBy(n => n, StringComparer.Ordinal));

        ReadOnlyGuard.Require(sql);
        ReadOnlyGuard.Require(sql, FindArgs());
        // 글자 20자의 %·_·[가 모두 세 글자로 바뀌고 앞뒤 %를 더한 62자까지 받는다
        var longest = FindArgs();
        longest["@starts"] = string.Concat(Enumerable.Repeat("[%]", 20)) + "%";
        longest["@contains"] = "%" + string.Concat(Enumerable.Repeat("[[]", 20)) + "%";
        ReadOnlyGuard.Require(sql, longest);
    }

    [Fact(DisplayName = "AC-11401.5 FindCodesSql도 고친 글자·빠진·더한·글자 아닌·긴(63자) 매개변수는 DB에 닿기 전에 E-BIT-READ-FAILED")]
    public void FindCodesStatementGuarded()
    {
        var sql = ClosingSql.FindCodesSql;
        foreach (var changed in new[] { sql + " ", sql.Replace("TOP 30", "TOP 3000"), sql + " UNION SELECT PbsPatNam,PbsPatNam FROM dbo.PbsInf" })
        {
            var db = new FakeDb();
            Assert.False(Sql.IsAllowed(changed));
            Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Query(db, changed, FindArgs(), TimeSpan.FromSeconds(1))).Code);
            Assert.Empty(db.Calls);
        }

        var missing = FindArgs();
        missing.Remove("@contains");
        var extra = FindArgs();
        extra["@hospital"] = Synthetic.Scope;
        var notText = FindArgs();
        notText["@day"] = 20261109;
        var tooLong = FindArgs();
        tooLong["@starts"] = new string('C', 63);
        var nullValue = FindArgs();
        nullValue["@contains"] = null;
        foreach (var args in new[] { missing, extra, notText, tooLong, nullValue })
        {
            var db = new FakeDb();
            Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Query(db, sql, args, TimeSpan.FromSeconds(1))).Code);
            Assert.Empty(db.Calls);
        }
    }

    // ---- 병원 범위 · 색인 -------------------------------------------------------------------------------

    [Fact(DisplayName = "AC-11401.5 접수·처방·수납·예약 표를 읽는 문장은 모두 병원 범위(DepMst의 DepHspNum=@hospital)로 거르고, 범위가 없는 둘(MemoKindsSql·FindCodesSql)은 코드표(DtlMst·SeeMst)만 읽는다")]
    public void StatementsAreScopedToHospital()
    {
        var scoped = ClosingFake.Statements.Where(sql => ClosingSql.Parameters[sql].Any(p => p.Name == "@hospital")).ToArray();
        Assert.Equal(8, scoped.Length);
        Assert.All(scoped, sql => Assert.Contains("d.DepHspNum=@hospital", sql, StringComparison.Ordinal));

        string[] Tables(string sql) => Regex.Matches(sql, @"\bdbo\.(\w+)").Cast<Match>().Select(m => m.Groups[1].Value).Distinct().ToArray();
        Assert.Equal(new[] { ClosingSql.MemoKindsSql }, ClosingFake.Statements.Except(scoped));
        Assert.Equal(new[] { "DtlMst" }, Tables(ClosingSql.MemoKindsSql));
        Assert.Equal(new[] { "SeeMst" }, Tables(ClosingSql.FindCodesSql));
    }

    // 비트 색인 규칙(AC-039.3, StatsSql.test.cs와 같은 정규식): 표 칸 둘을 잇는 같음 조건에서 한쪽 칸을 RTRIM·NULLIF(RTRIM(…),'')로 감싼 모양
    private static readonly Regex WrappedColumnJoin = new Regex(
        @"(?:NULLIF\(\s*RTRIM\(\s*[A-Za-z]\w*\.\w+\s*\)\s*,\s*''\s*\)|RTRIM\(\s*[A-Za-z]\w*\.\w+\s*\))\s*=\s*[A-Za-z]\w*\.\w+"
        + @"|[A-Za-z]\w*\.\w+\s*=\s*(?:NULLIF\(\s*)?RTRIM\(\s*[A-Za-z]\w*\.\w+\s*\)",
        RegexOptions.CultureInvariant);

    [Fact(DisplayName = "AC-11401.5 마감 문장도 비트 색인 규칙(AC-039.3)에 맞다: 감싼 칸으로 다른 표 칸과 잇는 같음 조건이 없다")]
    public void StatementsKeepIndexRule()
    {
        foreach (var sql in ClosingFake.Statements.Concat(new[] { ClosingSql.FindCodesSql }))
        {
            var found = WrappedColumnJoin.Match(sql);
            Assert.False(found.Success, found.Success ? found.Value : "");
        }
        Assert.Contains("b.PbsChtNum=V.OcmChtNum", ClosingSql.DayVisitsSql, StringComparison.Ordinal);
    }

    [Fact(DisplayName = "AC-11401.5 진료 문장은 모두 같은 진료 조건(외래·접수취소 아님·상태 7개·병원 범위)과 처방 조건(OdrDelFlg·OdrCanYon·OdrOutCod)을 쓴다")]
    public void VisitConditionsAreShared()
    {
        const string visit = "c.OcmPatTyp='O' AND c.OcmRsuYon<>'O' AND c.OcmComStt IN ('HN','PN','TN','VN','OE','WN','OB')";
        const string scope = "EXISTS(SELECT 1 FROM dbo.DepMst d WHERE d.DepCod=c.OcmDepCod AND d.DepHspNum=@hospital AND LEFT(c.OcmAcpDtm,8) BETWEEN d.DepAdpDte AND d.DepExpDte)";
        const string order = "o.OdrDelFlg='N' AND o.OdrCanYon='N' AND o.OdrOutCod<>'99'";
        foreach (var sql in new[] { ClosingSql.DayVisitsSql, ClosingSql.DayCodesSql, ClosingSql.InjectionFirstSql })
        {
            Assert.Contains(visit, Squash(sql), StringComparison.Ordinal);
            Assert.Contains(scope, Squash(sql), StringComparison.Ordinal);
        }
        foreach (var sql in new[] { ClosingSql.DayCodesSql, ClosingSql.InjectionFirstSql }) Assert.Contains(order, Squash(sql), StringComparison.Ordinal);

        // 주사 처음: 그 전 진료도 같은 진료 조건이다(@from 전)
        var injection = Squash(ClosingSql.InjectionFirstSql);
        Assert.Contains("c.OcmAcpDtm<@from AND " + visit, injection, StringComparison.Ordinal);
        Assert.Equal(2, Regex.Matches(injection, Regex.Escape(scope)).Count);
        Assert.Equal(2, Regex.Matches(injection, Regex.Escape("UPPER(RTRIM(o.OdrCod)) IN (" + string.Join(",", CodeSlots) + ")")).Count);
    }

    // ---- AC-3616.3 코드 목록 문장 하나(TASK-16, design.md 3-2 CodeListSql) -----------------------------------

    [Fact(DisplayName = "AC-11401.5 AC-11401.3 CodeListSql은 ClosingSql.Parameters에 있고 읽기 관문 사슬을 지나며 매개변수가 @from·@to Char 12 · @first·@last Char 8 · @hospital VarChar 32다")]
    public void CodeListIsInTheTable()
    {
        var sql = ClosingFake.CodeListSql;
        Assert.True(ClosingSql.Parameters.ContainsKey(sql));
        Assert.True(Sql.IsAllowed(sql));
        Assert.Equal("@from:Char(12) @to:Char(12) @first:Char(8) @last:Char(8) @hospital:VarChar(32)", Shape(sql));
        ReadOnlyGuard.Require(sql, new Dictionary<string, object?>
        {
            ["@from"] = "202511100000",
            ["@to"] = "202611100000",
            ["@first"] = "20251110",
            ["@last"] = "20261109",
            ["@hospital"] = Synthetic.Scope,
        });
    }

    [Fact(DisplayName = "AC-11401.3 CodeListSql은 SELECT 하나이고 진료·처방 조건이 Sql.TrendCte의 V·R과 같으며(코드는 UPPER(LTRIM(RTRIM()))), 이름은 그 1년에 쓴 코드의 코드표 줄 가운데 CodeNamesSql 차례 첫 줄이다")]
    public void CodeListMatchesTrendConditions()
    {
        var text = Squash(ClosingFake.CodeListSql);
        var trend = Squash(Sql.TrendTotalsSql);

        Assert.StartsWith("WITH V AS ( SELECT c.OcmNum FROM dbo.OcmInf c WHERE ", text, StringComparison.Ordinal);
        // V: Sql.TrendCte의 V와 글자까지 같다
        var visits = trend.Substring(0, trend.IndexOf("), R AS (", StringComparison.Ordinal));
        Assert.StartsWith(visits + "), R AS (", text, StringComparison.Ordinal);
        // R: 처방 조건은 같고 코드는 앞뒤 공백을 모두 뗀 대문자
        Assert.Contains(
            "R AS ( SELECT DISTINCT o.OdrOcmNum VisitId,UPPER(LTRIM(RTRIM(o.OdrCod))) RxCode FROM dbo.OdrInf o JOIN V ON V.OcmNum=o.OdrOcmNum "
            + "WHERE o.OdrDelFlg='N' AND o.OdrCanYon='N' AND o.OdrOutCod<>'99' AND RTRIM(ISNULL(o.OdrCod,''))<>'' )",
            text, StringComparison.Ordinal);
        Assert.Contains("T AS (SELECT RxCode,COUNT_BIG(*) Visits FROM R GROUP BY RxCode)", text, StringComparison.Ordinal);
        // 이름: 그 1년에 쓴 코드의 코드표 줄만, CodeNamesSql과 같은 차례(코드 → 마지막 날에 쓰이는 줄 → 시작일·끝일 늦은 차례 → 이름·종류·청구코드)의 첫 줄
        Assert.Contains(
            "FROM dbo.SeeMst s WHERE s.SeeOdrCod<>'' AND s.SeeAdpDte<=@last AND s.SeeExpDte>=@first AND UPPER(LTRIM(RTRIM(s.SeeOdrCod))) IN (SELECT RxCode FROM T)",
            text, StringComparison.Ordinal);
        Assert.Contains(
            "ROW_NUMBER() OVER (PARTITION BY UPPER(LTRIM(RTRIM(s.SeeOdrCod))) ORDER BY s.SeeOdrCod, CASE WHEN @last BETWEEN s.SeeAdpDte AND s.SeeExpDte THEN 0 ELSE 1 END,"
            + "s.SeeAdpDte DESC,s.SeeExpDte DESC,s.SeeKorNam,s.SeeMdcTyp,s.SeeElcCod) Pick",
            text, StringComparison.Ordinal);
        Assert.Contains("SeeAdpDte DESC, SeeExpDte DESC, SeeKorNam, SeeMdcTyp, SeeElcCod", Squash(StatsSql.CodeNamesSql), StringComparison.Ordinal);
        Assert.EndsWith(") SELECT T.RxCode,T.Visits,N.Name FROM T LEFT JOIN N ON N.Code=T.RxCode AND N.Pick=1", text, StringComparison.Ordinal);
        // 환자 표·차트번호는 읽지 않는다
        Assert.DoesNotContain("Pbs", text, StringComparison.Ordinal);
        Assert.DoesNotContain("ChtNum", text, StringComparison.Ordinal);
        Assert.Single(Regex.Matches(text, @"\bSELECT T\.").Cast<Match>());
    }

    // ---- AC-3604.3 처방 줄 금액(TASK-14, 기본값 (사)) ------------------------------------------------

    /// <summary>RevenueSql.CodeAmounts의 줄 금액 식(전체 수가 = 일수 × 수량 × 단가). 마감일지 묶음 금액도 이 식 그대로다.</summary>
    private const string LineAmount = "CAST(o.OdrDay AS decimal(10,0)) * CASE WHEN o.OdrOutLab = 'S' THEN o.OdrQty ELSE o.OdrDtrQty END * o.OdrPrc";

    [Fact(DisplayName = "AC-11401.1 DayCodesSql 금액 칸 = 원내(OdrOspTyp='I') 줄의 일수 × 수량 × 단가 합 — 식이 RevenueSql.CodeAmounts와 같고, 줄 수는 그대로, 매개변수 표도 그대로(@from·@to·@hospital)")]
    public void DayCodesAmountIsCodeAmountsFormula()
    {
        Assert.Contains(LineAmount, Squash(RevenueSql.CodeAmounts), StringComparison.Ordinal);
        Assert.Contains("o.OdrOspTyp = 'I'", Squash(RevenueSql.CodeAmounts), StringComparison.Ordinal);

        var text = Squash(ClosingSql.DayCodesSql);
        Assert.Contains(
            "SELECT o.OdrOcmNum,UPPER(RTRIM(o.OdrCod)) Code,COUNT_BIG(*) Lines,CAST(SUM(CASE WHEN o.OdrOspTyp='I' THEN " + LineAmount + " END) AS decimal(28,5)) Amount FROM dbo.OdrInf o JOIN V ON V.OcmNum=o.OdrOcmNum ",
            text,
            StringComparison.Ordinal);
        Assert.Single(Regex.Matches(text, Regex.Escape(LineAmount)).Cast<Match>());
        // 원외 줄도 지금처럼 묶음 사람·줄 수(주사 줄 수)에는 든다: 처방 조건에 OdrOspTyp가 없다
        Assert.DoesNotContain("WHERE o.OdrOspTyp", text, StringComparison.Ordinal);
        Assert.Contains("GROUP BY o.OdrOcmNum,UPPER(RTRIM(o.OdrCod))", text, StringComparison.Ordinal);
        Assert.Equal("@from:Char(12) @to:Char(12) @hospital:VarChar(32)", Shape(ClosingSql.DayCodesSql));
    }

    // ---- AC-3606.2 읽지 않는 칸·내지 않는 칸 ----------------------------------------------------------

    [Fact(DisplayName = "AC-11401.6 새 문장은 이름·전화·주민번호·주소·메모 칸을 읽지 않는다(환자 표에서는 차트번호·생년월일만)")]
    public void ReadsOnlyNeededColumns()
    {
        foreach (var sql in ClosingFake.Statements)
        {
            foreach (var dropped in new[] { "PatNam", "Phn", "Tel", "ResNum", "Jmn", "Adr", "Addr", "Cmt", "Emr", "Sex" })
            {
                Assert.DoesNotContain(dropped, sql, StringComparison.OrdinalIgnoreCase);
            }
            var pbs = Regex.Matches(sql, @"\bPbs[A-Z][A-Za-z]*").Cast<Match>().Select(m => m.Value).Distinct();
            Assert.All(pbs, column => Assert.Contains(column, new[] { "PbsInf", "PbsChtNum", "PbsBirDte" }));
        }
        Assert.Contains("PbsBirDte", ClosingSql.DayVisitsSql, StringComparison.Ordinal);
        foreach (var sql in ClosingFake.Statements.Where(sql => sql != ClosingSql.DayVisitsSql)) Assert.DoesNotContain("BirDte", sql, StringComparison.Ordinal);
    }

    /// <summary>문장마다 마지막(바깥) SELECT의 결과 칸 글. 차트번호·생년월일은 그날 번호·만 나이·센 수로만 바뀌어 나온다.</summary>
    public static IEnumerable<object?[]> OutputColumns()
    {
        yield return new object?[]
        {
            ClosingSql.DayVisitsSql,
            "SELECT V.OcmNum,DENSE_RANK() OVER (ORDER BY RTRIM(V.OcmChtNum)) Person,RTRIM(V.OcmDgsNfs) DgsNfs, "
            + "(SELECT MAX(CASE WHEN b.PbsBirDte LIKE '[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' AND ISDATE(b.PbsBirDte)=1 AND b.PbsBirDte<=@day "
            + "THEN (CONVERT(int,@day)-CONVERT(int,b.PbsBirDte))/10000 END) FROM dbo.PbsInf b WHERE b.PbsChtNum=V.OcmChtNum) Age, "
            + "(SELECT TOP 1 p.OrpTotAmt FROM dbo.OrpInf p WHERE p.OrpOcmNum=V.OcmNum AND p.OrpRcpStt<>'C' ORDER BY p.OrpRcpSeq DESC) Total FROM V ORDER BY V.OcmAcpDtm,V.OcmNum",
        };
        yield return new object?[]
        {
            ClosingSql.DayCodesSql,
            "SELECT o.OdrOcmNum,UPPER(RTRIM(o.OdrCod)) Code,COUNT_BIG(*) Lines,CAST(SUM(CASE WHEN o.OdrOspTyp='I' THEN " + LineAmount + " END) AS decimal(28,5)) Amount "
            + "FROM dbo.OdrInf o JOIN V ON V.OcmNum=o.OdrOcmNum ",
        };
        yield return new object?[] { ClosingSql.InjectionFirstSql, "SELECT COUNT_BIG(*) FROM T WHERE NOT EXISTS(" };
        yield return new object?[] { ClosingSql.InpatientSql, "SELECT COUNT_BIG(*) FROM dbo.OcmInf c WHERE " };
        yield return new object?[] { ClosingSql.ReservationKindsSql, "SELECT Kind,COUNT_BIG(*) Total,SUM(Visited) Visited,SUM(Changed) Changed,SUM(Canceled) Canceled FROM R GROUP BY Kind ORDER BY Kind" };
        yield return new object?[] { ClosingSql.ReservationPatientsSql, "SELECT COUNT(DISTINCT NULLIF(RTRIM(r.RsvChtNum),'')) FROM dbo.RsvInf r " };
        yield return new object?[] { ClosingSql.MemoKindsSql, "SELECT RTRIM(DtlCod),RTRIM(DtlCodNam) FROM dbo.DtlMst WHERE DtlTblCod='RESERVMEMO' ORDER BY DtlDspSeq,DtlCod" };
        yield return new object?[] { ClosingFake.CodeListSql, "SELECT T.RxCode,T.Visits,N.Name FROM T LEFT JOIN N ON N.Code=T.RxCode AND N.Pick=1" };
    }

    [Theory(DisplayName = "AC-11401.6 결과 칸에 차트번호·생년월일이 그대로 나오지 않는다(진료번호·그날 번호·만 나이·수·합만)")]
    [MemberData(nameof(OutputColumns))]
    public void OutputsHideChartAndBirth(string sql, string output)
    {
        var text = Squash(sql);
        Assert.Contains(output.Trim(), text, StringComparison.Ordinal);

        // 바깥 SELECT 결과 칸에서 바꿔 내는 식(그날 번호·만 나이·센 수)을 빼면 차트번호·생년월일 칸 이름이 남지 않는다
        var columns = output
            .Replace("DENSE_RANK() OVER (ORDER BY RTRIM(V.OcmChtNum))", "")
            .Replace("COUNT(DISTINCT NULLIF(RTRIM(r.RsvChtNum),''))", "");
        columns = Regex.Replace(columns, @"\(SELECT MAX\(CASE WHEN b\.PbsBirDte .*?\)/10000 END\) FROM dbo\.PbsInf b WHERE b\.PbsChtNum=V\.OcmChtNum\) Age", "");
        Assert.DoesNotContain("ChtNum", columns, StringComparison.Ordinal);
        Assert.DoesNotContain("BirDte", columns, StringComparison.Ordinal);
    }

    [Fact(DisplayName = "AC-11401.6 돈 문장 MoneyExtraSql은 네 합(COO 현금·할인 줄 현금·OrpRcvBil·TPR 현금+카드+계좌)만 내고 차트번호를 쓰지 않는다")]
    public void MoneyExtraIsFourSums()
    {
        var text = Squash(ClosingSql.MoneyExtraSql);
        Assert.DoesNotContain("ChtNum", text, StringComparison.Ordinal);
        Assert.Contains("SUM(r.OrcNewAmt) FROM dbo.OrcInf r WHERE r.OrcAccDte>=@day AND r.OrcAccDte<@nextDay AND r.OrcCod='COO' ", text, StringComparison.Ordinal);
        Assert.Contains("SUM(r.OrcNewAmt) FROM dbo.OrcInf r WHERE r.OrcAccDte>=@day AND r.OrcAccDte<@nextDay AND r.OrcCod IN ('DOD','DOE','DET','DNI','DN1','DN3','DN5') ", text, StringComparison.Ordinal);
        Assert.Contains("SUM(p.OrpRcvBil) FROM dbo.OrpInf p WHERE p.OrpRcpStt<>'C' AND p.OrpAccDte>=@day AND p.OrpAccDte<@nextDay ", text, StringComparison.Ordinal);
        Assert.Contains("SUM(r.OrcNewAmt+r.OrcCrdAmt+r.OrcChkAmt) FROM dbo.OrcInf r WHERE r.OrcAccDte>=@day AND r.OrcAccDte<@nextDay AND r.OrcCod='TPR' ", text, StringComparison.Ordinal);
        Assert.Equal(4, Regex.Matches(text, @"\(SELECT SUM\(").Count);
    }
}
