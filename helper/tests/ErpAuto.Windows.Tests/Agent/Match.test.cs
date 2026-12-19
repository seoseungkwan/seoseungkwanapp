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

    private static Ran Run(FakeDriver driver)
    {
        var temp = AgentKit.NewTemp();
        try
        {
            var ran = new Ran();
            using var run = AgentKit.Folders(temp).Create();
            ran.RunPath = run.Path;
            ran.Files = ExportRun.Run(driver, run, AgentKit.FakeReader, AgentKit.Day, CancellationToken.None,
                (d, t, r, i) => { lock (ran.Progress) ran.Progress.Add((d, t, r, i)); }).ToList();
            Assert.Empty(Directory.GetFiles(run.Path));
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
        Assert.Equal(driver.Exports.Count + 2, driver.Written.Count);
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
}
