using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using Precheck.Core.Erp;
using Xunit;

namespace ErpAuto.Uis.Tests;

// spec erp-auto TASK-2: 셈(칸 · 경고 · 쪽지 · 코드 설정 · 코드 목록)이 웹 TS와 같다 — 보기 파일은 helper/tests/erp-auto/make-calc-vectors.ts가 만든다
public class CalcTests
{
    public static IEnumerable<object[]> Cells => Vectors.Names("uis-cells.json");
    public static IEnumerable<object[]> Jobs => Vectors.Names("uis-job.json");
    public static IEnumerable<object[]> Settings => Vectors.Names("uis-settings.json");
    public static IEnumerable<object[]> Codes => Vectors.Names("uis-codes.json");

    private static List<ErpUisRead> ReadsOf(JsonElement input) =>
        input.GetProperty("reads").EnumerateArray().Select(ErpUisRead.FromJson).ToList();

    [Theory(DisplayName = "AC-17005.1 uis-cells 131칸 · 경고")]
    [MemberData(nameof(Cells))]
    public void AC_17005_1_cells_and_warnings_match_web(string name)
    {
        var c = Vectors.Case("uis-cells.json", name);
        var input = c.GetProperty("input");
        var day = UisDay.FromJson(input.GetProperty("day"));
        var settings = UisSettings.Read(input.GetProperty("settings"));
        var cells = UisCells.Plan(day, settings);
        Assert.Equal(131, cells.Count);
        var output = new JsonObject
        {
            ["cells"] = new JsonArray(cells.Select(x => (JsonNode)x.ToJson()).ToArray()),
            ["warnings"] = new JsonArray(UisCells.Warnings(day, settings).Select(w => (JsonNode)JsonValue.Create(w)!).ToArray()),
        };
        Vectors.Same(c.GetProperty("output"), output, name);
    }

    // ---- 매출 0원 막기(AC-17005.5): 웹과 다른 한 가지 ----

    private static PlannedCell CarmSales(long? sum, params RxLine[] lines)
    {
        var settings = UisSettings.Read(JsonDocument.Parse("{\"v\":1,\"sales\":{\"carm\":[\"LA347\",\"LA348\"]}}").RootElement);
        var day = new UisDay("2026-12-20", new ErpUisRead[] { new RxRead("2026-12-20", lines, sum, new string[0]) }.ToDictionary(r => r.Kind));
        return UisCells.Plan(day, settings).Single(c => c.Where.Card == "치료별 매출" && c.Where.Row == "씨암");
    }

    [Fact(DisplayName = "AC-17005.5 읽지 못한 총액은 매출 칸에 0원으로 넣지 않는다")]
    public void AC_17005_5_unread_amount_never_becomes_zero_won()
    {
        var other = new RxLine("ZZ1", null, 1, 1000);
        Assert.Equal("85350", CarmSales(86350, new RxLine("LA347", null, 3, 85350), other).Value);
        // 합계 줄과 맞으면 진짜 0원
        Assert.Equal("0", CarmSales(1000, new RxLine("LA347", null, 3, 0), other).Value);
        // 합계 줄과 다르거나(못 읽은 줄이 있음) 총액을 하나도 못 읽었으면 넣지 않는다. 다른 코드 금액이 있어도 모자란 합은 안 넣는다
        foreach (var bad in new[]
        {
            CarmSales(86350, new RxLine("LA347", null, 3, 0), other),
            CarmSales(90000, new RxLine("LA347", null, 3, 0), new RxLine("LA348", null, 1, 4650)),
            CarmSales(null, new RxLine("LA347", null, 3, 0)),
            CarmSales(null, new RxLine("LA347", null, 3, 0, unread: true), other),
            // 총액이 모두 0이면 합계 줄과 같아도(0 = 0) 믿지 않는다. 총투여량까지 못 읽은 줄 · 일부만 못 읽은 코드(LA347은 읽고 la347은 못 읽음)도
            CarmSales(0, new RxLine("LA347", null, 3, 0)),
            CarmSales(86350, new RxLine("LA347", null, 0, 0, unread: true), other),
            CarmSales(86350, new RxLine("LA347", null, 3, 28450, unread: true), other),
            CarmSales(null, new RxLine("LA347", null, 3, 28450, unread: true), other),
        })
        {
            Assert.Null(bad.Value);
            Assert.Equal("missing", bad.Why);
        }
        // 합계 줄이 없어도 0이라고 적힌 줄은 0원, 그날 없던 처방도 0원
        Assert.Equal("0", CarmSales(null, new RxLine("LA347", null, 3, 0), other).Value);
        Assert.Equal("0", CarmSales(1000, other).Value);
        Assert.Equal("0", CarmSales(null, other).Value);
    }

    [Fact(DisplayName = "AC-17005.5 비었거나 글자인 총액 칸은 못 읽은 줄로 표시한다")]
    public void AC_17005_5_blank_or_text_amount_is_marked()
    {
        var book = System.Text.Encoding.UTF8.GetBytes("<html><meta charset=\"utf-8\"><table><tr><td>[조회일] 2026-12-20 ~ 2026-12-20</td></tr><tr><td>코드</td><td>처방명칭</td><td>총투여량</td><td>총액</td></tr>"
            + string.Concat(new[] { "LA347|주사|1|28,450", "la347|주사|2|", "MM1|도수|1|-", "ZZ1|기타|1|0" }.Select(r => "<tr><td>" + string.Join("</td><td>", r.Split('|')) + "</td></tr>")) + "</table></html>");
        var read = ((RxRead)UisErpRead.ReadCodes(book, "2026-12-21", null).Read!).Rows;
        Assert.Equal(new[] { ("LA347", 28450L, true), ("MM1", 0L, true), ("ZZ1", 0L, false) }, read.Select(r => (r.Code, r.Amount, r.Unread)));
    }

    [Fact(DisplayName = "AC-17016.3 그날 직접 넣을 칸을 이름과 함께 센다")]
    public void AC_17016_3_left_cells_are_counted_with_names()
    {
        var settings = UisSettings.Read(JsonDocument.Parse("{\"v\":1,\"sales\":{\"manual\":[\"MM1\"],\"carm\":[\"LA347\"]}}").RootElement);
        UisDay Day(params RxLine[] lines) => new UisDay("2026-12-20", new ErpUisRead[]
        {
            new IncomeRead("2026-12-20", 10, 10, 0, 10, 0, 3, 9, 12, 10, 0, new string[0]),
            new RxRead("2026-12-20", lines, null, new string[0]),
            new VisitsRead("2026-12-20", 12, 3, new string[0]),
        }.ToDictionary(r => r.Kind));
        var good = UisCells.Left(Day(new RxLine("MM1", null, 1, 5), new RxLine("LA347", null, 1, 7)), settings);
        var bad = UisCells.Left(Day(new RxLine("MM1", null, 1, 0, unread: true), new RxLine("LA347", null, 1, 7)), settings);
        // 받지 않은 아래쪽 표 둘: 연령별 20칸 + 실예약환자수. 총액을 못 믿으면 도수 두 칸이 앞에 더해진다
        Assert.Equal(new[] { "실예약환자수", "연령별 표" }, good.Names);
        Assert.Equal(21, good.Count);
        Assert.Equal(new[] { "도수 총금액(총액 못 읽음)", "도수 매출(총액 못 읽음)", "실예약환자수", "연령별 표" }, bad.Names);
        Assert.Equal(23, bad.Count);
    }

    [Fact(DisplayName = "AC-17005.5 못 읽은 총액 표시는 관을 지나도 남는다")]
    public void AC_17005_5_unread_mark_survives_the_pipe()
    {
        var read = new RxRead("2026-12-20", new[] { new RxLine("A", null, 1, 0, unread: true), new RxLine("B", null, 1, 5) }, null, new string[0]);
        var back = (RxRead)ErpUisRead.FromJson(JsonDocument.Parse(read.ToJson().ToJsonString()).RootElement);
        Assert.Equal(new[] { true, false }, back.Rows.Select(r => r.Unread));
        Assert.DoesNotContain("unread", new RxRead("2026-12-20", new[] { new RxLine("B", null, 1, 5) }, null, new string[0]).ToJson().ToJsonString());
    }

    [Theory(DisplayName = "AC-17005.2 uis-job 쪽지")]
    [MemberData(nameof(Jobs))]
    public void AC_17005_2_job_matches_web(string name)
    {
        var c = Vectors.Case("uis-job.json", name);
        var input = c.GetProperty("input");
        var job = UisJob.Of(ReadsOf(input), UisSettings.Read(input.GetProperty("settings")), input.GetProperty("id").GetString()!, input.GetProperty("madeAt").GetInt64());
        Vectors.Same(c.GetProperty("output"), job, name);
        if (job == null) return;
        Assert.Equal("uisarang", (string?)job["source"]);
        Assert.Equal("ERP 자동 마감", (string?)job["hospital"]);
        Assert.True(((string?)job["id"])!.Length <= 64);
    }

    [Fact(DisplayName = "AC-17005.2 채울 날이 없으면 null")]
    public void AC_17005_2_no_fillable_day_is_null()
    {
        Assert.Null(UisJob.Of(new List<ErpUisRead>(), UisSettings.Read(JsonDocument.Parse("null").RootElement), "auto-2026-11-23-abcd1234", 1));
        var holiday = Vectors.Case("uis-job.json", "holiday-only-null").GetProperty("input");
        Assert.Null(UisJob.Of(ReadsOf(holiday), UisSettings.Read(holiday.GetProperty("settings")), "auto-2026-11-25-abcd1234", 1));
    }

    [Theory(DisplayName = "AC-17005.3 쪽지가 FillJobCheck를 지난다")]
    [MemberData(nameof(Jobs))]
    public void AC_17005_3_job_passes_fill_job_check(string name)
    {
        var input = Vectors.Case("uis-job.json", name).GetProperty("input");
        var job = UisJob.Of(ReadsOf(input), UisSettings.Read(input.GetProperty("settings")), input.GetProperty("id").GetString()!, input.GetProperty("madeAt").GetInt64());
        if (job == null) return;
        Assert.NotNull(FillJobCheck.Read(job.ToJsonString()));
    }

    [Fact(DisplayName = "AC-17005.3 진료 0건인 날은 zero")]
    public void AC_17005_3_holiday_is_zero()
    {
        var input = Vectors.Case("uis-job.json", "day-and-holiday").GetProperty("input");
        var job = UisJob.Of(ReadsOf(input), UisSettings.Read(input.GetProperty("settings")), input.GetProperty("id").GetString()!, input.GetProperty("madeAt").GetInt64())!;
        var days = job["days"]!.AsArray();
        Assert.Equal(2, days.Count);
        Assert.False((bool)days[0]!["zero"]!);
        Assert.True((bool)days[1]!["zero"]!);
    }

    [Theory(DisplayName = "AC-17005.4 받지 못한 보고서 칸은 missing")]
    [InlineData("missing-income")]
    [InlineData("missing-rx")]
    [InlineData("missing-visitPatients")]
    [InlineData("missing-rsvPatients")]
    public void AC_17005_4_absent_report_cells_are_missing(string name)
    {
        var input = Vectors.Case("uis-cells.json", name).GetProperty("input");
        var cells = UisCells.Plan(UisDay.FromJson(input.GetProperty("day")), UisSettings.Read(input.GetProperty("settings")));
        Assert.Contains(cells, x => x.Value == null && x.Why == "missing");
    }

    [Theory(DisplayName = "AC-17002.3 코드 설정 다듬기")]
    [MemberData(nameof(Settings))]
    public void AC_17002_3_settings_match_web(string name)
    {
        var c = Vectors.Case("uis-settings.json", name);
        var settings = UisSettings.Read(c.GetProperty("input").GetProperty("raw"));
        Vectors.Same(c.GetProperty("output").GetProperty("settings"), settings.ToJson(), name);
    }

    [Theory(DisplayName = "AC-17015.4 기타 줄 이름 검사")]
    [MemberData(nameof(Settings))]
    public void AC_17015_4_etc_problems_match_web(string name)
    {
        var c = Vectors.Case("uis-settings.json", name);
        var settings = UisSettings.Read(c.GetProperty("input").GetProperty("raw"));
        var problems = new JsonArray(UisSettings.Problems(settings).Select(p => (JsonNode)new JsonObject { ["row"] = p.Row, ["text"] = p.Text }).ToArray());
        Vectors.Same(c.GetProperty("output").GetProperty("problems"), problems, name);
    }

    [Theory(DisplayName = "AC-17002.3 uis-codes 코드 목록")]
    [MemberData(nameof(Codes))]
    public void AC_17002_3_codes_match_web(string name)
    {
        var c = Vectors.Case("uis-codes.json", name);
        var rows = UisCodes.Of(ReadsOf(c.GetProperty("input")));
        var output = new JsonArray(rows.Select(r => (JsonNode)r.ToJson()).ToArray());
        Vectors.Same(c.GetProperty("output"), output, name);
    }

    [Fact(DisplayName = "AC-17015.8 코드를 하나도 안 고르면 멈추지 않고 코드로 세는 칸만 비운다")]
    public void AC_17015_8_no_codes_leaves_only_code_cells()
    {
        const string day = "2026-12-18";
        var reads = new List<ErpUisRead>
        {
            new IncomeRead(day, 100000, 80000, 60000, 40000, 20000, 3, 7, 10, 30000, 10000, new string[0]),
            new RxRead(day, new[] { new RxLine("MM001", "물리치료", 2, 5000) }, 5000, new string[0]),
            new VisitsRead(day, 10, 2, new string[0]),
        };
        var none = UisSettings.Read(JsonDocument.Parse("null").RootElement);
        var job = UisJob.Of(reads, none, "auto-2026-12-18-abcd1234", 1);
        Assert.NotNull(job);
        var cells = UisCells.Plan(UisDay.Of(reads).Single(), none);
        var filled = cells.Where(c => c.Value != null).ToList();
        var unpicked = cells.Where(c => c.Why == "unpicked").ToList();
        Assert.NotEmpty(filled);
        Assert.NotEmpty(unpicked);
        Assert.All(unpicked, c => Assert.Null(c.Value));
        System.IO.File.WriteAllLines(System.IO.Path.Combine(System.IO.Path.GetTempPath(), "erpauto-nocodes.txt"),
            cells.Select(c => c.ToJson().ToJsonString()));
    }
}
