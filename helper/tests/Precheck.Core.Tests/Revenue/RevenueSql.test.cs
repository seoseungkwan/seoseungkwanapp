using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using Precheck.Core.Bit;
using Precheck.Core.Revenue;
using Precheck.Core.Tests.Bit;
using Precheck.Core.Tests.BitReadSpeed;
using Precheck.Core.Tests.Stats;
using Xunit;

namespace Precheck.Core.Tests.Revenue;

/// <summary>
/// AC-1001.3 사본은 고치지 않는다. 첫 내원 연결 조건 글 하나(FirstVisitJoin)만 바꾼 사본과 견준다.
/// AC-6203.1(spec new-mark) Patients 사본은 그 위에 신환 칸 바꿈 하나(NewMarkPatients, 보고 Patients와 같은 상수)를 더한 글과 견준다.
/// AC-003.1 원본 문장은 사본과 공백·끝 ;·-- 줄만 다르고, Extra 둘은 원본과 정해 둔 줄만 다르다.
/// AC-003.8 ReadOnlyGuard는 매출 문장 11개(AC-4101.2 날 단위 CodeAmountsByDay 포함)를 정해 둔 매개변수와 함께만 통과시킨다. 기존 Sql 상수·시험은 그대로.
/// </summary>
public class RevenueSqlTests
{
    private const string NormalEnd = "SELECT SUM(OrpTotAmt),SUM(OrpCorAmt),SUM(OrpNonAmt),SUM(CashAmt),SUM(CardAmt),SUM(CheckAmt) FROM NativeRows";
    private const string ReceivableEnd = "SELECT SUM(OrpTotAmt),SUM(OrpCorAmt),SUM(OrpNonAmt),SUM(CorAmt),SUM(CorCrdAmt),SUM(CorChkAmt) FROM NativeRows";
    private const string ExtraEnd = "SELECT SUM(OrpInsAmt),SUM(OrpInsOwn) FROM NativeRows";

    /// <summary>original-sql 사본 이름 → RevenueSql 상수.</summary>
    private static readonly Dictionary<string, string> Originals = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        ["history-guard.sql"] = RevenueSql.HistoryGuard,
        ["unsupported-finance.sql"] = RevenueSql.UnsupportedFinance,
        ["finance-multiplicity.sql"] = RevenueSql.FinanceMultiplicity,
        ["receivable-multiplicity.sql"] = RevenueSql.ReceivableMultiplicity,
        ["finance-normal.sql"] = RevenueSql.FinanceNormal,
        ["finance-receivable.sql"] = RevenueSql.FinanceReceivable,
        ["patients.sql"] = RevenueSql.Patients,
    };

    private static readonly string[] Eleven = Originals.Values
        .Concat(new[] { RevenueSql.CodeAmounts, RevenueSql.FinanceNormalExtra, RevenueSql.FinanceReceivableExtra, RevenueSql.CodeAmountsByDay })
        .ToArray();

    private static string OriginalDirectory()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null)
        {
            var candidate = Path.Combine(dir.FullName, "Revenue", "original-sql");
            if (Directory.Exists(candidate)) return candidate;
            dir = dir.Parent;
        }
        throw new InvalidOperationException("Revenue/original-sql 폴더를 찾지 못했다");
    }

    private static string Squash(string sql) => Regex.Replace(sql, @"\s+", " ").Trim().TrimEnd(';').TrimEnd();

    private static string NoSpace(string sql) => Regex.Replace(sql, @"\s+", "");

    private static string ReadOriginal(string file) =>
        string.Join("\n", File.ReadAllLines(Path.Combine(OriginalDirectory(), file))
            .Where(line => !line.TrimStart().StartsWith("--", StringComparison.Ordinal)));

    private static Dictionary<string, object?> ValidArgs(string sql) =>
        RevenueSql.Parameters[sql].ToDictionary(
            parameter => parameter.Name,
            parameter => (object?)(parameter.Size == 8 ? "20261030" : parameter.Size == 12 ? "202610300000" : Synthetic.Scope));

    // ---- AC-003.1 사본 비교 -------------------------------------------------------------------------

    [Fact(DisplayName = "AC-003.1 AC-1001.3 AC-6203.1 원본 일곱 문장은 연결 조건 한 가지(Patients는 신환 칸 NewMarkPatients까지 두 가지)만 바꾼 사본(original-sql/*.sql)과 공백·끝 ;·-- 줄만 다르다")]
    public void OriginalsMatchCopies()
    {
        var files = Directory.GetFiles(OriginalDirectory(), "*.sql").Select(Path.GetFileName).OrderBy(name => name, StringComparer.Ordinal).ToArray();
        Assert.Equal(Originals.Keys.OrderBy(name => name, StringComparer.Ordinal).ToArray(), files);
        foreach (var pair in Originals) Assert.Equal(Squash(NewMarkPatients.ApplyTo(pair.Key, FirstVisitJoin.ApplyTo(pair.Key, ReadOriginal(pair.Key)))), Squash(pair.Value));
    }

    [Fact(DisplayName = "AC-003.1 사본 맨 위에 출처 한 줄이 있다(원본 커밋 c66488e)")]
    public void CopiesNameTheirSource()
    {
        foreach (var file in Originals.Keys)
        {
            var head = File.ReadAllLines(Path.Combine(OriginalDirectory(), file))[0];
            Assert.StartsWith("-- 출처: ", head, StringComparison.Ordinal);
            Assert.Contains("c66488e", head, StringComparison.Ordinal);
        }
    }

    [Fact(DisplayName = "AC-003.1 FinanceNormalExtra는 원본 FinanceNormal과 마지막 SELECT 줄만 다르다")]
    public void NormalExtraDiffersOnlyInLastLine()
    {
        var original = Squash(ReadOriginal("finance-normal.sql"));
        Assert.EndsWith(NormalEnd, original, StringComparison.Ordinal);
        Assert.Equal(original.Substring(0, original.Length - NormalEnd.Length) + ExtraEnd, Squash(RevenueSql.FinanceNormalExtra));
    }

    [Fact(DisplayName = "AC-003.1 FinanceReceivableExtra는 원본 FinanceReceivable과 마지막 SELECT 줄·NativeRows 칸(p.OrpInsAmt,p.OrpInsOwn)만 다르다")]
    public void ReceivableExtraDiffersOnlyInLastLineAndColumns()
    {
        var original = Squash(ReadOriginal("finance-receivable.sql"));
        const string Columns = "p.OrpNonAmt, r.AllCorAmt";
        Assert.EndsWith(ReceivableEnd, original, StringComparison.Ordinal);
        Assert.Single(Regex.Matches(original, Regex.Escape(Columns)).Cast<Match>());

        var expected = original.Substring(0, original.Length - ReceivableEnd.Length).Replace(Columns, "p.OrpNonAmt, p.OrpInsAmt,p.OrpInsOwn, r.AllCorAmt") + ExtraEnd;
        Assert.Equal(expected, Squash(RevenueSql.FinanceReceivableExtra));
    }

    /// <summary>
    /// 문장 글자만 본다. 상태 코드의 뜻은 저장소에 적혀 있지 않아 접수취소가 빠진다는 증명이 아니다(증명은 의원 PC 확인표 ②, design.md 2절 5).
    /// 입원 쪽 줄(FirstVisits)에 VC·CN·CR이 있으므로 문장 전체가 아니라 PeriodVisits 안만 본다.
    /// </summary>
    [Fact(DisplayName = "AC-003.4 RevenueSql.Patients의 PeriodVisits에 세 조건이 있고, 허용 목록은 WN·HN·TN·PN뿐이라 VC·CN·CR이 없다")]
    public void PeriodVisitsPinsThreeConditions()
    {
        var sql = Squash(RevenueSql.Patients);
        const string Open = "WITH PeriodVisits AS (";
        var end = sql.IndexOf("), Patients AS (", StringComparison.Ordinal);
        Assert.StartsWith(Open, sql, StringComparison.Ordinal);
        Assert.True(end > Open.Length);
        var periodVisits = sql.Substring(Open.Length, end - Open.Length);

        Assert.Contains("c.OcmPatTyp='O'", periodVisits, StringComparison.Ordinal);
        Assert.Contains("c.OcmComStt IN ('WN','HN','TN','PN')", periodVisits, StringComparison.Ordinal);
        Assert.Contains("c.OcmRsuYon<>'O'", periodVisits, StringComparison.Ordinal);

        var allowed = Assert.Single(Regex.Matches(periodVisits, @"OcmComStt\s+(?:NOT\s+)?IN\s*\(([^)]*)\)").Cast<Match>()).Groups[1].Value;
        Assert.Equal(new[] { "'WN'", "'HN'", "'TN'", "'PN'" }, allowed.Split(','));
        foreach (var excluded in new[] { "VC", "CN", "CR" }) Assert.DoesNotContain(excluded, periodVisits, StringComparison.Ordinal);

        // 시험이 빈 곳을 보지 않는지: 입원 쪽 줄의 글자는 문장 전체에는 그대로 있다
        Assert.Contains("OcmComStt NOT IN ('VC','CN','CR')", sql, StringComparison.Ordinal);
    }

    [Fact(DisplayName = "AC-003.4 RevenueSql.Patients의 첫째 칸은 PeriodVisits 줄 수다(DISTINCT 없음, 같은 사람의 여러 접수는 여러 건)")]
    public void FirstColumnCountsPeriodVisitRows()
    {
        var sql = Squash(RevenueSql.Patients);
        Assert.Contains(") SELECT (SELECT COUNT_BIG(*) FROM PeriodVisits), (SELECT COUNT_BIG(", sql, StringComparison.Ordinal);
    }

    [Fact(DisplayName = "AC-6203.1 RevenueSql.Patients 둘째 칸(신환)은 기간 안 센 접수(PeriodVisits)에 신환 표시('1')가 하나라도 있는 서로 다른 환자 수이고, 나머지 네 칸은 그대로, 보고 Patients와 글자가 같다")]
    public void SecondColumnCountsNewMarkPatients()
    {
        var sql = Squash(RevenueSql.Patients);
        Assert.Contains(") SELECT (SELECT COUNT_BIG(*) FROM PeriodVisits), " + NewMarkPatients.NewColumn + ", (SELECT COUNT_BIG(*) FROM PeriodVisits WHERE PatientId IS NULL),"
            + " (SELECT COUNT_BIG(*)-COUNT(DISTINCT VisitId) FROM PeriodVisits),"
            + " (SELECT COUNT_BIG(*) FROM Patients p LEFT JOIN FirstVisits f ON f.PatientId=p.PatientId WHERE f.PatientId IS NULL)", sql, StringComparison.Ordinal);
        Assert.EndsWith("WHERE f.PatientId IS NULL)", sql, StringComparison.Ordinal);
        Assert.DoesNotContain(NewMarkPatients.OldColumn, sql, StringComparison.Ordinal);
        Assert.Single(Regex.Matches(sql, "OcmDgsNfs").Cast<Match>());

        // 첫 내원(FirstVisits)은 지우지 않는다: 다섯째 칸(첫 내원 못 찾음)이 그대로 쓴다
        Assert.Contains("), FirstVisits AS (", sql, StringComparison.Ordinal);
        Assert.Equal(Precheck.Core.Stats.StatsSql.PatientsSql, RevenueSql.Patients);

        Assert.True(Sql.IsAllowed(RevenueSql.Patients));
        ReadOnlyGuard.Require(RevenueSql.Patients, ValidArgs(RevenueSql.Patients));
        Assert.Equal(new[] { "@from:Char:12", "@to:Char:12", "@hospital:VarChar:32" }, RevenueSql.Parameters[RevenueSql.Patients].Select(p => p.Name + ":" + p.Kind + ":" + p.Size));
    }

    [Fact(DisplayName = "AC-003.5 CodeAmounts는 원본 TrendDataSource 금액 식(일수 × 수량 × 단가, MissingValues)과 SeeMst 이름을 쓴다")]
    public void CodeAmountsUsesOriginalFormula()
    {
        var sql = NoSpace(RevenueSql.CodeAmounts);
        Assert.Contains(NoSpace("CAST(SUM(CAST(o.OdrDay AS decimal(10,0)) * CASE WHEN o.OdrOutLab = 'S' THEN o.OdrQty ELSE o.OdrDtrQty END * o.OdrPrc) AS decimal(28,5)) AS Amount"), sql, StringComparison.Ordinal);
        Assert.Contains(NoSpace("SUM(CASE WHEN o.OdrDay IS NULL OR o.OdrPrc IS NULL OR (CASE WHEN o.OdrOutLab = 'S' THEN o.OdrQty ELSE o.OdrDtrQty END) IS NULL THEN CONVERT(bigint,1) ELSE CONVERT(bigint,0) END) AS MissingValues"), sql, StringComparison.Ordinal);
        Assert.Contains(NoSpace("o.OdrDelFlg = 'N' AND o.OdrCanYon = 'N' AND o.OdrOspTyp = 'I' AND o.OdrOutCod <> '99'"), sql, StringComparison.Ordinal);
        Assert.Contains(NoSpace("(SELECT TOP 1 RTRIM(s.SeeKorNam) FROM dbo.SeeMst s WHERE s.SeeOdrCod = c.Code ORDER BY s.SeeAdpDte DESC) AS Name"), sql, StringComparison.Ordinal);
    }

    [Fact(DisplayName = "AC-039.1 CodeAmounts 이름 하위 질의는 SeeOdrCod를 RTRIM으로 감싸지 않고(s.SeeOdrCod = c.Code) 나머지 글·매개변수·관문은 그대로다")]
    public void CodeAmountsNameLookupUsesBareColumn()
    {
        var sql = Squash(RevenueSql.CodeAmounts);
        Assert.Contains("(SELECT TOP 1 RTRIM(s.SeeKorNam) FROM dbo.SeeMst s WHERE s.SeeOdrCod = c.Code ORDER BY s.SeeAdpDte DESC) AS Name", sql, StringComparison.Ordinal);
        Assert.DoesNotContain("RTRIM(s.SeeOdrCod)", sql, StringComparison.Ordinal);

        // 빈 코드는 그대로 Codes 줄에서 뺀다(그래서 c.Code는 빈 글자가 아니다)
        Assert.StartsWith(CodesHead, sql, StringComparison.Ordinal);
        Assert.Contains("WHERE o.OdrDtm >= @from AND o.OdrDtm < @to AND RTRIM(o.OdrCod) <> ''", sql, StringComparison.Ordinal);
        Assert.Single(Regex.Matches(sql, Regex.Escape(CodesGroup)).Cast<Match>());
        Assert.EndsWith("ORDER BY s.SeeAdpDte DESC) AS Name FROM Codes c", sql, StringComparison.Ordinal);
        Assert.DoesNotContain("Cht", NoSpace(RevenueSql.CodeAmounts), StringComparison.Ordinal);

        Assert.True(Sql.IsAllowed(RevenueSql.CodeAmounts));
        ReadOnlyGuard.Require(RevenueSql.CodeAmounts, ValidArgs(RevenueSql.CodeAmounts));
        Assert.Equal(new[] { "@from:Char:12", "@to:Char:12", "@hospital:VarChar:32" }, RevenueSql.Parameters[RevenueSql.CodeAmounts].Select(p => p.Name + ":" + p.Kind + ":" + p.Size));
    }

    [Fact(DisplayName = "AC-003.7 새 문장은 차트번호 칸을 답으로 내지 않는다(합계·건수·처방 코드뿐)")]
    public void NewStatementsDoNotSelectCharts()
    {
        Assert.DoesNotContain("Cht", NoSpace(RevenueSql.CodeAmounts), StringComparison.Ordinal);
        Assert.EndsWith(ExtraEnd, Squash(RevenueSql.FinanceNormalExtra), StringComparison.Ordinal);
        Assert.EndsWith(ExtraEnd, Squash(RevenueSql.FinanceReceivableExtra), StringComparison.Ordinal);
    }

    // ---- AC-003.8 허용 목록 -------------------------------------------------------------------------

    [Fact(DisplayName = "AC-003.8 AC-4101.2 매출 문장은 11개(날 단위 CodeAmountsByDay 더함)이고 모두 읽기 문장 하나다(SELECT·WITH 시작, ;·주석·쓰기 낱말 없음)")]
    public void StatementsAreSingleReads()
    {
        var forbidden = new Regex(@"\b(INSERT|UPDATE|DELETE|MERGE|EXEC|EXECUTE|DROP|ALTER|CREATE|TRUNCATE|INTO|GRANT|REVOKE|DENY|OPENROWSET|OPENQUERY|BULK|SHUTDOWN|DBCC|BACKUP|RESTORE|WAITFOR)\b|xp_|sp_", RegexOptions.IgnoreCase);
        Assert.Equal(11, Eleven.Distinct(StringComparer.Ordinal).Count());
        Assert.Equal(Eleven.OrderBy(sql => sql, StringComparer.Ordinal), RevenueSql.Parameters.Keys.OrderBy(sql => sql, StringComparer.Ordinal));
        foreach (var sql in Eleven)
        {
            Assert.True(sql.StartsWith("SELECT ", StringComparison.Ordinal) || sql.StartsWith("WITH ", StringComparison.Ordinal));
            Assert.DoesNotContain(";", sql, StringComparison.Ordinal);
            Assert.DoesNotContain("--", sql, StringComparison.Ordinal);
            Assert.DoesNotContain("/*", sql, StringComparison.Ordinal);
            Assert.DoesNotMatch(forbidden, sql);
        }
    }

    [Fact(DisplayName = "AC-003.8 매개변수 표 = 문장 속 @이름, 종류·길이는 @day·@nextDay Char 8, @from·@to Char 12, @hospital VarChar 32")]
    public void ParameterTableMatchesStatements()
    {
        var kinds = new Dictionary<string, string>(StringComparer.Ordinal)
        {
            ["@day"] = "Char:8",
            ["@nextDay"] = "Char:8",
            ["@from"] = "Char:12",
            ["@to"] = "Char:12",
            ["@hospital"] = "VarChar:32",
        };
        foreach (var sql in Eleven)
        {
            var named = Regex.Matches(sql, @"@\w+").Cast<Match>().Select(m => m.Value).Distinct().OrderBy(name => name, StringComparer.Ordinal);
            var declared = RevenueSql.Parameters[sql];
            Assert.Equal(named, declared.Select(p => p.Name).OrderBy(name => name, StringComparer.Ordinal));
            foreach (var parameter in declared) Assert.Equal(kinds[parameter.Name], parameter.Kind + ":" + parameter.Size);
        }
        Assert.Empty(RevenueSql.Parameters[RevenueSql.HistoryGuard]);
    }

    [Fact(DisplayName = "AC-003.8 ReadOnlyGuard는 매출 문장을 정해 둔 매개변수와 함께 통과시키고 표를 돌려준다")]
    public void GuardPassesRevenueStatements()
    {
        foreach (var sql in Eleven)
        {
            Assert.True(Sql.IsAllowed(sql));
            ReadOnlyGuard.Require(sql);
            ReadOnlyGuard.Require(sql, ValidArgs(sql));
            Assert.Same(RevenueSql.Parameters[sql], Sql.ParametersOf(sql));
        }
    }

    public static IEnumerable<object?[]> BadStatements()
    {
        yield return new object?[] { RevenueSql.Patients + " " };
        yield return new object?[] { RevenueSql.CodeAmounts + "; DELETE FROM dbo.OdrInf" };
        yield return new object?[] { RevenueSql.Patients.ToLowerInvariant() };
        yield return new object?[] { RevenueSql.CodeAmounts.Replace("@hospital", "'SYNTHETIC'") };
    }

    [Theory(DisplayName = "AC-003.8 글자를 고친 매출 문장은 E-BIT-READ-FAILED로 막는다")]
    [MemberData(nameof(BadStatements))]
    public void GuardRefusesChangedStatements(string sql)
    {
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(sql)).Code);
    }

    [Fact(DisplayName = "AC-003.8 매개변수가 빠지거나·더해지거나·글자가 아니거나·길면 막는다")]
    public void GuardRefusesBadArguments()
    {
        foreach (var sql in Eleven.Where(sql => RevenueSql.Parameters[sql].Length > 0))
        {
            var missing = ValidArgs(sql);
            missing.Remove(missing.Keys.First());
            Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(sql, missing)).Code);

            var extra = ValidArgs(sql);
            extra["@daily"] = "1";
            Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(sql, extra)).Code);

            var notText = ValidArgs(sql);
            notText[notText.Keys.First()] = 20261030;
            Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(sql, notText)).Code);

            var tooLong = ValidArgs(sql);
            tooLong[tooLong.Keys.First()] = new string('1', 33);
            Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(sql, tooLong)).Code);
        }
        var history = new Dictionary<string, object?> { ["@day"] = "20261030" };
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(RevenueSql.HistoryGuard, history)).Code);
    }

    // Sql.All의 정확한 목록은 ReadOnlyGuard.test.cs가 본다(청구 쪽이 자기 문장을 더했다). 여기서는 매출이 그 목록을 건드리지 않는 것만 본다
    [Fact(DisplayName = "AC-003.8 기존 Sql 상수는 그대로다(Sql.All에 원본 4개가 있고, 매출 문장은 끼지 않음)")]
    public void ExistingListUntouched()
    {
        foreach (var sql in new[] { Sql.UserScopeSql, Sql.ScopesSql, Sql.InstitutionSql, Sql.SnapshotStateSql }) Assert.Contains(sql, Sql.All);
        foreach (var sql in RevenueSql.Parameters.Keys) Assert.DoesNotContain(sql, Sql.All);
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => Sql.ParametersOf("SELECT 1")).Code);
    }

    // ---- AC-4101.2 날 단위 처방 금액 문장 ---------------------------------------------------------------

    private const string CodesHead = "WITH Codes AS ( SELECT RTRIM(o.OdrCod) AS Code,";
    private const string CodesGroup = "GROUP BY RTRIM(o.OdrCod))";

    [Fact(DisplayName = "AC-4101.2 AC-17701.3 CodeAmountsByDay는 CodeAmounts와 WHERE·금액 식·MissingValues가 글자까지 같고, 첫 칸 LEFT(o.OdrDtm,8) AS Day·MissingValues 뒤 총투여량 칸 Qty(inv-bit-out)·GROUP BY 줄·끝 SELECT(이름 하위 질의 없음)만 다르다")]
    public void DayStatementDiffersOnlyInDayColumn()
    {
        var old = Squash(RevenueSql.CodeAmounts);
        Assert.StartsWith(CodesHead, old, StringComparison.Ordinal);
        Assert.Single(Regex.Matches(old, Regex.Escape(CodesGroup)).Cast<Match>());
        var body = old.Substring(CodesHead.Length, old.IndexOf(CodesGroup, StringComparison.Ordinal) - CodesHead.Length);

        // 견주는 몸통에 WHERE·금액 식·MissingValues가 다 들어 있다(빈 곳을 견주지 않는다)
        Assert.Contains("AS Amount", body, StringComparison.Ordinal);
        Assert.Contains("AS MissingValues", body, StringComparison.Ordinal);
        Assert.Contains("WHERE o.OdrDtm >= @from AND o.OdrDtm < @to", body, StringComparison.Ordinal);
        Assert.Contains("c.OcmRsuYon <> 'O')", body, StringComparison.Ordinal);

        var expected = "WITH Codes AS ( SELECT LEFT(o.OdrDtm,8) AS Day, RTRIM(o.OdrCod) AS Code,"
            + body.Replace(" AS MissingValues FROM dbo.OdrInf o ", " AS MissingValues, " + RevenueQtyTests.QtyColumn + " FROM dbo.OdrInf o ")
            + "GROUP BY LEFT(o.OdrDtm,8), RTRIM(o.OdrCod)) " + RevenueQtyTests.DayEnd;
        Assert.Equal(expected, Squash(RevenueSql.CodeAmountsByDay));
    }

    [Fact(DisplayName = "AC-4101.2 AC-17701.3 CodeAmountsByDay는 이름(SeeMst)·차트번호·환자 칸을 읽지 않는다: 답 칸은 Day·Code·Lines·Amount·MissingValues·Qty 여섯뿐")]
    public void DayStatementReadsNoPatientColumns()
    {
        var sql = Squash(RevenueSql.CodeAmountsByDay);
        foreach (var word in new[] { "SeeMst", "SeeKorNam", "Nam", "Cht", "Pbs", "SELECT TOP" }) Assert.DoesNotContain(word, sql, StringComparison.Ordinal);
        Assert.EndsWith(") " + RevenueQtyTests.DayEnd, sql, StringComparison.Ordinal);
    }

    [Fact(DisplayName = "AC-4101.2 CodeAmountsByDay 매개변수 표는 @from·@to Char 12·@hospital VarChar 32 셋뿐이고 관문(허용 목록)을 지난다")]
    public void DayStatementParameters()
    {
        var sql = RevenueSql.CodeAmountsByDay;
        Assert.Equal(
            new[] { "@from:Char:12", "@to:Char:12", "@hospital:VarChar:32" },
            RevenueSql.Parameters[sql].Select(p => p.Name + ":" + p.Kind + ":" + p.Size));
        Assert.True(Sql.IsAllowed(sql));
        Assert.Same(RevenueSql.Parameters[sql], Sql.ParametersOf(sql));
        Assert.DoesNotContain(sql, Sql.All);

        var db = new FakeDb().Answer(sql, _ => new object?[0][]);
        ReadOnlyGuard.Query(db, sql, ValidArgs(sql), TimeSpan.FromSeconds(90));
        Assert.Single(db.Calls);
    }

    public static IEnumerable<object?[]> BadDayStatements()
    {
        yield return new object?[] { "끝 공백", RevenueSql.CodeAmountsByDay + " " };
        yield return new object?[] { "이어 붙임", RevenueSql.CodeAmountsByDay + "; DELETE FROM dbo.OdrInf" };
        yield return new object?[] { "소문자", RevenueSql.CodeAmountsByDay.ToLowerInvariant() };
        yield return new object?[] { "병원 글자 박음", RevenueSql.CodeAmountsByDay.Replace("@hospital", "'SYNTHETIC'") };
        yield return new object?[] { "날 자리 바꿈", RevenueSql.CodeAmountsByDay.Replace("LEFT(o.OdrDtm,8)", "LEFT(o.OdrDtm,6)") };
        yield return new object?[] { "이름 칸 더함", RevenueSql.CodeAmountsByDay.Replace("c.Qty FROM", "c.Qty, (SELECT TOP 1 RTRIM(s.SeeKorNam) FROM dbo.SeeMst s) AS Name FROM") };
        yield return new object?[] { "총투여량 칸 뺌", RevenueSql.CodeAmountsByDay.Replace(", c.Qty FROM", " FROM") };
    }

    [Theory(DisplayName = "AC-4101.2 글자를 고친 CodeAmountsByDay는 DB에 닿기 전에 E-BIT-READ-FAILED로 막는다")]
    [MemberData(nameof(BadDayStatements))]
    public void GuardRefusesChangedDayStatement(string what, string sql)
    {
        Assert.NotEmpty(what);
        Assert.NotEqual(RevenueSql.CodeAmountsByDay, sql);
        var db = new FakeDb().Answer(sql, _ => new object?[0][]);
        var args = ValidArgs(RevenueSql.CodeAmountsByDay);
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Query(db, sql, args, TimeSpan.FromSeconds(90))).Code);
        Assert.Empty(db.Calls);
    }

    public static IEnumerable<object?[]> BadDayArguments()
    {
        yield return new object?[] { "@day 더함", "@day", "20261030", null };
        yield return new object?[] { "@hospital 빠짐", null, null, "@hospital" };
        yield return new object?[] { "@from 13자", "@from", "2026103000000", null };
        yield return new object?[] { "@to 숫자", "@to", 202610310000L, null };
    }

    [Theory(DisplayName = "AC-4101.2 CodeAmountsByDay에 다른 매개변수(더함·빠짐·긺·글자 아님)를 주면 DB에 닿기 전에 E-BIT-READ-FAILED")]
    [MemberData(nameof(BadDayArguments))]
    public void GuardRefusesOtherDayArguments(string what, string? set, object? value, string? remove)
    {
        Assert.NotEmpty(what);
        var sql = RevenueSql.CodeAmountsByDay;
        var args = ValidArgs(sql);
        if (set != null) args[set] = value;
        if (remove != null) args.Remove(remove);
        var db = new FakeDb().Answer(sql, _ => new object?[0][]);
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Query(db, sql, args, TimeSpan.FromSeconds(90))).Code);
        Assert.Empty(db.Calls);
    }
}
