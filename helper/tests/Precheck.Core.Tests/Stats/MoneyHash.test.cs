using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text.Json;
using System.Text.RegularExpressions;
using Precheck.Core.Bit;
using Precheck.Core.Revenue;
using Precheck.Core.Stats;
using Precheck.Core.Sunap;
using Precheck.Core.Tests.Bit;
using Precheck.Core.Tests.BitReadSpeed;
using Precheck.Core.Tests.Protocol;
using Precheck.Core.Tests.Revenue;
using Xunit;

namespace Precheck.Core.Tests.Stats;

/// <summary>
/// 정상수납 매출 셋(원장님·환자·비급여, spec stats-board REQ-10041)의 글. StatsSql 상수와 따로 적어 못 박는다:
/// 0.18.0 글(보고 FinanceNormalSql에서 NativeRows 줄 머리 · 끝 SELECT 두 곳만 바꾼 글) 끝에 ` OPTION (HASH JOIN)`을 한 번 붙인다.
/// 환자·날 금액 · 비급여 글은 StatsPayFake.NormalSql · StatsBoardFake.NonPayNormalSql이 같은 끝을 붙여 둔다(StatsExtra.test.cs).
/// </summary>
internal static class MoneyHashFake
{
    public const string Hint = " OPTION (HASH JOIN)";
    public const string DoctorRowStart = "SELECT p.OrpOcmNum,p.OrpChtNum,RTRIM(p.OrpDtrCod) DoctorId,LEFT(p.OrpAccDte,8) PaidDay,p.OrpTotAmt";
    public const string DoctorTail = "SELECT PaidDay,DoctorId,SUM(OrpTotAmt) FROM NativeRows GROUP BY PaidDay,DoctorId";

    /// <summary>0.18.0까지의 정상수납 셋 글(끝 힌트 없음). 이 글은 이제 관문을 지나지 못한다(AC-10041.3).</summary>
    public static readonly string DoctorNormalOld = Regrouped(DoctorRowStart, DoctorTail);

    public static readonly string PayNormalOld = Regrouped(StatsPayFake.RowStartByPatientDay, StatsPayFake.Tail);

    public static readonly string NonPayNormalOld = Regrouped(StatsPayFake.RowStartByPatientDay, StatsBoardFake.NonPayTail);

    /// <summary>0.18.1 정상수납 날·원장님 금액 글.</summary>
    public static readonly string DoctorNormalSql = DoctorNormalOld + Hint;

    private static string Regrouped(string rowStart, string tail)
    {
        var text = StatsSql.FinanceNormalSql.Replace(StatsPayFake.RowStart, rowStart);
        return text.Substring(0, text.LastIndexOf("SELECT SUM(", StringComparison.Ordinal)) + tail;
    }
}

/// <summary>
/// REQ-10041 정상수납 셋 글은 원본 사본 글 + 끝 ` OPTION (HASH JOIN)` 한 덩어리다(design.md §26). 이 서버 시험은 글자 · 매개변수 · 관문만 본다.
/// 속도와 결과가 같음은 의원 비트 DB 실측으로 봤다(아홉 문장 · 여섯 달 + 하루, 줄마다 같음, 321초 → 8초).
/// </summary>
public class MoneyHashSqlTests
{
    private const string Hint = " OPTION (HASH JOIN)";
    private const string NormalCopy = "report-finance-normal.sql";
    private const string ReceivableCopy = "report-finance-receivable.sql";
    private const string MoneyRowStart = "SELECT p.OrpOcmNum,p.OrpChtNum,p.OrpTotAmt";
    private const string MoneyShape = "@day:Char(8) @nextDay:Char(8) @hospital:VarChar(32)";

    private static readonly Regex HashWord = new Regex(@"\bHASH\b", RegexOptions.IgnoreCase);
    private static readonly Regex OptionWord = new Regex(@"\bOPTION\b", RegexOptions.IgnoreCase);

    public static IEnumerable<object[]> Kinds() => new[] { new object[] { "doctor" }, new object[] { "pay" }, new object[] { "nonPay" } };

    private static string Normal(string kind) => kind switch
    {
        "doctor" => StatsSql.DoctorMoneyNormalSql,
        "pay" => StatsSql.PatientPayNormalSql,
        _ => StatsSql.NonPayNormalSql,
    };

    private static string Receivable(string kind) => kind switch
    {
        "doctor" => StatsSql.DoctorMoneyReceivableSql,
        "pay" => StatsSql.PatientPayReceivableSql,
        _ => StatsSql.NonPayReceivableSql,
    };

    /// <summary>시험이 따로 적은 0.18.1 글.</summary>
    private static string Fake(string kind) => kind switch
    {
        "doctor" => MoneyHashFake.DoctorNormalSql,
        "pay" => StatsPayFake.NormalSql,
        _ => StatsBoardFake.NonPayNormalSql,
    };

    /// <summary>0.18.0 글(끝 힌트 없음).</summary>
    private static string Old(string kind) => kind switch
    {
        "doctor" => MoneyHashFake.DoctorNormalOld,
        "pay" => MoneyHashFake.PayNormalOld,
        _ => MoneyHashFake.NonPayNormalOld,
    };

    private static (string RowStart, string Tail) Parts(string kind) => kind switch
    {
        "doctor" => (MoneyHashFake.DoctorRowStart, MoneyHashFake.DoctorTail),
        "pay" => (StatsPayFake.RowStartByPatientDay, StatsPayFake.Tail),
        _ => (StatsPayFake.RowStartByPatientDay, StatsBoardFake.NonPayTail),
    };

    private static string[] Normals() => new[] { StatsSql.DoctorMoneyNormalSql, StatsSql.PatientPayNormalSql, StatsSql.NonPayNormalSql };

    private static string Squash(string sql) => Regex.Replace(sql, @"\s+", " ").Trim();

    private static string Shape(IEnumerable<SqlParam> parameters) =>
        string.Join(" ", parameters.Select(p => p.Name + ":" + p.Kind + "(" + p.Size + ")"));

    private static int Count(string text, string part) => FirstVisitJoin.Count(text, part);

    private static Dictionary<string, object?> MoneyArgs() => new Dictionary<string, object?>
    {
        ["@day"] = "20260901",
        ["@nextDay"] = "20261001",
        ["@hospital"] = "SYNTHETIC",
    };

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

    /// <summary>사본 글: 머리의 설명 주석 줄만 뺀다(StatsSql.test.cs와 같은 규칙), 연결 조건 한 가지(FirstVisitJoin)를 바꾼 뒤 공백을 한 칸으로 줄인다.</summary>
    private static string Copy(string file)
    {
        var text = string.Join("\n", File.ReadAllLines(Path.Combine(OriginalDirectory(), file)).SkipWhile(line => line.TrimStart().StartsWith("--", StringComparison.Ordinal)));
        return Squash(FirstVisitJoin.ApplyTo(file, text));
    }

    /// <summary>원본 사본에서 NativeRows 줄 머리 · 끝 SELECT 두 곳만 바꾼 글(AC-2701.5 · AC-6106.1 · AC-10018.2).</summary>
    private static string Regrouped(string file, string kind)
    {
        var (rowStart, tail) = Parts(kind);
        var original = Copy(file);
        Assert.Equal(1, Count(original, MoneyRowStart));
        Assert.EndsWith("FROM NativeRows;", original);
        return original.Substring(0, original.LastIndexOf("SELECT SUM(", StringComparison.Ordinal)).Replace(MoneyRowStart, rowStart) + tail;
    }

    [Theory(DisplayName = "AC-10041.1 정상수납 셋(원장님·환자·비급여)은 원본 FinanceNormal 사본에서 NativeRows 줄 머리 · 끝 SELECT 두 곳만 바꾼 글 맨 끝에 ' OPTION (HASH JOIN)'이 정확히 한 번 붙은 글이고 그 밖의 HASH · OPTION 낱말과 ; · 주석은 없다")]
    [MemberData(nameof(Kinds))]
    public void NormalIsCopyPlusHashHint(string kind)
    {
        var sql = Normal(kind);
        var (_, tail) = Parts(kind);

        Assert.Equal(Regrouped(NormalCopy, kind) + Hint, Squash(sql));
        Assert.Equal(Fake(kind), sql);
        Assert.EndsWith(tail + Hint, sql, StringComparison.Ordinal);
        Assert.Single(HashWord.Matches(sql));
        Assert.Single(OptionWord.Matches(sql));
        Assert.Equal(1, Count(sql, "OPTION (HASH JOIN)"));
        Assert.DoesNotContain(";", sql);
        Assert.DoesNotContain("--", sql);
        Assert.DoesNotContain("/*", sql);
        // 힌트를 뗀 글은 0.18.0 글 그대로다
        Assert.Equal(Old(kind), sql.Substring(0, sql.Length - Hint.Length));
    }

    [Fact(DisplayName = "AC-10041.1 끝 힌트는 StatsSql의 const 글 HashHint ' OPTION (HASH JOIN)' 하나다(static readonly면 셋을 만들 때 아직 null이라 힌트가 소리 없이 빈다, design.md §26)")]
    public void HashHintIsConst()
    {
        var field = typeof(StatsSql).GetField("HashHint", BindingFlags.NonPublic | BindingFlags.Static);
        Assert.NotNull(field);
        Assert.True(field!.IsLiteral);
        Assert.Equal(Hint, field.GetRawConstantValue());
    }

    [Theory(DisplayName = "AC-10041.1 AC-10041.2 미수입금 셋(원장님·환자·비급여)은 지금 글 그대로다: 원본 FinanceReceivable 사본에서 두 곳만 바꾼 글이고 HASH · OPTION 낱말이 없다")]
    [MemberData(nameof(Kinds))]
    public void ReceivableIsUnchanged(string kind)
    {
        var sql = Receivable(kind);
        Assert.Equal(Regrouped(ReceivableCopy, kind), Squash(sql));
        Assert.DoesNotMatch(HashWord, sql);
        Assert.DoesNotMatch(OptionWord, sql);
    }

    [Fact(DisplayName = "AC-10041.2 정상수납 셋 밖의 통계 · 매출 · 수납 허용 문장(미수입금 셋 · 보고 FinanceNormalSql · FinanceReceivableSql · 매출 탭 FinanceNormal 등)에는 OPTION 낱말이 없다")]
    public void OtherStatementsHaveNoOption()
    {
        var normals = Normals();
        var others = Sql.All.Concat(StatsSql.All).Concat(StatsSql.Sections).Concat(RevenueSql.Parameters.Keys).Concat(SunapSql.All)
            .Where(sql => !normals.Contains(sql)).Distinct().ToArray();
        foreach (var named in new[]
        {
            StatsSql.DoctorMoneyReceivableSql, StatsSql.PatientPayReceivableSql, StatsSql.NonPayReceivableSql,
            StatsSql.FinanceNormalSql, StatsSql.FinanceReceivableSql, RevenueSql.FinanceNormal, RevenueSql.FinanceReceivable,
            StatsSql.VisitLinesSql, StatsSql.PatientDaysSql,
        })
        {
            Assert.Contains(named, others);
        }
        Assert.Equal(StatsSql.Sections.Count - 3, StatsSql.Sections.Count(sql => others.Contains(sql)));
        foreach (var sql in others) Assert.DoesNotMatch(OptionWord, sql);
    }

    [Fact(DisplayName = "AC-10041.3 정상수납 셋의 매개변수 표는 @day:Char(8) @nextDay:Char(8) @hospital:VarChar(32) 그대로이고 StatsSql.IsAllowed · Sql.IsAllowed · ReadOnlyGuard.Require를 지나며 StatsSql.Sections에 있고 StatsSql.All · 청구 Sql.All에는 없다")]
    public void NormalsPassTheGuard()
    {
        foreach (var sql in Normals())
        {
            Assert.Equal(MoneyShape, Shape(StatsSql.ParametersOf(sql)));
            Assert.Same(StatsSql.ParametersOf(sql), Sql.ParametersOf(sql));
            Assert.True(StatsSql.IsAllowed(sql));
            Assert.True(Sql.IsAllowed(sql));
            ReadOnlyGuard.Require(sql, MoneyArgs());
            Assert.Contains(sql, StatsSql.Sections);
            Assert.DoesNotContain(sql, StatsSql.All);
            Assert.DoesNotContain(sql, Sql.All);

            // 문장에 나오는 @이름 = 매개변수 표의 이름(힌트가 매개변수를 더하지 않는다)
            var used = Regex.Matches(sql, @"@[A-Za-z][A-Za-z0-9]*").Cast<Match>().Select(m => m.Value).Distinct().OrderBy(n => n, StringComparer.Ordinal);
            Assert.Equal(new[] { "@day", "@hospital", "@nextDay" }, used);
        }
        // 기간(@from) 매개변수 섞기는 막는다
        var withFrom = MoneyArgs();
        withFrom["@from"] = "202609010000";
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(StatsSql.NonPayNormalSql, withFrom)).Code);
    }

    [Theory(DisplayName = "AC-10041.3 힌트를 뺀 옛 글(끝 ' OPTION (HASH JOIN)' 없는 0.18.0 글)과 힌트를 두 번 단 글은 관문을 지나지 못한다(E-BIT-READ-FAILED)")]
    [MemberData(nameof(Kinds))]
    public void OldTextIsRejected(string kind)
    {
        foreach (var sql in new[] { Old(kind), Normal(kind) + Hint, Old(kind) + "  OPTION (HASH JOIN)" })
        {
            Assert.False(StatsSql.IsAllowed(sql));
            Assert.False(Sql.IsAllowed(sql));
            Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(sql, MoneyArgs())).Code);
        }
    }
}

/// <summary>
/// REQ-10041 AC-10041.4 바뀐 것은 SQL 글뿐이다: 정상수납 셋을 부르는 차례 · 매개변수 · 시간 제한 · 답 읽기는 그대로다.
/// 가짜 DB는 문장 글자로 답을 고르므로, 시험이 따로 적은 힌트 단 글(MoneyHashFake · StatsPayFake · StatsBoardFake)로 부른 것을 본다.
/// </summary>
public class MoneyHashReadTests
{
    private const string Hint = " OPTION (HASH JOIN)";
    private const string September = "{\"from\":\"2026-09-01\",\"to\":\"2026-09-30\"}";

    private static readonly string[] Normals = { MoneyHashFake.DoctorNormalSql, StatsPayFake.NormalSql, StatsBoardFake.NonPayNormalSql };

    private static string Cell(long value) => value.ToString(CultureInfo.InvariantCulture);

    private static string[][] Table(JsonElement array) =>
        array.EnumerateArray().Select(line => line.EnumerateArray().Select(item => item.ToString()).ToArray()).ToArray();

    private static string[] Windows(FakeDb db, string sql) =>
        db.Calls.Where(call => call.Sql == sql).Select(call => (string?)call.Args["@day"] + " " + (string?)call.Args["@nextDay"]).ToArray();

    [Fact(DisplayName = "AC-10041.4 StatsExtra는 정상수납 셋을 힌트 단 글로 지금과 같은 차례(달마다 정상수납 → 미수입금)·매개변수(@day·@nextDay·@hospital)·150초로 부르고 답(doctorDays·pays·nonPays 값·차례)은 지금과 같다")]
    public void StatsExtraCallsAndAnswersAreUnchanged()
    {
        var db = new FakeDb();
        StatsExtraFake.Answer(db);
        db.Answer(MoneyHashFake.DoctorNormalSql, args => new[] { new object?[] { (string?)args["@day"], "D001 ", 50000m } });
        var result = StatsExtra.Read(db, Synthetic.Scope, "2026-09-15", "2026-10-20");

        string[] Months(string normal, string receivable) => new[] { normal, receivable, normal, receivable };
        Assert.Equal(
            new[] { StatsSql.VisitLinesSql, StatsSql.PeopleSql }
                .Concat(Months(MoneyHashFake.DoctorNormalSql, StatsSql.DoctorMoneyReceivableSql))
                .Append(StatsSql.DoctorNamesSql)
                .Concat(Months(StatsPayFake.NormalSql, StatsPayFake.ReceivableSql))
                .Append(StatsDoseFake.Sql).Append(StatsBoardFake.SexSql).Append(StatsBoardFake.DxSql)
                .Concat(Months(StatsBoardFake.NonPayNormalSql, StatsBoardFake.NonPayReceivableSql))
                .Append(StatsStayFake.Sql), // v8 머문 시간 줄(spec new-stay AC-10901.1)은 맨 끝에 한 번
            db.Sqls);
        var windows = new[] { "20260915 20261001", "20261001 20261021" };
        foreach (var sql in Normals)
        {
            Assert.EndsWith(Hint, sql, StringComparison.Ordinal);
            Assert.Equal(windows, Windows(db, sql));
        }
        Assert.All(db.Calls.Where(call => Normals.Contains(call.Sql)), call =>
        {
            Assert.Equal(3, call.Args.Count);
            Assert.Equal(Synthetic.Scope, call.Args["@hospital"]);
            Assert.Equal(TimeSpan.FromSeconds(150), call.Timeout);
            ReadOnlyGuard.Require(call.Sql, call.Args);
        });
        // 미수입금 셋은 힌트 없는 지금 글이다
        Assert.All(new[] { StatsSql.DoctorMoneyReceivableSql, StatsPayFake.ReceivableSql, StatsBoardFake.NonPayReceivableSql },
            sql => Assert.DoesNotContain("OPTION", sql, StringComparison.Ordinal));

        Assert.Equal(new[]
        {
            new[] { "20260915", "D001", "50000" }, new[] { "20260915", "D002", "1000" },
            new[] { "20261001", "D001", "50000" }, new[] { "20261001", "D002", "1000" },
        }, result.DoctorDays.Select(d => new[] { d.Day, d.Doctor, Cell(d.Amount) }));
        Assert.Equal(new[]
        {
            new[] { StatsFake.Chart(1), "20260915", "30000" }, new[] { StatsFake.Chart(1), "20261001", "30000" },
            new[] { StatsFake.Chart(2), "20260915", "2000" }, new[] { StatsFake.Chart(2), "20261001", "2000" },
        }.OrderBy(line => line[0], StringComparer.Ordinal).ThenBy(line => line[1], StringComparer.Ordinal),
            result.Pays.Select(p => new[] { p.Chart, p.Day, Cell(p.Amount) }));
        Assert.Equal(new[]
        {
            new[] { StatsFake.Chart(1), "20260915", "12000" }, new[] { StatsFake.Chart(1), "20261001", "12000" },
            new[] { StatsFake.Chart(2), "20260915", "500" }, new[] { StatsFake.Chart(2), "20261001", "500" },
        }, result.NonPays.Select(p => new[] { p.Chart, p.Day, Cell(p.Amount) }));
    }

    [Fact(DisplayName = "AC-10041.4 stats.rows 답은 지금과 같다: v 8(spec new-stay AC-10901.3, v7 열쇠 뒤 맨 끝에 stays) · 열쇠 차례 그대로, doctorDays · pays · nonPays 값 그대로이고 세션이 부른 정상수납 셋은 모두 힌트 단 글이다")]
    public void StatsRowsReplyIsUnchanged()
    {
        using var rig = StatsFake.Clinic();
        rig.Session.Answer(MoneyHashFake.DoctorNormalSql, args => new[] { new object?[] { (string?)args["@day"], "D001 ", 50000m } });
        var root = Json.Parse(StatsRowsTests.Assemble(StatsRowsTests.Handle(rig, September)));

        Assert.Equal(8, root.GetProperty("v").GetInt32());
        Assert.Equal(
            new[] { "v", "from", "to", "summary", "days", "patientDays", "codes", "rows", "report", "visits", "people", "doctors", "doctorDays", "pays", "doses", "sexes", "dx", "nonPays", "stays" },
            Json.Keys(root));
        Assert.Equal(new[] { new[] { "20260901", "D001", "50000" }, new[] { "20260901", "D002", "1000" } }, Table(root.GetProperty("doctorDays")));
        Assert.Equal(new[] { new[] { StatsFake.Chart(1), "20260901", "30000" }, new[] { StatsFake.Chart(2), "20260901", "2000" } }, Table(root.GetProperty("pays")));
        Assert.Equal(new[] { new[] { StatsFake.Chart(1), "20260901", "12000" }, new[] { StatsFake.Chart(2), "20260901", "500" } }, Table(root.GetProperty("nonPays")));

        foreach (var sql in Normals) Assert.Single(rig.Session.Sqls, called => called == sql);
        Assert.DoesNotContain(rig.Session.Sqls, called => called == MoneyHashFake.DoctorNormalOld || called == MoneyHashFake.PayNormalOld || called == MoneyHashFake.NonPayNormalOld);
    }

    [Fact(DisplayName = "AC-10041.4 매출 탭 revenue.days 어림 합(RevenueDays.Rough)도 힌트 단 DoctorMoneyNormalSql을 음수인 날의 금액 문장 넷 뒤 · 미수입금 앞에 그날 @day·@nextDay·@hospital · 90초로 부르고 roughTotal 값은 지금과 같다")]
    public void RevenueRoughIsUnchanged()
    {
        var db = RevenueFake.Quiet(new FakeDb());
        RevenueFake.RowOn(db, RevenueSql.FinanceNormal, "20261031", RevenueFake.NegativeCash, RevenueFake.Normal);
        db.Answer(MoneyHashFake.DoctorNormalSql, args => new[]
        {
            new object?[] { args["@day"], "D001", 700000.9m },
            new object?[] { args["@day"], "D002", 300000.5m },
        });
        var days = RevenueDays.Read(db, Synthetic.Scope, new DateTime(2026, 10, 30), new DateTime(2026, 11, 1)).Days;

        var calls = RevenueFake.CallsOn(db, "20261101");
        Assert.Equal(
            new[]
            {
                RevenueSql.FinanceNormal, RevenueSql.FinanceReceivable, RevenueSql.FinanceNormalExtra, RevenueSql.FinanceReceivableExtra,
                MoneyHashFake.DoctorNormalSql, StatsSql.DoctorMoneyReceivableSql, RevenueSql.Patients,
            },
            calls.Select(call => call.Sql));
        Assert.Equal(StatsSql.DoctorMoneyNormalSql, calls[4].Sql);
        Assert.EndsWith(Hint, calls[4].Sql, StringComparison.Ordinal);
        Assert.DoesNotContain("OPTION", calls[5].Sql, StringComparison.Ordinal);
        foreach (var call in calls.Skip(4).Take(2))
        {
            Assert.Equal(3, call.Args.Count);
            Assert.Equal("20261031", call.Args["@day"]);
            Assert.Equal("20261101", call.Args["@nextDay"]);
            Assert.Equal(Synthetic.Scope, call.Args["@hospital"]);
            Assert.Equal(TimeSpan.FromSeconds(90), call.Timeout);
        }
        // 음수가 아닌 날은 어림 합 문장을 부르지 않는다
        Assert.DoesNotContain(RevenueFake.CallsOn(db, "20261031"), call => call.Sql == MoneyHashFake.DoctorNormalSql);
        Assert.DoesNotContain(RevenueFake.CallsOn(db, "20261102"), call => call.Sql == MoneyHashFake.DoctorNormalSql);

        Assert.True(days[1].Unconfirmed);
        Assert.Equal(RevenueFake.Rough, days[1].RoughTotal);
        Assert.Null(days[0].RoughTotal);
        Assert.Null(days[2].RoughTotal);
    }
}
