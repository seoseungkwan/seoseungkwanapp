using ErpAuto.Tray.Ui;
using System;
using System.Collections.Generic;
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
    public void AC_17017_5_patient_lines_leave_one_count_line()
    {
        var rig = new Rig();
        rig.Agent.Steps.Clear();
        foreach (var rx in new[] { new RxStep(1, 12, 0, 0), null, new RxStep(12, 12, 5, 4), null })
            rig.Agent.Steps.Add(new AgentReply { IsProgress = true, Done = 1, Total = 6, Report = 2, Rx = rx });
        rig.Agent.Answer = (cmd, date) => Reads.Export(
            Reads.File(1, Reads.Income(date!)), Reads.File(2, Reads.Rx(date!)), Reads.File(3, Reads.Visits(date!)));
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Tick();
        var line = Assert.Single(rig.Store.Lines, l => l.Step == LogStep.Export && l.Report == 2);
        Assert.Equal(("-", 12, 4, 5), (line.Status, line.Cells, line.NotPut, line.Blank));
        Assert.NotNull(LogLine.Parse(line.Format()));
        // ERP에 넣기 전에 끝난 것처럼 보이지 않는다(기록 탭에는 이 줄이 없음)
        Assert.Empty(ErpAuto.Tray.Ui.Texts.LogRows(new[] { line }));
        // 기록 탭 줄은 그날 하나 그대로
        Assert.Single(ErpAuto.Tray.Ui.Texts.LogRows(rig.Store.Lines.ToList()));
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

    [Fact]
    public void AC_17013_12_an_erp_tab_on_the_login_page_means_login_needed()
    {
        using var browser = new FakeBrowser();
        using var cdp = new CdpClient(browser.ToBrowser, browser.FromBrowser);
        cdp.Call("Target.createTarget", w => w.WriteString("url", FillScript.Origin + "/login"), null, TimeSpan.FromSeconds(10));
        Assert.False(ErpTabs.LookOrOpen(cdp, TimeSpan.FromSeconds(10)));
        Assert.Single(browser.Calls, c => c.Method == "Target.createTarget");
    }

    // ---- TASK-15(2026-12-21 의원 PC 점검) ----

    [Theory]
    [InlineData("E-AUTO-UIS-LEFT", true)]
    [InlineData("E-AUTO-UIS-SAVE-FILE", false)]
    public void AC_17012_6_left_or_saved_elsewhere_is_never_shown_as_stopped_or_waiting(string code, bool retry)
    {
        // 저절로 회차: LEFT는 10분 뒤 다시, SAVE-FILE은 다시 안 함
        var auto = new Rig();
        auto.Agent.Answer = (cmd, date) => new AgentReply { Ok = false, Code = code };
        auto.Engine.Tick();
        Assert.Equal(DayStatus.Failed, auto.Day(Today)!.S);
        Assert.Equal(code, auto.Day(Today)!.Code);
        Assert.Equal(retry, auto.Last!.Fail!.RetryAt != null);

        // [멈추기]를 누른 회차도 '멈춤'이 아니라 그 번호의 '못 함', 저절로 다시 하지 않음
        var stopped = new Rig(agent: new StopsWith(code));
        ((StopsWith)stopped.Link!).During = stopped.Engine.AskStop;
        stopped.Engine.Tick();
        Assert.Equal(DayStatus.Stopped, stopped.Day(Today)!.S); // 상태 파일은 멈춤(놓친 날로도 안 채움), 화면 · 기록은 못 함
        Assert.Equal(code, stopped.Day(Today)!.Code);
        Assert.Equal(TrayPhase.Failed, stopped.Last!.Phase);
        Assert.Equal(code, stopped.Last.Fail!.Code);
        Assert.Empty(stopped.Engine.RetryAt);
        Assert.Contains(stopped.Store.Lines, l => l.Step == LogStep.Done && l.Status == code);
    }

    /// <summary>progress 하나 뒤 시험이 [멈추기]를 누르고 정한 번호로 끝나는 가짜 일꾼</summary>
    private sealed class StopsWith : IAgentLink
    {
        private readonly string code;
        public Action? During;
        public StopsWith(string code) => this.code = code;

        public AgentReply Call(AgentCommand command, string? date, Action<AgentReply>? progress, IReadOnlyList<ExportRule>? rules = null, IReadOnlyList<ExportGroup>? treats = null)
        {
            progress?.Invoke(FakeAgent.Step(1));
            During?.Invoke();
            return new AgentReply { Ok = false, Code = code };
        }

        public void Cancel() { }
    }

    [Fact]
    public void AC_17012_6_left_after_a_person_touched_the_mouse_is_a_failure_not_waiting()
    {
        var rig = new Rig();
        rig.Agent.Before = _ => rig.Idle.LastInput = rig.Clock.Now;
        rig.Agent.Answer = (cmd, date) => new AgentReply { Ok = false, Code = AutoErrors.UisLeft };
        rig.Agent.CancelCode = AutoErrors.UisLeft;
        rig.Engine.Tick();
        Assert.Equal(DayStatus.Failed, rig.Day(Today)!.S);
        Assert.Equal(AutoErrors.UisLeft, rig.Day(Today)!.Code);
    }

    [Fact]
    public void AC_17011_16_missed_days_are_not_exported_after_excel_went_somewhere_else()
    {
        var rig = new Rig();
        rig.Store.Settings.Auto.Missed = true;
        rig.Store.State.AutoOnSince = "2026-12-15";
        rig.Agent.Answer = (cmd, date) => new AgentReply { Ok = false, Code = AutoErrors.UisSaveFile };
        rig.Engine.Tick();
        Assert.Equal(1, rig.Agent.Exports);
        for (var i = 0; i < 5; i++) { rig.Later(TimeSpan.FromMinutes(15)); rig.Engine.Tick(); }
        Assert.Equal(1, rig.Agent.Exports);

        // 사람이 다시 눌러 LEFT가 나도 하루 쉬기가 10분으로 줄지 않는다
        rig.Agent.Answer = (cmd, date) => new AgentReply { Ok = false, Code = AutoErrors.UisLeft };
        rig.Engine.Handle(new UiCommand { Kind = UiCommandKind.FillNow, Day = Today });
        Assert.Equal(2, rig.Agent.Exports);
        rig.Later(TimeSpan.FromMinutes(15));
        rig.Engine.Tick();
        Assert.Equal(2, rig.Agent.Exports);

        // 사람이 누른 회차는 되고, 채우면 풀린다
        rig.Agent.Answer = (cmd, date) => Reads.Day(date!);
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Handle(new UiCommand { Kind = UiCommandKind.FillNow, Day = Today });
        Assert.Equal(DayStatus.Done, rig.Day(Today)!.S);
    }

    [Fact]
    public void AC_17012_6_codes_file_that_cannot_be_written_does_not_hide_the_left_warning()
    {
        var rig = new Rig();
        rig.Store.CannotWrite = CodesFile.FileName;
        rig.Agent.Answer = (cmd, date) => new AgentReply { Ok = false, Code = AutoErrors.UisLeft, Rows = new[] { new CodeRow { Code = "MM001", Name = "물리치료", Qty = 1 } } };
        rig.Engine.Tick();
        Assert.Equal(1, rig.Agent.Exports);
        Assert.Equal(AutoErrors.UisLeft, rig.Day(Today)!.Code);
        rig.Later(TimeSpan.FromMinutes(5));
        rig.Engine.Tick();
        Assert.Equal(1, rig.Agent.Exports);
    }

    [Fact]
    public void AC_17012_6_left_waits_ten_minutes_before_any_automatic_export()
    {
        var rig = new Rig();
        rig.Store.Settings.Auto.Missed = true;
        rig.Store.State.AutoOnSince = "2026-12-17";
        rig.Agent.Answer = (cmd, date) => new AgentReply { Ok = false, Code = AutoErrors.UisLeft };
        rig.Engine.Tick();
        Assert.Equal(1, rig.Agent.Exports);
        rig.Later(TimeSpan.FromMinutes(5));
        rig.Engine.Tick();
        Assert.Equal(1, rig.Agent.Exports);
        rig.Agent.Answer = (cmd, date) => Reads.Day(date!);
        for (var i = 0; i < 3; i++) rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Later(TimeSpan.FromMinutes(6));
        rig.Engine.Tick();
        Assert.Equal(4, rig.Agent.Exports);
        Assert.Equal(DayStatus.Done, rig.Day("2026-12-17")!.S);
        Assert.Equal(DayStatus.Done, rig.Day(Today)!.S);
    }

    [Theory]
    [InlineData("E-AUTO-UIS-LEFT")]
    [InlineData("E-AUTO-UIS-SAVE-FILE")]
    public void AC_17023_3_range_ends_at_once_when_patient_excel_may_be_left(string code)
    {
        var rig = new Rig();
        rig.Agent.Answer = (cmd, date) => new AgentReply { Ok = false, Code = code };
        rig.Engine.Handle(new UiCommand { Kind = UiCommandKind.FillRange, Day = "2026-12-15", End = "2026-12-18" });
        Assert.Equal(1, rig.Agent.Exports);
        Assert.Equal(code, Assert.Single(rig.Last!.Range!.Failed).Code);
        Assert.Equal(3, rig.Last.Range.NotRun.Count);
    }

    [Fact]
    public void AC_17011_16_lower_table_codes_leave_cells_blank_and_stay_in_the_log()
    {
        var rig = new Rig();
        rig.Agent.Answer = (cmd, date) => Reads.Export(
            Reads.File(1, Reads.Income(date!)), Reads.File(2, Reads.Rx(date!)), Reads.File(3, Reads.Visits(date!)),
            Reads.File(4, null, "E-AUTO-UIS-SAVE-OPEN"), Reads.File(6, null, "E-AUTO-UIS-SAVE-NAME"));
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Tick();
        Assert.Equal(DayStatus.Done, rig.Day(Today)!.S);
        Assert.Contains(rig.Store.Lines, l => l.Report == 4 && l.Status == "E-AUTO-UIS-SAVE-OPEN");
        Assert.Contains(rig.Store.Lines, l => l.Report == 6 && l.Status == "E-AUTO-UIS-SAVE-NAME");
    }

    [Fact]
    public void AC_17011_16_save_codes_have_their_own_words()
    {
        Assert.Equal("의사랑 엑셀 저장 창이 뜨지 않았어요", AutoErrors.Past("E-AUTO-UIS-SAVE-OPEN"));
        Assert.Equal("의사랑 저장 창에 파일 이름을 넣지 못했어요", AutoErrors.Past("E-AUTO-UIS-SAVE-NAME"));
        Assert.Equal("의사랑에서 [저장]을 눌렀는데 엑셀이 안 생겼어요. 다운로드 폴더에 남은 엑셀이 없는지 봐 주세요", AutoErrors.Past("E-AUTO-UIS-SAVE-FILE"));
        Assert.Equal("받은 엑셀을 열지 못했어요", AutoErrors.Past("E-AUTO-UIS-READ"));
        Assert.Equal("받은 엑셀을 지우지 못했어요. 한셀 · 엑셀을 모두 닫아 주세요", AutoErrors.Past("E-AUTO-UIS-LEFT"));
        Assert.False(AutoErrors.Retryable("E-AUTO-UIS-SAVE-FILE"));
        foreach (var again in new[] { "E-AUTO-UIS-SAVE-OPEN", "E-AUTO-UIS-SAVE-NAME", "E-AUTO-UIS-READ", "E-AUTO-UIS-LEFT" }) Assert.True(AutoErrors.Retryable(again));
    }

    [Fact]
    public void AC_17015_7_codes_failure_is_shown_and_cleared_by_the_next_success()
    {
        var rig = new Rig { OwnSchedule = false };
        AgentReply Ok(string code, string day) => new() { Ok = true, Date = day, Rows = new[] { new CodeRow { Code = code, Name = "주사", Qty = 3 } } };
        rig.Agent.Answer = (cmd, date) => Ok("INJ9", "2026-12-17");
        rig.Engine.Handle(UiCommand.Of(UiCommandKind.RefreshCodes));
        Assert.Null(rig.Last!.CodesFail);
        Assert.Equal("2026-12-17", rig.Last.CodesAt);

        rig.Agent.Answer = (cmd, date) => new AgentReply { Ok = false, Code = "E-AUTO-UIS-SCREEN-COND-DATE" };
        rig.Engine.Handle(UiCommand.Of(UiCommandKind.RefreshCodes));
        Assert.Equal("E-AUTO-UIS-SCREEN-COND-DATE", rig.Last!.CodesFail);
        Assert.Equal("INJ9", Assert.Single(rig.Last.Codes).Code); // 전에 받은 목록은 그대로

        rig.Agent.Answer = (cmd, date) => Ok("INJ9", "2026-12-18");
        rig.Engine.Handle(UiCommand.Of(UiCommandKind.RefreshCodes));
        Assert.Null(rig.Last!.CodesFail);
    }

    [Fact]
    public void AC_17014_4_uisarang_state_follows_the_last_agent_reply()
    {
        var rig = new Rig { OwnSchedule = false };
        rig.Engine.Publish();
        Assert.Equal(UisLink.Unknown, rig.Last!.Uis);
        void Codes(AgentReply reply)
        {
            rig.Agent.Answer = (cmd, date) => reply;
            rig.Engine.Handle(UiCommand.Of(UiCommandKind.RefreshCodes));
        }
        Codes(new AgentReply { Ok = false, Code = AutoErrors.UisLogin });
        Assert.Equal(UisLink.NotLoggedIn, rig.Last!.Uis);
        Codes(new AgentReply { Ok = false, Code = "E-AUTO-UIS-SCREEN-COND-DATE" });
        Assert.Equal(UisLink.Ok, rig.Last!.Uis);
        Codes(new AgentReply { Ok = false, Code = AutoErrors.Agent });
        Assert.Equal(UisLink.Ok, rig.Last!.Uis);
    }

    /// <summary>목록 받기 → 화면에서 고르기 → [저장] → 껐다 켜기(파일로만 이어짐)까지 진짜 파일 · 진짜 창으로</summary>
    [Fact]
    public void AC_17015_7_received_codes_and_picked_codes_survive_a_restart()
    {
        var dir = AgentKit.NewTemp();
        try
        {
            var first = new Rig(store: new FileStore(dir)) { OwnSchedule = false };
            first.Agent.Answer = (cmd, date) => new AgentReply { Ok = true, Date = "2026-12-18", Rows = new[] { new CodeRow { Code = "CA001", Name = "씨암유도 주사", Qty = 3 }, new CodeRow { Code = "MM101", Name = "도수치료", Qty = 9 } } };
            first.Engine.Handle(UiCommand.Of(UiCommandKind.RefreshCodes));
            TrayUi.TrayUiTests.Sta(() =>
            {
                using var form = new SettingsForm();
                form.Command += c => first.Engine.Handle(c);
                form.Render(first.Last!);
                using (var picker = new CodePickerForm("씨암", true, first.Last!.Codes, new string[0]))
                {
                    picker.Search("CA001");
                    Assert.Equal("찾은 코드 1개", picker.FoundText);
                }
                form.PickCodes("carm", true, new[] { "CA001" });
                form.PickCodes("pt", false, new[] { "MM101" });
                form.ClickSave();
            });
            Assert.True(File.Exists(Path.Combine(dir, "settings.json")));
            Assert.True(File.Exists(Path.Combine(dir, "codes.json")));

            // 껐다 켬: 새 돌리기 · 새 창이 같은 폴더의 파일만 읽는다
            var second = new Rig(store: new FileStore(dir)) { OwnSchedule = false };
            second.Engine.Publish();
            Assert.Equal(new[] { "CA001", "MM101" }, second.Last!.Codes.Select(c => c.Code).OrderBy(c => c, StringComparer.Ordinal).ToArray());
            Assert.Equal("2026-12-18", second.Last.CodesAt);
            using var doc = System.Text.Json.JsonDocument.Parse(second.Last.Settings.CodesJson!);
            Assert.Equal("CA001", doc.RootElement.GetProperty("counts").GetProperty("carm")[0].GetString());
            Assert.Equal("MM101", doc.RootElement.GetProperty("sales").GetProperty("pt")[0].GetString());
            TrayUi.TrayUiTests.Sta(() =>
            {
                using var form = new SettingsForm();
                form.Render(second.Last!);
                var texts = form.AllTexts();
                Assert.Contains("의사랑 코드 목록 2개", texts);
                Assert.Contains("(12/18 받음)", texts);
                Assert.Contains("CA001", texts);
                Assert.Contains("MM101", texts);
            });
        }
        finally { AgentKit.Wipe(dir); }
    }

    [Fact]
    public void AC_17015_7_codes_failure_words_on_the_codes_tab()
    {
        Assert.Equal("못 받았어요: 화면 다름(날짜 칸) (E-AUTO-UIS-SCREEN-COND-DATE)", Texts.CodesFailed("E-AUTO-UIS-SCREEN-COND-DATE"));
        Assert.Equal("최근 사흘 처방이 없어 받은 코드가 없어요", Texts.CodesFailed(AutoErrors.NoValues));
        TrayUi.TrayUiTests.Sta(() =>
        {
            using var f = new SettingsForm();
            var st = TrayUi.TrayUiTests.Sample();
            st.CodesFail = "E-AUTO-UIS-SCREEN-COND-DATE";
            f.Render(st);
            Assert.Contains(Texts.CodesFailed("E-AUTO-UIS-SCREEN-COND-DATE"), f.AllTexts());
            st.CodesFail = null;
            f.Render(st);
            Assert.Contains("(12/19 받음)", f.AllTexts());
        });
    }

    [Fact]
    public void AC_17023_5_range_end_does_not_claim_all_deleted_when_excel_may_be_left()
    {
        TrayUi.TrayUiTests.Sta(() =>
        {
            using var t = new ToastForm();
            var st = TrayUi.TrayUiTests.Sample();
            st.Phase = TrayPhase.RangeDone;
            foreach (var code in new[] { AutoErrors.UisLeft, AutoErrors.UisSaveFile })
            {
                st.Range = new RangeView { Start = "2026-12-01", End = "2026-12-03", K = 1, N = 3, Finished = true, Failed = new[] { new RangeFail { Day = "2026-12-01", Code = code } }, NotRun = new[] { "2026-12-02", "2026-12-03" } };
                t.Render(st);
                Assert.DoesNotContain(t.AllTexts(), x => x.Contains("모두 지웠어요"));
                Assert.Contains(AutoErrors.Past(code), t.AllTexts());
                Assert.Contains(t.AllTexts(), x => x.StartsWith("직접 넣을 칸은 날마다", StringComparison.Ordinal));
            }
        });
    }
}
