using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using Precheck.Core.Input;
using Precheck.Core.Protocol;
using Precheck.Core.Tests.Phone;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Input;

/// <summary>
/// 비트와 내원내역 저절로 열기의 차례와 기다림(bit-open REQ-19601). 비트 창과 시계는 가짜다.
/// 진짜 창을 찾고 누르는 부분은 Precheck.Windows.Tests의 BitWindows.test.cs가 가짜 비트로 본다.
/// </summary>
public class BitOpenVisitsTests
{
    private const string CannotStart = "비트 외래진료실이 꺼져 있는데 이 PC에서는 도우미가 켤 수 없습니다. 비트를 켜고 다시 눌러 주세요.";
    private const string CannotReach = "비트 외래진료실이 켜져 있지만 도우미가 다룰 수 없습니다. 비트가 관리자 권한으로 켜졌거나 등록한 설치 위치가 아닙니다.";
    private const string StartFailed = "비트 외래진료실을 켜지 못했습니다. 비트를 켜고 다시 눌러 주세요.";
    private const string NotUp = "비트를 켰지만 외래진료실이 아직 뜨지 않았습니다. 로그인 창이나 안내 창이 떠 있는지 봐 주세요.";
    private const string OtherWindow = "비트에 다른 창이 떠 있습니다. 그 창을 닫고 다시 눌러 주세요.";
    private const string NoButton = "비트 도구 줄에서 [외래환자]를 찾지 못했습니다. 외래환자를 눌러 내원내역을 띄운 뒤 다시 눌러 주세요.";
    private const string NotOpened = "[외래환자]를 눌렀지만 내원내역 창이 뜨지 않았습니다. 내원내역을 띄운 뒤 다시 눌러 주세요.";

    private sealed class Clock : IWaitClock
    {
        public long NowMs { get; private set; }

        public void Sleep(int ms) => NowMs += ms;
    }

    /// <summary>가짜 비트 창들. 켠 때 · 누른 때부터 지난 시간에 따라 모양이 바뀐다.</summary>
    private sealed class FakeWindows : IBitWindows
    {
        private readonly Clock clock;
        private long since;
        private (long After, BitWindowsState State)[] steps;

        public FakeWindows(Clock clock, params (long After, BitWindowsState State)[] now)
        {
            this.clock = clock;
            steps = now;
        }

        public (long After, BitWindowsState State)[] AfterStart { get; set; } = { (0, BitWindowsState.Starting) };
        public (long After, BitWindowsState State)[] AfterPress { get; set; } = { (0, BitWindowsState.MainOnly), (1800, BitWindowsState.Both) };
        public (long After, BitWindowsState State)[]? AfterRestore { get; set; }
        public bool CanStart { get; set; } = true;
        public bool StartWorks { get; set; } = true;

        /// <summary>도구 줄에 [외래환자]가 하나 보이는 때(켠 때부터). 안 보이면 null.</summary>
        public long? ButtonAt { get; set; } = 0;

        public bool Minimized { get; set; }
        public Action? OnLook { get; set; }
        public Action? OnFind { get; set; }
        public List<string> Did { get; } = new List<string>();
        public int Finds { get; private set; }

        public BitWindowsState Look()
        {
            OnLook?.Invoke();
            return steps.Last(step => step.After <= clock.NowMs - since).State;
        }

        public bool Start()
        {
            Did.Add("start");
            if (StartWorks) Turn(AfterStart);
            return StartWorks;
        }

        public bool Restore()
        {
            if (!Minimized) return false;
            Did.Add("restore");
            Minimized = false;
            if (AfterRestore != null) Turn(AfterRestore);
            return true;
        }

        public bool PressOutpatients(Func<bool> stop)
        {
            Finds++;
            clock.Sleep(1500);
            OnFind?.Invoke();
            if (stop() || ButtonAt == null || clock.NowMs - since < ButtonAt) return false;
            Did.Add("press");
            Turn(AfterPress);
            return true;
        }

        private void Turn((long After, BitWindowsState State)[] next)
        {
            steps = next;
            since = clock.NowMs;
        }
    }

    private static readonly Func<bool> Go = () => false;

    // ── AC-19601.1 켜기 ─────────────────────────────────────

    [Fact(DisplayName = "AC-19601.1 꺼져 있으면 한 번 켜고, 로그인 · 안내 창을 지나 본 화면이 눌리고 [외래환자]가 보일 때까지 기다렸다가 이어서 누른다")]
    public void StartsAndWaits()
    {
        var clock = new Clock();
        var windows = new FakeWindows(clock, (0, BitWindowsState.Off))
        {
            // 막 켠 프로그램은 잠깐 자리를 읽지 못하고, 로그인 창 · 안내 창을 지난다
            AfterStart = new[]
            {
                (0L, BitWindowsState.Off), (300L, BitWindowsState.Unreachable), (600L, BitWindowsState.Starting), (20000L, BitWindowsState.Several),
                (22000L, BitWindowsState.MainBlocked), (40000L, BitWindowsState.MainOnly),
            },
            ButtonAt = 50000,
        };
        Assert.Null(VisitsOpener.Open(windows, clock, Go));
        Assert.Equal(new[] { "start", "press" }, windows.Did);
        Assert.InRange(clock.NowMs, 50000, 60000);
    }

    [Fact(DisplayName = "AC-19601.1 2분까지만 기다린다. 다시 켜지 않는다")]
    public void WaitsTwoMinutes()
    {
        var clock = new Clock();
        var windows = new FakeWindows(clock, (0, BitWindowsState.Off)) { AfterStart = new[] { (0L, BitWindowsState.Starting), (30000L, BitWindowsState.Off) } };
        Assert.Equal(NotUp, VisitsOpener.Open(windows, clock, Go));
        Assert.Equal(new[] { "start" }, windows.Did);
        Assert.InRange(clock.NowMs, 120000, 122000);
    }

    [Fact(DisplayName = "AC-19601.1 이미 켜지는 중이면(프로그램은 있고 본 화면이 아직 없음) 또 켜지 않고 기다린다")]
    public void AlreadyStarting()
    {
        var clock = new Clock();
        var windows = new FakeWindows(clock, (0, BitWindowsState.Starting), (15000, BitWindowsState.MainOnly));
        Assert.Null(VisitsOpener.Open(windows, clock, Go));
        Assert.Equal(new[] { "press" }, windows.Did);
    }

    // ── AC-19601.2 [외래환자] ───────────────────────────────

    [Fact(DisplayName = "AC-19601.2 본 화면만 있으면 [외래환자]를 한 번만 누르고 내원내역이 뜰 때까지 기다린다")]
    public void PressesOnce()
    {
        var clock = new Clock();
        var windows = new FakeWindows(clock, (0, BitWindowsState.MainOnly)) { AfterPress = new[] { (0L, BitWindowsState.MainOnly), (15000L, BitWindowsState.Both) } };
        Assert.Null(VisitsOpener.Open(windows, clock, Go));
        Assert.Equal(new[] { "press" }, windows.Did);
        Assert.InRange(clock.NowMs, 15000, 18000);
    }

    [Fact(DisplayName = "AC-19601.2 막 뜬 내원내역이 목록을 읽느라 잠깐 답이 없으면, 그대로 보일 때까지 기다린 뒤 끝낸다")]
    public void WaitsUntilTheListStays()
    {
        var clock = new Clock();
        var windows = new FakeWindows(clock, (0, BitWindowsState.MainOnly))
        {
            AfterPress = new[] { (0L, BitWindowsState.MainOnly), (1800L, BitWindowsState.Both), (2100L, BitWindowsState.Starting), (4000L, BitWindowsState.Both) },
        };
        Assert.Null(VisitsOpener.Open(windows, clock, Go));
        Assert.InRange(clock.NowMs, 1500 + 4300, 1500 + 6000);
        Assert.Equal(new[] { "press" }, windows.Did);
    }

    // ── AC-19601.3 이미 다 떠 있음 ──────────────────────────

    [Fact(DisplayName = "AC-19601.3 두 창이 다 떠 있으면 아무것도 켜거나 누르지 않고 기다리지도 않는다")]
    public void BothAreLeftAlone()
    {
        var clock = new Clock();
        var windows = new FakeWindows(clock, (0, BitWindowsState.Both));
        Assert.Null(VisitsOpener.Open(windows, clock, Go));
        Assert.Empty(windows.Did);
        Assert.Equal(0, windows.Finds);
        Assert.Equal(0, clock.NowMs);
    }

    [Fact(DisplayName = "AC-19601.3 최소화된 창은 되돌린다. 본 화면과 함께 숨었던 내원내역이 다시 보이면 누르지 않는다")]
    public void MinimizedIsRestored()
    {
        var clock = new Clock();
        var list = new FakeWindows(clock, (0, BitWindowsState.Both)) { Minimized = true };
        Assert.Null(VisitsOpener.Open(list, clock, Go));
        Assert.Equal(new[] { "restore" }, list.Did);

        var main = new FakeWindows(clock, (0, BitWindowsState.MainOnly)) { Minimized = true, AfterRestore = new[] { (0L, BitWindowsState.Both) } };
        Assert.Null(VisitsOpener.Open(main, clock, Go));
        Assert.Equal(new[] { "restore" }, main.Did);
    }

    // ── AC-19601.4 까닭 ─────────────────────────────────────

    [Fact(DisplayName = "AC-19601.4 관리자 권한이 아니면 켜지 않고 까닭을 돌려준다")]
    public void NotAdminNeverStarts()
    {
        var clock = new Clock();
        var windows = new FakeWindows(clock, (0, BitWindowsState.Off)) { CanStart = false };
        Assert.Equal(CannotStart, VisitsOpener.Open(windows, clock, Go));
        Assert.Empty(windows.Did);
        Assert.Equal(0, clock.NowMs);
    }

    [Fact(DisplayName = "AC-19601.4 켜지 못하면(파일 없음 · 켜기 실패) 까닭을 돌려주고 다시 해 보지 않는다")]
    public void StartFailure()
    {
        var clock = new Clock();
        var windows = new FakeWindows(clock, (0, BitWindowsState.Off)) { StartWorks = false };
        Assert.Equal(StartFailed, VisitsOpener.Open(windows, clock, Go));
        Assert.Equal(new[] { "start" }, windows.Did);
    }

    [Theory(DisplayName = "AC-19601.4 켜져 있는데 다룰 수 없거나, 다른 창이 막고 있거나, [외래환자]가 없으면 기다리지 않고 까닭을 돌려준다")]
    [InlineData(BitWindowsState.Unreachable, CannotReach, 0)]
    [InlineData(BitWindowsState.MainBlocked, OtherWindow, 0)]
    [InlineData(BitWindowsState.MainOnly, NoButton, 1)]
    public void ReasonAtOnce(BitWindowsState state, string reason, int finds)
    {
        var clock = new Clock();
        var windows = new FakeWindows(clock, (0, state)) { ButtonAt = null };
        Assert.Equal(reason, VisitsOpener.Open(windows, clock, Go));
        Assert.Empty(windows.Did);
        Assert.Equal(finds, windows.Finds);
        Assert.InRange(clock.NowMs, 0, 2000);
    }

    [Theory(DisplayName = "AC-19601.4 켠 뒤 2분이 지나면 그때 모양에 맞는 까닭이다")]
    [InlineData(BitWindowsState.Starting, NotUp)]
    [InlineData(BitWindowsState.Unreachable, CannotReach)]
    [InlineData(BitWindowsState.MainBlocked, OtherWindow)]
    [InlineData(BitWindowsState.MainOnly, NoButton)]
    public void ReasonAfterStart(BitWindowsState state, string reason)
    {
        var clock = new Clock();
        var windows = new FakeWindows(clock, (0, BitWindowsState.Off)) { AfterStart = new[] { (0L, state) }, ButtonAt = null };
        Assert.Equal(reason, VisitsOpener.Open(windows, clock, Go));
        Assert.Equal(new[] { "start" }, windows.Did);
        Assert.InRange(clock.NowMs, 120000, 123000);
    }

    [Fact(DisplayName = "AC-19601.4 단추를 찾는 사이 다른 창이 떴으면 '찾지 못함'이 아니라 다른 창 까닭이다")]
    public void BlockedWhileFinding()
    {
        var clock = new Clock();
        var windows = new FakeWindows(clock, (0, BitWindowsState.MainOnly), (1000, BitWindowsState.MainBlocked)) { ButtonAt = null };
        Assert.Equal(OtherWindow, VisitsOpener.Open(windows, clock, Go));
    }

    [Theory(DisplayName = "AC-19601.4 눌렀는데 20초 안에 안 뜨면(묻는 창이 떠도) 까닭을 돌려주고 다시 누르지 않는다")]
    [InlineData(BitWindowsState.MainOnly)]
    [InlineData(BitWindowsState.MainBlocked)]
    public void ListNeverOpens(BitWindowsState after)
    {
        var clock = new Clock();
        var windows = new FakeWindows(clock, (0, BitWindowsState.MainOnly)) { AfterPress = new[] { (0L, after) } };
        Assert.Equal(NotOpened, VisitsOpener.Open(windows, clock, Go));
        Assert.Equal(new[] { "press" }, windows.Did);
        Assert.InRange(clock.NowMs, 21500, 22500);
    }

    // ── AC-19601.5 멈추기 ───────────────────────────────────

    [Fact(DisplayName = "AC-19601.5 멈춘 뒤에는 켜지도, 되돌리지도, 누르지도 않는다")]
    public void StopBeforeAnything()
    {
        var clock = new Clock();
        foreach (var state in new[] { BitWindowsState.Off, BitWindowsState.MainOnly, BitWindowsState.Both })
        {
            var windows = new FakeWindows(clock, (0, state)) { Minimized = true };
            VisitsOpener.Open(windows, clock, () => true);
            Assert.Empty(windows.Did);
        }
    }

    [Fact(DisplayName = "AC-19601.5 켜고 기다리는 중에 멈추면 바로 끝내고 [외래환자]를 누르지 않는다(켜던 비트는 그대로 둔다)")]
    public void StopWhileStarting()
    {
        var clock = new Clock();
        var windows = new FakeWindows(clock, (0, BitWindowsState.Off)) { AfterStart = new[] { (0L, BitWindowsState.Starting), (10000L, BitWindowsState.MainOnly) } };
        Assert.NotNull(VisitsOpener.Open(windows, clock, () => clock.NowMs >= 5000));
        Assert.Equal(new[] { "start" }, windows.Did);
        Assert.InRange(clock.NowMs, 5000, 6000);
    }

    [Fact(DisplayName = "AC-19601.5 단추를 찾는 사이에 멈추면 누르지 않고, 누른 뒤에 멈추면 더 기다리지 않는다")]
    public void StopAroundThePress()
    {
        var clock = new Clock();
        var stopped = false;
        var finding = new FakeWindows(clock, (0, BitWindowsState.MainOnly)) { OnFind = () => stopped = true };
        Assert.NotNull(VisitsOpener.Open(finding, clock, () => stopped));
        Assert.Empty(finding.Did);

        var pressed = new FakeWindows(clock, (0, BitWindowsState.MainOnly)) { AfterPress = new[] { (0L, BitWindowsState.MainOnly) } };
        var from = clock.NowMs;
        Assert.NotNull(VisitsOpener.Open(pressed, clock, () => pressed.Did.Count > 0));
        Assert.Equal(new[] { "press" }, pressed.Did);
        Assert.InRange(clock.NowMs - from, 0, 2500);
    }

    [Fact(DisplayName = "AC-19601.5 켜거나 누를 일이 있을 때만, 그 바로 앞에 한 번 알린다(진행 창의 [멈추기]를 먼저 띄우게)")]
    public void TellsBeforeTouching()
    {
        var clock = new Clock();
        foreach (var (state, did) in new[] { (BitWindowsState.Off, "start"), (BitWindowsState.MainOnly, "press") })
        {
            var windows = new FakeWindows(clock, (0, state)) { AfterStart = new[] { (0L, BitWindowsState.Starting), (3000L, BitWindowsState.MainOnly) } };
            Assert.Null(VisitsOpener.Open(windows, clock, Go, () => windows.Did.Add("tell")));
            Assert.Equal(new[] { "tell", did }, windows.Did.Take(2));
            Assert.Equal(1, windows.Did.Count(one => one == "tell"));
        }

        var starting = new FakeWindows(clock, (0, BitWindowsState.Starting));
        var told = 0;
        Assert.NotNull(VisitsOpener.Open(starting, clock, () => told > 0, () => told++));
        Assert.Equal(1, told);

        // 할 일이 없거나 하지 못하면 알리지 않는다: 창이 번쩍이기만 한다
        foreach (var state in new[] { BitWindowsState.Both, BitWindowsState.Several, BitWindowsState.Unreachable, BitWindowsState.MainBlocked, BitWindowsState.Off })
        {
            VisitsOpener.Open(new FakeWindows(clock, (0, state)) { CanStart = false }, clock, Go, () => told++);
        }
        Assert.Equal(1, told);
    }

    // ── AC-19601.6 여럿 ─────────────────────────────────────

    [Fact(DisplayName = "AC-19601.6 외래진료실이나 내원내역이 여럿이면 아무것도 하지 않고 지금 지문 검사에 맡긴다")]
    public void SeveralIsLeftToTheFingerprint()
    {
        var clock = new Clock();
        var windows = new FakeWindows(clock, (0, BitWindowsState.Several)) { Minimized = true };
        Assert.Null(VisitsOpener.Open(windows, clock, Go));
        Assert.Empty(windows.Did);
        Assert.Equal(0, windows.Finds);
        Assert.Equal(0, clock.NowMs);
    }
}

/// <summary>넣기 전 한 곳에서만 여는가, 못 열면 무엇을 답하는가(bit-open REQ-19601 · REQ-19603). 비트 화면은 가짜이고 환자는 모두 지어낸 값이다.</summary>
public class BitOpenRunTests
{
    private const string Reason = "비트에 다른 창이 떠 있습니다. 그 창을 닫고 다시 눌러 주세요.";

    [Fact(DisplayName = "AC-19601.1 비트 화면 지문 · PC 확인 창보다 먼저 한 번만 연다")]
    public void OpensBeforeTheFingerprint()
    {
        var rig = new RunnerRig();
        var asked = -1;
        rig.Confirm.Behavior = _ =>
        {
            asked = rig.Ui.VisitsOpened;
            return true;
        };
        Assert.Equal(InputStatus.Finished, rig.Run(Sample.Items(2)).Status);
        Assert.Equal("open-visits", rig.Ui.Calls[0]);
        Assert.Equal("fingerprint", rig.Ui.Calls[1]);
        Assert.Equal(1, asked);
        Assert.Equal(1, rig.Ui.VisitsOpened);
    }

    [Fact(DisplayName = "AC-19601.4 열지 못하면 아무도 넣지 않고 E-BIT-OPEN과 까닭을 돌려준다. 입력 기록 · 결과 줄 · 확인 창이 없고 다시 해 보지 않는다")]
    public void FailureStopsWithNothingLeft()
    {
        var rig = new RunnerRig();
        rig.Ui.VisitsClosed = _ => Reason;
        var outcome = rig.Run(Sample.Items(2));
        Assert.Equal((InputStatus.Stopped, "E-BIT-OPEN", Reason), (outcome.Status, outcome.Code, outcome.Reason));
        Assert.Equal("E-BIT-OPEN", InputErrors.Open);
        Assert.Empty(outcome.Results);
        Assert.Empty(outcome.Fields);
        Assert.Empty(rig.Journal.Marks);
        Assert.Empty(rig.Confirm.Shown);
        Assert.Equal(new[] { "open-visits" }, rig.Ui.Calls);
    }

    [Fact(DisplayName = "AC-19601.4 명령부터 끝까지: 미리 뺀 사람이 있어도 결과 줄 · 입력 기록이 없고, 진단 기록에는 번호만 남는다")]
    public void FailureThroughTheCommand()
    {
        using var rig = new WiringRig();
        var twice = Sample.Item(1);
        rig.Visits[WiringRig.Key(twice)] = 2;
        rig.Ui.VisitsClosed = _ => Reason;
        var (_, result) = rig.Run(twice, Sample.Item(2));
        Assert.Equal("stopped", result.GetProperty("status").GetString());
        Assert.Equal("E-BIT-OPEN", result.GetProperty("code").GetString());
        Assert.Equal(Reason, result.GetProperty("reason").GetString());
        Assert.Equal(0, result.GetProperty("results").GetArrayLength());
        Assert.Null(rig.Reopen().LastState(twice));
        Assert.Null(rig.Reopen().LastState(Sample.Item(2)));
        Assert.Equal(new[] { ((string?)"bit.input", (string?)"E-BIT-OPEN") }, rig.Log);
        Assert.Equal(0, rig.ProgressOpened);
    }

    [Fact(DisplayName = "AC-19601.4 폰 묶음도 같다: 내원을 확인하지 못한 사람이 섞여 있어도 결과 줄이 없다")]
    public void FailureOnThePhone()
    {
        using var rig = new RemoteRig();
        var items = RemoteRig.People(2);
        rig.BitVisits[items[0].VisitKey] = null;
        rig.Input.Ui.VisitsClosed = _ => Reason;
        var result = WiringRig.Result(rig.Send(rig.Approve(items), 0, 2, items));
        Assert.Equal("E-BIT-OPEN", result.GetProperty("code").GetString());
        Assert.Equal(Reason, result.GetProperty("reason").GetString());
        Assert.Equal(0, result.GetProperty("results").GetArrayLength());
        Assert.Null(rig.Input.Reopen().LastState(items[0]));
        Assert.Null(rig.Input.Reopen().LastState(items[1]));
    }

    [Fact(DisplayName = "AC-19601.5 여는 중에 브라우저가 닫히거나 멈추면 지금의 취소로 끝낸다: 번호 · 까닭 · 기록이 없고 지문도 보지 않는다")]
    public void StopIsCancel()
    {
        var rig = new RunnerRig();
        rig.Ui.VisitsClosed = stop =>
        {
            Assert.False(stop());
            rig.Stop = true;
            Assert.True(stop());
            return "가짜 까닭";
        };
        var outcome = rig.Run(Sample.Items(1));
        Assert.Equal((InputStatus.Cancelled, (string?)null, (string?)null), (outcome.Status, outcome.Code, outcome.Reason));
        Assert.Empty(outcome.Results);
        Assert.Empty(rig.Journal.Marks);
        Assert.Empty(rig.Confirm.Shown);
        Assert.Equal(new[] { "open-visits" }, rig.Ui.Calls);
    }

    /// <summary>[멈추기]가 달린 진행 창.</summary>
    private sealed class StopWindow : IProgressWindow
    {
        public bool StopPressed { get; set; }
        public bool Disposed { get; private set; }

        public void Update(int done, int total)
        {
        }

        public void Dispose() => Disposed = true;
    }

    [Theory(DisplayName = "AC-19601.5 여는 동안 진행 창이 떠 있어 [멈추기]가 듣는다: 취소로 끝나고 확인 창 · 기록 · 결과 줄이 없다(PC · 폰 같음)")]
    [InlineData(false)]
    [InlineData(true)]
    public void StopInTheWindowWhileOpening(bool phone)
    {
        using var rig = new RemoteRig();
        var window = new StopWindow();
        var input = rig.Input;
        input.ProgressWindow = () => window;
        input.PhoneProgress = _ => window;
        input.Ui.VisitsOpening = true;
        input.Ui.VisitsClosed = stop =>
        {
            Assert.Equal(1, input.ProgressOpened);
            Assert.False(stop());
            window.StopPressed = true;
            Assert.True(stop());
            return "가짜 까닭";
        };
        var items = RemoteRig.People(2);
        var result = phone ? WiringRig.Result(rig.Send(rig.Approve(items), 0, 2, items)) : input.Run(items.ToArray()).Result;
        Assert.Equal("cancelled", result.GetProperty("status").GetString());
        Assert.Equal(0, result.GetProperty("results").GetArrayLength());
        Assert.Empty(input.Confirm.Shown);
        Assert.Null(input.Reopen().LastState(items[0]));
        Assert.True(window.Disposed);
    }

    [Fact(DisplayName = "AC-19601.5 막 열린 순간에 멈춰도 확인 창을 띄우거나 넣지 않는다. 이미 떠 있던 비트면 진행 창은 지금처럼 [확인] 뒤에 뜬다")]
    public void StopJustAfterOpening()
    {
        using var rig = new WiringRig();
        var window = new StopWindow();
        rig.ProgressWindow = () => window;
        rig.Ui.VisitsOpening = true;
        rig.Ui.VisitsClosed = _ =>
        {
            window.StopPressed = true;
            return null;
        };
        Assert.Equal("cancelled", rig.Run(Sample.Item(1)).Result.GetProperty("status").GetString());
        Assert.Empty(rig.Confirm.Shown);

        using var open = new WiringRig();
        var before = -1;
        open.Confirm.Behavior = _ =>
        {
            before = open.ProgressOpened;
            return true;
        };
        Assert.Equal("finished", open.Run(Sample.Item(1)).Result.GetProperty("status").GetString());
        Assert.Equal((0, 1), (before, open.ProgressOpened));
    }

    [Fact(DisplayName = "AC-19601.5 창구 연결은 끊겨도 30분 이어 넣지만, 여는 중에 브라우저가 닫히면 바로 취소다. 연 뒤에 닫히면 지금처럼 끝까지 넣는다")]
    public void BrowserGoneWhileOpening()
    {
        using var rig = new WiringRig { Signal = HostSignal.KeepAfterLoss(HostSignal.InputKeep) };
        var gone = false;
        rig.Signal.PeerGone = () => gone;
        rig.Ui.VisitsOpening = true;
        rig.Ui.VisitsClosed = stop =>
        {
            Assert.False(stop());
            gone = true;
            Assert.True(stop());
            return "가짜 까닭";
        };
        Assert.Equal("cancelled", rig.Run(Sample.Item(1)).Result.GetProperty("status").GetString());
        Assert.Null(rig.Reopen().LastState(Sample.Item(1)));

        using var later = new WiringRig { Signal = HostSignal.KeepAfterLoss(HostSignal.InputKeep) };
        later.Confirm.Behavior = _ =>
        {
            later.Signal.PeerGone = () => true;
            return true;
        };
        Assert.Equal("finished", later.Run(Sample.Item(1)).Result.GetProperty("status").GetString());
    }

    [Fact(DisplayName = "AC-19704.2 늘 연결 카드의 [멈추기]는 도는 묶음에 바로 닿는다: 여는 중이면 취소, 넣는 중이면 지금 사람까지다")]
    public void CardStop()
    {
        using var opening = new RemoteRig();
        var pressed = false;
        opening.Input.StopAsked = () => pressed;
        opening.Input.Ui.VisitsOpening = true;
        opening.Input.Ui.VisitsClosed = stop =>
        {
            pressed = true;
            Assert.True(stop());
            return "가짜 까닭";
        };
        var items = RemoteRig.People(2);
        Assert.Equal("cancelled", WiringRig.Result(opening.Send(opening.Approve(items), 0, 2, items)).GetProperty("status").GetString());

        using var entering = new RemoteRig();
        var asked = false;
        entering.Input.StopAsked = () => asked;
        // 첫 사람을 저장하는 순간에 누른다
        entering.Input.Ui.AfterSave = () => asked = true;
        var result = WiringRig.Result(entering.Send(entering.Approve(items), 0, 2, items));
        Assert.Equal("stopped", result.GetProperty("status").GetString());
        Assert.Equal(("완료", "입력"), WiringRig.Row(result, items[0].VisitKey));
        Assert.NotEqual("완료", WiringRig.Row(result, items[1].VisitKey).Result);
        Assert.False(entering.Input.Ui.Bit.ContainsKey(items[1].Chart) && entering.Input.Ui.Bit[items[1].Chart] == items[1].Memo);
    }

    [Fact(DisplayName = "AC-19601.7 폰 묶음에서 PC 확인이 꼭 필요하면(지금의 거절) 비트를 켜지 않는다")]
    public void NeedPcDoesNotOpen()
    {
        using var rig = new RemoteRig();
        rig.Input.WrapJournal = journal => new AckJournal(journal);
        var items = RemoteRig.People(2);
        var result = WiringRig.Result(rig.Send(rig.Approve(items), 0, 2, items));
        Assert.Equal("E-PHONE-NEED-PC", result.GetProperty("code").GetString());
        Assert.Equal(0, rig.Input.Ui.VisitsOpened);
    }

    [Fact(DisplayName = "AC-19601.7 넣을 사람이 없으면(다 빠졌거나 멈춤만 푸는 묶음) 비트를 켜지 않는다. 넣을 사람이 있는 폰 묶음은 연다")]
    public void NobodyDoesNotOpen()
    {
        using (var rig = new WiringRig())
        {
            var item = Sample.Item(1);
            rig.Visits[WiringRig.Key(item)] = 0;
            rig.Run(item);
            Assert.Equal(0, rig.Ui.VisitsOpened);
        }
        using (var rig = new WiringRig())
        {
            var stuck = Sample.Item(1, checkedByHand: true);
            rig.Reopen().Mark(stuck, JournalState.Writing);
            rig.Visits[WiringRig.Key(stuck)] = 2;
            var (_, result) = rig.Run(stuck);
            Assert.Equal("finished", result.GetProperty("status").GetString());
            Assert.Equal(1, rig.UiOpened);
            Assert.Equal(0, rig.Ui.VisitsOpened);
        }
        using (var rig = new RemoteRig())
        {
            var items = RemoteRig.People(1);
            rig.Send(rig.Approve(items), 0, 1, items);
            Assert.Equal(1, rig.Input.Ui.VisitsOpened);
        }
    }

    // ── AC-19603.1 bit.listPeriod ───────────────────────────

    [Fact(DisplayName = "AC-19603.1 bit.listPeriod는 비트가 꺼져 있거나 내원내역 창이 없으면 오류 대신 from · to가 null이고 idle은 지금처럼 초다. 비트를 켜거나 누르지 않는다")]
    public void ListPeriodWithoutWindow()
    {
        using var rig = new WiringRig { IdleSeconds = () => 240 };
        rig.Ui.Filter = new ListFilter(null, null, null, null, "U차트 내원내역 창이 열려 있지 않습니다");
        var dispatcher = new Dispatcher(CommandTable.LoadEmbedded());
        rig.Register(dispatcher);
        var sink = new ListSink();
        dispatcher.Handle(System.Text.Encoding.UTF8.GetBytes(Requests.Envelope("bit.listPeriod", "{}")), sink);
        JsonElement reply = Assert.Single(sink.Replies);
        Assert.Equal("result", reply.GetProperty("type").GetString());
        Assert.Equal("{\"from\":null,\"to\":null,\"idle\":240}", reply.GetProperty("data").GetRawText());
        Assert.Equal(new[] { "filter" }, rig.Ui.Calls);
    }
}
