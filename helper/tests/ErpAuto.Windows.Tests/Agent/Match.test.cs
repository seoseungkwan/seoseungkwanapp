using ErpAuto.Fstat;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using ErpAuto.Agent;
using ErpAuto.Core.Contracts;
using ErpAuto.Uis;
using Xunit;

namespace ErpAuto.Windows.Tests.Agent;

// spec erp-auto TASK-5 REQ-17022 · REQ-17012: 위 표 → 아래 표 → TwoGridMatch → 클릭 다섯 번까지 → 끝내 안 맞으면 missing
public class MatchTests
{
    private sealed class Ran
    {
        public List<ExportFile> Files = new();
        public List<(int Done, int Total, int Report, long InputAt)> Progress = new();
        public string RunPath = "";
    }

    /// <summary>lines: 위쪽 표 줄 수를 아는 읽기 · blanks: 예약 아래쪽 표 다섯 줄 가운데 둘이 차트번호 없는 줄(하나는 방문)</summary>
    private static UisReader Reader(int? lines, bool blanks) => (bytes, day) =>
    {
        var file = AgentKit.FakeReader(bytes, day);
        if (lines != null && file.Read is VisitsRead v) v.Lines = lines;
        if (lines != null && file.Read is RsvRead r) r.Lines = lines;
        return blanks && file.Read is RsvPatientsRead ? ErpUisFile.OfRead(new RsvPatientsRead(day, 3, 3, 2, new string[0]) { Blank = 2, BlankVisited = 1 }) : file;
    };

    private static Ran Run(FakeDriver driver, Action? onProgress = null, int? lines = null, bool blanks = false)
    {
        var temp = AgentKit.NewTemp();
        try
        {
            var ran = new Ran();
            using var run = AgentKit.Folders(temp).Create();
            ran.RunPath = run.Path;
            ran.Files = ExportRun.Run(driver, run, Reader(lines, blanks), AgentKit.Day, CancellationToken.None,
                (d, t, r, i) => { onProgress?.Invoke(); lock (ran.Progress) ran.Progress.Add((d, t, r, i)); }).ToList();
            // 다른 프로그램이 잡고 있으면 속을 비운 파일만 남을 수 있다(AC-17012.6)
            if (driver.Hold == null) Assert.Empty(Directory.GetFiles(run.Path));
            else Assert.All(Directory.GetFiles(run.Path), f => Assert.Equal(0, new FileInfo(f).Length));
            return ran;
        }
        finally { AgentKit.Wipe(temp); }
    }

    private static ExportFile Of(Ran ran, int report) => ran.Files.Single(f => f.Report == report);

    [Fact]
    public void AC_17022_6_already_matching_no_click_all_files_deleted()
    {
        var driver = new FakeDriver();
        var ran = Run(driver);
        Assert.Equal(new[] { 1, 2, 3, 4, 5, 6 }, ran.Files.Select(f => f.Report).ToArray());
        Assert.All(ran.Files, f => Assert.NotNull(f.ReadJson));
        Assert.Empty(driver.Picks);
        Assert.All(driver.Written, p => Assert.False(File.Exists(p)));
    }

    [Fact]
    public void AC_17022_6_matches_on_second_click_nonmatching_files_also_deleted()
    {
        var driver = new FakeDriver().Plan(4, AgentKit.VisitPatients(4), AgentKit.VisitPatients(6), AgentKit.VisitPatients(10));
        var ran = Run(driver);
        Assert.Equal(new[] { (4, 0), (4, 1) }, driver.Picks.ToArray());
        Assert.Contains("\"rows\":10", Of(ran, 4).ReadJson);
        Assert.Equal(driver.Exports.Count + 3, driver.Written.Count); // 줄 두 번 + 위쪽 표 다시 한 번(AC-17022.10)
        Assert.All(driver.Written, p => Assert.False(File.Exists(p)));
    }

    [Fact]
    public void AC_17022_3_never_matches_report_missing_not_guessed_run_not_failed()
    {
        var driver = new FakeDriver().Plan(4, Enumerable.Range(0, 7).Select(i => AgentKit.VisitPatients(3)).ToArray());
        var ran = Run(driver);
        Assert.Equal(Enumerable.Range(0, 5).Select(i => (4, i)).ToArray(), driver.Picks.ToArray());
        var four = Of(ran, 4);
        Assert.Null(four.ReadJson);
        Assert.Null(four.Code);
        Assert.NotNull(Of(ran, 3).ReadJson);
        Assert.NotNull(Of(ran, 6).ReadJson);
        Assert.All(driver.Written, p => Assert.False(File.Exists(p)));
    }

    [Theory]
    [InlineData(1, 1)]
    [InlineData(2, 2)]
    [InlineData(7, 5)]
    [InlineData(0, 0)]
    public void AC_17022_8_clicks_only_the_rows_the_top_table_has(int lines, int clicks)
    {
        foreach (var report in new[] { 4, 6 })
        {
            var driver = new FakeDriver().Plan(report, Enumerable.Range(0, 7).Select(_ => report == 4 ? AgentKit.VisitPatients(3) : AgentKit.RsvPatients(2)).ToArray());
            var ran = Run(driver, lines: lines);
            Assert.Equal(Enumerable.Range(0, clicks).Select(i => (report, i)).ToArray(), driver.Picks.ToArray());
            Assert.Null(Of(ran, report).ReadJson);
            Assert.Null(Of(ran, report).Code);
            Assert.All(driver.Written, f => Assert.False(File.Exists(f)));
        }
    }

    [Fact]
    public void AC_17022_10_top_table_is_read_again_without_a_search_when_the_day_is_still_moving()
    {
        // 위쪽 표를 받은 뒤 한 분이 더 오셔서 아래쪽 표만 새 숫자(예약 이행 4 → 5, 내원 10 → 11)
        var driver = new FakeDriver().Plan(4, AgentKit.VisitPatients(11)).Plan(6, AgentKit.RsvPatients(5, 5));
        driver.Changed[3] = AgentKit.Visits(11);
        driver.Changed[5] = AgentKit.Rsv(5, 5);
        var ran = Run(driver, lines: 1);
        Assert.Equal(new[] { 3, 5 }, driver.Agains.ToArray());
        Assert.Empty(driver.Picks);
        Assert.Equal(new[] { 1, 2, 3, 4, 5, 6 }, driver.Exports.Select(e => e.Report).ToArray());
        Assert.Equal(new[] { 1, 2, 3, 4, 5, 6 }, ran.Files.Select(f => f.Report).ToArray());
        Assert.Contains("\"rows\":11", Of(ran, 4).ReadJson);
        Assert.Contains("\"visited\":5", Of(ran, 6).ReadJson);
        // 위쪽 표 값도 새로 받은 것으로 바뀐다
        Assert.Contains("\"people\":11", Of(ran, 3).ReadJson);
        Assert.Contains("\"visited\":5", Of(ran, 5).ReadJson);
        Assert.All(driver.Written, f => Assert.False(File.Exists(f)));
    }

    [Fact]
    public void AC_17022_10_clicks_are_checked_against_the_new_top_table()
    {
        // 다시 받은 위쪽 표(11명)와 첫 아래쪽 표(3명, 한 분만 골라진 화면)는 안 맞고, 줄을 누른 표(11명)가 맞음
        var driver = new FakeDriver().Plan(4, AgentKit.VisitPatients(3), AgentKit.VisitPatients(11));
        driver.Changed[3] = AgentKit.Visits(11);
        var ran = Run(driver, lines: 1);
        Assert.Equal(new[] { (4, 0) }, driver.Picks.ToArray());
        Assert.Contains("\"rows\":11", Of(ran, 4).ReadJson);
        Assert.Contains("\"people\":11", Of(ran, 3).ReadJson);
    }

    [Theory]
    [InlineData("other-day")]
    [InlineData("no-numbers")]
    [InlineData(FstatCodes.Window)]
    [InlineData(FstatCodes.Save)]
    public void AC_17022_10_a_bad_second_reading_keeps_the_first_top_table(string how)
    {
        // 다시 받기가 잘 안 되면 처음 위쪽 표 그대로 줄 누르기로 넘어간다
        var driver = new FakeDriver().Plan(4, AgentKit.VisitPatients(3), AgentKit.VisitPatients(10)).Plan(6, AgentKit.RsvPatients(2), AgentKit.RsvPatients(5));
        if (how == "other-day")
        {
            driver.Changed[3] = new VisitsRead("2026-12-17", 3, 2, new string[0]);
            driver.Changed[5] = new RsvRead("2026-12-17", 2, 4, new string[0]);
        }
        else if (how == "no-numbers")
        {
            driver.Changed[3] = new VisitsRead(AgentKit.Day, null, null, new string[0]) { Lines = 0 };
            driver.Changed[5] = new RsvRead(AgentKit.Day, 2, null, new string[0]) { Lines = 0 };
        }
        else driver.AgainFail = how;
        var ran = Run(driver);
        Assert.Equal(new[] { 3, 5 }, driver.Agains.ToArray());
        Assert.Equal(new[] { (4, 0), (6, 0) }, driver.Picks.ToArray());
        Assert.All(ran.Files, f => Assert.Null(f.Code));
        Assert.Contains("\"people\":10", Of(ran, 3).ReadJson);
        Assert.Contains("\"total\":5", Of(ran, 5).ReadJson);
        Assert.Contains("\"rows\":10", Of(ran, 4).ReadJson);
        Assert.All(driver.Written, f => Assert.False(File.Exists(f)));
    }

    [Theory]
    [InlineData(FstatCodes.Login, "E-AUTO-UIS-LOGIN")]
    [InlineData(FstatCodes.Cancelled, "E-AUTO-CANCELLED")]
    [InlineData("E-AUTO-UIS-SAVE-FILE", "E-AUTO-UIS-SAVE-FILE")] // 환자 파일이 남았을 수 있음
    [InlineData("E-AUTO-UIS-LEFT", "E-AUTO-UIS-LEFT")]
    public void AC_17022_10_run_stopping_codes_still_stop(string code, string want)
    {
        var driver = new FakeDriver { AgainFail = code }.Plan(4, AgentKit.VisitPatients(3));
        Assert.Equal(want, Assert.Throws<AgentException>(() => Run(driver)).Code);
    }

    [Fact]
    public void AC_17022_10_not_read_again_when_it_matches_and_only_once_when_it_never_does()
    {
        var good = new FakeDriver();
        Run(good, lines: 1);
        Assert.Empty(good.Agains);
        var bad = new FakeDriver().Plan(6, AgentKit.RsvPatients(2), AgentKit.RsvPatients(2), AgentKit.RsvPatients(2));
        var ran = Run(bad, lines: 1);
        Assert.Equal(new[] { 5 }, bad.Agains.ToArray());
        Assert.Equal(new[] { (6, 0) }, bad.Picks.ToArray());
        Assert.Null(Of(ran, 6).ReadJson);
        Assert.NotNull(Of(ran, 5).ReadJson);
    }

    [Fact]
    public void AC_17022_9_reservations_without_a_chart_number_need_no_click()
    {
        var driver = new FakeDriver();
        var ran = Run(driver, blanks: true);
        Assert.Empty(driver.Picks);
        Assert.Contains("\"rows\":5", Of(ran, 6).ReadJson);
        Assert.Contains("\"visited\":4", Of(ran, 6).ReadJson);
        Assert.Contains("\"people\":4", Of(ran, 6).ReadJson);
    }

    [Fact]
    public void AC_17022_3_partial_rows_refused_and_no_click_when_conditions_fail()
    {
        // 아래 표에 그날 일부(직장만)만 보이고 클릭 조건이 안 맞음(운전기 null) → 클릭 한 번 시도 뒤 missing
        var driver = new FakeDriver().Plan(4, AgentKit.VisitPatients(7));
        var ran = Run(driver);
        Assert.Equal(new[] { (4, 0) }, driver.Picks.ToArray());
        Assert.Null(Of(ran, 4).ReadJson);
    }

    [Fact]
    public void AC_17022_6_rsv_matches_after_click()
    {
        var driver = new FakeDriver().Plan(6, AgentKit.RsvPatients(2), AgentKit.RsvPatients(5));
        var ran = Run(driver);
        Assert.Equal(new[] { (6, 0) }, driver.Picks.ToArray());
        Assert.Contains("\"rows\":5", Of(ran, 6).ReadJson);
        Assert.All(driver.Written, p => Assert.False(File.Exists(p)));
    }

    [Fact]
    public void AC_17022_6_top_missing_means_lower_missing_without_click()
    {
        var driver = new FakeDriver();
        driver.Fail[3] = "E-AUTO-UIS-SAVE";
        var ran = Run(driver);
        Assert.Equal("E-AUTO-UIS-SAVE", Of(ran, 3).Code);
        Assert.Null(Of(ran, 4).ReadJson);
        Assert.Empty(driver.Picks);
    }

    [Fact]
    public void AC_17003_4_progress_numbers_only_with_input_at()
    {
        var driver = new FakeDriver().Plan(4, AgentKit.VisitPatients(4), AgentKit.VisitPatients(10));
        var ran = Run(driver);
        var reports = ran.Progress.Where(p => p.Done > 0).GroupBy(p => p.Report).Select(g => g.Key).ToArray();
        Assert.Equal(new[] { 1, 2, 3, 4, 5, 6 }, reports);
        Assert.All(ran.Progress, p => Assert.Equal(6, p.Total));
        Assert.Equal(6, ran.Progress.Max(p => p.Done));
        Assert.Contains(ran.Progress, p => p.InputAt == 1_700_000_000_000);
    }

    [Fact]
    public void AC_17012_5_read_codes_only_no_text()
    {
        var driver = new FakeDriver().Plan(1, new IncomeRead("2026-12-17", 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, new string[0]));
        var ran = Run(driver);
        Assert.Equal("E-AUTO-UIS-WRONG-DAY", Of(ran, 1).Code);
        Assert.Null(Of(ran, 1).ReadJson);
    }

    // ---- TASK-15: 저장 단계 번호 · 남은 엑셀 · 코드 목록(2026-12-21) ----

    private static string? CodeAt(int report, string code, string step)
    {
        var driver = new FakeDriver();
        driver.Fail[report] = code;
        driver.Step[report] = step;
        return Of(Run(driver), report).Code;
    }

    [Fact]
    public void AC_17011_16_save_step_becomes_its_own_code()
    {
        Assert.Equal("E-AUTO-UIS-SAVE-OPEN", CodeAt(1, FstatCodes.Save, "save-open"));
        Assert.Equal("E-AUTO-UIS-SAVE-NAME", CodeAt(2, FstatCodes.Save, "save-name"));
        Assert.Equal("E-AUTO-UIS-READ", CodeAt(3, FstatCodes.Save, "save-read"));
        Assert.Equal("E-AUTO-UIS-SAVE", CodeAt(3, FstatCodes.Save, "save-confirm"));
        // 모르는 창 · 응답 없음은 단계와 상관없이 원래 번호
        Assert.Equal("E-AUTO-UIS-WINDOW", CodeAt(1, FstatCodes.Window, "save-open"));
        Assert.Equal("E-AUTO-UIS-SLOW", CodeAt(1, FstatCodes.Slow, "save-press"));
        // 아래쪽 표도 번호를 싣는다
        Assert.Equal("E-AUTO-UIS-SAVE-OPEN", CodeAt(4, FstatCodes.Save, "save-open"));
        Assert.Equal("E-AUTO-UIS-SCREEN-EXCEL", CodeAt(6, FstatCodes.Screen, "excel"));
    }

    [Theory]
    [InlineData(1)]
    [InlineData(4)]
    [InlineData(6)]
    public void AC_17011_16_saved_somewhere_else_stops_the_whole_run(int report)
    {
        var driver = new FakeDriver();
        driver.Fail[report] = FstatCodes.Save;
        driver.Step[report] = "save-press";
        Assert.Equal("E-AUTO-UIS-SAVE-FILE", Assert.Throws<AgentException>(() => Run(driver)).Code);
        Assert.Equal(report, driver.Exports.Last().Report);
    }

    [Fact]
    public void AC_17012_6_excel_that_cannot_be_deleted_stops_before_the_next_report()
    {
        var driver = new FakeDriver { Hold = FileShare.Read };
        try
        {
            Assert.Equal("E-AUTO-UIS-LEFT", Assert.Throws<AgentException>(() => Run(driver)).Code);
            Assert.Single(driver.Exports);
        }
        finally { foreach (var h in driver.Held) h.Dispose(); }
    }

    [Theory]
    [InlineData(1)]
    [InlineData(4)]
    public void AC_17012_6_file_left_by_a_failed_save_stops_before_the_next_report(int report)
    {
        // 저장한 파일이 끝까지 안 열려 운전기가 서고(save-read) 운전기도 못 지움 → 다음 보고서를 받지 않는다
        var driver = new FakeDriver();
        driver.Fail[report] = FstatCodes.Save;
        driver.Step[report] = "save-read";
        driver.LeaveBehind[report] = FileShare.None;
        try
        {
            Assert.Equal("E-AUTO-UIS-LEFT", Assert.Throws<AgentException>(() => Run(driver)).Code);
            Assert.Equal(report, driver.Exports.Last().Report);
        }
        finally { foreach (var h in driver.Held) h.Dispose(); }
    }

    [Fact]
    public void AC_17012_6_file_left_by_a_failed_save_is_deleted_before_the_next_report()
    {
        var driver = new FakeDriver();
        driver.Fail[1] = FstatCodes.Save;
        driver.Step[1] = "save-read";
        driver.LeaveBehind[1] = null;
        var gone = false;
        var files = Run(driver, onProgress: () => gone |= driver.Written.Count == 1 && !File.Exists(driver.Written.Single()));
        Assert.Equal("E-AUTO-UIS-READ", Of(files, 1).Code);
        Assert.True(gone);
    }

    [Fact]
    public void AC_17012_6_codes_also_stop_when_a_file_is_left()
    {
        var driver = new FakeDriver();
        driver.Fail[2] = FstatCodes.Save;
        driver.Step[2] = "save-read";
        driver.LeaveBehind[2] = FileShare.None;
        try
        {
            Assert.Equal("E-AUTO-UIS-LEFT", Assert.Throws<AgentException>(() => Codes(driver)).Code);
            Assert.Single(driver.Exports);
        }
        finally { foreach (var h in driver.Held) h.Dispose(); }
    }

    [Fact]
    public void AC_17011_18_half_written_html_held_by_a_writer_is_refused()
    {
        var driver = new FakeDriver { Hold = FileShare.ReadWrite, Bytes = System.Text.Encoding.UTF8.GetBytes("<html><table><tr><td>1</td></tr>") };
        foreach (var other in new[] { 2, 3, 5 }) driver.Fail[other] = FstatCodes.Screen; // 잡힌 파일 하나만 본다(하나에 5초 기다림)
        try
        {
            Assert.Equal("E-AUTO-UIS-FORMAT", Of(Run(driver), 1).Code);
        }
        finally { foreach (var h in driver.Held) h.Dispose(); }
    }

    private static CodesRead Codes(FakeDriver driver)
    {
        var temp = AgentKit.NewTemp();
        try
        {
            using var run = AgentKit.Folders(temp).Create();
            return ExportRun.Codes(driver, run, AgentKit.FakeReader, AgentKit.Today, CancellationToken.None, (d, t, r, i) => { });
        }
        finally { AgentKit.Wipe(temp); }
    }

    private static ErpUisRead RxOn(string day, bool empty) =>
        new RxRead(day, empty ? new RxLine[0] : new[] { new RxLine("MM001", "물리치료", 2, 5000) }, 0, new string[0]);

    [Fact]
    public void AC_17015_2_codes_go_back_to_the_last_day_with_prescriptions()
    {
        // 어제(12-18)가 쉬는 날: 처방 줄 0 → 그제(12-17) 것을 받고 그 날짜를 싣는다
        var driver = new FakeDriver().Plan(2, RxOn("2026-12-18", true), RxOn("2026-12-17", false));
        var got = Codes(driver);
        Assert.Equal("2026-12-17", got.Date);
        Assert.Equal("MM001", Assert.Single(got.Rows).Code);
        Assert.Equal(new[] { "2026-12-18", "2026-12-17" }, driver.Exports.Select(e => e.Date).ToArray());

        var none = new FakeDriver().Plan(2, RxOn("2026-12-18", true), RxOn("2026-12-17", true), RxOn("2026-12-16", true));
        Assert.Equal("E-AUTO-NO-VALUES", Assert.Throws<AgentException>(() => Codes(none)).Code);
        Assert.Equal(3, none.Exports.Count);
    }

    [Fact]
    public void AC_17015_7_codes_failure_carries_the_step_code()
    {
        var driver = new FakeDriver();
        driver.Fail[2] = FstatCodes.Screen;
        driver.Step[2] = "cond-pickers";
        Assert.Equal("E-AUTO-UIS-SCREEN-COND-DATE", Assert.Throws<AgentException>(() => Codes(driver)).Code);

        // 쉬는 날에 저장 창이 안 떠도 그 앞날은 받는다
        var sunday = new FakeDriver().Plan(2, RxOn("2026-12-17", false));
        sunday.FailOn["2026-12-18"] = FstatCodes.Save;
        Assert.Equal("2026-12-17", Codes(sunday).Date);

        // 회차 전체를 멈추는 번호는 거슬러 가지 않는다
        var login = new FakeDriver();
        login.Fail[2] = FstatCodes.Login;
        Assert.Equal("E-AUTO-UIS-LOGIN", Assert.Throws<AgentException>(() => Codes(login)).Code);
        Assert.Single(login.Exports);
    }
}
