using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using Precheck.Core.Bit;
using Precheck.Core.Protocol;
using Precheck.Core.Stats;
using Precheck.Core.Tests.Bit;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Stats;

/// <summary>
/// 비트 전용 세 칸(stats-bit-sections)의 가짜 자료. 차트번호는 StatsFake.Chart, 보험·주소·원장님 이름은 모두 지어낸 값이다.
/// 접수 줄은 여섯째 칸, 사람 줄은 넷째 칸에 가짜 이름·전화를 일부러 넣는다(싣지 않아야 한다).
/// 금액은 달마다 그 달 첫 수납일에 정상수납 D001 50,000원, 미수입금 D002 1,000원이다.
/// </summary>
internal static class StatsExtraFake
{
    public const string HouseNumber = "12-3";

    public static IEnumerable<object?[]> None() => new object?[0][];

    public static void Answer(FakeDb db)
    {
        db.Answer(StatsSql.VisitLinesSql, _ => new[]
        {
            new object?[] { StatsFake.Chart(1), "20260901", "0905", "가짜보험 가", "D001", Fake.Name },
            new object?[] { StatsFake.Chart(2) + " ", "20260902", "1430", " 가짜보험 나 ", "D002 ", Fake.Phone },
            new object?[] { null, "20260903", "0830", null, null, null },
        });
        db.Answer(StatsSql.PeopleSql, _ => new[]
        {
            new object?[] { StatsFake.Chart(1), "19800101", "가짜도 가짜시 가짜구 가짜동 " + HouseNumber + " 가짜빌라", Fake.Name },
            new object?[] { StatsFake.Chart(2) + " ", null, null, Fake.Phone },
        });
        db.Answer(StatsSql.DoctorMoneyNormalSql, args => new[] { new object?[] { (string?)args["@day"], "D001 ", 50000m } });
        db.Answer(StatsSql.DoctorMoneyReceivableSql, args => new[] { new object?[] { (string?)args["@day"], "D002", 1000m } });
        db.Answer(StatsSql.DoctorNamesSql, _ => new[]
        {
            new object?[] { "D001", "가짜원장 옛이름", "20201231" },
            new object?[] { "D001", " 가짜원장 가 ", "99991231" },
            new object?[] { "D002", "가짜원장 나", "99991231" },
        });
        db.Answer(StatsPayFake.NormalSql, args => new[] { new object?[] { StatsFake.Chart(1) + " ", (string?)args["@day"], 30000m } });
        db.Answer(StatsPayFake.ReceivableSql, args => new[] { new object?[] { StatsFake.Chart(2), (string?)args["@day"], 2000m } });
        db.Answer(StatsDoseFake.Sql, _ => StatsDoseFake.Default());
        StatsBoardFake.Answer(db);
        db.Answer(StatsStayFake.Sql, _ => StatsStayFake.Default());
    }

    /// <summary>접수 줄 n개(모두 같은 가짜 값). 큰 자료 시험용.</summary>
    public static IEnumerable<object?[]> ManyLines(int n)
    {
        var row = new object?[] { StatsFake.Chart(1), "20260901", "0905", "가짜보험 가", "D001" };
        for (var i = 0; i < n; i++) yield return row;
    }

    /// <summary>
    /// 환자·날 금액 줄 n개(차트번호가 모두 다른 지어낸 7자리 번호, 그 달 첫 수납일, 1,000원). 큰 자료 시험용(spec stats-insights AC-6106.6).
    /// 기본 가짜 차트번호(StatsFake.Chart, 6자리)와 겹치지 않는다.
    /// </summary>
    public static IEnumerable<object?[]> ManyPays(int n, string? day)
    {
        for (var i = 0; i < n; i++) yield return new object?[] { (1_000_000 + i).ToString(System.Globalization.CultureInfo.InvariantCulture), day, 1000m };
    }
}

/// <summary>
/// 환자·날 금액 SQL 둘(spec stats-insights AC-6106.1)의 글. 보고 금액 SQL(정상수납·미수입금)에서 원장님별 금액(ByDoctorDay)과 같은 두 곳만 바꾼다:
/// NativeRows 줄 머리에 수납일(OrpAccDte 앞 8자) 칸을 더하고, 끝 SELECT를 차트번호·수납일로 묶은 OrpTotAmt 합으로. 원본 사본과의 대조는 StatsSql.test.cs가 한다.
/// 기본 가짜 금액(StatsExtraFake.Answer)은 달마다 그 달 첫 수납일에 정상수납 차트 1 30,000원, 미수입금 차트 2 2,000원이다.
/// 도우미 0.18.1(spec stats-board AC-10041.5)부터 정상수납 글만 끝에 HashHint를 한 번 붙인다(미수입금은 그대로).
/// </summary>
internal static class StatsPayFake
{
    public const string RowStart = "SELECT p.OrpOcmNum,p.OrpChtNum,p.OrpTotAmt";
    public const string RowStartByPatientDay = "SELECT p.OrpOcmNum,p.OrpChtNum,LEFT(p.OrpAccDte,8) PaidDay,p.OrpTotAmt";
    public const string Tail = "SELECT OrpChtNum,PaidDay,SUM(OrpTotAmt) FROM NativeRows GROUP BY OrpChtNum,PaidDay";

    /// <summary>정상수납 매출 셋 끝 힌트(spec stats-board AC-10041.1).</summary>
    public const string HashHint = " OPTION (HASH JOIN)";

    public static readonly string NormalSql = ByPatientDay(StatsSql.FinanceNormalSql) + HashHint;

    public static readonly string ReceivableSql = ByPatientDay(StatsSql.FinanceReceivableSql);

    private static string ByPatientDay(string sql)
    {
        var text = sql.Replace(RowStart, RowStartByPatientDay);
        return text.Substring(0, text.LastIndexOf("SELECT SUM(", StringComparison.Ordinal)) + Tail;
    }
}

/// <summary>
/// 처방 양 줄 SQL(spec room-rx AC-9902.1)의 글과 기본 가짜 답. 글은 진료 줄 SQL(VisitRowsSql)과 같은 Visits 글 뒤에 Doses 묶음을 이은 것이다
/// (원본 사본·진료 줄 조건과의 대조는 StatsSql.test.cs). 기본 답은 진료 줄(StatsFake.Clinic)과 같은 환자·날·코드이고
/// SQL Server SUM(decimal(18,3) × decimal(8,3))처럼 소수 여섯 자리 decimal이다. 다섯째 칸에 가짜 이름·전화를 일부러 넣는다(싣지 않아야 한다).
/// </summary>
internal static class StatsDoseFake
{
    private static readonly string Visits = StatsSql.VisitRowsSql.Substring(0, StatsSql.VisitRowsSql.IndexOf(", Orders AS (", StringComparison.Ordinal));

    public static readonly string Sql = Visits + @", Doses AS (
 SELECT v.PatientId,v.VisitDay,UPPER(RTRIM(o.OdrCod)) Code,
  SUM(CAST(ISNULL(o.OdrDay,0) AS decimal(18,3))*ISNULL(CASE WHEN o.OdrOutLab='S' THEN o.OdrQty ELSE o.OdrDtrQty END,0)) Qty
 FROM PeriodVisits v JOIN dbo.OdrInf o ON o.OdrOcmNum=v.VisitId
 WHERE v.PatientId IS NOT NULL AND o.OdrDelFlg='N' AND o.OdrCanYon='N' AND o.OdrOutCod<>'99'
 GROUP BY v.PatientId,v.VisitDay,UPPER(RTRIM(o.OdrCod))
)
SELECT PatientId,VisitDay,Code,Qty FROM Doses ORDER BY PatientId,VisitDay,Code";

    public static IEnumerable<object?[]> Default() => new[]
    {
        new object?[] { StatsFake.Chart(1), "20260901", "ESWT1", 1.000000m, Fake.Name },
        new object?[] { StatsFake.Chart(1), "20260901", "MM042", 2.500000m, Fake.Phone },
        new object?[] { StatsFake.Chart(2) + " ", "20260902", "MM042", 0.333333m, null },
        new object?[] { StatsFake.Chart(3), "20260903", "NOCAT1", 30.000000m, null },
        new object?[] { StatsFake.Chart(3), "20260903", "XR01", 1.000000m, null },
    };

    /// <summary>기본 답을 JSON doses 표로(차트번호 앞뒤 빈칸 뺌, 양은 끝 0 없는 숫자 글).</summary>
    public static readonly string[][] DefaultTable =
    {
        new[] { StatsFake.Chart(1), "20260901", "ESWT1", "1" },
        new[] { StatsFake.Chart(1), "20260901", "MM042", "2.5" },
        new[] { StatsFake.Chart(2), "20260902", "MM042", "0.333" },
        new[] { StatsFake.Chart(3), "20260903", "NOCAT1", "30" },
        new[] { StatsFake.Chart(3), "20260903", "XR01", "1" },
    };

    /// <summary>양 줄 n개(모두 같은 가짜 값). 큰 자료 시험용.</summary>
    public static IEnumerable<object?[]> Many(int n)
    {
        var row = new object?[] { StatsFake.Chart(1), "20260901", "MM042", 1m };
        for (var i = 0; i < n; i++) yield return row;
    }
}

/// <summary>
/// 도우미 0.18.0 stats.rows v7 새 문장 셋(성별·상병·비급여, spec stats-board AC-10018.2)의 글과 기본 가짜 답. 비급여는 pays처럼 정상수납·미수입금 두 글이다. 글은 StatsSql 상수와 따로 적어 못 박는다:
/// 성별 줄·상병 줄은 진료 줄 SQL과 같은 Visits 글 뒤에 SELECT 하나, 비급여 둘은 환자·날 금액 SQL(StatsPayFake)에서 끝 SELECT의 금액 칸만 OrpNonAmt로 바꾼 글이다
/// (0.18.1부터 정상수납 비급여도 pays처럼 끝에 HashHint 한 번, spec stats-board AC-10041.5).
/// 원본 사본·상병 추세 문장과의 대조는 StatsSql.test.cs가 한다. 기본 답은 진료 줄(StatsFake.Clinic)의 환자·날과 같고, 끝 칸에 가짜 이름·전화를 일부러 넣는다(싣지 않아야 한다).
/// 비급여 기본 답은 달마다 그 달 첫 수납일에 정상수납 차트 1 12,000원, 미수입금 차트 2 500원이다. 상병 코드는 모두 지어낸 값이다.
/// </summary>
internal static class StatsBoardFake
{
    private static readonly string Visits = StatsSql.VisitRowsSql.Substring(0, StatsSql.VisitRowsSql.IndexOf(", Orders AS (", StringComparison.Ordinal));

    public static readonly string SexSql = Visits + @"
SELECT p.PatientId,b.PbsSexTyp
FROM Patients p LEFT JOIN dbo.PbsInf b ON b.PbsChtNum=p.PatientId";

    public static readonly string DxSql = Visits + @"
SELECT v.PatientId,v.VisitDay,UPPER(RTRIM(i.OicElcCod)) DxCode,CASE WHEN i.OicIcdPri='1' THEN 1 ELSE 0 END DxMain
FROM PeriodVisits v JOIN dbo.OicInf i ON i.OicOcmNum=v.VisitId
WHERE v.PatientId IS NOT NULL AND i.OicElcCod<>''";

    public const string NonPayTail = "SELECT OrpChtNum,PaidDay,SUM(OrpNonAmt) FROM NativeRows GROUP BY OrpChtNum,PaidDay";

    // 정상수납만 끝에 힌트 한 번(spec stats-board AC-10041.5), 미수입금은 그대로
    public static readonly string NonPayNormalSql = ByPatientDay(StatsSql.FinanceNormalSql) + StatsPayFake.HashHint;

    public static readonly string NonPayReceivableSql = ByPatientDay(StatsSql.FinanceReceivableSql);

    private static string ByPatientDay(string sql)
    {
        var text = sql.Replace(StatsPayFake.RowStart, StatsPayFake.RowStartByPatientDay);
        return text.Substring(0, text.LastIndexOf("SELECT SUM(", StringComparison.Ordinal)) + NonPayTail;
    }

    public static void Answer(FakeDb db)
    {
        db.Answer(SexSql, _ => Sexes());
        db.Answer(DxSql, _ => Dx());
        db.Answer(NonPayNormalSql, args => new[] { new object?[] { StatsFake.Chart(1) + " ", (string?)args["@day"], 12000m } });
        db.Answer(NonPayReceivableSql, args => new[] { new object?[] { StatsFake.Chart(2), (string?)args["@day"], 500m } });
    }

    public static IEnumerable<object?[]> Sexes() => new[]
    {
        new object?[] { StatsFake.Chart(1), "M", Fake.Name },
        new object?[] { StatsFake.Chart(2) + " ", " F ", Fake.Phone },
        new object?[] { StatsFake.Chart(3), null, null },
    };

    public static IEnumerable<object?[]> Dx() => new[]
    {
        new object?[] { StatsFake.Chart(1), "20260901", "M17.1", 1, Fake.Name },
        new object?[] { StatsFake.Chart(1), "20260901", "M2556", 0, Fake.Phone },
        new object?[] { StatsFake.Chart(2) + " ", "20260902", "S83.5", 1, null },
        new object?[] { StatsFake.Chart(3), "20260903", "M51.16", 0, null },
    };

    /// <summary>기본 답을 JSON 표로(차트번호 앞뒤 빈칸 뺌, 성별 없음은 null).</summary>
    public static readonly string[][] SexTable =
    {
        new[] { StatsFake.Chart(1), "M" },
        new[] { StatsFake.Chart(2), "F" },
        new[] { StatsFake.Chart(3), "null" },
    };

    /// <summary>기본 답을 JSON 표로(코드는 대문자·점 없음, 주상병 1|0).</summary>
    public static readonly string[][] DxTable =
    {
        new[] { StatsFake.Chart(1), "20260901", "M171", "1" },
        new[] { StatsFake.Chart(1), "20260901", "M2556", "0" },
        new[] { StatsFake.Chart(2), "20260902", "S835", "1" },
        new[] { StatsFake.Chart(3), "20260903", "M5116", "0" },
    };

    /// <summary>성별 줄 n개(차트번호가 모두 다른 지어낸 7자리 번호). 큰 자료 시험용.</summary>
    public static IEnumerable<object?[]> ManySexes(int n)
    {
        for (var i = 0; i < n; i++) yield return new object?[] { (1_000_000 + i).ToString(System.Globalization.CultureInfo.InvariantCulture), "M" };
    }

    /// <summary>상병 줄 n개(모두 같은 가짜 값). 큰 자료 시험용.</summary>
    public static IEnumerable<object?[]> ManyDx(int n)
    {
        var row = new object?[] { StatsFake.Chart(1), "20260901", "M171", 1 };
        for (var i = 0; i < n; i++) yield return row;
    }
}

/// <summary>
/// stats.rows v8 새 문장(머문 시간 줄, spec new-stay AC-10901.1)의 글과 기본 가짜 답. 글은 StatsSql 상수와 따로 적어 못 박는다:
/// 진료 줄 SQL과 같은 Visits 글 뒤에 SELECT 하나 — 내원마다 [차트번호, 진료일, 접수 OcmAcpDtm(12자), 그 내원 RCV 줄의 MAX(OrcUpdDtm)|null].
/// 원본 사본과의 대조는 StatsSql.test.cs가 한다. 기본 답은 진료 줄(StatsFake.Clinic)의 환자·날과 같고(차트 3은 그날 접수 둘),
/// 끝 칸에 가짜 이름·전화를 일부러 넣는다(싣지 않아야 한다). 시각은 모두 지어낸 값이다.
/// </summary>
internal static class StatsStayFake
{
    private static readonly string Visits = StatsSql.VisitRowsSql.Substring(0, StatsSql.VisitRowsSql.IndexOf(", Orders AS (", StringComparison.Ordinal));

    public static readonly string Sql = Visits + @"
SELECT v.PatientId,v.VisitDay,c.OcmAcpDtm,
 (SELECT MAX(r.OrcUpdDtm) FROM dbo.OrcInf r WHERE r.OrcOcmNum=v.VisitId AND r.OrcCod='RCV') PaidDtm
FROM PeriodVisits v JOIN dbo.OcmInf c ON c.OcmNum=v.VisitId
WHERE v.PatientId IS NOT NULL";

    public static IEnumerable<object?[]> Default() => new[]
    {
        new object?[] { StatsFake.Chart(1), "20260901", "202609010905", "202609010948", Fake.Name },   // 43분
        new object?[] { StatsFake.Chart(2) + " ", "20260902", "202609021430", null, Fake.Phone },      // 수납 기록 없음
        new object?[] { StatsFake.Chart(3), "20260903", "202609030830", "202609030912", null },        // 42분
        new object?[] { StatsFake.Chart(3), "20260903", "202609031400", "202609041010", null },        // 다른 날 수납
    };

    /// <summary>기본 답을 JSON stays 표로(차트번호 앞뒤 빈칸 뺌, 접수 시각 HHmm, 머문 분 또는 null).</summary>
    public static readonly string[][] DefaultTable =
    {
        new[] { StatsFake.Chart(1), "20260901", "0905", "43" },
        new[] { StatsFake.Chart(2), "20260902", "1430", "null" },
        new[] { StatsFake.Chart(3), "20260903", "0830", "42" },
        new[] { StatsFake.Chart(3), "20260903", "1400", "null" },
    };

    /// <summary>머문 시간 줄 n개(모두 같은 가짜 값). 큰 자료 시험용.</summary>
    public static IEnumerable<object?[]> Many(int n)
    {
        var row = new object?[] { StatsFake.Chart(1), "20260901", "202609010905", "202609010948" };
        for (var i = 0; i < n; i++) yield return row;
    }
}

/// <summary>
/// REQ-2701 도우미가 비트 전용 세 칸 자료(접수 줄·사람 줄·원장님 이름·날·원장님 금액)를 읽는다(TASK-1).
/// SQL 글 자체는 StatsSql.test.cs가 못 박고, 여기서는 가짜 DB로 줄 모양·값 고르기·읽는 차례를 본다.
/// </summary>
public class StatsExtraReadTests
{
    private const string From = "2026-09-01";
    private const string To = "2026-09-30";

    private static FakeDb Db()
    {
        var db = new FakeDb();
        StatsExtraFake.Answer(db);
        return db;
    }

    private static StatsExtraResult Read(FakeDb db, string from = From, string to = To) => StatsExtra.Read(db, Synthetic.Scope, from, to);

    private static string Cell(string? text) => text ?? "null";

    private static string[][] Visits(StatsExtraResult result) =>
        result.Visits.Select(v => new[] { Cell(v.Chart), Cell(v.Day), Cell(v.Time), Cell(v.Insurance), Cell(v.Doctor) }).ToArray();

    private static string[][] People(StatsExtraResult result) =>
        result.People.Select(p => new[] { p.Chart, Cell(p.Birth), Cell(p.Area) }).ToArray();

    private static string[][] Doctors(StatsExtraResult result) =>
        result.Doctors.Select(d => new[] { d.Code, Cell(d.Name) }).ToArray();

    private static string[][] Money(StatsExtraResult result) =>
        result.DoctorDays.Select(d => new[] { d.Day, d.Doctor, d.Amount.ToString(System.Globalization.CultureInfo.InvariantCulture) }).ToArray();

    /// <summary>그 SQL을 받은 부름들의 매개변수 값(이름 순서대로 글자로).</summary>
    private static string[] Windows(FakeDb db, string sql, params string[] names) =>
        db.Calls.Where(call => call.Sql == sql).Select(call => string.Join(" ", names.Select(name => (string?)call.Args[name]))).ToArray();

    private static void OneVisit(FakeDb db, params object?[] row) => db.Answer(StatsSql.VisitLinesSql, _ => new[] { row });

    // ---- AC-2701.1 접수 줄 ------------------------------------------------------------------------

    [Fact(DisplayName = "AC-2701.1 접수 줄은 접수마다 [차트번호|null, 진료일, 접수 시각 HHmm|null, 보험 이름|null, 진료의 코드|null]이고 글자는 앞뒤 공백만 뺀다(DB가 더 준 칸은 싣지 않음)")]
    public void VisitLineShape()
    {
        var result = Read(Db());

        Assert.Equal(new[]
        {
            new[] { StatsFake.Chart(1), "20260901", "0905", "가짜보험 가", "D001" },
            new[] { StatsFake.Chart(2), "20260902", "1430", "가짜보험 나", "D002" },
            new[] { "null", "20260903", "0830", "null", "null" },
        }, Visits(result));
        Assert.Null(result.Visits[2].Chart);
        Assert.DoesNotContain(result.Visits, v => v.Chart == Fake.Name || v.Doctor == Fake.Phone);
    }

    [Theory(DisplayName = "AC-2701.1 접수 시각은 OcmAcpDtm 9~12번째 글자이고 네 자리 숫자(0000~2359)가 아니면 null이다")]
    [InlineData("0000", "0000")]
    [InlineData("0905", "0905")]
    [InlineData("2359", "2359")]
    [InlineData("2400", null)]
    [InlineData("9999", null)]
    [InlineData("093", null)]
    [InlineData("09:5", null)]
    [InlineData("-123", null)]
    [InlineData("０９０５", null)]
    [InlineData(" 905", null)]
    [InlineData("", null)]
    [InlineData(null, null)]
    public void ReceiptTime(string? cell, string? expected)
    {
        var db = Db();
        OneVisit(db, StatsFake.Chart(1), "20260901", cell, "가짜보험 가", "D001");
        Assert.Equal(expected, Assert.Single(Read(db).Visits).Time);
    }

    [Fact(DisplayName = "AC-2701.1 차트번호·진료의 코드가 비었거나 공백뿐이면 null이고, 보험 이름이 비었거나 없어도 null이다")]
    public void BlankCellsAreNull()
    {
        var db = Db();
        db.Answer(StatsSql.VisitLinesSql, _ => new[]
        {
            new object?[] { "   ", "20260901", "0905", "  ", "   " },
            new object?[] { "", "20260902", "1000", "", "" },
        });
        var result = Read(db);

        Assert.Equal(new[]
        {
            new[] { "null", "20260901", "0905", "null", "null" },
            new[] { "null", "20260902", "1000", "null", "null" },
        }, Visits(result));
        // 차트번호 없는 접수는 사람 줄에 아무것도 더하지 않는다
        Assert.DoesNotContain(result.People, p => p.Chart.Trim() == "");
    }

    [Fact(DisplayName = "AC-2701.1 접수 줄은 지금 통계와 같은 기간·병원 매개변수(@from·@to Char(12), 끝은 다음 날 0시)로 한 번 읽는다")]
    public void VisitLineParameters()
    {
        var db = Db();
        Read(db, "2026-09-01", "2026-12-31");

        var call = Assert.Single(db.Calls, c => c.Sql == StatsSql.VisitLinesSql);
        Assert.Equal(new Dictionary<string, object?>
        {
            ["@from"] = "202609010000", ["@to"] = "202701010000", ["@hospital"] = Synthetic.Scope,
        }.OrderBy(p => p.Key), call.Args.OrderBy(p => p.Key));
        var people = Assert.Single(db.Calls, c => c.Sql == StatsSql.PeopleSql);
        Assert.Equal(call.Args.OrderBy(p => p.Key), people.Args.OrderBy(p => p.Key));
    }

    [Fact(DisplayName = "AC-2701.1 접수 줄이 700,000줄이면 다 싣는다(한도 안)")]
    public void VisitLinesUpToTheLimit()
    {
        var db = Db();
        db.Answer(StatsSql.VisitLinesSql, _ => StatsExtraFake.ManyLines(StatsRows.MaxRows));
        Assert.Equal(700_000, Read(db).Visits.Count);
    }

    [Fact(DisplayName = "AC-2701.1 접수 줄이 700,001줄이면 E-STATS-TOO-BIG이고 뒤 SQL을 돌리지 않는다")]
    public void TooManyVisitLines()
    {
        var db = Db();
        db.Answer(StatsSql.VisitLinesSql, _ => StatsExtraFake.ManyLines(StatsRows.MaxRows + 1));
        var error = Assert.Throws<BitException>(() => Read(db));
        Assert.Equal("E-STATS-TOO-BIG", error.Code);
        Assert.Equal("E-STATS-TOO-BIG", error.Message);
        Assert.Equal(new[] { StatsSql.VisitLinesSql }, db.Sqls);
    }

    [Theory(DisplayName = "AC-2701.1 기간 날짜가 틀리면 E-HELPER-BAD-MESSAGE이고 SQL을 돌리지 않는다")]
    [InlineData("2026-13-01", "2026-13-02")]
    [InlineData("2026-09-01", "9999-12-31")]
    public void BadDates(string from, string to)
    {
        var db = Db();
        var error = Assert.Throws<HelperException>(() => Read(db, from, to));
        Assert.Equal(ErrorCodes.BadMessage, error.Code);
        Assert.Empty(db.Calls);
    }

    // ---- AC-2701.2 보험 이름 ----------------------------------------------------------------------

    [Theory(DisplayName = "AC-2701.2 보험 이름은 SQL이 고른 InsCodNam의 앞뒤 빈칸을 뺀 글이고, 비었거나 없으면 null이다")]
    [InlineData("가짜보험 가", "가짜보험 가")]
    [InlineData("  가짜보험 차상위 1종  ", "가짜보험 차상위 1종")]
    [InlineData("   ", null)]
    [InlineData("", null)]
    [InlineData(null, null)]
    public void InsuranceName(string? cell, string? expected)
    {
        var db = Db();
        OneVisit(db, StatsFake.Chart(1), "20260901", "0905", cell, "D001");
        Assert.Equal(expected, Assert.Single(Read(db).Visits).Insurance);
    }

    [Theory(DisplayName = "AC-2701.2 보험 이름이 100자를 넘으면 100자까지 자르고(웹 검사 한도와 같다), 100자까지는 그대로다")]
    [InlineData(100, 100)]
    [InlineData(101, 100)]
    [InlineData(150, 100)]
    public void LongInsuranceName(int length, int expectedLength)
    {
        var name = new string('보', length);
        var db = Db();
        OneVisit(db, StatsFake.Chart(1), "20260901", "0905", name, "D001");
        Assert.Equal(name.Substring(0, expectedLength), Assert.Single(Read(db).Visits).Insurance);
    }

    // ---- AC-2701.3 사람 줄 ------------------------------------------------------------------------

    [Fact(DisplayName = "AC-2701.3 사람 줄은 환자마다 [차트번호, 생년월일|null, 주소 앞부분|null]이고 번지·DB가 더 준 칸(이름·전화)은 싣지 않는다")]
    public void PersonShape()
    {
        var result = Read(Db());

        Assert.Equal(new[]
        {
            new[] { StatsFake.Chart(1), "19800101", "가짜도 가짜시 가짜구 가짜동" },
            new[] { StatsFake.Chart(2), "null", "null" },
        }, People(result));
        Assert.DoesNotContain(result.People, p => (p.Area ?? "").Contains(StatsExtraFake.HouseNumber));
        Assert.DoesNotContain(result.People, p => p.Chart == Fake.Name || p.Area == Fake.Name || p.Area == Fake.Phone);
    }

    [Theory(DisplayName = "AC-2701.3 생년월일은 PbsBirDte가 있는 날짜 8자리일 때만이고 아니면 null이다")]
    [InlineData("19800101", "19800101")]
    [InlineData("20240229", "20240229")]
    [InlineData(" 19800101 ", "19800101")]
    [InlineData("20230229", null)]
    [InlineData("19801301", null)]
    [InlineData("1980010", null)]
    [InlineData("198001011", null)]
    [InlineData("1980-01-01", null)]
    [InlineData("00000000", null)]
    [InlineData("00990101", null)] // 웹(dates.ts isYmd)은 0~99년을 날짜로 보지 않는다
    [InlineData("１９８００１０１", null)]
    [InlineData("        ", null)]
    [InlineData("", null)]
    [InlineData(null, null)]
    public void BirthDate(string? cell, string? expected)
    {
        var db = Db();
        db.Answer(StatsSql.PeopleSql, _ => new[] { new object?[] { StatsFake.Chart(1), cell, null }, new object?[] { StatsFake.Chart(2), null, null } });
        Assert.Equal(expected, Read(db).People[0].Birth);
    }

    private static readonly string Long90 = new string('가', 90);
    private static readonly string Word39A = new string('나', 39);
    private static readonly string Word39B = new string('다', 39);

    public static IEnumerable<object?[]> Addresses() => new[]
    {
        new object?[] { "가짜도 가짜시 가짜구 가짜동 12-3 가짜빌라 101호", "가짜도 가짜시 가짜구 가짜동" },
        new object?[] { "가짜도 가짜시 가짜구 가짜동 가짜마을 가짜아파트 101동", "가짜도 가짜시 가짜구 가짜동 가짜마을" },
        new object?[] { "가짜시 가짜구 가짜로 45", "가짜시 가짜구 가짜로" },
        new object?[] { "  가짜시\t가짜구   가짜로  ", "가짜시 가짜구 가짜로" },
        new object?[] { "가짜시　가짜구 가짜동", "가짜시 가짜구 가짜동" },
        new object?[] { "가짜시 가짜구 가짜로 ４５", "가짜시 가짜구 가짜로" },
        new object?[] { "가짜시 가짜구 (가짜동)", "가짜시 가짜구 (가짜동)" },
        new object?[] { "12 가짜로", null },
        new object?[] { Long90, new string('가', 80) },
        new object?[] { Word39A + " " + Word39B + " 라", Word39A + " " + Word39B }, // 80자에서 자른 끝 빈칸은 뺀다
        new object?[] { "   ", null },
        new object?[] { "", null },
        new object?[] { null, null },
    };

    [Theory(DisplayName = "AC-2701.3 주소 앞부분은 빈칸으로 나눈 앞 낱말 다섯 개까지, 숫자로 시작하는 낱말 앞에서 멈추고, 80자를 넘으면 자르며, 남는 것이 없으면 null이다")]
    [MemberData(nameof(Addresses))]
    public void AddressHead(string? address, string? expected)
    {
        var head = StatsExtra.AddressHead(address);
        Assert.Equal(expected, head);
        Assert.True(head == null || head.Length <= 80);
    }

    [Fact(DisplayName = "AC-2701.3 사람 줄의 주소 칸은 AddressHead로 줄인 값이다")]
    public void PersonAreaUsesAddressHead()
    {
        var db = Db();
        db.Answer(StatsSql.PeopleSql, _ => new[]
        {
            new object?[] { StatsFake.Chart(1), "19800101", "  가짜시   가짜구 가짜로 45 가짜동 101호 " },
            new object?[] { StatsFake.Chart(2), "19900101", "45 가짜로" },
        });
        Assert.Equal(new[] { "가짜시 가짜구 가짜로", "null" }, Read(db).People.Select(p => Cell(p.Area)).ToArray());
    }

    [Fact(DisplayName = "AC-2701.3 같은 차트번호(앞뒤 공백 무시) 사람 줄은 첫 줄만, 공백뿐인 차트번호 줄은 빼고, 접수 줄에만 있는 환자는 [차트번호, null, null]로 더한다")]
    public void PeopleAreOnePerChart()
    {
        var db = Db();
        db.Answer(StatsSql.VisitLinesSql, _ => new[]
        {
            new object?[] { StatsFake.Chart(1), "20260901", "0905", "가짜보험 가", "D001" },
            new object?[] { StatsFake.Chart(3), "20260902", "0905", "가짜보험 가", "D001" }, // 사람 줄을 읽기 전에 접수가 바뀐 환자
            new object?[] { StatsFake.Chart(3), "20260903", "0905", "가짜보험 가", "D001" },
        });
        db.Answer(StatsSql.PeopleSql, _ => new[]
        {
            new object?[] { StatsFake.Chart(1), "19800101", "가짜시 가짜구" },
            new object?[] { StatsFake.Chart(1) + " ", "19700101", "가짜시 다른구" },
            new object?[] { "  ", "19600101", "가짜시 빈구" },
            new object?[] { StatsFake.Chart(2), null, "가짜시 가짜구" }, // 접수 줄에 없는 환자도 그대로 둔다
        });

        Assert.Equal(new[]
        {
            new[] { StatsFake.Chart(1), "19800101", "가짜시 가짜구" },
            new[] { StatsFake.Chart(2), "null", "가짜시 가짜구" },
            new[] { StatsFake.Chart(3), "null", "null" },
        }, People(Read(db)));
    }

    [Fact(DisplayName = "AC-2701.3 사람 줄이 700,001줄이면 E-STATS-TOO-BIG이다")]
    public void TooManyPeople()
    {
        var db = Db();
        var row = new object?[] { StatsFake.Chart(1), "19800101", "가짜시" };
        db.Answer(StatsSql.PeopleSql, _ => Enumerable.Repeat(row, StatsRows.MaxRows + 1));
        Assert.Equal("E-STATS-TOO-BIG", Assert.Throws<BitException>(() => Read(db)).Code);
        Assert.Equal(new[] { StatsSql.VisitLinesSql, StatsSql.PeopleSql }, db.Sqls);
    }

    // ---- AC-2701.4 원장님 이름 --------------------------------------------------------------------

    [Fact(DisplayName = "AC-2701.4 원장님 줄은 접수 줄·날·원장님 금액에 나온 진료의 코드마다 [코드, 이름|null](코드 차례)이고 이름은 UidExpDte가 가장 늦은 줄의 UidNam(앞뒤 빈칸 뺌, 40자까지)이다")]
    public void DoctorNames()
    {
        var db = Db();
        db.Answer(StatsSql.VisitLinesSql, _ => new[]
        {
            new object?[] { StatsFake.Chart(1), "20260901", "0905", "가짜보험 가", "D002" },
            new object?[] { StatsFake.Chart(1), "20260902", "0905", "가짜보험 가", "D001" },
            new object?[] { StatsFake.Chart(1), "20260903", "0905", "가짜보험 가", "D004" },
            new object?[] { StatsFake.Chart(1), "20260904", "0905", "가짜보험 가", null },
        });
        db.Answer(StatsSql.DoctorMoneyNormalSql, _ => new[] { new object?[] { "20260901", "D003", 1000m } }); // 접수 없이 매출만 있는 원장님
        db.Answer(StatsSql.DoctorMoneyReceivableSql, _ => StatsExtraFake.None());
        // SQL은 코드·UidExpDte 차례로 준다: 코드마다 마지막 줄이 가장 늦은 줄
        db.Answer(StatsSql.DoctorNamesSql, _ => new[]
        {
            new object?[] { "D001", "가짜원장 옛이름", "20201231" },
            new object?[] { "D001", "  가짜원장 가  ", "99991231" },
            new object?[] { "D002", new string('나', 41), "99991231" },
            new object?[] { "D004", "가짜원장 라", "20201231" },
            new object?[] { "D004", "   ", "99991231" },  // 가장 늦은 줄의 이름이 비었다
            new object?[] { "D999", "가짜원장 안 부른 코드", "99991231" },
        });

        Assert.Equal(new[]
        {
            new[] { "D001", "가짜원장 가" },
            new[] { "D002", new string('나', 40) },
            new[] { "D003", "null" },   // UidMst에 없음
            new[] { "D004", "null" },
        }, Doctors(Read(db)));
    }

    [Fact(DisplayName = "AC-2701.4 원장님 이름 SQL은 코드 50자리(@d0~@d49)를 다 채워 부르고(빈 자리는 그 묶음의 첫 코드) 150초 제한이다")]
    public void DoctorNameSlots()
    {
        var db = Db();
        Read(db);

        var call = Assert.Single(db.Calls, c => c.Sql == StatsSql.DoctorNamesSql);
        Assert.Equal(50, StatsSql.DoctorCodeSlots);
        Assert.Equal(50, call.Args.Count);
        Assert.Equal("D001", call.Args["@d0"]);
        Assert.Equal("D002", call.Args["@d1"]);
        for (var i = 2; i < 50; i++) Assert.Equal("D001", call.Args["@d" + i]);
        Assert.Equal(TimeSpan.FromSeconds(150), call.Timeout);
    }

    [Fact(DisplayName = "AC-2701.4 진료의 코드가 50개를 넘으면 50개씩 나눠 부르고, 코드가 하나도 없으면 이름 SQL을 부르지 않는다")]
    public void DoctorNameBatches()
    {
        var db = Db();
        var codes = Enumerable.Range(0, 51).Select(i => "C" + i.ToString("D3", System.Globalization.CultureInfo.InvariantCulture)).ToArray();
        db.Answer(StatsSql.VisitLinesSql, _ => codes.Select(code => new object?[] { StatsFake.Chart(1), "20260901", "0905", null, code }));
        db.Answer(StatsSql.DoctorMoneyNormalSql, _ => StatsExtraFake.None());
        db.Answer(StatsSql.DoctorMoneyReceivableSql, _ => StatsExtraFake.None());
        db.Answer(StatsSql.DoctorNamesSql, args => new[] { new object?[] { (string?)args["@d0"], "가짜원장", "99991231" } });
        var result = Read(db);

        var calls = db.Calls.Where(c => c.Sql == StatsSql.DoctorNamesSql).ToArray();
        Assert.Equal(2, calls.Length);
        Assert.Equal(codes.Take(50), Enumerable.Range(0, 50).Select(i => (string?)calls[0].Args["@d" + i]));
        Assert.Equal(Enumerable.Repeat("C050", 50), Enumerable.Range(0, 50).Select(i => (string?)calls[1].Args["@d" + i]));
        Assert.Equal(codes, result.Doctors.Select(d => d.Code));
        Assert.Equal(new[] { "C000", "C050" }, result.Doctors.Where(d => d.Name != null).Select(d => d.Code));

        var none = Db();
        none.Answer(StatsSql.VisitLinesSql, _ => new[] { new object?[] { StatsFake.Chart(1), "20260901", "0905", null, null } });
        none.Answer(StatsSql.DoctorMoneyNormalSql, _ => StatsExtraFake.None());
        none.Answer(StatsSql.DoctorMoneyReceivableSql, _ => StatsExtraFake.None());
        Assert.Empty(Read(none).Doctors);
        Assert.DoesNotContain(StatsSql.DoctorNamesSql, none.Sqls);
    }

    // ---- AC-2701.5 날·원장님 금액 ------------------------------------------------------------------

    public static IEnumerable<object[]> MonthWindows() => new[]
    {
        new object[] { "2026-09-15", "2026-11-10", new[] { "20260915 20261001", "20261001 20261101", "20261101 20261111" } },
        new object[] { "2026-12-20", "2027-01-05", new[] { "20261220 20270101", "20270101 20270106" } },
        new object[] { "2024-02-10", "2024-03-01", new[] { "20240210 20240301", "20240301 20240302" } },
        new object[] { "2026-09-30", "2026-09-30", new[] { "20260930 20261001" } },
    };

    [Theory(DisplayName = "AC-2701.5 날·원장님 금액은 불러온 기간을 달로 나눠(첫 달은 시작일부터, 끝 달은 끝 날까지) 달마다 정상수납 → 미수입금 차례로 @day·@nextDay·@hospital을 넣어 읽는다")]
    [MemberData(nameof(MonthWindows))]
    public void MoneyByMonth(string from, string to, string[] windows)
    {
        var db = Db();
        Read(db, from, to);

        Assert.Equal(windows, Windows(db, StatsSql.DoctorMoneyNormalSql, "@day", "@nextDay"));
        Assert.Equal(windows, Windows(db, StatsSql.DoctorMoneyReceivableSql, "@day", "@nextDay"));
        var money = db.Calls.Where(c => c.Sql == StatsSql.DoctorMoneyNormalSql || c.Sql == StatsSql.DoctorMoneyReceivableSql).ToArray();
        Assert.Equal(Enumerable.Range(0, windows.Length).SelectMany(_ => new[] { StatsSql.DoctorMoneyNormalSql, StatsSql.DoctorMoneyReceivableSql }), money.Select(c => c.Sql));
        Assert.All(money, call =>
        {
            Assert.Equal(3, call.Args.Count);
            Assert.Equal(Synthetic.Scope, call.Args["@hospital"]);
            Assert.Equal(TimeSpan.FromSeconds(150), call.Timeout);
        });
    }

    [Fact(DisplayName = "AC-2701.5 같은 (수납일, 진료의)는 정상수납과 미수입금을 더한 뒤 원 미만을 버리고(반올림하지 않음) 0원 줄은 싣지 않으며 수납일·진료의 차례다")]
    public void MoneyIsSummedAndTruncated()
    {
        var db = Db();
        db.Answer(StatsSql.DoctorMoneyNormalSql, _ => new[]
        {
            new object?[] { "20260902", "D001", -300.9m },   // 환불이 더 큰 날: 0 쪽으로 버린다
            new object?[] { "20260901", "D001 ", 1000.7m },
            new object?[] { "20260901", "D002", 0.4m },
            new object?[] { "20260903", "D002", null },      // DB NULL은 0
            new object?[] { "20260904", "D001", 25000L },
        });
        db.Answer(StatsSql.DoctorMoneyReceivableSql, _ => new[]
        {
            new object?[] { "20260901", "D001", 0.6m },
            new object?[] { "20260904", "D001", -25000m },  // 더해서 0원
        });
        var result = Read(db);

        Assert.Equal(new[]
        {
            new[] { "20260901", "D001", "1001" },
            new[] { "20260902", "D001", "-300" },
        }, Money(result));
        Assert.All(result.DoctorDays, day => Assert.IsType<long>(day.Amount));
        // 0원 줄의 진료의(D002)도 접수 줄에 있으니 원장님 줄에는 있다
        Assert.Equal(new[] { "D001", "D002" }, result.Doctors.Select(d => d.Code));
    }

    [Fact(DisplayName = "AC-2701.5 수납 진료의 코드가 비었거나 없는 금액 줄은 원장님 줄이 없어 싣지 않는다")]
    public void MoneyWithoutDoctorIsSkipped()
    {
        var db = Db();
        db.Answer(StatsSql.DoctorMoneyNormalSql, _ => new[]
        {
            new object?[] { "20260901", "   ", 5000m },
            new object?[] { "20260901", null, 7000m },
            new object?[] { "20260901", "D001", 3000m },
        });
        db.Answer(StatsSql.DoctorMoneyReceivableSql, _ => StatsExtraFake.None());

        Assert.Equal(new[] { new[] { "20260901", "D001", "3000" } }, Money(Read(db)));
    }

    [Fact(DisplayName = "AC-2701.5 기본 가짜 자료: 달마다 그 달 첫 수납일의 D001·D002 금액이 각각 한 줄이다")]
    public void MoneyFromDefaultFake()
    {
        Assert.Equal(new[]
        {
            new[] { "20260915", "D001", "50000" },
            new[] { "20260915", "D002", "1000" },
            new[] { "20261001", "D001", "50000" },
            new[] { "20261001", "D002", "1000" },
        }, Money(Read(Db(), "2026-09-15", "2026-10-20")));
    }

    public static IEnumerable<object[]> MalformedValues() => new[]
    {
        new object[] { StatsSql.DoctorMoneyNormalSql, new object?[] { "20260901", "D001", "x" } },
        new object[] { StatsSql.DoctorMoneyNormalSql, new object?[] { "20260901", "D001" } },
        new object[] { StatsSql.DoctorMoneyNormalSql, new object?[] { "20260901", new string('D', 41), 1000m } },
        new object[] { StatsSql.DoctorMoneyNormalSql, new object?[] { null, "D001", 1000m } },
        new object[] { StatsSql.DoctorMoneyReceivableSql, new object?[] { "20260901", "D001", 100000000000000000000m } }, // long에 안 들어감
        new object[] { StatsSql.VisitLinesSql, new object?[] { StatsFake.Chart(1), "20260901", "0905", "가짜보험 가" } },
        new object[] { StatsSql.VisitLinesSql, new object?[] { StatsFake.Chart(1), "20260901", "0905", "가짜보험 가", new string('D', 41) } },
        new object[] { StatsSql.PeopleSql, new object?[] { StatsFake.Chart(1), "19800101" } },
        new object[] { StatsSql.DoctorNamesSql, new object?[] { "D001" } },
    };

    [Theory(DisplayName = "AC-2701.5 값 모양이 틀리면(숫자가 아님·칸이 모자람·41자 진료의 코드·없는 수납일) 도우미를 멈추지 않고 번호뿐인 E-BIT-READ-FAILED다")]
    [MemberData(nameof(MalformedValues))]
    public void Malformed(string sql, object?[] row)
    {
        var db = Db();
        db.Answer(sql, _ => new[] { row });
        var error = Assert.Throws<BitException>(() => Read(db));
        Assert.Equal("E-BIT-READ-FAILED", error.Code);
        Assert.Equal("E-BIT-READ-FAILED", error.Message);
    }

    // ---- AC-6106.1 환자·날 금액(spec stats-insights) ------------------------------------------------

    [Theory(DisplayName = "AC-6106.1 환자·날 금액은 원장님별 금액과 같은 달 나누기로(첫 달은 시작일부터, 끝 달은 끝 날까지) 원장님 이름을 읽은 뒤 달마다 정상수납 → 미수입금 차례로 @day·@nextDay·@hospital을 넣어 150초 제한으로 읽는다")]
    [MemberData(nameof(MonthWindows))]
    public void PaysByMonth(string from, string to, string[] windows)
    {
        var db = Db();
        Read(db, from, to);

        Assert.Equal(windows, Windows(db, StatsPayFake.NormalSql, "@day", "@nextDay"));
        Assert.Equal(windows, Windows(db, StatsPayFake.ReceivableSql, "@day", "@nextDay"));
        var sqls = db.Sqls.ToList();
        // 그 뒤는 처방 양 줄 한 번(spec room-rx AC-9902.1), 그다음 성별 줄·상병 줄·달마다 비급여 둘(spec stats-board AC-10018.2), 맨 끝 머문 시간 줄 한 번(spec new-stay AC-10901.1)
        Assert.Equal(
            Enumerable.Range(0, windows.Length).SelectMany(_ => new[] { StatsPayFake.NormalSql, StatsPayFake.ReceivableSql }).Append(StatsDoseFake.Sql)
                .Append(StatsBoardFake.SexSql).Append(StatsBoardFake.DxSql)
                .Concat(Enumerable.Range(0, windows.Length).SelectMany(_ => new[] { StatsBoardFake.NonPayNormalSql, StatsBoardFake.NonPayReceivableSql }))
                .Append(StatsStayFake.Sql),
            sqls.Skip(sqls.LastIndexOf(StatsSql.DoctorNamesSql) + 1));
        var pays = db.Calls.Where(c => c.Sql == StatsPayFake.NormalSql || c.Sql == StatsPayFake.ReceivableSql).ToArray();
        Assert.All(pays, call =>
        {
            Assert.Equal(3, call.Args.Count);
            Assert.Equal(Synthetic.Scope, call.Args["@hospital"]);
            Assert.Equal(TimeSpan.FromSeconds(150), call.Timeout);
            ReadOnlyGuard.Require(call.Sql, call.Args);
        });
    }

    [Fact(DisplayName = "AC-6106.1 진료의 코드가 하나도 없어 원장님 이름을 읽지 않아도 환자·날 금액은 달마다 금액 둘 뒤에 읽는다")]
    public void PaysWithoutDoctorNames()
    {
        var db = Db();
        db.Answer(StatsSql.VisitLinesSql, _ => new[] { new object?[] { StatsFake.Chart(1), "20260901", "0905", null, null } });
        db.Answer(StatsSql.DoctorMoneyNormalSql, _ => StatsExtraFake.None());
        db.Answer(StatsSql.DoctorMoneyReceivableSql, _ => StatsExtraFake.None());
        Read(db);

        Assert.Equal(new[]
        {
            StatsSql.VisitLinesSql, StatsSql.PeopleSql, StatsSql.DoctorMoneyNormalSql, StatsSql.DoctorMoneyReceivableSql, StatsPayFake.NormalSql, StatsPayFake.ReceivableSql,
            StatsDoseFake.Sql, StatsBoardFake.SexSql, StatsBoardFake.DxSql, StatsBoardFake.NonPayNormalSql, StatsBoardFake.NonPayReceivableSql,
            StatsStayFake.Sql,
        }, db.Sqls);
    }

    public static IEnumerable<object[]> MalformedPays() => new[]
    {
        new object[] { StatsPayFake.NormalSql, new object?[] { StatsFake.Chart(1), "20260901", "x" } },
        new object[] { StatsPayFake.NormalSql, new object?[] { StatsFake.Chart(1), "20260901" } },
        new object[] { StatsPayFake.NormalSql, new object?[] { StatsFake.Chart(1), null, 1000m } },
        new object[] { StatsPayFake.ReceivableSql, new object?[] { StatsFake.Chart(1), "20260901", 100000000000000000000m } }, // long에 안 들어감
    };

    [Theory(DisplayName = "AC-6106.1 환자·날 금액 값 모양이 틀리면(숫자가 아님·칸이 모자람·없는 수납일·long에 안 들어감) 도우미를 멈추지 않고 번호뿐인 E-BIT-READ-FAILED다")]
    [MemberData(nameof(MalformedPays))]
    public void MalformedPay(string sql, object?[] row)
    {
        var db = Db();
        db.Answer(sql, _ => new[] { row });
        var error = Assert.Throws<BitException>(() => Read(db));
        Assert.Equal("E-BIT-READ-FAILED", error.Code);
        Assert.Equal("E-BIT-READ-FAILED", error.Message);
    }

    // ---- AC-6106.6 환자·날 금액 줄 수 상한(spec stats-insights, 2026-11-18 검토 고침) -------------------

    [Fact(DisplayName = "AC-6106.6 환자·날 금액 줄이 다른 줄과 같은 상한(StatsRows.MaxRows 700,000줄)이면 다 싣는다(한도 안)")]
    public void PaysUpToTheLimit()
    {
        var db = Db();
        db.Answer(StatsPayFake.NormalSql, args => StatsExtraFake.ManyPays(StatsRows.MaxRows, (string?)args["@day"]));
        db.Answer(StatsPayFake.ReceivableSql, _ => StatsExtraFake.None());
        Assert.Equal(700_000, Read(db).Pays.Count);
    }

    [Fact(DisplayName = "AC-6106.6 정상수납·미수입금을 묶은 환자·날 금액 줄이 700,001줄이면 다른 줄과 같은 E-STATS-TOO-BIG(번호뿐)이다")]
    public void TooManyPays()
    {
        var db = Db();
        // 정상수납 700,000줄 + 미수입금 기본 가짜 자료(다른 차트번호 한 줄) = 묶은 줄 700,001줄
        db.Answer(StatsPayFake.NormalSql, args => StatsExtraFake.ManyPays(StatsRows.MaxRows, (string?)args["@day"]));
        var error = Assert.Throws<BitException>(() => Read(db));
        Assert.Equal("E-STATS-TOO-BIG", error.Code);
        Assert.Equal("E-STATS-TOO-BIG", error.Message);
        Assert.Equal(StatsErrors.TooBig, error.Code);
    }

    [Fact(DisplayName = "AC-6106.6 0원이라 싣지 않는 환자·날 금액 줄은 상한에 세지 않는다")]
    public void ZeroPaysDoNotCount()
    {
        var db = Db();
        db.Answer(StatsPayFake.NormalSql, args => StatsExtraFake.ManyPays(StatsRows.MaxRows, (string?)args["@day"]));
        // 미수입금이 기본 차트 2의 2,000원을 지우는(−2,000원) 줄 → 그 환자·날은 0원이라 싣지 않는다
        db.Answer(StatsPayFake.ReceivableSql, args => new[]
        {
            new object?[] { StatsFake.Chart(2), (string?)args["@day"], 2000m },
            new object?[] { StatsFake.Chart(2), (string?)args["@day"], -2000m },
        });
        Assert.Equal(700_000, Read(db).Pays.Count);
    }

    // ---- AC-9902.1 처방 양 줄(spec room-rx) -----------------------------------------------------------

    [Fact(DisplayName = "AC-9902.1 AC-10018.2 처방 양 줄은 지금 통계 진료 줄과 같은 기간·병원 매개변수(@from·@to Char(12), 끝은 다음 날 0시)로 환자·날 금액 뒤 한 번(그 뒤는 v7 새 읽기), 관문을 지나 150초 제한으로 읽는다")]
    public void DoseParameters()
    {
        var db = Db();
        Read(db, "2026-09-01", "2026-12-31");

        var call = Assert.Single(db.Calls, c => c.Sql == StatsDoseFake.Sql);
        Assert.Equal(new Dictionary<string, object?>
        {
            ["@from"] = "202609010000", ["@to"] = "202701010000", ["@hospital"] = Synthetic.Scope,
        }.OrderBy(p => p.Key), call.Args.OrderBy(p => p.Key));
        Assert.Equal(TimeSpan.FromSeconds(150), call.Timeout);
        var sqls = db.Sqls.ToList();
        Assert.Equal(StatsPayFake.ReceivableSql, sqls[sqls.IndexOf(StatsDoseFake.Sql) - 1]);
        Assert.Equal(StatsBoardFake.SexSql, sqls[sqls.IndexOf(StatsDoseFake.Sql) + 1]);
        ReadOnlyGuard.Require(call.Sql, call.Args);
        Assert.True(Sql.IsAllowed(call.Sql));
    }

    [Fact(DisplayName = "AC-9902.1 처방 양 줄이 700,000줄이면 다 읽고(한도 안) 700,001줄이면 다른 줄과 같은 E-STATS-TOO-BIG(번호뿐)이다")]
    public void DoseRowLimit()
    {
        var fits = Db();
        fits.Answer(StatsDoseFake.Sql, _ => StatsDoseFake.Many(StatsRows.MaxRows));
        Read(fits);

        var db = Db();
        db.Answer(StatsDoseFake.Sql, _ => StatsDoseFake.Many(StatsRows.MaxRows + 1));
        var error = Assert.Throws<BitException>(() => Read(db));
        Assert.Equal("E-STATS-TOO-BIG", error.Code);
        Assert.Equal("E-STATS-TOO-BIG", error.Message);
    }

    public static IEnumerable<object[]> MalformedDoses() => new[]
    {
        new object[] { new object?[] { StatsFake.Chart(1), "20260901", "MM042", "x" } },          // 숫자가 아님
        new object[] { new object?[] { StatsFake.Chart(1), "20260901", "MM042" } },               // 칸 모자람
        new object[] { new object?[] { StatsFake.Chart(1), null, "MM042", 1m } },                 // 진료일 없음
        new object[] { new object?[] { StatsFake.Chart(1), "20260901", "MM042", double.MaxValue } }, // decimal에 안 들어감
        new object[] { new object?[] { StatsFake.Chart(1), "20260901", "MM042", double.NaN } },
    };

    [Theory(DisplayName = "AC-9902.1 처방 양 줄 값 모양이 틀리면(숫자가 아님·칸이 모자람·진료일 없음·decimal에 안 들어감) 도우미를 멈추지 않고 번호뿐인 E-BIT-READ-FAILED다")]
    [MemberData(nameof(MalformedDoses))]
    public void MalformedDose(object?[] row)
    {
        var db = Db();
        db.Answer(StatsDoseFake.Sql, _ => new[] { row });
        var error = Assert.Throws<BitException>(() => Read(db));
        Assert.Equal("E-BIT-READ-FAILED", error.Code);
        Assert.Equal("E-BIT-READ-FAILED", error.Message);
    }

    // ---- AC-10018.2 성별 줄·상병 줄·비급여 줄(spec stats-board, 도우미 0.18.0) -------------------------------

    private static string[][] Sexes(StatsExtraResult result) => result.Sexes.Select(s => new[] { s.Chart, Cell(s.Sex) }).ToArray();

    private static string[][] Dx(StatsExtraResult result) =>
        result.Dx.Select(d => new[] { d.Chart, d.Day, d.Code, d.Main ? "1" : "0" }).ToArray();

    private static string[][] NonPays(StatsExtraResult result) =>
        result.NonPays.Select(p => new[] { p.Chart, p.Day, p.Amount.ToString(System.Globalization.CultureInfo.InvariantCulture) }).ToArray();

    [Fact(DisplayName = "AC-10018.2 성별 줄은 기간 환자마다 [차트번호, 'M'|'F'|null]이고 차트번호·성별은 앞뒤 빈칸만 빼며 DB가 더 준 칸(이름·전화)은 싣지 않는다")]
    public void SexLineShape()
    {
        var result = Read(Db());

        Assert.Equal(StatsBoardFake.SexTable, Sexes(result));
        Assert.DoesNotContain(result.Sexes, s => s.Chart == Fake.Name || s.Sex == Fake.Phone);
    }

    [Theory(DisplayName = "AC-10018.2 성별은 캘린더 찾기와 같은 규칙: 앞뒤 빈칸을 뺀 PbsSexTyp가 'M'·'F'일 때만 그 글자, 아니면 null이다")]
    [InlineData("M", "M")]
    [InlineData("F", "F")]
    [InlineData(" M ", "M")]
    [InlineData("m", null)]
    [InlineData("f", null)]
    [InlineData("X", null)]
    [InlineData("MF", null)]
    [InlineData("1", null)]
    [InlineData("", null)]
    [InlineData("  ", null)]
    [InlineData(null, null)]
    public void SexRule(string? cell, string? expected)
    {
        var db = Db();
        db.Answer(StatsBoardFake.SexSql, _ => new[] { new object?[] { StatsFake.Chart(1), cell } });
        Assert.Equal(expected, Assert.Single(Read(db).Sexes).Sex);
    }

    [Fact(DisplayName = "AC-10018.2 같은 차트번호(앞뒤 공백 무시) 성별 줄은 첫 줄만, 공백뿐이거나 없는 차트번호 줄은 빼고, 차트번호 차례로 싣는다")]
    public void SexLinesAreUniqueAndSorted()
    {
        var db = Db();
        db.Answer(StatsBoardFake.SexSql, _ => new[]
        {
            new object?[] { StatsFake.Chart(3), "F" },
            new object?[] { StatsFake.Chart(1), "M" },
            new object?[] { " " + StatsFake.Chart(1), "F" },
            new object?[] { "   ", "M" },
            new object?[] { null, "F" },
            new object?[] { StatsFake.Chart(2), null },
        });

        Assert.Equal(new[]
        {
            new[] { StatsFake.Chart(1), "M" },
            new[] { StatsFake.Chart(2), "null" },
            new[] { StatsFake.Chart(3), "F" },
        }, Sexes(Read(db)));
    }

    [Fact(DisplayName = "AC-10018.2 상병 줄은 내원마다 [차트번호, 진료일, 상병 코드(대문자·점 없음), 주상병 여부]이고 차트번호·진료일·코드 차례다(DB가 더 준 칸은 싣지 않음)")]
    public void DxLineShape()
    {
        var result = Read(Db());

        Assert.Equal(StatsBoardFake.DxTable, Dx(result));
        Assert.DoesNotContain(result.Dx, d => d.Code == Fake.Name || d.Code == Fake.Phone);
    }

    [Fact(DisplayName = "AC-10018.2 상병 코드는 C#이 앞뒤 빈칸·점을 빼고 대문자로 바꾸며(SQL에 글자 바꾸기를 더하지 않음) 점만 다른 같은 환자·날 코드는 한 줄로 합치고 주상병이 하나라도 있으면 1이다")]
    public void DxCodesAreFoldedInMemory()
    {
        var db = Db();
        db.Answer(StatsBoardFake.DxSql, _ => new[]
        {
            new object?[] { StatsFake.Chart(1), "20260901", "M17.1", 0 },
            new object?[] { StatsFake.Chart(1), "20260901", "M171", 1 },          // 점만 다름 → 한 줄, 주상병 1
            new object?[] { StatsFake.Chart(1), "20260901", " m54.5 ", 0 },       // 소문자·빈칸
            new object?[] { StatsFake.Chart(1), "20260902", "M17.1", 0 },         // 다른 날은 따로
            new object?[] { StatsFake.Chart(2) + " ", "20260901", "M75.1", 1L },  // long도 읽는다
            new object?[] { StatsFake.Chart(2), "20260901", "M75.1", 0 },         // 앞뒤 공백만 다른 차트번호 = 같은 환자
        });

        Assert.Equal(new[]
        {
            new[] { StatsFake.Chart(1), "20260901", "M171", "1" },
            new[] { StatsFake.Chart(1), "20260901", "M545", "0" },
            new[] { StatsFake.Chart(1), "20260902", "M171", "0" },
            new[] { StatsFake.Chart(2), "20260901", "M751", "1" },
        }, Dx(Read(db)));
        Assert.DoesNotContain("REPLACE", StatsBoardFake.DxSql, StringComparison.OrdinalIgnoreCase);
    }

    [Fact(DisplayName = "AC-10018.2 차트번호가 비었거나 없는 상병 줄, 점을 뺀 코드가 비었거나 40자를 넘는 상병 줄은 싣지 않는다")]
    public void DxWithoutChartOrUsableCodeAreSkipped()
    {
        var db = Db();
        db.Answer(StatsBoardFake.DxSql, _ => new[]
        {
            new object?[] { "   ", "20260901", "M171", 1 },
            new object?[] { null, "20260901", "M171", 1 },
            new object?[] { StatsFake.Chart(1), "20260901", null, 1 },
            new object?[] { StatsFake.Chart(1), "20260901", " . ", 1 },
            new object?[] { StatsFake.Chart(1), "20260901", new string('C', 41), 1 },
            new object?[] { StatsFake.Chart(1), "20260901", new string('C', 40) + ".", 0 },
        });

        Assert.Equal(new[] { new[] { StatsFake.Chart(1), "20260901", new string('C', 40), "0" } }, Dx(Read(db)));
    }

    [Fact(DisplayName = "AC-10018.2 비급여 줄은 환자·날 금액과 같은 달 나누기로 달마다 정상수납 → 미수입금을 읽어 같은 (차트번호, 수납일)을 더한 뒤 원 미만을 버리고 0원 줄은 빼며 음수는 그대로다")]
    public void NonPaysAreSummedLikePays()
    {
        var db = Db();
        db.Answer(StatsBoardFake.NonPayNormalSql, _ => new[]
        {
            new object?[] { StatsFake.Chart(2), "20260905", -300.9m },
            new object?[] { StatsFake.Chart(1) + " ", "20260901", 1000.7m },
            new object?[] { StatsFake.Chart(1), "20260902", 0.4m },
            new object?[] { StatsFake.Chart(3), "20260903", null },
            new object?[] { "  ", "20260903", 7000m },
        });
        db.Answer(StatsBoardFake.NonPayReceivableSql, _ => new[]
        {
            new object?[] { " " + StatsFake.Chart(1), "20260901", 0.6m },
            new object?[] { StatsFake.Chart(2), "20260906", -0.5m },
        });

        Assert.Equal(new[]
        {
            new[] { StatsFake.Chart(1), "20260901", "1001" },
            new[] { StatsFake.Chart(2), "20260905", "-300" },
        }, NonPays(Read(db)));
    }

    [Fact(DisplayName = "AC-10018.2 기본 가짜 비급여: 정상수납 차트 1·미수입금 차트 2가 달마다 그 달 첫 수납일에 한 줄씩이다")]
    public void DefaultNonPays()
    {
        Assert.Equal(new[]
        {
            new[] { StatsFake.Chart(1), "20260901", "12000" },
            new[] { StatsFake.Chart(2), "20260901", "500" },
        }, NonPays(Read(Db())));
    }

    [Theory(DisplayName = "AC-10018.2 비급여 줄은 환자·날 금액과 같은 달 나누기·매개변수(@day·@nextDay·@hospital)·150초로 처방 양 줄 뒤에 읽는다")]
    [InlineData("2026-09-01", "2026-09-30", new[] { "20260901 20261001" })]
    [InlineData("2026-09-15", "2026-11-10", new[] { "20260915 20261001", "20261001 20261101", "20261101 20261111" })]
    public void NonPayWindows(string from, string to, string[] windows)
    {
        var db = Db();
        Read(db, from, to);

        Assert.Equal(windows, Windows(db, StatsBoardFake.NonPayNormalSql, "@day", "@nextDay"));
        Assert.Equal(windows, Windows(db, StatsBoardFake.NonPayReceivableSql, "@day", "@nextDay"));
        Assert.All(db.Calls.Where(c => c.Sql == StatsBoardFake.NonPayNormalSql || c.Sql == StatsBoardFake.NonPayReceivableSql), call =>
        {
            Assert.Equal(Synthetic.Scope, call.Args["@hospital"]);
            Assert.Equal(3, call.Args.Count);
            Assert.Equal(TimeSpan.FromSeconds(150), call.Timeout);
        });
        var doses = db.Sqls.ToList().IndexOf(StatsDoseFake.Sql);
        Assert.True(db.Sqls.ToList().IndexOf(StatsBoardFake.NonPayNormalSql) > doses);
    }

    [Fact(DisplayName = "AC-10018.2 성별 줄·상병 줄은 지금 통계 진료 줄과 같은 기간·병원 매개변수(@from·@to Char(12), 끝은 다음 날 0시)로 한 번씩 읽는다")]
    public void SexAndDxParameters()
    {
        var db = Db();
        Read(db, "2026-09-01", "2026-12-31");

        foreach (var sql in new[] { StatsBoardFake.SexSql, StatsBoardFake.DxSql })
        {
            var call = Assert.Single(db.Calls, c => c.Sql == sql);
            Assert.Equal(new Dictionary<string, object?>
            {
                ["@from"] = "202609010000", ["@to"] = "202701010000", ["@hospital"] = Synthetic.Scope,
            }.OrderBy(p => p.Key), call.Args.OrderBy(p => p.Key));
            Assert.Equal(TimeSpan.FromSeconds(150), call.Timeout);
        }
    }

    public static IEnumerable<object[]> MalformedBoardRows() => new[]
    {
        new object[] { "dx", new object?[] { StatsFake.Chart(1), null, "M171", 1 } },              // 진료일 없음
        new object[] { "dx", new object?[] { StatsFake.Chart(1), "20260901", "M171", "x" } },      // 주상병 칸이 숫자가 아님
        new object[] { "dx", new object?[] { StatsFake.Chart(1), "20260901", "M171" } },           // 칸 모자람
        new object[] { "sex", new object?[] { StatsFake.Chart(1) } },                              // 칸 모자람
        new object[] { "nonPay", new object?[] { StatsFake.Chart(1), "20260901", "x" } },          // 숫자가 아님
        new object[] { "nonPay", new object?[] { StatsFake.Chart(1), null, 1000m } },              // 수납일 없음
        new object[] { "nonPay", new object?[] { StatsFake.Chart(1), "20260901", decimal.MaxValue } }, // long에 안 들어감
    };

    [Theory(DisplayName = "AC-10018.2 성별·상병·비급여 줄 값 모양이 틀리면 도우미를 멈추지 않고 번호뿐인 E-BIT-READ-FAILED다")]
    [MemberData(nameof(MalformedBoardRows))]
    public void MalformedBoardRow(string kind, object?[] row)
    {
        var db = Db();
        var sql = kind == "dx" ? StatsBoardFake.DxSql : kind == "sex" ? StatsBoardFake.SexSql : StatsBoardFake.NonPayNormalSql;
        db.Answer(sql, _ => new[] { row });
        var error = Assert.Throws<BitException>(() => Read(db));
        Assert.Equal("E-BIT-READ-FAILED", error.Code);
        Assert.Equal("E-BIT-READ-FAILED", error.Message);
    }

    [Fact(DisplayName = "AC-10018.2 성별·상병 줄이 700,000줄이면 다 읽고(한도 안) 700,001줄이면 다른 줄과 같은 E-STATS-TOO-BIG(번호뿐)이다")]
    public void SexAndDxRowLimit()
    {
        var fits = Db();
        fits.Answer(StatsBoardFake.SexSql, _ => StatsBoardFake.ManySexes(StatsRows.MaxRows));
        fits.Answer(StatsBoardFake.DxSql, _ => StatsBoardFake.ManyDx(StatsRows.MaxRows));
        var result = Read(fits);
        Assert.Equal(StatsRows.MaxRows, result.Sexes.Count);
        Assert.Single(result.Dx);

        foreach (var (sql, rows) in new[]
        {
            (StatsBoardFake.SexSql, StatsBoardFake.ManySexes(StatsRows.MaxRows + 1)),
            (StatsBoardFake.DxSql, StatsBoardFake.ManyDx(StatsRows.MaxRows + 1)),
        })
        {
            var db = Db();
            db.Answer(sql, _ => rows);
            var error = Assert.Throws<BitException>(() => Read(db));
            Assert.Equal("E-STATS-TOO-BIG", error.Code);
            Assert.Equal("E-STATS-TOO-BIG", error.Message);
        }
    }

    [Fact(DisplayName = "AC-10018.2 정상수납·미수입금을 묶은 비급여 줄이 700,001줄이면 다른 줄과 같은 E-STATS-TOO-BIG(번호뿐)이다")]
    public void TooManyNonPays()
    {
        var db = Db();
        db.Answer(StatsBoardFake.NonPayNormalSql, args => StatsExtraFake.ManyPays(StatsRows.MaxRows + 1, (string?)args["@day"]));
        var error = Assert.Throws<BitException>(() => Read(db));
        Assert.Equal("E-STATS-TOO-BIG", error.Code);
    }

    // ---- AC-10901 머문 시간 줄(spec new-stay, stats.rows v8) ---------------------------------------------

    [Fact(DisplayName = "AC-10901.1 머문 시간 줄은 지금 통계 진료 줄과 같은 기간·병원 매개변수(@from·@to Char(12), 끝은 다음 날 0시)로 비급여 둘 뒤 맨 끝에 한 번, 관문을 지나 다른 통계 자료 SQL과 같은 150초 제한으로 읽는다")]
    public void StayParameters()
    {
        var db = Db();
        Read(db, "2026-09-01", "2026-12-31");

        var call = Assert.Single(db.Calls, c => c.Sql == StatsStayFake.Sql);
        Assert.Equal(new Dictionary<string, object?>
        {
            ["@from"] = "202609010000", ["@to"] = "202701010000", ["@hospital"] = Synthetic.Scope,
        }.OrderBy(p => p.Key), call.Args.OrderBy(p => p.Key));
        Assert.Equal(TimeSpan.FromSeconds(150), call.Timeout);
        Assert.Equal(StatsSql.DataTimeout, call.Timeout);
        var sqls = db.Sqls.ToList();
        Assert.Equal(StatsStayFake.Sql, sqls[sqls.Count - 1]);
        Assert.Equal(StatsBoardFake.NonPayReceivableSql, sqls[sqls.Count - 2]);
        ReadOnlyGuard.Require(call.Sql, call.Args);
        Assert.True(Sql.IsAllowed(call.Sql));
    }

    [Fact(DisplayName = "AC-10901.4 머문 시간 줄이 700,000줄이면 다 읽고(한도 안) 700,001줄이면 다른 통계 줄과 같은 E-STATS-TOO-BIG(번호뿐)이다")]
    public void StayRowLimit()
    {
        var fits = Db();
        fits.Answer(StatsStayFake.Sql, _ => StatsStayFake.Many(StatsRows.MaxRows));
        Read(fits);
        Assert.Contains(StatsStayFake.Sql, fits.Sqls);

        var db = Db();
        db.Answer(StatsStayFake.Sql, _ => StatsStayFake.Many(StatsRows.MaxRows + 1));
        var error = Assert.Throws<BitException>(() => Read(db));
        Assert.Equal("E-STATS-TOO-BIG", error.Code);
        Assert.Equal("E-STATS-TOO-BIG", error.Message);
        Assert.Equal(StatsErrors.TooBig, error.Code);
    }

    public static IEnumerable<object[]> MalformedStays() => new[]
    {
        new object[] { new object?[] { StatsFake.Chart(1), null, "202609010905", "202609010948" } },  // 진료일 없음
        new object[] { new object?[] { StatsFake.Chart(1), "20260901", "202609010905" } },            // 칸 모자람
    };

    [Theory(DisplayName = "AC-10901.2 머문 시간 줄에 진료일이 없거나 칸이 모자라면(상병 줄과 같음) 도우미를 멈추지 않고 번호뿐인 E-BIT-READ-FAILED다")]
    [MemberData(nameof(MalformedStays))]
    public void MalformedStay(object?[] row)
    {
        var db = Db();
        db.Answer(StatsStayFake.Sql, _ => new[] { row });
        var error = Assert.Throws<BitException>(() => Read(db));
        Assert.Equal("E-BIT-READ-FAILED", error.Code);
        Assert.Equal("E-BIT-READ-FAILED", error.Message);
    }

    // ---- AC-2701.6 읽는 차례·시간 제한 ------------------------------------------------------------

    private static readonly string[] Order =
    {
        StatsSql.VisitLinesSql, StatsSql.PeopleSql, StatsSql.DoctorMoneyNormalSql, StatsSql.DoctorMoneyReceivableSql, StatsSql.DoctorNamesSql,
        StatsPayFake.NormalSql, StatsPayFake.ReceivableSql, StatsDoseFake.Sql,
        StatsBoardFake.SexSql, StatsBoardFake.DxSql, StatsBoardFake.NonPayNormalSql, StatsBoardFake.NonPayReceivableSql,
        StatsStayFake.Sql,
    };

    [Fact(DisplayName = "AC-2701.6 AC-6106.1 AC-9902.1 AC-10018.2 AC-10901.1 새 읽기는 접수 줄 → 사람 줄 → 달마다 금액 둘 → 원장님 이름 → 달마다 환자·날 금액 둘 → 처방 양 줄 → 성별 줄 → 상병 줄 → 달마다 비급여 둘 → 머문 시간 줄 차례이고 모두 관문을 지나 150초 제한으로 돈다")]
    public void ReadOrderAndTimeout()
    {
        var db = Db();
        Read(db);

        Assert.Equal(Order, db.Sqls);
        Assert.All(db.Calls, call =>
        {
            Assert.Equal(TimeSpan.FromSeconds(150), call.Timeout);
            ReadOnlyGuard.Require(call.Sql, call.Args);
        });
    }

    public static IEnumerable<object[]> EachSql() => Enumerable.Range(0, 13).Select(i => new object[] { i });

    [Theory(DisplayName = "AC-2701.6 AC-6106.1 AC-9902.1 AC-10018.2 AC-10901.1 새 읽기 SQL 하나라도 실패하면(환자·날 금액 둘·처방 양 줄·성별·상병·비급여 둘·머문 시간 줄 포함) 반쪽 자료 없이 그 번호로 멈춘다")]
    [MemberData(nameof(EachSql))]
    public void AnySqlFails(int index)
    {
        var db = Db();
        db.Fail(Order[index], BitErrors.ReadFailed);
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => Read(db)).Code);
        Assert.Equal(Order.Take(index + 1), db.Sqls);
    }

    // ---- AC-2701.7 지금 읽기는 그대로 --------------------------------------------------------------

    [Fact(DisplayName = "AC-2701.7 지금 통계 줄 읽기(StatsRows.Read)는 새 문장을 돌리지 않고 지금 차례 그대로다")]
    public void StatsRowsReadIsUnchanged()
    {
        using var rig = StatsFake.Clinic();
        StatsRows.Read(rig.Session, Synthetic.Scope, From, To);

        Assert.Equal(new[]
        {
            StatsSql.HistoryGuardSql, StatsSql.VisitRowsSql, StatsSql.PatientDaysSql, StatsSql.VisitSummarySql, StatsSql.VisitDaysSql, StatsSql.CodeNamesSql,
        }, rig.Session.Sqls);
        Assert.DoesNotContain(rig.Session.Sqls, sql => StatsSql.Sections.Contains(sql));
    }
}

/// <summary>
/// REQ-2701 stats.rows 답 v3(TASK-2): v2 열쇠 뒤에 visits·people·doctors·doctorDays를 이 차례로 싣는다.
/// 새 자료는 보고 네 벌을 읽은 뒤 같은 세션에서 읽고, 하나라도 막히면 반쪽 자료 없이 error만 간다.
/// </summary>
public class StatsExtraPayloadTests
{
    private const string September = "{\"from\":\"2026-09-01\",\"to\":\"2026-09-30\"}";

    private static readonly string[] V2Keys = { "v", "from", "to", "summary", "days", "patientDays", "codes", "rows", "report" };

    private static readonly string[] SectionOrder =
    {
        StatsSql.VisitLinesSql, StatsSql.PeopleSql, StatsSql.DoctorMoneyNormalSql, StatsSql.DoctorMoneyReceivableSql, StatsSql.DoctorNamesSql,
        StatsPayFake.NormalSql, StatsPayFake.ReceivableSql, StatsDoseFake.Sql,
        StatsBoardFake.SexSql, StatsBoardFake.DxSql, StatsBoardFake.NonPayNormalSql, StatsBoardFake.NonPayReceivableSql,
        StatsStayFake.Sql,
    };

    private static string Reply(Rig rig) => StatsRowsTests.Assemble(StatsRowsTests.Handle(rig, September));

    private static string[] Strings(JsonElement array) => array.EnumerateArray().Select(item => item.ValueKind == JsonValueKind.Null ? "null" : item.ToString()).ToArray();

    private static string[][] Table(JsonElement array) => array.EnumerateArray().Select(Strings).ToArray();

    [Fact(DisplayName = "AC-2701.1 AC-4401.1 AC-6201.1 AC-6106.1 AC-9902.2 AC-10018.1 AC-10901.3 stats.rows 답은 v 8(v7 열쇠 그대로, patientDays는 여섯 칸)이고 v2 열쇠 뒤에 visits·people·doctors·doctorDays·pays·doses·sexes·dx·nonPays·stays를 이 차례로 싣는다")]
    public void VersionAndKeys()
    {
        using var rig = StatsFake.Clinic();
        var root = Json.Parse(Reply(rig));

        Assert.Equal(8, root.GetProperty("v").GetInt32());
        Assert.Equal(8, StatsPayload.Version);
        Assert.Equal(V2Keys.Concat(new[] { "visits", "people", "doctors", "doctorDays", "pays", "doses", "sexes", "dx", "nonPays", "stays" }), Json.Keys(root));
        Assert.Equal(1, rig.Session.Disposed);
    }

    // ---- AC-6106.1 환자·날 금액 줄 pays(spec stats-insights) -----------------------------------------

    [Fact(DisplayName = "AC-6106.1 AC-9902.2 AC-10018.1 AC-10901.3 pays는 doctorDays 바로 뒤에 환자·날 금액 줄을 싣고, 그 뒤는 v6의 doses, 그 뒤 셋은 v7의 sexes·dx·nonPays, 맨 끝은 v8의 stays다(v 8), 그 밖의 열쇠·값은 그대로다")]
    public void PaysIsLastKeyOfV5()
    {
        using var rig = StatsFake.Clinic();
        var root = Json.Parse(Reply(rig));

        Assert.Equal(8, root.GetProperty("v").GetInt32());
        var keys = Json.Keys(root).ToArray();
        Assert.Equal(new[] { "doctorDays", "pays", "doses", "sexes", "dx", "nonPays", "stays" }, keys.Skip(keys.Length - 7));
        Assert.Equal(new[] { new[] { "20260901", "D001", "50000" }, new[] { "20260901", "D002", "1000" } }, Table(root.GetProperty("doctorDays")));
    }

    [Fact(DisplayName = "AC-6106.1 pays 줄은 세 칸 [차트번호, 수납일, 금액(원 단위 정수)]이고 기본 가짜 자료는 정상수납 차트 1·미수입금 차트 2 한 줄씩(차트번호 앞뒤 빈칸 뺌)이다")]
    public void PaysJson()
    {
        using var rig = StatsFake.Clinic();
        var pays = Json.Parse(Reply(rig)).GetProperty("pays");

        Assert.Equal(new[]
        {
            new[] { StatsFake.Chart(1), "20260901", "30000" },
            new[] { StatsFake.Chart(2), "20260901", "2000" },
        }, Table(pays));
        Assert.All(pays.EnumerateArray(), pay =>
        {
            Assert.Equal(3, pay.GetArrayLength());
            Assert.Equal(JsonValueKind.String, pay[0].ValueKind);
            Assert.Equal(JsonValueKind.String, pay[1].ValueKind);
            Assert.Equal(JsonValueKind.Number, pay[2].ValueKind);
            Assert.True(pay[2].TryGetInt64(out _));
        });
    }

    [Fact(DisplayName = "AC-6106.1 같은 (차트번호, 수납일)은 정상수납과 미수입금을 더한 뒤 원 미만을 버리고(반올림하지 않음) 0원 줄은 싣지 않으며 음수(환불이 더 큰 날)는 그대로, 차트번호·수납일 차례다")]
    public void PaysAreSummedAndTruncated()
    {
        using var rig = StatsFake.Clinic();
        rig.Session.Answer(StatsPayFake.NormalSql, _ => new[]
        {
            new object?[] { StatsFake.Chart(2), "20260905", -300.9m },      // 환불이 더 큰 날: 0 쪽으로 버리고 음수 그대로
            new object?[] { StatsFake.Chart(1) + " ", "20260901", 1000.7m },
            new object?[] { StatsFake.Chart(1), "20260902", 0.4m },         // 원 미만뿐: 0원 줄은 뺀다
            new object?[] { StatsFake.Chart(3), "20260903", null },         // DB NULL은 0
            new object?[] { StatsFake.Chart(1), "20260904", 25000L },
        });
        rig.Session.Answer(StatsPayFake.ReceivableSql, _ => new[]
        {
            new object?[] { " " + StatsFake.Chart(1), "20260901", 0.6m },   // 같은 (차트번호, 수납일): 더한 뒤 버린다
            new object?[] { StatsFake.Chart(1), "20260904", -25000m },      // 더해서 0원
            new object?[] { StatsFake.Chart(2), "20260906", -0.5m },        // 0 쪽으로 버려 0원
        });
        var pays = Json.Parse(Reply(rig)).GetProperty("pays");

        Assert.Equal(new[]
        {
            new[] { StatsFake.Chart(1), "20260901", "1001" },
            new[] { StatsFake.Chart(2), "20260905", "-300" },
        }, Table(pays));
    }

    [Fact(DisplayName = "AC-6106.1 차트번호가 비었거나 공백뿐이거나 없는 금액 줄은 환자가 없어 싣지 않는다")]
    public void PaysWithoutChartAreSkipped()
    {
        using var rig = StatsFake.Clinic();
        rig.Session.Answer(StatsPayFake.NormalSql, _ => new[]
        {
            new object?[] { "   ", "20260901", 5000m },
            new object?[] { "", "20260901", 6000m },
            new object?[] { null, "20260901", 7000m },
            new object?[] { StatsFake.Chart(1), "20260901", 3000m },
        });
        rig.Session.Answer(StatsPayFake.ReceivableSql, _ => StatsExtraFake.None());

        Assert.Equal(new[] { new[] { StatsFake.Chart(1), "20260901", "3000" } }, Table(Json.Parse(Reply(rig)).GetProperty("pays")));
    }

    [Fact(DisplayName = "AC-6106.1 금액 줄이 하나도 없으면 pays는 빈 배열이다")]
    public void NoPaysIsEmptyArray()
    {
        using var rig = StatsFake.Clinic();
        rig.Session.Answer(StatsPayFake.NormalSql, _ => StatsExtraFake.None());
        rig.Session.Answer(StatsPayFake.ReceivableSql, _ => StatsExtraFake.None());
        var pays = Json.Parse(Reply(rig)).GetProperty("pays");

        Assert.Equal(JsonValueKind.Array, pays.ValueKind);
        Assert.Equal(0, pays.GetArrayLength());
    }

    [Fact(DisplayName = "AC-6106.1 AC-6912.6 AC-10042.2 도우미 판은 0.19.0이다(웹 LATEST_HELPER 0.19.0·VALUE_HELPER 0.11.0, MIN_HELPER 0.3.0 그대로는 handshake.test.ts가 본다)")]
    public void HelperVersionIsZeroEleven() => Assert.Equal("0.19.0", HelperVersion.Value);

    [Fact(DisplayName = "AC-9902.3 AC-10018.1 AC-10042.2 AC-10901.3 도우미 판은 0.19.0이고 stats.rows 답은 v8이다(v7은 0.18.0에서, v8 stays는 new-stay가 더함 — 판은 판 낼 때 0.20.0으로 올린다(spec new-stay). 웹 LATEST_HELPER가 같은 판·BOARD_HELPER 0.18.0 ≤ LATEST·MIN_HELPER 0.3.0 그대로인지는 handshake.test.ts·input-wiring.dotnet.test.ts가 본다)")]
    public void HelperVersionIsZeroSeventeen()
    {
        Assert.Equal("0.19.0", HelperVersion.Value);
        Assert.Equal(8, StatsPayload.Version);
    }

    // ---- AC-9902.1·AC-9902.2 처방 양 줄 doses(spec room-rx) --------------------------------------------

    private static JsonElement Doses(Rig rig) => Json.Parse(Reply(rig)).GetProperty("doses");

    [Fact(DisplayName = "AC-9902.1 AC-9902.2 doses 줄은 네 칸 [차트번호, 진료일 YYYYMMDD, 처방 코드, 양(JSON 숫자)]이고 환자·진료일·처방 코드마다 SQL 차례 그대로다(차트번호 앞뒤 빈칸 뺌, DB가 더 준 칸은 싣지 않음)")]
    public void DosesJson()
    {
        using var rig = StatsFake.Clinic();
        var json = Reply(rig);
        var doses = Json.Parse(json).GetProperty("doses");

        Assert.Equal(StatsDoseFake.DefaultTable, Table(doses));
        Assert.All(doses.EnumerateArray(), dose =>
        {
            Assert.Equal(4, dose.GetArrayLength());
            Assert.Equal(JsonValueKind.String, dose[0].ValueKind);
            Assert.Equal(JsonValueKind.String, dose[1].ValueKind);
            Assert.Equal(JsonValueKind.String, dose[2].ValueKind);
            Assert.Equal(JsonValueKind.Number, dose[3].ValueKind);
        });
        Assert.DoesNotContain(Fake.Name, json);
        Assert.DoesNotContain(Fake.Phone, json);
    }

    [Fact(DisplayName = "AC-9902.2 양은 소수 셋째 자리에서 반올림한(.5는 0에서 먼 쪽) JSON 숫자이고 끝 0은 쓰지 않는다")]
    public void DoseQuantityIsRoundedToThreeDecimals()
    {
        using var rig = StatsFake.Clinic();
        rig.Session.Answer(StatsDoseFake.Sql, _ => new[]
        {
            new object?[] { StatsFake.Chart(1), "20260901", "A1", 1.234500m },     // 반 → 위로(은행 반올림이면 1.234)
            new object?[] { StatsFake.Chart(1), "20260901", "A2", 1.234499m },
            new object?[] { StatsFake.Chart(1), "20260901", "A3", 2.000400m },     // 셋째 자리 아래만 → 2
            new object?[] { StatsFake.Chart(1), "20260901", "A4", 0.000500m },
            new object?[] { StatsFake.Chart(1), "20260901", "A5", 0.000499m },     // 0
            new object?[] { StatsFake.Chart(1), "20260901", "A6", 1234567.891500m },
            new object?[] { StatsFake.Chart(1), "20260901", "A7", 10m },
            new object?[] { StatsFake.Chart(1), "20260901", "A8", 3L },            // decimal이 아닌 숫자도 읽는다
            new object?[] { StatsFake.Chart(1), "20260901", "A9", 0.25 },
        });
        var doses = Doses(rig);

        Assert.Equal(new[] { "1.235", "1.234", "2", "0.001", "0", "1234567.892", "10", "3", "0.25" },
            doses.EnumerateArray().Select(dose => dose[3].GetRawText()).ToArray());
        Assert.Equal(1.235m, doses[0][3].GetDecimal());
    }

    [Fact(DisplayName = "AC-9902.1 양 칸이 DB NULL이면 0이다(SQL도 빈 OdrDay·OdrQty·OdrDtrQty를 0으로 센다)")]
    public void NullQuantityIsZero()
    {
        using var rig = StatsFake.Clinic();
        rig.Session.Answer(StatsDoseFake.Sql, _ => new[] { new object?[] { StatsFake.Chart(1), "20260901", "MM042", null } });
        var dose = Assert.Single(Doses(rig).EnumerateArray());

        Assert.Equal(JsonValueKind.Number, dose[3].ValueKind);
        Assert.Equal("0", dose[3].GetRawText());
    }

    [Fact(DisplayName = "AC-9902.1 차트번호가 비었거나 공백뿐이거나 없는 양 줄, 처방 코드가 비었거나 40자를 넘는 양 줄(진료 줄 rows와 같은 규칙)은 싣지 않는다")]
    public void DosesWithoutChartOrUsableCodeAreSkipped()
    {
        using var rig = StatsFake.Clinic();
        rig.Session.Answer(StatsDoseFake.Sql, _ => new[]
        {
            new object?[] { "   ", "20260901", "MM042", 1m },
            new object?[] { "", "20260901", "MM042", 1m },
            new object?[] { null, "20260901", "MM042", 1m },
            new object?[] { StatsFake.Chart(1), "20260901", "  ", 1m },
            new object?[] { StatsFake.Chart(1), "20260901", null, 1m },
            new object?[] { StatsFake.Chart(1), "20260901", new string('C', 41), 1m },
            new object?[] { StatsFake.Chart(1), "20260901", new string('C', 40), 2m },
            new object?[] { StatsFake.Chart(1), "20260901", " MM042 ", 3m },
        });

        Assert.Equal(new[]
        {
            new[] { StatsFake.Chart(1), "20260901", new string('C', 40), "2" },
            new[] { StatsFake.Chart(1), "20260901", "MM042", "3" },
        }, Table(Doses(rig)));
    }

    [Fact(DisplayName = "AC-9902.2 양 합이 0보다 작은 줄(반납 등)은 싣지 않고, 0과 0보다 큰 줄은 싣는다(웹은 0 미만 양이 하나라도 있으면 답 전체를 거절하므로)")]
    public void NegativeDosesAreDropped()
    {
        using var rig = StatsFake.Clinic();
        rig.Session.Answer(StatsDoseFake.Sql, _ => new[]
        {
            new object?[] { StatsFake.Chart(1), "20260901", "A1", -1m },
            new object?[] { StatsFake.Chart(1), "20260901", "A2", -0.0004m },   // 소수 셋째 자리로 반올림하면 0 → 0으로 싣는다(웹은 0을 받음)
            new object?[] { StatsFake.Chart(1), "20260901", "A3", 0m },
            new object?[] { StatsFake.Chart(1), "20260901", "A4", 2.5m },
            new object?[] { StatsFake.Chart(1), "20260901", "A5", -3L },
        });

        Assert.Equal(new[]
        {
            new[] { StatsFake.Chart(1), "20260901", "A2", "0" },
            new[] { StatsFake.Chart(1), "20260901", "A3", "0" },
            new[] { StatsFake.Chart(1), "20260901", "A4", "2.5" },
        }, Table(Doses(rig)));
    }

    [Fact(DisplayName = "AC-9902.2 진료 줄(rows)에 없는 (차트번호, 진료일)의 양 줄은 싣지 않는다(두 SQL 사이에 처방이 더해져도 웹이 답 전체를 모양 오류로 거절하지 않게)")]
    public void DosesOutsideRowPairsAreDropped()
    {
        using var rig = StatsFake.Clinic();
        rig.Session.Answer(StatsDoseFake.Sql, _ => new[]
        {
            new object?[] { StatsFake.Chart(1), "20260901", "MM042", 1m },
            new object?[] { StatsFake.Chart(1), "20260902", "MM042", 1m },   // 진료 줄에 없는 날
            new object?[] { StatsFake.Chart(4), "20260901", "MM042", 1m },   // 진료 줄에 없는 환자
            new object?[] { StatsFake.Chart(2), "20260902", "NEW01", 4m },   // 진료 줄에 있는 환자·날이면 코드는 달라도 싣는다
        });

        Assert.Equal(new[]
        {
            new[] { StatsFake.Chart(1), "20260901", "MM042", "1" },
            new[] { StatsFake.Chart(2), "20260902", "NEW01", "4" },
        }, Table(Doses(rig)));
    }

    [Fact(DisplayName = "AC-9902.2 양 줄이 하나도 없으면 doses는 빈 배열이다")]
    public void NoDosesIsEmptyArray()
    {
        using var rig = StatsFake.Clinic();
        rig.Session.Answer(StatsDoseFake.Sql, _ => StatsExtraFake.None());
        var doses = Doses(rig);

        Assert.Equal(JsonValueKind.Array, doses.ValueKind);
        Assert.Equal(0, doses.GetArrayLength());
    }

    /// <summary>답 글에서 v 값과 doses부터 끝까지(doses·v7 열쇠 셋·v8 stays)만 뺀 글(v5 열쇠·값 전부). doses 뒤 열쇠가 v7 셋·v8 stays가 아니면 실패한다.</summary>
    private static string WithoutVersionAndDoses(string json)
    {
        const string head = "{\"v\":8";
        Assert.StartsWith(head + ",\"from\":", json, StringComparison.Ordinal);
        var at = json.LastIndexOf(",\"doses\":[", StringComparison.Ordinal);
        Assert.True(at > 0, "doses 열쇠가 없다");
        // 남은 글은 doses와 v7 열쇠 셋, v8 stays뿐인 객체다
        Assert.Equal(new[] { "doses", "sexes", "dx", "nonPays", "stays" }, Json.Keys(Json.Parse("{" + json.Substring(at + 1))));
        return json.Substring(head.Length, at - head.Length);
    }

    [Fact(DisplayName = "AC-9902.2 v5 열쇠와 값은 양 줄과 상관없이 그대로다: 양 줄이 있든 없든 답 글에서 v와 doses(그 뒤 v7 열쇠 포함)를 뺀 나머지는 글자까지 같다")]
    public void V5KeysAndValuesAreUnchanged()
    {
        using var withDoses = StatsFake.Clinic();
        using var noDoses = StatsFake.Clinic();
        noDoses.Session.Answer(StatsDoseFake.Sql, _ => StatsExtraFake.None());
        var a = Reply(withDoses);
        var b = Reply(noDoses);

        Assert.NotEqual(a, b);
        Assert.Equal(WithoutVersionAndDoses(b), WithoutVersionAndDoses(a));
        Assert.Contains(",\"doses\":[],\"sexes\":[", b, StringComparison.Ordinal);
    }

    // ---- AC-10018.1·AC-10018.2 v7 열쇠 sexes·dx·nonPays(spec stats-board, 도우미 0.18.0) ----------------------

    private static readonly string[] V7Keys = { "sexes", "dx", "nonPays" };

    private static readonly string[] V8Keys = { "stays" };

    /// <summary>답 글에서 v 값과 v7 열쇠 셋부터 끝까지(v7 셋·v8 stays)만 뺀 글(v6 열쇠·값 전부). 그 자리가 v7 셋·v8 stays가 아니면 실패한다.</summary>
    private static string WithoutV7(string json)
    {
        const string head = "{\"v\":8";
        Assert.StartsWith(head + ",\"from\":", json, StringComparison.Ordinal);
        var at = json.LastIndexOf(",\"sexes\":[", StringComparison.Ordinal);
        Assert.True(at > 0, "sexes 열쇠가 없다");
        Assert.Equal(V7Keys.Concat(V8Keys), Json.Keys(Json.Parse("{" + json.Substring(at + 1))));
        return json.Substring(head.Length, at - head.Length);
    }

    /// <summary>답 글에서 v 값과 맨 끝 v8 열쇠 stays만 뺀 글(v7 열쇠·값 전부). 맨 끝이 stays 하나가 아니면 실패한다.</summary>
    private static string WithoutV8(string json)
    {
        const string head = "{\"v\":8";
        Assert.StartsWith(head + ",\"from\":", json, StringComparison.Ordinal);
        var at = json.LastIndexOf(",\"stays\":[", StringComparison.Ordinal);
        Assert.True(at > 0, "stays 열쇠가 없다");
        Assert.Equal(V8Keys, Json.Keys(Json.Parse("{" + json.Substring(at + 1))));
        return json.Substring(head.Length, at - head.Length);
    }

    private static void NoBoardRows(Rig rig)
    {
        rig.Session.Answer(StatsBoardFake.SexSql, _ => StatsExtraFake.None());
        rig.Session.Answer(StatsBoardFake.DxSql, _ => StatsExtraFake.None());
        rig.Session.Answer(StatsBoardFake.NonPayNormalSql, _ => StatsExtraFake.None());
        rig.Session.Answer(StatsBoardFake.NonPayReceivableSql, _ => StatsExtraFake.None());
    }

    [Fact(DisplayName = "AC-10018.1 v6 열쇠는 같은 차례·같은 값이다: 새 줄이 있든 없든 답 글에서 v와 맨 끝 sexes·dx·nonPays(그 뒤 v8 stays 포함)를 뺀 나머지는 글자까지 같고, 새 줄이 없으면 세 열쇠는 빈 배열이다")]
    public void V6KeysAndValuesAreUnchanged()
    {
        using var withRows = StatsFake.Clinic();
        using var noRows = StatsFake.Clinic();
        NoBoardRows(noRows);
        var a = Reply(withRows);
        var b = Reply(noRows);

        Assert.NotEqual(a, b);
        Assert.Equal(WithoutV7(b), WithoutV7(a));
        Assert.Contains(",\"sexes\":[],\"dx\":[],\"nonPays\":[],\"stays\":[", b, StringComparison.Ordinal);
    }

    // ---- AC-10901 v8 열쇠 stays(spec new-stay, 판 낼 때 도우미 0.20.0) ------------------------------------

    private static JsonElement Stays(Rig rig) => Json.Parse(Reply(rig)).GetProperty("stays");

    private static void OneStay(Rig rig, params object?[] row) => rig.Session.Answer(StatsStayFake.Sql, _ => new[] { row });

    [Fact(DisplayName = "AC-10901.3 답 v는 8이고 v7 열쇠는 같은 차례·같은 값이다: 머문 시간 줄이 있든 없든 답 글에서 v와 맨 끝 stays를 뺀 나머지는 글자까지 같고, 줄이 없으면 stays는 빈 배열이다")]
    public void V7KeysAndValuesAreUnchanged()
    {
        using var withRows = StatsFake.Clinic();
        using var noRows = StatsFake.Clinic();
        noRows.Session.Answer(StatsStayFake.Sql, _ => StatsExtraFake.None());
        var a = Reply(withRows);
        var b = Reply(noRows);

        Assert.NotEqual(a, b);
        Assert.Equal(WithoutV8(b), WithoutV8(a));
        Assert.EndsWith(",\"stays\":[]}", b, StringComparison.Ordinal);
        Assert.Equal(8, Json.Parse(a).GetProperty("v").GetInt32());
        // stays를 뺀 나머지는 v7 열쇠 그대로의 차례다
        Assert.Equal(
            V2Keys.Concat(new[] { "visits", "people", "doctors", "doctorDays", "pays", "doses" }).Concat(V7Keys),
            Json.Keys(Json.Parse("{\"v\":8" + WithoutV8(a) + "}")));
    }

    [Fact(DisplayName = "AC-10901.2 AC-10901.5 stays 줄은 네 칸 [차트번호, 진료일 YYYYMMDD, 접수 시각 HHmm|null, 머문 분(0~1439 정수)|null]이고 읽은 차례 그대로다(차트번호 앞뒤 빈칸 뺌, DB가 더 준 칸 — 이름·전화 — 은 싣지 않음)")]
    public void StaysJson()
    {
        using var rig = StatsFake.Clinic();
        var json = Reply(rig);
        var stays = Json.Parse(json).GetProperty("stays");

        Assert.Equal(StatsStayFake.DefaultTable, Table(stays));
        Assert.All(stays.EnumerateArray(), line =>
        {
            Assert.Equal(4, line.GetArrayLength());
            Assert.Equal(JsonValueKind.String, line[0].ValueKind);
            Assert.Equal(JsonValueKind.String, line[1].ValueKind);
            Assert.Contains(line[2].ValueKind, new[] { JsonValueKind.String, JsonValueKind.Null });
            Assert.Contains(line[3].ValueKind, new[] { JsonValueKind.Number, JsonValueKind.Null });
            if (line[3].ValueKind == JsonValueKind.Number)
            {
                Assert.True(line[3].TryGetInt32(out var minutes));
                Assert.InRange(minutes, 0, 1439);
            }
        });
        Assert.DoesNotContain(Fake.Name, json);
        Assert.DoesNotContain(Fake.Phone, json);
    }

    [Theory(DisplayName = "AC-10901.2 머문 분은 수납 완료 시각(앞 12자 YYYYMMDDHHMM) − 접수 시각(YYYYMMDDHHMM)의 분이고, 수납 기록이 없거나 · 수납 날짜(앞 8자)가 진료일과 다르거나 · 접수보다 앞이거나 · 두 시각 가운데 하나라도 모양이 틀리면 null이다(접수 시각 모양이 틀리면 접수 시각 칸도 null)")]
    [InlineData("202609010905", "202609010948", "0905", "43")]
    [InlineData("202609010905", "202609010905", "0905", "0")]            // 같은 분
    [InlineData("202609010000", "202609012359", "0000", "1439")]         // 하루 안 가장 긴 값
    [InlineData("202609011159", "202609011301", "1159", "62")]           // 시가 바뀜
    [InlineData("202609010905", "20260901094812", "0905", "43")]         // 앞 12자만 쓴다(뒤에 초가 붙어도)
    [InlineData(" 202609010905 ", " 202609010948 ", "0905", "43")]       // 앞뒤 빈칸은 뺀다
    [InlineData("202609010905", null, "0905", "null")]                   // 수납 기록 없음
    [InlineData("202609010905", "", "0905", "null")]
    [InlineData("202609010905", "202609020910", "0905", "null")]         // 다른 날 수납
    [InlineData("202609010905", "202608312350", "0905", "null")]         // 수납 날짜가 진료일 앞
    [InlineData("202609010905", "202609010904", "0905", "null")]         // 접수보다 앞
    [InlineData("202609010905", "20260901094", "0905", "null")]          // 수납 11자
    [InlineData("202609010905", "2026090109a8", "0905", "null")]         // 숫자 아님
    [InlineData("202609010905", "202609012460", "0905", "null")]         // 없는 시각
    [InlineData("202609010905", "２０２６０９０１０９４８", "0905", "null")] // 전각 숫자
    [InlineData("202609012460", "202609012359", "null", "null")]         // 접수가 없는 시각
    [InlineData("20260901090", "202609010948", "null", "null")]          // 접수 11자
    [InlineData("2026090109050", "202609010948", "null", "null")]        // 접수 13자(char(12)이 아님)
    [InlineData("2026090109x5", "202609010948", "null", "null")]         // 접수 숫자 아님
    [InlineData("", "202609010948", "null", "null")]
    [InlineData(null, "202609010948", "null", "null")]
    public void StayMinutes(string? received, string? paid, string time, string minutes)
    {
        using var rig = StatsFake.Clinic();
        OneStay(rig, StatsFake.Chart(1), "20260901", received, paid);
        var line = Assert.Single(Stays(rig).EnumerateArray());

        Assert.Equal(new[] { StatsFake.Chart(1), "20260901", time, minutes }, Strings(line));
        Assert.Equal(time == "null" ? JsonValueKind.Null : JsonValueKind.String, line[2].ValueKind);
        Assert.Equal(minutes == "null" ? JsonValueKind.Null : JsonValueKind.Number, line[3].ValueKind);
    }

    [Fact(DisplayName = "AC-10901.3 stays는 접수 줄(patientDays)에 있는 (차트번호, 진료일) 쌍의 줄만 싣는다(dx와 같은 거르기 — 두 SQL 사이에 접수가 바뀌어도 웹이 답 전체를 거절하지 않게), 차트번호가 비었거나 없는 줄도 싣지 않는다")]
    public void StaysOutsidePatientDaysAreDropped()
    {
        using var rig = StatsFake.Clinic();
        rig.Session.Answer(StatsStayFake.Sql, _ => new[]
        {
            new object?[] { StatsFake.Chart(1), "20260901", "202609010905", "202609010948" },
            new object?[] { StatsFake.Chart(1), "20260905", "202609050905", "202609050948" },          // 접수 줄에 없는 날
            new object?[] { StatsFake.Chart(4), "20260901", "202609010905", "202609010948" },          // 접수 줄에 없는 환자
            new object?[] { "   ", "20260901", "202609010905", "202609010948" },
            new object?[] { "", "20260901", "202609010905", "202609010948" },
            new object?[] { null, "20260901", "202609010905", "202609010948" },
            new object?[] { StatsFake.Chart(2) + " ", "20260902", "202609021430", "202609021500" },
        });

        Assert.Equal(new[]
        {
            new[] { StatsFake.Chart(1), "20260901", "0905", "43" },
            new[] { StatsFake.Chart(2), "20260902", "1430", "30" },
        }, Table(Stays(rig)));
    }

    [Fact(DisplayName = "AC-10901.3 stays는 처방 없는 접수(접수 줄에만 있는 환자·날)의 머문 시간도 싣는다")]
    public void StaysOnReceiptOnlyDay()
    {
        using var rig = StatsFake.Clinic();
        rig.Session.Answer(StatsSql.PatientDaysSql, _ => new[]
        {
            new object?[] { StatsFake.Chart(1), "20260901", 1L, "20260115", 0, 0 },
            new object?[] { StatsFake.Chart(1), "20260904", 1L, "20260115", 0, 0 },     // 진료 줄 없음
        });
        OneStay(rig, StatsFake.Chart(1), "20260904", "202609041000", "202609041015");

        Assert.Equal(new[] { new[] { StatsFake.Chart(1), "20260904", "1000", "15" } }, Table(Stays(rig)));
    }

    [Fact(DisplayName = "AC-10901.4 머문 시간 줄이 700,000줄을 넘으면 다른 줄과 같이 E-STATS-TOO-BIG만 보내고(chunk 없음), SQL이 실패하면 반쪽 자료 없이 E-BIT-READ-FAILED만 보낸다")]
    public void StaySqlFailsOrTooBig()
    {
        using (var rig = StatsFake.Clinic())
        {
            rig.Session.Answer(StatsStayFake.Sql, _ => StatsStayFake.Many(StatsRows.MaxRows + 1));
            StatsRowsTests.AssertOnlyError(StatsRowsTests.Handle(rig, September), "E-STATS-TOO-BIG");
            Assert.Equal(1, rig.Session.Disposed);
        }
        using (var rig = StatsFake.Clinic())
        {
            rig.Session.Fail(StatsStayFake.Sql, BitErrors.ReadFailed);
            StatsRowsTests.AssertOnlyError(StatsRowsTests.Handle(rig, September), "E-BIT-READ-FAILED");
            Assert.Contains(StatsStayFake.Sql, rig.Session.Sqls);
            Assert.Equal(1, rig.Session.Disposed);
        }
    }

    [Fact(DisplayName = "AC-10018.2 sexes 줄은 두 칸 [차트번호, 'M'|'F'|null]이고 접수 줄(patientDays)에 있는 환자만 싣는다(이름·전화 없음)")]
    public void SexesJson()
    {
        using var rig = StatsFake.Clinic();
        rig.Session.Answer(StatsBoardFake.SexSql, _ => StatsBoardFake.Sexes().Append(new object?[] { StatsFake.Chart(4), "F" }));
        var json = Reply(rig);
        var sexes = Json.Parse(json).GetProperty("sexes");

        // 차트 4는 접수 줄에 없다(두 SQL 사이에 접수가 바뀜): 싣지 않는다
        Assert.Equal(StatsBoardFake.SexTable, Table(sexes));
        Assert.All(sexes.EnumerateArray(), line =>
        {
            Assert.Equal(2, line.GetArrayLength());
            Assert.Equal(JsonValueKind.String, line[0].ValueKind);
            Assert.Contains(line[1].ValueKind, new[] { JsonValueKind.String, JsonValueKind.Null });
        });
        Assert.Equal(JsonValueKind.Null, sexes[2][1].ValueKind);
        Assert.DoesNotContain(Fake.Name, json);
        Assert.DoesNotContain(Fake.Phone, json);
    }

    [Fact(DisplayName = "AC-10018.2 dx 줄은 네 칸 [차트번호, 진료일, 상병 코드(대문자·점 없음), 주상병 1|0(숫자)]이고 접수 줄(patientDays)에 있는 환자·날만 싣는다")]
    public void DxJson()
    {
        using var rig = StatsFake.Clinic();
        rig.Session.Answer(StatsBoardFake.DxSql, _ => StatsBoardFake.Dx()
            .Append(new object?[] { StatsFake.Chart(1), "20260905", "M171", 1 })    // 접수 줄에 없는 날
            .Append(new object?[] { StatsFake.Chart(4), "20260901", "M171", 1 }));  // 접수 줄에 없는 환자
        var dx = Json.Parse(Reply(rig)).GetProperty("dx");

        Assert.Equal(StatsBoardFake.DxTable, Table(dx));
        Assert.All(dx.EnumerateArray(), line =>
        {
            Assert.Equal(4, line.GetArrayLength());
            Assert.Equal(JsonValueKind.String, line[0].ValueKind);
            Assert.Equal(JsonValueKind.String, line[1].ValueKind);
            Assert.Equal(JsonValueKind.String, line[2].ValueKind);
            Assert.Equal(JsonValueKind.Number, line[3].ValueKind);
            Assert.Contains(line[3].GetInt32(), new[] { 0, 1 });
            Assert.DoesNotContain(".", line[2].GetString(), StringComparison.Ordinal);
        });
    }

    [Fact(DisplayName = "AC-10018.2 dx 줄은 처방 없는 접수(접수 줄에만 있는 환자·날)의 상병도 싣는다")]
    public void DxOnReceiptOnlyDay()
    {
        using var rig = StatsFake.Clinic();
        rig.Session.Answer(StatsSql.PatientDaysSql, _ => new[]
        {
            new object?[] { StatsFake.Chart(1), "20260901", 1L, "20260115", 0, 0 },
            new object?[] { StatsFake.Chart(1), "20260904", 1L, "20260115", 0, 0 },     // 진료 줄 없음
        });
        rig.Session.Answer(StatsBoardFake.DxSql, _ => new[] { new object?[] { StatsFake.Chart(1), "20260904", "M54.5", 1 } });

        Assert.Equal(new[] { new[] { StatsFake.Chart(1), "20260904", "M545", "1" } }, Table(Json.Parse(Reply(rig)).GetProperty("dx")));
    }

    [Fact(DisplayName = "AC-10018.2 nonPays 줄은 세 칸 [차트번호, 수납일, 비급여 금액(원 단위 정수)]이고 pays와 같은 환자·날 묶음이며 접수 줄(patientDays)에 있는 환자만 싣는다")]
    public void NonPaysJson()
    {
        using var rig = StatsFake.Clinic();
        rig.Session.Answer(StatsBoardFake.NonPayReceivableSql, _ => new[]
        {
            new object?[] { StatsFake.Chart(3), "20260904", 700m },   // 접수 줄에 있는 환자는 수납일이 진료일과 달라도 싣는다
            new object?[] { StatsFake.Chart(9), "20260903", 900m },   // 기간 접수가 없는 환자(지난 미수 입금): 싣지 않는다
        });
        var nonPays = Json.Parse(Reply(rig)).GetProperty("nonPays");

        Assert.Equal(new[]
        {
            new[] { StatsFake.Chart(1), "20260901", "12000" },
            new[] { StatsFake.Chart(3), "20260904", "700" },
        }, Table(nonPays));
        Assert.All(nonPays.EnumerateArray(), line =>
        {
            Assert.Equal(3, line.GetArrayLength());
            Assert.Equal(JsonValueKind.String, line[0].ValueKind);
            Assert.Equal(JsonValueKind.String, line[1].ValueKind);
            Assert.True(line[2].TryGetInt64(out _));
        });
    }

    public static IEnumerable<object[]> EachBoardSql() => new[]
    {
        new object[] { "sex" }, new object[] { "dx" }, new object[] { "nonPayNormal" }, new object[] { "nonPayReceivable" },
    };

    [Theory(DisplayName = "AC-10018.2 v7 새 SQL이 하나라도 실패하면 반쪽 자료 없이 E-BIT-READ-FAILED만 보내고, 줄이 700,000줄을 넘으면 E-STATS-TOO-BIG만 보낸다(chunk 없음)")]
    [MemberData(nameof(EachBoardSql))]
    public void BoardSqlFailsOrTooBig(string kind)
    {
        var sql = kind == "sex" ? StatsBoardFake.SexSql : kind == "dx" ? StatsBoardFake.DxSql : kind == "nonPayNormal" ? StatsBoardFake.NonPayNormalSql : StatsBoardFake.NonPayReceivableSql;
        using (var rig = StatsFake.Clinic())
        {
            rig.Session.Fail(sql, BitErrors.ReadFailed);
            StatsRowsTests.AssertOnlyError(StatsRowsTests.Handle(rig, September), "E-BIT-READ-FAILED");
            Assert.Equal(1, rig.Session.Disposed);
        }
        using (var rig = StatsFake.Clinic())
        {
            IEnumerable<object?[]> many(IReadOnlyDictionary<string, object?> args) =>
                kind == "sex" ? StatsBoardFake.ManySexes(StatsRows.MaxRows + 1)
                : kind == "dx" ? StatsBoardFake.ManyDx(StatsRows.MaxRows + 1)
                : StatsExtraFake.ManyPays(StatsRows.MaxRows + 1, (string?)args["@day"]);
            rig.Session.Answer(sql, many);
            StatsRowsTests.AssertOnlyError(StatsRowsTests.Handle(rig, September), "E-STATS-TOO-BIG");
            Assert.Equal(1, rig.Session.Disposed);
        }
    }

    [Fact(DisplayName = "AC-9902.1 처방 양 줄이 700,000줄을 넘으면 다른 줄과 같이 E-STATS-TOO-BIG만 보낸다(chunk 없음)")]
    public void TooManyDoses()
    {
        using var rig = StatsFake.Clinic();
        rig.Session.Answer(StatsDoseFake.Sql, _ => StatsDoseFake.Many(StatsRows.MaxRows + 1));
        StatsRowsTests.AssertOnlyError(StatsRowsTests.Handle(rig, September), "E-STATS-TOO-BIG");
        Assert.Equal(1, rig.Session.Disposed);
    }

    [Fact(DisplayName = "AC-2701.1 visits 줄은 다섯 칸 [차트번호|null, 진료일, 접수 시각|null, 보험 이름|null, 진료의 코드|null]이고 빈 칸은 JSON null이다")]
    public void VisitsJson()
    {
        using var rig = StatsFake.Clinic();
        var visits = Json.Parse(Reply(rig)).GetProperty("visits");

        Assert.Equal(new[]
        {
            new[] { StatsFake.Chart(1), "20260901", "0905", "가짜보험 가", "D001" },
            new[] { StatsFake.Chart(2), "20260902", "1430", "가짜보험 나", "D002" },
            new[] { "null", "20260903", "0830", "null", "null" },
        }, Table(visits));
        Assert.All(visits.EnumerateArray(), line =>
        {
            Assert.Equal(5, line.GetArrayLength());
            Assert.All(line.EnumerateArray(), cell => Assert.Contains(cell.ValueKind, new[] { JsonValueKind.String, JsonValueKind.Null }));
        });
        Assert.Equal(JsonValueKind.Null, visits[2][0].ValueKind);
        Assert.Equal(JsonValueKind.Null, visits[2][3].ValueKind);
        Assert.Equal(JsonValueKind.Null, visits[2][4].ValueKind);
    }

    [Fact(DisplayName = "AC-2701.1 접수 시각을 모르는 접수는 시각 칸이 JSON null이다")]
    public void UnknownTimeIsNull()
    {
        using var rig = StatsFake.Clinic();
        rig.Session.Answer(StatsSql.VisitLinesSql, _ => new[] { new object?[] { StatsFake.Chart(1), "20260901", "2400", "가짜보험 가", "D001" } });
        var visits = Json.Parse(Reply(rig)).GetProperty("visits");
        Assert.Equal(JsonValueKind.Null, Assert.Single(visits.EnumerateArray())[2].ValueKind);
    }

    [Fact(DisplayName = "AC-2701.3 people 줄은 세 칸 [차트번호, 생년월일|null, 주소 앞부분|null]이고 이름·전화·번지는 답에 없다")]
    public void PeopleJson()
    {
        using var rig = StatsFake.Clinic();
        var json = Reply(rig);
        var people = Json.Parse(json).GetProperty("people");

        Assert.Equal(new[]
        {
            new[] { StatsFake.Chart(1), "19800101", "가짜도 가짜시 가짜구 가짜동" },
            new[] { StatsFake.Chart(2), "null", "null" },
        }, Table(people));
        Assert.All(people.EnumerateArray(), person =>
        {
            Assert.Equal(3, person.GetArrayLength());
            Assert.Equal(JsonValueKind.String, person[0].ValueKind);
        });
        Assert.Equal(JsonValueKind.Null, people[1][1].ValueKind);
        Assert.Equal(JsonValueKind.Null, people[1][2].ValueKind);

        Assert.DoesNotContain(Fake.Name, json);
        Assert.DoesNotContain(Fake.Phone, json);
        Assert.DoesNotContain(StatsExtraFake.HouseNumber, json);
        Assert.DoesNotContain("가짜빌라", json);
    }

    [Fact(DisplayName = "AC-2701.4 doctors 줄은 두 칸 [코드, 이름|null]이고 visits·doctorDays의 진료의 코드가 모두 있다")]
    public void DoctorsJson()
    {
        using var rig = StatsFake.Clinic();
        rig.Session.Answer(StatsSql.DoctorNamesSql, _ => new[] { new object?[] { "D001", " 가짜원장 가 ", "99991231" } });
        var root = Json.Parse(Reply(rig));
        var doctors = root.GetProperty("doctors");

        Assert.Equal(new[]
        {
            new[] { "D001", "가짜원장 가" },
            new[] { "D002", "null" },
        }, Table(doctors));
        Assert.Equal(JsonValueKind.Null, doctors[1][1].ValueKind);

        var codes = doctors.EnumerateArray().Select(d => d[0].GetString()).ToArray();
        Assert.All(root.GetProperty("visits").EnumerateArray().Where(v => v[4].ValueKind != JsonValueKind.Null), v => Assert.Contains(v[4].GetString(), codes));
        Assert.All(root.GetProperty("doctorDays").EnumerateArray(), d => Assert.Contains(d[1].GetString(), codes));
    }

    [Fact(DisplayName = "AC-2701.5 doctorDays 줄은 [수납일, 진료의 코드, 총진료비(원 단위 정수)]이다")]
    public void DoctorDaysJson()
    {
        using var rig = StatsFake.Clinic();
        rig.Session.Answer(StatsSql.DoctorMoneyNormalSql, _ => new[]
        {
            new object?[] { "20260901", "D001", 50000.9m },
            new object?[] { "20260905", "D002", -300.5m },
        });
        var days = Json.Parse(Reply(rig)).GetProperty("doctorDays");

        Assert.Equal(new[]
        {
            new[] { "20260901", "D001", "50000" },
            new[] { "20260901", "D002", "1000" },
            new[] { "20260905", "D002", "-300" },
        }, Table(days));
        Assert.All(days.EnumerateArray(), day =>
        {
            Assert.Equal(3, day.GetArrayLength());
            Assert.Equal(JsonValueKind.String, day[0].ValueKind);
            Assert.Equal(JsonValueKind.String, day[1].ValueKind);
            Assert.Equal(JsonValueKind.Number, day[2].ValueKind);
            Assert.True(day[2].TryGetInt64(out _));
        });
    }

    [Fact(DisplayName = "AC-2701.7 새 자료는 보고 네 벌을 읽은 뒤 같은 세션에서 읽고, 지금 읽기 차례(진료 줄 → … → 보고)는 그대로다")]
    public void ReadAfterReport()
    {
        using var rig = StatsFake.Clinic();
        Reply(rig);
        var sqls = rig.Session.Sqls.ToList();

        Assert.Equal(new[]
        {
            Sql.ScopesSql, Sql.InstitutionSql,
            StatsSql.HistoryGuardSql, StatsSql.VisitRowsSql, StatsSql.PatientDaysSql, StatsSql.VisitSummarySql, StatsSql.VisitDaysSql, StatsSql.CodeNamesSql,
            Sql.SnapshotStateSql,
        }, sqls.Take(9));
        var at = sqls.IndexOf(StatsSql.VisitLinesSql);
        Assert.Equal(StatsSql.FinanceReceivableSql, sqls[at - 1]); // 보고 마지막 벌의 마지막 SQL
        Assert.DoesNotContain(sqls.Take(at), sql => StatsSql.Sections.Contains(sql));
        Assert.Equal(SectionOrder, sqls.Skip(at));
        Assert.Equal(1, rig.Session.Disposed);
    }

    public static IEnumerable<object[]> EachSql() => Enumerable.Range(0, 13).Select(i => new object[] { i });

    [Theory(DisplayName = "AC-2701.1 AC-6106.1 AC-9902.1 AC-10018.2 AC-10901.1 새 자료 SQL이 하나라도 실패하면(환자·날 금액 둘·처방 양 줄·v7 넷·v8 머문 시간 줄 포함) 반쪽 자료 없이 E-BIT-READ-FAILED만 보낸다")]
    [MemberData(nameof(EachSql))]
    public void AnySectionSqlFails(int index)
    {
        using var rig = StatsFake.Clinic();
        rig.Session.Fail(SectionOrder[index], BitErrors.ReadFailed);
        StatsRowsTests.AssertOnlyError(StatsRowsTests.Handle(rig, September), "E-BIT-READ-FAILED");
        Assert.Equal(1, rig.Session.Disposed);
    }

    [Fact(DisplayName = "AC-2701.1 접수 줄이 700,000줄을 넘으면 E-STATS-TOO-BIG만 보낸다(chunk 없음)")]
    public void TooManyVisitLines()
    {
        using var rig = StatsFake.Clinic();
        rig.Session.Answer(StatsSql.VisitLinesSql, _ => StatsExtraFake.ManyLines(StatsRows.MaxRows + 1));
        StatsRowsTests.AssertOnlyError(StatsRowsTests.Handle(rig, September), "E-STATS-TOO-BIG");
        Assert.DoesNotContain(StatsSql.PeopleSql, rig.Session.Sqls);
        Assert.Equal(1, rig.Session.Disposed);
    }

    [Fact(DisplayName = "AC-6106.6 환자·날 금액 줄(pays)이 700,000줄을 넘으면 다른 줄과 같이 E-STATS-TOO-BIG만 보낸다(chunk 없음 — 웹이 답 전체를 모양 오류로 거절하지 않게)")]
    public void TooManyPays()
    {
        using var rig = StatsFake.Clinic();
        rig.Session.Answer(StatsPayFake.NormalSql, args => StatsExtraFake.ManyPays(StatsRows.MaxRows + 1, (string?)args["@day"]));
        StatsRowsTests.AssertOnlyError(StatsRowsTests.Handle(rig, September), "E-STATS-TOO-BIG");
        Assert.Equal(1, rig.Session.Disposed);
    }
}
