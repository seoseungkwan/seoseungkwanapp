using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.Json;
using Xunit;

namespace ErpAuto.Uis.Tests;

// spec erp-auto TASK-18: 같이 있으면 세지 않을 처방(REQ-17024) · 끊긴 코드(AC-17004.7) · 총투여량 못 읽음(AC-17005.6). 값은 모두 지어낸 것
public class RulesTests
{
    private const string Day = "2026-12-20";
    private static readonly string[] FAKE_TEXTS = { "김가짜환자", "10000001", "10000002" };

    private static UisErpSettings Settings(string json) => UisSettings.Read(JsonDocument.Parse(json).RootElement);

    internal static byte[] Book(string[] labels, string header, params string[] rows) =>
        Encoding.UTF8.GetBytes("<html><meta charset=\"utf-8\"><table>"
            + string.Concat(labels.Concat(new[] { header }).Concat(rows).Select(r => "<tr><td>" + string.Join("</td><td>", r.Split('|')) + "</td></tr>")) + "</table></html>");

    private static RxRead Top(params string[] rows)
    {
        var file = UisErpRead.ReadFor(Book(new[] { $"[조회일] {Day} ~ {Day}" }, "코드|청구코드|처방명칭|||총투여량|총액", rows), "2026-12-21", Day);
        Assert.Equal("read", file.Status);
        return (RxRead)file.Read!;
    }

    private static UisDay DayOf(RxRead rx) => new UisDay(Day, new Dictionary<string, ErpUisRead> { ["rx"] = rx });

    private static string? Care(RxRead rx, string json, string row = "씨암") =>
        UisCells.Plan(DayOf(rx), Settings(json)).Single(c => c.Where.Box == "진료 · 치료현황" && c.Where.Row == row).Value;

    private static string? Sales(RxRead rx, string json, string row = "씨암") =>
        UisCells.Plan(DayOf(rx), Settings(json)).Single(c => c.Where.Card == "치료별 매출" && c.Where.Row == row).Value;

    private const string Carm = "{\"v\":1,\"counts\":{\"carm\":[\"LA272\",\"LA274\"]},\"sales\":{\"carm\":[\"LA272\",\"LA274\"]}";
    private const string Rule = ",\"excludes\":{\"carm\":[{\"code\":\"LA272\",\"with\":[\"LA274\"],\"all\":false}]}}";

    // ---- AC-17004.7 ----

    [Fact(DisplayName = "AC-17004.7 엑셀에 끊겨 나온 긴 코드도 고른 코드와 같게 센다")]
    public void AC_17004_7_split_code_is_the_same_code()
    {
        var rx = Top("CRYO*ESWT10 00|X1|체외충격파|||3|300,000", "MM1|M|도수|||1|50,000");
        foreach (var picked in new[] { "CRYO*ESWT1000", "cryo*eswt10 00", "CRYO*ESWT10 00" })
        {
            var json = "{\"v\":1,\"counts\":{\"eswt\":[\"" + picked + "\"]},\"sales\":{\"eswt\":[\"" + picked + "\"]}}";
            Assert.Equal("3", Care(rx, json, "충격파(체충)"));
            Assert.Equal("300000", Sales(rx, json, "충격파"));
        }
        // 두 꼴을 다 골라 두었어도 한 번만
        Assert.Equal("3", Care(rx, "{\"v\":1,\"counts\":{\"eswt\":[\"CRYO*ESWT1000\",\"CRYO*ESWT10 00\"]}}", "충격파(체충)"));
        // 끊긴 줄과 안 끊긴 줄이 섞이면 더한다
        Assert.Equal("5", Care(Top("CRYO*ESWT10 00|X1|체외충격파|||3|300,000", "CRYO*ESWT1000|X1|체외충격파|||2|200,000"), "{\"v\":1,\"counts\":{\"eswt\":[\"CRYO*ESWT1000\"]}}", "충격파(체충)"));
    }

    [Fact(DisplayName = "AC-17004.7 코드 목록에는 빈칸 없는 코드 한 줄로 나온다")]
    public void AC_17004_7_code_list_joins_split_codes()
    {
        var rows = UisCodes.All(new ErpUisRead[] { Top("CRYO*ESWT10 00|X1|체외충격파|||3|300,000"), Top("CRYO*ESWT1000|X1|체외충격파|||2|200,000") }, out _);
        var one = Assert.Single(rows);
        Assert.Equal(("CRYO*ESWT1000", "체외충격파", 5d, 500000L), (one.Code, one.Name, one.Qty, one.Amount));
        // 골라 둔 코드 글자는 그대로
        Assert.Equal(new[] { "CRYO*ESWT10 00" }, Settings("{\"v\":1,\"counts\":{\"eswt\":[\"CRYO*ESWT10 00\"]}}").Counts["eswt"]);
    }

    [Fact(DisplayName = "AC-17005.5 같은 코드의 0원 줄이 합쳐져도 총액을 그냥 믿지 않는다")]
    public void AC_17005_5_a_zero_won_line_of_the_same_code_is_not_lost()
    {
        const string json = "{\"v\":1,\"sales\":{\"carm\":[\"LA347\"]}}";
        foreach (var other in new[] { "LA347", "la347", "LA3 47" })
        {
            // 합계 85,350과 안 맞음: 28,450만 넣으면 모자란 매출이다
            var bad = Top("LA347|A|주사|||1|28,450", other + "|A|주사|||2|0", "합계|||||3|85,350");
            Assert.Null(Sales(bad, json));
            Assert.Null(Sales(Pipe(bad), json)); // 일꾼 → 트레이로 건너가도
            // 합계와 맞으면 정말 0원 줄
            Assert.Equal("28450", Sales(Pipe(Top("LA347|A|주사|||1|28,450", other + "|A|주사|||2|0", "합계|||||3|28,450")), json));
        }
    }

    private static RxRead Pipe(RxRead rx) => (RxRead)ErpUisRead.FromJson(JsonDocument.Parse(rx.ToJson().ToJsonString()).RootElement);

    // ---- AC-17015.11 ----

    private const string Patients = "차트번호|수진자명|내원일|투여량|투여일수|총투여량";

    [Fact(DisplayName = "AC-17015.11 다른 엑셀이면 머리 줄 밖의 칸을 꺼내지 않는다")]
    public void AC_17015_11_a_wrong_file_is_dropped_at_its_header()
    {
        // 바로 아래 줄을 꺼내면 읽기가 깨지는 파일(칸 합치기 수가 넘침): 꺼내지 않으니 종류만 말한다
        var text = Encoding.UTF8.GetString(Book(new[] { "[조회일] 전체" }, "차트번호|주민등록번호|신규환자", $"1|{FAKE_TEXTS[0]}|Y"));
        var file = Encoding.UTF8.GetBytes(text.Replace("<td>1</td>", "<td colspan=\"99999999999\">1</td>"));
        Assert.Equal("E-UIS-KIND", UisErpRead.ReadCodes(file, "2026-12-21", null).Code);
    }

    [Fact(DisplayName = "AC-17015.11 처방 표 뒤에 환자 표가 붙은 엑셀은 통째로 거절한다")]
    public void AC_17015_11_a_patient_table_after_the_codes_is_refused()
    {
        var file = Book(new[] { "[조회일] 전체" }, "코드|처방명칭|총투여량|총액", "LA272|주사|1|1,000", Patients, $"{FAKE_TEXTS[1]}|{FAKE_TEXTS[0]}|{Day}|1|1|1");
        var read = UisErpRead.ReadCodes(file, "2026-12-21", null);
        Assert.Equal(("refused", "E-UIS-KIND"), (read.Status, read.Code));
        Assert.Null(read.Read);
    }

    [Fact(DisplayName = "AC-17024.12 처방 이름이 [로 시작해도 읽고, 환자 줄이 하나도 없는 표는 비어 있다고 안다")]
    public void AC_17024_12_names_in_their_own_cell()
    {
        var slip = RxSlip.Read(Book(new[] { "[처방]|[비급여] 도수치료" }, Patients, $"1|{FAKE_TEXTS[0]}|{Day}|1|1|2"), true)!;
        Assert.Equal(("[비급여]도수치료", 2d), (slip.Name, slip.Sum));
        Assert.Empty(RxSlip.Read(Book(new[] { "[처방] 주사" }, Patients), true)!.Charts!);
    }

    // ---- AC-17005.6 ----

    [Theory(DisplayName = "AC-17005.6 총투여량을 못 읽은 코드로 세는 건수 칸은 비운다")]
    [InlineData("LA272|A|주사|||-|30,000", null)]
    [InlineData("LA272|A|주사||||30,000", null)]
    [InlineData("LA272|A|주사||||-", null)]
    [InlineData("LA272|A|주사||||", "2")]
    [InlineData("LA272|A|주사||||0", "2")]
    [InlineData("LA272|A|주사|||1|30,000", "3")]
    public void AC_17005_6_unread_qty_blanks_the_count(string row, string? want)
    {
        var rx = Top(row, "LA274|A|주사2|||2|40,000");
        Assert.Equal(want, Care(rx, Carm + "}"));
        var back = (RxRead)ErpUisRead.FromJson(JsonDocument.Parse(rx.ToJson().ToJsonString()).RootElement);
        Assert.Equal(want, Care(back, Carm + "}"));
        if (want == null) Assert.Contains("씨암(총투여량 못 읽음)", UisCells.Left(DayOf(rx), Settings(Carm + "}")).Names);
    }

    [Fact(DisplayName = "AC-17005.6 물리치료내원의 총투여량을 못 읽으면 재진도 비운다")]
    public void AC_17005_6_unread_pt_visit_blanks_again()
    {
        var reads = new ErpUisRead[] { Top("MM010|A|물리|||-|30,000"), new IncomeRead(Day, 10, 10, 0, 10, 0, 3, 9, 12, 10, 0, new string[0]), new VisitsRead(Day, 12, 3, new string[0]) };
        var day = new UisDay(Day, reads.ToDictionary(r => r.Kind));
        var s = Settings("{\"v\":1,\"counts\":{\"ptVisit\":[\"MM010\"]}}");
        Assert.All(UisCells.Plan(day, s).Where(c => c.Where.Row == "재진" && c.Where.Box == "환자현황" || c.Where.Row == "물리치료내원"), c => Assert.Equal("missing", c.Why));
        Assert.Contains("물리치료내원(총투여량 못 읽음)", UisCells.Left(day, s).Names);
        Assert.Contains("재진(총투여량 못 읽음)", UisCells.Left(day, s).Names);
    }

    // ---- AC-17024.3 ----

    [Fact(DisplayName = "AC-17024.3 규칙을 다듬어 저장하고, 규칙이 없으면 칸도 없다")]
    public void AC_17024_3_rules_are_cleaned()
    {
        var s = Settings("{\"v\":1,\"counts\":{\"carm\":[\"LA272\"],\"ct\":[\"CT1\"]},\"sales\":{\"carm\":[\"LA358\"]},\"excludes\":{"
            + "\"carm\":[{\"code\":\"LA272\",\"with\":[\"LA274\",\"la274\",\"LA272\",\"CA001\"]},"      // 겹친 것 · 자기 자신 뺌
            + "{\"code\":\"la272\",\"with\":[\"ca001\",\"LA274\"],\"all\":false},"                        // 차례 · 대소문자만 다른 같은 규칙
            + "{\"code\":\"LA272\",\"with\":[\"LA274\",\"CA001\"],\"all\":true},"
            + "{\"code\":\"LA358\",\"with\":[\"A\",\"B\",\"C\",\"D\",\"E\",\"F\"],\"all\":false},"       // 매출에만 고른 코드도 됨 · 다섯까지
            + "{\"code\":\"ZZ1\",\"with\":[\"LA274\"],\"all\":false},{\"code\":\"LA272\",\"with\":[],\"all\":false},{\"code\":\"LA272\"},7],"
            + "\"ct\":[{\"code\":\"XX\",\"with\":[\"A\"]}],\"nope\":[{\"code\":\"LA272\",\"with\":[\"A\"]}]}}");
        Assert.Equal(new[] { "LA272:LA274,CA001:False", "LA272:LA274,CA001:True", "LA358:A,B,C,D,E:False" }, s.Rules.Select(r => $"{r.Code}:{string.Join(",", r.With)}:{r.All}"));
        Assert.All(s.Rules, r => Assert.Equal("carm", r.Key));
        Assert.Equal(s.ToJson().ToJsonString(), UisSettings.Read(JsonDocument.Parse(s.ToJson().ToJsonString()).RootElement).ToJson().ToJsonString());
        Assert.DoesNotContain("\"ct\":[{", s.ToJson().ToJsonString());
        Assert.DoesNotContain("excludes", Settings(Carm + "}").ToJson().ToJsonString());

        // 물리치료내원에는 규칙을 두지 않는다(AC-17024.1)
        Assert.Empty(Settings("{\"v\":1,\"counts\":{\"ptVisit\":[\"MM010\"]},\"excludes\":{\"ptVisit\":[{\"code\":\"MM010\",\"with\":[\"LA274\"]}]}}").Rules);
        Assert.Equal(17, UisSettings.RuleKeys.Length);

        var many = string.Join(",", Enumerable.Range(1, 25).Select(i => "{\"code\":\"LA272\",\"with\":[\"W" + i + "\"]}"));
        Assert.Equal(20, Settings("{\"v\":1,\"counts\":{\"carm\":[\"LA272\"]},\"excludes\":{\"carm\":[" + many + "]}}").Rules.Count);
    }

    // ---- AC-17024.5 · 17024.8 ----

    private static readonly IReadOnlyList<RxRow> Lines = new[]
    {
        new RxRow("LA272", "씨암1", 5), new RxRow("LA274", "씨암2", 2), new RxRow("CA001", "조영제", 3), new RxRow("SN010", "소노", 4), new RxRow("ZERO", "영", 0),
    };
    private static RxRule R(string code, bool all, params string[] with) => new RxRule("carm", code, with, all);

    [Fact(DisplayName = "AC-17024.5 꼭 필요한 줄만 위에서 아래로 한 번씩 본다")]
    public void AC_17024_5_only_needed_lines()
    {
        int[] Need(params RxRule[] rules) => RxRules.Needed(Lines, rules).ToArray();
        Assert.Equal(new[] { 0, 1 }, Need(R("LA272", false, "LA274"), R("la272", false, "la274")));
        Assert.Equal(new[] { 0, 2 }, Need(R("LA272", false, "NONE", "CA001")));
        Assert.Empty(Need(R("LA272", true, "NONE", "CA001")));      // 모두 있을 때만인데 하나가 그날 없음
        Assert.Empty(Need(R("LA272", false, "NONE")));
        Assert.Empty(Need(R("NONE", false, "LA274")));
        Assert.Empty(Need(R("ZERO", false, "LA274")));
        Assert.All(RxRules.Count(Lines, new[] { R("LA272", false, "NONE"), R("ZERO", false, "LA274") }, new Dictionary<int, IReadOnlyDictionary<long, double>?>()), x => Assert.Equal(0d, x.Qty));
        // 빈칸으로 끊긴 코드 · 두 줄로 나뉜 코드도 다 본다
        var split = new[] { new RxRow("CRYO*ESWT10 00", "a", 1), new RxRow("B", "b", 1), new RxRow("cryo*eswt1000", "a", 2) };
        Assert.Equal(new[] { 0, 1, 2 }, RxRules.Needed(split, new[] { R("CRYO*ESWT1000", false, "B") }));
    }

    [Theory(DisplayName = "AC-17024.5 총투여량을 못 읽었거나 0인데 총액이 있으면 0으로 보지 않고 못 알아냄이다")]
    [InlineData("-", "30,000")]
    [InlineData("", "30,000")]
    [InlineData("0", "30,000")]
    [InlineData("0", "-")]
    public void AC_17024_5_unreadable_qty_is_not_zero(string qty, string amount)
    {
        var none = new Dictionary<int, IReadOnlyDictionary<long, double>?>();
        var own = Top($"LA272|A|씨암1|||{qty}|{amount}", "LA274|A|씨암2|||2|80,000").Lines;
        Assert.Null(own[0].Qty);
        Assert.Null(Assert.Single(RxRules.Count(own, new[] { R("LA272", false, "LA274") }, none)).Qty);
        var with = Top("LA272|A|씨암1|||5|150,000", $"LA274|A|씨암2|||{qty}|{amount}").Lines;
        Assert.Null(Assert.Single(RxRules.Count(with, new[] { R("LA272", false, "LA274") }, Slips((0, new[] { (1L, 5d) })))).Qty);
    }

    [Fact(DisplayName = "AC-17024.6 줄 차례는 코드가 빈 줄 · 합계 줄까지 세고 통째로 빈 줄만 뺀다")]
    public void AC_17024_6_lines_keep_the_screen_order()
    {
        var lines = Top("LA272|A|씨암1|||5|150,000", "||||||", "|A|이름만|||1|10", "합계|||||8|230,010", "LA274|A|씨암2|||2|80,000").Lines;
        Assert.Equal(new[] { "LA272", "", "", "LA274" }, lines.Select(l => l.Code));
        Assert.Equal(new[] { "씨암1", "이름만", "", "씨암2" }, lines.Select(l => l.NameKey));
    }

    private static Dictionary<int, IReadOnlyDictionary<long, double>?> Slips(params (int Line, (long Chart, double Qty)[] Rows)[] lines) =>
        lines.ToDictionary(l => l.Line, l => (IReadOnlyDictionary<long, double>?)l.Rows.ToDictionary(r => r.Chart, r => r.Qty));

    [Fact(DisplayName = "AC-17024.8 같은 환자에게 같이 있던 처방만 빼고, 규칙이 여럿이어도 한 번만 뺀다")]
    public void AC_17024_8_counts_each_visit_once()
    {
        var slips = Slips((0, new[] { (1L, 2d), (2L, 1d), (3L, 2d) }), (1, new[] { (1L, 1d), (9L, 1d) }), (2, new[] { (1L, 1d), (2L, 2d) }));
        double? Out(params RxRule[] rules) => Assert.Single(RxRules.Count(Lines, rules, slips)).Qty;
        Assert.Equal(2, Out(R("LA272", false, "LA274")));
        Assert.Equal(3, Out(R("LA272", false, "LA274", "CA001")));
        Assert.Equal(2, Out(R("LA272", true, "LA274", "CA001")));
        Assert.Equal(3, Out(R("LA272", false, "LA274"), R("LA272", false, "CA001"))); // 1번 환자는 두 규칙에 다 걸려도 한 번
        // 원래 처방으로 본다: 서로를 빼는 규칙이면 둘 다 빠진다
        Assert.Equal(new double?[] { 2, 1 }, RxRules.Count(Lines, new[] { R("LA272", false, "LA274"), R("LA274", false, "LA272") }, slips).Select(x => x.Qty));
        // 볼 줄 하나라도 못 알아냈으면 어림하지 않는다
        slips[1] = null;
        Assert.Null(Out(R("LA272", false, "LA274")));
        slips.Remove(1);
        Assert.Null(Out(R("LA272", false, "LA274", "CA001")));
        Assert.Equal(3, Out(R("LA272", false, "CA001")));
    }

    // ---- AC-17024.9 · 17024.10 ----

    private static RxRead With(RxRead rx, params RxExcluded[] ex) => rx.With(ex);

    [Fact(DisplayName = "AC-17024.9 건수와 매출에서 뺄 수만큼만 뺀다")]
    public void AC_17024_9_subtracts_from_this_line_only()
    {
        var rx = Top("LA272|A|씨암1|||5|150,000", "LA274|A|씨암2|||2|80,000");
        var json = Carm.Replace("\"counts\":{", "\"counts\":{\"ct\":[\"LA272\"],") + Rule;
        var got = With(rx, new RxExcluded("carm", "LA272", 2));
        Assert.Equal("5", Care(got, json));                     // 5 - 2 + 2
        Assert.Equal("170000", Sales(got, json));               // 150,000 × 3/5 + 80,000
        Assert.Equal("5", Care(got, json, "CT"));               // 같은 코드를 쓰는 다른 줄은 그대로
        Assert.Equal("80000", Sales(With(rx, new RxExcluded("carm", "LA272", 5)), json));
        Assert.Equal("230000", Sales(With(rx, new RxExcluded("carm", "LA272", 0)), json));
        // 관을 지나도 같다
        var back = (RxRead)ErpUisRead.FromJson(JsonDocument.Parse(got.ToJson().ToJsonString()).RootElement);
        Assert.Equal(("5", "170000"), (Care(back, json), Sales(back, json)));
        Assert.DoesNotContain("excluded", rx.ToJson().ToJsonString());
        Assert.DoesNotContain("lines", got.ToJson().ToJsonString());
    }

    [Fact(DisplayName = "AC-17024.10 뺄 수를 못 알아냈거나 원 단위로 안 떨어지면 그 칸만 비우고 이름을 알린다")]
    public void AC_17024_10_unknown_is_missing_with_a_name()
    {
        var rx = Top("LA272|A|씨암1|||3|100,000", "LA274|A|씨암2|||2|80,000", "CT1|A|시티|||1|10");
        var json = Carm.Replace("\"counts\":{", "\"counts\":{\"ct\":[\"CT1\"],") + Rule;
        foreach (var bad in new[] { rx, With(rx), With(rx, new RxExcluded("carm", "LA272", null)), With(rx, new RxExcluded("carm", "LA272", 4)), With(rx, new RxExcluded("sono", "LA272", 1)) })
        {
            Assert.Null(Care(bad, json));
            Assert.Null(Sales(bad, json));
            Assert.Equal("1", Care(bad, json, "CT"));
            var names = UisCells.Left(DayOf(bad), Settings(json)).Names;
            Assert.Contains("씨암(같이 있는 처방 못 읽음)", names);
            Assert.Contains("씨암 매출(같이 있는 처방 못 읽음)", names);
        }
        var odd = With(rx, new RxExcluded("carm", "LA272", 1)); // 100,000 ÷ 3
        Assert.Equal("4", Care(odd, json));
        Assert.Null(Sales(odd, json));
        Assert.Equal("80000", Sales(With(rx, new RxExcluded("carm", "LA272", 3)), json));  // 모두 빠지면 0원
        Assert.Equal("180000", Sales(With(rx, new RxExcluded("carm", "LA272", 0)), json)); // 뺄 것이 없으면 그대로
        // 하나 값이 원 단위가 아니면 뺄 금액이 우연히 떨어져도 비운다(10원 ÷ 4 = 2.5원)
        Assert.Null(Sales(With(Top("LA272|A|씨암1|||4|10", "LA274|A|씨암2|||2|80,000"), new RxExcluded("carm", "LA272", 2)), json));
        // 그 처방이 그날 없으면 규칙이 있어도 그대로 센다
        Assert.Equal("2", Care(Top("LA274|A|씨암2|||2|80,000"), json));
        // 도수 총금액 이름
        var manual = "{\"v\":1,\"sales\":{\"manual\":[\"LA272\"]},\"excludes\":{\"manual\":[{\"code\":\"LA272\",\"with\":[\"LA274\"]}]}}";
        Assert.Contains("도수 총금액(같이 있는 처방 못 읽음)", UisCells.Left(DayOf(rx), Settings(manual)).Names);
    }

    // ---- AC-17024.11 · 17024.12 ----

    private static byte[] Right(string name, params string[] rows) =>
        Book(new[] { "[처방] " + name, "[외/입 구분] 전체" }, "차트번호|수진자명|||내원일||투여량|투여일수|총투여량", rows);

    [Fact(DisplayName = "AC-17024.12 환자 줄 표는 처방 이름 · 총투여량 합 · 내원일 · 차트번호만 본다")]
    public void AC_17024_12_reads_the_patient_slip()
    {
        var slip = RxSlip.Read(Right("체외 충격파", $"10000001|{FAKE_TEXTS[0]}|||{Day}||1|1|1", $"10000002|{FAKE_TEXTS[0]}|||{Day}||2|1|2", $"10000001|{FAKE_TEXTS[0]}|||{Day}||1|1|"), true)!;
        Assert.True(slip.Clean(Day));
        Assert.Equal(("체외충격파", 3d), (slip.Name, slip.Sum));
        Assert.Equal(new[] { (10000001L, 1d), (10000002L, 2d) }, slip.Charts!.OrderBy(p => p.Key).Select(p => (p.Key, p.Value)));
        Assert.False(slip.Clean("2026-12-19"));
        foreach (var bad in new[] { $"|{FAKE_TEXTS[0]}|||{Day}||1|1|1", $"10000001|{FAKE_TEXTS[0]}|||{Day}||1|1|-", $"10000001|{FAKE_TEXTS[0]}|||2026-12-19||1|1|1", $"10000001|{FAKE_TEXTS[0]}|||||1|1|1" })
            Assert.False(RxSlip.Read(Right("체외충격파", $"10000002|{FAKE_TEXTS[0]}|||{Day}||1|1|1", bad), true)!.Clean(Day));
        Assert.Null(RxSlip.Read(Encoding.UTF8.GetBytes("<html><table><tr><td>1</td></tr></table></html>"), true));
        Assert.Null(RxSlip.Read(Encoding.UTF8.GetBytes("엑셀 아님"), true));
    }

    [Fact(DisplayName = "AC-17024.7 날짜별 합 표는 합계 줄을 더하지 않고, 두 아래 표를 서로 바꿔 읽지 않는다")]
    public void AC_17024_7_reads_the_day_slip()
    {
        byte[] Left(params string[] rows) => Book(new[] { "[외/입 구분] 전체", $"[조 회 일] {Day} ~ {Day}", "[처방] 체외충격파" }, "내원일|투여량|투여일수|총투여량|처방횟수", rows);
        var slip = RxSlip.Read(Left("합계|3|1|3|2", $"{Day}|3|1|3|2"), false)!;
        Assert.True(slip.Clean(Day));
        Assert.Equal(("체외충격파", 3d), (slip.Name, slip.Sum));
        Assert.Null(slip.Charts);
        Assert.False(RxSlip.Read(Left("합계|3|1|4|2", $"{Day}|3|1|3|2"), false)!.Clean(Day));
        Assert.Null(RxSlip.Read(Left($"{Day}|3|1|3|2"), true));
        Assert.Null(RxSlip.Read(Right("체외충격파", $"10000001|{FAKE_TEXTS[0]}|||{Day}||1|1|1"), false));
    }

    [Fact(DisplayName = "AC-17024.11 차트번호 · 환자 이름은 관으로 가는 글에 없다")]
    public void AC_17024_11_no_patient_text_leaves()
    {
        var rx = Top("LA272|A|씨암1|||1|150,000", "LA274|A|씨암2|||1|80,000");
        var slips = new Dictionary<int, IReadOnlyDictionary<long, double>?>
        {
            [0] = RxSlip.Read(Right("씨암1", $"10000001|{FAKE_TEXTS[0]}|||{Day}||1|1|1"), true)!.Charts,
            [1] = RxSlip.Read(Right("씨암2", $"10000001|{FAKE_TEXTS[0]}|||{Day}||1|1|1"), true)!.Charts,
        };
        var json = rx.With(RxRules.Count(rx.Lines, Settings(Carm + Rule).Rules, slips)).ToJson().ToJsonString();
        Assert.Contains("\"excluded\":[{\"key\":\"carm\",\"code\":\"LA272\",\"qty\":1}]", json);
        Assert.All(FAKE_TEXTS, t => Assert.DoesNotContain(t, json));
    }
}
