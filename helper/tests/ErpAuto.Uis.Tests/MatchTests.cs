using System.Collections.Generic;
using System.Text.Json.Nodes;
using Xunit;

namespace ErpAuto.Uis.Tests;

// spec erp-auto TASK-2 REQ-17022: 위쪽 표 · 아래쪽 표 맞춰 보기(보기 파일 uis-match)
public class MatchTests
{
    public static IEnumerable<object[]> Names() => Vectors.Names("uis-match.json");

    private static bool Run(string name)
    {
        var input = Vectors.Case("uis-match.json", name).GetProperty("input");
        var top = ErpUisRead.FromJson(input.GetProperty("top"));
        var bottom = ErpUisRead.FromJson(input.GetProperty("bottom"));
        var day = input.GetProperty("day").GetString()!;
        return input.GetProperty("kind").GetString() == "visits" ? TwoGridMatch.Visits(top, bottom, day) : TwoGridMatch.Rsv(top, bottom, day);
    }

    [Theory]
    [MemberData(nameof(Names))]
    public void AC_17022_1_match_matches_rule(string name)
    {
        Vectors.Same(Vectors.Case("uis-match.json", name).GetProperty("output"), JsonValue.Create(Run(name)), name);
    }

    [Fact]
    public void AC_17022_4_part_rows_refused()
    {
        Assert.False(Run("visits-part-rows"));
        Assert.False(Run("visits-other-day"));
        Assert.True(Run("visits-match"));
    }

    [Fact]
    public void AC_17022_7_rsv_match_uses_one_day()
    {
        Assert.True(Run("rsv-match"));
        Assert.False(Run("rsv-part-rows"));
    }

    // ---- TASK-21: 위쪽 표 줄 수(AC-17022.8) · 차트번호 없는 예약(AC-17022.9). 값은 모두 지어낸 것 ----

    private const string Day = "2026-12-21";
    private const string RsvHead = "예약일|차트번호|수진자명|보험구분|진료실|주민등록번호|전화번호|주소||방문여부";

    private static ErpUisRead Read(string header, params string[] rows)
    {
        var file = UisErpRead.ReadFor(RulesTests.Book(new[] { $"[조회일] {Day} ~ {Day}" }, header, rows), Day, Day);
        Assert.Equal("read", file.Status);
        return file.Read!;
    }

    private static ErpUisRead Top(int total, int visited) => Read("예약일|예약건수|이행건수|부도건수|예약이행률", $"{Day}|{total}|{visited}|1|50.0");

    private static string Row(string chart, string visit, string day = Day) => $"{day}|{chart}|가짜환자|직장조합|진료실1||||| {visit}".Replace("||||| ", "|||||");

    [Fact(DisplayName = "AC-17022.8 위쪽 표 줄 수는 빈 줄 · 되풀이 머리 줄을 빼고 합계 줄을 넣어 센다")]
    public void AC_17022_8_top_lines_are_counted()
    {
        Assert.Equal(1, ((RsvRead)Top(5, 4)).Lines);
        const string head = "내원일|||인원수|신규환자";
        var visits = (VisitsRead)Read(head, $"{Day}|||10|2", "||||", head, "합계|||10|2");
        Assert.Equal(2, visits.Lines);
        Assert.Equal(10, visits.People);
        // 관으로 가는 글에는 넣지 않는다(웹과 같은 칸만)
        Assert.DoesNotContain("lines", visits.ToJson().ToJsonString(), System.StringComparison.OrdinalIgnoreCase);
    }

    [Fact(DisplayName = "AC-17022.9 차트번호 없는 예약까지 더해 예약 수 · 방문 수가 똑같으면 받고, 한 줄을 한 사람으로 센다")]
    public void AC_17022_9_rows_without_a_chart_number_fill_the_gap()
    {
        var rows = new[] { Row("101", "방문"), Row("102", "미방문"), Row("101", "방문"), Row("", "미방문"), Row("신환", "방문"), Row("", ""), "|||||||||", "합계|||||||||" };
        var bottom = (RsvPatientsRead)Read(RsvHead, rows);
        Assert.Equal((3, 2, 2), (bottom.Rows, bottom.Visited, bottom.People));
        var fit = TwoGridMatch.RsvFit(Top(5, 3), bottom, Day)!;
        Assert.Equal((5, 3, 4), (fit.Rows, fit.Visited, fit.People));
        Assert.Contains("\"people\":4", fit.ToJson().ToJsonString());
        // 이름은 어디에도 없다
        Assert.DoesNotContain("가짜환자", fit.ToJson().ToJsonString());
    }

    [Fact(DisplayName = "AC-17022.9 차트번호 있는 줄만으로 맞으면 그대로 받고, 예약 수나 방문 수가 하나라도 다르면 받지 않는다")]
    public void AC_17022_9_nothing_is_guessed()
    {
        var bottom = Read(RsvHead, Row("101", "방문"), Row("102", "미방문"), Row("", "방문"));
        Assert.Equal(2, TwoGridMatch.RsvFit(Top(2, 1), bottom, Day)!.People);
        Assert.Equal(3, TwoGridMatch.RsvFit(Top(3, 2), bottom, Day)!.People);
        Assert.Null(TwoGridMatch.RsvFit(Top(3, 1), bottom, Day));
        Assert.Null(TwoGridMatch.RsvFit(Top(4, 2), bottom, Day));
        Assert.Null(TwoGridMatch.RsvFit(Top(3, 2), bottom, "2026-12-20"));
        // 예약 줄이 아닌 것은 예약 한 건으로 세지 않는다: 인쇄 글 · 소계 · 방문여부가 다른 글 · 다른 날 숫자 · 날짜가 아닌 글 · 못 읽는 차트번호
        foreach (var odd in new[] { $"출력 {Day} 10:12|||||||||", $"소계 {Day}|||||||||53", "합계 : 3|||||||||방문", Row("", "방문 예정"), Row("합계", "방문", ""), Row("합 계", "미방문"), Row("", "방문", "20261222"), Row("", "방문", "소계"), Row("A-123", "방문") })
        {
            var read = (RsvPatientsRead)Read(RsvHead, Row("101", "방문"), odd);
            Assert.Equal((0, 0), (read.Blank, read.BlankVisited));
            Assert.Null(TwoGridMatch.RsvFit(Top(2, 2), read, Day));
            Assert.Null(TwoGridMatch.RsvFit(Top(2, 1), read, Day));
        }
        // 예약일 칸이 비었으면 검색한 날로 본다
        Assert.Equal(2, TwoGridMatch.RsvFit(Top(2, 2), Read(RsvHead, Row("101", "방문"), Row("", "방문", "")), Day)!.People);
        // 다른 날 예약 줄은 더하지 않는다
        Assert.Null(TwoGridMatch.RsvFit(Top(2, 2), Read(RsvHead, Row("101", "방문"), Row("", "방문", "2026-12-22")), Day));
    }
}
