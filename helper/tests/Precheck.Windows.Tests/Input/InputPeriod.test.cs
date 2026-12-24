using System;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using Precheck.Core.Input;
using Precheck.Core.Registration;
using Precheck.Windows;
using Xunit;

namespace Precheck.Windows.Tests.Input;

/// <summary>
/// 내원내역 날짜 저절로 맞추기(input-period AC-19101.6)를 진짜 윈도우 날짜 칸(WinForms DateTimePicker)이 든 가짜 비트로 본다.
/// GitHub 컴퓨터에서만 돈다. 실제 비트의 날짜 칸이 같은 모양인지는 의원 PC에서만 안다.
/// </summary>
[Collection("fake-bit")]
public class InputPeriodTests
{
    private const int SW_MINIMIZE = 6;

    private delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumProc callback, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "GetWindowTextW")]
    private static extern int GetWindowText(IntPtr hwnd, System.Text.StringBuilder text, int max);

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr hwnd, int command);

    private static readonly Func<bool> Go = () => false;

    private static string PeriodOf(UChartAutomation ui)
    {
        var filter = ui.ReadListFilter();
        return filter.From + "~" + filter.To;
    }

    /// <summary>가짜 비트가 ValueChanged로 알아차린 기간.</summary>
    private static string SeenBy(FakeBit bit) => File.ReadAllText(bit.Record + ".period");

    [Fact(DisplayName = "AC-19101.6 진짜 윈도우 날짜 칸 둘이 바라는 기간이 되고 프로그램도 바뀐 것을 안다(해 · 달을 넘기는 것, 잇달아 여러 번)")]
    public void SetsRealPickers()
    {
        using var bit = FakeBit.Start("dates", from: "2026-12-23", to: "2026-12-23");
        using var ui = new UChartAutomation(bit.Root);
        Assert.Empty(bit.WaitForWindows(ui).Problems);
        foreach (var (first, last) in new[]
        {
            ("2026-12-21", "2026-12-22"),
            ("2026-12-28", "2026-12-28"),
            ("2027-01-04", "2027-01-05"),
            ("2026-12-29", "2027-01-02"),
            ("2026-10-30", "2026-10-30"),
            ("2026-11-02", "2026-11-03"),
            ("2026-02-28", "2026-02-28"),
            ("2026-10-31", "2026-10-31"),
            ("2028-02-29", "2028-03-31"),
            ("2027-01-31", "2027-01-31"),
            ("2027-02-27", "2027-02-28"),
            ("2026-12-01", "2026-12-23"),
        })
        {
            Assert.Null(ui.SetListPeriod(first, last, Go));
            Assert.Equal(first + "~" + last, PeriodOf(ui));
            Assert.Equal(first + "~" + last, SeenBy(bit));
        }
    }

    [Theory(DisplayName = "AC-19101.5 AC-19101.6 막 띄운 진짜 날짜 칸에서 시작이 끝보다 늦어지지 않는다(잇달아 맞춰도)")]
    [InlineData("2026-12-23")]
    [InlineData("2026-12-31")]
    public void RealPickersDoNotCross(string today)
    {
        using var bit = FakeBit.Start("dates", from: today, to: today);
        using var ui = new UChartAutomation(bit.Root);
        Assert.Empty(bit.WaitForWindows(ui).Problems);
        foreach (var (first, last) in new[] { ("2026-12-21", "2026-12-22"), ("2026-12-15", "2026-12-16"), ("2026-12-28", "2026-12-28"), ("2027-01-04", "2027-01-05"), ("2026-12-29", "2027-01-02") })
        {
            Assert.Null(ui.SetListPeriod(first, last, Go));
            Assert.False(File.Exists(bit.Record + ".crossed"), first + "~" + last);
        }
    }

    [Fact(DisplayName = "AC-19101.4 AC-19101.6 앞날을 못 넣는 진짜 날짜 칸에서도 해를 넘겨 맞춘다")]
    public void SetsWithMaxDate()
    {
        using var bit = FakeBit.Start("dates-max", from: "2026-12-29", to: "2026-12-29");
        using var ui = new UChartAutomation(bit.Root);
        Assert.Empty(bit.WaitForWindows(ui).Problems);
        Assert.Null(ui.SetListPeriod("2027-01-01", "2027-01-02", Go));
        Assert.Equal("2027-01-01~2027-01-02", PeriodOf(ui));
        Assert.Equal("2027-01-01~2027-01-02", SeenBy(bit));
        Assert.NotNull(ui.SetListPeriod("2027-01-05", "2027-01-06", Go));
    }

    [Fact(DisplayName = "AC-19101.6 맞추는 중에 비트가 다른 창을 띄우면 그 창을 누르지 않고 까닭을 돌려준다")]
    public void OtherWindowStops()
    {
        using var bit = FakeBit.Start("dates-alert", from: "2026-12-23", to: "2026-12-23");
        using var ui = new UChartAutomation(bit.Root);
        Assert.Empty(bit.WaitForWindows(ui).Problems);
        Assert.Contains("다른 창", ui.SetListPeriod("2026-12-21", "2026-12-22", Go), StringComparison.Ordinal);
        Assert.True(File.Exists(bit.Record + ".alert"));
        Assert.False(File.Exists(bit.Record + ".alert-closed"));
        // 그 창이 떠 있는 동안은 다시 불러도 키를 하나도 보내지 않는다
        var seen = SeenBy(bit);
        Assert.Contains("다른 창", ui.SetListPeriod("2026-12-21", "2026-12-22", Go), StringComparison.Ordinal);
        Assert.Equal(seen, SeenBy(bit));
    }

    [Theory(DisplayName = "AC-19101.6 날짜 칸이 없거나 여럿이거나 잠겨 있으면 건드리지 않고 까닭을 돌려준다")]
    [InlineData("dates-none", "찾지 못했습니다")]
    [InlineData("dates-two", "찾지 못했습니다")]
    [InlineData("dates-off", "잠겨 있습니다")]
    public void UnusablePickersAreLeftAlone(string mode, string reason)
    {
        using var bit = FakeBit.Start(mode, from: "2026-12-23", to: "2026-12-23");
        using var ui = new UChartAutomation(bit.Root);
        Assert.Empty(bit.WaitForWindows(ui).Problems);
        Assert.Contains(reason, ui.SetListPeriod("2026-12-21", "2026-12-22", Go), StringComparison.Ordinal);
        Assert.False(File.Exists(bit.Record + ".period"));
    }

    [Fact(DisplayName = "AC-19101.6 맞추는 중에 날짜 칸이 잠기면 더 보내지 않는다")]
    public void LockedWhileSetting()
    {
        using var bit = FakeBit.Start("dates-lock", from: "2026-12-23", to: "2026-12-23");
        using var ui = new UChartAutomation(bit.Root);
        Assert.Empty(bit.WaitForWindows(ui).Problems);
        Assert.Contains("잠겨 있습니다", ui.SetListPeriod("2026-12-21", "2026-12-22", Go), StringComparison.Ordinal);
        Assert.Equal("2026-12-21~2026-12-23", SeenBy(bit));
    }

    [Fact(DisplayName = "AC-19101.6 [검색]을 누른 뒤 목록 제목이 20초 동안 멎지 않으면 넣기를 시작하지 않는다(bit-open AC-19602.2)")]
    public void BusyListStops()
    {
        using var bit = FakeBit.Start("dates-busy", from: "2026-12-23", to: "2026-12-23");
        using var ui = new UChartAutomation(bit.Root);
        Assert.Empty(bit.WaitForWindows(ui).Problems);
        Assert.Contains("아직 읽고 있습니다", ui.SetListPeriod("2026-12-21", "2026-12-22", Go), StringComparison.Ordinal);
    }

    [Fact(DisplayName = "AC-19101.7 [멈추기]를 누르면 다음 키를 보내지 않는다")]
    public void StopSendsNoMore()
    {
        using var bit = FakeBit.Start("dates", from: "2026-12-23", to: "2026-12-23");
        using var ui = new UChartAutomation(bit.Root);
        Assert.Empty(bit.WaitForWindows(ui).Problems);
        Assert.NotNull(ui.SetListPeriod("2026-12-21", "2026-12-22", () => true));
        Assert.False(File.Exists(bit.Record + ".period"));
        Assert.NotNull(ui.SetListPeriod("2026-12-21", "2026-12-22", () => File.Exists(bit.Record + ".period")));
        Assert.Equal("2026-12-22~2026-12-23", SeenBy(bit));
    }

    [Fact(DisplayName = "AC-19101.6 날짜 칸이 윈도우 날짜 칸이 아니면 건드리지 않고 까닭을 돌려준다")]
    public void OtherKindIsLeftAlone()
    {
        using var bit = FakeBit.Start(from: "2026-10-27", to: "2026-10-29");
        using var ui = new UChartAutomation(bit.Root);
        Assert.Empty(bit.WaitForWindows(ui).Problems);
        Assert.Contains("아는 모양이 아닙니다", ui.SetListPeriod("2026-10-20", "2026-10-21", Go), StringComparison.Ordinal);
        Assert.Equal("2026-10-27~2026-10-29", PeriodOf(ui));
    }

    [Fact(DisplayName = "AC-19101.6 내원내역 창이 최소화되어 있거나 없으면 까닭을 돌려준다")]
    public void MinimizedOrMissing()
    {
        using var bit = FakeBit.Start("dates", from: "2026-12-23", to: "2026-12-23");
        using var ui = new UChartAutomation(bit.Root);
        Assert.Empty(bit.WaitForWindows(ui).Problems);
        EnumWindows((hwnd, _) =>
        {
            var title = new System.Text.StringBuilder(200);
            GetWindowText(hwnd, title, title.Capacity);
            if (title.ToString().StartsWith("내원내역 2026-12-23", StringComparison.Ordinal)) ShowWindow(hwnd, SW_MINIMIZE);
            return true;
        }, IntPtr.Zero);
        Assert.Contains("최소화", ui.SetListPeriod("2026-12-21", "2026-12-22", Go), StringComparison.Ordinal);
        Assert.False(File.Exists(bit.Record + ".period"));
        using var none = new UChartAutomation(FakeBit.NewRoot());
        Assert.Contains("열려 있지 않습니다", none.SetListPeriod("2026-12-21", "2026-12-22", Go), StringComparison.Ordinal);
    }

    [Fact(DisplayName = "AC-19101.1 AC-19101.6 날짜가 다른 내원내역에서 [비트에 입력]을 하면 날짜를 맞추고 메모까지 넣는다")]
    public void WholeInputSetsDatesFirst()
    {
        using var bit = FakeBit.Start("dates", from: "2026-12-23", to: "2026-12-23");
        using var ui = new UChartAutomation(bit.Root);
        Assert.Empty(bit.WaitForWindows(ui).Problems);
        var registration = new HospitalRegistration("12345678", "SYNTHETIC", @"C:\DrBIT50", @".\SQLEXPRESS", "DRBIT", "0123456789abcdef0123456789abcdef");
        var runner = new InputRunner(ui, new YesConfirm(), new NoProgress(), new ListJournal(), new ExactMatcher(), () => false);
        var outcome = runner.Run(new[] { new InputItem("v1", FakeBit.Chart, FakeBit.Name, FakeBit.Date, "가짜 메모") }, registration);
        Assert.Equal(InputStatus.Finished, outcome.Status);
        Assert.Equal(InputResults.Done, outcome.Results.Single().Result);
        Assert.Equal(FakeBit.Date + "~" + FakeBit.Date, SeenBy(bit));
        Assert.Equal("가짜 메모", File.ReadAllText(bit.Record));
    }
}
