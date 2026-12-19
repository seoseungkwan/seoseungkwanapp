using System;
using System.IO;
using System.Linq;
using System.Threading;
using ErpAuto.Agent;
using ErpAuto.Core.Contracts;
using ErpAuto.Fstat;
using ErpAuto.Tray.Run;
using ErpAuto.Windows.Tests.Agent;
using ErpAuto.Windows.Tests.TrayRun;
using Precheck.Core.Erp;
using Precheck.Core.Tests.Erp;
using Xunit;

namespace ErpAuto.Windows.Tests.ClinicFixes;

// spec erp-auto TASK-13: 의원 PC 첫 돌림(2026-12-19)에서 고친 것. 가짜 운전기 · 가짜 관 · 가짜 브라우저만 쓴다
public class ClinicFixesTests
{
    private const string Today = "2026-12-19";

    private static readonly (string Step, string Code, string Place)[] Steps =
    {
        ("attach-menus", "E-AUTO-UIS-SCREEN-MENU", "위 단추 줄"),
        ("menu", "E-AUTO-UIS-SCREEN-MENU", "위 단추 줄"),
        ("attach-tree", "E-AUTO-UIS-SCREEN-TREE", "왼쪽 목록"),
        ("tree", "E-AUTO-UIS-SCREEN-TREE", "왼쪽 목록"),
        ("form", "E-AUTO-UIS-SCREEN-FORM", "보고서 창"),
        ("cond-dura", "E-AUTO-UIS-SCREEN-COND-DURA", "검색 기간 칸"),
        ("cond-pickers", "E-AUTO-UIS-SCREEN-COND-DATE", "날짜 칸"),
        ("cond-oi", "E-AUTO-UIS-SCREEN-COND-OI", "외래 · 입원 칸"),
        ("cond-cli", "E-AUTO-UIS-SCREEN-COND-CLI", "진료실 칸"),
        ("search", "E-AUTO-UIS-SCREEN-SEARCH", "검색 단추"),
        ("excel", "E-AUTO-UIS-SCREEN-EXCEL", "엑셀 단추"),
    };

    [Fact]
    public void AC_17011_14_screen_step_words_map_to_fixed_codes_and_place_words()
    {
        foreach (var (step, code, place) in Steps)
        {
            Assert.Equal(code, AutoErrors.ScreenAt(AutoErrors.UisScreen, step));
            Assert.True(AutoErrors.IsKnown(code));
            Assert.True(AutoErrors.IsScreen(code));
            Assert.False(AutoErrors.Retryable(code));
            Assert.Equal($"의사랑 통계 화면이 달라 누르지 않았어요({place})", AutoErrors.Past(code));
            Assert.Equal($"화면 다름({place})", AutoErrors.Short(code));
        }
        // 모르는 낱말 · 낱말 없음 · 화면 다름이 아닌 번호는 그대로
        Assert.Equal(AutoErrors.UisScreen, AutoErrors.ScreenAt(AutoErrors.UisScreen, null));
        Assert.Equal(AutoErrors.UisScreen, AutoErrors.ScreenAt(AutoErrors.UisScreen, "김가짜환자"));
        Assert.Equal(AutoErrors.UisLogin, AutoErrors.ScreenAt(AutoErrors.UisLogin, "menu"));
        foreach (var none in new[] { "attach-window", "attach-toolbar", "save-name", "save-press", "click", "conditions" })
            Assert.Equal(AutoErrors.UisScreen, AutoErrors.ScreenAt(AutoErrors.UisScreen, none));
        Assert.True(AutoErrors.IsScreen(AutoErrors.UisScreen));
        Assert.False(AutoErrors.IsScreen(AutoErrors.UisLogin));
    }

    [Fact]
    public void AC_17011_14_agent_puts_the_driver_step_on_the_report_code_without_text()
    {
        var driver = new FakeDriver();
        var stopped = new FstatException(FstatCodes.Screen);
        typeof(FstatException).GetProperty(nameof(FstatException.Step))!.SetValue(stopped, "cond-pickers");
        driver.Throw = stopped;
        var temp = AgentKit.NewTemp();
        try
        {
            using var run = AgentKit.Folders(temp).Create();
            var files = ExportRun.Run(driver, run, AgentKit.FakeReader, AgentKit.Day, CancellationToken.None, (d, t, r, i) => { }).ToList();
            var first = files.First(f => f.Report == 1);
            Assert.Equal("E-AUTO-UIS-SCREEN-COND-DATE", first.Code);
            Assert.Null(first.ReadJson);
            Assert.Empty(Directory.GetFiles(run.Path));
        }
        finally { AgentKit.Wipe(temp); }
    }

    [Fact]
    public void AC_17011_14_step_screen_codes_on_reports_5_and_6_leave_those_cells_blank()
    {
        var rig = new Rig();
        rig.Agent.Answer = (cmd, date) => Reads.Export(
            Reads.File(1, Reads.Income(date!)), Reads.File(2, Reads.Rx(date!)), Reads.File(3, Reads.Visits(date!)),
            Reads.File(5, null, "E-AUTO-UIS-SCREEN-COND-DATE"), Reads.File(6, null, "E-AUTO-UIS-SCREEN-COND-DATE"));
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Tick();
        Assert.Equal(DayStatus.Done, rig.Day(Today)!.S);
    }

    [Fact]
    public void AC_17011_14_report_5_and_6_blank_keeps_the_step_code_in_the_log_line()
    {
        var rig = new Rig();
        rig.Agent.Answer = (cmd, date) => Reads.Export(
            Reads.File(1, Reads.Income(date!)), Reads.File(2, Reads.Rx(date!)), Reads.File(3, Reads.Visits(date!)),
            Reads.File(5, null, "E-AUTO-UIS-SCREEN-COND-DATE"), Reads.File(6, null, "E-AUTO-UIS-SCREEN-SEARCH"));
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Tick();
        Assert.Equal(DayStatus.Done, rig.Day(Today)!.S);
        var five = Assert.Single(rig.Store.Lines, l => l.Step == LogStep.Export && l.Report == 5);
        var six = Assert.Single(rig.Store.Lines, l => l.Step == LogStep.Export && l.Report == 6);
        Assert.Equal("E-AUTO-UIS-SCREEN-COND-DATE", five.Status);
        Assert.Equal("E-AUTO-UIS-SCREEN-SEARCH", six.Status);
        // 기록 파일에 쓰고 다시 읽어도 단계 번호가 남고, 그 번호의 기록 글은 자리 낱말을 보인다
        var back = LogLine.Parse(five.Format())!;
        Assert.Equal("E-AUTO-UIS-SCREEN-COND-DATE", back.Status);
        Assert.Equal("의사랑 통계 화면이 달라 누르지 않았어요(날짜 칸)", AutoErrors.Past(back.Status));
        Assert.Equal(2, rig.Store.Lines.Last().Blank);
    }

    [Fact]
    public void AC_17011_14_step_screen_code_on_another_report_fails_the_day_with_that_code()
    {
        var rig = new Rig();
        rig.Agent.Answer = (cmd, date) => Reads.Export(Reads.File(1, null, "E-AUTO-UIS-SCREEN-COND-DATE"));
        rig.Engine.Tick();
        Assert.Equal("E-AUTO-UIS-SCREEN-COND-DATE", rig.Day(Today)!.Code);
        Assert.Empty(rig.Erp.Opens);
    }

    [Fact]
    public void AC_17015_2_codes_are_kept_when_a_later_report_fails()
    {
        // 의원 PC 13:26: 보고서 1 ~ 4는 읽었고 보고서 5에서 멈춤. 그날은 못 함이어도 읽은 보고서 2의 코드 줄(코드 · 이름 · 총투여량)은 둔다
        var rig = new Rig();
        rig.Agent.Answer = (cmd, date) => Reads.Export(
            Reads.File(1, Reads.Income(date!)), Reads.File(2, Reads.Rx(date!, ("INJ9", "주사", 3, 30000))), Reads.File(3, Reads.Visits(date!)),
            Reads.File(5, null, AutoErrors.UisSave));
        rig.Engine.Tick();
        Assert.Equal(AutoErrors.UisSave, rig.Day(Today)!.Code);
        Assert.Empty(rig.Erp.Opens);
        Assert.True(rig.Store.Texts.ContainsKey(CodesFile.FileName));
        Assert.Equal("INJ9", Assert.Single(rig.Last!.Codes).Code);
        Assert.Equal(Today, rig.Last.CodesAt);

        // 보고서 2를 읽은 뒤 다른 보고서(3)가 저장에서 못 해도 같다
        var other = new Rig();
        other.Agent.Answer = (cmd, date) => Reads.Export(
            Reads.File(1, Reads.Income(date!)), Reads.File(2, Reads.Rx(date!, ("MM002", "도수2", 1, 50000))), Reads.File(3, null, AutoErrors.UisSave));
        other.Engine.Tick();
        Assert.Equal(AutoErrors.UisSave, other.Day(Today)!.Code);
        Assert.Equal("MM002", Assert.Single(other.Last!.Codes).Code);
    }

    [Fact]
    public void AC_17011_13_backup_code_text_and_retry()
    {
        Assert.Equal("의사랑이 백업 중이라 기다리다 멈췄어요", AutoErrors.Now(AutoErrors.UisBackup));
        Assert.Equal("의사랑 백업 중", AutoErrors.Short(AutoErrors.UisBackup));
        Assert.True(AutoErrors.Retryable(AutoErrors.UisBackup));
        Assert.Equal(AutoErrors.UisBackup, FstatCodes.Backup);
    }

    [Fact]
    public void AC_17011_13_backup_past_the_wait_stops_the_whole_export_with_the_backup_code()
    {
        var driver = new FakeDriver();
        driver.Fail[2] = FstatCodes.Backup;
        var temp = AgentKit.NewTemp();
        try
        {
            using var run = AgentKit.Folders(temp).Create();
            var e = Assert.Throws<AgentException>(() =>
                ExportRun.Run(driver, run, AgentKit.FakeReader, AgentKit.Day, CancellationToken.None, (d, t, r, i) => { }).ToList());
            Assert.Equal(AutoErrors.UisBackup, e.Code);
            // 보고서 3 ~ 6으로 넘어가 또 30분씩 기다리지 않는다
            Assert.DoesNotContain(driver.Exports, x => x.Report > 2);
            Assert.Empty(Directory.GetFiles(run.Path));
        }
        finally { AgentKit.Wipe(temp); }
    }

    [Fact]
    public void AC_17017_2_person_retry_is_logged_as_fill_now_and_is_not_retried_by_itself()
    {
        var rig = new Rig();
        rig.Agent.Answer = (cmd, date) => new AgentReply { Ok = false, Code = AutoErrors.UisScreen };
        rig.Engine.Tick();
        Assert.Equal(AutoErrors.UisScreen, rig.Day(Today)!.Code);
        Assert.False(rig.Engine.RetryAt.ContainsKey(Today));

        // 사람이 기록 줄의 [다시 하기]를 누름. 이번엔 다시 할 수 있는 까닭(로그인)으로 못 함
        rig.Agent.Answer = (cmd, date) => new AgentReply { Ok = false, Code = AutoErrors.UisLogin };
        rig.Engine.Handle(new UiCommand { Kind = UiCommandKind.RetryDay, Day = Today });
        Assert.Equal(2, rig.Agent.Exports);
        Assert.Equal(RunHow.Now, rig.Day(Today)!.How);
        Assert.Equal(RunHow.Now, rig.Store.Lines.Last().How);
        Assert.False(rig.Engine.RetryAt.ContainsKey(Today));

        // 10분이 지나도 저절로 다시 하지 않는다
        rig.Later(TimeSpan.FromMinutes(11));
        rig.Engine.Tick();
        Assert.Equal(2, rig.Agent.Exports);
    }

    [Fact]
    public void AC_17014_4_open_erp_window_opens_the_closing_page_in_a_new_tab_when_no_erp_tab()
    {
        using var browser = new FakeBrowser();
        using var cdp = new CdpClient(browser.ToBrowser, browser.FromBrowser);
        Assert.False(ErpTabs.LookOrOpen(cdp, TimeSpan.FromSeconds(10)));
        var made = Assert.Single(browser.Calls, c => c.Method == "Target.createTarget");
        Assert.Equal(FillScript.ClosingUrl, made.Text("url"));
        // 빈 첫 탭은 채우기 쪽지용으로 그대로 둔다
        Assert.DoesNotContain(browser.Calls, c => c.Method == "Page.navigate");

        // 다음에 보면 ERP 탭이 있으니 또 열지 않는다
        Assert.True(ErpTabs.LookOrOpen(cdp, TimeSpan.FromSeconds(10)));
        Assert.Single(browser.Calls, c => c.Method == "Target.createTarget");
    }
}
