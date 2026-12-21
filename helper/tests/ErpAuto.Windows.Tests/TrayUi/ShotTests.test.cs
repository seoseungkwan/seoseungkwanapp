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
    internal static void Save(Control c, string dir, string name)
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
                ("7-running-rx", s => { s.Phase = TrayPhase.Running; s.Run = new RunView { Day = "2026-12-19", ReportsDone = 1, ByPerson = true, Rx = new RxStep(12, 15, 0, 0) }; }),
                ("8-done", s => { s.Phase = TrayPhase.Done; s.Done = new DoneView { Day = "2026-12-19", Cells = 46, ManualCells = 1 }; }),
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

    /// <summary>같이 있으면 세지 않을 처방 시안(codes-rules.html ② ③) 셋</summary>
    [Fact]
    public void AC_17024_1_규칙_화면_사진_셋()
    {
        var dir = Environment.GetEnvironmentVariable("ERP_AUTO_SHOTS");
        if (string.IsNullOrEmpty(dir)) return;
        Directory.CreateDirectory(dir);
        var codes = "{\"v\":1,\"counts\":{\"carm\":[\"LA272\",\"LA274\",\"CA001\"],\"sono\":[\"SN010\",\"SN011\"],\"manual\":[\"DS30\",\"DS50\"]},"
            + "\"sales\":{\"carm\":[\"LA272\",\"LA274\"],\"sono\":[\"SN010\"],\"manual\":[\"DS30\",\"DS50\"]},"
            + "\"excludes\":{\"carm\":[{\"code\":\"LA272\",\"with\":[\"LA274\"],\"all\":false}],\"sono\":[{\"code\":\"SN010\",\"with\":[\"SN011\",\"CA001\"],\"all\":false}]}}";
        var many = codes.Replace("\"excludes\":{\"carm\":[", "\"excludes\":{\"carm\":["
            + "{\"code\":\"CA001\",\"with\":[\"CRYO*ESWT1000ABCDEF\",\"CRYO*ESWT2000ABCDEF\",\"CRYO*ESWT3000ABCDEF\",\"CRYO*ESWT4000ABCDEF\",\"CRYO*ESWT5000ABCDEF\"],\"all\":true},");
        TrayUiTests.Sta(() =>
        {
            foreach (var (name, json) in new[] { ("r1-rules", codes), ("r2-rules-long", many) })
            {
                using var f = new SettingsForm();
                var st = TrayUiTests.Sample();
                st.Settings.CodesJson = json;
                f.Render(st);
                f.SelectTab(1);
                f.Show();
                Save(f, dir!, name);
                f.Hide();
            }
            var row = Texts.Sections[0].Rows[0];
            foreach (var (name, with) in new[] { ("r3-rule", new[] { "LA274", "CA001" }), ("r4-rule-long", new[] { "CRYO*ESWT1000ABCDEF", "CRYO*ESWT2000ABCDEF", "CRYO*ESWT3000ABCDEF" }) })
            {
                using var d = new RuleForm(row, new[] { "LA272", "LA274" }, new[] { new CodeRow { Code = "LA272", Name = "예시 이름" } });
                d.PickOwn(0);
                d.PickWith(with);
                d.Show();
                Save(d, dir!, name);
                d.Hide();
            }
        });
    }

    /// <summary>코드 전부 가져오기 시안(codes-all.html) 여섯</summary>
    [Fact]
    public void AC_17015_1_코드_전부_가져오기_화면_사진_여섯()
    {
        var dir = Environment.GetEnvironmentVariable("ERP_AUTO_SHOTS");
        if (string.IsNullOrEmpty(dir)) return;
        Directory.CreateDirectory(dir);
        TrayUiTests.Sta(() =>
        {
            var lost = new[] { new DaySpan("2026-03-23", "2026-06-21"), new DaySpan("2025-12-21", "2026-03-22") };
            var states = new (string Name, Action<TrayState> Set)[]
            {
                ("c1-help", s => { }),
                ("c2-year", s => s.CodesRun = new CodesRunView { StartedAt = TrayUiTests.At.AddMinutes(-2), Total = 1 }),
                ("c3-quarter", s => s.CodesRun = new CodesRunView { StartedAt = TrayUiTests.At.AddMinutes(-6), Done = 1, Total = 4 }),
                ("c4-done", s => { s.CodesDays = 365; s.CodesNote = new CodesNote { Count = 1284, Added = 872 }; }),
                ("c5-part", s => s.CodesNote = new CodesNote { Kind = CodesNoteKind.Part, Count = 1107, Added = 700, Missing = lost, Code = AutoErrors.UisSlow }),
                ("c6-notrx", s => s.CodesNote = new CodesNote { Kind = CodesNoteKind.NotRx }),
            };
            foreach (var (name, set) in states)
            {
                using var f = new SettingsForm { Clock = () => TrayUiTests.At };
                var st = TrayUiTests.Sample();
                set(st);
                f.Render(st);
                f.SelectTab(1);
                f.Show();
                Save(f, dir!, name);
                f.Hide();
            }
        });
    }

    /// <summary>기간 채우기 시안(range.html) 넷: range · rangerun · rangedone · rangelog</summary>
    [Fact]
    public void AC_17023_1_기간_채우기_화면_사진_넷()
    {
        var dir = Environment.GetEnvironmentVariable("ERP_AUTO_SHOTS");
        if (string.IsNullOrEmpty(dir)) return;
        Directory.CreateDirectory(dir);
        TrayUiTests.Sta(() =>
        {
            using (var f = new SettingsForm { Clock = () => TrayUiTests.At })
            {
                var st = TrayUiTests.Sample();
                st.Log = RangeLog();
                f.Render(st);
                f.Show();
                f.PickRange(true);
                Save(f, dir!, "r1-range");
                f.SelectTab(3);
                Save(f, dir!, "r4-rangelog");
                f.Hide();
            }
            var fails = new[]
            {
                new RangeFail { Day = "2026-12-05", Code = "E-AUTO-UIS-SCREEN-COND-DATE" },
                new RangeFail { Day = "2026-12-07", Code = AutoErrors.ErpTodayOnly },
            };
            var states = new (string Name, Action<TrayState> Set)[]
            {
                ("r2-rangerun", s =>
                {
                    s.Phase = TrayPhase.Running;
                    s.Run = new RunView { Day = "2026-12-06", ReportsDone = 3, ByPerson = true, How = RunHow.Range };
                    s.Range = new RangeView { Start = "2026-12-01", End = "2026-12-18", K = 6, N = 18, Filled = 4, Failed = new[] { fails[0] } };
                }),
                ("r3-rangedone", s =>
                {
                    s.Phase = TrayPhase.RangeDone;
                    s.Range = new RangeView { Start = "2026-12-01", End = "2026-12-18", K = 18, N = 18, Filled = 16, Failed = fails, Finished = true };
                }),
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

    private static LogLine[] RangeLog()
    {
        var at = new DateTimeOffset(2026, 12, 19, 15, 2, 0, TimeSpan.FromHours(9));
        LogLine L(string day, int k, int minutes, string status, int cells = 46, int notPut = 1) =>
            new() { Run = 8, Day = day, At = at.AddMinutes(minutes), Step = LogStep.Done, Status = status, How = RunHow.Range, RangeK = k, RangeN = 18, Try = 1, Cells = cells, Files = 6, NotPut = notPut };
        return new[]
        {
            L("2026-12-01", 1, 0, "done"),
            L("2026-12-05", 5, 17, "E-AUTO-UIS-SCREEN-COND-DATE", cells: 0),
            L("2026-12-07", 7, 25, AutoErrors.ErpTodayOnly, cells: 0),
            L("2026-12-16", 16, 62, "done", cells: 45, notPut: 4),
            L("2026-12-17", 17, 66, "done"),
            L("2026-12-18", 18, 70, "done"),
        };
    }

    private static LogLine[] ShotLog()
    {
        var at = TrayUiTests.At;
        LogLine L(int run, string day, DateTimeOffset when, string status, RunHow how, int tries = 1, int waited = 0, int cells = 46) =>
            new() { Run = run, Day = day, At = when, Step = LogStep.Done, Status = status, How = how, Try = tries, Cells = cells, WaitedMinutes = waited, Files = 6, NotPut = 1 };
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
