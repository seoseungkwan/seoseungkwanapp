using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using Precheck.Core.Bit;
using Precheck.Core.Stats;
using Precheck.Core.Tests.BitReadSpeed;
using Precheck.Core.Tests.HelperStatsSpeed;
using Xunit;

namespace Precheck.Core.Tests.Stats;

/// <summary>
/// AC-6203.1(spec new-mark) 원본 사본과 상수 사이에 허용하는 바꿈 하나: 보고 Patients(report-patients.sql)·매출 Patients(Revenue patients.sql)의
/// 둘째 칸(신환)만 '첫 내원일이 기간 안인 환자 수'에서 '기간 안 센 접수에 신환 표시(OcmDgsNfs='1')가 하나라도 있는 서로 다른 환자 수'로 바꿨다.
/// 사본은 고치지 않고, 견주기 전에 이 바꿈만 더한다(첫 내원 연결 조건 FirstVisitJoin과 같은 방식). 바꿀 사본에 옛 글이 정확히 한 번 있는지도 본다.
/// 기간 합계 사본(rx-visit-split-summary.sql)에도 같은 옛 글이 있지만 그 문장(VisitSummarySql)은 바꾸지 않는다.
/// </summary>
internal static class NewMarkPatients
{
    public const string OldColumn = "(SELECT COUNT_BIG(*) FROM FirstVisits WHERE FirstDtm>=@from)";
    public const string NewColumn = "(SELECT COUNT_BIG(DISTINCT v.PatientId) FROM PeriodVisits v JOIN dbo.OcmInf o ON o.OcmNum=v.VisitId WHERE v.PatientId IS NOT NULL AND o.OcmDgsNfs='1')";

    private static readonly HashSet<string> ChangedCopies = new HashSet<string>(StringComparer.Ordinal)
    {
        "report-patients.sql",
        "patients.sql",
    };

    public static string ApplyTo(string file, string original)
    {
        if (!ChangedCopies.Contains(file)) return original;
        Assert.Equal(1, FirstVisitJoin.Count(original, OldColumn));
        return original.Replace(OldColumn, NewColumn);
    }
}

/// <summary>
/// AC-1001.3 사본은 고치지 않는다. 첫 내원 연결 조건 글 하나(FirstVisitJoin)만 바꾼 사본과 견주고, 아래 "공백만 다르다"는 그 바꾼 사본 기준이다.
/// AC-3401.3 기간 합계·날짜별 사본은 그 위에 첫 내원 잇기 글 하나(FirstVisitHash)를 해시 잇기로 더 바꾼 글과 견주고, 접수 줄 SELECT도 해시 잇기다.
/// AC-503.2 통계 SQL(StatsSql)은 원본 문장 사본(original-sql/*.sql)과 공백만 다르다. 진료 줄 SQL만 원본 RowsSql에서
/// 처방 코드 거르기 한 덩어리를 뺐다. 모두 매개변수를 받는 SELECT이고 ReadOnlyGuard를 지난다. 청구 Sql.All은 그대로다.
/// AC-504.4 보고 SQL도 원본 사본과 공백만 다르다(끝의 ;와 원본 주석도 그대로). @daily는 Char(1)로 관문을 지난다.
/// AC-503.5 접수 줄 SQL은 원본에 없는 새 문장이라 사본 대조는 그 Visits 부분에만 하고, 뒤의 SELECT는 정해 둔 글과 견준다.
/// </summary>
public class StatsSqlTests
{
    /// <summary>original-sql 사본 이름 → StatsSql 상수(진료 줄은 따로 견준다).</summary>
    private static readonly Dictionary<string, string> Originals = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        ["rx-visit-split-summary.sql"] = StatsSql.VisitSummarySql,
        ["rx-visit-split-days.sql"] = StatsSql.VisitDaysSql,
        ["trend-code-names.sql"] = StatsSql.CodeNamesSql,
        ["report-history-guard.sql"] = StatsSql.HistoryGuardSql,
    };

    /// <summary>원본 OperationalReportSql 사본 이름 → StatsSql 상수(TASK-4).</summary>
    private static readonly Dictionary<string, string> ReportOriginals = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        ["report-unsupported-finance.sql"] = StatsSql.UnsupportedFinanceSql,
        ["report-patients.sql"] = StatsSql.PatientsSql,
        ["report-treatments.sql"] = StatsSql.TreatmentsSql,
        ["report-la-codes.sql"] = StatsSql.LaCodesSql,
        ["report-finance-normal.sql"] = StatsSql.FinanceNormalSql,
        ["report-finance-receivable.sql"] = StatsSql.FinanceReceivableSql,
        ["report-finance-multiplicity.sql"] = StatsSql.FinanceMultiplicitySql,
        ["report-receivable-multiplicity.sql"] = StatsSql.ReceivableMultiplicitySql,
    };

    private const string RowsOriginal = "rx-visit-split-visits-rows.sql";

    // 원본 RowsSql에서 빼는 한 덩어리의 처음과 끝(공백을 한 칸으로 줄인 글 기준)
    private const string BlockStart = "AND (UPPER(RTRIM(o.OdrCod)) IN (@c0,";
    private const string BlockEnd = "OR (@eswt=1 AND CHARINDEX('ESWT',UPPER(RTRIM(o.OdrCod)))>0))";

    // 사본에서 Visits 부분이 끝나고 처방 쪽이 시작하는 자리(공백을 한 칸으로 줄인 글 기준)
    private const string OrdersStart = ", Orders AS (";

    // AC-503.5의 SELECT 글(공백을 한 칸으로 줄인 글 기준). AC-4401.2 다섯째 칸(그 환자·날 '3' 접수 수)과 OcmInf 접수 번호 잇기만 더했다(first90 design.md 2-1).
    // AC-6201.1(spec new-mark) 그 뒤에 여섯째 칸(그 환자·날 신환 표시 '1' 접수 수) 한 칸만 더했다
    private const string PatientDaysSelect = "SELECT v.PatientId,v.VisitDay,COUNT_BIG(*) Visits,LEFT(f.FirstDtm,8) FirstDay, SUM(CASE WHEN o.OcmDgsNfs='3' THEN 1 ELSE 0 END) First90,SUM(CASE WHEN o.OcmDgsNfs='1' THEN 1 ELSE 0 END) NewMark FROM PeriodVisits v LEFT HASH JOIN FirstVisits f ON f.PatientId=v.PatientId JOIN dbo.OcmInf o ON o.OcmNum=v.VisitId WHERE v.PatientId IS NOT NULL GROUP BY v.PatientId,v.VisitDay,f.FirstDtm ORDER BY v.PatientId,v.VisitDay";

    private static readonly string[] Constants =
    {
        StatsSql.VisitRowsSql, StatsSql.PatientDaysSql, StatsSql.VisitSummarySql, StatsSql.VisitDaysSql, StatsSql.CodeNamesSql, StatsSql.HistoryGuardSql,
    };

    // 원본 그대로라 남긴 글(AC-504.4 공백만 다름). 이 밖의 ;·주석은 어느 문장에도 없어야 한다
    private static readonly string[] EndsWithSemicolon = { StatsSql.FinanceNormalSql, StatsSql.FinanceReceivableSql, StatsSql.ReceivableMultiplicitySql };
    private const string KeptComment = "-- Equivalent to the original inner/outer grouped financial projection's -- keys. Original MAX date deliberately ranges beyond the selected period.";

    private static string OriginalDirectory()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null)
        {
            var candidate = Path.Combine(dir.FullName, "Stats", "original-sql");
            if (Directory.Exists(candidate)) return candidate;
            dir = dir.Parent;
        }
        throw new InvalidOperationException("Stats/original-sql 폴더를 찾지 못했다");
    }

    private static string Squash(string sql) => Regex.Replace(sql, @"\s+", " ").Trim();

    private static string NoSpace(string sql) => Regex.Replace(sql, @"\s+", "");

    /// <summary>사본 글: 머리의 설명 주석 줄만 뺀다(원본 문장 안의 주석은 원본 글이라 남긴다).</summary>
    private static string ReadOriginal(string file) =>
        string.Join("\n", File.ReadAllLines(Path.Combine(OriginalDirectory(), file)).SkipWhile(line => line.TrimStart().StartsWith("--", StringComparison.Ordinal)));

    /// <summary>원본 그대로라 남긴 ; 와 주석만 정확히 뺀 글. 이 글에는 ;·주석이 하나도 없어야 한다.</summary>
    private static string WithoutKeptOriginalText(string sql)
    {
        var text = Squash(sql);
        if (sql == StatsSql.FinanceMultiplicitySql)
        {
            Assert.Equal(1, Count(text, KeptComment));
            text = text.Replace(KeptComment, "");
        }
        if (EndsWithSemicolon.Contains(sql))
        {
            Assert.EndsWith(";", text);
            text = text.Substring(0, text.Length - 1);
        }
        return text;
    }

    private static int Count(string text, string part)
    {
        var count = 0;
        for (var at = text.IndexOf(part, StringComparison.Ordinal); at >= 0; at = text.IndexOf(part, at + part.Length, StringComparison.Ordinal)) count++;
        return count;
    }

    private static Dictionary<string, object?> Args(params (string Name, object? Value)[] pairs) =>
        pairs.ToDictionary(pair => pair.Name, pair => pair.Value);

    private static Dictionary<string, object?> VisitArgs() =>
        Args(("@from", "202609010000"), ("@to", "202610010000"), ("@hospital", "SYNTHETIC"));

    private static Dictionary<string, object?> CodeArgs() =>
        Args(("@from", "20260901"), ("@to", "20260930"), ("@priorFrom", "20260901"), ("@priorTo", "20260930"));

    [Fact(DisplayName = "AC-503.2 AC-1001.3 AC-3401.3 기간 합계·날짜별·처방 이름·과거 자료 확인 SQL은 연결 조건 한 가지(기간 합계·날짜별은 첫 내원 해시 잇기까지 두 가지)만 바꾼 원본 사본과 공백만 다르다")]
    public void ConstantsMatchOriginalCopies()
    {
        var files = Directory.GetFiles(OriginalDirectory(), "*.sql").Select(Path.GetFileName).OrderBy(name => name, StringComparer.Ordinal).ToArray();
        Assert.Equal(Originals.Keys.Concat(ReportOriginals.Keys).Append(RowsOriginal).OrderBy(name => name, StringComparer.Ordinal).ToArray(), files);
        foreach (var pair in Originals) Assert.Equal(Squash(FirstVisitHash.ApplyTo(pair.Key, FirstVisitJoin.ApplyTo(pair.Key, ReadOriginal(pair.Key)))), Squash(pair.Value));
    }

    [Fact(DisplayName = "AC-503.2 AC-1001.3 진료 줄 SQL은 연결 조건 한 가지만 바꾼 원본 Visits + RowsSql에서 처방 코드 거르기 한 덩어리만 뺀 글이다")]
    public void VisitRowsIsOriginalWithoutCodeFilter()
    {
        var original = Squash(FirstVisitJoin.ApplyTo(RowsOriginal, ReadOriginal(RowsOriginal)));
        Assert.Equal(1, Count(original, BlockStart));
        Assert.Equal(1, Count(original, BlockEnd));

        var start = original.IndexOf(BlockStart, StringComparison.Ordinal);
        var end = original.IndexOf(BlockEnd, start, StringComparison.Ordinal) + BlockEnd.Length;
        var block = original.Substring(start, end - start);
        var expectedBlock = "AND (UPPER(RTRIM(o.OdrCod)) IN (" + string.Join(",", Enumerable.Range(0, 100).Select(i => "@c" + i)) + ")"
            + " OR (@eswt=1 AND CHARINDEX('ESWT',UPPER(RTRIM(o.OdrCod)))>0))";
        Assert.Equal(NoSpace(expectedBlock), NoSpace(block));

        Assert.Equal(Squash(original.Remove(start, end - start)), Squash(StatsSql.VisitRowsSql));
        Assert.DoesNotContain("@c0", StatsSql.VisitRowsSql);
        Assert.DoesNotContain("@eswt", StatsSql.VisitRowsSql);
    }

    [Fact(DisplayName = "AC-503.5 AC-1001.3 AC-3401.3 AC-4401.2 접수 줄 SQL은 연결 조건 한 가지만 바꾼 원본 사본의 Visits 부분(공백만 다름) 뒤에 첫 내원을 해시 잇기로 잇는 정해 둔 SELECT를 이은 글이고 처방 표 OdrInf를 잇지 않는다")]
    public void PatientDaysIsVisitsPlusSelect()
    {
        var original = Squash(FirstVisitJoin.ApplyTo(RowsOriginal, ReadOriginal(RowsOriginal)));
        Assert.Equal(1, Count(original, OrdersStart));
        var visits = original.Substring(0, original.IndexOf(OrdersStart, StringComparison.Ordinal));
        foreach (var part in new[] { "WITH PeriodVisits AS (", "), Patients AS (", "), FirstVisits AS (" }) Assert.Equal(1, Count(visits, part));

        var sql = StatsSql.PatientDaysSql;
        Assert.Equal(visits + " " + PatientDaysSelect, Squash(sql));
        Assert.DoesNotContain("OdrInf", sql);
    }

    [Fact(DisplayName = "AC-4401.2 접수 줄 SQL은 자기 SELECT에서만 OcmInf를 접수 번호(o.OcmNum=v.VisitId)로 힌트 없이 잇고 다섯째 칸 First90에 '3' 접수 수를 센다, 공유 Visits 글은 그대로이고 HASH는 한 번뿐이다")]
    public void PatientDaysCountsFirst90()
    {
        var original = Squash(FirstVisitJoin.ApplyTo(RowsOriginal, ReadOriginal(RowsOriginal)));
        var visits = original.Substring(0, original.IndexOf(OrdersStart, StringComparison.Ordinal));
        var sql = Squash(StatsSql.PatientDaysSql);

        // Visits 글(원본 사본 그대로) + 자기 SELECT 하나
        Assert.StartsWith(visits + " SELECT ", sql, StringComparison.Ordinal);
        var select = sql.Substring(visits.Length + 1);
        Assert.Equal(0, Count(visits, "OcmDgsNfs"));
        Assert.Equal(0, Count(visits, "First90"));

        // 다섯째 칸: 그 환자·날 접수 가운데 OcmDgsNfs = '3'인 수(넷째 칸 FirstDay 바로 뒤. 그 뒤 여섯째 칸은 AC-6201.1 신환 표시)
        Assert.Contains("LEFT(f.FirstDtm,8) FirstDay, SUM(CASE WHEN o.OcmDgsNfs='3' THEN 1 ELSE 0 END) First90,", select, StringComparison.Ordinal);
        Assert.Equal(1, Count(select, "JOIN dbo.OcmInf o ON o.OcmNum=v.VisitId"));
        Assert.Equal(0, Count(select, "HASH JOIN dbo.OcmInf"));

        // 해시 힌트는 지금처럼 첫 내원 잇기 한 번뿐이다
        Assert.Single(Regex.Matches(sql, @"\bHASH\b", RegexOptions.IgnoreCase));
        Assert.Equal(1, Count(sql, "LEFT HASH JOIN FirstVisits f ON f.PatientId=v.PatientId"));

        // 다섯째 칸 글이 든 통계 문장은 접수 줄 하나뿐이다(다른 문장은 한 글자도 바뀌지 않음, 위의 원본 사본 대조 시험들)
        Assert.Single(StatsSql.All.Concat(StatsSql.Sections), statement => statement.Contains("First90"));
        ReadOnlyGuard.Require(StatsSql.PatientDaysSql, VisitArgs());
    }

    [Fact(DisplayName = "AC-6201.1 접수 줄 SQL 여섯째 칸 NewMark는 다섯째 칸 First90 바로 뒤(마지막 칸)에서 같은 OcmInf 잇기로 그 환자·날 신환 표시('1') 접수 수를 센다, 공유 Visits 글·잇기·HASH 한 번은 그대로다")]
    public void PatientDaysCountsNewMark()
    {
        var visits = VisitsOfCopy();
        var sql = Squash(StatsSql.PatientDaysSql);

        Assert.StartsWith(visits + " SELECT ", sql, StringComparison.Ordinal);
        var select = sql.Substring(visits.Length + 1);
        Assert.Equal(0, Count(visits, "NewMark"));

        // 여섯째 칸: 다섯째 칸 바로 뒤, FROM 앞(마지막 칸)
        Assert.Contains("SUM(CASE WHEN o.OcmDgsNfs='3' THEN 1 ELSE 0 END) First90,SUM(CASE WHEN o.OcmDgsNfs='1' THEN 1 ELSE 0 END) NewMark FROM PeriodVisits v", select, StringComparison.Ordinal);
        Assert.Equal(1, Count(select, "NewMark"));

        // 새 잇기를 더하지 않는다: OcmInf 잇기는 다섯째 칸과 같은 한 번, 해시 힌트도 첫 내원 잇기 한 번
        Assert.Equal(1, Count(select, "JOIN dbo.OcmInf o ON o.OcmNum=v.VisitId"));
        Assert.Single(Regex.Matches(sql, @"\bHASH\b", RegexOptions.IgnoreCase));
        Assert.Equal("@from:Char(12) @to:Char(12) @hospital:VarChar(32)", string.Join(" ", StatsSql.ParametersOf(StatsSql.PatientDaysSql).Select(p => p.Name + ":" + p.Kind + "(" + p.Size + ")")));
        ReadOnlyGuard.Require(StatsSql.PatientDaysSql, VisitArgs());
    }

    [Fact(DisplayName = "AC-6203.1 보고 Patients 둘째 칸(신환)은 기간 안 센 접수(PeriodVisits)에 신환 표시('1')가 하나라도 있는 서로 다른 환자 수이고, 나머지 칸(내원·차트번호 없음·중복·첫 내원 못 찾음)은 그대로, 매출 Patients와 글자가 같다")]
    public void ReportPatientsCountsNewMarkPatients()
    {
        var sql = Squash(StatsSql.PatientsSql);

        Assert.Contains(") SELECT (SELECT COUNT_BIG(*) FROM PeriodVisits), " + NewMarkPatients.NewColumn + ", (SELECT COUNT_BIG(*) FROM PeriodVisits WHERE PatientId IS NULL),"
            + " (SELECT COUNT_BIG(*)-COUNT(DISTINCT VisitId) FROM PeriodVisits),"
            + " (SELECT COUNT_BIG(*) FROM Patients p LEFT JOIN FirstVisits f ON f.PatientId=p.PatientId WHERE f.PatientId IS NULL)", sql, StringComparison.Ordinal);
        Assert.EndsWith("WHERE f.PatientId IS NULL)", sql, StringComparison.Ordinal);
        Assert.Equal(0, Count(sql, NewMarkPatients.OldColumn));
        Assert.Equal(1, Count(sql, "OcmDgsNfs"));

        // 매출 하루 숫자와 같은 글(AC-1001.4). 기간 합계 문장(VisitSummarySql)의 신환 칸은 바꾸지 않는다
        Assert.Equal(Precheck.Core.Revenue.RevenueSql.Patients, StatsSql.PatientsSql);
        Assert.Equal(1, Count(Squash(StatsSql.VisitSummarySql), NewMarkPatients.OldColumn));
        Assert.DoesNotContain("OcmDgsNfs", StatsSql.VisitSummarySql, StringComparison.Ordinal);

        Assert.Equal("@from:Char(12) @to:Char(12) @hospital:VarChar(32)", string.Join(" ", StatsSql.ParametersOf(StatsSql.PatientsSql).Select(p => p.Name + ":" + p.Kind + "(" + p.Size + ")")));
        ReadOnlyGuard.Require(StatsSql.PatientsSql, VisitArgs());
    }

    [Fact(DisplayName = "AC-503.5 접수 줄 SQL은 매개변수를 받는 SELECT로 ReadOnlyGuard를 지나고(@from·@to Char(12)·@hospital VarChar(32)) 청구 Sql.All에는 없다")]
    public void PatientDaysPassesTheGuard()
    {
        var sql = StatsSql.PatientDaysSql;
        ReadOnlyGuard.Require(sql, VisitArgs());
        Assert.Equal("@from:Char(12) @to:Char(12) @hospital:VarChar(32)", string.Join(" ", StatsSql.ParametersOf(sql).Select(p => p.Name + ":" + p.Kind + "(" + p.Size + ")")));
        Assert.Contains(sql, StatsSql.All);
        Assert.True(Sql.IsAllowed(sql));
        Assert.DoesNotContain(sql, Sql.All);

        // 고친 글·표에 없는 매개변수는 막는다
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(sql + " ", VisitArgs())).Code);
        var withCode = VisitArgs();
        withCode["@c0"] = "MM042";
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(sql, withCode)).Code);
    }

    [Fact(DisplayName = "AC-503.2 통계 SQL은 모두 SELECT 하나뿐(; · 주석 · 쓰기·실행 낱말 없음)이고 환자 신상 표를 읽지 않는다")]
    public void StatementsAreSingleSelects()
    {
        var readable = new HashSet<string>(StringComparer.Ordinal) { "dbo.OcmInf", "dbo.OdrInf", "dbo.DepMst", "dbo.SeeMst" };
        Assert.Equal(Constants.Concat(ReportOriginals.Values).OrderBy(sql => sql, StringComparer.Ordinal), StatsSql.All.OrderBy(sql => sql, StringComparer.Ordinal));
        foreach (var sql in Constants)
        {
            AssertSingleSelect(sql, sql);
            // 읽는 표는 내원·처방·진료과·처방 목록뿐(이름·전화·주민번호·주소가 있는 환자 표를 읽지 않는다)
            foreach (Match table in Regex.Matches(sql, @"dbo\.[A-Za-z]+")) Assert.Contains(table.Value, readable);
        }
    }

    private static void AssertSingleSelect(string sql, string body)
    {
        var forbidden = new Regex(@"\b(INSERT|UPDATE|DELETE|MERGE|EXEC|EXECUTE|DROP|ALTER|CREATE|TRUNCATE|INTO|GRANT|REVOKE|DENY|OPENROWSET|OPENQUERY|BULK|SHUTDOWN|DBCC|BACKUP|RESTORE|WAITFOR)\b|xp_|sp_", RegexOptions.IgnoreCase);
        Assert.True(sql.StartsWith("SELECT ", StringComparison.Ordinal) || sql.StartsWith("WITH ", StringComparison.Ordinal), "SELECT 또는 WITH … SELECT");
        Assert.DoesNotContain(";", body);
        Assert.DoesNotContain("--", body);
        Assert.DoesNotContain("/*", body);
        Assert.DoesNotMatch(forbidden, body);
    }

    [Fact(DisplayName = "AC-504.4 AC-1001.3 AC-6203.1 보고 SQL은 연결 조건 한 가지(Patients는 신환 칸 NewMarkPatients까지 두 가지)만 바꾼 원본 사본과 공백만 다르다(끝의 ;와 원본 주석도 그대로)")]
    public void ReportConstantsMatchOriginalCopies()
    {
        foreach (var pair in ReportOriginals) Assert.Equal(Squash(NewMarkPatients.ApplyTo(pair.Key, FirstVisitJoin.ApplyTo(pair.Key, ReadOriginal(pair.Key)))), Squash(pair.Value));
        // 원본 주석 줄은 뒤 줄을 먹지 않게 줄바꿈을 그대로 둔다
        Assert.Contains("projection's\n", StatsSql.FinanceMultiplicitySql.Replace("\r\n", "\n"));
        Assert.Contains("selected period.\n", StatsSql.FinanceMultiplicitySql.Replace("\r\n", "\n"));
    }

    [Fact(DisplayName = "AC-504.4 보고 SQL은 모두 SELECT 하나뿐이고(원본의 끝 ; 셋과 주석 하나 밖에는 없음) 합계만 내며 환자 표는 차트번호 연결에만 쓴다")]
    public void ReportStatementsAreSingleSelects()
    {
        var readable = new HashSet<string>(StringComparer.Ordinal)
        {
            "dbo.OcmInf", "dbo.OdrInf", "dbo.DepMst", "dbo.OrcInf", "dbo.OrpInf", "dbo.IrcInf",
            "dbo.PbsInf", "dbo.InsMst", "dbo.DtlMst", "dbo.UidMst", "dbo.OdlInf", "dbo.PmdInf",
        };
        foreach (var sql in ReportOriginals.Values)
        {
            AssertSingleSelect(sql, WithoutKeptOriginalText(sql));
            foreach (Match table in Regex.Matches(sql, @"dbo\.[A-Za-z]+")) Assert.Contains(table.Value, readable);
            foreach (Match column in Regex.Matches(sql, @"\bPbs[A-Za-z]+")) Assert.Contains(column.Value, new[] { "PbsInf", "PbsChtNum" });
        }
    }

    [Fact(DisplayName = "AC-504.4 보고 SQL 매개변수 표: @day·@nextDay Char(8), @from·@to Char(12), @hospital VarChar(32), @daily Char(1) 중 문장에 나오는 것만")]
    public void ReportParameterTables()
    {
        string Shape(string sql) => string.Join(" ", StatsSql.ParametersOf(sql).Select(p => p.Name + ":" + p.Kind + "(" + p.Size + ")"));

        Assert.Equal("@day:Char(8) @nextDay:Char(8) @from:Char(12) @to:Char(12) @hospital:VarChar(32)", Shape(StatsSql.UnsupportedFinanceSql));
        Assert.Equal("@from:Char(12) @to:Char(12) @hospital:VarChar(32)", Shape(StatsSql.PatientsSql));
        Assert.Equal("@from:Char(12) @to:Char(12) @hospital:VarChar(32) @daily:Char(1)", Shape(StatsSql.TreatmentsSql));
        Assert.Equal("@from:Char(12) @to:Char(12) @hospital:VarChar(32)", Shape(StatsSql.LaCodesSql));
        foreach (var sql in new[] { StatsSql.FinanceNormalSql, StatsSql.FinanceReceivableSql, StatsSql.FinanceMultiplicitySql, StatsSql.ReceivableMultiplicitySql })
        {
            Assert.Equal("@day:Char(8) @nextDay:Char(8) @hospital:VarChar(32)", Shape(sql));
        }
    }

    [Fact(DisplayName = "AC-504.4 @daily는 원본 Bit 대신 Char(1) '1'·'0'으로 관문을 지난다(참·거짓 값과 두 글자는 막는다)")]
    public void DailyIsOneCharThroughTheGuard()
    {
        Dictionary<string, object?> Treatment(object? daily) =>
            Args(("@from", "202611010000"), ("@to", "202611160000"), ("@hospital", "SYNTHETIC"), ("@daily", daily));

        ReadOnlyGuard.Require(StatsSql.TreatmentsSql, Treatment("1"));
        ReadOnlyGuard.Require(StatsSql.TreatmentsSql, Treatment("0"));
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(StatsSql.TreatmentsSql, Treatment(true))).Code);
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(StatsSql.TreatmentsSql, Treatment("10"))).Code);
        Assert.True(Sql.IsAllowed(StatsSql.TreatmentsSql));
        foreach (var sql in ReportOriginals.Values)
        {
            Assert.True(Sql.IsAllowed(sql));
            Assert.DoesNotContain(sql, Sql.All);
        }
    }

    [Fact(DisplayName = "AC-503.2 매개변수 표: 진료 SQL은 @from·@to Char(12)·@hospital VarChar(32), 처방 이름은 Char(8) 넷, 과거 자료 확인은 없음")]
    public void ParameterTables()
    {
        string Shape(string sql) => string.Join(" ", StatsSql.ParametersOf(sql).Select(p => p.Name + ":" + p.Kind + "(" + p.Size + ")"));

        foreach (var sql in new[] { StatsSql.VisitRowsSql, StatsSql.PatientDaysSql, StatsSql.VisitSummarySql, StatsSql.VisitDaysSql })
        {
            Assert.Equal("@from:Char(12) @to:Char(12) @hospital:VarChar(32)", Shape(sql));
        }
        Assert.Equal("@from:Char(8) @to:Char(8) @priorFrom:Char(8) @priorTo:Char(8)", Shape(StatsSql.CodeNamesSql));
        Assert.Equal("", Shape(StatsSql.HistoryGuardSql));

        // 문장에 나오는 @이름 = 매개변수 표의 이름
        foreach (var sql in StatsSql.All)
        {
            var used = Regex.Matches(sql, @"@[A-Za-z][A-Za-z0-9]*").Cast<Match>().Select(m => m.Value).Distinct().OrderBy(n => n, StringComparer.Ordinal);
            Assert.Equal(StatsSql.ParametersOf(sql).Select(p => p.Name).OrderBy(n => n, StringComparer.Ordinal), used);
        }

        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => StatsSql.ParametersOf(Sql.ScopesSql)).Code);
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => StatsSql.ParametersOf(StatsSql.VisitRowsSql + " ")).Code);
        Assert.False(StatsSql.IsAllowed(null));
        Assert.False(StatsSql.IsAllowed(Sql.ScopesSql));
    }

    [Fact(DisplayName = "AC-503.2 통계 SQL은 ReadOnlyGuard를 정해 둔 매개변수와 함께만 지나고, 청구 Sql.All에는 들어가지 않는다")]
    public void GuardAcceptsStatsSqlWithoutTouchingClaimList()
    {
        ReadOnlyGuard.Require(StatsSql.VisitRowsSql, VisitArgs());
        ReadOnlyGuard.Require(StatsSql.VisitSummarySql, VisitArgs());
        ReadOnlyGuard.Require(StatsSql.VisitDaysSql, VisitArgs());
        ReadOnlyGuard.Require(StatsSql.CodeNamesSql, CodeArgs());
        ReadOnlyGuard.Require(StatsSql.HistoryGuardSql, new Dictionary<string, object?>());
        // 이 세 문장은 매출 표(RevenueSql)에도 글자 그대로 있어 합친 뒤에는 Sql.ParametersOf가 매출 표를 먼저 답한다.
        // RevenueSql.test.cs가 같은 문장에 매출 표와의 Assert.Same을 못 박았으므로, 이 셋만 값으로 견준다(두 표의 칸이 어긋나면 실패).
        // 그 밖의 통계 문장은 Assert.Same 그대로이고, 겹치는 문장이 새로 생기면 여기서 실패한다
        var sharedWithRevenue = new[] { StatsSql.HistoryGuardSql, StatsSql.UnsupportedFinanceSql, StatsSql.PatientsSql };
        string ParameterShape(IEnumerable<SqlParam> parameters) => string.Join(" ", parameters.Select(p => p.Name + ":" + p.Kind + "(" + p.Size + ")"));
        foreach (var sql in StatsSql.All)
        {
            Assert.True(Sql.IsAllowed(sql));
            if (sharedWithRevenue.Contains(sql))
            {
                Assert.True(Precheck.Core.Revenue.RevenueSql.Parameters.ContainsKey(sql));
                Assert.Equal(ParameterShape(StatsSql.ParametersOf(sql)), ParameterShape(Sql.ParametersOf(sql)));
            }
            else
            {
                Assert.Same(StatsSql.ParametersOf(sql), Sql.ParametersOf(sql));
            }
            Assert.DoesNotContain(sql, Sql.All);
        }

        // 원본에서 뺀 처방 코드 매개변수·고친 글·긴 값은 막는다
        var withCode = VisitArgs();
        withCode["@c0"] = "MM042";
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(StatsSql.VisitRowsSql, withCode)).Code);
        var longScope = VisitArgs();
        longScope["@hospital"] = new string('S', 33);
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(StatsSql.VisitRowsSql, longScope)).Code);
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(StatsSql.VisitRowsSql + " ", VisitArgs())).Code);
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(StatsSql.CodeNamesSql, VisitArgs())).Code);
    }

    // ---- stats-bit-sections: 비트 전용 세 칸 문장 다섯(REQ-2701) ------------------------------------

    // 새 SELECT 글(공백을 한 칸으로 줄인 글 기준). 앞의 Visits 부분은 접수 줄 SQL과 같은 원본 사본 글이다
    private const string VisitLinesSelect = "SELECT v.PatientId,v.VisitDay,SUBSTRING(c.OcmAcpDtm,9,4) VisitTime,RTRIM(i.InsCodNam) Insurance,NULLIF(RTRIM(c.OcmDtrCod),'') DoctorId"
        + " FROM PeriodVisits v JOIN dbo.OcmInf c ON c.OcmNum=v.VisitId"
        + " OUTER APPLY (SELECT TOP 1 m.InsCodNam FROM dbo.InsMst m WHERE m.InsCod=c.OcmInsCod AND m.InsAdpDte<=v.VisitDay ORDER BY m.InsAdpDte DESC,m.InsCodNam) i"
        + " ORDER BY v.PatientId,v.VisitDay,VisitTime";

    // reception-paper PaperVisit과 같은 보험 이름 고르기(접수 날은 VisitDay = LEFT(c.OcmAcpDtm,8))
    private const string InsuranceApply = "OUTER APPLY (SELECT TOP 1 m.InsCodNam FROM dbo.InsMst m WHERE m.InsCod=c.OcmInsCod AND m.InsAdpDte<=v.VisitDay ORDER BY m.InsAdpDte DESC,m.InsCodNam) i";

    // AC-039.2: 환자 표 차트번호 칸을 감싸지 않는다(b.PbsChtNum=p.PatientId). p.PatientId는 Visits 글이 빈 값·NULL을 이미 뺐다
    private const string PeopleSelect = "SELECT p.PatientId,b.PbsBirDte,b.PbsDtlAdr FROM Patients p LEFT JOIN dbo.PbsInf b ON b.PbsChtNum=p.PatientId ORDER BY p.PatientId";

    private static readonly string DoctorNamesText = "SELECT RTRIM(u.UidCod) Code,RTRIM(u.UidNam) Name,u.UidExpDte FROM dbo.UidMst u WHERE RTRIM(u.UidCod) IN ("
        + string.Join(",", Enumerable.Range(0, 50).Select(i => "@d" + i)) + ") ORDER BY Code,u.UidExpDte";

    // 원래 도구 BusinessStats.ByDoctor와 같은 두 곳: NativeRows 줄 머리에 칸을 더하고, 끝 SELECT SUM(…) … ; 를 묶음 SELECT로
    private const string MoneyRowStart = "SELECT p.OrpOcmNum,p.OrpChtNum,p.OrpTotAmt";
    private const string MoneyRowStartByDoctorDay = "SELECT p.OrpOcmNum,p.OrpChtNum,RTRIM(p.OrpDtrCod) DoctorId,LEFT(p.OrpAccDte,8) PaidDay,p.OrpTotAmt";
    private const string MoneyTail = "SELECT PaidDay,DoctorId,SUM(OrpTotAmt) FROM NativeRows GROUP BY PaidDay,DoctorId";

    // 환자·날 금액(spec stats-insights AC-6106.1): 같은 두 곳을 차트번호·수납일 묶음으로. 줄 머리에는 수납일 칸만 더한다(차트번호 칸은 원본에 이미 있다)
    private const string MoneyRowStartByPatientDay = "SELECT p.OrpOcmNum,p.OrpChtNum,LEFT(p.OrpAccDte,8) PaidDay,p.OrpTotAmt";
    private const string PayTail = "SELECT OrpChtNum,PaidDay,SUM(OrpTotAmt) FROM NativeRows GROUP BY OrpChtNum,PaidDay";

    // 정상수납 매출 셋(원장님·환자·비급여)만 그 글 끝에 붙는 힌트 한 덩어리(spec stats-board AC-10041.1·AC-10041.5). 미수입금 셋은 그대로다
    private const string NormalHint = " OPTION (HASH JOIN)";

    private static string HintOf(string kind) => kind == "normal" ? NormalHint : "";

    /// <summary>원본 사본의 Visits 부분(연결 조건 한 가지만 바꾼 글, 공백을 한 칸으로 줄인 글).</summary>
    private static string VisitsOfCopy()
    {
        var original = Squash(FirstVisitJoin.ApplyTo(RowsOriginal, ReadOriginal(RowsOriginal)));
        return original.Substring(0, original.IndexOf(OrdersStart, StringComparison.Ordinal));
    }

    private static Dictionary<string, object?> MoneyArgs() =>
        Args(("@day", "20260901"), ("@nextDay", "20261001"), ("@hospital", "SYNTHETIC"));

    private static Dictionary<string, object?> NameArgs(string code) =>
        Enumerable.Range(0, 50).ToDictionary(i => "@d" + i, _ => (object?)code);

    [Fact(DisplayName = "AC-2701.1 접수 줄 SQL은 원본 사본의 Visits 부분(공백만 다름) 뒤에 접수 시각(OcmAcpDtm 9~12번째 글자)·보험 이름·진료의 코드를 읽는 정해 둔 SELECT를 이은 글이다")]
    public void VisitLinesIsVisitsPlusSelect()
    {
        Assert.Equal(VisitsOfCopy() + " " + VisitLinesSelect, Squash(StatsSql.VisitLinesSql));
        Assert.DoesNotContain("OdrInf", StatsSql.VisitLinesSql);
    }

    [Fact(DisplayName = "AC-2701.2 보험 이름은 InsMst에서 그 코드의 줄 중 InsAdpDte가 접수 날 이하인 가장 늦은 줄(같은 날이면 이름 차례 첫 줄) 하나를 OUTER APPLY로 고른다")]
    public void InsuranceIsLatestApplicableRow()
    {
        Assert.Equal(1, Count(Squash(StatsSql.VisitLinesSql), InsuranceApply));
        Assert.Contains("RTRIM(i.InsCodNam) Insurance", StatsSql.VisitLinesSql);
    }

    [Fact(DisplayName = "AC-2701.3 사람 줄 SQL은 원본 사본의 Visits 부분 뒤에 정해 둔 SELECT를 이은 글이고 환자 표에서는 차트번호·생년월일·주소(PbsDtlAdr)만 읽는다")]
    public void PeopleIsVisitsPlusSelect()
    {
        var sql = StatsSql.PeopleSql;
        Assert.Equal(VisitsOfCopy() + " " + PeopleSelect, Squash(sql));

        // 이름·전화·주민번호·상세주소(PbsAdrSta)·성별 칸은 읽지 않는다
        var columns = Regex.Matches(sql, @"\bPbs[A-Za-z]+").Cast<Match>().Select(m => m.Value).Distinct().OrderBy(n => n, StringComparer.Ordinal);
        Assert.Equal(new[] { "PbsBirDte", "PbsChtNum", "PbsDtlAdr", "PbsInf" }, columns);
        Assert.DoesNotContain("PbsAdrSta", sql);
        Assert.DoesNotContain("PbsSexTyp", sql);
    }

    [Fact(DisplayName = "AC-039.2 사람 줄 SQL은 PbsChtNum을 감싸지 않고(b.PbsChtNum=p.PatientId) Visits 글이 빈 차트번호·NULL을 그대로 뺀다")]
    public void PeopleJoinUsesBareChartColumn()
    {
        var sql = Squash(StatsSql.PeopleSql);
        Assert.EndsWith("FROM Patients p LEFT JOIN dbo.PbsInf b ON b.PbsChtNum=p.PatientId ORDER BY p.PatientId", sql, StringComparison.Ordinal);
        Assert.DoesNotContain("RTRIM(b.PbsChtNum)", sql, StringComparison.Ordinal);

        // p.PatientId는 빈 글자도 NULL도 아니다: Visits 글은 원본 사본 그대로이고 그 안에 두 조건이 있다
        var visits = VisitsOfCopy();
        Assert.StartsWith(visits + " SELECT ", sql, StringComparison.Ordinal);
        Assert.Contains("NULLIF(RTRIM(c.OcmChtNum),'') PatientId", visits, StringComparison.Ordinal);
        Assert.Contains("SELECT DISTINCT PatientId FROM PeriodVisits WHERE PatientId IS NOT NULL", visits, StringComparison.Ordinal);

        Assert.True(Sql.IsAllowed(StatsSql.PeopleSql));
        ReadOnlyGuard.Require(StatsSql.PeopleSql, VisitArgs());
        Assert.Equal(new[] { "@from", "@to", "@hospital" }, StatsSql.ParametersOf(StatsSql.PeopleSql).Select(p => p.Name));
    }

    // AC-039.3: 표 칸 둘을 잇는 같음 조건에서 한쪽 칸을 RTRIM·NULLIF(RTRIM(…),'')로 감싼 모양(색인을 못 쓴다)
    private static readonly Regex WrappedColumnJoin = new Regex(
        @"(?:NULLIF\(\s*RTRIM\(\s*[A-Za-z]\w*\.\w+\s*\)\s*,\s*''\s*\)|RTRIM\(\s*[A-Za-z]\w*\.\w+\s*\))\s*=\s*[A-Za-z]\w*\.\w+"
        + @"|[A-Za-z]\w*\.\w+\s*=\s*(?:NULLIF\(\s*)?RTRIM\(\s*[A-Za-z]\w*\.\w+\s*\)",
        RegexOptions.CultureInvariant);

    [Fact(DisplayName = "AC-039.3 매출·통계 읽기 문장(매출 Parameters·통계 All·Sections·수납 All)에는 표 칸을 감싸서 다른 표 칸과 잇는 같음 조건이 없다")]
    public void NoWrappedColumnJoins()
    {
        var all = Precheck.Core.Revenue.RevenueSql.Parameters.Keys
            .Concat(StatsSql.All).Concat(StatsSql.Sections).Concat(Precheck.Core.Sunap.SunapSql.All)
            .Distinct().ToArray();
        Assert.Contains(Precheck.Core.Revenue.RevenueSql.CodeAmounts, all);
        Assert.Contains(StatsSql.PeopleSql, all);
        foreach (var sql in all)
        {
            var found = WrappedColumnJoin.Match(sql);
            Assert.False(found.Success, found.Success ? found.Value : "");
        }

        // 정규식이 옛 두 모양을 잡고, 그대로 두는 상수·매개변수 견주기는 잡지 않는다
        Assert.Matches(WrappedColumnJoin, "WHERE RTRIM(s.SeeOdrCod) = c.Code");
        Assert.Matches(WrappedColumnJoin, "ON NULLIF(RTRIM(b.PbsChtNum),'')=p.PatientId");
        Assert.Matches(WrappedColumnJoin, "ON p.PatientId = RTRIM(b.PbsChtNum)");
        Assert.DoesNotMatch(WrappedColumnJoin, "WHERE s.SeeOdrCod = c.Code");
        Assert.DoesNotMatch(WrappedColumnJoin, "CASE WHEN RTRIM(o.OdrCod)=N'도수' THEN 'manual'");
        Assert.DoesNotMatch(WrappedColumnJoin, "WHERE RTRIM(u.UidCod) IN (@d0,@d1)");
        Assert.DoesNotMatch(WrappedColumnJoin, "AND RTRIM(o.OdrCod) <> ''");
    }

    [Fact(DisplayName = "AC-2701.4 원장님 이름 SQL은 UidMst에서 코드 50자리(@d0~@d49) 안의 줄을 코드·UidExpDte 차례로 읽는다")]
    public void DoctorNamesIsFixedText()
    {
        // 코드 자리는 열 개씩 줄을 바꿔 적었다(줄바꿈 뒤 빈칸만 뺀다)
        Assert.Equal(DoctorNamesText, Squash(StatsSql.DoctorNamesSql).Replace(", @d", ",@d"));
        Assert.Equal(50, StatsSql.DoctorCodeSlots);
    }

    public static IEnumerable<object[]> MoneyPairs() => new[]
    {
        new object[] { "report-finance-normal.sql", "normal" },
        new object[] { "report-finance-receivable.sql", "receivable" },
    };

    [Theory(DisplayName = "AC-2701.5 AC-10041.5 날·원장님 금액 SQL은 원본 FinanceNormal·FinanceReceivable 사본에서 NativeRows 줄에 진료의·수납일 칸을 더하고 끝 SELECT를 수납일·진료의 묶음 합으로 바꾼 두 곳만 다르다(정상수납은 그 글 + 끝 ' OPTION (HASH JOIN)')")]
    [MemberData(nameof(MoneyPairs))]
    public void MoneyIsFinanceByDoctorDay(string file, string kind)
    {
        var sql = kind == "normal" ? StatsSql.DoctorMoneyNormalSql : StatsSql.DoctorMoneyReceivableSql;
        var original = Squash(FirstVisitJoin.ApplyTo(file, ReadOriginal(file)));
        Assert.Equal(1, Count(original, MoneyRowStart));
        var last = original.LastIndexOf("SELECT SUM(", StringComparison.Ordinal);
        Assert.EndsWith("FROM NativeRows;", original);

        var expected = original.Substring(0, last).Replace(MoneyRowStart, MoneyRowStartByDoctorDay) + MoneyTail + HintOf(kind);
        Assert.Equal(expected, Squash(sql));
        Assert.EndsWith(MoneyTail + HintOf(kind), Squash(sql));
        Assert.Equal(1, Count(Squash(sql), MoneyRowStartByDoctorDay));
    }

    [Theory(DisplayName = "AC-6106.1 AC-10041.5 환자·날 금액 SQL은 원본 FinanceNormal·FinanceReceivable 사본에서 NativeRows 줄에 수납일 칸을 더하고 끝 SELECT를 차트번호·수납일로 묶은 OrpTotAmt 합으로 바꾼 두 곳만 다르고(정상수납은 그 글 + 끝 ' OPTION (HASH JOIN)', 원장님별 금액과 같은 기준 줄) StatsSql.Sections에 있다")]
    [MemberData(nameof(MoneyPairs))]
    public void PaysAreFinanceByPatientDay(string file, string kind)
    {
        var sql = kind == "normal" ? StatsPayFake.NormalSql : StatsPayFake.ReceivableSql;
        var original = Squash(FirstVisitJoin.ApplyTo(file, ReadOriginal(file)));
        Assert.Equal(1, Count(original, MoneyRowStart));
        Assert.EndsWith("FROM NativeRows;", original);

        var expected = original.Substring(0, original.LastIndexOf("SELECT SUM(", StringComparison.Ordinal)).Replace(MoneyRowStart, MoneyRowStartByPatientDay) + PayTail + HintOf(kind);
        Assert.Equal(expected, Squash(sql));
        Assert.Contains(sql, StatsSql.Sections);
        Assert.DoesNotContain(sql, StatsSql.All);
        Assert.Equal(kind == "normal" ? StatsSql.PatientPayNormalSql : StatsSql.PatientPayReceivableSql, sql);

        // 원장님별 금액 SQL과는 줄 머리와 끝 SELECT만 다르다(같은 NativeRows 기준 줄)
        var doctor = kind == "normal" ? StatsSql.DoctorMoneyNormalSql : StatsSql.DoctorMoneyReceivableSql;
        Assert.Equal(Squash(doctor).Replace(MoneyRowStartByDoctorDay, MoneyRowStartByPatientDay).Replace(MoneyTail, PayTail), Squash(sql));
    }

    [Fact(DisplayName = "AC-2701.6 AC-6106.1 AC-9902.1 AC-10018.5 AC-10901.1 새 문장 열셋(비트 전용 세 칸 다섯 + 환자·날 금액 둘 + 처방 양 줄 + v7 성별·상병·비급여 둘 + v8 머문 시간 줄)은 모두 매개변수를 받는 SELECT 하나(; · 주석 · 쓰기·실행 낱말 없음)이고 Sql.IsAllowed·ReadOnlyGuard를 지나며 청구 Sql.All에는 없다")]
    public void SectionStatementsAreGuardedSelects()
    {
        // 처방 표 OdrInf는 처방 양 줄(spec room-rx AC-9902.1)만, 상병 표 OicInf는 상병 줄(spec stats-board AC-10018.2)만 읽는다
        var readable = new HashSet<string>(StringComparer.Ordinal)
        {
            "dbo.OcmInf", "dbo.DepMst", "dbo.InsMst", "dbo.PbsInf", "dbo.UidMst", "dbo.OrcInf", "dbo.OrpInf", "dbo.IrcInf", "dbo.DtlMst", "dbo.OdrInf", "dbo.OicInf",
        };
        var sections = new[]
        {
            StatsSql.VisitLinesSql, StatsSql.PeopleSql, StatsSql.DoctorNamesSql, StatsSql.DoctorMoneyNormalSql, StatsSql.DoctorMoneyReceivableSql,
            StatsPayFake.NormalSql, StatsPayFake.ReceivableSql, StatsDoseFake.Sql,
            StatsBoardFake.SexSql, StatsBoardFake.DxSql, StatsBoardFake.NonPayNormalSql, StatsBoardFake.NonPayReceivableSql,
            StatsStayFake.Sql,
        };
        Assert.Equal(sections.OrderBy(sql => sql, StringComparer.Ordinal), StatsSql.Sections.OrderBy(sql => sql, StringComparer.Ordinal));

        foreach (var sql in StatsSql.Sections)
        {
            AssertSingleSelect(sql, sql);
            foreach (Match table in Regex.Matches(sql, @"dbo\.[A-Za-z]+")) Assert.Contains(table.Value, readable);
            Assert.True(StatsSql.IsAllowed(sql));
            Assert.True(Sql.IsAllowed(sql));
            Assert.Same(StatsSql.ParametersOf(sql), Sql.ParametersOf(sql));
            Assert.DoesNotContain(sql, Sql.All);

            // 문장에 나오는 @이름 = 매개변수 표의 이름
            var used = Regex.Matches(sql, @"@[A-Za-z][A-Za-z0-9]*").Cast<Match>().Select(m => m.Value).Distinct().OrderBy(n => n, StringComparer.Ordinal);
            Assert.Equal(StatsSql.ParametersOf(sql).Select(p => p.Name).OrderBy(n => n, StringComparer.Ordinal), used);

            // 고친 글은 막는다
            Assert.False(Sql.IsAllowed(sql + " "));
        }

        ReadOnlyGuard.Require(StatsSql.VisitLinesSql, VisitArgs());
        ReadOnlyGuard.Require(StatsSql.PeopleSql, VisitArgs());
        ReadOnlyGuard.Require(StatsSql.DoctorMoneyNormalSql, MoneyArgs());
        ReadOnlyGuard.Require(StatsSql.DoctorMoneyReceivableSql, MoneyArgs());
        ReadOnlyGuard.Require(StatsSql.DoctorNamesSql, NameArgs("D001"));
        ReadOnlyGuard.Require(StatsPayFake.NormalSql, MoneyArgs());
        ReadOnlyGuard.Require(StatsPayFake.ReceivableSql, MoneyArgs());
        ReadOnlyGuard.Require(StatsDoseFake.Sql, VisitArgs());
        ReadOnlyGuard.Require(StatsBoardFake.SexSql, VisitArgs());
        ReadOnlyGuard.Require(StatsBoardFake.DxSql, VisitArgs());
        ReadOnlyGuard.Require(StatsBoardFake.NonPayNormalSql, MoneyArgs());
        ReadOnlyGuard.Require(StatsBoardFake.NonPayReceivableSql, MoneyArgs());
        ReadOnlyGuard.Require(StatsStayFake.Sql, VisitArgs());
    }

    [Fact(DisplayName = "AC-2701.6 AC-6106.1 새 문장 매개변수 표: 접수·사람 줄은 @from·@to Char(12)·@hospital VarChar(32), 금액(원장님별·환자·날)은 @day·@nextDay Char(8)·@hospital VarChar(32), 이름은 @d0~@d49 VarChar(40)")]
    public void SectionParameterTables()
    {
        string Shape(string sql) => string.Join(" ", StatsSql.ParametersOf(sql).Select(p => p.Name + ":" + p.Kind + "(" + p.Size + ")"));

        Assert.Equal("@from:Char(12) @to:Char(12) @hospital:VarChar(32)", Shape(StatsSql.VisitLinesSql));
        Assert.Equal("@from:Char(12) @to:Char(12) @hospital:VarChar(32)", Shape(StatsSql.PeopleSql));
        Assert.Equal("@day:Char(8) @nextDay:Char(8) @hospital:VarChar(32)", Shape(StatsSql.DoctorMoneyNormalSql));
        Assert.Equal("@day:Char(8) @nextDay:Char(8) @hospital:VarChar(32)", Shape(StatsSql.DoctorMoneyReceivableSql));
        Assert.Equal("@day:Char(8) @nextDay:Char(8) @hospital:VarChar(32)", Shape(StatsPayFake.NormalSql));
        Assert.Equal("@day:Char(8) @nextDay:Char(8) @hospital:VarChar(32)", Shape(StatsPayFake.ReceivableSql));
        Assert.Equal(string.Join(" ", Enumerable.Range(0, 50).Select(i => "@d" + i + ":VarChar(40)")), Shape(StatsSql.DoctorNamesSql));

        // 이름 SQL: 빈 자리 NULL·41자 코드·모자란 자리는 관문이 막는다
        var withNull = NameArgs("D001");
        withNull["@d49"] = null;
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(StatsSql.DoctorNamesSql, withNull)).Code);
        var tooLong = NameArgs("D001");
        tooLong["@d0"] = new string('D', 41);
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(StatsSql.DoctorNamesSql, tooLong)).Code);
        var missing = NameArgs("D001");
        missing.Remove("@d49");
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(StatsSql.DoctorNamesSql, missing)).Code);
        // 금액 SQL에 기간(@from) 매개변수는 없다
        var withFrom = MoneyArgs();
        withFrom["@from"] = "202609010000";
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(StatsSql.DoctorMoneyNormalSql, withFrom)).Code);
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(StatsPayFake.NormalSql, withFrom)).Code);
    }

    [Fact(DisplayName = "AC-2701.7 AC-6106.1 AC-9902.1 AC-10018.5 AC-10901.1 새 문장(환자·날 금액 둘·처방 양 줄·v7 성별·상병·비급여 둘·v8 머문 시간 줄 포함 열셋)은 StatsSql.Sections에만 있고 지금 통계 SQL 목록(StatsSql.All)과 그 문장 글은 그대로다")]
    public void SectionsAreSeparateFromAll()
    {
        Assert.Equal(13, StatsSql.Sections.Count);
        Assert.Empty(StatsSql.Sections.Intersect(StatsSql.All));
        Assert.Equal(14, StatsSql.All.Count);
        // 금액 SQL은 보고 금액 SQL 글을 고치지 않고 따로 만든 글이다
        Assert.EndsWith("FROM NativeRows;", Squash(StatsSql.FinanceNormalSql));
        Assert.EndsWith("FROM NativeRows;", Squash(StatsSql.FinanceReceivableSql));
        Assert.Equal(1, Count(Squash(StatsSql.FinanceNormalSql), MoneyRowStart));
        Assert.Equal(1, Count(Squash(StatsSql.FinanceReceivableSql), MoneyRowStart));
    }

    // ---- room-rx: 처방 양 줄(REQ-9902) ---------------------------------------------------------------

    // 진료 줄 SQL(VisitRowsSql) Orders와 같은 잇기·조건(공백을 한 칸으로 줄인 글 기준)
    private const string OrdersCondition = "FROM PeriodVisits v JOIN dbo.OdrInf o ON o.OdrOcmNum=v.VisitId"
        + " WHERE v.PatientId IS NOT NULL AND o.OdrDelFlg='N' AND o.OdrCanYon='N' AND o.OdrOutCod<>'99'";

    // 매출 처방 금액 SQL과 같은 양 칸: 원외(S)면 OdrQty, 아니면 OdrDtrQty
    private const string QuantityColumn = "CASE WHEN o.OdrOutLab='S' THEN o.OdrQty ELSE o.OdrDtrQty END";

    // design.md '도우미 (REQ-9902)'의 Doses 글(공백을 한 칸으로 줄인 글 기준). 앞의 Visits 부분은 진료 줄·접수 줄 SQL과 같은 원본 사본 글이다
    private const string DoseText = ", Doses AS ( SELECT v.PatientId,v.VisitDay,UPPER(RTRIM(o.OdrCod)) Code,"
        + " SUM(CAST(ISNULL(o.OdrDay,0) AS decimal(18,3))*ISNULL(" + QuantityColumn + ",0)) Qty"
        + " " + OrdersCondition
        + " GROUP BY v.PatientId,v.VisitDay,UPPER(RTRIM(o.OdrCod)) )"
        + " SELECT PatientId,VisitDay,Code,Qty FROM Doses ORDER BY PatientId,VisitDay,Code";

    [Fact(DisplayName = "AC-9902.1 처방 양 줄 SQL(StatsSql.Sections에 있는 글)은 원본 사본의 Visits 부분(공백만 다름) 뒤에 Doses 묶음을 이은 정해 둔 글이다")]
    public void DoseRowsIsVisitsPlusDoses()
    {
        var sql = StatsDoseFake.Sql;
        Assert.Equal(StatsSql.DoseRowsSql, sql);
        Assert.Contains(sql, StatsSql.Sections);
        Assert.Equal(VisitsOfCopy() + DoseText, Squash(sql));
        Assert.Single(StatsSql.All.Concat(StatsSql.Sections), statement => statement.Contains("Doses AS ("));
    }

    [Fact(DisplayName = "AC-9902.1 처방 양 줄 SQL은 진료 줄 SQL과 같은 Orders 조건(지운 줄·취소·원외 99 빼기·차트번호 있음)으로 환자·진료일·대문자 처방 코드마다 묶고, 양 = Σ(OdrDay × (OdrOutLab='S'이면 OdrQty 아니면 OdrDtrQty))이며 빈 칸은 0이다(매출 셈과 같은 칸)")]
    public void DoseRowsUsesVisitRowsConditions()
    {
        var dose = Squash(StatsDoseFake.Sql);
        var visitRows = Squash(StatsSql.VisitRowsSql);

        // 같은 잇기·조건이 두 문장에 한 번씩
        Assert.Equal(1, Count(visitRows, OrdersCondition));
        Assert.Equal(1, Count(dose, OrdersCondition));
        Assert.Contains("SELECT DISTINCT v.PatientId,v.VisitDay,UPPER(RTRIM(o.OdrCod)) Code " + OrdersCondition, visitRows, StringComparison.Ordinal);
        Assert.Contains("GROUP BY v.PatientId,v.VisitDay,UPPER(RTRIM(o.OdrCod))", dose, StringComparison.Ordinal);

        // 양: 빈 OdrDay·빈 양 칸은 0, 양 칸은 매출 처방 금액 SQL과 같은 글(공백만 다름)
        Assert.Contains("SUM(CAST(ISNULL(o.OdrDay,0) AS decimal(18,3))*ISNULL(" + QuantityColumn + ",0)) Qty", dose, StringComparison.Ordinal);
        Assert.Contains(NoSpace(QuantityColumn), NoSpace(Precheck.Core.Revenue.RevenueSql.CodeAmounts), StringComparison.Ordinal);

        // 첫 내원·처방 코드 거르기·해시 힌트는 쓰지 않는다
        var select = dose.Substring(VisitsOfCopy().Length);
        Assert.DoesNotContain("FirstVisits", select, StringComparison.Ordinal);
        Assert.DoesNotContain("@c0", dose, StringComparison.Ordinal);
        Assert.DoesNotContain("@eswt", dose, StringComparison.Ordinal);
        Assert.DoesNotMatch(new Regex(@"\bHASH\b", RegexOptions.IgnoreCase), dose);
    }

    [Fact(DisplayName = "AC-9902.1 처방 양 줄 SQL은 매개변수를 받는 SELECT 하나(@from·@to Char(12)·@hospital VarChar(32), 지금 통계 자료 SQL과 같은 표)이고 Sql.IsAllowed·ReadOnlyGuard를 지나며 청구 Sql.All·통계 All에는 없다, 고친 글·처방 코드 매개변수는 막는다")]
    public void DoseRowsPassesTheGuard()
    {
        var sql = StatsDoseFake.Sql;
        AssertSingleSelect(sql, sql);
        Assert.True(StatsSql.IsAllowed(sql));
        Assert.True(Sql.IsAllowed(sql));
        Assert.DoesNotContain(sql, Sql.All);
        Assert.DoesNotContain(sql, StatsSql.All);
        Assert.Equal(14, StatsSql.All.Count);
        Assert.Equal("@from:Char(12) @to:Char(12) @hospital:VarChar(32)", string.Join(" ", StatsSql.ParametersOf(sql).Select(p => p.Name + ":" + p.Kind + "(" + p.Size + ")")));
        Assert.Same(StatsSql.ParametersOf(StatsSql.VisitRowsSql), StatsSql.ParametersOf(sql));
        Assert.Same(StatsSql.ParametersOf(sql), Sql.ParametersOf(sql));
        ReadOnlyGuard.Require(sql, VisitArgs());

        Assert.False(Sql.IsAllowed(sql + " "));
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(sql + " ", VisitArgs())).Code);
        var withCode = VisitArgs();
        withCode["@c0"] = "MM042";
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(sql, withCode)).Code);
    }

    // ---- stats-board: v7 성별·상병·비급여 줄(REQ-10018) --------------------------------------------------

    // design.md §5의 SELECT 글(공백을 한 칸으로 줄인 글 기준). 앞의 Visits 부분은 진료 줄·접수 줄 SQL과 같은 원본 사본 글이다
    private const string SexSelect = "SELECT p.PatientId,b.PbsSexTyp FROM Patients p LEFT JOIN dbo.PbsInf b ON b.PbsChtNum=p.PatientId";

    private const string DxSelect = "SELECT v.PatientId,v.VisitDay,UPPER(RTRIM(i.OicElcCod)) DxCode,CASE WHEN i.OicIcdPri='1' THEN 1 ELSE 0 END DxMain"
        + " FROM PeriodVisits v JOIN dbo.OicInf i ON i.OicOcmNum=v.VisitId WHERE v.PatientId IS NOT NULL AND i.OicElcCod<>''";

    private const string NonPayTail = "SELECT OrpChtNum,PaidDay,SUM(OrpNonAmt) FROM NativeRows GROUP BY OrpChtNum,PaidDay";

    private static string[] NewBoardStatements() => new[] { StatsSql.SexRowsSql, StatsSql.DxRowsSql, StatsSql.NonPayNormalSql, StatsSql.NonPayReceivableSql };

    [Fact(DisplayName = "AC-10018.2 AC-10018.5 성별 줄 SQL은 원본 사본의 Visits 부분(공백만 다름) 뒤에 정해 둔 SELECT를 이은 글이고 환자 표에서는 차트번호·성별(PbsSexTyp)만 읽는다(이름·전화·주민번호·생일·주소 없음)")]
    public void SexRowsIsVisitsPlusSelect()
    {
        var sql = StatsSql.SexRowsSql;
        Assert.Equal(StatsBoardFake.SexSql, sql);
        Assert.Equal(VisitsOfCopy() + " " + SexSelect, Squash(sql));

        var columns = Regex.Matches(sql, @"\bPbs[A-Za-z]+").Cast<Match>().Select(m => m.Value).Distinct().OrderBy(n => n, StringComparer.Ordinal);
        Assert.Equal(new[] { "PbsChtNum", "PbsInf", "PbsSexTyp" }, columns);
        // 사람 줄처럼 차트번호 칸을 감싸지 않는다(AC-039.2)
        Assert.DoesNotContain("RTRIM(b.PbsChtNum)", sql, StringComparison.Ordinal);
    }

    [Fact(DisplayName = "AC-10018.2 AC-10018.5 상병 줄 SQL은 원본 사본의 Visits 부분 뒤에 OicInf를 접수 번호(OicOcmNum)로 이은 정해 둔 SELECT이고 칸은 Bit/Sql.cs 상병 추세 문장과 같다(OicElcCod 대문자·빈칸 뺌, OicIcdPri '1' = 주상병), 점 빼기는 C#이 한다")]
    public void DxRowsIsVisitsPlusSelect()
    {
        var sql = StatsSql.DxRowsSql;
        Assert.Equal(StatsBoardFake.DxSql, sql);
        Assert.Equal(VisitsOfCopy() + " " + DxSelect, Squash(sql));

        // 상병 추세 문장(Bit/Sql.cs TrendCte)과 같은 표·잇기·코드 칸
        var trend = Squash(Sql.TrendVisitDxSql);
        Assert.Contains("FROM dbo.OicInf i JOIN V ON V.OcmNum=i.OicOcmNum", trend, StringComparison.Ordinal);
        Assert.Contains("UPPER(RTRIM(i.OicElcCod)) DxCode", trend, StringComparison.Ordinal);
        Assert.Contains("JOIN dbo.OicInf i ON i.OicOcmNum=v.VisitId", Squash(sql), StringComparison.Ordinal);
        // 글자 바꾸기(점 빼기 등)·해시 힌트·묶음은 SQL에 두지 않는다(비트 DB 메모리, design.md 위험 3)
        Assert.DoesNotContain("REPLACE", sql, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("GROUP BY", Squash(sql).Substring(VisitsOfCopy().Length), StringComparison.Ordinal);
        Assert.DoesNotMatch(new Regex(@"\bHASH\b", RegexOptions.IgnoreCase), sql);
        Assert.DoesNotMatch(new Regex(@"\bPbs", RegexOptions.None), sql);
    }

    [Theory(DisplayName = "AC-10018.2 AC-10018.5 AC-10041.5 비급여 SQL은 환자·날 금액 SQL(pays)과 같은 수납 줄(원본 FinanceNormal·FinanceReceivable 사본, 줄 머리에 수납일)이고 끝 SELECT의 금액 칸만 OrpNonAmt다(정상수납은 그 글 + 끝 ' OPTION (HASH JOIN)')")]
    [MemberData(nameof(MoneyPairs))]
    public void NonPaysAreFinanceNonCoveredByPatientDay(string file, string kind)
    {
        var sql = kind == "normal" ? StatsSql.NonPayNormalSql : StatsSql.NonPayReceivableSql;
        Assert.Equal(kind == "normal" ? StatsBoardFake.NonPayNormalSql : StatsBoardFake.NonPayReceivableSql, sql);

        var original = Squash(FirstVisitJoin.ApplyTo(file, ReadOriginal(file)));
        var expected = original.Substring(0, original.LastIndexOf("SELECT SUM(", StringComparison.Ordinal)).Replace(MoneyRowStart, MoneyRowStartByPatientDay) + NonPayTail + HintOf(kind);
        Assert.Equal(expected, Squash(sql));

        // pays 글과는 끝 SELECT의 금액 칸만 다르다(같은 NativeRows 기준 줄, 그 줄에 OrpNonAmt가 있다)
        var pays = kind == "normal" ? StatsSql.PatientPayNormalSql : StatsSql.PatientPayReceivableSql;
        Assert.Equal(Squash(pays).Replace("SUM(OrpTotAmt)", "SUM(OrpNonAmt)"), Squash(sql));
        Assert.Contains("p.OrpNonAmt", sql, StringComparison.Ordinal);
    }

    [Fact(DisplayName = "AC-10018.5 AC-10041.5 v7 새 문장은 매개변수를 받는 SELECT 하나이고(성별·상병은 @from·@to Char(12)·@hospital VarChar(32), 비급여는 @day·@nextDay Char(8)·@hospital VarChar(32)) Sql.IsAllowed·ReadOnlyGuard를 지나며 HASH(정상수납 비급여는 끝 ' OPTION (HASH JOIN)' 한 번 말고는)·감싼 칸 잇기·대기 시각 칸이 없고 청구 Sql.All·통계 All에는 없다")]
    public void BoardStatementsPassTheGuard()
    {
        string Shape(string sql) => string.Join(" ", StatsSql.ParametersOf(sql).Select(p => p.Name + ":" + p.Kind + "(" + p.Size + ")"));

        Assert.Equal("@from:Char(12) @to:Char(12) @hospital:VarChar(32)", Shape(StatsSql.SexRowsSql));
        Assert.Equal("@from:Char(12) @to:Char(12) @hospital:VarChar(32)", Shape(StatsSql.DxRowsSql));
        Assert.Equal("@day:Char(8) @nextDay:Char(8) @hospital:VarChar(32)", Shape(StatsSql.NonPayNormalSql));
        Assert.Equal("@day:Char(8) @nextDay:Char(8) @hospital:VarChar(32)", Shape(StatsSql.NonPayReceivableSql));
        Assert.Same(StatsSql.ParametersOf(StatsSql.VisitLinesSql), StatsSql.ParametersOf(StatsSql.SexRowsSql));
        Assert.Same(StatsSql.ParametersOf(StatsSql.VisitLinesSql), StatsSql.ParametersOf(StatsSql.DxRowsSql));

        foreach (var sql in NewBoardStatements())
        {
            AssertSingleSelect(sql, sql);
            Assert.True(StatsSql.IsAllowed(sql));
            Assert.True(Sql.IsAllowed(sql));
            Assert.Same(StatsSql.ParametersOf(sql), Sql.ParametersOf(sql));
            Assert.Contains(sql, StatsSql.Sections);
            Assert.DoesNotContain(sql, StatsSql.All);
            Assert.DoesNotContain(sql, Sql.All);
            // 정상수납 비급여만 끝에 힌트 한 번(AC-10041.1), 그것을 뗀 글에는 HASH 낱말이 없다
            var normal = sql == StatsSql.NonPayNormalSql;
            if (normal) Assert.EndsWith(NormalHint, sql, StringComparison.Ordinal);
            Assert.DoesNotMatch(new Regex(@"\bHASH\b", RegexOptions.IgnoreCase), normal ? sql.Substring(0, sql.Length - NormalHint.Length) : sql);
            Assert.DoesNotMatch(WrappedColumnJoin, sql);
            // 대기 시각(73, 뺌) 칸은 읽지 않는다
            Assert.DoesNotContain("OcmStrDtm", sql, StringComparison.Ordinal);
            Assert.False(Sql.IsAllowed(sql + " "));

            var used = Regex.Matches(sql, @"@[A-Za-z][A-Za-z0-9]*").Cast<Match>().Select(m => m.Value).Distinct().OrderBy(n => n, StringComparer.Ordinal);
            Assert.Equal(StatsSql.ParametersOf(sql).Select(p => p.Name).OrderBy(n => n, StringComparer.Ordinal), used);
        }
        Assert.DoesNotContain(StatsSql.All.Concat(StatsSql.Sections), statement => statement.Contains("OcmStrDtm"));

        ReadOnlyGuard.Require(StatsSql.SexRowsSql, VisitArgs());
        ReadOnlyGuard.Require(StatsSql.DxRowsSql, VisitArgs());
        ReadOnlyGuard.Require(StatsSql.NonPayNormalSql, MoneyArgs());
        ReadOnlyGuard.Require(StatsSql.NonPayReceivableSql, MoneyArgs());
        // 처방 코드 매개변수·기간 매개변수 섞기는 막는다
        var withCode = VisitArgs();
        withCode["@c0"] = "MM042";
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(StatsSql.DxRowsSql, withCode)).Code);
        var withFrom = MoneyArgs();
        withFrom["@from"] = "202609010000";
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(StatsSql.NonPayNormalSql, withFrom)).Code);
    }

    // ---- new-stay: v8 머문 시간 줄(REQ-10901) ---------------------------------------------------------

    // design.md '도우미 (REQ-10901)'의 SELECT 글(공백을 한 칸으로 줄인 글 기준). 앞의 Visits 부분은 진료 줄·접수 줄 SQL과 같은 원본 사본 글이다
    private const string StaySelect = "SELECT v.PatientId,v.VisitDay,c.OcmAcpDtm,"
        + " (SELECT MAX(r.OrcUpdDtm) FROM dbo.OrcInf r WHERE r.OrcOcmNum=v.VisitId AND r.OrcCod='RCV') PaidDtm"
        + " FROM PeriodVisits v JOIN dbo.OcmInf c ON c.OcmNum=v.VisitId WHERE v.PatientId IS NOT NULL";

    [Fact(DisplayName = "AC-10901.1 머문 시간 줄 SQL(StatsSql.Sections에 있는 글)은 원본 사본의 Visits 부분(공백만 다름) 뒤에 접수 시각 OcmAcpDtm과 그 내원(OrcOcmNum = 접수 번호) OrcCod='RCV' 줄의 MAX(OrcUpdDtm)을 읽는 정해 둔 SELECT 하나를 이은 글이다(차례·묶음·첫 내원 잇기 없음)")]
    public void StayRowsIsVisitsPlusSelect()
    {
        var sql = StatsStayFake.Sql;
        Assert.Contains(sql, StatsSql.Sections);
        Assert.Equal(VisitsOfCopy() + " " + StaySelect, Squash(sql));

        var select = Squash(sql).Substring(VisitsOfCopy().Length);
        Assert.DoesNotContain("ORDER BY", select, StringComparison.Ordinal);
        Assert.DoesNotContain("GROUP BY", select, StringComparison.Ordinal);
        Assert.DoesNotContain("FirstVisits", select, StringComparison.Ordinal);
        // 수납 시각을 읽는 통계 문장은 이것 하나다
        Assert.Single(StatsSql.All.Concat(StatsSql.Sections), statement => statement.Contains("OrcUpdDtm"));
    }

    [Fact(DisplayName = "AC-10901.1 머문 시간 줄 SQL은 매개변수(@from·@to Char(12)·@hospital VarChar(32), 지금 통계 자료 SQL과 같은 표)만 받는 SELECT 하나이고 Sql.IsAllowed·ReadOnlyGuard를 지나며 HASH 힌트·감싼 칸 잇기·대기 시각 칸(OcmStrDtm)이 없고 청구 Sql.All·통계 All에는 없다, 고친 글·처방 코드 매개변수는 막는다")]
    public void StayRowsPassesTheGuard()
    {
        var sql = StatsStayFake.Sql;
        AssertSingleSelect(sql, sql);
        Assert.True(StatsSql.IsAllowed(sql));
        Assert.True(Sql.IsAllowed(sql));
        Assert.Contains(sql, StatsSql.Sections);
        Assert.DoesNotContain(sql, StatsSql.All);
        Assert.DoesNotContain(sql, Sql.All);
        Assert.Equal("@from:Char(12) @to:Char(12) @hospital:VarChar(32)", string.Join(" ", StatsSql.ParametersOf(sql).Select(p => p.Name + ":" + p.Kind + "(" + p.Size + ")")));
        Assert.Same(StatsSql.ParametersOf(StatsSql.VisitLinesSql), StatsSql.ParametersOf(sql));
        Assert.Same(StatsSql.ParametersOf(sql), Sql.ParametersOf(sql));
        var used = Regex.Matches(sql, @"@[A-Za-z][A-Za-z0-9]*").Cast<Match>().Select(m => m.Value).Distinct().OrderBy(n => n, StringComparer.Ordinal);
        Assert.Equal(new[] { "@from", "@hospital", "@to" }, used);

        Assert.DoesNotMatch(new Regex(@"\bHASH\b", RegexOptions.IgnoreCase), sql);
        Assert.DoesNotContain("OPTION", sql, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotMatch(WrappedColumnJoin, sql);
        Assert.DoesNotContain("OcmStrDtm", sql, StringComparison.Ordinal);

        ReadOnlyGuard.Require(sql, VisitArgs());
        Assert.False(Sql.IsAllowed(sql + " "));
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(sql + " ", VisitArgs())).Code);
        var withCode = VisitArgs();
        withCode["@c0"] = "MM042";
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(sql, withCode)).Code);
    }

    [Fact(DisplayName = "AC-10901.5 머문 시간 줄 SQL이 읽는 표는 접수(OcmInf)·진료과(DepMst, 병원 범위)·수납(OrcInf)뿐이고, Visits 뒤 SELECT가 읽는 칸은 차트번호·진료일·접수 번호·접수 시각·수납 번호·수납 코드·수납 시각뿐이다(환자 표·이름·전화·주민번호·주소·금액 칸 없음)")]
    public void StayRowsReadsOnlyKeysAndTimes()
    {
        var sql = StatsStayFake.Sql;
        Assert.Contains(sql, StatsSql.Sections);

        var tables = Regex.Matches(sql, @"dbo\.[A-Za-z]+").Cast<Match>().Select(m => m.Value).Distinct().OrderBy(n => n, StringComparer.Ordinal);
        Assert.Equal(new[] { "dbo.DepMst", "dbo.OcmInf", "dbo.OrcInf" }, tables);

        var select = Squash(sql).Substring(VisitsOfCopy().Length);
        var columns = Regex.Matches(select, @"\b[a-z]\.([A-Za-z]+)").Cast<Match>().Select(m => m.Groups[1].Value).Distinct().OrderBy(n => n, StringComparer.Ordinal);
        Assert.Equal(new[] { "OcmAcpDtm", "OcmNum", "OrcCod", "OrcOcmNum", "OrcUpdDtm", "PatientId", "VisitDay", "VisitId" }, columns);
        Assert.DoesNotMatch(new Regex(@"\bPbs", RegexOptions.None), sql);
        Assert.DoesNotMatch(new Regex(@"Amt\b", RegexOptions.None), sql);
    }
}
