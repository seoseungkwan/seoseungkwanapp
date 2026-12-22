using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using ErpAuto.Agent;
using ErpAuto.Core.Contracts;
using ErpAuto.Fstat;
using ErpAuto.Uis;
using Xunit;

namespace ErpAuto.Windows.Tests.Agent;

// spec erp-auto TASK-22 REQ-17025: 보고서 2의 환자 줄을 읽어 두었다가 보고서 4와 맞춰 줄마다 신환 · 재진 수만 돌려준다. 값은 모두 지어낸 것
public class TreatsTests
{
    private const long C = 10000000;

    private static FakeTable.Row R(string code, string name, params (long N, double Qty)[] patients) =>
        new() { Code = code, Name = name, Patients = patients.Select(p => (C + p.N, p.Qty)).ToArray() };

    private static readonly FakeTable.Row Carm = R("CARM", "씨암 주사", (1, 1), (2, 1), (3, 2));
    private static readonly FakeTable.Row Sono = R("SONO", "초음파 주사", (2, 1), (9, 5));
    private static readonly FakeTable.Row Manual = R("MM1", "도수 치료", (4, 1));

    /// <summary>93줄. visits = 보고서 4의 환자 줄(번호, 신규인가)</summary>
    private static FakeTable Table((long N, bool Fresh)[]? visits = null)
    {
        var rows = Enumerable.Range(0, 93).Select(i => R("X" + i, "처방" + i, (100 + i, 1), (300 + i, i + 1))).ToList();
        rows[3] = Carm;
        rows[40] = Sono;
        rows[92] = Manual;
        var table = new FakeTable(rows);
        visits ??= All;
        table.VisitPatients = Bottom(visits);
        table.Others.Plan(3, AgentKit.Visits(visits.Length, visits.Count(v => v.Fresh)));
        return table;
    }

    private static readonly (long N, bool Fresh)[] All = { (1L, true), (2L, true), (3L, false), (4L, false), (9L, false) };

    private static byte[] Bottom((long N, bool Fresh)[] visits) => FakeTable.Book(new[] { $"[조회일] {AgentKit.Day} ~ {AgentKit.Day}" }, "차트번호|수진자명|주민등록번호|신규환자",
        visits.Select(v => $"{C + v.N}|{AgentKit.FakeTexts[0]}|{AgentKit.FakeTexts[3]}|{(v.Fresh ? "신규" : "")}"));

    [Theory(DisplayName = "AC-17025.6 신환만 보는 줄에서 막혀도 규칙에 쓰는 줄은 그대로 본다")]
    [InlineData("click")]
    [InlineData("export")]
    public void AC_17025_6_rule_lines_survive(string how)
    {
        var table = Table();
        table.Rows[92] = R("MM1", "도수 치료", (4, 1), (9, 1));
        var mine = new[] { 3, 10, 60 }; // 규칙에 안 쓰는 줄
        if (how == "click") table.Stuck = line => mine.Contains(line);
        else table.FailExport = n => n < 2 ? FstatCodes.Save : null; // 신환만 보는 줄에서 잇달아 두 번
        var two = Export(table, new[] { G("carm", "CARM"), G("eswt", "X10", "X60"), G("manual", "MM1") }, new RxRule("manual", "MM1", new[] { "SONO" }, false))[1].ReadJson!;
        Assert.Contains("\"excluded\":[{\"key\":\"manual\",\"code\":\"MM1\",\"qty\":1}]", two);
        Assert.Contains("\"treats\":[{\"key\":\"carm\"},{\"key\":\"eswt\"},{\"key\":\"manual\",\"fresh\":0,\"rest\":1}],\"injection\":{}", two);
        // 막힌 뒤에는 신환만 보는 줄을 더 누르지 않는다
        Assert.DoesNotContain(60, table.Exports.Select(e => e.Line));
    }

    [Fact(DisplayName = "AC-17025.4 보고서 4가 줄을 눌러서야 맞은 날도 그 표로 센다")]
    public void AC_17025_4_the_matched_bottom_table_is_used()
    {
        var table = Table();
        table.VisitPatients = Bottom(new[] { (7L, true) });
        table.VisitPatientsPicked = Bottom(All);
        table.Others.Plan(3, AgentKit.Visits(All.Length, 2));
        Assert.Contains("\"treats\":[{\"key\":\"carm\",\"fresh\":2,\"rest\":1}]", Export(table, new[] { G("carm", "CARM") })[1].ReadJson);
    }

    private static ErpUisFile Reader(byte[] bytes, string day) =>
        bytes.Length > 0 && bytes[0] == (byte)'<' ? UisErpRead.ReadFor(bytes, AgentKit.Today, day) : AgentKit.FakeReader(bytes, day);

    private static RxGroup G(string key, params string[] codes) => new(key, codes);

    private static List<ExportFile> Export(FakeTable table, IReadOnlyList<RxGroup> treats, params RxRule[] rules)
    {
        var temp = AgentKit.NewTemp();
        try
        {
            using var run = AgentKit.Folders(temp).Create();
            var files = ExportRun.Run(table, run, Reader, AgentKit.Day, CancellationToken.None, (_, _, _, _) => { }, null, rules, treats).ToList();
            Assert.Empty(Directory.GetFiles(run.Path));
            Assert.Equal(new[] { 1, 2, 3, 4, 5, 6 }, files.Select(f => f.Report));
            // 차트번호 · 이름 · 주민번호는 어느 답에도 없다(AC-17025.7)
            Assert.All(files, f => Assert.All(AgentKit.FakeTexts.Concat(new[] { "100000" }), t => Assert.DoesNotContain(t, (f.ReadJson ?? "").Replace("\"insurer\":60000", "").Replace("\"total\":100000", ""))));
            return files;
        }
        finally { AgentKit.Wipe(temp); }
    }

    [Fact(DisplayName = "AC-17025.4 보고서 4의 신규와 맞춰 줄마다 신환 · 재진과 신환주사 수만 보고서 2에 붙는다")]
    public void AC_17025_4_only_totals_come_back()
    {
        foreach (var lag in new[] { 0, 1 })
        {
            var table = Table();
            table.Lag = lag;
            var two = Export(table, new[] { G("carm", "CARM"), G("sono", "SONO"), G("manual", "MM1", "NONE") })[1].ReadJson!;
            Assert.Contains("\"treats\":[{\"key\":\"carm\",\"fresh\":2,\"rest\":1},{\"key\":\"sono\",\"fresh\":1,\"rest\":1},{\"key\":\"manual\",\"fresh\":0,\"rest\":1}],\"injection\":{\"fresh\":2,\"qty\":3}", two);
            Assert.DoesNotContain("excluded", two);
            Assert.Equal(new[] { 3, 40, 92 }, table.Exports.Where(e => e.Patients).Select(e => e.Line).Distinct());
        }
    }

    [Fact(DisplayName = "AC-17025.2 셀 줄이 없으면 아래 표를 누르지 않고 답도 앞 판과 같다")]
    public void AC_17025_2_nothing_asked()
    {
        var table = Table();
        var two = Export(table, Array.Empty<RxGroup>())[1].ReadJson!;
        Assert.Empty(table.Clicks);
        Assert.Empty(table.Exports);
        Assert.DoesNotContain("treats", two);
        Assert.DoesNotContain("injection", two);
        // 고른 코드가 그날 표에 없으면 누르지 않고 0
        Assert.Contains("\"treats\":[{\"key\":\"eswt\",\"fresh\":0,\"rest\":0}]", Export(table = Table(), new[] { G("eswt", "NONE") })[1].ReadJson);
        Assert.Empty(table.Clicks);
    }

    [Fact(DisplayName = "AC-17025.3 규칙 때문에 본 줄은 다시 누르지 않고, 규칙에 걸린 분은 신환에서도 뺀다")]
    public void AC_17025_3_one_reading_for_both()
    {
        var table = Table();
        var two = Export(table, new[] { G("carm", "CARM") }, new RxRule("carm", "CARM", new[] { "SONO" }, false))[1].ReadJson!;
        Assert.Contains("\"excluded\":[{\"key\":\"carm\",\"code\":\"CARM\",\"qty\":1}]", two);
        Assert.Contains("\"treats\":[{\"key\":\"carm\",\"fresh\":1,\"rest\":1}],\"injection\":{\"fresh\":1,\"qty\":1}", two);
        Assert.Equal(new[] { 3, 40 }, table.Exports.Where(e => e.Patients).Select(e => e.Line));
    }

    [Fact(DisplayName = "AC-17025.6 누르지 못했거나 보고서 4가 없거나 거기에 없는 분이면 수를 싣지 않고, 다른 보고서는 그대로다")]
    public void AC_17025_6_unknown_has_no_number()
    {
        var stuck = Table();
        stuck.ClickWorks = false;
        const string unknown = "\"treats\":[{\"key\":\"carm\"}],\"injection\":{}";
        var files = Export(stuck, new[] { G("carm", "CARM") });
        Assert.Contains(unknown, files[1].ReadJson);
        Assert.Contains("\"code\":\"CARM\"", files[1].ReadJson);
        Assert.All(files, f => Assert.NotNull(f.ReadJson));

        // 보고서 4가 번호로 실패
        var failed = Table();
        failed.VisitPatients = null;
        failed.Others.Fail[4] = FstatCodes.Save;
        files = Export(failed, new[] { G("carm", "CARM") });
        Assert.Contains(unknown, files[1].ReadJson);
        Assert.NotNull(files[3].Code);

        // 받은 분(3)이 보고서 4에 없음
        Assert.Contains(unknown, Export(Table(new[] { (1L, true), (2L, true) }), new[] { G("carm", "CARM") })[1].ReadJson);
    }

    [Fact(DisplayName = "AC-17025.6 보고서 2를 못 받았으면 셀 줄도 없고 회차는 이어진다")]
    public void AC_17025_6_report_two_failed()
    {
        var driver = new FakeDriver();
        driver.Fail[2] = FstatCodes.Save;
        var temp = AgentKit.NewTemp();
        try
        {
            using var run = AgentKit.Folders(temp).Create();
            var files = ExportRun.Run(driver, run, Reader, AgentKit.Day, CancellationToken.None, (_, _, _, _) => { }, null, null, new[] { G("carm", "CARM") }).ToList();
            Assert.Null(files[1].ReadJson);
            Assert.NotNull(files[1].Code);
            Assert.NotNull(files[3].ReadJson);
        }
        finally { AgentKit.Wipe(temp); }
    }
}
