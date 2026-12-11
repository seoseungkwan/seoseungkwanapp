using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Precheck.Core.Bit;
using Precheck.Core.Contact;
using Precheck.Core.Protocol;
using Precheck.Core.Tests.Bit;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Contact.Read;

/// <summary>
/// spec revisit-sync REQ-9714: contact.targets kind 'lastvisit'(마지막 내원 줄, LastVisitTargets.Build)과 SQL(ListSql.LastVisitSql).
/// 비트 DB는 가짜(FakeSession)라 SQL의 뜻은 문장 글자로 못 박는다. 가짜 오늘은 2026-10-30(Synthetic.Today).
/// 값은 모두 지어낸 것이다(차트번호 9로 시작하는 6자리, 처방코드 A49·B12·C01·R01…, 처방 이름 '가짜주사약').
/// </summary>
public class LastVisitTargetsTests
{
    private static string Squash(string sql) => Regex.Replace(sql, @"\s+", " ").Trim();

    private static int Count(string text, string part)
    {
        var n = 0;
        for (var at = text.IndexOf(part, StringComparison.Ordinal); at >= 0; at = text.IndexOf(part, at + part.Length, StringComparison.Ordinal)) n++;
        return n;
    }

    private static string Shape(string sql) => string.Join(" ", Sql.ParametersOf(sql).Select(p => p.Name + ":" + p.Kind + "(" + p.Size + ")"));

    private static string Hospital(string alias) =>
        "EXISTS(SELECT 1 FROM dbo.DepMst d WHERE d.DepCod=" + alias + ".OcmDepCod AND d.DepHspNum=@hospital AND LEFT(" + alias + ".OcmAcpDtm,8) BETWEEN d.DepAdpDte AND d.DepExpDte)";

    private static string Counted(string alias) =>
        alias + ".OcmPatTyp='O' AND " + alias + ".OcmComStt IN ('WN','HN','TN','PN') AND " + alias + ".OcmRsuYon<>'O'";

    private static string Between(string text, string start, string end)
    {
        var from = text.IndexOf(start, StringComparison.Ordinal);
        Assert.True(from >= 0, start + " 없음");
        var to = text.IndexOf(end, from + start.Length, StringComparison.Ordinal);
        Assert.True(to >= 0, end + " 없음");
        return text.Substring(from, to - from);
    }

    // ── AC-9714.1 읽기: 기간 검사 → 등록 확인 → SQL 하나 → 환자마다 한 줄 ─────────────

    [Fact(DisplayName = "AC-9714.1 lastvisit: 등록 병원 확인 뒤 SQL 하나(마지막 내원 from~to·내일 0시 @until·병원 범위, 150초), 답은 {v:1, kind:'lastvisit', from, to, today, rows}")]
    public void ReadsAfterHospitalCheck()
    {
        using var rig = new LastVisitRig();
        rig.Rows(LastVisitData.Row("900001", "20261030", 1, "A49", "가짜주사약"));
        var json = rig.Build("2024-10-31", "2026-10-30");

        Assert.Equal("lastvisit", LastVisitTargets.Kind);
        Assert.Equal(new[] { "v", "kind", "from", "to", "today", "rows" }, Json.Keys(json));
        Assert.Equal(1, json.GetProperty("v").GetInt32());
        Assert.Equal("lastvisit", json.GetProperty("kind").GetString());
        Assert.Equal("2024-10-31", json.GetProperty("from").GetString());
        Assert.Equal("2026-10-30", json.GetProperty("to").GetString());
        Assert.Equal("2026-10-30", json.GetProperty("today").GetString());
        Assert.Single(ListRig.Rows(json));

        Assert.Equal(new[] { Sql.ScopesSql, Sql.InstitutionSql, ListSql.LastVisitSql }, rig.Db.Sqls);
        var call = rig.Db.Calls[2];
        Assert.Equal("20241031", call.Args["@from"]);
        Assert.Equal("20261030", call.Args["@to"]);
        Assert.Equal("202610310000", call.Args["@until"]);   // 내일 0시: 오늘 접수까지 센다(장기 미방문과 다름)
        Assert.Equal(Synthetic.Scope, call.Args["@hospital"]);
        Assert.Equal(4, call.Args.Count);
        Assert.Equal(TimeSpan.FromSeconds(150), call.Timeout);
        Assert.Equal(1, rig.Db.Disposed);

        // 통계 화면·비트 로그인 창은 쓰지 않는다
        Assert.Empty(rig.Rig.Login.Calls);
        Assert.Empty(rig.Rig.Screens.Calls);
        Assert.Empty(rig.Rig.Screens.MenuReads);
    }

    [Fact(DisplayName = "AC-9714.1 lastvisit 줄: [차트번호, 마지막 내원일 YYYYMMDD, 내원한 날 수, 마지막 진료 처방 [[코드, 이름|null], …]] — 한 번 온 분·오늘 온 분도, 이름·전화 칸 없음, 처방은 처음 나온 차례로 겹침 없이")]
    public void Rows()
    {
        using var rig = new LastVisitRig();
        rig.Rows(
            LastVisitData.Row("900001    ", "20261030", 1, "A49", "가짜주사약 "),        // 오늘 처음 온 분
            LastVisitData.Row("900001    ", "20261030", 1, "b12", null),
            LastVisitData.Row("900001    ", "20261030", 1, "A49", "가짜주사약"),         // 같은 날 두 번째 접수의 같은 처방
            LastVisitData.Row("900002", "20250301", 2, null, null),                      // 처방 없음
            LastVisitData.Row("900003", "20260101", 3L, " c01 ", "  "),
            LastVisitData.Row("900004", " 20241031 ", 7, "  ", "가짜약"));               // 빈 처방 코드는 넘긴다
        var json = rig.Build("2024-10-31", "2026-10-30");

        Assert.Equal(new[]
        {
            "[\"900001\",\"20261030\",1,[[\"A49\",\"가짜주사약\"],[\"B12\",null]]]",
            "[\"900002\",\"20250301\",2,[]]",
            "[\"900003\",\"20260101\",3,[[\"C01\",null]]]",
            "[\"900004\",\"20241031\",7,[]]",
        }, ListRig.Rows(json));
        Assert.All(json.GetProperty("rows").EnumerateArray(), row => Assert.Equal(4, row.GetArrayLength()));
    }

    [Fact(DisplayName = "AC-9714.1 lastvisit: 마지막 진료 처방은 처음 나온 차례로 20개까지(코드 차례로 다시 늘어놓지 않음), 환자 줄이 떨어져 와도 한 줄·처음 나온 차례")]
    public void KeepsTwentyCodes()
    {
        using var rig = new LastVisitRig();
        var codes = Enumerable.Range(1, 25).Reverse().Select(n => "R" + n.ToString("00", CultureInfo.InvariantCulture)).ToArray();
        var rows = codes.Select(code => LastVisitData.Row("900005", "20260915", 4, code, "가짜약" + code)).ToList();
        rows.Insert(3, LastVisitData.Row("900002", "20260801", 1, "A49", null));
        rig.Rows(rows.ToArray());
        var json = rig.Build("2024-10-31", "2026-10-30");

        var lines = json.GetProperty("rows").EnumerateArray().ToList();
        Assert.Equal(2, lines.Count);
        Assert.Equal("900005", lines[0][0].GetString());
        var rx = lines[0][3].EnumerateArray().Select(cell => cell[0].GetString()).ToArray();
        Assert.Equal(codes.Take(20).ToArray(), rx);
        Assert.Equal("가짜약R25", lines[0][3][0][1].GetString());
        Assert.Equal("900002", lines[1][0].GetString());
        Assert.Equal(20, LastVisitTargets.MaxRx);
    }

    [Fact(DisplayName = "AC-9714.1 lastvisit 기간: to ≤ 오늘·1,100일 이하면 된다(오늘 끝 1,100일·오늘 하루·어제 하루)")]
    public void AcceptsPeriod()
    {
        var today = ListData.Day("2026-10-30");
        foreach (var (from, to) in new[]
        {
            (today.AddDays(-1099), today),
            (today, today),
            (today.AddDays(-1), today.AddDays(-1)),
        })
        {
            using var rig = new LastVisitRig();
            rig.Rows();
            var json = Protocol.Json.Parse(LastVisitTargets.Build(rig.Rig.Services, from, to));
            Assert.Equal(ClaimIso(from), json.GetProperty("from").GetString());
            Assert.Equal(ClaimIso(to), json.GetProperty("to").GetString());
            Assert.Empty(ListRig.Rows(json));
        }
        Assert.Equal(1100, LastVisitTargets.MaxDays);
    }

    private static string ClaimIso(DateTime day) => day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    [Fact(DisplayName = "AC-9714.1 lastvisit: 등록이 없으면 E-BIT-NOT-REGISTERED(비트를 건드리지 않음), 등록 병원과 다르면 E-BIT-HOSPITAL-MISMATCH(마지막 내원 SQL을 돌리지 않음)")]
    public void HospitalGateComesFirst()
    {
        using (var rig = new LastVisitRig(registered: false))
        {
            Assert.Equal("E-BIT-NOT-REGISTERED", Assert.Throws<BitException>(() => rig.Build("2024-10-31", "2026-10-30")).Code);
            Assert.False(rig.BitTouched);
        }
        using (var rig = new LastVisitRig())
        {
            rig.Rig.Registered(Synthetic.Registration(institution: Synthetic.OtherInstitution));
            rig.Rows();
            Assert.Equal("E-BIT-HOSPITAL-MISMATCH", Assert.Throws<BitException>(() => rig.Build("2024-10-31", "2026-10-30")).Code);
            Assert.DoesNotContain(ListSql.LastVisitSql, rig.Db.Sqls);
            Assert.Equal(1, rig.Db.Disposed);
        }
    }

    // ── AC-9714.2 틀린 기간 · 읽기 실패 ─────────────────────────────────────

    [Fact(DisplayName = "AC-9714.2 lastvisit: to > 오늘·from > to·1,100일 넘음이면 비트를 건드리지 않고 E-HELPER-BAD-MESSAGE")]
    public void RejectsBadPeriod()
    {
        var today = ListData.Day("2026-10-30");
        foreach (var (from, to) in new[]
        {
            (ListData.Day("2026-10-01"), ListData.Day("2026-10-31")),   // 끝이 내일
            (ListData.Day("2026-10-31"), ListData.Day("2026-10-31")),   // 내일 하루
            (ListData.Day("2026-10-02"), ListData.Day("2026-10-01")),   // 거꾸로
            (today.AddDays(-1100), today),                              // 1,101일
            (today.AddDays(-1101), today.AddDays(-1)),                  // 어제까지 1,101일
        })
        {
            using var rig = new LastVisitRig();
            var error = Assert.Throws<ProtocolException>(() => LastVisitTargets.Build(rig.Rig.Services, from, to));
            Assert.Equal("E-HELPER-BAD-MESSAGE", error.Code);
            Assert.False(rig.BitTouched);
            Assert.Empty(rig.Db.Calls);
        }
    }

    [Fact(DisplayName = "AC-9714.2 lastvisit: SQL 읽기 실패·300,000줄 넘음·칸 모자람·날 수가 숫자 아님·빈 차트번호면 E-BIT-READ-FAILED(자르지 않음), 세션은 닫는다")]
    public void ReadFailuresAreReadFailed()
    {
        var row = LastVisitData.Row("900001", "20260915", 3, "A49", "가짜주사약");
        var cases = new List<Action<LastVisitRig>>
        {
            rig => rig.Db.Fail(ListSql.LastVisitSql, "E-BIT-READ-FAILED"),
            rig => rig.Rows(Enumerable.Repeat(row, ContactTargets.MaxRows + 1).ToArray()),
            rig => rig.Rows(row.Take(4).ToArray()),
            rig => rig.Rows(LastVisitData.Row("900001", "20260915", "가상", "A49", null)),
            rig => rig.Rows(LastVisitData.Row("   ", "20260915", 3, "A49", null)),
        };
        foreach (var setUp in cases)
        {
            using var rig = new LastVisitRig();
            setUp(rig);
            Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => rig.Build("2024-10-31", "2026-10-30")).Code);
            Assert.Equal(1, rig.Db.Disposed);
        }
        Assert.Equal(300_000, ContactTargets.MaxRows);

        // 300,000줄은 자르지 않고 읽는다(한 분의 같은 처방이면 한 줄)
        using (var rig = new LastVisitRig())
        {
            rig.Rows(Enumerable.Repeat(row, ContactTargets.MaxRows).ToArray());
            Assert.Equal(new[] { "[\"900001\",\"20260915\",3,[[\"A49\",\"가짜주사약\"]]]" }, ListRig.Rows(rig.Build("2024-10-31", "2026-10-30")));
        }
        GC.Collect();
    }

    // ── AC-9714.1 SQL: 장기 미방문 꼴에서 Days>=2를 빼고 오늘 접수까지 · 이름·전화·주민번호 없음 ─────────────

    [Fact(DisplayName = "AC-9714.1 lastvisit SQL: 장기 미방문 SQL 꼴에서 Days>=2를 빼고 오늘 접수까지(@until = 내일 0시), 칸은 차트번호·마지막 내원일·날 수·처방코드·처방 이름, 처방은 같은 조건·차례")]
    public void SqlConditions()
    {
        var sql = Squash(ListSql.LastVisitSql);
        var lapsed = Squash(ListSql.LapsedSql);

        Assert.StartsWith("WITH AllVisits AS ( SELECT c.OcmNum VisitId,NULLIF(RTRIM(c.OcmChtNum),'') PatientId,LEFT(c.OcmAcpDtm,8) VisitDay,c.OcmAcpDtm VisitDtm FROM dbo.OcmInf c WHERE c.OcmAcpDtm<@until AND "
            + Counted("c") + " AND " + Hospital("c") + " ), ", sql, StringComparison.Ordinal);
        Assert.Contains("Patients AS ( SELECT PatientId,MAX(VisitDay) LastDay,COUNT(DISTINCT VisitDay) Days FROM AllVisits WHERE PatientId IS NOT NULL GROUP BY PatientId )", sql, StringComparison.Ordinal);
        Assert.Contains("LastVisits AS ( SELECT PatientId,LastDay,Days FROM Patients WHERE LastDay BETWEEN @from AND @to )", sql, StringComparison.Ordinal);
        Assert.DoesNotContain("Days>=", sql, StringComparison.Ordinal);
        Assert.DoesNotContain("@today", sql, StringComparison.Ordinal);

        // 센 접수·환자 셈·마지막 진료 처방 조건은 장기 미방문 SQL 글 그대로(오늘 0시 → 내일 0시, Lapsed → LastVisits만 다름)
        Assert.Equal(Between(lapsed, "WITH AllVisits AS (", "), Lapsed AS (").Replace("@today", "@until"), Between(sql, "WITH AllVisits AS (", "), LastVisits AS ("));
        Assert.Equal(Between(lapsed, "LastRx AS (", ") SELECT ").Replace("FROM Lapsed l", "FROM LastVisits l"), Between(sql, "LastRx AS (", ") SELECT "));
        Assert.Contains("LastRx AS ( SELECT v.PatientId,o.OdrCod,v.VisitDtm,v.VisitId,o.OdrSeq FROM LastVisits l INNER HASH JOIN AllVisits v ON v.PatientId=l.PatientId AND v.VisitDay=l.LastDay INNER LOOP JOIN dbo.OdrInf o ON o.OdrOcmNum=v.VisitId "
            + "WHERE o.OdrDelFlg='N' AND o.OdrCanYon='N' AND o.OdrOutCod<>'99' AND RTRIM(ISNULL(o.OdrCod,''))<>'' )", sql, StringComparison.Ordinal);

        // 칸 차례: 차트번호·마지막 내원일·날 수·처방코드·처방 이름(그날 쓰던 SeeMst 이름)
        Assert.Contains(") SELECT l.PatientId,l.LastDay,l.Days, UPPER(RTRIM(x.OdrCod)) RxCode, "
            + "(SELECT TOP 1 s.SeeKorNam FROM dbo.SeeMst s WHERE s.SeeOdrCod=x.OdrCod AND l.LastDay BETWEEN s.SeeAdpDte AND s.SeeExpDte ORDER BY s.SeeAdpDte DESC,s.SeeExpDte DESC) RxName "
            + "FROM LastVisits l LEFT HASH JOIN LastRx x ON x.PatientId=l.PatientId ORDER BY ", sql, StringComparison.Ordinal);
        Assert.EndsWith("ORDER BY l.PatientId,x.VisitDtm,x.VisitId,x.OdrSeq", sql, StringComparison.Ordinal);
        Assert.Equal(1, Count(sql, "d.DepHspNum=@hospital"));
        Assert.NotEqual(ListSql.LapsedSql, ListSql.LastVisitSql);
    }

    // ── spec list-sql-speed REQ-11202: 마지막 내원 SQL도 환자마다 다시 묶지 않게 ─────────────

    [Fact(DisplayName = "AC-11202.1 lastvisit SQL 이음: LastVisits↔AllVisits는 INNER HASH JOIN, 처방 OdrInf는 INNER LOOP JOIN, 끝 SELECT의 LastRx는 LEFT HASH JOIN")]
    public void LastVisitSqlJoinHints()
    {
        var sql = Squash(ListSql.LastVisitSql);

        Assert.Contains("FROM LastVisits l INNER HASH JOIN AllVisits v ON v.PatientId=l.PatientId AND v.VisitDay=l.LastDay INNER LOOP JOIN dbo.OdrInf o ON o.OdrOcmNum=v.VisitId ", sql, StringComparison.Ordinal);
        Assert.Contains("FROM LastVisits l LEFT HASH JOIN LastRx x ON x.PatientId=l.PatientId ORDER BY ", sql, StringComparison.Ordinal);
        Assert.Equal(2, Count(sql, "HASH JOIN"));
        Assert.Equal(1, Count(sql, "LOOP JOIN"));
    }

    [Fact(DisplayName = "AC-11202.2 lastvisit SQL: 이음 낱말 셋을 되돌리면 운영 판(dda9a3b0) 글과 한 글자도 같다")]
    public void LastVisitSqlSameAsLiveButHints()
    {
        var sql = ListSql.LastVisitSql;
        var reverted =
        sql.Replace("INNER HASH JOIN AllVisits v", "JOIN AllVisits v").Replace("INNER LOOP JOIN dbo.OdrInf o", "JOIN dbo.OdrInf o").Replace("LEFT HASH JOIN LastRx x", "LEFT JOIN LastRx x").Replace("\r\n", "\n");
        Assert.Equal(LiveLastVisitSql.Replace("\r\n", "\n"), reverted);
        Assert.Equal(ListSql.ParametersOf(ListSql.LastVisitSql).Select(p => p.Name), new[] { "@from", "@to", "@until", "@hospital" });
    }

    /// <summary>2026-12-11 운영 판(dda9a3b0)의 ListSql.LastVisitSql 글 그대로(list-sql-speed 전)</summary>
    private const string LiveLastVisitSql = @"WITH AllVisits AS (
 SELECT c.OcmNum VisitId,NULLIF(RTRIM(c.OcmChtNum),'') PatientId,LEFT(c.OcmAcpDtm,8) VisitDay,c.OcmAcpDtm VisitDtm
 FROM dbo.OcmInf c
 WHERE c.OcmAcpDtm<@until AND c.OcmPatTyp='O'
   AND c.OcmComStt IN ('WN','HN','TN','PN') AND c.OcmRsuYon<>'O'
   AND EXISTS(SELECT 1 FROM dbo.DepMst d WHERE d.DepCod=c.OcmDepCod AND d.DepHspNum=@hospital
               AND LEFT(c.OcmAcpDtm,8) BETWEEN d.DepAdpDte AND d.DepExpDte)
), Patients AS (
 SELECT PatientId,MAX(VisitDay) LastDay,COUNT(DISTINCT VisitDay) Days
 FROM AllVisits WHERE PatientId IS NOT NULL GROUP BY PatientId
), LastVisits AS (
 SELECT PatientId,LastDay,Days FROM Patients WHERE LastDay BETWEEN @from AND @to
), LastRx AS (
 SELECT v.PatientId,o.OdrCod,v.VisitDtm,v.VisitId,o.OdrSeq
 FROM LastVisits l JOIN AllVisits v ON v.PatientId=l.PatientId AND v.VisitDay=l.LastDay
 JOIN dbo.OdrInf o ON o.OdrOcmNum=v.VisitId
 WHERE o.OdrDelFlg='N' AND o.OdrCanYon='N' AND o.OdrOutCod<>'99' AND RTRIM(ISNULL(o.OdrCod,''))<>''
)
SELECT l.PatientId,l.LastDay,l.Days,
 UPPER(RTRIM(x.OdrCod)) RxCode,
 (SELECT TOP 1 s.SeeKorNam FROM dbo.SeeMst s WHERE s.SeeOdrCod=x.OdrCod AND l.LastDay BETWEEN s.SeeAdpDte AND s.SeeExpDte
  ORDER BY s.SeeAdpDte DESC,s.SeeExpDte DESC) RxName
FROM LastVisits l
LEFT JOIN LastRx x ON x.PatientId=l.PatientId
ORDER BY l.PatientId,x.VisitDtm,x.VisitId,x.OdrSeq";

    [Fact(DisplayName = "AC-9714.1 lastvisit SQL은 이름·전화·주민번호를 읽지 않는다: PbsInf·RsvInf 없음, 접수·처방·처방 이름 칸만, 주소·메모·생일 없음")]
    public void ReadsNoNameOrPhone()
    {
        string[] Columns(string sql, string prefix) =>
            Regex.Matches(sql, @"\b" + prefix + @"[A-Z][A-Za-z]*").Cast<Match>().Select(m => m.Value).Distinct().OrderBy(n => n, StringComparer.Ordinal).ToArray();

        var sql = ListSql.LastVisitSql;
        Assert.Empty(Columns(sql, "Pbs"));
        Assert.Empty(Columns(sql, "Rsv"));
        Assert.Equal(new[] { "OcmAcpDtm", "OcmChtNum", "OcmComStt", "OcmDepCod", "OcmInf", "OcmNum", "OcmPatTyp", "OcmRsuYon" }, Columns(sql, "Ocm"));
        Assert.Equal(new[] { "OdrCanYon", "OdrCod", "OdrDelFlg", "OdrInf", "OdrOcmNum", "OdrOutCod", "OdrSeq" }, Columns(sql, "Odr"));
        Assert.Equal(new[] { "SeeAdpDte", "SeeExpDte", "SeeKorNam", "SeeMst", "SeeOdrCod" }, Columns(sql, "See"));
        Assert.Equal(new[] { "DepAdpDte", "DepCod", "DepExpDte", "DepHspNum", "DepMst" }, Columns(sql, "Dep"));
        foreach (var dropped in new[] { "PatNam", "CelPhn", "PhnNum", "ResNum", "Adr", "Addr", "RefCmt", "RefMem", "BilCmt", "Emr", "Birth", "BirDte", "SexTyp", "Memo", "PbsInf" })
        {
            Assert.DoesNotContain(dropped, sql, StringComparison.OrdinalIgnoreCase);
        }
    }

    // ── AC-9714.2 허용 목록 글자 그대로만 돈다 ─────────────────────────────

    [Fact(DisplayName = "AC-9714.2 lastvisit SQL은 매개변수를 받는 SELECT 하나(; · 주석 · 쓰기·실행 낱말 없음)이고 ListSql.IsAllowed·Sql.IsAllowed·ReadOnlyGuard를 정해 둔 매개변수와 함께만 지난다(청구 Sql.All 밖)")]
    public void SqlIsGuardedSelect()
    {
        var forbidden = new Regex(@"\b(INSERT|UPDATE|DELETE|MERGE|EXEC|EXECUTE|DROP|ALTER|CREATE|TRUNCATE|INTO|GRANT|REVOKE|DENY|OPENROWSET|OPENQUERY|BULK|SHUTDOWN|DBCC|BACKUP|RESTORE|WAITFOR)\b|xp_|sp_", RegexOptions.IgnoreCase);
        var sql = ListSql.LastVisitSql;

        Assert.StartsWith("WITH ", sql, StringComparison.Ordinal);
        Assert.Contains(") SELECT ", Squash(sql), StringComparison.Ordinal);
        Assert.DoesNotContain(";", sql);
        Assert.DoesNotContain("--", sql);
        Assert.DoesNotContain("/*", sql);
        Assert.DoesNotMatch(forbidden, sql);
        Assert.True(ListSql.IsAllowed(sql));
        Assert.True(Sql.IsAllowed(sql));
        Assert.DoesNotContain(sql, Sql.All);

        // 문장에 나오는 @이름 = 매개변수 표의 이름
        var used = Regex.Matches(sql, @"@[A-Za-z][A-Za-z0-9]*").Cast<Match>().Select(m => m.Value).Distinct().OrderBy(n => n, StringComparer.Ordinal);
        Assert.Equal(Sql.ParametersOf(sql).Select(p => p.Name).OrderBy(n => n, StringComparer.Ordinal), used);
        Assert.Equal("@from:Char(8) @to:Char(8) @until:Char(12) @hospital:VarChar(32)", Shape(sql));
        Assert.Same(ListSql.ParametersOf(sql), Sql.ParametersOf(sql));

        // 고친 글은 막는다
        Assert.False(Sql.IsAllowed(sql + " "));
        Assert.False(ListSql.IsAllowed(sql + " "));
        Assert.False(ListSql.IsAllowed(sql.Replace("@hospital", "'X'")));
        Assert.False(ListSql.IsAllowed(sql.Replace("LastDay BETWEEN @from AND @to", "Days>=2 AND LastDay BETWEEN @from AND @to")));

        var args = new Dictionary<string, object?> { ["@from"] = "20241031", ["@to"] = "20261030", ["@until"] = "202610310000", ["@hospital"] = Synthetic.Scope };
        ReadOnlyGuard.Require(sql, args);

        // 표에 없는 매개변수·긴 값·빠진 값은 막는다
        var extra = new Dictionary<string, object?>(args) { ["@today"] = "202610300000" };
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(sql, extra)).Code);
        var longer = new Dictionary<string, object?>(args) { ["@from"] = "202410310000" };
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(sql, longer)).Code);
        var missing = new Dictionary<string, object?>(args);
        missing.Remove("@until");
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => ReadOnlyGuard.Require(sql, missing)).Code);

        // 지금 명단 SQL 둘은 그대로 허용 목록에 있다
        Assert.True(ListSql.IsAllowed(ListSql.LapsedSql));
        Assert.True(ListSql.IsAllowed(ListSql.ReservationsSql));
    }

    // ── AC-9714.1·9714.2 명령 contact.targets {kind:'lastvisit'} → chunk … end ─────────────

    [Fact(DisplayName = "AC-9714.1 contact.targets kind 'lastvisit'(명령 표 kind에 더함)은 마지막 내원 처리기로: 등록 확인 → SQL → chunk … end, 통계 화면·비트 로그인 없음, 기록은 명령 이름만")]
    public void CommandGoesToLastVisitReader()
    {
        using var rig = new LastVisitRig();
        rig.Rows(
            LastVisitData.Row("900001", "20261030", 1, "A49", "가짜주사약"),
            LastVisitData.Row("900001", "20261030", 1, "B12", null),
            LastVisitData.Row("900002", "20250301", 2, null, null));
        var json = Replies.Join(rig.Send("2024-10-31", "2026-10-30"));   // 24달 전 다음 날 ~ 오늘

        Assert.Equal("{\"v\":1,\"kind\":\"lastvisit\",\"from\":\"2024-10-31\",\"to\":\"2026-10-30\",\"today\":\"2026-10-30\",\"rows\":["
            + "[\"900001\",\"20261030\",1,[[\"A49\",\"가짜주사약\"],[\"B12\",null]]],"
            + "[\"900002\",\"20250301\",2,[]]]}", Replies.Canon(json));
        Assert.Equal(new[] { Sql.ScopesSql, Sql.InstitutionSql, ListSql.LastVisitSql }, rig.Db.Sqls);
        Assert.Empty(rig.Rig.Screens.Calls);
        Assert.Empty(rig.Rig.Screens.MenuReads);
        Assert.Empty(rig.Rig.Login.Calls);
        Assert.Equal(1, rig.Db.Disposed);
        Assert.Equal(new (string?, string?)[] { ("contact.targets", null) }, rig.Log);
    }

    [Fact(DisplayName = "AC-9714.1 다른 kind는 그대로: lapsed는 장기 미방문 SQL만, followup은 83·47 표만 읽고 lastvisit SQL은 돌지 않는다")]
    public void OtherKindsStay()
    {
        using (var rig = new LastVisitRig())
        {
            rig.Db.Answer(ListSql.LapsedSql, _ => new[] { ListData.Lapsed("900001", "가상환자01", "010-0000-0001", null, "20260915", 5, 1, "A49", "가짜주사약") });
            var json = Replies.JoinJson(rig.Send("2024-10-31", "2026-09-30", kind: "lapsed"));
            Assert.Equal("lapsed", json.GetProperty("kind").GetString());
            Assert.Equal(new[] { Sql.ScopesSql, Sql.InstitutionSql, ListSql.LapsedSql }, rig.Db.Sqls);
        }
        using (var rig = new LastVisitRig())
        {
            rig.Db.Answer(Sql.PeriodIdentitySql, _ => new[] { new object?[] { 1L, 0L } });
            rig.Db.Answer(Sql.UserPermissionsSql, _ => new[] { new object?[] { "전산자료 추출통계", "A" }, new object?[] { "처방별 환자 목록", "A" } });
            rig.Rig.Screens.Sheets[StatsScreens.Symptoms] = ContactData.Symptoms();
            rig.Rig.Screens.Sheets[StatsScreens.Prescriptions] = ContactData.Prescriptions();
            var json = Replies.JoinJson(rig.Send("2026-10-01", "2026-10-30", kind: "followup"));
            Assert.Equal("followup", json.GetProperty("kind").GetString());
            Assert.DoesNotContain(ListSql.LastVisitSql, rig.Db.Sqls);
        }
    }

    [Fact(DisplayName = "AC-9714.2 명령으로 불러도 막히면 error 하나만(chunk·end 없음): 틀린 기간·q 칸은 E-HELPER-BAD-MESSAGE(비트를 건드리지 않음), 읽기 실패는 E-BIT-READ-FAILED, 기록·답에 환자 값 없음")]
    public void CommandFailsWithOneError()
    {
        foreach (var args in new[]
        {
            "{\"kind\":\"lastvisit\",\"from\":\"2026-10-01\",\"to\":\"2026-10-31\"}",              // 끝이 내일
            "{\"kind\":\"lastvisit\",\"from\":\"2026-10-02\",\"to\":\"2026-10-01\"}",              // 거꾸로
            "{\"kind\":\"lastvisit\",\"from\":\"2023-10-25\",\"to\":\"2026-10-30\"}",              // 1,102일
            "{\"kind\":\"lastvisit\",\"from\":\"2024-10-31\",\"to\":\"2026-10-30\",\"q\":\"가상\"}", // q는 calfind만
        })
        {
            using var rig = new LastVisitRig();
            Assert.Equal("E-HELPER-BAD-MESSAGE", Replies.OnlyError(rig.SendArgs(args)));
            Assert.False(rig.BitTouched);
            Assert.Empty(rig.Db.Calls);
            Assert.Equal(new (string?, string?)[] { ("contact.targets", "E-HELPER-BAD-MESSAGE") }, rig.Log);
        }

        using (var rig = new LastVisitRig())
        {
            rig.Db.Fail(ListSql.LastVisitSql, "E-BIT-READ-FAILED");
            Assert.Equal("E-BIT-READ-FAILED", Replies.OnlyError(rig.Send("2024-10-31", "2026-10-30")));
            Assert.Equal(new (string?, string?)[] { ("contact.targets", "E-BIT-READ-FAILED") }, rig.Log);
        }

        using (var rig = new LastVisitRig())
        {
            // 300,000줄 넘음: 앞 줄의 차트번호·처방이 오류 답에 실리지 않는다
            rig.Rows(Enumerable.Repeat(LastVisitData.Row("900001", "20260915", 3, "A49", "가짜주사약"), ContactTargets.MaxRows + 1).ToArray());
            Assert.Equal("E-BIT-READ-FAILED", Replies.OnlyError(rig.Send("2024-10-31", "2026-10-30")));
            foreach (var value in new[] { "900001", "A49", "가짜주사약", "20260915" }) Assert.DoesNotContain(value, rig.RawReplies, StringComparison.Ordinal);
            Assert.Equal(new (string?, string?)[] { ("contact.targets", "E-BIT-READ-FAILED") }, rig.Log);
        }

        using (var rig = new LastVisitRig())
        {
            // 칸 모자람
            rig.Rows(LastVisitData.Row("900001", "20260915", 3, "A49", "가짜주사약"), new object?[] { "900002", "20260916" });
            Assert.Equal("E-BIT-READ-FAILED", Replies.OnlyError(rig.Send("2024-10-31", "2026-10-30")));
            foreach (var value in new[] { "900001", "900002", "가짜주사약" }) Assert.DoesNotContain(value, rig.RawReplies, StringComparison.Ordinal);
        }
        GC.Collect();
    }
}

/// <summary>LastVisitSql 한 줄: 차트번호·마지막 내원일·내원한 날 수·처방코드·처방 이름(처방 하나에 한 줄). 모두 지어낸 값.</summary>
internal static class LastVisitData
{
    public static object?[] Row(string? chart, string? last, object? days, string? code, string? rxName) =>
        new object?[] { chart, last, days, code, rxName };
}

/// <summary>contact.targets kind 값에 'lastvisit'을 더한 명령 표(embedded commands.json은 TASK-8이 고친다). 이미 있으면 그대로 둔다.</summary>
internal static class LastVisitTable
{
    private static readonly Lazy<CommandTable> Table = new Lazy<CommandTable>(Build);

    public static CommandTable Value => Table.Value;

    private static CommandTable Build()
    {
        var root = JsonNode.Parse(Encoding.UTF8.GetString(CommandTable.EmbeddedBytes()))!.AsObject();
        var values = root["commands"]!["contact.targets"]!["args"]!["kind"]!["values"]!.AsArray();
        if (!values.Any(v => v!.GetValue<string>() == LastVisitTargets.Kind)) values.Add(LastVisitTargets.Kind);
        return CommandTable.Parse(Encoding.UTF8.GetBytes(root.ToJsonString()));
    }
}

/// <summary>가짜 비트(Rig, 등록됨) + 마지막 내원 SQL 답 + lastvisit을 더한 명령 표에 contact.targets 처리기를 붙인 Dispatcher. 기록기는 (명령 이름, 오류 번호)를 모은다.</summary>
internal sealed class LastVisitRig : IDisposable
{
    public LastVisitRig(bool registered = true)
    {
        Rig = registered ? new Rig().Registered() : new Rig();
        Dispatcher = new Dispatcher(LastVisitTable.Value, (name, code) => Log.Add((name, code)));
        ContactCommands.RegisterTargets(Dispatcher, Rig.Services);
    }

    public Rig Rig { get; }

    public FakeSession Db => Rig.Session;

    public Dispatcher Dispatcher { get; }

    public List<(string? Name, string? Code)> Log { get; } = new List<(string? Name, string? Code)>();

    public ListSink Sink { get; private set; } = new ListSink();

    /// <summary>비트(설치 위치·DB·통계 화면·비트 로그인 창)를 건드렸나.</summary>
    public bool BitTouched => Rig.Locator.Calls > 0 || Rig.Connector.Opened.Count > 0 || Rig.Screens.Calls.Count > 0 || Rig.Screens.MenuReads.Count > 0 || Rig.Login.Calls.Count > 0;

    public LastVisitRig Rows(params object?[][] rows)
    {
        Db.Answer(ListSql.LastVisitSql, _ => rows);
        return this;
    }

    public JsonElement Build(string from, string to) => Protocol.Json.Parse(LastVisitTargets.Build(Rig.Services, ListData.Day(from), ListData.Day(to)));

    public List<JsonElement> Send(string from, string to, string kind = LastVisitTargets.Kind) =>
        SendArgs("{\"kind\":\"" + kind + "\",\"from\":\"" + from + "\",\"to\":\"" + to + "\"}");

    public List<JsonElement> SendArgs(string argsJson)
    {
        Sink = new ListSink();
        Dispatcher.Handle(Encoding.UTF8.GetBytes(Requests.Envelope("contact.targets", argsJson, ContactRig.Id)), Sink);
        foreach (var message in Sink.Messages) Assert.True(4 + message.Length <= Framing.MaxOutgoing, "메시지 하나가 1,000,000바이트(머리 포함)를 넘는다");
        return Sink.Replies;
    }

    /// <summary>답 바이트를 모두 이은 글자(기록·답에 환자 값이 없는지 볼 때).</summary>
    public string RawReplies => string.Concat(Sink.Messages.Select(m => Encoding.UTF8.GetString(m)));

    public void Dispose() => Rig.Dispose();
}
