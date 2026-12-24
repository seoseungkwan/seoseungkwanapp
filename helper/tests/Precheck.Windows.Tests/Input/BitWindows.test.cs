using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using Precheck.Core.Input;
using Precheck.Windows;
using Xunit;

namespace Precheck.Windows.Tests.Input;

/// <summary>
/// 비트 켜기 · [외래환자] 누르기 · [기간]과 [검색](bit-open REQ-19601 · REQ-19602)을 가짜 비트(임시 폴더의 exe)로 본다. 진짜 비트에는 말을 보내지 않는다.
/// 도우미는 등록 위치(임시 폴더)의 프로세스만 다루므로, 진짜 비트가 켜진 PC에서 돌려도 그 창을 건드리지 않는다.
/// </summary>
[Collection("fake-bit")]
public class BitOpenWindowTests
{
    private const int SW_MINIMIZE = 6;

    private const string NoButton = "비트 도구 줄에서 [외래환자]를 찾지 못했습니다. 외래환자를 눌러 내원내역을 띄운 뒤 다시 눌러 주세요.";
    private const string OtherWindow = "비트에 다른 창이 떠 있습니다. 그 창을 닫고 다시 눌러 주세요.";
    private const string NotOpened = "[외래환자]를 눌렀지만 내원내역 창이 뜨지 않았습니다. 내원내역을 띄운 뒤 다시 눌러 주세요.";
    private const string Locked = "내원내역의 날짜 칸이 잠겨 있습니다";
    private const string Reading = "비트가 내원내역 목록을 아직 읽고 있습니다";

    private delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumProc callback, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "GetWindowTextW")]
    private static extern int GetWindowText(IntPtr hwnd, System.Text.StringBuilder text, int max);

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr hwnd);

    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr hwnd);

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr hwnd, int command);

    private static readonly Func<bool> Go = () => false;

    private static string? Read(string path) => File.Exists(path) ? File.ReadAllText(path) : null;

    private static bool Until(Func<bool> done, int seconds)
    {
        var deadline = DateTime.UtcNow.AddSeconds(seconds);
        while (!done())
        {
            if (DateTime.UtcNow > deadline) return false;
            Thread.Sleep(100);
        }
        return true;
    }

    /// <summary>가짜 비트의 창이 바라는 모양이 될 때까지 기다린다.</summary>
    private static BitWindows Windows(FakeBit bit, BitWindowsState wanted)
    {
        var windows = new BitWindows(new NativeTarget(bit.Root), () => true);
        Assert.True(Until(() => windows.Look() == wanted, 120), "가짜 비트 창: " + windows.Look() + " · " + bit.State);
        return windows;
    }

    /// <summary>이 시험이 켠 가짜 비트의 창 가운데 제목에 그 말이 든 것.</summary>
    private static IntPtr WindowOf(FakeBit bit, string word)
    {
        var ids = bit.StartedHere().Select(one => (uint)one.Id).ToList();
        var found = IntPtr.Zero;
        EnumWindows((hwnd, _) =>
        {
            GetWindowThreadProcessId(hwnd, out var pid);
            if (ids.Contains(pid) && IsWindowVisible(hwnd) && TitleOf(hwnd).Contains(word)) found = hwnd;
            return true;
        }, IntPtr.Zero);
        return found;
    }

    private static string TitleOf(IntPtr hwnd)
    {
        var title = new System.Text.StringBuilder(200);
        GetWindowText(hwnd, title, title.Capacity);
        return title.ToString();
    }

    private static bool AnyBitRunning()
    {
        var here = Process.GetCurrentProcess().SessionId;
        return Process.GetProcessesByName("BITDoctorOrder").Any(one => one.SessionId == here);
    }

    // ── AC-19601.1 켜기 ─────────────────────────────────────

    [Fact(DisplayName = "AC-19601.1 등록한 위치의 EXE\\BITDoctorOrder.exe를 인자 없이 그 폴더에서 한 번 켜고, 로그인 창을 지나 본 화면이 뜨면 [외래환자]를 눌러 내원내역까지 연다")]
    public void StartsTheRegisteredProgram()
    {
        using var bit = FakeBit.Prepare("open+slow");
        var windows = new BitWindows(new NativeTarget(bit.Root), () => true);
        Assert.True(windows.CanStart);
        Assert.True(windows.Start());
        // 로그인 창만 떠 있는 동안은 '켜지는 중'이다
        Assert.True(Until(() => windows.Look() == BitWindowsState.Starting, 60));
        Assert.Null(VisitsOpener.Open(windows, new SystemWaitClock(), Go));
        Assert.Equal(Path.Combine(bit.Root, "EXE") + "\n", Read(bit.Record + ".started"));
        Assert.Equal("1", Read(bit.Record + ".pressed"));
        Assert.Single(bit.StartedHere());
        Assert.Equal(BitWindowsState.Both, windows.Look());
    }

    [Fact(DisplayName = "AC-19601.1 AC-19601.4 관리자 권한이 아니면 켜 보지도 않고, 파일이 없거나 등록 위치가 틀리면 켜지 못한 것이다")]
    public void NeverStartsWithoutAdmin()
    {
        using var bit = FakeBit.Prepare("open");
        var plain = new BitWindows(new NativeTarget(bit.Root), () => false);
        Assert.False(plain.CanStart);
        Assert.False(plain.Start());
        Assert.Empty(bit.StartedHere());
        File.Delete(Path.Combine(bit.Root, "EXE", "BITDoctorOrder.exe"));
        Assert.False(new BitWindows(new NativeTarget(bit.Root), () => true).Start());
        Assert.False(new BitWindows(new NativeTarget(@"\\server\share\DrBIT50"), () => true).Start());
    }

    [Fact(DisplayName = "AC-19601.4 등록 위치에 켜진 비트가 없으면 꺼짐이고, 같은 이름이 다른 자리에 켜져 있으면 다룰 수 없음이다")]
    public void OffOrUnreachable()
    {
        var windows = new BitWindows(new NativeTarget(Path.GetTempPath()), () => true);
        Assert.Equal(AnyBitRunning() ? BitWindowsState.Unreachable : BitWindowsState.Off, windows.Look());
        using var other = FakeBit.Start("open");
        Assert.True(Until(() => windows.Look() == BitWindowsState.Unreachable, 10));
    }

    // ── AC-19601.2 [외래환자] ───────────────────────────────

    [Fact(DisplayName = "AC-19601.2 도구 줄에서 이름이 '외래환자'인 누르기 단추 하나만 한 번 누르고 내원내역이 뜨면 끝낸다(비슷한 이름 · 단추가 아닌 것은 누르지 않음). 지문도 맞는다")]
    public void PressesTheOnlyButton()
    {
        using var bit = FakeBit.Start("open");
        Windows(bit, BitWindowsState.MainOnly);
        using var ui = new UChartAutomation(bit.Root);
        Assert.Null(ui.OpenVisits(Go));
        Assert.Equal("1", Read(bit.Record + ".pressed"));
        Assert.Empty(ui.CheckFingerprint().Problems);
    }

    [Theory(DisplayName = "AC-19601.2 AC-19601.4 [외래환자]가 없거나 둘이거나 꺼져 있으면 누르지 않고 까닭을 돌려준다")]
    [InlineData("open+none")]
    [InlineData("open+two")]
    [InlineData("open+gray")]
    public void NoSingleButton(string mode)
    {
        using var bit = FakeBit.Start(mode);
        Windows(bit, BitWindowsState.MainOnly);
        using var ui = new UChartAutomation(bit.Root);
        Assert.Equal(NoButton, ui.OpenVisits(Go));
        Assert.Null(Read(bit.Record + ".pressed"));
    }

    [Fact(DisplayName = "AC-19601.2 창은 떴는데 누르기의 답이 늦게 와도 그 답을 기다리느라 멈추지 않고, 비트가 다시 답하면 끝낸다")]
    public void SlowAnswer()
    {
        using var bit = FakeBit.Start("open+hold");
        var windows = Windows(bit, BitWindowsState.MainOnly);
        var watch = Stopwatch.StartNew();
        Assert.True(windows.PressOutpatients(Go));
        Assert.True(Until(() => Read(bit.Record + ".pressed") != null, 5));
        Assert.InRange(watch.ElapsedMilliseconds, 0, 2900);
        Assert.Null(VisitsOpener.Open(windows, new SystemWaitClock(), Go));
        Assert.Equal("1", Read(bit.Record + ".pressed"));
    }

    [Fact(DisplayName = "AC-19601.4 누르면 묻는 창이 떠 답이 끝내 안 와도 20초 뒤 까닭을 돌려준다. 그 창의 단추는 누르지 않는다")]
    public void NoAnswer()
    {
        using var bit = FakeBit.Start("open+ask");
        Windows(bit, BitWindowsState.MainOnly);
        using var ui = new UChartAutomation(bit.Root);
        var watch = Stopwatch.StartNew();
        Assert.Equal(NotOpened, ui.OpenVisits(Go));
        Assert.InRange(watch.ElapsedMilliseconds, 20000, 40000);
        Assert.Equal("1", Read(bit.Record + ".pressed"));
        Assert.Null(Read(bit.Record + ".asked-closed"));
    }

    // ── AC-19601.3 · .4 · .5 · .6 ───────────────────────────

    [Theory(DisplayName = "AC-19601.3 두 창이 다 떠 있으면 누르지 않고, 최소화된 창은 되돌린다(본 화면을 내리면 내원내역도 함께 숨는다)")]
    [InlineData(null)]
    [InlineData("내원내역")]
    [InlineData("외래진료실")]
    public void BothAreShown(string? minimized)
    {
        using var bit = FakeBit.Start("open+shown");
        var windows = Windows(bit, BitWindowsState.Both);
        if (minimized != null)
        {
            var window = WindowOf(bit, minimized);
            ShowWindow(window, SW_MINIMIZE);
            Assert.True(Until(() => IsIconic(window), 10));
        }
        using var ui = new UChartAutomation(bit.Root);
        Assert.Null(ui.OpenVisits(Go));
        Assert.Equal(BitWindowsState.Both, windows.Look());
        Assert.False(IsIconic(WindowOf(bit, "내원내역")));
        Assert.False(IsIconic(WindowOf(bit, "외래진료실")));
        Assert.Null(Read(bit.Record + ".pressed"));
    }

    [Fact(DisplayName = "AC-19601.4 본 화면 앞에 다른 창이 떠 있으면 그 창도 [외래환자]도 누르지 않고 까닭을 돌려준다")]
    public void BlockedByAnotherWindow()
    {
        using var bit = FakeBit.Start("open+blocked");
        Windows(bit, BitWindowsState.MainBlocked);
        using var ui = new UChartAutomation(bit.Root);
        Assert.Equal(OtherWindow, ui.OpenVisits(Go));
        Assert.Null(Read(bit.Record + ".pressed"));
        Assert.Null(Read(bit.Record + ".notice-closed"));
    }

    [Fact(DisplayName = "AC-19601.5 멈춘 뒤에는 단추를 찾았어도 누르지 않는다")]
    public void StopDoesNotPress()
    {
        using var bit = FakeBit.Start("open");
        var windows = Windows(bit, BitWindowsState.MainOnly);
        using var ui = new UChartAutomation(bit.Root);
        Assert.NotNull(ui.OpenVisits(() => true));
        var asked = 0;
        // 찾기를 시작한 뒤에 멈춘다: 뒤에 남은 찾기 스레드도 누르지 않는다
        Assert.False(windows.PressOutpatients(() => ++asked > 1));
        Thread.Sleep(3000);
        Assert.Null(Read(bit.Record + ".pressed"));
    }

    [Fact(DisplayName = "AC-19601.3 단추를 찾는 사이에 사람이 [외래환자]를 눌러 내원내역이 떴으면 또 누르지 않는다")]
    public void PersonOpenedItWhileFinding()
    {
        using var bit = FakeBit.Start("open");
        var windows = Windows(bit, BitWindowsState.MainOnly);
        // 멈췄는지 물을 때마다 본다: 찾기를 시작한 뒤 첫 물음에서 사람이 연 것으로 한다
        var asked = 0;
        var person = new BitWindows(new NativeTarget(bit.Root), () => true);
        Assert.False(windows.PressOutpatients(() =>
        {
            if (++asked != 2) return false;
            Assert.True(person.PressOutpatients(Go));
            Assert.True(Until(() => person.Look() == BitWindowsState.Both, 20));
            return false;
        }));
        Thread.Sleep(1000);
        Assert.Equal("1", Read(bit.Record + ".pressed"));
        using var ui = new UChartAutomation(bit.Root);
        Assert.Null(ui.OpenVisits(Go));
    }

    [Fact(DisplayName = "AC-19601.6 내원내역이 여럿이면 누르지 않고 지문 검사에 맡긴다")]
    public void TwoLists()
    {
        using var bit = FakeBit.Start("open+lists");
        Windows(bit, BitWindowsState.Several);
        using var ui = new UChartAutomation(bit.Root);
        Assert.Null(ui.OpenVisits(Go));
        Assert.Null(Read(bit.Record + ".pressed"));
        Assert.Contains(UiFingerprint.VisitsWindow, ui.CheckFingerprint().Problems);
    }

    // ── REQ-19602 [기간] · [검색] ───────────────────────────

    [Fact(DisplayName = "AC-19602.1 날짜 칸이 잠겨 있으면 [기간]을 한 번 누르고 이어서 맞춘다. 이미 풀려 있으면 누르지 않는다. 잠긴 칸과 목록 제목이 다른 날인 것도 읽는다(AC-19602.3)")]
    public void UnlocksWithThePeriodButton()
    {
        using var bit = FakeBit.Start("dates-locked", from: "2026-12-24", to: "2026-12-24");
        using var ui = new UChartAutomation(bit.Root);
        Assert.Empty(bit.WaitForWindows(ui).Problems);
        Assert.True(ui.ReadListFilter().Elsewhere);
        Assert.Null(ui.SetListPeriod("2026-12-21", "2026-12-22", Go));
        Assert.Equal("1", Read(bit.Record + ".period-click"));
        var filter = ui.ReadListFilter();
        Assert.Equal(("2026-12-21", "2026-12-22", false), (filter.From, filter.To, filter.Elsewhere));
        Assert.Null(ui.SetListPeriod("2026-12-23", "2026-12-23", Go));
        Assert.Equal("1", Read(bit.Record + ".period-click"));
        Assert.Equal("1||2026-12-21 ~ 2026-12-22\n1||2026-12-23 ~ 2026-12-23\n", Read(bit.Record + ".search"));
    }

    [Fact(DisplayName = "AC-19602.1 AC-19602.2 잠긴 칸에 든 날이 바라는 날과 같아도 [기간]과 [검색]을 눌러 목록을 그날로 바꾼다")]
    public void LockedSameDayStillSearches()
    {
        using var bit = FakeBit.Start("dates-locked", from: "2026-12-24", to: "2026-12-24");
        using var ui = new UChartAutomation(bit.Root);
        Assert.Empty(bit.WaitForWindows(ui).Problems);
        Assert.Null(ui.SetListPeriod("2026-12-24", "2026-12-24", Go));
        Assert.Equal("1||2026-12-24 ~ 2026-12-24\n", Read(bit.Record + ".search"));
        Assert.StartsWith("2026-12-24 ~ 2026-12-24", TitleOf(WindowOf(bit, "내원내역")), StringComparison.Ordinal);
    }

    [Theory(DisplayName = "AC-19602.1 [기간]을 눌러도 안 풀리거나, [기간]이 여럿이거나 꺼져 있으면 '잠겨 있습니다'로 끝내고 [검색]을 누르지 않는다")]
    [InlineData("dates-locked-stuck", "1")]
    [InlineData("dates-locked-two", null)]
    [InlineData("dates-locked-gray", null)]
    public void StaysLocked(string mode, string? clicks)
    {
        using var bit = FakeBit.Start(mode, from: "2026-12-24", to: "2026-12-24");
        using var ui = new UChartAutomation(bit.Root);
        Assert.Empty(bit.WaitForWindows(ui).Problems);
        Assert.Equal(Locked, ui.SetListPeriod("2026-12-21", "2026-12-22", Go));
        Assert.Equal(clicks, Read(bit.Record + ".period-click"));
        Assert.Null(Read(bit.Record + ".period"));
        Assert.Null(Read(bit.Record + ".search"));
    }

    [Fact(DisplayName = "AC-19602.2 맞춘 뒤 검색 종류를 차트번호로, 검색 칸을 비우고 [검색]을 한 번 누르고 제목의 기간이 바뀔 때까지 기다린다")]
    public void SearchesOnceWithAnEmptyBox()
    {
        using var bit = FakeBit.Start("dates-search", from: "2026-12-23", to: "2026-12-23");
        using var ui = new UChartAutomation(bit.Root);
        Assert.Empty(bit.WaitForWindows(ui).Problems);
        Assert.Null(ui.SetListPeriod("2026-12-21", "2026-12-22", Go));
        Assert.Equal("1||2026-12-21 ~ 2026-12-22\n", Read(bit.Record + ".search"));
        Assert.Null(Read(bit.Record + ".period-click"));
        Assert.StartsWith("2026-12-21 ~ 2026-12-22", TitleOf(WindowOf(bit, "내원내역")), StringComparison.Ordinal);
    }

    [Fact(DisplayName = "AC-19602.2 [검색]을 눌러도 제목의 기간이 20초 안에 안 바뀌면 '아직 읽고 있습니다'다. 다시 누르지 않는다")]
    public void TitleStays()
    {
        using var bit = FakeBit.Start("dates-nosearch", from: "2026-12-23", to: "2026-12-23");
        using var ui = new UChartAutomation(bit.Root);
        Assert.Empty(bit.WaitForWindows(ui).Problems);
        var watch = Stopwatch.StartNew();
        Assert.Equal(Reading, ui.SetListPeriod("2026-12-21", "2026-12-22", Go));
        Assert.InRange(watch.ElapsedMilliseconds, 20000, 40000);
        Assert.Equal("1||2026-12-21 ~ 2026-12-22\n", Read(bit.Record + ".search"));
    }

    [Fact(DisplayName = "AC-19601.5 AC-19602.2 멈춘 뒤에는 [기간]도 [검색]도 누르지 않는다")]
    public void StopPressesNothing()
    {
        using var bit = FakeBit.Start("dates-locked", from: "2026-12-24", to: "2026-12-24");
        using var ui = new UChartAutomation(bit.Root);
        Assert.Empty(bit.WaitForWindows(ui).Problems);
        Assert.NotNull(ui.SetListPeriod("2026-12-21", "2026-12-22", () => true));
        Assert.Null(Read(bit.Record + ".period-click"));
        // 날짜를 넣은 뒤에 멈춰도 [검색]은 누르지 않는다
        Assert.NotNull(ui.SetListPeriod("2026-12-21", "2026-12-22", () => Read(bit.Record + ".period") == "2026-12-21~2026-12-22"));
        Assert.Null(Read(bit.Record + ".search"));
    }
}
