using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using Precheck.Core.Bit;
using Precheck.Core.Closing;
using Precheck.Core.Protocol;
using Precheck.Core.Revenue;
using Precheck.Core.Tests.Bit;
using Precheck.Core.Tests.Revenue;
using Xunit;

namespace Precheck.Core.Tests.Closing;

/// <summary>
/// AC-11401.1 ClosingDay.Read: 가짜 DB가 문장 글자로 답을 고른다. 진료·금액·코드는 모두 지어낸 것이다.
/// spec erp-tab TASK-2로 ERP 도우미(feat-erp-pick helper-erp)에서 옮긴 시험이다: 주석의 AC-36xx·37xx·design.md 절 번호는 그때 명세(erp-closing-fill·erp-closing-range)의 것이다.
/// </summary>
public class ClosingDayTests
{
    private static ClosingGroup G(string key, params string[] codes) => ClosingFake.Group(key, codes);

    private static long[] Three(ClosingGroupCount group) => new[] { group.New, group.First90, group.Return };

    private static long[] Three(ClosingAgeBand band) => new[] { band.New, band.First90, band.Return };

    private static ClosingGroupCount GroupOf(ClosingDayResult result, string key) => Assert.Single(result.Groups, group => group.Key == key);

    private static ClosingAgeBand BandOf(ClosingDayResult result, string band) => Assert.Single(result.Ages, row => row.Band == band);

    private static ClosingDayResult Quiet(params ClosingGroup[] groups) => new DayRig().Read(groups);

    // ---- AC-3603.1 args·모양 ----------------------------------------------------------------------

    public static IEnumerable<object?[]> BadGroups()
    {
        yield return new object?[] { new[] { G("carm", "CARM1"), G("carm", "SONO1") } };                        // 같은 key 두 번
        yield return new object?[] { new[] { G("massage", "CARM1") } };                                        // 모르는 key
        yield return new object?[] { new[] { G("Carm", "CARM1") } };                                           // key 대소문자
        yield return new object?[] { new[] { G("sono") } };                                                    // 코드 0개
        yield return new object?[] { new[] { G("sono", Enumerable.Range(0, 21).Select(i => "C" + i).ToArray()) } }; // 코드 21개
        yield return new object?[] { new[] { G("sono", "SONO1", " ") } };                                      // 빈 코드
        yield return new object?[] { new[] { G("sono", new string('S', 21)) } };                               // 21자
        yield return new object?[] { new[] { G("sono", "SO  NO") } };                                          // 가운데 빈칸 두 칸
        yield return new object?[] { new[] { G("sono", "SO\tNO") } };                                          // 가운데 탭
        yield return new object?[] { ClosingDay.GroupKeys.Concat(new[] { "carm" }).Select(key => G(key, "X1")).ToArray() }; // 20개
    }

    [Theory(DisplayName = "AC-11401.1 같은 key 두 번·모르는 key·코드 0개·21개·빈 코드·21자 코드·빈칸 두 칸·탭·20묶음은 DB에 닿기 전에 E-HELPER-BAD-MESSAGE")]
    [MemberData(nameof(BadGroups))]
    public void RefusesBadGroups(ClosingGroup[] groups)
    {
        var db = ClosingFake.Quiet();
        var error = Assert.ThrowsAny<HelperException>(() => ClosingDay.Read(db, Synthetic.Scope, ClosingFake.Day, groups));
        Assert.Equal(ErrorCodes.BadMessage, error.Code);
        Assert.Empty(db.Calls);
    }

    [Fact(DisplayName = "AC-11401.1 묶음 key는 design.md 2절 19개 차례이고, 19개 모두 한 번씩이면 받는다")]
    public void AcceptsAllNineteenKeys()
    {
        Assert.Equal(
            new[]
            {
                "carm", "sono", "arthro", "manual", "eswt", "pt", "etc1", "etc2", "etc3", "etc4",
                "manualConsult", "lipus", "nail", "ct", "surgery", "eswtStd", "eswtRadial", "injection", "ptVisit",
            },
            ClosingDay.GroupKeys);
        var result = Quiet(ClosingDay.GroupKeys.Select(key => G(key, "X1")).ToArray());
        Assert.Equal(ClosingDay.GroupKeys, result.Groups.Select(group => group.Key));
    }

    [Fact(DisplayName = "AC-11401.1 date는 YYYY-MM-DD, groups는 args 차례 그대로(묶음이 없으면 빈 목록)")]
    public void KeepsArgsOrder()
    {
        Assert.Equal(ClosingFake.DayText, Quiet().Date);
        Assert.Empty(Quiet().Groups);
        var result = Quiet(G("ptVisit", "AA222"), G("eswt", "ESWT7"), G("carm", "CARM1"));
        Assert.Equal(new[] { "ptVisit", "eswt", "carm" }, result.Groups.Select(group => group.Key));
    }

    [Fact(DisplayName = "AC-11401.1 코드는 앞뒤 공백을 떼고 대문자로 견준다(args 쪽·비트 쪽 모두)")]
    public void CodesCompareTrimmedUpper()
    {
        var result = new DayRig()
            .Visit("V001", 1, "4", 40, 1000m, "carm1")
            .Visit("V002", 2, "4", 40, 1000m, " SONO1 ")
            .Visit("V003", 3, "4", 40, 1000m, "도수")
            .Read(G("carm", "CARM1"), G("sono", "sono1"), G("manual", " 도수 "), G("pt", "MM010"));

        Assert.Equal(1, GroupOf(result, "carm").Patients);
        Assert.Equal(1, GroupOf(result, "sono").Patients);
        Assert.Equal(1, GroupOf(result, "manual").Patients);
        Assert.Equal(0, GroupOf(result, "pt").Patients);
    }

    [Fact(DisplayName = "AC-11401.1 9999-12-31은 도우미가 멈추지 않고 E-HELPER-BAD-MESSAGE(다음 날을 셀 수 없다)")]
    public void RefusesLastDate()
    {
        var db = ClosingFake.Quiet();
        var error = Assert.ThrowsAny<HelperException>(() => ClosingDay.Read(db, Synthetic.Scope, DateTime.MaxValue.Date, new ClosingGroup[0]));
        Assert.Equal(ErrorCodes.BadMessage, error.Code);
        Assert.Empty(db.Calls);
    }

    [Fact(DisplayName = "AC-11401.1 문장마다 그날 값: @day·@nextDay = 그날·다음 날, @from·@to = 그날 0시·다음 날 0시, @hospital = 범위, 시간 제한 90초")]
    public void ArgumentsAreThatDay()
    {
        var rig = new DayRig().Visit("V001", 1, "1", 40, 1000m, "KK090");
        rig.Read(G("injection", "KK090"));
        var expected = new Dictionary<string, string>
        {
            ["@day"] = ClosingFake.DayKey,
            ["@nextDay"] = ClosingFake.NextDayKey,
            ["@from"] = ClosingFake.DayKey + "0000",
            ["@to"] = ClosingFake.NextDayKey + "0000",
            ["@hospital"] = Synthetic.Scope,
        };
        foreach (var call in rig.Db.Calls)
        {
            Assert.Equal(TimeSpan.FromSeconds(90), call.Timeout);
            foreach (var arg in call.Args.Where(arg => !arg.Key.StartsWith("@c", StringComparison.Ordinal))) Assert.Equal(expected[arg.Key], arg.Value);
        }
        // HistoryGuard는 revenue.days 안에서 한 번, 주사 묶음이 있어 한 번 더
        Assert.Equal(2, rig.Count(RevenueSql.HistoryGuard));
    }

    // ---- AC-3603.5 가운데 빈칸 코드 ------------------------------------------------------------------

    [Fact(DisplayName = "AC-11401.1 가운데 빈칸 하나인 코드('PROLO C'·'HYALU MINI', 20자까지)는 CheckGroups를 지나고 대문자로 견준다(비트 쪽 'prolo c '도 같은 코드)")]
    public void InnerSpaceCodePasses()
    {
        var result = new DayRig()
            .Visit("V001", 1, "4", 40, 1000m)
            .Line("V001", "prolo c ", 50000m)
            .Visit("V002", 2, "4", 40, 1000m)
            .Line("V002", "HYALU MINI", 30000m)
            .Visit("V003", 3, "4", 40, 1000m)
            .Line("V003", "PROLOC", 7000m)
            .Read(G("manual", "Prolo C", "HYALU MINI"), G("etc1", "A B C D E F G H I J"));

        var manual = GroupOf(result, "manual");
        Assert.Equal(2L, manual.Patients);
        Assert.Equal(80000L, manual.Total);
        Assert.Equal(0L, GroupOf(result, "etc1").Patients);
    }

    [Fact(DisplayName = "AC-11401.1 주사 묶음의 가운데 빈칸 코드는 InjectionFirstSql의 @c 매개변수 값으로만 가고 문장 글은 그대로다(어느 문장에도 코드 글자가 없다)")]
    public void InnerSpaceInjectionCodeIsParameterOnly()
    {
        var rig = new DayRig().Visit("V001", 1, "1", 30, 1000m, "PROLO C");
        RevenueFake.Row(rig.Db, ClosingSql.InjectionFirstSql, 1L);
        var result = rig.Read(G("injection", "prolo c", "KK090"));

        var call = Assert.Single(rig.Db.Calls, c => c.Sql == ClosingSql.InjectionFirstSql);
        Assert.Equal("PROLO C", call.Args["@c0"]);
        Assert.Equal("KK090", call.Args["@c1"]);
        Assert.Equal("PROLO C", call.Args["@c2"]);
        Assert.All(rig.Db.Calls, c => Assert.DoesNotContain("PROLO", c.Sql, StringComparison.OrdinalIgnoreCase));
        Assert.Equal(1L, Assert.IsType<ClosingInjection>(result.Injection).NewPatients);
    }

    // ---- AC-3604.6 매출 규칙 묶음 검사 ------------------------------------------------------------------

    private static ClosingGroup R(string key, string[] codes, string[]? prefixes, string[]? amountCodes = null) =>
        ClosingFake.Rule(key, codes, prefixes, amountCodes);

    public static IEnumerable<object?[]> BadRules()
    {
        var carm = new[] { "CARM1" };
        yield return new object?[] { R("carm", carm, new[] { "LA", "KK", "A", "B", "C", "D" }) };                         // 앞글자 6개
        yield return new object?[] { R("carm", carm, new[] { "LA" }, Enumerable.Range(0, 21).Select(i => "C" + i).ToArray()) }; // 더 셀 코드 21개
        yield return new object?[] { R("carm", carm, new[] { "" }) };                                                       // 빈 앞글자
        yield return new object?[] { R("carm", carm, new[] { "  " }) };                                                     // 빈칸뿐인 앞글자
        yield return new object?[] { R("carm", carm, new[] { "L A" }) };                                                    // 앞글자 가운데 빈칸
        yield return new object?[] { R("carm", carm, new[] { new string('L', 11) }) };                                      // 앞글자 11자
        yield return new object?[] { R("carm", carm, new[] { "LA" }, new[] { "" }) };                                       // 빈 더 셀 코드
        yield return new object?[] { R("carm", carm, new[] { "LA" }, new[] { "PROLO  C" }) };                               // 더 셀 코드 빈칸 두 칸
        yield return new object?[] { R("carm", carm, new[] { "LA" }, new[] { "PROLO\tC" }) };                               // 더 셀 코드 탭
        yield return new object?[] { R("carm", carm, new[] { "LA" }, new[] { new string('K', 21) }) };                      // 더 셀 코드 21자
        yield return new object?[] { R("carm", carm, new[] { (string)null! }) };                                            // null 앞글자
    }

    [Theory(DisplayName = "AC-11401.1 매출 규칙: 앞글자 6개·더 셀 코드 21개·빈 글자·앞글자 빈칸·11자·더 셀 코드 빈칸 두 칸·탭·21자는 DB에 닿기 전에 E-HELPER-BAD-MESSAGE")]
    [MemberData(nameof(BadRules))]
    public void RefusesBadRules(ClosingGroup group)
    {
        var db = ClosingFake.Quiet();
        var error = Assert.ThrowsAny<HelperException>(() => ClosingDay.Read(db, Synthetic.Scope, ClosingFake.Day, new[] { group }));
        Assert.Equal(ErrorCodes.BadMessage, error.Code);
        Assert.Empty(db.Calls);
    }

    // ---- AC-3604.6 매출 규칙 total ------------------------------------------------------------------

    [Fact(DisplayName = "AC-11401.1 규칙 total = 묶음 코드가 있는 진료 안의 앞글자 + 숫자 줄 금액(LA358·LA0 맞음, LAYLA·'LA' 하나·LAX1 안 맞음), 묶음 코드 줄·진찰료는 안 더함")]
    public void RuleTotalCountsPrefixDigitLines()
    {
        var result = new DayRig()
            .Visit("V001", 1, "4", 40, 900000m)
            .Line("V001", "CARM1", 500m)
            .Line("V001", "LA358", 213800m)
            .Line("V001", "la272 ", 15825m)
            .Line("V001", "LA0", 10m)
            .Line("V001", "LAYLA", 3000m)
            .Line("V001", "LA", 2000m)
            .Line("V001", "LAX1", 1000m)
            .Line("V001", "AA254", 13370m)
            .Read(R("carm", new[] { "CARM1" }, new[] { "LA" }));

        var carm = GroupOf(result, "carm");
        Assert.Equal(1L, carm.Patients);
        Assert.Equal(229635L, carm.Total);
    }

    [Fact(DisplayName = "AC-11401.1 표시 코드가 없는 진료의 LA 줄은 안 더한다(같은 사람의 다른 진료도 진료 단위로 본다), patients·3분류는 그대로")]
    public void RuleTotalIsPerVisit()
    {
        var result = new DayRig()
            .Visit("V001", 1, "1", 40, 1000m)
            .Line("V001", "CARM1", 0m)
            .Line("V001", "LA358", 200000m)
            .Visit("V002", 1, "4", 40, 1000m)
            .Line("V002", "LA272", 15000m)      // 같은 사람, 씨암 표시 코드 없는 진료
            .Visit("V003", 2, "4", 40, 1000m)
            .Line("V003", "LA247", 31650m)      // 표시 코드 없는 진료
            .Visit("V004", 3, "3", 40, 1000m)
            .Line("V004", "CARM1", 0m)
            .Line("V004", "LA251", 21070m)
            .Read(R("carm", new[] { "CARM1" }, new[] { "LA" }));

        var carm = GroupOf(result, "carm");
        Assert.Equal(2L, carm.Patients);
        Assert.Equal(new long[] { 1, 1, 0 }, Three(carm));
        Assert.Equal(221070L, carm.Total);
    }

    [Fact(DisplayName = "AC-11401.1 더 셀 코드 줄도 더하고(가운데 빈칸 코드 포함), 두 규칙에 맞는 줄·묶음 코드이면서 규칙에 맞는 줄은 한 번만, 대문자로 견준다")]
    public void RuleTotalAddsExtraCodesOnce()
    {
        var result = new DayRig()
            .Visit("V001", 1, "4", 40, 1000m)
            .Line("V001", "SONO1", 0m)
            .Line("V001", "LA358", 100000m)
            .Line("V001", "KK090", 32610m)
            .Line("V001", "PROLO C", 50000m)
            .Line("V001", "A30", 30000m)
            .Visit("V002", 2, "4", 40, 1000m)
            .Line("V002", "LA358", 100000m)
            .Line("V002", "KK090", 32610m)      // 표시 코드 없는 진료
            .Read(R("sono", new[] { "SONO1", "LA358" }, new[] { "la" }, new[] { "kk090", "LA358", "prolo c" }));

        var sono = GroupOf(result, "sono");
        // V002는 LA358(묶음 코드)이 있어 표시 코드가 있는 진료다 → LA358·KK090 둘 다 센다
        Assert.Equal(2L, sono.Patients);
        Assert.Equal(100000L + 32610L + 50000L + 100000L + 32610L, sono.Total);
    }

    [Fact(DisplayName = "AC-11401.1 앞글자 여럿, 원 미만은 묶음마다 버림")]
    public void RuleTotalSeveralPrefixesTruncates()
    {
        var result = new DayRig()
            .Visit("V001", 1, "4", 40, 1000m)
            .Line("V001", "CARM1", 0m)
            .Line("V001", "LA358", 1000.6m)
            .Line("V001", "KK090", 500.7m)
            .Line("V001", "KKX", 9000m)
            .Read(R("carm", new[] { "CARM1" }, new[] { "LA", "KK" }));

        Assert.Equal(1501L, GroupOf(result, "carm").Total);
    }

    [Fact(DisplayName = "AC-11401.1 규칙 두 칸이 없거나 둘 다 비면 TASK-14 그대로(묶음 코드 줄 금액 합)")]
    public void EmptyRuleIsCodeLineTotal()
    {
        DayRig Rig() => new DayRig()
            .Visit("V001", 1, "4", 40, 1000m)
            .Line("V001", "CARM1", 500m)
            .Line("V001", "LA358", 200000m);

        Assert.Equal(500L, GroupOf(Rig().Read(R("carm", new[] { "CARM1" }, null, null)), "carm").Total);
        Assert.Equal(500L, GroupOf(Rig().Read(R("carm", new[] { "CARM1" }, new string[0], new string[0])), "carm").Total);
        Assert.Equal(200000L, GroupOf(Rig().Read(R("carm", new[] { "CARM1" }, new string[0], new[] { "LA358" })), "carm").Total);
        Assert.Equal(200000L, GroupOf(Rig().Read(R("carm", new[] { "CARM1" }, new[] { "LA" }, null)), "carm").Total);
    }

    [Fact(DisplayName = "AC-11401.1 규칙이 있어도 문장·매개변수는 그대로(같은 문장을 같은 값으로 부름)이고 규칙 글자는 어느 문장·매개변수에도 없다")]
    public void RuleAddsNoSql()
    {
        DayRig Rig() => new DayRig()
            .Visit("V001", 1, "4", 40, 1000m)
            .Line("V001", "CARM1", 0m)
            .Line("V001", "QZ1", 100m);

        var plain = Rig();
        plain.Read(G("carm", "CARM1"), G("sono", "SONO1"));
        var ruled = Rig();
        ruled.Read(R("carm", new[] { "CARM1" }, new[] { "QZ" }, new[] { "RULE X1" }), R("sono", new[] { "SONO1" }, new[] { "QZ" }));

        Assert.Equal(plain.Db.Calls.Select(call => call.Sql), ruled.Db.Calls.Select(call => call.Sql));
        Assert.Equal(
            plain.Db.Calls.Select(call => string.Join(",", call.Args.OrderBy(a => a.Key, StringComparer.Ordinal).Select(a => a.Key + "=" + a.Value))),
            ruled.Db.Calls.Select(call => string.Join(",", call.Args.OrderBy(a => a.Key, StringComparer.Ordinal).Select(a => a.Key + "=" + a.Value))));
        foreach (var call in ruled.Db.Calls)
        {
            Assert.DoesNotContain("QZ", call.Sql, StringComparison.Ordinal);
            Assert.DoesNotContain("RULE X1", call.Sql, StringComparison.Ordinal);
            Assert.All(call.Args.Values, value => Assert.NotEqual("QZ", value as string));
        }
    }

    // ---- AC-3604.7 함께 있는 진료(overlap) ------------------------------------------------------------

    private static readonly string[] La = { "LA" };

    /// <summary>
    /// 씨암만 V001(LA358 200,000) · SONO만 V002(LA274 31,670 · KK090 32,610) · 함께 V003(LA358 213,800 · LA247 31,650.5 · KK090 32,610)
    /// · 같은 사람 4가 V004 씨암 · V005 SONO(진료가 달라 함께가 아님) · 표시 코드 없는 V006(LA272 15,825).
    /// </summary>
    private static DayRig OverlapDay() => new DayRig()
        .Visit("V001", 1, "4", 40, 1000m).Line("V001", "CARM1", 0m).Line("V001", "LA358", 200000m)
        .Visit("V002", 2, "4", 40, 1000m).Line("V002", "SONO1", 0m).Line("V002", "LA274", 31670m).Line("V002", "KK090", 32610m)
        .Visit("V003", 3, "1", 40, 1000m).Line("V003", "CARM1", 0m).Line("V003", "SONO1", 0m)
            .Line("V003", "LA358", 213800m).Line("V003", "LA247", 31650.5m).Line("V003", "KK090", 32610m)
        .Visit("V004", 4, "4", 40, 1000m).Line("V004", "CARM1", 0m).Line("V004", "LA272", 15825m)
        .Visit("V005", 4, "4", 40, 1000m).Line("V005", "SONO1", 0m).Line("V005", "LA346", 25000m)
        .Visit("V006", 5, "4", 40, 1000m).Line("V006", "LA272", 15825m);

    [Fact(DisplayName = "AC-11401.1 carm·sono 둘 다 규칙이면 overlap = 두 표시 코드가 함께 있는 진료 수와 그 진료들만의 각 규칙 금액, groups total에는 그 진료가 들어 있다")]
    public void OverlapOfBothRules()
    {
        var result = OverlapDay().Read(R("carm", new[] { "CARM1" }, La), R("sono", new[] { "SONO1" }, La, new[] { "KK090" }));

        var overlap = Assert.IsType<ClosingOverlap>(result.Overlap);
        Assert.Equal(1L, overlap.Visits);
        Assert.Equal(245450L, overlap.Carm);          // 213,800 + 31,650.5 → 버림
        Assert.Equal(278060L, overlap.Sono);          // 213,800 + 31,650.5 + 32,610 → 버림
        Assert.Equal(200000L + 245450L + 15825L, GroupOf(result, "carm").Total);
        Assert.Equal(31670L + 32610L + 278060L + 25000L, GroupOf(result, "sono").Total);
        Assert.Equal(3L, GroupOf(result, "carm").Patients);
        Assert.Equal(3L, GroupOf(result, "sono").Patients);
    }

    [Fact(DisplayName = "AC-11401.1 한쪽만 규칙이거나 한 묶음이 없으면 overlap은 null, 둘 다 규칙인데 함께 있는 진료가 없으면 0건·0원")]
    public void OverlapNullUnlessBothRules()
    {
        Assert.Null(OverlapDay().Read(G("carm", "CARM1"), G("sono", "SONO1")).Overlap);
        Assert.Null(OverlapDay().Read(R("carm", new[] { "CARM1" }, La), G("sono", "SONO1")).Overlap);
        Assert.Null(OverlapDay().Read(G("carm", "CARM1"), R("sono", new[] { "SONO1" }, La)).Overlap);
        Assert.Null(OverlapDay().Read(R("carm", new[] { "CARM1" }, La)).Overlap);
        Assert.Null(OverlapDay().Read(R("carm", new[] { "CARM1" }, new string[0], new string[0]), R("sono", new[] { "SONO1" }, La)).Overlap);
        Assert.Null(Quiet().Overlap);

        var none = new DayRig()
            .Visit("V001", 1, "4", 40, 1000m).Line("V001", "CARM1", 0m).Line("V001", "LA358", 1000m)
            .Visit("V002", 1, "4", 40, 1000m).Line("V002", "SONO1", 0m).Line("V002", "LA358", 1000m)
            .Read(R("carm", new[] { "CARM1" }, La), R("sono", new[] { "SONO1" }, La));
        var overlap = Assert.IsType<ClosingOverlap>(none.Overlap);
        Assert.Equal(new long[] { 0, 0, 0 }, new[] { overlap.Visits, overlap.Carm, overlap.Sono });
    }

    [Fact(DisplayName = "AC-11401.1 overlap JSON은 visits·carm·sono·shared 네 숫자 칸뿐이고 진료·환자를 가리키는 값이 없다")]
    public void OverlapShape()
    {
        var data = ClosingFake.DataOf(OverlapDay().Read(R("carm", new[] { "CARM1" }, La), R("sono", new[] { "SONO1" }, La)));
        var overlap = data.GetProperty("overlap");
        Assert.Equal(ClosingFake.Sorted("visits", "carm", "sono", "shared"), ClosingFake.Keys(overlap));   // shared는 REQ-3711이 더함
        foreach (var property in overlap.EnumerateObject()) Assert.Equal(JsonValueKind.Number, property.Value.ValueKind);
        Assert.DoesNotContain("V003", data.GetRawText(), StringComparison.Ordinal);
    }

    // ---- AC-3709.2 읽지 않을 처방 규칙(exclude, erp-closing-range design.md 11절) -------------------------------

    /// <summary>규칙 하나(all 없음 = 거짓): with 가운데 하나라도 그 진료의 원래 처방에 있으면 code를 그 묶음에서 없는 것으로 본다.</summary>
    private static ClosingExcludeRule Drop(string code, params string[] with) => new ClosingExcludeRule(code, with);

    /// <summary>규칙 하나(all 참): with가 모두 그 진료의 원래 처방에 있을 때만 code를 없는 것으로 본다.</summary>
    private static ClosingExcludeRule DropAll(string code, params string[] with) => new ClosingExcludeRule(code, with, all: true);

    /// <summary>규칙이 있는 묶음(매출 규칙 칸은 null이면 보내지 않은 것). exclude가 null이면 그 칸을 보내지 않은 것이다.</summary>
    private static ClosingGroup X(string key, string[] codes, ClosingExcludeRule[]? exclude, string[]? prefixes = null, string[]? amountCodes = null) =>
        new ClosingGroup(key, codes, prefixes, amountCodes, exclude);

    private static readonly string[] NoPrefix = new string[0];

    /// <summary>
    /// 신환 V001(씨암 500 · KK090 1,000) · 재진 V002(씨암 700) · 90일초진 V003(씨암 300 · KK090 2,000, 수납 줄 없음).
    /// KK090은 eswt 묶음 코드이기도 하다.
    /// </summary>
    private static DayRig ExcludeDay() => new DayRig()
        .Visit("V001", 1, "1", 40, 1000m).Line("V001", "CARM1", 500m).Line("V001", "KK090", 1000m)
        .Visit("V002", 2, "4", 40, 1000m).Line("V002", "CARM1", 700m)
        .Visit("V003", 3, "3", 40, null).Line("V003", "CARM1", 300m).Line("V003", "kk090 ", 2000m);

    [Fact(DisplayName = "AC-11401.1 시안 예: 진료 CARM1·LA358·LA357·LA248, 씨암 셀 코드 LA358·LA357, 규칙 LA357 ← LA248 → 씨암 1명·금액은 LA358만(진료는 CARM1로 그대로 씨암에 듦)")]
    public void MockupExample()
    {
        DayRig Rig() => new DayRig()
            .Visit("V001", 1, "4", 40, 1000m).Line("V001", "CARM1", 0m)
            .Line("V001", "LA358", 213800m).Line("V001", "LA357", 31650m).Line("V001", "LA248", 32610m);
        ClosingGroup Carm(ClosingExcludeRule[]? exclude) => X("carm", new[] { "CARM1" }, exclude, NoPrefix, new[] { "LA358", "LA357" });

        Assert.Equal(213800L + 31650L, GroupOf(Rig().Read(Carm(null)), "carm").Total);

        var carm = GroupOf(Rig().Read(Carm(new[] { Drop("LA357", "LA248") })), "carm");
        Assert.Equal(1L, carm.Patients);
        Assert.Equal(new long[] { 0, 0, 1 }, Three(carm));
        Assert.Equal(213800L, carm.Total);
    }

    [Fact(DisplayName = "AC-11401.1 그 처방 때문에만 묶음에 들던 진료(씨암 묶음 코드 LA357, 진료 LA357·LA248)는 건수에서 빠지고, 같이 있을 처방이 없는 진료는 그대로 센다(규칙 글자는 앞뒤 공백 뗀 대문자로 견줌)")]
    public void RuleOnlyCodeDropsVisit()
    {
        var result = new DayRig()
            .Visit("V001", 1, "4", 40, 1000m).Line("V001", "LA357", 31650m).Line("V001", "la248 ", 32610m)
            .Visit("V002", 2, "1", 40, 1000m).Line("V002", "LA357", 31650m).Line("V002", "KK090", 32610m)
            .Read(X("carm", new[] { "LA357" }, new[] { Drop(" la357", "LA248 ") }));

        var carm = GroupOf(result, "carm");
        Assert.Equal(1L, carm.Patients);
        Assert.Equal(new long[] { 1, 0, 0 }, Three(carm));
        Assert.Equal(31650L, carm.Total);
    }

    [Fact(DisplayName = "AC-11401.1 규칙 code가 묶음 코드면(CARM1 ← KK090) 그 진료가 그 묶음에서 통째로 빠진다: 사람 수·3분류·total·unpaidVisits. 다른 묶음(eswt)·환자현황·연령은 그대로")]
    public void GroupCodeRuleDropsWholeVisit()
    {
        var plain = ExcludeDay().Read(G("carm", "CARM1"), G("eswt", "KK090"));
        var carm = GroupOf(plain, "carm");
        Assert.Equal(3L, carm.Patients);
        Assert.Equal(new long[] { 1, 1, 1 }, Three(carm));
        Assert.Equal(1500L, carm.Total);
        Assert.Equal(1L, carm.UnpaidVisits);

        var result = ExcludeDay().Read(X("carm", new[] { "CARM1" }, new[] { Drop("carm1", " kk090") }), G("eswt", "KK090"));
        carm = GroupOf(result, "carm");
        Assert.Equal(1L, carm.Patients);
        Assert.Equal(new long[] { 0, 0, 1 }, Three(carm));
        Assert.Equal(700L, carm.Total);
        Assert.Equal(0L, carm.UnpaidVisits);

        var eswt = GroupOf(result, "eswt");
        Assert.Equal(2L, eswt.Patients);
        Assert.Equal(3000L, eswt.Total);
        Assert.Equal(JsonOf(GroupOf(plain, "eswt")), JsonOf(eswt));
        Assert.Equal(JsonOf(plain.Patients), JsonOf(result.Patients));
        Assert.Equal(JsonOf(plain.Ages), JsonOf(result.Ages));
    }

    [Fact(DisplayName = "AC-11401.1 규칙은 진료 단위다: 같은 사람의 빠진 진료는 안 세고 다른 진료로 그 묶음 사람이면 그 진료 금액만 더한다(3분류는 그 사람의 모든 진료로)")]
    public void RuleIsPerVisit()
    {
        var result = new DayRig()
            .Visit("V001", 1, "1", 40, 1000m).Line("V001", "CARM1", 500m).Line("V001", "KK090", 1000m)
            .Visit("V002", 1, "4", 40, 1000m).Line("V002", "CARM1", 700m)
            .Visit("V003", 2, "4", 40, 1000m).Line("V003", "KK090", 900m)
            .Read(X("carm", new[] { "CARM1" }, new[] { Drop("CARM1", "KK090") }));

        var carm = GroupOf(result, "carm");
        Assert.Equal(1L, carm.Patients);
        Assert.Equal(new long[] { 1, 0, 0 }, Three(carm));
        Assert.Equal(700L, carm.Total);
    }

    [Fact(DisplayName = "AC-11401.1 with는 원래 처방으로 본다: 다른 규칙으로 빠진 처방(LA248)도 with로는 있어서 LA357 ← LA248이 맞는다")]
    public void WithSeesOriginalCodes()
    {
        var result = new DayRig()
            .Visit("V001", 1, "4", 40, 1000m).Line("V001", "CARM1", 0m).Line("V001", "LA358", 200000m)
            .Line("V001", "LA248", 32610m).Line("V001", "LA357", 31650m).Line("V001", "ZZ1", 0m)
            .Read(X("carm", new[] { "CARM1" }, new[] { Drop("LA248", "ZZ1"), Drop("LA357", "LA248") }, NoPrefix, new[] { "LA358", "LA248", "LA357" }));

        Assert.Equal(200000L, GroupOf(result, "carm").Total);
        Assert.Equal(1L, GroupOf(result, "carm").Patients);
    }

    [Fact(DisplayName = "AC-11401.1 all 참이면 with가 모두 있을 때만 빼고(하나만 있으면 안 뺌), all 거짓·없으면 with 하나라도 있으면 뺀다")]
    public void AllNeedsEveryWith()
    {
        DayRig Rig() => new DayRig()
            .Visit("V001", 1, "4", 40, 1000m).Line("V001", "CARM1", 0m).Line("V001", "LA357", 31650m).Line("V001", "LA248", 32610m)
            .Visit("V002", 2, "4", 40, 1000m).Line("V002", "CARM1", 0m).Line("V002", "LA357", 31650m).Line("V002", "LA248", 32610m)
            .Line("V002", "KK090", 1000m);
        long Total(ClosingExcludeRule rule) => GroupOf(Rig().Read(X("carm", new[] { "CARM1" }, new[] { rule }, NoPrefix, new[] { "LA357" })), "carm").Total;

        Assert.Equal(31650L, Total(DropAll("LA357", "LA248", "KK090")));                                      // V002만 둘 다 있음
        Assert.Equal(0L, Total(Drop("LA357", "LA248", "KK090")));                                             // 하나라도(all 없음)
        Assert.Equal(0L, Total(new ClosingExcludeRule("LA357", new[] { "KK090", "LA248" }, all: false)));     // 하나라도(all 거짓)
        Assert.Equal(31650L * 2, Total(DropAll("LA357", "KK090", "MM010")));                                  // 둘 다 있는 진료 없음
        Assert.Equal(31650L, Total(Drop("LA357", "KK090")));                                                  // V002만 KK090
        Assert.Equal(0L, Total(DropAll("LA357", "LA248")));                                                   // with 하나면 all도 그 하나
    }

    [Fact(DisplayName = "AC-11401.1 같은 code 규칙이 여럿이면 하나라도 맞으면 뺀다(똑같은 규칙 둘도 받는다)")]
    public void SameCodeRulesAnyMatch()
    {
        DayRig Rig() => new DayRig()
            .Visit("V001", 1, "4", 40, 1000m).Line("V001", "CARM1", 0m).Line("V001", "LA357", 31650m).Line("V001", "LA248", 32610m);
        long Total(params ClosingExcludeRule[] rules) =>
            GroupOf(Rig().Read(X("carm", new[] { "CARM1" }, rules, NoPrefix, new[] { "LA357", "LA248" })), "carm").Total;

        Assert.Equal(31650L + 32610L, Total(Drop("LA357", "ZZ1"), DropAll("LA357", "LA248", "ZZ2")));
        Assert.Equal(32610L, Total(Drop("LA357", "ZZ1"), DropAll("LA357", "LA248", "ZZ2"), Drop("LA357", "LA248")));
        Assert.Equal(32610L, Total(Drop("LA357", "LA248"), Drop("LA357", "LA248")));
    }

    [Fact(DisplayName = "AC-11401.1 매출 규칙 묶음도 빠진 처방의 규칙 금액(앞글자·셀 코드)을 더하지 않는다")]
    public void RuleDropsRuleAmount()
    {
        var result = new DayRig()
            .Visit("V001", 1, "4", 40, 1000m).Line("V001", "CARM1", 0m).Line("V001", "LA358", 200000m).Line("V001", "MM010", 5000m)
            .Visit("V002", 2, "4", 40, 1000m).Line("V002", "CARM1", 0m).Line("V002", "LA272", 15000m).Line("V002", "KK090", 32610m)
            .Read(X("carm", new[] { "CARM1" }, new[] { Drop("LA358", "MM010"), Drop("KK090", "LA272") }, new[] { "LA" }, new[] { "KK090" }));

        var carm = GroupOf(result, "carm");
        Assert.Equal(2L, carm.Patients);
        Assert.Equal(15000L, carm.Total);
    }

    [Fact(DisplayName = "AC-11401.1 매출 규칙이 없는 묶음(관절조영)도 그 처방 금액만 빠지고 같은 진료의 다른 묶음 코드는 그대로 센다, 그 처방만 있던 진료는 빠진다, 원 미만은 묶음 합에서 버림")]
    public void CodeTotalDropsOnlyThatCode()
    {
        var result = new DayRig()
            .Visit("V001", 1, "4", 40, 1000m).Line("V001", "AR1", 1000.6m).Line("V001", "AR2", 500.7m).Line("V001", "KK090", 32610m)
            .Visit("V002", 2, "4", 40, 1000m).Line("V002", "AR2", 500m).Line("V002", "KK090", 32610m)
            .Visit("V003", 3, "4", 40, 1000m).Line("V003", "AR2", 300.5m)
            .Read(X("arthro", new[] { "AR1", "AR2" }, new[] { Drop("AR2", "KK090") }), G("eswt", "KK090"));

        var arthro = GroupOf(result, "arthro");
        Assert.Equal(2L, arthro.Patients);
        Assert.Equal(1301L, arthro.Total);    // 1,000.6 + 300.5 = 1,301.1 → 버림 (AR2 500.7·500은 안 셈)
        Assert.Equal(65220L, GroupOf(result, "eswt").Total);
        Assert.Equal(2L, GroupOf(result, "eswt").Patients);
    }

    [Fact(DisplayName = "AC-11401.1 진료·치료현황 묶음(도수상담)·ESWT 묶음(ESWT Standard)에도 규칙이 먹는다")]
    public void CountOnlyGroupsUseRules()
    {
        DayRig Rig() => new DayRig()
            .Visit("V001", 1, "1", 40, 1000m, "MC1", "ES1", "MM010")
            .Visit("V002", 2, "4", 40, 1000m, "MC1", "ES1")
            .Visit("V003", 3, "3", 40, 1000m, "MC2", "ES2", "MM010");
        var plain = Rig().Read(G("manualConsult", "MC1", "MC2"), G("eswtStd", "ES1", "ES2"));
        Assert.Equal(3L, GroupOf(plain, "manualConsult").Patients);
        Assert.Equal(3L, GroupOf(plain, "eswtStd").Patients);

        var result = Rig().Read(
            X("manualConsult", new[] { "MC1", "MC2" }, new[] { Drop("MC1", "MM010") }),
            X("eswtStd", new[] { "ES1", "ES2" }, new[] { DropAll("ES2", "MM010", "MC2") }));
        var consult = GroupOf(result, "manualConsult");
        Assert.Equal(2L, consult.Patients);
        Assert.Equal(new long[] { 0, 1, 1 }, Three(consult));
        var eswtStd = GroupOf(result, "eswtStd");
        Assert.Equal(2L, eswtStd.Patients);
        Assert.Equal(new long[] { 1, 0, 1 }, Three(eswtStd));
    }

    [Fact(DisplayName = "AC-11401.1 overlap(씨암·SONO 함께 있는 진료)은 묶음마다 자기 쓸 처방으로 센다: 씨암 LA247 ← SONO1이면 씨암 쪽 금액만 줄고, 규칙 없는 SONO는 그대로")]
    public void OverlapUsesOwnCodes()
    {
        var plain = OverlapDay().Read(R("carm", new[] { "CARM1" }, La), R("sono", new[] { "SONO1" }, La, new[] { "KK090" }));
        var result = OverlapDay().Read(
            X("carm", new[] { "CARM1" }, new[] { Drop("LA247", "SONO1") }, La), R("sono", new[] { "SONO1" }, La, new[] { "KK090" }));

        var overlap = Assert.IsType<ClosingOverlap>(result.Overlap);
        Assert.Equal(new long[] { 1, 213800, 278060 }, new[] { overlap.Visits, overlap.Carm, overlap.Sono });
        Assert.Equal(200000L + 213800L + 15825L, GroupOf(result, "carm").Total);
        Assert.Equal(3L, GroupOf(result, "carm").Patients);
        Assert.Equal(JsonOf(GroupOf(plain, "sono")), JsonOf(GroupOf(result, "sono")));
    }

    [Fact(DisplayName = "AC-11401.1 묶음 코드를 빼는 규칙(CARM1 ← SONO1)이면 함께 있는 진료가 씨암에서 빠져 overlap 0건, SONO는 그대로. SONO 쪽 규칙도 같고, 맞는 규칙이 없으면 그대로")]
    public void OverlapDropsWhenGroupCodeRuled()
    {
        var plain = OverlapDay().Read(R("carm", new[] { "CARM1" }, La), R("sono", new[] { "SONO1" }, La, new[] { "KK090" }));

        var carmOut = OverlapDay().Read(
            X("carm", new[] { "CARM1" }, new[] { Drop("CARM1", "SONO1") }, La), R("sono", new[] { "SONO1" }, La, new[] { "KK090" }));
        var overlap = Assert.IsType<ClosingOverlap>(carmOut.Overlap);
        Assert.Equal(new long[] { 0, 0, 0 }, new[] { overlap.Visits, overlap.Carm, overlap.Sono });
        Assert.Equal(200000L + 15825L, GroupOf(carmOut, "carm").Total);
        Assert.Equal(2L, GroupOf(carmOut, "carm").Patients);
        Assert.Equal(JsonOf(GroupOf(plain, "sono")), JsonOf(GroupOf(carmOut, "sono")));

        var sonoOut = OverlapDay().Read(
            R("carm", new[] { "CARM1" }, La), X("sono", new[] { "SONO1" }, new[] { Drop("SONO1", "CARM1") }, La, new[] { "KK090" }));
        var sonoOverlap = Assert.IsType<ClosingOverlap>(sonoOut.Overlap);
        Assert.Equal(new long[] { 0, 0, 0 }, new[] { sonoOverlap.Visits, sonoOverlap.Carm, sonoOverlap.Sono });
        Assert.Equal(31670L + 32610L + 25000L, GroupOf(sonoOut, "sono").Total);
        Assert.Equal(JsonOf(GroupOf(plain, "carm")), JsonOf(GroupOf(sonoOut, "carm")));

        var other = OverlapDay().Read(
            X("carm", new[] { "CARM1" }, new[] { Drop("CARM1", "ZZ999") }, La), R("sono", new[] { "SONO1" }, La, new[] { "KK090" }));
        Assert.Equal(JsonOf(plain.Overlap), JsonOf(other.Overlap));
        Assert.Equal(JsonOf(plain.Groups), JsonOf(other.Groups));
    }

    [Fact(DisplayName = "AC-11401.1 주사1회환자(injection)·물리치료내원(ptVisit) 묶음은 exclude를 쓰지 않는다(규칙이 맞아도 답이 규칙 없는 것과 같음)")]
    public void InjectionAndPtVisitIgnoreRules()
    {
        DayRig Rig() => new DayRig()
            .Visit("V001", 1, "1", 30, 1000m, "KK090", "MM010")
            .Visit("V002", 2, "4", 30, 1000m, "AA222", "MM010");
        var plain = ClosingFake.DataOf(Rig().Read(G("injection", "KK090"), G("ptVisit", "AA222")));
        var ruled = Rig().Read(
            X("injection", new[] { "KK090" }, new[] { Drop("KK090", "MM010") }),
            X("ptVisit", new[] { "AA222" }, new[] { Drop("AA222", "MM010") }));

        Assert.Equal(plain.GetRawText(), ClosingFake.DataOf(ruled).GetRawText());
        var injection = Assert.IsType<ClosingInjection>(ruled.Injection);
        Assert.Equal(1L, injection.NewPatients);
        Assert.Equal(1L, injection.NewLines);
        Assert.Equal(1L, ruled.Patients.PtVisit);
        Assert.Equal(1L, GroupOf(ruled, "injection").Patients);
        Assert.Equal(1L, GroupOf(ruled, "ptVisit").Patients);
    }

    [Fact(DisplayName = "AC-11401.1 exclude가 없거나(null) 빈 목록이면 지금(0.2.0)과 같은 답이다(묶음·환자현황·overlap·주사·연령 모두)")]
    public void EmptyExcludeIsSameAnswer()
    {
        DayRig Rig() => OverlapDay()
            .Visit("V007", 6, "1", 30, null).Line("V007", "KK090", 1000m).Line("V007", "AA222", 0m)
            .Visit("V008", 7, "4", 50, 1000m).Line("V008", "AA222", 0m).Line("V008", "MM010", 9000m);

        ClosingGroup[] Groups(ClosingExcludeRule[]? exclude) => new[]
        {
            X("carm", new[] { "CARM1" }, exclude, La),
            X("sono", new[] { "SONO1" }, exclude, La, new[] { "KK090" }),
            X("pt", new[] { "MM010" }, exclude),
            X("manualConsult", new[] { "LA272" }, exclude),
            X("injection", new[] { "KK090" }, exclude),
            X("ptVisit", new[] { "AA222" }, exclude),
        };

        var plain = ClosingFake.DataOf(Rig().Read(
            R("carm", new[] { "CARM1" }, La), R("sono", new[] { "SONO1" }, La, new[] { "KK090" }), G("pt", "MM010"), G("manualConsult", "LA272"),
            G("injection", "KK090"), G("ptVisit", "AA222")));
        Assert.Equal(plain.GetRawText(), ClosingFake.DataOf(Rig().Read(Groups(null))).GetRawText());
        Assert.Equal(plain.GetRawText(), ClosingFake.DataOf(Rig().Read(Groups(new ClosingExcludeRule[0]))).GetRawText());
    }

    public static IEnumerable<object?[]> BadExcludes()
    {
        ClosingGroup Bad(params ClosingExcludeRule[] rules) => X("carm", new[] { "CARM1" }, rules);
        yield return new object?[] { Bad(Enumerable.Range(0, 21).Select(i => Drop("X" + i, "KK090")).ToArray()) };  // 규칙 21개
        yield return new object?[] { Bad((ClosingExcludeRule)null!) };                                            // 규칙 null
        yield return new object?[] { Bad(Drop("LA357")) };                                                        // with 0개
        yield return new object?[] { Bad(Drop("LA357", "A1", "A2", "A3", "A4", "A5", "A6")) };                    // with 6개
        yield return new object?[] { Bad(new ClosingExcludeRule("LA357", null!)) };                               // with null
        yield return new object?[] { Bad(Drop("", "LA248")) };                                                    // code 빈 글자
        yield return new object?[] { Bad(Drop("  ", "LA248")) };                                                  // code 빈칸뿐
        yield return new object?[] { Bad(Drop("LA  357", "LA248")) };                                             // code 가운데 빈칸 두 칸
        yield return new object?[] { Bad(Drop("LA\t357", "LA248")) };                                             // code 가운데 탭
        yield return new object?[] { Bad(Drop(new string('L', 21), "LA248")) };                                   // code 21자
        yield return new object?[] { Bad(Drop(null!, "LA248")) };                                                 // code null
        yield return new object?[] { Bad(Drop("LA357", "")) };                                                    // with 빈 글자
        yield return new object?[] { Bad(Drop("LA357", "LA248", "KK  090")) };                                    // with 빈칸 두 칸
        yield return new object?[] { Bad(Drop("LA357", "KK\t090")) };                                             // with 탭
        yield return new object?[] { Bad(Drop("LA357", new string('K', 21))) };                                   // with 21자
        yield return new object?[] { Bad(Drop("LA357", (string)null!)) };                                         // with 글자 null
    }

    [Theory(DisplayName = "AC-11401.1 규칙 21개·null 규칙·with 0개·6개·null·code/with 빈 글자·빈칸뿐·빈칸 두 칸·탭·21자·null은 DB에 닿기 전에 E-HELPER-BAD-MESSAGE")]
    [MemberData(nameof(BadExcludes))]
    public void RefusesBadExclude(ClosingGroup group)
    {
        var db = ClosingFake.Quiet();
        var error = Assert.ThrowsAny<HelperException>(() => ClosingDay.Read(db, Synthetic.Scope, ClosingFake.Day, new[] { group }));
        Assert.Equal(ErrorCodes.BadMessage, error.Code);
        Assert.Empty(db.Calls);
    }

    [Fact(DisplayName = "AC-11401.1 규칙 20개·with 5개·가운데 빈칸 코드('PROLO C')는 받고, 주사1회환자·물리치료내원 묶음의 규칙도 꼴은 본다")]
    public void AcceptsTwentyRules()
    {
        var rules = Enumerable.Range(0, 19).Select(i => Drop("X" + i, "A1", "A2", "A3", "A4", "PROLO C"))
            .Concat(new[] { DropAll("PROLO C", "HYALU MINI") }).ToArray();
        var result = ExcludeDay().Read(X("carm", new[] { "CARM1" }, rules));
        Assert.Equal(3L, GroupOf(result, "carm").Patients);

        var db = ClosingFake.Quiet();
        Assert.Equal(ErrorCodes.BadMessage, Assert.ThrowsAny<HelperException>(() => ClosingDay.Read(db, Synthetic.Scope, ClosingFake.Day,
            new[] { X("injection", new[] { "KK090" }, new[] { Drop("KK090") }) })).Code);
        Assert.Equal(ErrorCodes.BadMessage, Assert.ThrowsAny<HelperException>(() => ClosingDay.Read(db, Synthetic.Scope, ClosingFake.Day,
            new[] { X("ptVisit", new[] { "AA222" }, Enumerable.Range(0, 21).Select(i => Drop("X" + i, "A1")).ToArray()) })).Code);
        Assert.Empty(db.Calls);
    }

    [Fact(DisplayName = "AC-11401.1 규칙이 있어도 문장·매개변수는 그대로(주사1회환자 InjectionFirstSql 포함)이고 규칙 글자는 어느 문장·매개변수에도 없다")]
    public void ExcludeAddsNoSql()
    {
        var plain = ExcludeDay();
        plain.Read(G("carm", "CARM1"), G("injection", "KK090"));
        var excluded = ExcludeDay();
        excluded.Read(
            X("carm", new[] { "CARM1" }, new[] { Drop("QZ1", "QW1"), DropAll("CARM1", "KK090", "QW1") }),
            X("injection", new[] { "KK090" }, new[] { Drop("QZ1", "QW1") }));

        string Calls(DayRig rig) => string.Join("\n", rig.Db.Calls.Select(call =>
            call.Sql.Length + ":" + string.Join(",", call.Args.OrderBy(a => a.Key, StringComparer.Ordinal).Select(a => a.Key + "=" + a.Value))));
        Assert.Equal(plain.Db.Calls.Select(call => call.Sql), excluded.Db.Calls.Select(call => call.Sql));
        Assert.Equal(Calls(plain), Calls(excluded));
        foreach (var call in excluded.Db.Calls)
        {
            Assert.DoesNotContain("QZ1", call.Sql, StringComparison.Ordinal);
            Assert.DoesNotContain("QW1", call.Sql, StringComparison.Ordinal);
            Assert.All(call.Args.Values, value => Assert.NotEqual("QZ1", value as string));
            Assert.All(call.Args.Values, value => Assert.NotEqual("QW1", value as string));
        }
    }

    private static string JsonOf(object? value) => JsonSerializer.Serialize(value);

    // ---- AC-3711.1 그날 두 번 센 돈(overlap.shared, erp-closing-range design.md 14절) -----------------------------

    /// <summary>씨암 셀 코드 LA358·LA272(앞글자 없음, 사용자 설정 모양). exclude가 null이면 그 칸을 보내지 않은 것이다.</summary>
    private static ClosingGroup CarmCells(ClosingExcludeRule[]? exclude = null) =>
        X("carm", new[] { "CARM1" }, exclude, NoPrefix, new[] { "LA358", "LA272" });

    /// <summary>SONO 셀 코드 LA247·LA272(앞글자 없음, 사용자 설정 모양).</summary>
    private static ClosingGroup SonoCells(ClosingExcludeRule[]? exclude = null) =>
        X("sono", new[] { "SONO1" }, exclude, NoPrefix, new[] { "LA247", "LA272" });

    /// <summary>함께 있는 진료 V001(CARM1 · SONO1 · LA358 213,800 · LA247 31,650) · 씨암만 V002(LA272 15,825).</summary>
    private static DayRig SharedDay() => new DayRig()
        .Visit("V001", 1, "4", 40, 1000m).Line("V001", "CARM1", 0m).Line("V001", "SONO1", 0m)
            .Line("V001", "LA358", 213800m).Line("V001", "LA247", 31650m)
        .Visit("V002", 2, "4", 40, 1000m).Line("V002", "CARM1", 0m).Line("V002", "LA272", 15825m);

    /// <summary>웹이 받는 JSON의 overlap 네 칸(visits·carm·sono·shared). 칸이 없으면 -1.</summary>
    private static long[] Four(ClosingDayResult result)
    {
        var overlap = ClosingFake.DataOf(result).GetProperty("overlap");
        return new[] { "visits", "carm", "sono", "shared" }
            .Select(name => overlap.TryGetProperty(name, out var cell) ? cell.GetInt64() : -1L).ToArray();
    }

    [Fact(DisplayName = "AC-11401.1 시안 예: 씨암 셀 코드 LA358·LA272 / SONO 셀 코드 LA247·LA272, 함께 있는 진료 CARM1·SONO1·LA358·LA247 → shared 0, visits·carm·sono·groups는 지금 셈 그대로, 씨암만 있는 진료의 LA272는 안 듦")]
    public void SharedZeroWithoutCommonCode()
    {
        var result = SharedDay().Read(CarmCells(), SonoCells());

        Assert.Equal(new long[] { 1, 213800, 31650, 0 }, Four(result));
        Assert.Equal(213800L + 15825L, GroupOf(result, "carm").Total);
        Assert.Equal(31650L, GroupOf(result, "sono").Total);
        Assert.Equal(2L, GroupOf(result, "carm").Patients);
        Assert.Equal(1L, GroupOf(result, "sono").Patients);
    }

    [Fact(DisplayName = "AC-11401.1 함께 있는 진료에 LA272가 있으면 shared = 그 LA272 금액, 함께 있는 진료 둘의 겹친 금액은 더하고 원 미만은 다 더한 뒤 버림(JSON shared 칸)")]
    public void SharedIsCommonCodeAmount()
    {
        var one = SharedDay().Line("V001", "LA272", 15825.5m).Read(CarmCells(), SonoCells());
        Assert.Equal(new long[] { 1, 229625, 47475, 15825 }, Four(one));   // 씨암 213,800 + 15,825.5 · SONO 31,650 + 15,825.5 → 버림
        Assert.Equal(15825L, ClosingFake.DataOf(one).GetProperty("overlap").GetProperty("shared").GetInt64());
        Assert.Equal(213800L + 15825L + 15825L, GroupOf(one, "carm").Total);
        Assert.Equal(47475L, GroupOf(one, "sono").Total);

        var two = SharedDay().Line("V001", "LA272", 15825.5m)
            .Visit("V003", 3, "1", 40, 1000m).Line("V003", "CARM1", 0m).Line("V003", "SONO1", 0m)
                .Line("V003", "LA272", 15825.5m).Line("V003", "LA247", 31650m)
            .Read(CarmCells(), SonoCells());
        Assert.Equal(new long[] { 2, 245451, 94951, 31651 }, Four(two));   // shared 15,825.5 × 2 = 31,651(진료마다 버리면 31,650)
    }

    [Fact(DisplayName = "AC-11401.1 읽지 않을 처방 규칙으로 SONO 쪽에서 LA272가 빠지면(LA272 ← LA358) shared에 안 듦, 씨암 쪽에서 빠져도 같다")]
    public void SharedSkipsExcludedCode()
    {
        DayRig Rig() => SharedDay().Line("V001", "LA272", 15825m);

        var sonoOut = Rig().Read(CarmCells(), SonoCells(new[] { Drop("LA272", "LA358") }));
        Assert.Equal(new long[] { 1, 229625, 31650, 0 }, Four(sonoOut));

        var carmOut = Rig().Read(CarmCells(new[] { Drop("LA272", "LA247") }), SonoCells());
        Assert.Equal(new long[] { 1, 213800, 47475, 0 }, Four(carmOut));
        Assert.Equal(213800L + 15825L, GroupOf(carmOut, "carm").Total);   // 씨암만 V002에는 LA247이 없어 LA272가 그대로 든다
    }

    [Fact(DisplayName = "AC-11401.1 앞글자 규칙끼리 겹치면(씨암·SONO 둘 다 LA) 그 코드 금액이 shared에 들고, 한쪽 규칙에만 맞는 줄(SONO 더 셀 코드 KK090)은 안 들며, 두 규칙에 맞는 줄도 코드마다 한 번")]
    public void SharedWithPrefixRules()
    {
        var result = OverlapDay().Read(R("carm", new[] { "CARM1" }, La), R("sono", new[] { "SONO1" }, La, new[] { "KK090" }));
        Assert.Equal(new long[] { 1, 245450, 278060, 245450 }, Four(result));   // 213,800 + 31,650.5 → 버림

        var twice = OverlapDay().Read(
            R("carm", new[] { "CARM1" }, La, new[] { "LA358" }), R("sono", new[] { "SONO1" }, La, new[] { "KK090", "LA247" }));
        Assert.Equal(new long[] { 1, 245450, 278060, 245450 }, Four(twice));
    }

    [Fact(DisplayName = "AC-11401.1 overlap이 null인 조건은 그대로(한쪽만 규칙·한 묶음 없음), 둘 다 규칙인데 함께 있는 진료가 없으면 네 칸 모두 0")]
    public void SharedKeepsNullRules()
    {
        Assert.Null(SharedDay().Line("V001", "LA272", 15825m).Read(G("carm", "CARM1"), SonoCells()).Overlap);
        Assert.Null(SharedDay().Line("V001", "LA272", 15825m).Read(CarmCells(), G("sono", "SONO1")).Overlap);
        Assert.Null(SharedDay().Line("V001", "LA272", 15825m).Read(CarmCells()).Overlap);
        Assert.Null(SharedDay().Line("V001", "LA272", 15825m).Read(SonoCells()).Overlap);

        var none = new DayRig()
            .Visit("V001", 1, "4", 40, 1000m).Line("V001", "CARM1", 0m).Line("V001", "LA272", 15825m)
            .Visit("V002", 1, "4", 40, 1000m).Line("V002", "SONO1", 0m).Line("V002", "LA272", 15825m)
            .Read(CarmCells(), SonoCells());
        Assert.Equal(new long[] { 0, 0, 0, 0 }, Four(none));
    }

    // ---- AC-3603.2 환자현황 -----------------------------------------------------------------------

    [Fact(DisplayName = "AC-11401.1 진찰구분 1·3·4·0 → 신환·90일초진·재진·진찰료 산정안함, ptVisit 묶음이 없으면 ptVisit null이고 빼지 않으며 합계 = 칸의 합")]
    public void CountsExamKinds()
    {
        var result = new DayRig()
            .Visit("V001", 1, "1", 30, 1000m)
            .Visit("V002", 2, "1", 30, 1000m, "AA222")
            .Visit("V003", 3, "3", 30, 1000m)
            .Visit("V004", 4, "4", 30, 1000m, "AA222")
            .Visit("V005", 5, "4", 30, 1000m)
            .Visit("V006", 6, "2", 30, 1000m)
            .Visit("V007", 7, "7", 30, 1000m)
            .Visit("V008", 8, null, 30, 1000m)
            .Visit("V009", 9, "0", 30, 1000m, "AA222")
            .Read();

        var patients = result.Patients;
        Assert.Equal(2, patients.New);
        Assert.Equal(1, patients.First90);
        Assert.Equal(5, patients.Return);
        Assert.Null(patients.PtVisit);
        Assert.Equal(1, patients.NoExamFee);
        Assert.Equal(9, patients.Total);
    }

    [Fact(DisplayName = "AC-11401.1 물리치료내원 코드를 받은 재진·산정안함 환자는 ptVisit으로 옮기고(재진·산정안함에서 뺌), 신환·90일초진은 그대로")]
    public void MovesPtVisitPatients()
    {
        var result = new DayRig()
            .Visit("V001", 1, "1", 30, 1000m, "AA222")
            .Visit("V002", 2, "3", 30, 1000m, "aa222")
            .Visit("V003", 3, "4", 30, 1000m, "AA222", "MM010")
            .Visit("V004", 4, "4", 30, 1000m, "MM010")
            .Visit("V005", 5, "0", 30, 1000m, "PTX")
            .Visit("V006", 6, "0", 30, 1000m)
            .Visit("V007", 7, "4", 30, 1000m)
            .Read(G("ptVisit", "AA222", "PTX"));

        var patients = result.Patients;
        Assert.Equal(1, patients.New);
        Assert.Equal(1, patients.First90);
        Assert.Equal(2, patients.PtVisit);
        Assert.Equal(2, patients.Return);
        Assert.Equal(1, patients.NoExamFee);
        Assert.Equal(7, patients.Total);
    }

    [Theory(DisplayName = "AC-11401.1 그날 두 번 온 사람은 1 → 3 → 재진 → 0 차례로 앞선 하나로 센다")]
    [InlineData("4", "1", "new")]
    [InlineData("0", "1", "new")]
    [InlineData("3", "1", "new")]
    [InlineData("4", "3", "first90")]
    [InlineData("0", "3", "first90")]
    [InlineData("0", "4", "return")]
    [InlineData("0", "7", "return")]
    [InlineData("0", "0", "noExamFee")]
    public void TwoVisitsTakeFirstKind(string first, string second, string expected)
    {
        var result = new DayRig()
            .Visit("V001", 7, first, 30, 1000m)
            .Visit("V002", 7, second, 30, 2000m)
            .Read();

        var patients = result.Patients;
        var counts = new Dictionary<string, long>
        {
            ["new"] = patients.New,
            ["first90"] = patients.First90,
            ["return"] = patients.Return,
            ["noExamFee"] = patients.NoExamFee,
        };
        Assert.Equal(1, patients.Total);
        foreach (var pair in counts) Assert.Equal(pair.Key == expected ? 1 : 0, pair.Value);
    }

    // ---- AC-3603.3 묶음 사람 수·3분류 ---------------------------------------------------------------

    [Fact(DisplayName = "AC-11401.1 묶음마다 서로 다른 환자 수와 3분류(재진 = 신환·90일초진이 아닌 모두), 한 사람이 두 묶음에 들면 묶음마다 센다")]
    public void CountsGroupPatients()
    {
        var result = new DayRig()
            .Visit("V001", 1, "1", 30, 1000m, "CARM1", "SONO1")
            .Visit("V002", 2, "3", 30, 1000m, "CARM1")
            .Visit("V003", 3, "4", 30, 1000m, "CARM1", "AA222")
            .Visit("V004", 4, "0", 30, 1000m, "SONO1")
            .Visit("V005", 5, "4", 30, 1000m, "MM010")
            .Visit("V006", 5, "4", 30, 1000m, "CARM1")
            .Visit("V007", 6, "1", 30, 1000m, "MM010")
            .Read(G("carm", "CARM1"), G("sono", "SONO1"), G("ptVisit", "AA222"), G("pt", "MM010", "MM015"));

        var carm = GroupOf(result, "carm");
        Assert.Equal(4, carm.Patients);
        Assert.Equal(new long[] { 1, 1, 2 }, Three(carm));
        var sono = GroupOf(result, "sono");
        Assert.Equal(2, sono.Patients);
        Assert.Equal(new long[] { 1, 0, 1 }, Three(sono));
        var pt = GroupOf(result, "pt");
        Assert.Equal(2, pt.Patients);
        Assert.Equal(new long[] { 1, 0, 1 }, Three(pt));
        var ptVisit = GroupOf(result, "ptVisit");
        Assert.Equal(1, ptVisit.Patients);
        Assert.Equal(new long[] { 0, 0, 1 }, Three(ptVisit));
    }

    [Fact(DisplayName = "AC-11401.1 묶음 코드를 받은 환자가 없으면 patients·3분류·total·unpaidVisits가 모두 0이다")]
    public void EmptyGroupIsZero()
    {
        var result = new DayRig()
            .Visit("V001", 1, "1", 30, null, "CARM1")
            .Read(G("eswt", "ESWT7", "ESWT10"));

        var eswt = GroupOf(result, "eswt");
        Assert.Equal(0, eswt.Patients);
        Assert.Equal(new long[] { 0, 0, 0 }, Three(eswt));
        Assert.Equal(0, eswt.Total);
        Assert.Equal(0, eswt.UnpaidVisits);
    }

    // ---- AC-3603.4 연령 ---------------------------------------------------------------------------

    [Fact(DisplayName = "AC-11401.1 ages는 늘 '0'~'90' 10줄이고 9세 '0'·10세 '10'·99세 '90'·100세 '90', 줄마다 3분류")]
    public void CountsAgeBands()
    {
        var empty = Quiet();
        Assert.Equal(new[] { "0", "10", "20", "30", "40", "50", "60", "70", "80", "90" }, empty.Ages.Select(row => row.Band));
        Assert.All(empty.Ages, row => Assert.Equal(new long[] { 0, 0, 0 }, Three(row)));

        var result = new DayRig()
            .Visit("V001", 1, "1", 9, 1000m)
            .Visit("V002", 2, "3", 0, 1000m)
            .Visit("V003", 3, "4", 10, 1000m)
            .Visit("V004", 4, "0", 19, 1000m)
            .Visit("V005", 5, "1", 99, 1000m)
            .Visit("V006", 6, "4", 100, 1000m)
            .Visit("V007", 7, "3", 45, 1000m)
            .Read();

        Assert.Equal(new long[] { 1, 1, 0 }, Three(BandOf(result, "0")));
        Assert.Equal(new long[] { 0, 0, 2 }, Three(BandOf(result, "10")));
        Assert.Equal(new long[] { 0, 1, 0 }, Three(BandOf(result, "40")));
        Assert.Equal(new long[] { 1, 0, 1 }, Three(BandOf(result, "90")));
        Assert.Equal(7, result.Ages.Sum(row => row.New + row.First90 + row.Return));
        Assert.Equal(0, result.Warnings.UnknownAge);
    }

    [Fact(DisplayName = "AC-11401.1 생년월일이 없거나 틀린 환자(만 나이 null)는 연령 표에 넣지 않고 unknownAge에 사람 수로 센다")]
    public void UnknownAgeIsCounted()
    {
        var result = new DayRig()
            .Visit("V001", 1, "1", null, 1000m)
            .Visit("V002", 1, "4", null, 1000m)
            .Visit("V003", 2, "4", null, 1000m)
            .Visit("V004", 3, "4", 50, 1000m)
            .Read();

        Assert.Equal(2, result.Warnings.UnknownAge);
        Assert.Equal(1, result.Ages.Sum(row => row.New + row.First90 + row.Return));
        Assert.Equal(new long[] { 0, 0, 1 }, Three(BandOf(result, "50")));
        Assert.Equal(3, result.Patients.Total);
    }

    [Fact(DisplayName = "AC-11401.1 만 나이는 그 사람의 첫 진료 값이다")]
    public void AgeFromFirstVisit()
    {
        var result = new DayRig()
            .Visit("V001", 1, "4", 39, 1000m)
            .Visit("V002", 1, "4", 40, 1000m)
            .Read();

        Assert.Equal(new long[] { 0, 0, 1 }, Three(BandOf(result, "30")));
        Assert.Equal(new long[] { 0, 0, 0 }, Three(BandOf(result, "40")));
    }

    // ---- AC-3604.1 금액 여덟 칸 ---------------------------------------------------------------------

    private static RevenueDay RevenueOf(FakeDb db) => Assert.Single(RevenueDays.Read(db, Synthetic.Scope, ClosingFake.Day, ClosingFake.Day).Days);

    [Fact(DisplayName = "AC-11401.1 확정된 날: total·insurer·noncovered·receivableIn = revenue.days 그날 값, cash·card·transfer = 정상수납 + 미수입금, received = 셋의 합")]
    public void ConfirmedMoney()
    {
        var revenue = RevenueOf(ClosingFake.Quiet());
        var result = Quiet();
        var money = result.Money;

        Assert.False(revenue.Unconfirmed);
        Assert.False(revenue.SplitUnconfirmed);
        Assert.Equal(revenue.Total, money.Total);
        Assert.Equal(revenue.Insurer, money.Insurer);
        Assert.Equal(revenue.Noncovered, money.Noncovered);
        Assert.Equal(revenue.ReceivableIn, money.ReceivableIn);
        Assert.Equal(1050000L, money.Total);
        Assert.Equal(310000L, money.Insurer);
        Assert.Equal(405000L, money.Noncovered);
        Assert.Equal(24000L, money.ReceivableIn);
        Assert.Equal(207000L, money.Cash);
        Assert.Equal(308000L, money.Card);
        Assert.Equal(109000L, money.Transfer);
        Assert.Equal(624000L, money.Received);
        Assert.False(result.Warnings.MoneyUnconfirmed);
        Assert.False(result.Warnings.SplitUnconfirmed);
    }

    [Fact(DisplayName = "AC-11401.1 원 미만은 칸마다 버린다(현금 = 정상수납 현금 버림 + 미수입금 현금 버림)")]
    public void TruncatesEachField()
    {
        var rig = new DayRig();
        RevenueFake.Row(rig.Db, RevenueSql.FinanceNormal, 1000.9m, 300.5m, 400.7m, 200.9m, 300.9m, 100.9m);
        RevenueFake.Row(rig.Db, RevenueSql.FinanceReceivable, 50.9m, 10.9m, 5.9m, 7.9m, 8.9m, 9.9m);
        RevenueFake.Row(rig.Db, RevenueSql.FinanceNormalExtra, 450.4m, 150m);
        RevenueFake.Row(rig.Db, RevenueSql.FinanceReceivableExtra, 15.9m, 4.9m);
        var money = rig.Read().Money;

        Assert.Equal(1051L, money.Total);
        Assert.Equal(311L, money.Insurer);
        Assert.Equal(406L, money.Noncovered);
        Assert.Equal(26L, money.ReceivableIn);
        Assert.Equal(207L, money.Cash);
        Assert.Equal(308L, money.Card);
        Assert.Equal(109L, money.Transfer);
        Assert.Equal(624L, money.Received);
    }

    // 웹앱 도우미 0.14.1과 합침(spec erp-bit-anywhere AC-3808.4): 청구 도우미 0.13.0(spec bit-total AC-6912.1)부터 revenue.days가 세 검사(환불·변경수납·예치금·연결 중복)를
    // 돌리지 않고 그런 날도 같은 문장 넷으로 확정한다. 그래서 그런 날은 이제 unconfirmed가 아니고, 여덟 칸은 revenue.days 값(= 같은 수납 줄 합)이다
    [Theory(DisplayName = "AC-11401.1 세 검사에 걸리던 날도 revenue.days가 확정한 값: 여덟 칸 = FinanceNormal·FinanceReceivable 합, moneyUnconfirmed false")]
    [InlineData(0)]
    [InlineData(1)]
    [InlineData(2)]
    public void UnconfirmedMoneyIsRawSum(int check)
    {
        var rig = new DayRig();
        RevenueFake.Row(rig.Db, RevenueFake.Checks[check], 1L);
        RevenueFake.Row(rig.Db, RevenueSql.FinanceNormal, 2000000m, 700000m, 600000m, 400000m, 500000m, 60000m);
        RevenueFake.Row(rig.Db, RevenueSql.FinanceReceivable, 30000m, 20000m, 1000m, 3000m, 4000m, 5000m);
        Assert.False(RevenueOf(rig.Db).Unconfirmed);

        var result = rig.Read();
        var money = result.Money;
        Assert.False(result.Warnings.MoneyUnconfirmed);
        Assert.Equal(2030000L, money.Total);
        Assert.Equal(720000L, money.Insurer);
        Assert.Equal(601000L, money.Noncovered);
        Assert.Equal(12000L, money.ReceivableIn);
        Assert.Equal(403000L, money.Cash);
        Assert.Equal(504000L, money.Card);
        Assert.Equal(65000L, money.Transfer);
        Assert.Equal(972000L, money.Received);
    }

    [Fact(DisplayName = "AC-11401.1 음수라서 unconfirmed인 날도 그대로 더한 값(음수 포함)과 moneyUnconfirmed true")]
    public void NegativeUnconfirmedIsRawSum()
    {
        var rig = new DayRig();
        RevenueFake.Row(rig.Db, RevenueSql.FinanceNormal, 1000000m, 300000m, 400000m, -10000m, 300000m, 100000m);
        Assert.True(RevenueOf(rig.Db).Unconfirmed);

        var result = rig.Read();
        Assert.True(result.Warnings.MoneyUnconfirmed);
        Assert.Equal(-3000L, result.Money.Cash);
        Assert.Equal(1050000L, result.Money.Total);
        Assert.Equal(-3000L + 308000L + 109000L, result.Money.Received);
    }

    [Fact(DisplayName = "AC-11401.1 splitUnconfirmed 날: insurer·noncovered = 그대로 더한 값, 나머지 칸은 revenue.days 값, splitUnconfirmed true")]
    public void SplitUnconfirmedMoney()
    {
        var rig = new DayRig();
        RevenueFake.Row(rig.Db, RevenueSql.FinanceNormalExtra, 460000m, 150000m);
        var revenue = RevenueOf(rig.Db);
        Assert.True(revenue.SplitUnconfirmed);
        Assert.Null(revenue.Insurer);

        var result = rig.Read();
        var money = result.Money;
        Assert.True(result.Warnings.SplitUnconfirmed);
        Assert.False(result.Warnings.MoneyUnconfirmed);
        Assert.Equal(310000L, money.Insurer);
        Assert.Equal(405000L, money.Noncovered);
        Assert.Equal(revenue.Total, money.Total);
        Assert.Equal(revenue.ReceivableIn, money.ReceivableIn);
        Assert.Equal(207000L, money.Cash);
        Assert.Equal(624000L, money.Received);
    }

    // ---- AC-3604.2 미수발생·감액·장애인기금·환불 ------------------------------------------------------------

    [Fact(DisplayName = "AC-11401.1 unpaidNew·discount·disabledFund·refund = MoneyExtraSql 네 칸(수납일 @day·@nextDay), 원 미만 버림")]
    public void ExtraMoney()
    {
        var rig = new DayRig();
        RevenueFake.Row(rig.Db, ClosingSql.MoneyExtraSql, 622700.9m, 1000m, 17250.5m, 3000m);
        var money = rig.Read().Money;

        Assert.Equal(622700L, money.UnpaidNew);
        Assert.Equal(1000L, money.Discount);
        Assert.Equal(17250L, money.DisabledFund);
        Assert.Equal(3000L, money.Refund);
        var call = Assert.Single(rig.Db.Calls, c => c.Sql == ClosingSql.MoneyExtraSql);
        Assert.Equal(ClosingFake.DayKey, call.Args["@day"]);
        Assert.Equal(ClosingFake.NextDayKey, call.Args["@nextDay"]);
    }

    [Fact(DisplayName = "AC-11401.1 수납 줄이 없으면(NULL) 네 칸은 0이다")]
    public void ExtraMoneyNullIsZero()
    {
        var rig = new DayRig();
        RevenueFake.Row(rig.Db, ClosingSql.MoneyExtraSql, null, null, null, null);
        var money = rig.Read().Money;

        Assert.Equal(0L, money.UnpaidNew);
        Assert.Equal(0L, money.Discount);
        Assert.Equal(0L, money.DisabledFund);
        Assert.Equal(0L, money.Refund);
    }

    [Fact(DisplayName = "AC-11401.1 환불 합이 음수면 부호를 뗀 양수로 낸다")]
    public void RefundIsPositive()
    {
        var rig = new DayRig();
        RevenueFake.Row(rig.Db, ClosingSql.MoneyExtraSql, 0m, 0m, 0m, -3000.9m);
        Assert.Equal(3000L, rig.Read().Money.Refund);
    }

    [Fact(DisplayName = "AC-11401.1 금액을 확정하지 못하는 날에도 미수발생·감액·장애인기금·환불은 채운다")]
    public void ExtraMoneyOnUnconfirmedDay()
    {
        var rig = new DayRig();
        // 웹앱 도우미 0.14.1과 합침(spec erp-bit-anywhere AC-3808.4): 0.13.0부터 revenue.days가 확정하지 못하는 날은 음수 금액뿐이라 현금을 음수로 둔다(UnsupportedFinance는 읽지 않음)
        RevenueFake.Row(rig.Db, RevenueSql.FinanceNormal, 1000000m, 300000m, 400000m, -10000m, 300000m, 100000m);
        RevenueFake.Row(rig.Db, ClosingSql.MoneyExtraSql, 500m, 600m, 700m, 800m);
        var result = rig.Read();

        Assert.True(result.Warnings.MoneyUnconfirmed);
        Assert.Equal(500L, result.Money.UnpaidNew);
        Assert.Equal(600L, result.Money.Discount);
        Assert.Equal(700L, result.Money.DisabledFund);
        Assert.Equal(800L, result.Money.Refund);
    }

    // ---- AC-3604.3 치료별 매출 ------------------------------------------------------------------------

    [Fact(DisplayName = "AC-11401.1 groups[].total = 그날 진료의 묶음 코드 처방 줄 금액 합 — 진찰료·묶음 밖 코드 줄·진료 총진료비는 더하지 않는다")]
    public void GroupTotalIsCodeLineAmounts()
    {
        var result = new DayRig()
            .Visit("V001", 1, "1", 30, 987654m)
            .Line("V001", "AA154", 18000m)      // 진찰료
            .Line("V001", "ESWT7", 70000m)
            .Line("V001", "KK090", 20000m)      // 묶음 밖 코드
            .Visit("V002", 2, "4", 30, 54321m)
            .Line("V002", "ESWT7", 70000m)
            .Line("V002", "MM010", 1010m)
            .Line("V002", "MM010", 1010m)
            .Read(G("eswt", "ESWT7", "ESWT10"), G("pt", "MM010"));

        var eswt = GroupOf(result, "eswt");
        Assert.Equal(2L, eswt.Patients);
        Assert.Equal(140000L, eswt.Total);
        var pt = GroupOf(result, "pt");
        Assert.Equal(1L, pt.Patients);
        Assert.Equal(2020L, pt.Total);
    }

    [Fact(DisplayName = "AC-11401.1 한 묶음의 코드 둘은 함께 더하고, 두 묶음에 든 코드 하나는 묶음마다 더한다")]
    public void GroupTotalSharedCodes()
    {
        var result = new DayRig()
            .Visit("V001", 1, "4", 30, 1000m)
            .Line("V001", "CRYO", 25000m)
            .Line("V001", "CRYO3", 30000m)
            .Line("V001", "CRYO3", 30000m)
            .Visit("V002", 2, "4", 30, 1000m)
            .Line("V002", "MM085", 6710m)
            .Read(G("etc1", "CRYO", "CRYO3"), G("pt", "MM085", "CRYO3"), G("etc2", "MM085"));

        Assert.Equal(85000L, GroupOf(result, "etc1").Total);
        Assert.Equal(66710L, GroupOf(result, "pt").Total);
        Assert.Equal(6710L, GroupOf(result, "etc2").Total);
    }

    [Fact(DisplayName = "AC-11401.1 원 미만은 묶음마다 버린다(진료·줄마다가 아니다)")]
    public void GroupTotalTruncatesPerGroup()
    {
        var result = new DayRig()
            .Visit("V001", 1, "4", 30, 1000m)
            .Line("V001", "MM010", 1010.6m)
            .Line("V001", "MM015", 510.9m)
            .Visit("V002", 2, "4", 30, 1000m)
            .Line("V002", "MM010", 1010.6m)
            .Read(G("pt", "MM010", "MM015"), G("etc1", "MM015"));

        // 1,010.6 + 510.9 + 1,010.6 = 2,532.1 → 2,532 (줄마다 버리면 2,530, 진료마다 버리면 2,531)
        Assert.Equal(2532L, GroupOf(result, "pt").Total);
        Assert.Equal(510L, GroupOf(result, "etc1").Total);
    }

    [Fact(DisplayName = "AC-11401.1 단가 0원 코드(씨암 CARM1·SONO SONO1 처음 코드)와 금액 칸이 비어 있는(NULL) 코드는 0이고 사람 수는 그대로 센다")]
    public void GroupTotalZeroPrice()
    {
        var result = new DayRig()
            .Visit("V001", 1, "4", 30, 50000m)
            .Line("V001", "CARM1", 0m)
            .Visit("V002", 2, "4", 30, 40000m)
            .Line("V002", "SONO1", null)
            .Read(G("carm", "CARM1"), G("sono", "SONO1"));

        Assert.Equal(1L, GroupOf(result, "carm").Patients);
        Assert.Equal(0L, GroupOf(result, "carm").Total);
        Assert.Equal(1L, GroupOf(result, "sono").Patients);
        Assert.Equal(0L, GroupOf(result, "sono").Total);
    }

    [Fact(DisplayName = "AC-11401.1 수납 줄이 없는 진료도 처방 금액은 그대로 더하고, 그 진료 수는 groups[].unpaidVisits(묶음 사람 진료)에 지금처럼 센다")]
    public void GroupTotalCountsUnpaidVisits()
    {
        var result = new DayRig()
            .Visit("V001", 1, "4", 30, null)
            .Line("V001", "ESWT7", 70000m)
            .Visit("V002", 1, "4", 30, 5000m)
            .Line("V002", "MM010", 1010m)
            .Visit("V003", 2, "4", 30, null)
            .Line("V003", "XRAY", 9000m)
            .Visit("V004", 3, "4", 30, null, "CARM1")
            .Read(G("eswt", "ESWT7"), G("pt", "MM010"), G("carm", "CARM1"), G("sono", "SONO1"));

        var eswt = GroupOf(result, "eswt");
        Assert.Equal(70000L, eswt.Total);
        Assert.Equal(1L, eswt.UnpaidVisits);
        // 같은 사람(1)의 수납 없는 진료 V001이 물리치료 묶음에도 센다(묶음 사람 진료)
        var pt = GroupOf(result, "pt");
        Assert.Equal(1010L, pt.Total);
        Assert.Equal(1L, pt.UnpaidVisits);
        Assert.Equal(1L, GroupOf(result, "carm").UnpaidVisits);
        Assert.Equal(0L, GroupOf(result, "sono").UnpaidVisits);
        Assert.Equal(3L, result.Warnings.UnpaidVisits);
    }

    [Fact(DisplayName = "AC-11401.1 warnings.unpaidVisits는 그날 모든 진료 가운데 수납 줄이 없는 진료 수다(묶음 밖 진료 포함)")]
    public void UnpaidVisitsOfDay()
    {
        var result = new DayRig()
            .Visit("V001", 1, "1", 30, null, "CARM1")
            .Visit("V002", 2, "4", 30, null)
            .Visit("V003", 3, "4", 30, null, "XRAY")
            .Visit("V004", 4, "4", 30, 1000m, "CARM1")
            .Read(G("carm", "CARM1"));

        Assert.Equal(3L, result.Warnings.UnpaidVisits);
        Assert.Equal(1L, GroupOf(result, "carm").UnpaidVisits);
        // 진료 총진료비(1,000)는 묶음 금액에 더하지 않는다(CARM1 줄 금액 0)
        Assert.Equal(0L, GroupOf(result, "carm").Total);
    }

    // ---- AC-3604.4 입원 -----------------------------------------------------------------------------

    [Fact(DisplayName = "AC-11401.1 inpatientVisits = InpatientSql 수(외래가 아닌 접수, 이 의원은 늘 0)")]
    public void InpatientVisits()
    {
        Assert.Equal(0L, Quiet().InpatientVisits);
        var rig = new DayRig();
        RevenueFake.Row(rig.Db, ClosingSql.InpatientSql, 2L);
        Assert.Equal(2L, rig.Read().InpatientVisits);
        Assert.Contains("c.OcmPatTyp<>'O'", ClosingSql.InpatientSql, StringComparison.Ordinal);
    }

    // ---- AC-3605.1 예약 ----------------------------------------------------------------------------

    [Fact(DisplayName = "AC-11401.1 reservations.kinds = 메모 번호마다 total·visited·changed·canceled(번호 앞뒤 공백 뗌, 빈 번호도 한 줄), patients = 그날 예약 환자 수")]
    public void Reservations()
    {
        var rig = new DayRig();
        rig.Db.Answer(ClosingSql.ReservationKindsSql, _ => new[]
        {
            new object?[] { "", 2L, 1L, 0L, 1L },
            new object?[] { "1", 10L, 6L, 2L, 3L },
            new object?[] { "14 ", 8, 7, 1, 1 },
        });
        RevenueFake.Row(rig.Db, ClosingSql.ReservationPatientsSql, 19);
        var reservations = rig.Read().Reservations;

        Assert.Equal(new[] { "", "1", "14" }, reservations.Kinds.Select(kind => kind.Kind));
        var shock = reservations.Kinds[1];
        Assert.Equal(new long[] { 10, 6, 2, 3 }, new[] { shock.Total, shock.Visited, shock.Changed, shock.Canceled });
        var manual = reservations.Kinds[2];
        Assert.Equal(new long[] { 8, 7, 1, 1 }, new[] { manual.Total, manual.Visited, manual.Changed, manual.Canceled });
        Assert.Equal(19L, reservations.Patients);
    }

    [Fact(DisplayName = "AC-11401.1 예약이 없으면 kinds는 빈 목록·patients 0, 내원은 살아 있는 예약(OS)·진료 끝난 접수, 취소는 OC, 바꿈은 RsvLog")]
    public void NoReservations()
    {
        var reservations = Quiet().Reservations;
        Assert.Empty(reservations.Kinds);
        Assert.Equal(0L, reservations.Patients);

        var kinds = System.Text.RegularExpressions.Regex.Replace(ClosingSql.ReservationKindsSql, @"\s+", " ");
        Assert.Contains("CASE WHEN r.RsvSts='OS' AND c.OcmPatTyp='O' AND c.OcmRsuYon<>'O' AND c.OcmComStt IN ('HN','PN','TN','VN','OE','WN','OB') THEN 1 ELSE 0 END Visited", kinds, StringComparison.Ordinal);
        Assert.Contains("CASE WHEN r.RsvSts='OC' THEN 1 ELSE 0 END Canceled", kinds, StringComparison.Ordinal);
        Assert.Contains("FROM dbo.RsvLog l WHERE l.RsvLogChtNum=r.RsvChtNum", kinds, StringComparison.Ordinal);
        Assert.Contains("r.RsvDtm>=@from AND r.RsvDtm<@to", kinds, StringComparison.Ordinal);
    }

    // ---- AC-3616.1 예약 메모 'Memo' 번호 합치기(TASK-16, '2번빼고 고쳐' 11번) ------------------------------

    private static long[] Four(ClosingReservationKind kind) => new[] { kind.Total, kind.Visited, kind.Changed, kind.Canceled };

    [Fact(DisplayName = "AC-11401.1 예약 메모 'Memo1'·'memo1'·' 1 '·'1' 네 줄 → '1' 한 줄에 total·visited·changed·canceled 합, 'A1'·'MemoA'·'Memo 1' 같은 다른 꼴은 그대로, 번호 글자 차례")]
    public void MergesMemoNumbers()
    {
        var rig = new DayRig();
        rig.Db.Answer(ClosingSql.ReservationKindsSql, _ => new[]
        {
            new object?[] { "", 1L, 0L, 0L, 1L },
            new object?[] { "1", 4L, 3L, 1L, 1L },
            new object?[] { " 1 ", 3L, 2L, 0L, 1L },
            new object?[] { "14", 2L, 2L, 0L, 0L },
            new object?[] { "A1", 6L, 5L, 0L, 0L },
            new object?[] { "Memo 1", 9L, 9L, 0L, 0L },
            new object?[] { "Memo1", 1L, 1L, 0L, 0L },
            new object?[] { "Memo14", 7L, 6L, 1L, 0L },
            new object?[] { "MemoA", 8L, 8L, 0L, 0L },
            new object?[] { "memo1", 2L, 1L, 1L, 0L },
            new object?[] { "MEMO2", 5L, 4L, 0L, 1L },
        });
        var kinds = rig.Read().Reservations.Kinds;

        Assert.Equal(new[] { "", "1", "14", "2", "A1", "Memo 1", "MemoA" }, kinds.Select(kind => kind.Kind));
        Assert.Equal(new long[] { 1, 0, 0, 1 }, Four(kinds[0]));
        Assert.Equal(new long[] { 4 + 3 + 1 + 2, 3 + 2 + 1 + 1, 1 + 0 + 0 + 1, 1 + 1 + 0 + 0 }, Four(kinds[1]));
        Assert.Equal(new long[] { 2 + 7, 2 + 6, 0 + 1, 0 }, Four(kinds[2]));
        Assert.Equal(new long[] { 5, 4, 0, 1 }, Four(kinds[3]));
        Assert.Equal(new long[] { 6, 5, 0, 0 }, Four(kinds[4]));
        Assert.Equal(new long[] { 9, 9, 0, 0 }, Four(kinds[5]));
        Assert.Equal(new long[] { 8, 8, 0, 0 }, Four(kinds[6]));
    }

    [Fact(DisplayName = "AC-11401.1 예약 메모 번호 규칙은 closing.codes kinds와 같다(같은 메모 글자 → 같은 번호), 예약 환자 수는 그대로")]
    public void MemoNumbersMatchCodeKinds()
    {
        var raws = new[] { "Memo1", "memo14", " Memo20 ", "22", "A1", "MemoA", "Memo 1", "MEMO007" };

        var rig = new DayRig();
        rig.Db.Answer(ClosingSql.ReservationKindsSql, _ => raws.Select(raw => new object?[] { raw, 1L, 1L, 0L, 0L }).ToArray());
        RevenueFake.Row(rig.Db, ClosingSql.ReservationPatientsSql, 8L);
        var reservations = rig.Read().Reservations;

        var codes = ClosingFake.Quiet();
        codes.Answer(ClosingSql.MemoKindsSql, _ => raws.Select(raw => new object?[] { raw, "이름" }).ToArray());
        var kinds = ClosingCodes.Read(codes, Synthetic.Scope, ClosingFake.Day).Kinds;

        Assert.Equal(
            kinds.Select(kind => kind.Kind).OrderBy(kind => kind, StringComparer.Ordinal),
            reservations.Kinds.Select(kind => kind.Kind));
        Assert.Equal(new[] { "007", "1", "14", "20", "22", "A1", "Memo 1", "MemoA" }, reservations.Kinds.Select(kind => kind.Kind));
        Assert.Equal(8L, reservations.Patients);
    }

    // ---- AC-3605.2 주사 ----------------------------------------------------------------------------

    [Fact(DisplayName = "AC-11401.1 injection 묶음이 없으면 injection null이고 HistoryGuard 한 번(revenue.days 안)뿐, InjectionFirstSql은 부르지 않는다")]
    public void NoInjectionGroup()
    {
        var rig = new DayRig().Visit("V001", 1, "1", 30, 1000m, "KK090");
        var result = rig.Read(G("carm", "CARM1"));

        Assert.Null(result.Injection);
        Assert.False(result.Warnings.NoHistory);
        Assert.Equal(0, rig.Count(ClosingSql.InjectionFirstSql));
        Assert.Equal(1, rig.Count(RevenueSql.HistoryGuard));
    }

    [Fact(DisplayName = "AC-11401.1 newPatients = 신환 가운데 주사 묶음 사람, newLines = 그 신환들의 주사 코드 줄 수 합, firstTime = InjectionFirstSql")]
    public void InjectionCounts()
    {
        var rig = new DayRig()
            .Visit("V001", 1, "1", 30, 1000m, "LA358", "LA358", "LA272", "A15")
            .Visit("V002", 1, "1", 30, 1000m, "KK090")
            .Visit("V003", 2, "1", 30, 1000m, "A15")
            .Visit("V004", 3, "3", 30, 1000m, "LA358")
            .Visit("V005", 4, "4", 30, 1000m, "KK090", "KK090")
            .Visit("V006", 5, "1", 30, 1000m, "la272");
        RevenueFake.Row(rig.Db, ClosingSql.InjectionFirstSql, 3L);
        var result = rig.Read(G("injection", "LA358", "LA272", "KK090"));

        var injection = Assert.IsType<ClosingInjection>(result.Injection);
        Assert.Equal(2L, injection.NewPatients);
        Assert.Equal(5L, injection.NewLines);
        Assert.Equal(3L, injection.FirstTime);
        Assert.False(result.Warnings.NoHistory);
        Assert.Equal(4L, GroupOf(result, "injection").Patients);
    }

    [Fact(DisplayName = "AC-11401.1 InjectionFirstSql 매개변수 @c0~@c19: 고른 코드(앞뒤 공백 뗀 대문자) 뒤 빈 자리는 첫 코드로 채운다")]
    public void InjectionCodeSlots()
    {
        var rig = new DayRig();
        rig.Read(G("injection", " la358 ", "KK090"));

        var call = Assert.Single(rig.Db.Calls, c => c.Sql == ClosingSql.InjectionFirstSql);
        var slots = Enumerable.Range(0, 20).Select(i => call.Args["@c" + i]).ToArray();
        Assert.Equal(new object?[] { "LA358", "KK090" }.Concat(Enumerable.Repeat((object?)"LA358", 18)), slots);
        Assert.Equal(ClosingFake.DayKey + "0000", call.Args["@from"]);
    }

    [Fact(DisplayName = "AC-11401.1 HistoryGuard ≠ 0(옛 자료가 따로 있음)이면 firstTime null·noHistory true이고 InjectionFirstSql을 부르지 않는다")]
    public void NoHistoryLeavesFirstTimeNull()
    {
        var rig = new DayRig().Visit("V001", 1, "1", 30, 1000m, "KK090");
        RevenueFake.Row(rig.Db, RevenueSql.HistoryGuard, 1L);
        var result = rig.Read(G("injection", "KK090"));

        var injection = Assert.IsType<ClosingInjection>(result.Injection);
        Assert.Null(injection.FirstTime);
        Assert.Equal(1L, injection.NewPatients);
        Assert.Equal(1L, injection.NewLines);
        Assert.True(result.Warnings.NoHistory);
        Assert.Equal(0, rig.Count(ClosingSql.InjectionFirstSql));
    }

    // ---- AC-3606.1 실패면 일부만 답하지 않는다 ---------------------------------------------------------------

    public static IEnumerable<object?[]> DayStatements() =>
        ClosingFake.Statements.Where(sql => sql != ClosingSql.MemoKindsSql && sql != ClosingFake.CodeListSql)
            .Concat(new[] { RevenueSql.FinanceNormal, RevenueSql.FinanceReceivable, RevenueSql.Patients })
            .Select(sql => new object?[] { sql });

    [Theory(DisplayName = "AC-11401.5 문장 하나라도 읽기에 실패하면 일부만 답하지 않고 E-BIT-READ-FAILED 하나")]
    [MemberData(nameof(DayStatements))]
    public void ReadFailureFailsWhole(string sql)
    {
        var rig = new DayRig().Visit("V001", 1, "1", 30, 1000m, "KK090");
        rig.Db.Fail(sql, BitErrors.ReadFailed);
        Assert.Equal(BitErrors.ReadFailed, Assert.Throws<BitException>(() => rig.Read(G("injection", "KK090"))).Code);
    }

    [Fact(DisplayName = "AC-11401.5 칸이 모자라거나 숫자가 아닌 칸은 지어내지 않고 E-BIT-READ-FAILED")]
    public void BadCellsFail()
    {
        var shortRow = new DayRig();
        shortRow.Db.Answer(ClosingSql.DayVisitsSql, _ => new[] { new object?[] { "V001", 1L, "1", 30 } });
        Assert.Equal(BitErrors.ReadFailed, Assert.Throws<BitException>(() => ClosingDay.Read(shortRow.Db, Synthetic.Scope, ClosingFake.Day, new ClosingGroup[0])).Code);

        var notNumber = new DayRig();
        RevenueFake.Row(notNumber.Db, ClosingSql.MoneyExtraSql, "많음", 0m, 0m, 0m);
        Assert.Equal(BitErrors.ReadFailed, Assert.Throws<BitException>(() => notNumber.Read()).Code);

        var twoRows = new DayRig();
        twoRows.Db.Answer(ClosingSql.InpatientSql, _ => new[] { new object?[] { 0L }, new object?[] { 0L } });
        Assert.Equal(BitErrors.ReadFailed, Assert.Throws<BitException>(() => twoRows.Read()).Code);
    }

    [Fact(DisplayName = "AC-11401.1 AC-11401.5 처방 줄에 금액 칸이 없거나 숫자가 아니면 지어내지 않고 E-BIT-READ-FAILED")]
    public void BadCodeAmountFails()
    {
        var noAmount = new DayRig().Visit("V001", 1, "4", 30, 1000m);
        noAmount.Db.Answer(ClosingSql.DayCodesSql, _ => new[] { new object?[] { "V001", "MM010", 1L } });
        Assert.Equal(BitErrors.ReadFailed, Assert.Throws<BitException>(() => noAmount.Read(G("pt", "MM010"))).Code);

        var notNumber = new DayRig().Visit("V001", 1, "4", 30, 1000m);
        notNumber.Db.Answer(ClosingSql.DayCodesSql, _ => new[] { new object?[] { "V001", "MM010", 1L, "많음" } });
        Assert.Equal(BitErrors.ReadFailed, Assert.Throws<BitException>(() => notNumber.Read(G("pt", "MM010"))).Code);
    }

    // ---- AC-3606.2 답 모양 ------------------------------------------------------------------------

    [Fact(DisplayName = "AC-11401.6 closing.day 답 JSON은 design.md 2절 칸만 있다(이름 그대로, null 칸도 실림, overlap 포함)")]
    public void AnswerShape()
    {
        var withInjection = ClosingFake.DataOf(new DayRig()
            .Visit("V001", 1, "1", 30, 1000m, "KK090")
            .Read(G("injection", "KK090"), G("carm", "CARM1")));
        var rig = new DayRig();
        rig.Db.Answer(ClosingSql.ReservationKindsSql, _ => new[] { new object?[] { "1", 1L, 1L, 0L, 0L } });
        var plain = ClosingFake.DataOf(rig.Read());

        foreach (var data in new[] { withInjection, plain })
        {
            Assert.Equal(
                ClosingFake.Sorted("date", "patients", "groups", "ages", "money", "inpatientVisits", "reservations", "injection", "overlap", "warnings"),
                ClosingFake.Keys(data));
            Assert.Equal(ClosingFake.Sorted("new", "first90", "return", "ptVisit", "noExamFee", "total"), ClosingFake.Keys(data.GetProperty("patients")));
            Assert.Equal(10, data.GetProperty("ages").GetArrayLength());
            foreach (var band in data.GetProperty("ages").EnumerateArray()) Assert.Equal(ClosingFake.Sorted("band", "new", "first90", "return"), ClosingFake.Keys(band));
            Assert.Equal(
                ClosingFake.Sorted("total", "insurer", "receivableIn", "unpaidNew", "noncovered", "discount", "disabledFund", "received", "card", "cash", "transfer", "refund"),
                ClosingFake.Keys(data.GetProperty("money")));
            Assert.Equal(ClosingFake.Sorted("kinds", "patients"), ClosingFake.Keys(data.GetProperty("reservations")));
            Assert.Equal(
                ClosingFake.Sorted("moneyUnconfirmed", "splitUnconfirmed", "unpaidVisits", "unknownAge", "noHistory"),
                ClosingFake.Keys(data.GetProperty("warnings")));
            Assert.Equal(JsonValueKind.String, data.GetProperty("date").ValueKind);
            Assert.Equal(JsonValueKind.Number, data.GetProperty("inpatientVisits").ValueKind);
        }

        Assert.Equal(2, withInjection.GetProperty("groups").GetArrayLength());
        foreach (var group in withInjection.GetProperty("groups").EnumerateArray())
        {
            Assert.Equal(ClosingFake.Sorted("key", "patients", "total", "unpaidVisits", "new", "first90", "return"), ClosingFake.Keys(group));
        }
        Assert.Equal(ClosingFake.Sorted("firstTime", "newPatients", "newLines"), ClosingFake.Keys(withInjection.GetProperty("injection")));
        Assert.Equal(JsonValueKind.Null, plain.GetProperty("injection").ValueKind);
        // 매출 규칙이 없으면 overlap은 null(AC-3604.7)
        Assert.Equal(JsonValueKind.Null, plain.GetProperty("overlap").ValueKind);
        Assert.Equal(JsonValueKind.Null, withInjection.GetProperty("overlap").ValueKind);
        Assert.Equal(JsonValueKind.Null, plain.GetProperty("patients").GetProperty("ptVisit").ValueKind);
        var kind = Assert.Single(plain.GetProperty("reservations").GetProperty("kinds").EnumerateArray());
        Assert.Equal(ClosingFake.Sorted("kind", "total", "visited", "changed", "canceled"), ClosingFake.Keys(kind));
        Assert.Equal(JsonValueKind.Array, plain.GetProperty("groups").ValueKind);
    }

    [Fact(DisplayName = "AC-11401.6 답에는 진료번호·그날 번호 같은 줄 값이 없고 숫자 칸만 있다")]
    public void AnswerHasNoRowValues()
    {
        var data = ClosingFake.DataOf(new DayRig()
            .Visit("VISIT-0000913", 913, "1", 30, 1000m, "CARM1")
            .Visit("VISIT-0000914", 914, "4", 31, 2000m, "AA222")
            .Read(G("carm", "CARM1"), G("ptVisit", "AA222")));
        var text = data.GetRawText();

        Assert.DoesNotContain("VISIT-", text, StringComparison.Ordinal);
        Assert.DoesNotContain("913", text, StringComparison.Ordinal);
        Assert.DoesNotContain("914", text, StringComparison.Ordinal);
    }
}
