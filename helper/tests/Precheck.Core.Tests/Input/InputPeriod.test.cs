using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using Precheck.Core.Input;
using Xunit;

namespace Precheck.Core.Tests.Input;

/// <summary>
/// 내원내역 날짜 저절로 맞추기(input-period REQ-19101 · REQ-19102). 날짜 칸과 비트 화면은 가짜이고 환자는 모두 지어낸 값이다.
/// 진짜 윈도우 날짜 칸은 Precheck.Windows.Tests의 InputPeriod.test.cs가 GitHub 컴퓨터에서 본다.
/// </summary>
public class InputPeriodTests
{
    private const int Left = 0x25, Up = 0x26, Right = 0x27, Down = 0x28;

    private sealed class Clock : IWaitClock
    {
        public long NowMs { get; set; }

        public void Sleep(int ms) => NowMs += ms;
    }

    /// <summary>
    /// 윈도우 날짜 칸 흉내(2026-12-23 진짜 칸으로 견줌): 오른쪽 키는 연 → 월 → 일 → 연으로 돌고, 위 · 아래는 그 자리 안에서 돈다. 아무도 안 누른 칸은
    /// 자리가 없어(None) 위 · 아래가 안 먹고 오른쪽 키에 '연'이 된다. 달을 치면 없는 날은 그 달 끝날이 된다(Strict면 받지 않음). Max 뒤의 날은 받지 않는다.
    /// </summary>
    private sealed class Cell : IDateCell
    {
        public Cell(string day, int field = 2)
        {
            Now = DateTime.ParseExact(day, "yyyy-MM-dd", CultureInfo.InvariantCulture);
            Field = field;
        }

        public DateTime Now { get; private set; }
        public int Field { get; private set; }
        public const int None = -1;
        public bool Strict { get; set; }

        /// <summary>이 번째 읽기부터 답이 없는 횟수(비트가 바쁨).</summary>
        public int BusyReads { get; set; }
        public DateTime Max { get; set; } = new DateTime(9998, 12, 31);
        public string Format { get; set; } = "yyyy-MM-dd";
        public List<string> Sent { get; } = new List<string>();
        public List<string> Shown { get; } = new List<string>();
        public Action? Changed { get; set; }

        /// <summary>이 번째 키부터 답이 없다(다른 창이 떴거나 멈춤). 0이면 늘 답한다.</summary>
        public int DeadFrom { get; set; }

        public string? Text() => Sent.Count > 0 && BusyReads-- > 0 ? null : Shown1();

        private string Shown1() => Now.ToString(Format, CultureInfo.InvariantCulture);

        public bool Key(int vk)
        {
            Sent.Add(vk == Up ? "up" : vk == Down ? "down" : vk == Right ? "right" : vk == Left ? "left" : "?");
            if (Dead) return false;
            if (vk == Right) Field = (Field + 1) % 3;
            else if (vk == Left) Field = (Field + 2) % 3;
            else if (Field != None) Turn(vk == Up ? 1 : -1);
            return true;
        }

        public bool Chars(string digits)
        {
            Sent.Add(digits);
            if (Dead) return false;
            if (Field == None) return true;
            var n = int.Parse(digits, CultureInfo.InvariantCulture);
            var (year, month) = (Field == 0 ? n : Now.Year, Field == 1 ? n : Now.Month);
            var day = Field == 2 ? n : Strict || month < 1 || month > 12 ? Now.Day : Math.Min(Now.Day, DateTime.DaysInMonth(year, month));
            Take(year, month, day);
            return true;
        }

        private bool Dead => DeadFrom > 0 && Sent.Count >= DeadFrom;

        private void Turn(int by)
        {
            var days = DateTime.DaysInMonth(Now.Year, Now.Month);
            if (Field == 2) Take(Now.Year, Now.Month, (Now.Day - 1 + by + days) % days + 1);
            else if (Field == 1)
            {
                var month = (Now.Month - 1 + by + 12) % 12 + 1;
                Take(Now.Year, month, Math.Min(Now.Day, DateTime.DaysInMonth(Now.Year, month)));
            }
            else Take(Now.Year + by, Now.Month, Math.Min(Now.Day, DateTime.DaysInMonth(Now.Year + by, Now.Month)));
        }

        private void Take(int year, int month, int day)
        {
            if (month < 1 || month > 12 || day < 1 || day > DateTime.DaysInMonth(year, month)) return;
            var next = new DateTime(year, month, day);
            if (next > Max || next == Now) return;
            Now = next;
            Shown.Add(Shown1());
            Changed?.Invoke();
        }
    }

    private static bool Set(Cell cell, string day, bool isEnd = true) => PeriodTyper.Set(cell, day, isEnd, new Clock());

    private static bool SetPeriod(Cell from, Cell to, string first, string last) => PeriodTyper.SetPeriod(from, to, first, last, new Clock());

    // ── 날짜 칸 하나 ─────────────────────────────────────────

    [Theory(DisplayName = "AC-19101.4 고른 자리가 연 · 월 · 일 어디든 그날이 된다")]
    [InlineData("2026-12-23", "2026-12-21")]
    [InlineData("2026-12-23", "2026-12-30")]
    [InlineData("2026-12-01", "2026-11-30")]
    [InlineData("2026-10-31", "2026-02-28")]
    [InlineData("2026-11-30", "2026-10-31")]
    [InlineData("2026-12-29", "2027-01-02")]
    [InlineData("2027-01-02", "2026-12-29")]
    [InlineData("2027-03-31", "2028-02-29")]
    public void SetsFromAnyField(string now, string want)
    {
        foreach (var isEnd in new[] { true, false })
        {
            for (var field = Cell.None; field < 3; field++)
            {
                foreach (var strict in new[] { true, false })
                {
                    var cell = new Cell(now, field) { Strict = strict };
                    Assert.True(Set(cell, want, isEnd), field + " " + isEnd + " " + strict);
                    Assert.Equal(want, cell.Text());
                }
            }
        }
    }

    [Fact(DisplayName = "AC-19101.4 이미 그날이면 키를 보내지 않는다")]
    public void SameDaySendsNothing()
    {
        var cell = new Cell("2026-12-23");
        Assert.True(Set(cell, "2026-12-23"));
        Assert.Empty(cell.Sent);
    }

    [Theory(DisplayName = "AC-19101.4 오른쪽을 세 번 누른 뒤 시작은 앞으로 · 끝은 뒤로 한 칸 움직여 자리를 알아내고, 다른 자리만 넣는다. 아무도 안 누른 칸도 한 해가 튀지 않는다")]
    [InlineData(Cell.None)]
    [InlineData(2)]
    public void ProbesOutward(int field)
    {
        var start = new Cell("2026-12-23", field);
        Assert.True(Set(start, "2026-12-15", isEnd: false));
        Assert.Equal(new[] { "right", "right", "right", "down", "15" }, start.Sent);
        Assert.Equal(new[] { "2026-12-22", "2026-12-15" }, start.Shown);
        var end = new Cell("2026-12-23", field);
        Assert.True(Set(end, "2026-12-15", isEnd: true));
        Assert.Equal(new[] { "2026-12-24", "2026-12-15" }, end.Shown);
    }

    [Fact(DisplayName = "AC-19101.4 달이나 해를 바꾼 뒤에도 '일' 자리에 두고 끝내, 다음에 맞출 때 하루만 움직여 본다")]
    public void EndsOnDay()
    {
        foreach (var isEnd in new[] { true, false })
        {
            var cell = new Cell("2026-12-23");
            Assert.True(Set(cell, "2027-01-05", isEnd));
            Assert.Equal(2, cell.Field);
            Assert.True(Set(cell, "2026-12-30", isEnd));
            Assert.Equal(2, cell.Field);
        }
    }

    [Fact(DisplayName = "AC-19101.4 비트가 바빠 칸 글을 잠깐 못 읽으면 기다렸다가 이어 하고, 끝내 못 읽으면 키를 더 보내지 않는다")]
    public void WaitsWhileBusy()
    {
        var slow = new Cell("2026-12-23") { BusyReads = 50 };
        Assert.True(Set(slow, "2026-12-21"));
        var never = new Cell("2026-12-23") { BusyReads = int.MaxValue };
        Assert.False(Set(never, "2026-12-21"));
        Assert.Equal(new[] { "right", "right", "right", "down" }, never.Sent.Select(key => key == "up" ? "down" : key));
    }

    [Fact(DisplayName = "AC-19101.4 넣다가 칸 글이 날짜가 아니게 되면 다른 차례로도 해 보지 않는다")]
    public void StopsWhenTextTurnsOdd()
    {
        var cell = new Cell("2026-12-23");
        cell.Changed = () => cell.Format = "'?'";
        Assert.False(Set(cell, "2026-12-21"));
        Assert.Equal(4, cell.Sent.Count);
    }

    [Fact(DisplayName = "AC-19101.4 날짜 뒤에 요일이 붙은 칸도 맞춘다")]
    public void WeekdaySuffix()
    {
        var cell = new Cell("2026-12-23") { Format = "yyyy-MM-dd (ddd)" };
        Assert.True(Set(cell, "2026-12-21"));
        Assert.StartsWith("2026-12-21", cell.Text(), StringComparison.Ordinal);
    }

    [Fact(DisplayName = "AC-19101.4 앞날을 못 넣는 칸이면 다른 차례로 한 번 더 해 넣는다")]
    public void OtherOrderWhenFutureIsRefused()
    {
        for (var field = Cell.None; field < 3; field++)
        {
            var cell = new Cell("2026-12-29", field) { Max = new DateTime(2027, 1, 3) };
            Assert.True(Set(cell, "2027-01-02"), field.ToString(CultureInfo.InvariantCulture));
            Assert.Equal("2027-01-02", cell.Text());
        }
    }

    [Fact(DisplayName = "AC-19101.4 끝내 못 넣는 날이면 false이고 그날이 아니다")]
    public void RefusedDayFails()
    {
        var cell = new Cell("2026-12-23") { Max = new DateTime(2026, 12, 23) };
        Assert.False(Set(cell, "2026-12-30"));
        Assert.NotEqual("2026-12-30", cell.Text());
    }

    [Fact(DisplayName = "AC-19101.4 보이는 글이 yyyy-MM-dd로 시작하지 않으면 키를 하나도 보내지 않는다")]
    public void UnknownFormatIsLeftAlone()
    {
        var cell = new Cell("2026-12-23") { Format = "yyyy/MM/dd dddd" };
        Assert.False(Set(cell, "2026-12-21"));
        Assert.Empty(cell.Sent);
        Assert.False(Set(new Cell("2026-12-23"), "12-21"));
    }

    [Theory(DisplayName = "AC-19101.4 AC-19101.6 키를 받지 않으면 그 자리에서 끝낸다")]
    [InlineData(1)]
    [InlineData(4)]
    [InlineData(5)]
    [InlineData(6)]
    public void StopsWhenNoAnswer(int deadFrom)
    {
        var cell = new Cell("2026-10-31") { DeadFrom = deadFrom };
        Assert.False(Set(cell, "2027-02-15"));
        Assert.Equal(deadFrom, cell.Sent.Count);
    }

    // ── 두 칸 ───────────────────────────────────────────────

    [Theory(DisplayName = "AC-19101.5 어느 쪽으로 옮겨도 두 칸이 맞고, 막 띄운 칸이든 일 자리든 넣는 동안 시작이 끝보다 늦어지지 않는다")]
    [InlineData("2026-12-21", "2026-12-21", "2026-12-22", "2026-12-22")]
    [InlineData("2026-12-23", "2026-12-23", "2026-12-21", "2026-12-22")]
    [InlineData("2026-12-01", "2026-12-05", "2026-12-10", "2026-12-20")]
    [InlineData("2026-12-20", "2026-12-25", "2026-12-10", "2026-12-12")]
    [InlineData("2026-11-10", "2026-11-12", "2026-12-21", "2026-12-22")]
    [InlineData("2027-01-04", "2027-01-05", "2026-12-28", "2026-12-28")]
    [InlineData("2026-12-28", "2026-12-28", "2027-01-04", "2027-01-05")]
    [InlineData("2026-11-20", "2026-12-05", "2026-11-25", "2026-11-26")]
    [InlineData("2026-10-20", "2026-10-30", "2026-11-02", "2026-11-03")]
    [InlineData("2026-10-30", "2026-10-30", "2026-11-02", "2026-11-03")]
    [InlineData("2026-10-31", "2026-10-31", "2026-11-02", "2026-11-03")]
    [InlineData("2026-12-31", "2026-12-31", "2027-01-02", "2027-01-02")]
    [InlineData("2026-12-31", "2026-12-31", "2026-12-31", "2027-01-02")]
    [InlineData("2026-10-01", "2026-10-01", "2026-09-29", "2026-09-30")]
    [InlineData("2026-10-01", "2026-10-01", "2026-09-29", "2026-10-01")]
    [InlineData("2027-01-31", "2027-01-31", "2027-02-27", "2027-02-28")]
    [InlineData("2026-12-01", "2026-12-31", "2026-11-30", "2026-12-01")]
    public void NeverCrosses(string from, string to, string first, string last)
    {
        foreach (var field in new[] { Cell.None, 2 })
        {
            var start = new Cell(from, field);
            var end = new Cell(to, field);
            void Look()
            {
                Assert.True(start.Now <= end.Now, start.Now + " ~ " + end.Now);
                // 아무도 안 누른 칸의 '연'이 튀던 것(독립 검토): 바라는 날 · 지금 날의 해를 벗어나지 않는다
                Assert.InRange(end.Now.Year, 2026, 2027);
                Assert.InRange(start.Now.Year, 2026, 2027);
            }
            start.Changed = Look;
            end.Changed = Look;
            Assert.True(SetPeriod(start, end, first, last));
            Assert.Equal((first, last), (start.Text(), end.Text()));
        }
    }

    [Fact(DisplayName = "AC-19101.5 이미 맞는 칸은 건드리지 않는다")]
    public void LeavesTheRightCell()
    {
        var start = new Cell("2026-12-22");
        var end = new Cell("2026-12-23");
        Assert.True(SetPeriod(start, end, "2026-12-21", "2026-12-23"));
        Assert.Empty(end.Sent);
    }

    [Fact(DisplayName = "AC-19101.5 앞 칸을 못 맞추면 뒤 칸은 건드리지 않는다")]
    public void FirstFailureStops()
    {
        var start = new Cell("2026-12-22") { DeadFrom = 1 };
        var end = new Cell("2026-12-23");
        Assert.False(SetPeriod(start, end, "2026-12-20", "2026-12-21"));
        Assert.Empty(end.Sent);
    }

    // ── 묶음 ────────────────────────────────────────────────

    private static ListFilter Period(string? from, string? to, string? error = null, string code = "") => new ListFilter(from, to, code, false, error);

    private static InputItem On(int n, string date) => Sample.Item(n, date: date, visitKey: "v" + n);

    [Fact(DisplayName = "AC-19101.1 묶음의 첫날 ~ 끝날로 한 번 맞추고 다시 읽은 뒤 이어서 넣는다")]
    public void SetsThePeriodThenWrites()
    {
        var rig = new RunnerRig();
        rig.Ui.Filter = Period("2026-12-23", "2026-12-23");
        rig.Ui.SetPeriod = (from, to) =>
        {
            rig.Ui.Filter = Period(from, to);
            return null;
        };
        var outcome = rig.Run(new[] { On(1, "2026-12-22"), On(2, "2026-12-20"), On(3, "2026-12-21") });
        Assert.Equal(InputStatus.Finished, outcome.Status);
        Assert.All(outcome.Results, result => Assert.Equal(InputResults.Done, result.Result));
        Assert.Equal(new[] { ("2026-12-20", "2026-12-22") }, rig.Ui.Periods);
        Assert.True(rig.Ui.Calls.IndexOf("set-period") < rig.Ui.Calls.IndexOf("open"));
        Assert.True(rig.Ui.Pace!.Covers("2026-12-20", "2026-12-22"));
    }

    [Fact(DisplayName = "AC-19101.1 시작일이 종료일보다 늦게 되어 있어도 맞춘다")]
    public void FixesReversedPeriod()
    {
        var rig = new RunnerRig();
        rig.Ui.Filter = ChartRules.ListPeriod("2026-12-23", "2026-12-20", "");
        Assert.NotNull(rig.Ui.Filter.Error);
        rig.Ui.SetPeriod = (from, to) =>
        {
            rig.Ui.Filter = Period(from, to);
            return null;
        };
        Assert.Equal(InputStatus.Finished, rig.Run(new[] { On(1, "2026-12-22") }).Status);
    }

    [Fact(DisplayName = "AC-19101.2 이미 묶음 기간 그대로면 건드리지 않는다")]
    public void SamePeriodIsLeftAlone()
    {
        var rig = new RunnerRig();
        rig.Ui.Filter = Period("2026-12-21", "2026-12-22");
        Assert.Equal(InputStatus.Finished, rig.Run(new[] { On(1, "2026-12-22"), On(2, "2026-12-21") }).Status);
        Assert.Empty(rig.Ui.Periods);
    }

    [Fact(DisplayName = "AC-19101.2 창이 없거나 기간을 못 읽으면 맞추지 않고 지금 문구로 멈춘다")]
    public void UnreadablePeriodIsNotSet()
    {
        var rig = new RunnerRig();
        rig.Ui.Filter = Period(null, null, "U차트 내원내역 창이 열려 있지 않습니다");
        var outcome = rig.Run(new[] { On(1, "2026-12-22") });
        Assert.Equal(InputStatus.Stopped, outcome.Status);
        Assert.StartsWith("U차트 내원내역 창의 조회 기간을 읽지 못했습니다.", outcome.Reason, StringComparison.Ordinal);
        Assert.Empty(rig.Ui.Periods);
    }

    [Fact(DisplayName = "AC-19101.3 맞추지 못하면 아무도 열지 않고 지금 문구 끝에 까닭을 붙여 멈춘다. 한 번만 해 본다")]
    public void FailureStopsWithReason()
    {
        var rig = new RunnerRig();
        rig.Ui.Filter = Period("2026-12-23", "2026-12-23");
        rig.Ui.SetPeriod = (_, _) => "비트에 다른 창이 떠 있습니다";
        var outcome = rig.Run(new[] { On(1, "2026-12-22") });
        Assert.Equal(InputStatus.Stopped, outcome.Status);
        Assert.StartsWith("기간이 다릅니다.", outcome.Reason, StringComparison.Ordinal);
        Assert.EndsWith("\n(저절로 맞추지 못했습니다: 비트에 다른 창이 떠 있습니다)", outcome.Reason, StringComparison.Ordinal);
        Assert.Single(rig.Ui.Periods);
        Assert.Equal(0, rig.Ui.Opens);
    }

    [Fact(DisplayName = "AC-19101.3 맞추다 멈췄는데 읽은 기간은 묶음을 담고 있으면 '날짜를 맞추다 멈췄습니다'로 멈춘다")]
    public void HalfSetStops()
    {
        var rig = new RunnerRig();
        rig.Ui.Filter = Period("2026-12-23", "2026-12-23");
        rig.Ui.SetPeriod = (from, _) =>
        {
            rig.Ui.Filter = Period(from, "2026-12-23");
            return "가짜 까닭";
        };
        var outcome = rig.Run(new[] { On(1, "2026-12-22") });
        Assert.Equal(InputStatus.Stopped, outcome.Status);
        Assert.Equal("U차트 내원내역 날짜를 맞추다 멈췄습니다.\n(저절로 맞추지 못했습니다: 가짜 까닭)", outcome.Reason);
        Assert.Equal(0, rig.Ui.Opens);
    }

    [Fact(DisplayName = "AC-19101.7 날짜를 맞추는 동안 [멈추기]를 누르면 아무도 열지 않고 멈춘 것으로 끝낸다")]
    public void StopWhileSetting()
    {
        var rig = new RunnerRig();
        rig.Ui.Filter = Period("2026-12-23", "2026-12-23");
        rig.Ui.SetPeriod = (_, _) =>
        {
            rig.Stop = true;
            return "가짜 까닭";
        };
        var outcome = rig.Run(new[] { On(1, "2026-12-22") });
        Assert.Equal(InputStatus.Stopped, outcome.Status);
        Assert.Null(outcome.Reason);
        Assert.Equal(0, rig.Ui.Opens);
    }

    [Fact(DisplayName = "AC-19101.3 맞췄다고 했는데 다시 읽은 기간이 다르면 넣지 않는다")]
    public void WrongPeriodAfterSetStops()
    {
        var rig = new RunnerRig();
        rig.Ui.Filter = Period("2026-12-23", "2026-12-23");
        rig.Ui.SetPeriod = (_, _) => null;
        var outcome = rig.Run(new[] { On(1, "2026-12-22") });
        Assert.Equal(InputStatus.Stopped, outcome.Status);
        Assert.StartsWith("기간이 다릅니다.", outcome.Reason, StringComparison.Ordinal);
        Assert.Equal(0, rig.Ui.Opens);
    }

    [Fact(DisplayName = "AC-19101.3 날짜는 맞췄어도 처방코드 칸이 다르면 지금 문구로 멈춘다(그 칸은 고치지 않음)")]
    public void CodeBoxStillStops()
    {
        var rig = new RunnerRig();
        rig.Ui.Filter = Period("2026-12-23", "2026-12-23", code: "LA358");
        rig.Ui.SetPeriod = (from, to) =>
        {
            rig.Ui.Filter = Period(from, to, code: "LA358");
            return null;
        };
        var outcome = rig.Run(new[] { On(1, "2026-12-22") });
        Assert.Equal("U차트 내원내역의 처방코드 칸(LA358)을 비워 주세요.", outcome.Reason);
    }

    [Fact(DisplayName = "AC-19101.1 [취소]면 날짜 칸을 건드리지 않는다")]
    public void CancelLeavesTheDates()
    {
        var rig = new RunnerRig();
        rig.Ui.Filter = Period("2026-12-23", "2026-12-23");
        rig.Confirm.Answer = false;
        rig.Run(new[] { On(1, "2026-12-22") });
        Assert.Empty(rig.Ui.Periods);
    }

    // ── PC 확인 창 글 ───────────────────────────────────────

    [Fact(DisplayName = "AC-19102.1 AC-19604.1 확인 창의 주의 첫 줄은 날짜를 저절로 맞춘다고 하고 처방코드 · 상병 칸 글이 이어진다")]
    public void PromptSaysDatesAreSet()
    {
        var rig = new RunnerRig();
        rig.Run(new[] { On(1, "2026-12-21"), On(2, "2026-12-22") });
        Assert.Contains("주의\r\n· 비트 내원내역 날짜를 12/21~12/22로 저절로 맞춥니다. 처방코드·상병 검색칸은 비워 두세요.\r\n", rig.Confirm.Shown.Single().Text, StringComparison.Ordinal);
        var coded = new RunnerRig();
        coded.Run(new[] { On(1, "2026-12-21") }, "LA358");
        Assert.Contains("주의\r\n· 비트 내원내역 날짜를 12/21로 저절로 맞춥니다. 처방코드 칸은 비우거나 LA358로 맞추고, 상병 검색칸은 비워 두세요.\r\n", coded.Confirm.Shown.Single().Text, StringComparison.Ordinal);
    }
}

/// <summary>
/// 고른 날짜가 비트에 그대로 보이게 맞추기와 [검색] 기다리기(bit-open REQ-19602 · REQ-19604). 비트 화면은 가짜이고 환자는 모두 지어낸 값이다.
/// [기간] · [검색]을 누르는 부분은 Precheck.Windows.Tests의 BitWindows.test.cs가 가짜 비트로 본다.
/// </summary>
public class BitOpenPeriodTests
{
    private const string First = "2026-12-21";
    private const string Last = "2026-12-22";

    private sealed class Clock : IWaitClock
    {
        public long NowMs { get; private set; }

        public void Sleep(int ms) => NowMs += ms;
    }

    private static ListFilter Period(string? from, string? to, string code = "", string? error = null) => new ListFilter(from, to, code, false, error);

    private static readonly InputItem[] Batch = { Sample.Item(1, date: Last), Sample.Item(2, date: First) };

    // ── AC-19602.3 ──────────────────────────────────────────

    [Theory(DisplayName = "AC-19602.3 PC 묶음은 기간이 다르면 더 넓어도 묶음 기간으로 맞추고, 같으면 건드리지 않는다. 폰 묶음은 다 담고 있으면 그대로 둔다")]
    [InlineData(First, Last, false, false)]
    [InlineData("2026-12-01", "2026-12-31", true, false)]
    [InlineData(First, "2026-12-23", true, false)]
    [InlineData("2026-12-20", Last, true, false)]
    [InlineData(Last, Last, true, true)]
    [InlineData("2026-12-23", First, true, true)]
    public void PeriodToSet(string from, string to, bool pc, bool phone)
    {
        var wanted = ((string, string)?)(First, Last);
        Assert.Equal(pc ? wanted : null, ChartRules.PeriodToSet(Period(from, to), Batch, holdingIsEnough: false));
        Assert.Equal(phone ? wanted : null, ChartRules.PeriodToSet(Period(from, to), Batch, holdingIsEnough: true));
    }

    [Fact(DisplayName = "AC-19602.3 기간을 못 읽었거나 넣을 사람이 없으면 맞추지 않는다")]
    public void NothingToSet()
    {
        foreach (var phone in new[] { false, true })
        {
            Assert.Null(ChartRules.PeriodToSet(Period(null, null, error: "가짜 까닭"), Batch, phone));
            Assert.Null(ChartRules.PeriodToSet(Period("2026-12-01", "2026-12-31"), new InputItem[0], phone));
        }
    }

    [Fact(DisplayName = "AC-19602.3 PC [비트에 입력]은 넓은 기간을 묶음 기간으로 한 번 맞춘 뒤 넣는다")]
    public void PcNarrows()
    {
        var rig = new RunnerRig();
        rig.Ui.Filter = Period("2026-12-01", "2026-12-31");
        var outcome = rig.Run(Batch);
        Assert.Equal(InputStatus.Finished, outcome.Status);
        Assert.Equal(new[] { (First, Last) }, rig.Ui.Periods);
        Assert.True(rig.Ui.Pace!.Covers(First, Last));
        Assert.True(rig.Ui.Calls.IndexOf("set-period") < rig.Ui.Calls.IndexOf("open"));
    }

    [Fact(DisplayName = "AC-19602.3 폰 묶음은 다 담고 있으면 날짜를 건드리지 않고, 담지 않을 때만 맞춘다")]
    public void PhoneKeepsAWidePeriod()
    {
        using (var rig = new Precheck.Core.Tests.Phone.RemoteRig())
        {
            rig.Input.Ui.Filter = Period("2026-10-01", "2026-10-31");
            var items = Precheck.Core.Tests.Phone.RemoteRig.People(2);
            var result = WiringRig.Result(rig.Send(rig.Approve(items), 0, 2, items));
            Assert.Equal("finished", result.GetProperty("status").GetString());
            Assert.Empty(rig.Input.Ui.Periods);
        }
        using (var rig = new Precheck.Core.Tests.Phone.RemoteRig())
        {
            rig.Input.Ui.Filter = Period("2026-11-01", "2026-11-30");
            rig.Input.Ui.SetPeriod = (from, to) =>
            {
                rig.Input.Ui.Filter = Period(from, to);
                return null;
            };
            var items = Precheck.Core.Tests.Phone.RemoteRig.People(2);
            var result = WiringRig.Result(rig.Send(rig.Approve(items), 0, 2, items));
            Assert.Equal("finished", result.GetProperty("status").GetString());
            Assert.Equal(new[] { (Sample.Date, Sample.Date) }, rig.Input.Ui.Periods);
        }
    }

    [Theory(DisplayName = "AC-19602.3 날짜 칸이 잠겨 있고 목록 제목이 다른 날이면(2026-12-24 실제 비트: 칸은 오늘, 제목은 앞날) 칸이 묶음 기간과 같아 보여도 PC · 폰 모두 맞춘다")]
    [InlineData("2026-12-15     내원내역 - 81 명", true, true)]
    [InlineData("2026-12-21 ~ 2026-12-24     내원내역 - 300 명", true, true)]
    [InlineData("2026-12-24     내원내역 - 81 명", true, false)]
    [InlineData("2026-12-15     내원내역 - 81 명", false, false)]
    [InlineData("내원내역", true, false)]
    public void LockedCellsMayNotBeThePeriod(string title, bool locked, bool set)
    {
        var filter = ChartRules.ListPeriod("2026-12-24", "2026-12-24", title, locked);
        Assert.Equal(("2026-12-24", "2026-12-24", (string?)null, set), (filter.From, filter.To, filter.Error, filter.Elsewhere));
        var today = new[] { Sample.Item(1, date: "2026-12-24") };
        var wanted = set ? ((string, string)?)("2026-12-24", "2026-12-24") : null;
        Assert.Equal(wanted, ChartRules.PeriodToSet(filter, today, holdingIsEnough: false));
        Assert.Equal(wanted, ChartRules.PeriodToSet(filter, today, holdingIsEnough: true));
    }

    // ── AC-19602.2 [검색] 뒤 제목 ───────────────────────────

    private static bool WaitFor(Func<long, string?> title, Clock clock, string from = First, string to = Last, Func<bool>? stop = null) =>
        SearchWait.ForPeriod(() => title(clock.NowMs), clock, from, to, 20000, stop ?? (() => false));

    [Fact(DisplayName = "AC-19602.2 [검색]을 누른 뒤 제목의 기간이 맞춘 기간과 같아지면 끝낸다. 하루짜리 제목은 날짜 하나든 둘이든 된다")]
    public void WaitsForTheTitle()
    {
        var clock = new Clock();
        Assert.True(WaitFor(now => now < 300 ? "2026-12-15     내원내역 - 81 명" : "2026-12-21 ~ 2026-12-22     내원내역 - 165 명", clock));
        Assert.InRange(clock.NowMs, 300, 1200);
        Assert.True(WaitFor(_ => "2026-12-21     내원내역 - 84 명", new Clock(), First, First));
        Assert.True(WaitFor(_ => "2026-12-21 ~ 2026-12-21     내원내역 - 84 명", new Clock(), First, First));
    }

    [Fact(DisplayName = "AC-19602.2 제목이 안 바뀌거나, 답이 없거나, 멎지 않으면 20초까지 기다린 뒤 아니라고 한다")]
    public void TitleNeverMatches()
    {
        foreach (var title in new Func<long, string?>[] { _ => "2026-12-15     내원내역 - 81 명", _ => null, _ => "내원내역", now => "2026-12-21 ~ 2026-12-22     내원내역 - " + now + " 명" })
        {
            var clock = new Clock();
            Assert.False(WaitFor(title, clock));
            Assert.InRange(clock.NowMs, 20000, 20200);
        }
    }

    [Fact(DisplayName = "AC-19602.2 기다리는 동안 멈추면 바로 끝낸다")]
    public void StopEndsTheWait()
    {
        var clock = new Clock();
        Assert.False(WaitFor(_ => "내원내역", clock, stop: () => clock.NowMs >= 1000));
        Assert.InRange(clock.NowMs, 1000, 1200);
    }

    // ── AC-19602.4 ──────────────────────────────────────────

    [Fact(DisplayName = "AC-19602.4 날짜를 맞춰도 처방코드 · 제외 칸은 그대로이고 지금 검사로 멈춘다")]
    public void OtherFiltersStay()
    {
        var rig = new RunnerRig();
        rig.Ui.Filter = Period("2026-12-01", "2026-12-31", code: "LA358");
        var outcome = rig.Run(Batch);
        Assert.Equal("U차트 내원내역의 처방코드 칸(LA358)을 비워 주세요.", outcome.Reason);
        Assert.Equal("LA358", rig.Ui.Filter.Code);
        Assert.Equal(0, rig.Ui.Opens);
    }

    // ── AC-19604.1 ──────────────────────────────────────────

    [Fact(DisplayName = "AC-19604.1 PC 확인 창의 주의 첫 줄은 '비트 내원내역 날짜를 {기간}로 저절로 맞춥니다.'이고 창을 띄워 두라고 하지 않는다")]
    public void PromptSaysItOpensByItself()
    {
        var text = InputPrompt.Build(Batch, Sample.Registration);
        Assert.Contains("\r\n주의\r\n· 비트 내원내역 날짜를 12/21~12/22로 저절로 맞춥니다. 처방코드·상병 검색칸은 비워 두세요.\r\n", text, StringComparison.Ordinal);
        Assert.Contains("\r\n주의\r\n· 비트 내원내역 날짜를 12/21~12/22로 저절로 맞춥니다. 처방코드 칸은 비우거나 LA358로 맞추고, 상병 검색칸은 비워 두세요.\r\n", InputPrompt.Build(Batch, Sample.Registration, code: "LA358"), StringComparison.Ordinal);
        Assert.DoesNotContain("띄워 두세요", text, StringComparison.Ordinal);
    }
}
