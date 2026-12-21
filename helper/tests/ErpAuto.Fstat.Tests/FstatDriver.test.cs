using System;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using Xunit;

namespace ErpAuto.Fstat.Tests;

[CollectionDefinition("desktop", DisableParallelization = true)]
public class DesktopCollection { }

/// <summary>가짜 FStat을 이 PC 화면에 띄워 운전기를 돌린다(한 번에 하나, 짧게)</summary>
[Collection("desktop")]
public class FstatDriverTests
{
    private const string Day = "2026-12-18";

    /// <summary>시험 중 사람(이 PC 사용자)이 마우스 · 키를 써도 흔들리지 않게 쉼 · 입력 시각은 가짜로 준다</summary>
    private static FstatOptions Quiet(Action<FstatOptions>? more = null)
    {
        var o = new FstatOptions { IdleTime = () => TimeSpan.FromMinutes(5), LastInputTick = () => 0, ClickWait = TimeSpan.FromSeconds(10) };
        more?.Invoke(o);
        return o;
    }

    private static string Read(string file) => File.ReadAllText(file);

    private static FstatException Fails(Action run)
    {
        var e = Assert.Throws<FstatException>(run);
        return e;
    }

    [Fact(DisplayName = "AC-17011.1 check: 떠 있고 로그인됨 → 판 6.0.0.9 · 화면 지문 맞음")]
    public void AC_17011_1_check()
    {
        using var fake = new FakeFstatProcess();
        using var driver = new FstatDriver(Quiet());
        var check = driver.Check();
        Assert.Null(check.Why);
        Assert.Equal("running", check.Fstat);
        Assert.Equal("6.0.0.9", check.Version);
        Assert.True(check.Screen);
        Assert.Empty(fake.Presses());
    }

    [Fact(DisplayName = "AC-17011.2 FStat 없음 · 로그인 창 → 켜지 않고 글 넣지 않고 E-AUTO-UIS-LOGIN")]
    public void AC_17011_2_login()
    {
        using (var driver = new FstatDriver(Quiet()))
        {
            Assert.Equal("none", driver.Check().Fstat);
            Assert.Equal("process", driver.Check().Why);
            var none = Fails(() => driver.Export(1, Day, Path.GetTempPath(), CancellationToken.None));
            Assert.Equal(FstatCodes.Login, none.Code);
            Assert.Equal("attach-process", none.Step);
        }
        using var fake = new FakeFstatProcess("--login");
        using var d2 = new FstatDriver(Quiet());
        Assert.Equal("login", d2.Check().Fstat);
        Assert.Equal("toolbar", d2.Check().Why);
        var login = Fails(() => d2.Export(1, Day, fake.Out, CancellationToken.None));
        Assert.Equal(FstatCodes.Login, login.Code);
        Assert.Equal("attach-toolbar", login.Step);
        Assert.Empty(fake.Presses());
        Assert.DoesNotContain(fake.Lines(), l => l.StartsWith("text:", StringComparison.Ordinal));
    }

    [Fact(DisplayName = "AC-17011.3 화면 지문이 다름 → 아무것도 안 누르고 E-AUTO-UIS-SCREEN")]
    public void AC_17011_3_screen()
    {
        using var fake = new FakeFstatProcess("--screen=old");
        using var driver = new FstatDriver(Quiet());
        Assert.False(driver.Check().Screen);
        Assert.Equal("tree", driver.Check().Why);
        var screen = Fails(() => driver.Export(1, Day, fake.Out, CancellationToken.None));
        Assert.Equal(FstatCodes.Screen, screen.Code);
        Assert.Equal("attach-tree", screen.Step);
        Assert.Empty(fake.Presses());
    }

    [Fact(DisplayName = "AC-17011.4 보고서 1 ~ 6을 6절 차례로 받는다(일일수입통계이지 일별수입통계가 아님)")]
    public void AC_17011_4_exports_all_six()
    {
        using var fake = new FakeFstatProcess();
        using var driver = new FstatDriver(Quiet());
        var expected = new[]
        {
            (1, "일일수입통계", 1), (2, "기간별처방통계", 1), (3, "내원일별환자현황", 1),
            (4, "내원일별환자현황", 2), (5, "예약환자통계", 1), (6, "예약환자통계", 2),
        };
        foreach (var (no, name, grid) in expected)
        {
            var file = driver.Export(no, Day, fake.Out, CancellationToken.None);
            Assert.Equal(fake.Out, Path.GetDirectoryName(file));
            Assert.EndsWith(".xls", file);
            var text = Read(file);
            Assert.Contains("report=" + name + "\n", text);
            Assert.Contains("grid=" + grid + "\n", text);
            Assert.Contains("from=" + Day + "\n", text);
            Assert.Contains("to=" + Day + "\n", text);
        }
        Assert.DoesNotContain(fake.Lines(), l => l.Contains("일별수입통계") && !l.Contains("일일"));
        // 차례: 메뉴 → 나무 → 검색 → 엑셀 → 저장
        var first = fake.Lines().Where(l => l.StartsWith("press:") || l.StartsWith("tree:") || l.StartsWith("save:")).Take(5).ToArray();
        Assert.Equal(new[] { "press:toolBar1:수입통계", "tree:일일수입통계", "press:btnSearch", "press:btnExcel1", "save:1" }, first.Select(l => l.Split('|')[0]).ToArray());
    }

    [Fact(DisplayName = "AC-17011.4 메뉴 단추 글에 단축키 '(&P)'가 붙어도 같은 단추로 보고 받는다")]
    public void AC_17011_4_menu_accelerators()
    {
        using var fake = new FakeFstatProcess("--menu-keys");
        using var driver = new FstatDriver(Quiet());
        Assert.True(driver.Check().Screen);
        var file = driver.Export(1, Day, fake.Out, CancellationToken.None);
        Assert.Contains("report=일일수입통계\n", Read(file));
    }

    [Fact(DisplayName = "AC-17011.13 의사랑 백업 알림('정보')이 뜨면 아무것도 누르지 않고 사라질 때까지 기다린 뒤(한도 멈춤) 이어서 받는다")]
    public void AC_17011_13_backup_wait()
    {
        using var fake = new FakeFstatProcess("--backup-ms=5000");
        using var driver = new FstatDriver(Quiet(o => { o.ReportLimit = TimeSpan.FromSeconds(30); o.BackupPoll = TimeSpan.FromMilliseconds(500); }));
        var file = driver.Export(1, Day, fake.Out, CancellationToken.None);
        Assert.Contains("report=일일수입통계\n", Read(file));
        var lines = fake.Lines().ToList();
        Assert.Contains("backup-shown", lines);
        Assert.True(lines.IndexOf("backup-gone") < lines.IndexOf("press:btnSearch"), string.Join(",", lines));

        using var fake2 = new FakeFstatProcess("--backup-ms=20000");
        using var d2 = new FstatDriver(Quiet(o => { o.BackupWait = TimeSpan.FromSeconds(2); o.BackupPoll = TimeSpan.FromMilliseconds(500); }));
        Assert.Equal(FstatCodes.Backup, Fails(() => d2.Export(1, Day, fake2.Out, CancellationToken.None)).Code);
        Assert.DoesNotContain("press:btnSearch", fake2.Presses());
    }

    [Fact(DisplayName = "AC-17011.4 예약환자통계가 다른 꼴(cbxOI · cbxCli · pnlDate 없음, 날짜 칸 둘 나란히)이어도 5 · 6을 받는다")]
    public void AC_17011_4_rsv_bare_layout()
    {
        using var fake = new FakeFstatProcess("--rsv-bare");
        var steps = new System.Collections.Generic.List<string>();
        using var driver = new FstatDriver(Quiet(o => o.Stepped = steps.Add));
        foreach (var (no, grid) in new[] { (5, 1), (6, 2) })
        {
            var text = Read(driver.Export(no, Day, fake.Out, CancellationToken.None));
            Assert.Contains("report=예약환자통계\n", text);
            Assert.Contains("grid=" + grid + "\n", text);
            Assert.Contains("from=" + Day + "\n", text);
            Assert.Contains("to=" + Day + "\n", text);
        }
        Assert.Contains("cond-pickers", steps);
        Assert.Contains("cond-cli", steps);
    }

    [Fact(DisplayName = "AC-17011.5 정해 둔 이름만 누른다(환경설정 · 종료 · 다른 단추 없음)")]
    public void AC_17011_5_presses_only_named()
    {
        using var fake = new FakeFstatProcess();
        using var driver = new FstatDriver(Quiet());
        driver.Export(1, Day, fake.Out, CancellationToken.None);
        driver.Export(3, Day, fake.Out, CancellationToken.None);
        driver.Export(4, Day, fake.Out, CancellationToken.None);
        Assert.NotNull(driver.PickRow(4, 1, fake.Out, CancellationToken.None));
        var allowed = new[] { "press:toolBar1:수입통계", "press:toolBar1:진료통계", "press:toolBar1:인원통계", "press:btnSearch", "press:btnExcel1", "press:btnExcel2", "press:btnOK" };
        Assert.All(fake.Presses(), p => Assert.Contains(p, allowed));
        Assert.DoesNotContain(fake.Lines(), l => l.Contains("환경설정") || l.Contains("종료"));
    }

    [Fact(DisplayName = "AC-17011.6 저장 창이 아닌 새 창 → 그 창은 누르지 않고 E-AUTO-UIS-WINDOW")]
    public void AC_17011_6_unknown_window()
    {
        using var fake = new FakeFstatProcess("--after-excel=window");
        using var driver = new FstatDriver(Quiet());
        Assert.Equal(FstatCodes.Window, Fails(() => driver.Export(1, Day, fake.Out, CancellationToken.None)).Code);
        Thread.Sleep(300);
        Assert.Contains("#32770", fake.PopupClasses()); // 모르는 창은 그대로 떠 있다(누르지 않음)
        Assert.DoesNotContain(fake.Lines(), l => l.StartsWith("window-closed", StringComparison.Ordinal));
        Assert.Empty(Directory.GetFiles(fake.Out));
    }

    // 개인정보 사유 창(frmPrivacyMemo)은 의원 PC 12:19 사실이다(명세 고침 0450a346, AC-17011.11)
    [Fact(DisplayName = "AC-17011.11 아래쪽 표 엑셀 뒤 사유 창: 정한 글만 넣고 확인 → 저장 창. 다른 때 뜨면 취소하고 E-AUTO-UIS-WINDOW")]
    public void AC_17011_11_privacy_memo()
    {
        using (var fake = new FakeFstatProcess())
        {
            using var driver = new FstatDriver(Quiet());
            var file = driver.Export(4, Day, fake.Out, CancellationToken.None);
            Assert.Contains("grid=2\n", Read(file));
            Assert.Contains("privacy:ERP 마감일지 집계(자동, 읽은 뒤 바로 지움)", fake.Lines());
            Assert.Equal(1, fake.Lines().Count(l => l.StartsWith("privacy:", StringComparison.Ordinal)));
        }
        using (var fake = new FakeFstatProcess("--privacy-upper"))
        {
            using var driver = new FstatDriver(Quiet());
            Assert.Equal(FstatCodes.Window, Fails(() => driver.Export(3, Day, fake.Out, CancellationToken.None)).Code);
            Thread.Sleep(300);
            Assert.Contains("privacy-cancel", fake.Lines());
            Assert.DoesNotContain(fake.Lines(), l => l.StartsWith("privacy:", StringComparison.Ordinal));
            Assert.Empty(Directory.GetFiles(fake.Out));
        }
    }

    [Fact(DisplayName = "AC-17011.10 저장 뒤 덮어쓰기 물음이 뜨면 아니요를 누르고 E-AUTO-UIS-SAVE")]
    public void AC_17011_10_overwrite_confirm()
    {
        using var fake = new FakeFstatProcess("--after-excel=confirm");
        using var driver = new FstatDriver(Quiet());
        Assert.Equal(FstatCodes.Save, Fails(() => driver.Export(1, Day, fake.Out, CancellationToken.None)).Code);
        Thread.Sleep(300);
        Assert.Contains("confirm:No", fake.Lines());
    }

    [Fact(DisplayName = "AC-17011.7 날짜를 다시 읽은 값이 다름 → 검색하지 않고 E-AUTO-UIS-DATE-SET")]
    public void AC_17011_7_date_set()
    {
        using var fake = new FakeFstatProcess("--date-max=2026-01-31");
        using var driver = new FstatDriver(Quiet());
        var e = Fails(() => driver.Export(1, Day, fake.Out, CancellationToken.None));
        Assert.Equal(FstatCodes.DateSet, e.Code);
        Assert.Equal("cond-pickers", e.Step);
        Assert.DoesNotContain("press:btnSearch", fake.Presses());
    }

    [Fact(DisplayName = "AC-17011.8 멈추기: 다음 단추 전에 서고, 우리가 연 저장 창은 취소, 파일 없음")]
    public void AC_17011_8_cancel()
    {
        using var fake = new FakeFstatProcess();
        using var cts = new CancellationTokenSource();
        using var driver = new FstatDriver(Quiet(o => o.Stepped = step => { if (step == "save-name") cts.Cancel(); }));
        Assert.Equal(FstatCodes.Cancelled, Fails(() => driver.Export(1, Day, fake.Out, cts.Token)).Code);
        Thread.Sleep(500);
        Assert.Contains("dialog-cancel", fake.Lines());
        Assert.Empty(Directory.GetFiles(fake.Out));

        using var pre = new CancellationTokenSource();
        pre.Cancel();
        var before = fake.Presses().Length;
        Assert.Equal(FstatCodes.Cancelled, Fails(() => driver.Export(1, Day, fake.Out, pre.Token)).Code);
        Assert.Equal(before, fake.Presses().Length);
    }

    [Fact(DisplayName = "AC-17011.8 보고서 하나가 한도를 넘음 → E-AUTO-UIS-SLOW")]
    public void AC_17011_8_slow()
    {
        using var fake = new FakeFstatProcess("--search-ms=6000");
        using var driver = new FstatDriver(Quiet(o => o.ReportLimit = TimeSpan.FromSeconds(3)));
        Assert.Equal(FstatCodes.Slow, Fails(() => driver.Export(1, Day, fake.Out, CancellationToken.None)).Code);
        Assert.DoesNotContain("press:btnExcel1", fake.Presses());
    }

    [Fact(DisplayName = "AC-17011.9 일일수입통계는 btnExcel2를 절대 누르지 않고 줄 고르기 길도 없다")]
    public void AC_17011_9_income_never_lower()
    {
        using var fake = new FakeFstatProcess();
        using var driver = new FstatDriver(Quiet());
        driver.Export(1, Day, fake.Out, CancellationToken.None);
        Assert.Throws<ArgumentOutOfRangeException>(() => driver.PickRow(1, 0, fake.Out, CancellationToken.None));
        Assert.Throws<ArgumentOutOfRangeException>(() => driver.PickRow(3, 0, fake.Out, CancellationToken.None));
        Assert.Contains("press:btnExcel1", fake.Presses());
        Assert.DoesNotContain(fake.Lines(), l => l.Contains("btnExcel2") || l.StartsWith("click:", StringComparison.Ordinal));
    }

    [Fact(DisplayName = "AC-17011.10 저장 전 사람 입력 → 취소 · E-AUTO-UIS-SAVE, 파일이 안 생김 → E-AUTO-UIS-SAVE")]
    public void AC_17011_10_save_checks()
    {
        using (var fake = new FakeFstatProcess())
        {
            uint tick = 0;
            using var driver = new FstatDriver(Quiet(o =>
            {
                o.LastInputTick = () => tick;
                o.Stepped = step => { if (step == "save-name") tick = unchecked((uint)Environment.TickCount + 60_000u); };
            }));
            Assert.Equal(FstatCodes.Save, Fails(() => driver.Export(1, Day, fake.Out, CancellationToken.None)).Code);
            Thread.Sleep(500);
            Assert.Contains("dialog-cancel", fake.Lines());
            Assert.Empty(Directory.GetFiles(fake.Out));
        }
        using (var fake = new FakeFstatProcess("--after-excel=nofile"))
        {
            using var driver = new FstatDriver(Quiet(o => o.SaveWait = TimeSpan.FromSeconds(3)));
            Assert.Equal(FstatCodes.Save, Fails(() => driver.Export(1, Day, fake.Out, CancellationToken.None)).Code);
        }
    }

    [Fact(DisplayName = "AC-17022.2 위 표 줄을 한 번 클릭하면 아래 표가 그 줄로 바뀌어 다시 받는다")]
    public void AC_17022_2_pick_row()
    {
        using var fake = new FakeFstatProcess("--upper=가짜줄가|가짜줄나|가짜줄다");
        using var driver = new FstatDriver(Quiet());
        var first = driver.Export(4, Day, fake.Out, CancellationToken.None);
        Assert.Contains("row=가짜줄가\n", Read(first)); // 첫 위 줄이 저절로 골라짐
        var second = driver.PickRow(4, 1, fake.Out, CancellationToken.None);
        Assert.NotNull(second);
        Assert.Contains("row=가짜줄나\n", Read(second!));
        Assert.Contains("grid=2\n", Read(second!));
        var third = driver.PickRow(4, 2, fake.Out, CancellationToken.None);
        Assert.Contains("row=가짜줄다\n", Read(third!));
        Assert.Equal(new[] { "click:FGridOne:1", "click:FGridOne:2" }, fake.Lines().Where(l => l.StartsWith("click:")).ToArray());
    }

    [Fact(DisplayName = "AC-17022.5 클릭은 SendInput 한 번 · 두 번 누르기 없음 · 커서 되돌림 · inputAt, 조건이 안 맞으면 안 누름")]
    public void AC_17022_5_single_click_rules()
    {
        using var fake = new FakeFstatProcess("--upper=가짜줄가|가짜줄나|가짜줄다|가짜줄라|가짜줄마");
        long seen = 0;
        using var driver = new FstatDriver(Quiet());
        driver.InputSent += at => seen = at;
        driver.Export(6, Day, fake.Out, CancellationToken.None);
        Assert.Equal(0, driver.LastInputAt);
        GetCursorPos(out var before);
        for (var i = 0; i < 5; i++) Assert.NotNull(driver.PickRow(6, i, fake.Out, CancellationToken.None));
        GetCursorPos(out var after);
        Assert.Equal((before.X, before.Y), (after.X, after.Y));
        Assert.True(driver.LastInputAt > 0);
        Assert.Equal(driver.LastInputAt, seen);
        Assert.Equal(5, fake.Lines().Count(l => l.StartsWith("click:FGridOne:", StringComparison.Ordinal)));
        Assert.DoesNotContain(fake.Lines(), l => l.StartsWith("double:", StringComparison.Ordinal));

        // 사람이 쓰는 중(쉼 0초) → 기다림 한도 안에 조건이 안 맞아 클릭하지 않는다
        using var busy = new FstatDriver(Quiet(o => { o.IdleTime = () => TimeSpan.Zero; o.ClickWait = TimeSpan.FromSeconds(1); }));
        var clicks = fake.Lines().Count(l => l.StartsWith("click:", StringComparison.Ordinal));
        Assert.Null(busy.PickRow(6, 1, fake.Out, CancellationToken.None));
        Assert.Equal(clicks, fake.Lines().Count(l => l.StartsWith("click:", StringComparison.Ordinal)));
        Assert.Equal(0, busy.LastInputAt);
    }

    // ---- 마지막 독립 검토 고침(TASK-13, 2026-12-19 14:40) ----

    [Fact(DisplayName = "AC-17011.4 검색 조건 칸이 다른 값이면 목록을 펼치지 않고 '일' · '전체'로 맞춘 뒤 그 값으로 검색한다")]
    public void AC_17011_4_combos_set_without_dropdown()
    {
        using var fake = new FakeFstatProcess("--combos-off");
        using var driver = new FstatDriver(Quiet());
        var text = Read(driver.Export(1, Day, fake.Out, CancellationToken.None));
        Assert.Contains("report=일일수입통계\n", text);
        Assert.Contains("dura=일\n", text);
        Assert.Contains("oi=전체\n", text);
        Assert.Contains("cli=전체\n", text);
        var lines = fake.Lines();
        foreach (var picked in new[] { "combo:cbxDura:일", "combo:cbxOI:전체", "combo:cbxCli:전체" })
        {
            Assert.Contains(picked, lines);
            Assert.True(Array.IndexOf(lines, picked) < Array.IndexOf(lines, "press:btnSearch"), string.Join(",", lines));
        }
        Assert.DoesNotContain(lines, l => l.StartsWith("dropdown:", StringComparison.Ordinal));
    }

    [Fact(DisplayName = "AC-17011.5 답을 기다리는 창 말은 2초까지만: FStat이 답하지 않으면 일꾼이 멈추지 않고 E-AUTO-UIS-SLOW")]
    public void AC_17011_5_send_message_timeout()
    {
        using var fake = new FakeFstatProcess("--hang-ms=8000");
        var at = DateTime.MaxValue;
        using var driver = new FstatDriver(Quiet(o => o.Stepped = step => { if (step == "cond-pickers") at = DateTime.UtcNow; }));
        var e = Fails(() => driver.Export(1, "2026-12-17", fake.Out, CancellationToken.None));
        var took = DateTime.UtcNow - at;
        Assert.Equal(FstatCodes.Slow, e.Code);
        Assert.Equal("cond-pickers", e.Step);
        Assert.True(took < TimeSpan.FromSeconds(5), took.ToString());
        Assert.DoesNotContain("press:btnSearch", fake.Presses());
    }

    [Fact(DisplayName = "AC-17011.8 엑셀을 누른 뒤 멈추면 늦게 뜬 저장 창 · 사유 창을 3초 더 찾아 취소한다(파일 없음)")]
    public void AC_17011_8_late_dialogs_cancelled()
    {
        foreach (var (report, button, closed) in new[] { (1, "press:btnExcel1", "dialog-cancel"), (4, "press:btnExcel2", "privacy-cancel") })
        {
            using var fake = new FakeFstatProcess("--dialog-delay-ms=2000");
            using var cts = new CancellationTokenSource();
            using var driver = new FstatDriver(Quiet(o => o.Stepped = step => { if (step == "excel") cts.CancelAfter(500); }));
            Assert.Equal(FstatCodes.Cancelled, Fails(() => driver.Export(report, Day, fake.Out, cts.Token)).Code);
            Thread.Sleep(500);
            var lines = fake.Lines();
            Assert.Contains(button, lines);
            Assert.Contains(closed, lines);
            Assert.DoesNotContain(lines, l => l.StartsWith("save:", StringComparison.Ordinal) || l.StartsWith("privacy:", StringComparison.Ordinal));
            Assert.Empty(Directory.GetFiles(fake.Out));
        }
    }

    // 이 PC 윈도 11의 진짜 저장 창(.NET SaveFileDialog): 파일 이름 칸 Edit 1001 ⊂ ComboBox ⊂ FloatNotifySink ⊂ DirectUIHWND (ComboBoxEx32는 주소 줄 것).
    // 가짜의 --odd-dialog는 Edit 1001 ⊂ ComboBox ⊂ 저장 창(#32770) 바로 — 그 꼴이 아닌 저장 창이다
    [Fact(DisplayName = "AC-17011.10 다른 꼴 저장 창(파일 이름 칸이 ComboBox 안이지만 그 위가 저장 창 이름 칸 꼴이 아님)은 넣지 않고 취소 · E-AUTO-UIS-SAVE")]
    public void AC_17011_10_save_dialog_shape()
    {
        using var fake = new FakeFstatProcess("--odd-dialog");
        using var driver = new FstatDriver(Quiet());
        var e = Fails(() => driver.Export(1, Day, fake.Out, CancellationToken.None));
        Assert.Equal(FstatCodes.Save, e.Code);
        Assert.Equal("save-name", e.Step);
        Thread.Sleep(500);
        Assert.Contains("dialog-cancel", fake.Lines());
        Assert.DoesNotContain(fake.Lines(), l => l.StartsWith("save:", StringComparison.Ordinal));
        Assert.Empty(Directory.GetFiles(fake.Out));
    }

    [Fact(DisplayName = "AC-17011.8 모르는 창이 둘 떠 있으면 다음 단추(엑셀)를 누르지 않고 E-AUTO-UIS-WINDOW")]
    public void AC_17011_8_several_unknown_windows()
    {
        using var fake = new FakeFstatProcess("--strays=2");
        using var driver = new FstatDriver(Quiet());
        Assert.Equal(FstatCodes.Window, Fails(() => driver.Export(1, Day, fake.Out, CancellationToken.None)).Code);
        Thread.Sleep(300);
        var lines = fake.Lines();
        Assert.Contains("press:btnSearch", lines);
        Assert.Equal(2, lines.Count(l => l.StartsWith("stray-shown:", StringComparison.Ordinal)));
        Assert.DoesNotContain(lines, l => l.StartsWith("press:btnExcel", StringComparison.Ordinal) || l.StartsWith("stray-closed:", StringComparison.Ordinal));
        Assert.Empty(Directory.GetFiles(fake.Out));
    }

    [Fact(DisplayName = "AC-17011.4 어제 남은 같은 종류 보고서 창은 받지 않고, 처음 고르기 뒤 늦게 뜬 새 창을 기다려 받는다")]
    public void AC_17011_4_new_report_window_only()
    {
        using var fake = new FakeFstatProcess("--open-ms=6500");
        using var driver = new FstatDriver(Quiet());
        Assert.Contains("report=내원일별환자현황\n", Read(driver.Export(3, Day, fake.Out, CancellationToken.None)));
        var text = Read(driver.Export(1, Day, fake.Out, CancellationToken.None));
        Assert.Contains("report=일일수입통계\n", text);
        Assert.Contains("grid=1\n", text);
        Assert.Contains("from=" + Day + "\n", text);
    }

    [Fact(DisplayName = "AC-17011.8 UIA 예외(창이 막 닫힘 E_INVALIDARG · COM · 요소 없음 · 시간 초과)도 같은 멈추기를 지나 E-AUTO-UIS-SCREEN과 선 단계로 끝난다")]
    public void AC_17011_8_guard_uia_exceptions()
    {
        using var fake = new FakeFstatProcess();
        foreach (var (step, error) in new (string, Exception)[]
        {
            ("save-name", new ArgumentException("E_INVALIDARG")),
            ("cond-oi", new COMException("UIA", unchecked((int)0x80070057))),
            ("cond-dura", new FlaUI.Core.Exceptions.ElementNotAvailableException()),
            ("search", new TimeoutException()),
        })
        {
            using var driver = new FstatDriver(Quiet(o => o.Stepped = s => { if (s == step) throw error; }));
            var e = Fails(() => driver.Export(1, Day, fake.Out, CancellationToken.None));
            Assert.Equal(FstatCodes.Screen, e.Code);
            Assert.Equal(step, e.Step);
        }
        Thread.Sleep(500);
        Assert.Contains("dialog-cancel", fake.Lines());
        Assert.DoesNotContain(fake.Lines(), l => l.StartsWith("save:", StringComparison.Ordinal));
        Assert.Empty(Directory.GetFiles(fake.Out));
    }

    // 명세 고침 8: 빈 표(아래쪽)의 엑셀 단추는 꺼져 있을 수 있다 — 켜짐까지 세면 위쪽 표 보고서 1 · 3이 SCREEN으로 막혔다
    [Fact(DisplayName = "AC-17011.4 엑셀 단추는 보이는 것만 세어(켜짐은 안 셈) frmTwoGrid 2개 · frmThreeGrid 3개일 때만 고르고, 켜짐은 고른 단추만 5초 기다린다(꺼진 채면 누르지 않고 E-AUTO-UIS-SCREEN-EXCEL)")]
    public void AC_17011_4_excel_button_count()
    {
        using var fake = new FakeFstatProcess("--excel-off");
        var excelAt = DateTime.MaxValue;
        using var driver = new FstatDriver(Quiet(o => o.Stepped = step => { if (step == "excel") excelAt = DateTime.UtcNow; }));
        // 아래쪽 표 엑셀 단추가 꺼져 있어도(빈 표) 위쪽 표를 받는 1 · 3은 받는다
        var one = Read(driver.Export(1, Day, fake.Out, CancellationToken.None));
        Assert.Contains("report=일일수입통계\n", one);
        Assert.Contains("grid=1\n", one);
        var three = Read(driver.Export(3, Day, fake.Out, CancellationToken.None));
        Assert.Contains("report=내원일별환자현황\n", three);
        Assert.Contains("grid=1\n", three);
        // 고른 단추가 잠깐 꺼져 있으면 켜질 때까지 기다렸다 누른다
        using (var late = new FstatDriver(Quiet(o => o.Stepped = step => { if (step == "excel") fake.Hold("btnExcel1", 1500); })))
        {
            var text = Read(late.Export(3, Day, fake.Out, CancellationToken.None));
            Assert.Contains("grid=1\n", text);
            var lines = fake.Lines();
            var released = Array.IndexOf(lines, "release:btnExcel1");
            Assert.True(released >= 0 && released < Array.LastIndexOf(lines, "press:btnExcel1"), string.Join(",", lines));
            Assert.DoesNotContain("dropped:btnExcel1", lines);
        }
        // 고른 단추(아래쪽 표)가 5초 안에 켜지지 않으면 누르지 않는다
        var e = Fails(() => driver.Export(4, Day, fake.Out, CancellationToken.None));
        Assert.Equal(FstatCodes.Screen, e.Code);
        Assert.Equal("excel", e.Step);
        Assert.True(DateTime.UtcNow - excelAt >= TimeSpan.FromSeconds(4.5), "고른 단추가 켜지기를 5초 기다린다");
        Assert.DoesNotContain(fake.Lines(), l => l == "press:btnExcel2" || l == "dropped:btnExcel2");
        // 세 표 보고서(기간별처방통계)는 단추 셋이 다 켜져 있어 받는다
        Assert.Contains("report=기간별처방통계\n", Read(driver.Export(2, Day, fake.Out, CancellationToken.None)));
    }

    [Fact(DisplayName = "AC-17011.10 저장 뒤 뜬 #32770이 우리 저장 창 · FStat 주 창 것이 아니면 아니요를 누르지 않고 E-AUTO-UIS-WINDOW")]
    public void AC_17011_10_overwrite_owner()
    {
        using var fake = new FakeFstatProcess("--after-excel=confirm-stray");
        using var driver = new FstatDriver(Quiet());
        Assert.Equal(FstatCodes.Window, Fails(() => driver.Export(1, Day, fake.Out, CancellationToken.None)).Code);
        Thread.Sleep(300);
        Assert.DoesNotContain(fake.Lines(), l => l.StartsWith("confirm:", StringComparison.Ordinal));
        Assert.Contains("#32770", fake.PopupClasses()); // 그 창은 그대로 떠 있다(누르지 않음)
    }

    // 이 PC에서는 FStat을 앞으로 못 올려(앞 창이 비트) 옛 코드도 누르지 않는다 — 앞 창이 올라오는 PC에서 다시 보기를 증명한다
    [Fact(DisplayName = "AC-17022.5 줄 클릭은 누르기 바로 전 조건을 다시 본다: 기다리는 사이 사람이 만지면 누르지 않는다")]
    public void AC_17022_5_click_rechecks_before_send()
    {
        using var fake = new FakeFstatProcess("--upper=가짜줄가|가짜줄나|가짜줄다");
        using var driver = new FstatDriver(Quiet());
        driver.Export(4, Day, fake.Out, CancellationToken.None);
        var calls = 0;
        using var late = new FstatDriver(Quiet(o =>
        {
            o.IdleTime = () => Interlocked.Increment(ref calls) <= 2 ? TimeSpan.FromMinutes(5) : TimeSpan.Zero;
            o.ClickWait = TimeSpan.FromSeconds(2);
        }));
        Assert.Null(late.PickRow(4, 1, fake.Out, CancellationToken.None));
        Assert.DoesNotContain(fake.Lines(), l => l.StartsWith("click:", StringComparison.Ordinal));
        Assert.Equal(0, late.LastInputAt);
    }

    // 명세 고침 5(6aa48bfb): 의원 PC 12-19 15:00 "검색도 안 하고 끝났어" — 1.5초 지나면 넘어가던 검색 끝 판정
    [Fact(DisplayName = "AC-17011.4 검색한 표시(btnSearch 꺼짐 · frmSearch)를 10초 안에 못 보면 엑셀을 누르지 않고 E-AUTO-UIS-SCREEN(search)")]
    public void AC_17011_4_search_must_be_seen()
    {
        using (var fake = new FakeFstatProcess())
        {
            using var driver = new FstatDriver(Quiet());
            var file = driver.Export(1, Day, fake.Out, CancellationToken.None);
            Assert.Contains("from=" + Day + "\n", Read(file));
            Assert.Contains("press:btnSearch", fake.Presses());
            Assert.DoesNotContain("export:unsearched", fake.Lines());
        }
        using (var fake = new FakeFstatProcess("--search-ignored"))
        {
            using var driver = new FstatDriver(Quiet());
            var started = DateTime.UtcNow;
            var e = Fails(() => driver.Export(1, Day, fake.Out, CancellationToken.None));
            Assert.Equal(FstatCodes.Screen, e.Code);
            Assert.Equal("search", e.Step);
            Assert.True(DateTime.UtcNow - started < TimeSpan.FromSeconds(30), "10초 기다린 뒤 바로 멈춘다");
            Thread.Sleep(500);
            Assert.Contains("search-ignored", fake.Lines());
            Assert.DoesNotContain(fake.Lines(), l => l.StartsWith("press:btnExcel", StringComparison.Ordinal) || l == "export:unsearched");
            Assert.Empty(Directory.GetFiles(fake.Out));
        }
    }

    // 명세 고침 8: 0건 날 검색은 매우 짧다. 보는 틈(멈출 일 보기 수십 ms) 안에 끝나면 거짓 SCREEN-SEARCH → 기간 채우기에서 두 번이면 기간 전체가 섰다
    [Fact(DisplayName = "AC-17011.4 아주 짧은 검색(50ms · 5ms)도 검색한 표시를 놓치지 않고 받는다(누른 뒤 2초는 쉬지 않고 봄)")]
    public void AC_17011_4_short_search_seen()
    {
        foreach (var ms in new[] { 50, 5 })
        {
            using var fake = new FakeFstatProcess("--search-ms=" + ms);
            using var driver = new FstatDriver(Quiet());
            foreach (var report in new[] { 1, 3 })
            {
                var text = Read(driver.Export(report, Day, fake.Out, CancellationToken.None));
                Assert.Contains("from=" + Day + "\n", text);
                Assert.Contains("to=" + Day + "\n", text);
            }
            var lines = fake.Lines();
            Assert.Equal(2, lines.Count(l => l == "press:btnSearch"));
            Assert.Equal(2, lines.Count(l => l == "search-done"));
            Assert.DoesNotContain("export:unsearched", lines);
        }
    }

    // 명세 고침 8: 누르기 전부터 btnSearch가 꺼져 있으면 BM_CLICK은 버려지고, 그 바쁨을 '검색한 표시'로 치면 검색 안 된 표를 받는다
    [Fact(DisplayName = "AC-17011.4 누르기 전부터 바쁘면(btnSearch 꺼짐) 켜질 때까지 10초 기다린 뒤 누르고 그 바쁨은 검색한 표시로 치지 않는다 · 그래도 바쁘면 누르지 않고 E-AUTO-UIS-SCREEN-SEARCH")]
    public void AC_17011_4_search_busy_before_press()
    {
        using var fake = new FakeFstatProcess();
        using (var driver = new FstatDriver(Quiet(o => o.Stepped = step => { if (step == "search") fake.Hold("btnSearch", 500); })))
        {
            var text = Read(driver.Export(1, Day, fake.Out, CancellationToken.None));
            Assert.Contains("from=" + Day + "\n", text);
            var lines = fake.Lines();
            var held = Array.IndexOf(lines, "hold:btnSearch");
            var released = Array.IndexOf(lines, "release:btnSearch");
            var pressed = Array.IndexOf(lines, "press:btnSearch");
            Assert.True(held >= 0 && held < released && released < pressed, string.Join(",", lines));
            Assert.DoesNotContain("dropped:btnSearch", lines);
            Assert.DoesNotContain("export:unsearched", lines);
        }
        var heldAt = DateTime.MaxValue;
        using (var driver = new FstatDriver(Quiet(o => o.Stepped = step =>
        {
            if (step != "search") return;
            fake.Hold("btnSearch", 15000);
            heldAt = DateTime.UtcNow;
        })))
        {
            var e = Fails(() => driver.Export(3, Day, fake.Out, CancellationToken.None));
            var waited = DateTime.UtcNow - heldAt;
            Assert.Equal(FstatCodes.Screen, e.Code);
            Assert.Equal("search", e.Step);
            Assert.True(waited >= TimeSpan.FromSeconds(9.5) && waited < TimeSpan.FromSeconds(14), "10초 기다린 뒤 누르지 않고 멈춘다: " + waited);
            var lines = fake.Lines();
            Assert.Equal(1, lines.Count(l => l == "press:btnSearch")); // 처음 보고서 것만
            Assert.Equal(1, lines.Count(l => l.StartsWith("press:btnExcel", StringComparison.Ordinal)));
            Assert.DoesNotContain("dropped:btnSearch", lines);
            Assert.DoesNotContain("export:unsearched", lines);
            Assert.Single(Directory.GetFiles(fake.Out));
        }
    }

    // 명세 고침 5: 오늘이 아닌 날은 날짜 칸 키 말이 의원에서 확인된 적 없음 → 안 되면 검색 줄 btnAgo · btnNext로(cbxDura '일'일 때만)
    [Fact(DisplayName = "AC-17011.7 날짜 칸이 키 말을 안 받으면 btnAgo를 한 번씩 눌러 두 칸을 그날로 맞추고 그 날로 검색한다")]
    public void AC_17011_7_date_buttons()
    {
        using var fake = new FakeFstatProcess("--dtp-keys-dead", "--date-max=2026-12-19");
        using var driver = new FstatDriver(Quiet());
        var file = driver.Export(1, Day, fake.Out, CancellationToken.None);
        Assert.Contains("from=" + Day + "\n", Read(file));
        Assert.Contains("to=" + Day + "\n", Read(file));
        Assert.Equal(1, fake.Presses().Count(p => p == "press:btnAgo"));
        Assert.DoesNotContain("press:btnNext", fake.Presses());
        var three = driver.Export(3, "2026-12-15", fake.Out, CancellationToken.None);
        Assert.Contains("from=2026-12-15\n", Read(three));
        Assert.Contains("to=2026-12-15\n", Read(three));
        Assert.Equal(1 + 4, fake.Presses().Count(p => p == "press:btnAgo"));
        var lines = fake.Lines();
        Assert.True(Array.IndexOf(lines, "press:btnAgo") < Array.IndexOf(lines, "press:btnSearch"));
    }

    [Fact(DisplayName = "AC-17011.7 날짜 단추: 31번 넘게 눌러야 하거나 두 칸이 함께 움직이지 않으면 그 자리에서 서고 E-AUTO-UIS-DATE-SET")]
    public void AC_17011_7_date_buttons_stop()
    {
        using (var fake = new FakeFstatProcess("--dtp-keys-dead", "--date-max=2026-12-19"))
        {
            using var driver = new FstatDriver(Quiet());
            var e = Fails(() => driver.Export(1, "2026-11-09", fake.Out, CancellationToken.None)); // 40일 앞
            Assert.Equal(FstatCodes.DateSet, e.Code);
            Assert.Equal("cond-pickers", e.Step);
            Assert.True(fake.Presses().Count(p => p == "press:btnAgo") <= 31);
            Assert.DoesNotContain("press:btnSearch", fake.Presses());
            Assert.Empty(Directory.GetFiles(fake.Out));
        }
        using (var fake = new FakeFstatProcess("--dtp-keys-dead", "--date-max=2026-12-19", "--date-buttons=split"))
        {
            using var driver = new FstatDriver(Quiet());
            var e = Fails(() => driver.Export(1, "2026-12-16", fake.Out, CancellationToken.None));
            Assert.Equal(FstatCodes.DateSet, e.Code);
            Assert.Equal("cond-pickers", e.Step);
            Assert.Equal(1, fake.Presses().Count(p => p == "press:btnAgo")); // 첫 누름에 두 칸이 갈라졌으면 더 누르지 않는다
            Assert.DoesNotContain("press:btnSearch", fake.Presses());
            Assert.Empty(Directory.GetFiles(fake.Out));
        }
    }

    // ---- TASK-15: 의원 PC 2026-12-21 점검(날짜 칸 UIA Value 없음 · 작게 내려간 창) + 저장 단계 ----

    [Fact(DisplayName = "AC-17011.7 날짜 칸에 UIA Value 패턴이 없어도(의원 PC 12-21) 창 글로 읽어 지난 날 · 오늘 모두 맞추고 받는다")]
    public void AC_17011_7_pickers_without_value_pattern()
    {
        using var fake = new FakeFstatProcess("--dtp-no-value");
        using var driver = new FstatDriver(Quiet());
        foreach (var (report, day) in new[] { (1, Day), (2, Day), (3, Day), (1, DateTime.Today.ToString("yyyy-MM-dd")) })
        {
            var text = Read(driver.Export(report, day, fake.Out, CancellationToken.None));
            Assert.Contains("from=" + day + "\n", text);
            Assert.Contains("to=" + day + "\n", text);
        }
        Assert.DoesNotContain("press:btnAgo", fake.Presses());
    }

    [Fact(DisplayName = "AC-17011.7 UIA Value가 없고 키 말도 안 받으면 날짜 단추로 맞추고, 못 맞추면 검색하지 않고 E-AUTO-UIS-DATE-SET")]
    public void AC_17011_7_no_value_buttons_and_readback()
    {
        using (var fake = new FakeFstatProcess("--dtp-no-value", "--dtp-keys-dead", "--date-max=2026-12-19"))
        {
            using var driver = new FstatDriver(Quiet());
            Assert.Contains("to=2026-12-17\n", Read(driver.Export(1, "2026-12-17", fake.Out, CancellationToken.None)));
            Assert.Equal(2, fake.Presses().Count(p => p == "press:btnAgo"));
        }
        using (var fake = new FakeFstatProcess("--dtp-no-value", "--date-max=2026-01-31"))
        {
            using var driver = new FstatDriver(Quiet());
            var e = Fails(() => driver.Export(1, Day, fake.Out, CancellationToken.None));
            Assert.Equal(FstatCodes.DateSet, e.Code);
            Assert.DoesNotContain("press:btnSearch", fake.Presses());
        }
    }

    [Fact(DisplayName = "AC-17011.15 주 창이 작게 내려가 있으면 한 번 되살린 뒤 받는다. check는 되살리지 않는다")]
    public void AC_17011_15_minimized_window_is_restored_first()
    {
        using var fake = new FakeFstatProcess("--minimized");
        using var driver = new FstatDriver(Quiet());
        driver.Check();
        Assert.True(fake.Minimized);
        Assert.Contains("from=" + Day + "\n", Read(driver.Export(1, Day, fake.Out, CancellationToken.None)));
        Assert.False(fake.Minimized);
    }

    [Fact(DisplayName = "AC-17011.15 작게 내려간 창을 되살려도 로그인 창이면 E-AUTO-UIS-LOGIN")]
    public void AC_17011_15_minimized_login_window_is_still_login()
    {
        using var fake = new FakeFstatProcess("--minimized", "--login");
        using var driver = new FstatDriver(Quiet());
        var e = Fails(() => driver.Export(1, Day, fake.Out, CancellationToken.None));
        Assert.Equal(FstatCodes.Login, e.Code);
        Assert.Equal("attach-toolbar", e.Step);
        Assert.Empty(fake.Presses());
    }

    [Fact(DisplayName = "AC-17011.16 저장하지 못한 단계를 가른다: 저장 창 안 뜸 save-open · 이름 못 넣음 save-name · 파일 안 생김 save-press")]
    public void AC_17011_16_save_steps()
    {
        using (var fake = new FakeFstatProcess("--after-excel=nothing"))
        {
            using var driver = new FstatDriver(Quiet(o => o.SaveWait = TimeSpan.FromSeconds(3)));
            var e = Fails(() => driver.Export(1, Day, fake.Out, CancellationToken.None));
            Assert.Equal(FstatCodes.Save, e.Code);
            Assert.Equal("save-open", e.Step);
            Assert.Contains("excel-nothing", fake.Lines());
        }
        using (var fake = new FakeFstatProcess("--odd-dialog"))
        {
            using var driver = new FstatDriver(Quiet());
            var e = Fails(() => driver.Export(1, Day, fake.Out, CancellationToken.None));
            Assert.Equal(FstatCodes.Save, e.Code);
            Assert.Equal("save-name", e.Step);
        }
        using (var fake = new FakeFstatProcess("--after-excel=nofile"))
        {
            using var driver = new FstatDriver(Quiet(o => o.SaveWait = TimeSpan.FromSeconds(10)));
            var e = Fails(() => driver.Export(1, Day, fake.Out, CancellationToken.None));
            Assert.Equal(FstatCodes.Save, e.Code);
            Assert.Equal("save-press", e.Step);
        }
    }

    [Fact(DisplayName = "AC-17011.18 저장한 엑셀을 다른 프로그램(한셀)이 열어 잡고 있어도 크기가 그대로면 받는다")]
    public void AC_17011_18_saved_file_held_by_another_program()
    {
        using var fake = new FakeFstatProcess("--hold-file-ms=60000");
        using var driver = new FstatDriver(Quiet());
        var file = driver.Export(1, Day, fake.Out, CancellationToken.None);
        Assert.Contains("file-held", fake.Lines());
        Assert.DoesNotContain("file-released", fake.Lines());
        using var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        using var reader = new StreamReader(stream);
        Assert.Contains("from=" + Day + "\n", reader.ReadToEnd());
    }

    [StructLayout(LayoutKind.Sequential)] private struct POINT { public int X; public int Y; }
    [DllImport("user32.dll")] private static extern bool GetCursorPos(out POINT p);
}
