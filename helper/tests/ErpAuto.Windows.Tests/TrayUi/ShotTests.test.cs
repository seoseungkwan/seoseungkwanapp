using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Windows.Forms;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Ui;
using Xunit;

namespace ErpAuto.Windows.Tests.TrayUi;

/// <summary>
/// 화면 사진(design.md 11절): 시안 상태 아홉을 지어낸 TrayState로 그려 PNG로 쓴다. 환경 변수 ERP_AUTO_SHOTS=&lt;폴더&gt;가 있을 때만.
/// 우리 창만 Control.DrawToBitmap으로 그린다(화면 찍기 API 아님)
/// </summary>
public class ShotTests
{
    private static void Save(Control c, string dir, string name)
    {
        c.CreateControl();
        using var bmp = new Bitmap(c.Width, c.Height);
        c.DrawToBitmap(bmp, new Rectangle(0, 0, c.Width, c.Height));
        bmp.Save(Path.Combine(dir, name + ".png"), ImageFormat.Png);
    }

    [Fact]
    public void AC_17014_6_화면_사진_아홉()
    {
        var dir = Environment.GetEnvironmentVariable("ERP_AUTO_SHOTS");
        if (string.IsNullOrEmpty(dir)) return;
        Directory.CreateDirectory(dir);
        TrayUiTests.Sta(() =>
        {
            var tabs = new[] { "auto", "codes", "erp", "log" };
            for (var i = 0; i < tabs.Length; i++)
            {
                using var f = new SettingsForm();
                var st = TrayUiTests.Sample();
                st.Log = ShotLog();
                f.Render(st);
                f.SelectTab(i);
                f.Show();
                Save(f, dir!, (i + 1) + "-" + tabs[i]);
                f.Hide();
            }
            using (var p = new CodePickerForm("씨암", true, TrayUiTests.Sample().Codes, new[] { "CA001", "CA002" }))
            {
                p.Search("씨암");
                p.Show();
                Save(p, dir!, "3b-pick");
                p.Hide();
            }
            var states = new (string Name, Action<TrayState> Set)[]
            {
                ("6-wait", s => { s.Phase = TrayPhase.Waiting; s.Wait = new WaitView { Day = "2026-12-19" }; }),
                ("7-running", s => { s.Phase = TrayPhase.Running; s.Run = new RunView { Day = "2026-12-19", ReportsDone = 3, MinutesLeft = 3 }; }),
                ("8-done", s => { s.Phase = TrayPhase.Done; s.Done = new DoneView { Day = "2026-12-19", Cells = 46, ManualCells = 3 }; }),
                ("9-fail", s => { s.Phase = TrayPhase.Failed; s.Fail = new FailView { Day = "2026-12-19", Code = AutoErrors.UisLogin, RetryAt = new DateTimeOffset(2026, 12, 19, 19, 45, 0, TimeSpan.FromHours(9)), Left = 2 }; }),
            };
            foreach (var (name, set) in states)
            {
                using var t = new ToastForm();
                var st = TrayUiTests.Sample();
                set(st);
                t.Render(st);
                t.Show();
                Save(t, dir!, name);
                t.Hide();
            }
        });
    }

    private static LogLine[] ShotLog()
    {
        var at = TrayUiTests.At;
        LogLine L(int run, string day, DateTimeOffset when, string status, RunHow how, int tries = 1, int waited = 0, int cells = 46) =>
            new() { Run = run, Day = day, At = when, Step = LogStep.Done, Status = status, How = how, Try = tries, Cells = cells, WaitedMinutes = waited, Files = 6, NotPut = 3 };
        return new[]
        {
            L(1, "2026-12-13", at.AddDays(-6).AddHours(-5).AddMinutes(-28), "done", RunHow.Now, cells: 44),
            L(2, "2026-12-15", at.AddDays(-4).AddMinutes(28), AutoErrors.UisLogin, RunHow.Auto, tries: 3),
            L(3, "2026-12-16", at.AddDays(-2).AddHours(-10).AddMinutes(-41), "done", RunHow.Missed),
            L(4, "2026-12-17", at.AddDays(-2).AddMinutes(-3), AutoErrors.ErpStopped, RunHow.Auto),
            L(5, "2026-12-17", at.AddDays(-2).AddMinutes(7), "done", RunHow.Auto, tries: 2),
            L(6, "2026-12-18", at.AddDays(-1).AddMinutes(10), "done", RunHow.Auto, waited: 13),
            L(7, "2026-12-19", at, "done", RunHow.Auto),
        };
    }
}
