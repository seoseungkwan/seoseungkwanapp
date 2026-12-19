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

    [StructLayout(LayoutKind.Sequential)] private struct POINT { public int X; public int Y; }
    [DllImport("user32.dll")] private static extern bool GetCursorPos(out POINT p);
}
