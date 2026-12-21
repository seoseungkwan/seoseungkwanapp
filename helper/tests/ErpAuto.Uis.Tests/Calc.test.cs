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
