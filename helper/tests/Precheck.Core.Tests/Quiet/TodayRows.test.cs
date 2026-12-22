using System.Linq;
using System.Text.Json;
using Precheck.Core.Stats;
using Precheck.Core.Tests.Protocol;
using Precheck.Core.Tests.Stats;
using Xunit;

namespace Precheck.Core.Tests.Quiet;

/// <summary>오늘만 올리기의 비트 읽기(spec quiet-upload AC-18208.2): stats.rows args report가 false면 보고 네 벌을 읽지 않는다. 자료는 모두 지어낸 값이다.</summary>
public class TodayRowsTests
{
    private const string Days = "\"from\":\"2026-09-01\",\"to\":\"2026-09-30\"";
    private static readonly string[] ReportSqls = { StatsSql.PatientsSql, StatsSql.TreatmentsSql, StatsSql.LaCodesSql, StatsSql.FinanceNormalSql, StatsSql.FinanceReceivableSql };

    [Fact(DisplayName = "AC-18208.2 report가 false면 보고 문장을 하나도 부르지 않고 빈 목록 둘을 싣는다. 나머지 열쇠와 값은 그대로다")]
    public void SkipsReport()
    {
        using var full = StatsFake.Clinic();
        var before = Json.Parse(StatsRowsTests.Assemble(StatsRowsTests.Handle(full, "{" + Days + "}")));
        using var rig = StatsFake.Clinic();
        var after = Json.Parse(StatsRowsTests.Assemble(StatsRowsTests.Handle(rig, "{" + Days + ",\"report\":false}")));

        Assert.All(ReportSqls, sql => Assert.Contains(sql, full.Session.Sqls));
        Assert.Empty(rig.Session.Sqls.Intersect(ReportSqls));
        Assert.Equal("{\"daily\":[],\"monthly\":[]}", after.GetProperty("report").GetRawText());
        Assert.Equal(Json.Keys(before), Json.Keys(after));
        foreach (var key in Json.Keys(before).Where(key => key != "report"))
        {
            Assert.Equal((key, before.GetProperty(key).GetRawText()), (key, after.GetProperty(key).GetRawText()));
        }
    }

    [Fact(DisplayName = "AC-18208.2 report가 true이거나 없으면 지금처럼 보고를 읽고, 참거짓이 아니면 거절한다")]
    public void KeepsReport()
    {
        using var plain = StatsFake.Clinic();
        using var asked = StatsFake.Clinic();
        var without = StatsRowsTests.Assemble(StatsRowsTests.Handle(plain, "{" + Days + "}"));
        Assert.Equal(without, StatsRowsTests.Assemble(StatsRowsTests.Handle(asked, "{" + Days + ",\"report\":true}")));
        Assert.Equal(2, Json.Parse(without).GetProperty("report").GetProperty("daily").GetArrayLength());

        using var wrong = StatsFake.Clinic();
        var reply = Assert.Single(StatsRowsTests.Handle(wrong, "{" + Days + ",\"report\":\"false\"}").Replies);
        Assert.Equal("error", reply.GetProperty("type").GetString());
        Assert.Empty(wrong.Session.Sqls);
    }
}
