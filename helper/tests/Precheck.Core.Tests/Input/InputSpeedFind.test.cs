using System;
using System.Collections.Generic;
using System.Linq;
using Precheck.Core.Input;
using Xunit;

namespace Precheck.Core.Tests.Input;

/// <summary>
/// 환자 찾기 빠르게(memo-input-speed REQ-18301·18302·18303). 가짜 시계와 가짜 내원내역 목록으로 검색 기다림 · 줄 고르기 · 되돌아가기를 본다.
/// 빠른 길이 어긋나면 지금 방식으로 돌아가고, 열린 환자와 진료일이 맞아야 연 것으로 보는 것은 그대로다. 환자는 모두 지어낸 값이다.
/// </summary>
public class InputSpeedFindTests
{
    private const string Chart = "900001";
    private const string Name = "가상환자01";

    private sealed class Clock : IWaitClock
    {
        public long NowMs { get; private set; }

        public void Sleep(int ms) => NowMs += ms;
    }

    /// <summary>줄마다 그 환자의 어느 날이 열리는지 정해 둔 목록. null이면 다른 환자가 열린다.</summary>
    private sealed class RowList : IVisitRowScreen
    {
        private readonly Clock clock;
        private readonly string?[] days;
        private long changeAt = long.MaxValue;
        private (string Chart, string Name, string Work) pending;
        private (string Chart, string Name, string Work) shown = ("900099", "가상환자99", "2026-10-01");

        public RowList(Clock clock, params string?[] days)
        {
            this.clock = clock;
            this.days = days;
        }

        /// <summary>줄을 누른 뒤 화면이 바뀌기까지(ms). 없으면 0.3초.</summary>
        public Func<int, long> Takes { get; set; } = _ => 300;

        /// <summary>처음부터 떠 있는 내원.</summary>
        public void Show(string day) => shown = (Chart, Name, day);

        public string? ShownDay => ReadWorkDate();

        public List<(int Row, int Up)> Opened { get; } = new List<(int Row, int Up)>();
        public DialogState Dialog { get; set; } = DialogState.None;
        public string? KeyError { get; set; }
        public bool Visible { get; set; } = true;

        /// <summary>이때까지는 진료일 칸을 못 읽는다.</summary>
        public long WorkUnreadableUntil { get; set; } = -1;

        /// <summary>줄을 누른 뒤 확인 창이 떠 있는 동안(ms).</summary>
        public int DialogFor { get; set; }

        private long dialogUntil = -1;

        public DialogState ReadDialog() => clock.NowMs < dialogUntil ? DialogState.Dialog : Dialog;

        public bool PressUnsavedRxOk() => false;

        public ChartIdentity ReadIdentity()
        {
            Apply();
            return new ChartIdentity(shown.Chart, shown.Name, null);
        }

        public string? ReadWorkDate()
        {
            Apply();
            return clock.NowMs < WorkUnreadableUntil ? null : shown.Work;
        }

        public void Relocate()
        {
        }

        public bool ListPointVisible() => Visible;

        public string? OpenListRow(int row, int up)
        {
            Opened.Add((row, up));
            dialogUntil = clock.NowMs + DialogFor;
            if (KeyError != null) return KeyError;
            var day = days[row];
            pending = day == null ? ("900098", "가상환자98", "2026-10-02") : (Chart, Name, day);
            changeAt = clock.NowMs + Takes(row);
            return null;
        }

        private void Apply()
        {
            if (clock.NowMs < changeAt) return;
            shown = pending;
            changeAt = long.MaxValue;
        }
    }

    private static string Day(int day) => "2026-10-" + day.ToString("00");

    private static InputPace Pace(params int[] days) =>
        new InputPace(new Dictionary<string, IReadOnlyList<string>> { [Chart] = days.Select(Day).ToArray() });

    private static ChartOpenResult Open(RowList list, Clock clock, PatientRows rows, int day, int fullyVisible = 20) =>
        VisitOpener.OpenRows(list, clock, clock.NowMs, rows, fullyVisible, Chart, Name, Day(day), true);

    private static int[] Rows(RowList list) => list.Opened.Select(opened => opened.Row).ToArray();

    // ── 검색 기다림 ─────────────────────────────────────────

    private static (string Title, bool Early, long Ms) Wait(Func<long, string> title, string before, int? expected)
    {
        var clock = new Clock();
        var wait = SearchWait.Wait(() => title(clock.NowMs), clock, before, expected);
        return (wait.Title, wait.Early, clock.NowMs);
    }

    [Fact(DisplayName = "AC-18301.1 앞사람과 제목이 같아도 DB에서 센 줄 수와 같고 0.3초 그대로면 0.5초에 끝낸다")]
    public void EndsEarlyWhenCountMatches()
    {
        var wait = Wait(_ => "내원내역 - 2명", "내원내역 - 2명", 2);
        Assert.True(wait.Early);
        Assert.Equal("내원내역 - 2명", wait.Title);
        Assert.Equal(500, wait.Ms);
    }

    [Fact(DisplayName = "AC-18301.1 제목이 늦게 그 수로 바뀌면 바뀐 뒤 0.3초를 채워야 끝낸다")]
    public void WaitsForStableTitle()
    {
        var wait = Wait(now => now < 600 ? "내원내역 - 5명" : "내원내역 - 2명", "내원내역 - 5명", 2);
        Assert.Equal("내원내역 - 2명", wait.Title);
        Assert.InRange(wait.Ms, 900, 1000);
    }

    [Theory(DisplayName = "AC-18301.2 줄 수를 모르거나 다르거나 제목을 못 읽으면 지금처럼 1.5초를 기다린다")]
    [InlineData("내원내역 - 2명", null)]
    [InlineData("내원내역 - 2명", 3)]
    [InlineData("", 2)]
    [InlineData("내원내역 - 0명", 0)]
    public void KeepsOldWait(string title, int? expected)
    {
        var wait = Wait(_ => title, title, expected);
        Assert.False(wait.Early);
        Assert.Equal(1500, wait.Ms);
    }

    [Fact(DisplayName = "AC-18301.2 제목이 바뀌고 0.3초 그대로면 지금처럼 0.5초부터 끝내고 일찍 끝낸 것으로 세지 않는다")]
    public void KeepsOldEarlyEnd()
    {
        var wait = Wait(now => now < 150 ? "내원내역 - 5명" : "내원내역 - 2명", "내원내역 - 5명", null);
        Assert.False(wait.Early);
        Assert.Equal("내원내역 - 2명", wait.Title);
        Assert.Equal(500, wait.Ms);
    }

    // ── 되돌아가기 ──────────────────────────────────────────

    private const string NotInRows = "검색된 2줄을 모두 열어봤지만 이 환자의 2026-10-28 내원이 없었습니다. 직접 확인해 주세요.";

    private static ChartOpenResult Find(InputPace? pace, Func<bool, long, ChartOpenResult> attempt)
    {
        var clock = new Clock();
        return PatientFinder.Open(pace, new RowList(clock), clock, attempt);
    }

    [Fact(DisplayName = "AC-18301.3 빠른 길로 모두 열어도 없으면 한 번만 지금 방식으로 다시 하고 나머지 사람도 지금 방식으로 한다")]
    public void FallsBackOnce()
    {
        var pace = Pace(27, 28);
        var asked = new List<bool>();
        ChartOpenResult Attempt(bool fast, long started)
        {
            asked.Add(fast);
            if (fast) pace.UsedFast();
            return ChartOpenResult.Failed(NotInRows);
        }

        Assert.Equal(NotInRows, Find(pace, Attempt).Message);
        Assert.Equal(new[] { true, false }, asked);
        Assert.False(pace.Fast);
        Assert.Equal(1, pace.Redone);

        Find(pace, Attempt);
        Assert.Equal(new[] { true, false, false }, asked);
    }

    [Fact(DisplayName = "AC-18301.3 빠른 길을 쓰지 않았으면 모두 열어도 없을 때 다시 하지 않는다")]
    public void NoRedoWithoutFastPath()
    {
        var pace = Pace(27, 28);
        var asked = 0;
        Find(pace, (_, _) => { asked++; return ChartOpenResult.Failed(NotInRows); });
        Assert.Equal(1, asked);
        Assert.True(pace.Fast);
    }

    [Theory(DisplayName = "AC-18301.3 가려짐 · 초점 잃음 · 시간 지남이면 빠른 길이어도 다시 하지 않는다")]
    [InlineData("U차트 내원내역 목록이 다른 창에 가려져 있습니다. 목록이 보이게 해 주세요.")]
    [InlineData("U차트 내원내역 목록에 키보드 초점을 맞추지 못해 멈췄습니다. 비트 화면을 확인해 주세요.")]
    [InlineData("U차트에서 환자가 열리기를 기다리다 시간이 지났습니다.")]
    [InlineData("검색된 9줄 중 3줄을 열어봤지만 시간이 오래 걸려 멈췄습니다(2026-10-28 내원 못 찾음).")]
    public void NoRedoOnOtherFailures(string message)
    {
        var pace = Pace(27, 28);
        var asked = 0;
        var result = Find(pace, (_, _) => { asked++; pace.UsedFast(); return ChartOpenResult.Failed(message); });
        Assert.Equal(1, asked);
        Assert.Equal(message, result.Message);
        Assert.True(pace.Fast);
    }

    [Fact(DisplayName = "AC-18301.3 저장 안 한 처방이나 칸 못 찾음이면 다시 하지 않는다")]
    public void NoRedoOnUnsavedRxOrUiChanged()
    {
        foreach (var made in new[] { ChartOpenResult.UnsavedRx(NotInRows), ChartOpenResult.UiChanged(NotInRows, new[] { "btnSch" }) })
        {
            var pace = Pace(27, 28);
            var asked = 0;
            var result = Find(pace, (_, _) => { asked++; pace.UsedFast(); return made; });
            Assert.Equal(1, asked);
            Assert.Same(made, result);
        }
    }

    [Fact(DisplayName = "AC-18301.3 재료가 없으면(pace 없음) 지금 방식 한 번이다")]
    public void WithoutPaceIsSlow()
    {
        var asked = new List<bool>();
        Find(null, (fast, _) => { asked.Add(fast); return ChartOpenResult.Failed(NotInRows); });
        Assert.Equal(new[] { false }, asked);
    }

    [Fact(DisplayName = "AC-18301.3 일찍 끝낸 검색 · 앞 검색 다시 쓰기도 저마다 되돌아가게 한다")]
    public void EachFastPathFallsBack()
    {
        foreach (var use in new Action<InputPace>[] { pace => pace.CountSearch(true), pace => pace.CountReuse() })
        {
            var pace = Pace(27, 28);
            var asked = new List<bool>();
            Find(pace, (fast, _) =>
            {
                asked.Add(fast);
                if (fast) use(pace);
                return ChartOpenResult.Failed(NotInRows);
            });
            Assert.Equal(new[] { true, false }, asked);
        }

        // 다 기다린 검색은 빠른 길이 아니다
        var slow = Pace(27, 28);
        var once = 0;
        Find(slow, (_, _) => { once++; slow.CountSearch(false); return ChartOpenResult.Failed(NotInRows); });
        Assert.Equal(1, once);
    }

    [Theory(DisplayName = "AC-18301.3 한 사람에게 쓰는 150초는 두 번을 합쳐 세고, 이미 넘었으면 다시 하지 않는다")]
    [InlineData(100000, 2)]
    [InlineData(149000, 1)]
    [InlineData(150001, 1)]
    public void SharesPersonLimit(int firstTook, int attempts)
    {
        var clock = new Clock();
        clock.Sleep(5000);
        var pace = Pace(27, 28);
        var starts = new List<long>();
        PatientFinder.Open(pace, new RowList(clock), clock, (_, started) =>
        {
            starts.Add(started);
            pace.UsedFast();
            clock.Sleep(firstTook);
            return ChartOpenResult.Failed(NotInRows);
        });
        Assert.Equal(Enumerable.Repeat(5000L, attempts), starts);
        Assert.False(pace.Fast);
        Assert.Equal(attempts - 1, pace.Redone);
    }

    // ── 늦게 열리는 줄 ──────────────────────────────────────

    [Theory(DisplayName = "AC-18301.4 같은 환자의 다른 날이 떠 있어도 줄이 열리기를 6초까지 기다린다")]
    [InlineData(2600)]
    [InlineData(5800)]
    public void WaitsForLateRow(int takes)
    {
        var clock = new Clock();
        var pace = Pace(5, 12);
        pace.Learn(VisitOrder.OldestFirst);
        var list = new RowList(clock, Day(5), Day(12)) { Takes = _ => takes };
        list.Show(Day(5));
        var began = clock.NowMs;
        Assert.Equal(ChartOpenKind.Opened, Open(list, clock, new PatientRows(2, pace, Chart), 12).Kind);
        Assert.Equal(new[] { 1 }, Rows(list));
        Assert.Equal(Day(12), list.ShownDay);
        // 진료일이 뜬 뒤 0.7초 그대로인 것을 보고 연 것으로 본다
        Assert.InRange(clock.NowMs - began, takes + 700, takes + 1100);
    }

    [Fact(DisplayName = "AC-18301.4 확인 창이 잠깐 떴다 닫혀도 줄을 누른 뒤 6초를 채운다")]
    public void WaitsForLateRowAfterDialog()
    {
        var clock = new Clock();
        var pace = Pace(5, 12);
        pace.Learn(VisitOrder.OldestFirst);
        var list = new RowList(clock, Day(5), Day(12)) { Takes = _ => 5800, DialogFor = 300 };
        list.Show(Day(5));
        Assert.Equal(ChartOpenKind.Opened, Open(list, clock, new PatientRows(2, pace, Chart), 12).Kind);
        Assert.Equal(new[] { 1 }, Rows(list));
        Assert.Equal(Day(12), list.ShownDay);
    }

    [Fact(DisplayName = "AC-18301.4 다른 환자가 떠 있을 때도 6초(확인 창이 금방 닫혀도), 확인 창이 닫힌 뒤에는 4초까지 줄이 열리기를 기다린다")]
    public void WaitsForLateRowOverOtherPatient()
    {
        foreach (var (takes, dialog) in new[] { (5800, 0), (5800, 300), (6800, 3000) })
        {
            var clock = new Clock();
            var list = new RowList(clock, Day(5)) { Takes = _ => takes, DialogFor = dialog };
            Assert.Equal(ChartOpenKind.Opened, Open(list, clock, new PatientRows(1, Pace(5), Chart), 5).Kind);
        }
    }

    [Theory(DisplayName = "AC-18301.4 진료일을 못 읽는 동안은 멎은 것으로 치지 않고, 읽힌 때부터 2초를 다시 센다")]
    [InlineData(3000, true)]
    [InlineData(20000, false)]
    public void UnreadableDayIsNotStill(long until, bool settled)
    {
        var clock = new Clock();
        var list = new RowList(clock, Day(5)) { WorkUnreadableUntil = until };
        Assert.Equal(settled, ScreenSettle.Wait(list, clock));
        if (settled) Assert.InRange(clock.NowMs, until + 2000, until + 2400);
        else Assert.InRange(clock.NowMs, 10000, 10300);
    }

    [Fact(DisplayName = "AC-18301.4 묶음 재료가 없는 꼴은 지금처럼 2.5초다")]
    public void OldFormKeepsWait()
    {
        var clock = new Clock();
        var list = new RowList(clock, Day(5));
        list.Show(Day(5));
        var began = clock.NowMs;
        Open(list, clock, new PatientRows(1, null, Chart), 5);
        Assert.InRange(clock.NowMs - began, 2500, 2700);
    }

    [Fact(DisplayName = "AC-18301.4 되돌아가기 전에 화면이 2초 그대로인지 본다: 늦게 바뀌는 중이면 바뀐 뒤 다시 센다")]
    public void SettlesBeforeRedo()
    {
        var clock = new Clock();
        var pace = Pace(5, 12);
        var list = new RowList(clock, Day(5), Day(12)) { Takes = _ => 1500 };
        list.Show(Day(5));
        long redoAt = -1;
        PatientFinder.Open(pace, list, clock, (fast, _) =>
        {
            if (!fast)
            {
                redoAt = clock.NowMs;
                return ChartOpenResult.Opened("ok");
            }
            pace.UsedFast();
            list.OpenListRow(1, 0);
            return ChartOpenResult.Failed(NotInRows);
        });
        Assert.InRange(redoAt, 3500, 3900);
        Assert.Equal(Day(12), list.ShownDay);
    }

    [Fact(DisplayName = "AC-18301.4 확인 창이 떠 있거나 화면이 10초 안에 멎지 않으면 다시 하지 않고 못 찾은 것으로 끝낸다")]
    public void NoRedoWhileScreenMoves()
    {
        var clock = new Clock();
        var pace = Pace(5, 12);
        var list = new RowList(clock, Day(5)) { Dialog = DialogState.Dialog };
        var asked = 0;
        var result = PatientFinder.Open(pace, list, clock, (_, _) => { asked++; pace.UsedFast(); return ChartOpenResult.Failed(NotInRows); });
        Assert.Equal(1, asked);
        Assert.Equal(NotInRows, result.Message);
        Assert.False(pace.Fast);
        Assert.Equal(0, pace.Redone);
        Assert.InRange(clock.NowMs, 10000, 10300);
    }

    [Theory(DisplayName = "AC-18301.5 여는 때의 내원내역 기간이 묶음을 시작한 때와 같아야 빠른 길 재료가 맞다")]
    [InlineData("2026-10-01", "2026-10-31", true)]
    [InlineData("2026-10-01", "2026-10-30", false)]
    [InlineData("2026-09-30", "2026-10-31", false)]
    [InlineData(null, null, false)]
    public void KnowsItsPeriod(string? from, string? to, bool covers) =>
        Assert.Equal(covers, new InputPace(null, "2026-10-01", "2026-10-31").Covers(from, to));

    // ── 맞는 날짜 줄부터 ────────────────────────────────────

    [Fact(DisplayName = "AC-18302.1 차례를 모르면 맨 위 줄부터 열어 배우고(최근 먼저), 다음 사람부터 맞는 줄을 먼저 연다")]
    public void LearnsNewestFirst()
    {
        var clock = new Clock();
        var pace = Pace(5, 12, 19, 26);
        var list = new RowList(clock, Day(26), Day(19), Day(12), Day(5));
        Assert.Equal(ChartOpenKind.Opened, Open(list, clock, new PatientRows(4, pace, Chart), 5).Kind);
        // 맨 위 줄 하나로 차례를 알았으므로 남은 줄을 건너뛰어 맨 아래로 간다
        Assert.Equal(new[] { 0, 3 }, Rows(list));
        Assert.Equal(VisitOrder.NewestFirst, pace.Order);

        var next = new RowList(clock, Day(26), Day(19), Day(12), Day(5));
        Assert.Equal(ChartOpenKind.Opened, Open(next, clock, new PatientRows(4, pace, Chart), 12).Kind);
        Assert.Equal(new[] { 2 }, Rows(next));
    }

    [Fact(DisplayName = "AC-18302.1 옛날 먼저인 목록도 맨 위 줄로 배운다")]
    public void LearnsOldestFirst()
    {
        var clock = new Clock();
        var pace = Pace(5, 12, 19, 26);
        var list = new RowList(clock, Day(5), Day(12), Day(19), Day(26));
        Assert.Equal(ChartOpenKind.Opened, Open(list, clock, new PatientRows(4, pace, Chart), 26).Kind);
        Assert.Equal(new[] { 0, 3 }, Rows(list));
        Assert.Equal(VisitOrder.OldestFirst, pace.Order);
    }

    [Fact(DisplayName = "AC-18302.1 가운데 줄처럼 두 차례가 같은 날이면 배우지 않는다")]
    public void DoesNotLearnFromAmbiguousRow()
    {
        var pace = Pace(5, 12, 19);
        var rows = new PatientRows(3, pace, Chart);
        rows.Note(1, Day(12));
        Assert.Equal(VisitOrder.Unknown, pace.Order);
    }

    [Fact(DisplayName = "AC-18302.2 짐작한 줄에서 다른 날이 열리면 더 짐작하지 않고 안 연 줄을 위에서부터 한 번씩만 연다")]
    public void StopsGuessingAfterMiss()
    {
        var clock = new Clock();
        var pace = Pace(5, 12, 19, 26);
        pace.Learn(VisitOrder.NewestFirst);
        var list = new RowList(clock, Day(12), Day(26), Day(5), Day(19));
        Assert.Equal(ChartOpenKind.Opened, Open(list, clock, new PatientRows(4, pace, Chart), 19).Kind);
        Assert.Equal(new[] { 1, 0, 2, 3 }, Rows(list));
        Assert.Equal(VisitOrder.Off, pace.Order);

        var next = new RowList(clock, Day(26), Day(19), Day(12), Day(5));
        Open(next, clock, new PatientRows(4, pace, Chart), 5);
        Assert.Equal(new[] { 0, 1, 2, 3 }, Rows(next));
    }

    [Fact(DisplayName = "AC-18302.3 내원 수가 줄 수와 다르거나 모르면 맨 위부터 차례로 연다")]
    public void OpensInOrderWhenCountsDiffer()
    {
        var clock = new Clock();
        foreach (var pace in new[] { Pace(5, 26), new InputPace(null), null })
        {
            pace?.Learn(VisitOrder.NewestFirst);
            var list = new RowList(clock, Day(26), Day(19), Day(12), Day(5));
            Assert.Equal(ChartOpenKind.Opened, Open(list, clock, new PatientRows(4, pace, Chart), 5).Kind);
            Assert.Equal(new[] { 0, 1, 2, 3 }, Rows(list));
        }
    }

    [Fact(DisplayName = "AC-18302.3 짐작한 줄이어도 다른 환자가 열리면 연 것으로 보지 않는다")]
    public void GuessedRowMustMatchPatient()
    {
        var clock = new Clock();
        var pace = Pace(5, 12);
        pace.Learn(VisitOrder.NewestFirst);
        var list = new RowList(clock, null, null);
        var result = Open(list, clock, new PatientRows(2, pace, Chart), 12);
        Assert.Equal(ChartOpenKind.Failed, result.Kind);
        Assert.Equal("검색된 2줄을 모두 열어봤지만 이 환자의 2026-10-12 내원이 없었습니다. 직접 확인해 주세요.", result.Message);
        Assert.True(pace.TakeUsed());
    }

    [Fact(DisplayName = "AC-18302.3 한 화면 넘는 줄을 짐작으로 열었으면 다음 줄은 ↑로 첫 줄까지 올린 뒤 내려간다")]
    public void ScrollsBackAfterGuess()
    {
        var clock = new Clock();
        var pace = Pace(5, 12, 19, 26);
        pace.Learn(VisitOrder.NewestFirst);
        var list = new RowList(clock, Day(26), Day(5), Day(19), Day(12));
        Open(list, clock, new PatientRows(4, pace, Chart), 5, fullyVisible: 2);
        Assert.Equal(new[] { (3, 0), (0, 3), (1, 0) }, list.Opened);
    }

    [Fact(DisplayName = "AC-18302.3 화면이 그대로인 줄의 날짜로는 차례를 배우지 않는다(늦게 열린 줄일 수 있다)")]
    public void DoesNotLearnFromUnchangedScreen()
    {
        var clock = new Clock();
        var pace = Pace(5, 26);
        var rows = new PatientRows(2, pace, Chart);
        var stuck = new RowList(clock, Day(5), Day(5));
        Open(stuck, clock, rows, 12);
        // 첫 줄은 화면이 바뀌며 열렸고(5일), 둘째 줄은 화면이 그대로다
        Assert.Equal(new[] { 0, 1 }, Rows(stuck));
        Assert.Equal(VisitOrder.OldestFirst, pace.Order);
    }

    // ── 앞에서 찾은 목록 다시 쓰기 ──────────────────────────

    [Fact(DisplayName = "AC-18303.2 앞에서 연 줄의 진료일을 기억해 맞는 줄을 바로 연다")]
    public void OpensRememberedRow()
    {
        var clock = new Clock();
        var rows = new PatientRows(3, null, Chart);
        var list = new RowList(clock, Day(26), Day(19), Day(5));
        Open(list, clock, rows, 5);
        Assert.Equal(new[] { 0, 1, 2 }, Rows(list));
        Open(list, clock, rows, 19);
        Assert.Equal(new[] { 0, 1, 2, 1 }, Rows(list));
    }

    [Fact(DisplayName = "AC-18303.2 앞 목록을 다시 쓸 때도 한 화면 넘는 줄에 있었으면 ↑로 첫 줄까지 올린 뒤 내려간다")]
    public void ScrollsBackOnReuse()
    {
        var clock = new Clock();
        var pace = Pace(5, 12, 19, 26);
        pace.Learn(VisitOrder.NewestFirst);
        var rows = new PatientRows(4, pace, Chart);
        var list = new RowList(clock, Day(26), Day(19), Day(12), Day(5));
        Open(list, clock, rows, 5, fullyVisible: 2);
        Open(list, clock, rows, 26, fullyVisible: 2);
        Assert.Equal(new[] { (3, 0), (0, 3) }, list.Opened);
    }

    [Fact(DisplayName = "AC-18303.2 다른 날인 줄 알고 있는 줄은 다시 열지 않고 안 연 줄만 연다")]
    public void SkipsKnownRows()
    {
        var clock = new Clock();
        var rows = new PatientRows(3, null, Chart);
        var list = new RowList(clock, Day(5), Day(19), Day(26));
        Open(list, clock, rows, 5);
        Open(list, clock, rows, 26);
        Assert.Equal(new[] { 0, 1, 2 }, Rows(list));
    }

    [Theory(DisplayName = "AC-18303.2 창 · 검색칸 글 · 제목 · 기간이 모두 같을 때만 앞 검색을 다시 쓴다")]
    [InlineData("900001", 11, "내원내역 - 2명", "900001", "2026-10-01~2026-10-31", true)]
    [InlineData("900002", 11, "내원내역 - 2명", "900001", "2026-10-01~2026-10-31", false)]
    [InlineData("900001", 12, "내원내역 - 2명", "900001", "2026-10-01~2026-10-31", false)]
    [InlineData("900001", 11, "내원내역 - 3명", "900001", "2026-10-01~2026-10-31", false)]
    [InlineData("900001", 11, "내원내역 - 2명", "900002", "2026-10-01~2026-10-31", false)]
    [InlineData("900001", 11, "내원내역 - 2명", "", "2026-10-01~2026-10-31", false)]
    [InlineData("900001", 11, "내원내역 - 2명", "900001", "2026-10-01~2026-10-30", false)]
    public void ReusesOnlySameSearch(string chart, long window, string title, string box, string period, bool same)
    {
        var last = new LastSearch("900001", 11, "내원내역 - 2명", "2026-10-01~2026-10-31", new PatientRows(2, null, Chart));
        Assert.Equal(same, last.Matches(chart, window, title, box, period));
    }

    [Fact(DisplayName = "AC-18303.2 제목을 못 읽었으면 앞 검색을 다시 쓰지 않는다")]
    public void DoesNotReuseBlankTitle()
    {
        var last = new LastSearch("900001", 11, "", "p", new PatientRows(2, null, Chart));
        Assert.False(last.Matches("900001", 11, "", "900001", "p"));
    }
}
