using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;
using Precheck.Core.Bit;
using Precheck.Core.Claim;
using Precheck.Core.Contact;
using Precheck.Core.Stats;
using Precheck.Core.Tests.Bit;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Contact.Read;

/// <summary>spec fu-doctor REQ-15701: F/U 기록에 내원마다 원장님을 덧붙인다. 비트는 가짜이고 값은 모두 지어낸 것이다.</summary>
public class ContactDoctorsTests
{
    private static ContactRig Rig(params object?[][] visits)
    {
        var rig = new ContactRig();
        rig.Db.Answer(ListSql.VisitDoctorsSql, _ => visits);
        rig.Db.Answer(StatsSql.DoctorNamesSql, args => new[]
        {
            new object?[] { "D1", "가상의사A", "20991231" },
            new object?[] { "D2", "  ", "20991231" },
        });
        return rig;
    }

    private static string[] Lines(JsonElement json, string name) => json.GetProperty(name).EnumerateArray().Select(row => row.GetRawText()).ToArray();

    [Fact(DisplayName = "AC-15701.1 followup 답은 지금 칸 뒤 맨 끝에 visitDoctors [[내원번호, 차트번호, 날, 코드|null]]와 doctors [[코드, 이름|null]]가 있고 앞 칸은 그대로다")]
    public void AppendsDoctors()
    {
        using var plain = new ContactRig();
        var before = Replies.JoinJson(plain.Send("followup", "2026-10-01", "2026-10-30"));
        using var rig = Rig(
            new object?[] { "V1 ", "900001    ", "20261001", "D1 " },
            new object?[] { "V2", "900002", "20261002", "D2" },
            new object?[] { "V3", "900003", "20261003", null },
            new object?[] { "V4", "", "20261003", "D1" });
        var json = Replies.JoinJson(rig.Send("followup", "2026-10-01", "2026-10-30"));

        Assert.Equal(new[] { "v", "kind", "from", "to", "chart", "rx", "visitDoctors", "doctors" }, Json.Keys(json));
        foreach (var name in new[] { "v", "kind", "from", "to", "chart", "rx" }) Assert.Equal(before.GetProperty(name).GetRawText(), json.GetProperty(name).GetRawText());
        Assert.Equal(new[]
        {
            "[\"V1\",\"900001\",\"2026-10-01\",\"D1\"]",
            "[\"V2\",\"900002\",\"2026-10-02\",\"D2\"]",
            "[\"V3\",\"900003\",\"2026-10-03\",null]",
        }, Lines(json, "visitDoctors"));
        Assert.Equal(new[] { "[\"D1\",\"가상의사A\"]", "[\"D2\",null]" }, Lines(json, "doctors"));

        // 47 표까지 다 읽은 뒤 기간(끝 날 다음 0시까지) · 등록 병원 범위로 한 번 읽는다
        Assert.Equal(new[] { Sql.ScopesSql, Sql.InstitutionSql, Sql.UserScopeSql, Sql.UserPermissionsSql, ListSql.VisitDoctorsSql, StatsSql.DoctorNamesSql }, rig.Db.Sqls);
        var call = rig.Db.Calls[4];
        Assert.Equal("202610010000", call.Args["@from"]);
        Assert.Equal("202610310000", call.Args["@to"]);
        Assert.Equal(Synthetic.Scope, call.Args["@hospital"]);
        Assert.Equal(1, rig.Db.Disposed);
    }

    [Fact(DisplayName = "AC-15701.1 정기 주사(injection) 답에는 두 칸이 없고 원장님을 읽지 않는다. 진료가 없는 기간의 followup은 두 칸이 빈 목록이다")]
    public void OnlyFollowup()
    {
        using var rig = Rig(new object?[] { "V1", "900001", "20261001", "D1" });
        var json = Replies.JoinJson(rig.Send("injection", "2026-10-01", "2026-10-30"));
        Assert.Equal(new[] { "v", "kind", "from", "to", "chart", "rx" }, Json.Keys(json));
        Assert.DoesNotContain(ListSql.VisitDoctorsSql, rig.Db.Sqls);

        using var empty = Rig();
        var none = Replies.JoinJson(empty.Send("followup", "2026-10-01", "2026-10-30"));
        Assert.Empty(Lines(none, "visitDoctors"));
        Assert.Empty(Lines(none, "doctors"));
    }

    [Fact(DisplayName = "AC-15701.2 원장님 읽기만 실패(비트 오류 · 칸 모자람 · 날짜 모양 틀림 · 코드 40자 넘음 · 이름 읽기 실패 · 줄이 너무 많음)면 두 칸을 빼고 명단은 그대로 준다")]
    public void FailureKeepsList()
    {
        var broken = new List<ContactRig>
        {
            Rig(new object?[] { "V1", "900001", "20261001" }),
            Rig(new object?[] { "V1", "900001", "2026100", "D1" }),
            Rig(new object?[] { "V1", "900001", "20261399", "D1" }),
            Rig(new object?[] { "V1", "900001", "20261001", new string('D', 41) }),
            Rig(Enumerable.Repeat(new object?[] { "V1", "900001", "20261001", "D1" }, ContactTargets.MaxRows + 1).ToArray()),
        };
        var failed = Rig();
        failed.Db.Fail(ListSql.VisitDoctorsSql, "E-BIT-READ-FAILED");
        broken.Add(failed);
        var names = Rig(new object?[] { "V1", "900001", "20261001", "D1" });
        names.Db.Fail(StatsSql.DoctorNamesSql, "E-BIT-READ-FAILED");
        broken.Add(names);

        foreach (var rig in broken)
        {
            using (rig)
            {
                var json = Replies.JoinJson(rig.Send("followup", "2026-10-01", "2026-10-30"));
                Assert.Equal(new[] { "v", "kind", "from", "to", "chart", "rx" }, Json.Keys(json));
                Assert.Equal(4, Replies.Table(json.GetProperty("chart")).Length);
            }
        }
    }

    [Fact(DisplayName = "AC-15701.3 원장님 SQL은 매개변수를 받는 SELECT 하나로 허용 목록에 있고(청구 Sql.All 밖) 접수 · 진료실 표만, 이름 · 전화 · 주민번호 없이 읽는다")]
    public void SqlIsGuardedSelect()
    {
        var sql = ListSql.VisitDoctorsSql;
        var forbidden = new Regex(@"\b(INSERT|UPDATE|DELETE|MERGE|EXEC|EXECUTE|DROP|ALTER|CREATE|TRUNCATE|INTO|GRANT|REVOKE|DENY|OPENROWSET|OPENQUERY|BULK|SHUTDOWN|DBCC|BACKUP|RESTORE|WAITFOR)\b|xp_|sp_", RegexOptions.IgnoreCase);
        Assert.StartsWith("SELECT ", sql, StringComparison.Ordinal);
        Assert.DoesNotContain(";", sql);
        Assert.DoesNotContain("--", sql);
        Assert.DoesNotContain("/*", sql);
        Assert.DoesNotMatch(forbidden, sql);
        Assert.Equal(new[] { "dbo.DepMst", "dbo.OcmInf" }, Regex.Matches(sql, @"dbo\.\w+").Cast<Match>().Select(m => m.Value).Distinct().OrderBy(n => n, StringComparer.Ordinal));
        foreach (var column in new[] { "Pbs", "PatNam", "Tel", "Hdp", "Jmn", "RefCmt" }) Assert.DoesNotContain(column, sql, StringComparison.OrdinalIgnoreCase);

        Assert.True(ListSql.IsAllowed(sql));
        Assert.True(Sql.IsAllowed(sql));
        Assert.DoesNotContain(sql, Sql.All);
        Assert.False(Sql.IsAllowed(sql + " "));
        var used = Regex.Matches(sql, @"@[A-Za-z][A-Za-z0-9]*").Cast<Match>().Select(m => m.Value).Distinct().OrderBy(n => n, StringComparer.Ordinal);
        Assert.Equal(Sql.ParametersOf(sql).Select(p => p.Name).OrderBy(n => n, StringComparer.Ordinal), used);
        ReadOnlyGuard.Require(sql, new Dictionary<string, object?> { ["@from"] = "202610010000", ["@to"] = "202610310000", ["@hospital"] = Synthetic.Scope });
    }
}
