using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using Xunit;

namespace ErpAuto.Uis.Tests;

// spec erp-auto TASK-22 REQ-17025: 치료별 신환 · 재진과 신환주사(순수 셈 · 칸 계획). 값은 모두 지어낸 것
public class TreatsTests
{
    private const string Day = "2026-12-20";
    private const string Card = "치료별 신환/90일초진/재진 건수";

    private static UisErpSettings Settings(string json) => UisSettings.Read(JsonDocument.Parse(json).RootElement);

    private static RxGroup G(string key, params string[] codes) => new(key, codes);

    private static RxRow Line(string code, double? qty) => new(code, "처방" + code, qty);

    private static Dictionary<long, double> P(params (long Chart, double Qty)[] charts) => charts.ToDictionary(c => c.Chart, c => c.Qty);

    /// <summary>줄 차례대로 코드 · 환자(차트번호, 총투여량)</summary>
    private static (List<RxRow> Lines, Dictionary<int, IReadOnlyDictionary<long, double>?> Slips) Table(params (string Code, Dictionary<long, double> Charts)[] rows) =>
        (rows.Select(r => Line(r.Code, r.Charts.Values.Sum())).ToList(), rows.Select((r, i) => (r, i)).ToDictionary(x => x.i, x => (IReadOnlyDictionary<long, double>?)x.r.Charts));

    private static Dictionary<long, bool> Visits(params (long Chart, bool Fresh)[] rows) => rows.ToDictionary(r => r.Chart, r => r.Fresh);

    private static string Text(RxTreat t) => $"{t.Key} {t.Fresh?.ToString() ?? "?"}/{t.Rest?.ToString() ?? "?"}";

    private static readonly RxRule[] None = Array.Empty<RxRule>();

    // ---- 셀 줄 ----

    [Fact(DisplayName = "AC-17025.1 다섯 줄은 건수 코드, 기타 줄은 이름이 있을 때 매출 코드로 센다")]
    public void AC_17025_1_groups_from_the_settings()
    {
        var s = Settings("{\"v\":1,\"counts\":{\"carm\":[\"A1\",\"a 1\",\"A2\"],\"eswt\":[\"E1\"],\"ct\":[\"CT\"],\"ptVisit\":[\"PT\"]},"
            + "\"sales\":{\"manual\":[\"M1\"],\"etc1\":[\"K1\"],\"etc2\":[\"K2\"]},\"etcNames\":{\"etc1\":\"크라이오\"}}");
        Assert.Equal(new[] { "carm:A1,A2", "eswt:E1", "etc1:K1" }, RxTreats.Of(s).Select(g => g.Key + ":" + string.Join(",", g.Codes)));
        Assert.Empty(RxTreats.Of(UisSettings.Empty()));
    }

    [Fact(DisplayName = "AC-17016.2 환자 줄을 볼 코드 수: 셀 줄과 규칙의 코드(되풀이는 하나)")]
    public void AC_17016_2_codes_to_read()
    {
        var s = Settings("{\"v\":1,\"counts\":{\"carm\":[\"A1\",\"a 1\",\"A2\"],\"sono\":[\"A2\"],\"ct\":[\"CT\"]},\"sales\":{\"pt\":[\"P1\",\"P2\"]},"
            + "\"excludes\":{\"pt\":[{\"code\":\"P1\",\"with\":[\"A1\",\"W1\"],\"all\":false}]}}");
        Assert.Equal(4, RxTreats.LineCodes(s)); // A1 · A2 · P1 · W1
        Assert.Equal(0, RxTreats.LineCodes(UisSettings.Empty()));
    }

    [Fact(DisplayName = "AC-17025.2 줄 이름 아홉 밖 · 되풀이 · 빈 줄 · 설정이 못 만드는 코드 글자는 받지 않는다")]
    public void AC_17025_2_valid()
    {
        Assert.True(RxTreats.Valid(new RxGroup[0]));
        Assert.True(RxTreats.Valid(new[] { G("carm", "A1"), G("etc4", "MM010 100/100") }));
        foreach (var bad in new[]
        {
            new[] { G("ct", "A1") }, new[] { G("injection", "A1") }, new[] { G("ptVisit", "A1") }, new[] { G("carm", "A1"), G("carm", "A2") }, new[] { G("carm") },
            new[] { G("carm", " A1") }, new[] { G("carm", "12345678901234567890X") }, new[] { G("carm", Enumerable.Range(0, 21).Select(i => "A" + i).ToArray()) },
        })
            Assert.False(RxTreats.Valid(bad));
    }

    [Fact(DisplayName = "AC-17025.3 그날 표에 있고 총투여량이 0이 아닌 줄과 걸리는 규칙의 줄만 위에서 아래로 본다")]
    public void AC_17025_3_lines_to_read()
    {
        var lines = new[] { Line("W", 1), Line("", 9), Line("a 1", 3), Line("Z", 0), Line("A1", 2), Line("X", 4), Line("Q", null) };
        Assert.Equal(new[] { 2, 4 }, RxTreats.Needed(lines, new[] { G("carm", "A1", "NONE") }, None));
        Assert.Empty(RxTreats.Needed(lines, new[] { G("carm", "NONE", "Z") }, None));
        // 총투여량을 못 읽은 줄은 봐야 하는 줄이다(못 알아냄으로 남게)
        Assert.Equal(new[] { 6 }, RxTreats.Needed(lines, new[] { G("sono", "Q") }, None));
        // 그 줄에 걸리는 규칙만: 다른 줄(sono)의 규칙은 보지 않는다
        var rules = new[] { new RxRule("carm", "A1", new[] { "W" }, false), new RxRule("sono", "A1", new[] { "X" }, false) };
        Assert.Equal(new[] { 0, 2, 4 }, RxTreats.Needed(lines, new[] { G("carm", "A1") }, rules));
    }

    // ---- 세기 ----

    [Fact(DisplayName = "AC-17025.4 여러 코드를 받은 분도 한 명으로, 신규면 신환 아니면 재진이다")]
    public void AC_17025_4_people_not_lines()
    {
        var (lines, slips) = Table(("A1", P((1, 1), (2, 2))), ("A2", P((2, 1), (3, 1), (4, 0))), ("B", P((9, 1))));
        var got = RxTreats.Count(lines, new[] { G("arthro", "A1", "A2"), G("manual", "B"), G("eswt", "NONE") }, None, slips, Visits((1, true), (2, false), (3, true), (4, true), (9, false), (77, true)));
        // 총투여량이 0인 분(4)은 받지 않은 것
        Assert.Equal(new[] { "arthro 2/1", "manual 0/1", "eswt 0/0" }, got.Treats.Select(Text));
        Assert.Null(got.Injection);
    }

    [Fact(DisplayName = "AC-17025.4 같이 있으면 세지 않을 처방에 걸린 코드는 그분에게서 뺀다")]
    public void AC_17025_4_rules_take_people_out()
    {
        var (lines, slips) = Table(("A1", P((1, 1), (2, 1))), ("A2", P((2, 1), (3, 1))), ("W", P((2, 1), (3, 1))));
        var visits = Visits((1, false), (2, true), (3, true));
        // A1은 W와 같이면 안 셈: 2번은 A2로는 받았으므로 남는다
        Assert.Equal("carm 2/1", Text(RxTreats.Count(lines, new[] { G("carm", "A1", "A2") }, new[] { new RxRule("carm", "A1", new[] { "W" }, false) }, slips, visits).Treats.Single()));
        var both = new[] { new RxRule("carm", "A1", new[] { "W" }, false), new RxRule("carm", "A2", new[] { "W" }, false) };
        var got = RxTreats.Count(lines, new[] { G("carm", "A1", "A2") }, both, slips, visits);
        Assert.Equal("carm 0/1", Text(got.Treats.Single()));
        Assert.Equal((0L, 0d), (got.Injection!.Fresh, got.Injection.Qty));
        // 다른 줄의 규칙은 이 줄에 걸리지 않는다
        Assert.Equal("arthro 2/1", Text(RxTreats.Count(lines, new[] { G("arthro", "A1", "A2") }, both, slips, visits).Treats.Single()));
    }

    [Fact(DisplayName = "AC-17025.5 신환주사는 씨암 · SONO 코드를 받은 신환과 그분들의 총투여량, 두 줄에 다 고른 코드는 한 번만")]
    public void AC_17025_5_new_injection()
    {
        var (lines, slips) = Table(("A1", P((1, 1), (2, 2), (3, 1))), ("S1", P((2, 1), (4, 3))), ("M1", P((5, 1))));
        var visits = Visits((1, true), (2, true), (3, false), (4, false), (5, true));
        var got = RxTreats.Count(lines, new[] { G("carm", "A1", "S1"), G("sono", "S1"), G("manual", "M1") }, None, slips, visits);
        Assert.Equal(new[] { "carm 2/2", "sono 1/1", "manual 1/0" }, got.Treats.Select(Text));
        Assert.Equal((2L, 4d), (got.Injection!.Fresh, got.Injection.Qty)); // 1번 1 + 2번 (2 + 1)
        // SONO만 골라도 센다
        var only = RxTreats.Count(lines, new[] { G("sono", "S1") }, None, slips, visits).Injection!;
        Assert.Equal((1L, 1d), (only.Fresh, only.Qty));
        // 씨암 줄의 규칙에 걸려도 SONO 줄에서 세는 코드면 주사다
        var rule = new[] { new RxRule("carm", "S1", new[] { "A1" }, false) };
        var ruled = RxTreats.Count(lines, new[] { G("carm", "S1"), G("sono", "S1") }, rule, slips, visits);
        Assert.Equal(new[] { "carm 0/1", "sono 1/1" }, ruled.Treats.Select(Text));
        Assert.Equal((1L, 1d), (ruled.Injection!.Fresh, ruled.Injection.Qty));
    }

    [Fact(DisplayName = "AC-17025.6 환자 줄 하나라도 모르거나 내원일별환자현황이 없거나 거기에 없는 분이면 그 줄은 못 알아냄")]
    public void AC_17025_6_never_guessed()
    {
        var (lines, slips) = Table(("A1", P((1, 1))), ("S1", P((2, 1))), ("M1", P((3, 1))), ("W", P((3, 1))));
        var groups = new[] { G("carm", "A1"), G("sono", "S1"), G("manual", "M1"), G("eswt", "NONE") };
        var visits = Visits((1, true), (2, true), (3, true));
        slips[0] = null;
        var got = RxTreats.Count(lines, groups, None, slips, visits);
        Assert.Equal(new[] { "carm ?/?", "sono 1/0", "manual 1/0", "eswt 0/0" }, got.Treats.Select(Text));
        Assert.Equal((null, null), (got.Injection!.Fresh, got.Injection.Qty)); // 주사는 씨암도 알아야 한다
        slips.Remove(0);
        Assert.Equal("carm ?/?", Text(RxTreats.Count(lines, groups, None, slips, visits).Treats[0]));
        // 규칙의 같이 있을 처방을 모르면 뺄지 말지 모른다
        slips[3] = null;
        Assert.Equal("manual ?/?", Text(RxTreats.Count(lines, groups, new[] { new RxRule("manual", "M1", new[] { "W" }, false) }, slips, visits).Treats[2]));
        // 보고서 4가 없음: 받은 분이 없는 줄만 0
        Assert.Equal(new[] { "carm ?/?", "sono ?/?", "manual ?/?", "eswt 0/0" }, RxTreats.Count(lines, groups, None, slips, null).Treats.Select(Text));
        // 받은 분이 보고서 4에 없음
        Assert.Equal("sono ?/?", Text(RxTreats.Count(lines, groups, None, slips, Visits((1, true), (3, true))).Treats[1]));
    }

    [Fact(DisplayName = "AC-17025.4 마구 섞은 표에서도 손으로 센 것과 늘 같다")]
    public void AC_17025_4_same_as_counting_by_hand()
    {
        var random = new Random(20261221);
        for (var round = 0; round < 300; round++)
        {
            var codes = Enumerable.Range(0, 8).Select(i => "C" + i).ToArray();
            var rows = codes.Select(c => (c, Enumerable.Range(1, 9).Where(_ => random.Next(3) == 0).ToDictionary(n => (long)n, _ => (double)random.Next(0, 3)))).ToArray();
            var (lines, slips) = Table(rows);
            var visits = Enumerable.Range(1, 9).ToDictionary(n => (long)n, _ => random.Next(2) == 0);
            string[] Some() => codes.Where(_ => random.Next(3) == 0).DefaultIfEmpty("C0").ToArray();
            var groups = new[] { G("carm", Some()), G("sono", Some()), G("manual", Some()) };
            var rules = random.Next(2) == 0 ? None : new[] { new RxRule("carm", groups[0].Codes[0], new[] { "C7" }, false), new RxRule("manual", groups[2].Codes[0], new[] { "C6", "C5" }, true) };
            var by = rows.ToDictionary(r => r.c, r => r.Item2);
            bool Has(string code, long who) => by[code].ContainsKey(who);
            double Took(string key, string code, long who)
            {
                if (!by[code].TryGetValue(who, out var qty)) return 0;
                return rules.Any(r => r.Key == key && r.Code == code && (r.All ? r.With.All(w => Has(w, who)) : r.With.Any(w => Has(w, who)))) ? 0 : qty;
            }
            var got = RxTreats.Count(lines, groups, rules, slips, visits);
            for (var i = 0; i < groups.Length; i++)
            {
                var people = visits.Keys.Where(who => groups[i].Codes.Any(c => Took(groups[i].Key, c, who) > 0)).ToList();
                Assert.Equal($"{groups[i].Key} {people.Count(w => visits[w])}/{people.Count(w => !visits[w])}", Text(got.Treats[i]));
            }
            double Shots(long who) => codes.Sum(c => new[] { 0, 1 }.Where(i => groups[i].Codes.Contains(c)).Select(i => Took(groups[i].Key, c, who)).DefaultIfEmpty(0).Max());
            var fresh = visits.Where(v => v.Value && Shots(v.Key) > 0).Select(v => v.Key).ToList();
            Assert.Equal((fresh.Count, fresh.Sum(Shots)), (got.Injection!.Fresh, got.Injection.Qty));
        }
    }

    // ---- 신규 줄 읽기 ----

    [Fact(DisplayName = "AC-17025.7 내원일별환자현황의 차트번호 → 신규인가는 일꾼 안에서만 쓰고 JSON에 없다")]
    public void AC_17025_7_charts_stay_inside()
    {
        var file = UisErpRead.ReadFor(RulesTests.Book(new[] { $"[조회일] {Day} ~ {Day}" }, "차트번호|수진자명|주민등록번호|신규환자",
            "10000001|가짜환자|800101-1234567|신규", "10000002|가짜환자|800101-1234567|", "10000002|가짜환자|800101-1234567|신규", "합계|||"), "2026-12-21", Day);
        var read = (VisitPatientsRead)file.Read!;
        Assert.Equal(new[] { "10000001 True", "10000002 True" }, read.Charts!.OrderBy(c => c.Key).Select(c => $"{c.Key} {c.Value}"));
        Assert.Equal(3, read.Rows);
        Assert.DoesNotContain("1000000", read.ToJson().ToJsonString());
        Assert.Null(((VisitPatientsRead)ErpUisRead.FromJson(JsonDocument.Parse(read.ToJson().ToJsonString()).RootElement)).Charts);
    }

    // ---- 칸 계획 ----

    private const string Codes = "{\"v\":1,\"counts\":{\"carm\":[\"A1\"],\"manual\":[\"M1\"]},\"sales\":{\"etc1\":[\"K1\"],\"etc2\":[\"K2\"]},\"etcNames\":{\"etc1\":\"크라이오\"}}";

    private static UisDay DayOf(params ErpUisRead[] reads) => UisDay.Of(reads).DefaultIfEmpty(new UisDay(Day, new Dictionary<string, ErpUisRead>())).Single();

    private static RxRead Rx(IReadOnlyList<RxTreat>? treats, RxInjection? shots) =>
        new RxRead(Day, new[] { new RxLine("A1", "가", 3, 3000), new RxLine("M1", "나", 2, 2000), new RxLine("K1", "다", 1, 1000) }, 6000, new string[0]).With(null, treats, shots);

    private static string Of(IReadOnlyList<PlannedCell> cells, string row, string col)
    {
        var c = cells.Single(x => x.Where.Card == Card && x.Where.Row == row && x.Where.Col == col);
        return c.Value ?? c.Why!;
    }

    private static string Field(IReadOnlyList<PlannedCell> cells, string field)
    {
        var c = cells.Single(x => x.Where.Field == field);
        return c.Value ?? c.Why!;
    }

    [Fact(DisplayName = "AC-17025.4 신환 · 재진을 넣고 90일초진 · 주사1회환자는 비운다. 안 고른 줄은 건드리지 않는다")]
    public void AC_17025_4_cells()
    {
        var sent = Rx(new[] { new RxTreat("carm", 2, 5), new RxTreat("manual", 0, 1), new RxTreat("etc1", 1, 0) }, new RxInjection(2, 3));
        // 관을 건너온 것과 같게
        var rx = (RxRead)ErpUisRead.FromJson(JsonDocument.Parse(sent.ToJson().ToJsonString()).RootElement);
        var cells = UisCells.Plan(DayOf(rx), Settings(Codes), treats: true);
        Assert.Equal(131, cells.Count);
        Assert.Equal("2 none 5", $"{Of(cells, "씨암(주사)", "신환")} {Of(cells, "씨암(주사)", "90일초진")} {Of(cells, "씨암(주사)", "재진")}");
        Assert.Equal("0 none 1", $"{Of(cells, "도수", "신환")} {Of(cells, "도수", "90일초진")} {Of(cells, "도수", "재진")}");
        Assert.Equal("1 none 0", $"{Of(cells, "크라이오", "신환")} {Of(cells, "크라이오", "90일초진")} {Of(cells, "크라이오", "재진")}");
        Assert.Equal("unpicked", Of(cells, "SONO(주사)", "신환"));
        Assert.Equal("unpicked", Of(cells, "기타2", "신환")); // 코드는 골랐지만 ERP 줄 이름이 없음
        Assert.Equal("none 2 3", $"{Field(cells, "주사1회환자")} {Field(cells, "신환주사환자")} {Field(cells, "신환주사건수")}");
        string Job(RxRead read) => UisJob.Of(new ErpUisRead[] { read }, Settings(Codes), "auto-2026-12-20-abcd1234", 1, treats: true)!.ToJsonString();
        Assert.Contains("987", Job(Rx(new[] { new RxTreat("carm", 987, 5) }, null)));
        Assert.Contains("654", Job(Rx(null, new RxInjection(2, 654))));
        // 부르지 않으면 웹과 같은 계획(보기 파일)
        Assert.Equal("none", Of(UisCells.Plan(DayOf(rx), Settings(Codes)), "씨암(주사)", "신환"));
        Assert.Equal("none", Field(UisCells.Plan(DayOf(rx), Settings(Codes)), "신환주사환자"));
    }

    [Fact(DisplayName = "AC-17025.6 못 알아낸 수는 0이 아니라 비우고, 직접 넣을 칸 이름에 까닭을 적는다")]
    public void AC_17025_6_unknown_cells()
    {
        // 관 글에 수가 없으면 못 알아냄
        var sent = Rx(new[] { new RxTreat("carm", null, null), new RxTreat("manual", 1, 1), new RxTreat("etc1", 0, 0) }, new RxInjection(null, null));
        Assert.Contains("\"treats\":[{\"key\":\"carm\"},{\"key\":\"manual\",\"fresh\":1,\"rest\":1},{\"key\":\"etc1\",\"fresh\":0,\"rest\":0}],\"injection\":{}", sent.ToJson().ToJsonString());
        foreach (var rx in new[] { (RxRead)ErpUisRead.FromJson(JsonDocument.Parse(sent.ToJson().ToJsonString()).RootElement), Rx(new[] { new RxTreat("manual", 1, 1), new RxTreat("etc1", 0, 0) }, null) })
        {
            var cells = UisCells.Plan(DayOf(rx), Settings(Codes), treats: true);
            Assert.Equal("missing missing", $"{Of(cells, "씨암(주사)", "신환")} {Of(cells, "씨암(주사)", "재진")}");
            Assert.Equal("missing missing", $"{Field(cells, "신환주사환자")} {Field(cells, "신환주사건수")}");
            Assert.Equal("1", Of(cells, "도수", "신환"));
            var names = UisCells.Left(DayOf(rx), Settings(Codes), treats: true).Names;
            Assert.Contains("씨암(주사) 신환 · 재진(환자 줄 못 읽음)", names);
            Assert.Contains("신환주사(환자 줄 못 읽음)", names);
            Assert.DoesNotContain(names, n => n.StartsWith("도수 신환"));
        }
        // 코드나 총투여량 칸이 없거나 둘이면 아무도 안 받은 것(0)으로 보지 않는다
        foreach (var column in new[] { "코드", "총투여량" })
        {
            var zero = Rx(new[] { new RxTreat("carm", 0, 0), new RxTreat("etc1", 0, 0) }, new RxInjection(0, 0));
            var odd = DayOf(new RxRead(Day, zero.Rows.ToList(), zero.Sum, new[] { column }).With(null, zero.Treats, zero.Injection));
            var cells = UisCells.Plan(odd, Settings(Codes), treats: true);
            Assert.Equal("missing missing", $"{Of(cells, "씨암(주사)", "신환")} {Of(cells, "크라이오", "재진")}");
            Assert.Equal("missing missing", $"{Field(cells, "신환주사환자")} {Field(cells, "신환주사건수")}");
        }
        // 다 읽었는데 신환주사건수가 소수면 비우되 '못 읽음'이라고 하지 않는다
        var half = UisCells.Left(DayOf(Rx(new[] { new RxTreat("carm", 1, 0) }, new RxInjection(1, 0.5))), Settings(Codes), treats: true).Names;
        Assert.Contains("신환주사건수(총투여량이 소수)", half);
        Assert.DoesNotContain(half, n => n.StartsWith("신환주사("));
        // 기간별처방통계를 통째로 못 받음
        var left = UisCells.Left(DayOf(new VisitsRead(Day, 5, 1, new string[0])), Settings(Codes), treats: true);
        Assert.Contains("치료별 신환", left.Names);
        // 고른 줄이 없으면 직접 넣을 칸에도 없다
        Assert.DoesNotContain(UisCells.Left(DayOf(Rx(null, null)), UisSettings.Empty(), treats: true).Names, n => n.Contains("신환 · 재진") || n.Contains("치료별") || n.Contains("신환주사"));
    }
}
