using System;
using System.Collections.Generic;
using System.Linq;
using Precheck.Core.Input;
using Xunit;

namespace Precheck.Core.Tests.Input;

/// <summary>칸 이름 기억(ControlNames)과 연 뒤 메모 칸 기다림(MemoSettle): specs/memo-input-speed REQ-18306. 창은 가짜이고 값은 모두 지어냈다.</summary>
public sealed class InputSpeedNames
{
    private const long Main = 100;
    private const long List = 200;

    /// <summary>가짜 창: 손잡이마다 이름을 답하고 물은 차례를 센다.</summary>
    private sealed class Screen
    {
        public Dictionary<long, string?> Names { get; } = new Dictionary<long, string?>();
        public HashSet<long> Native { get; } = new HashSet<long>();
        public HashSet<long> Hidden { get; } = new HashSet<long>();

        /// <summary>한 번만 이 답을 준다(비트가 잠깐 바쁨).</summary>
        public Dictionary<long, string?> Once { get; } = new Dictionary<long, string?>();
        public List<long> Asked { get; } = new List<long>();
        public ControlNames Book { get; }

        public Screen(int others = 5)
        {
            for (var i = 1; i <= others; i++) Names[i] = "other" + i;
            Names[50] = "dtpWorkDate";
            Names[51] = "txtBilCmt";
            Book = new ControlNames(Ask, handle => !Native.Contains(handle), handle => !Hidden.Contains(handle));
        }

        private string? Ask(long handle)
        {
            Asked.Add(handle);
            if (Once.TryGetValue(handle, out var busy))
            {
                Once.Remove(handle);
                return busy;
            }
            return Names[handle];
        }

        public IReadOnlyDictionary<string, List<long>> Find(params string[] ids) => FindIn(Main, ids);

        public IReadOnlyDictionary<string, List<long>> FindIn(long root, params string[] ids)
        {
            Asked.Clear();
            return Book.Find(root, Names.Keys.OrderBy(handle => handle).ToList(), ids);
        }
    }

    [Fact(DisplayName = "AC-18306.1 처음에는 모든 칸에게 한 번씩만 묻고 찾은 칸을 준다")]
    public void AsksAllOnce()
    {
        var screen = new Screen();
        var found = screen.Find("dtpWorkDate", "txtBilCmt");
        Assert.Equal(new long[] { 50 }, found["dtpWorkDate"]);
        Assert.Equal(new long[] { 51 }, found["txtBilCmt"]);
        Assert.Equal(7, screen.Asked.Count);
    }

    [Fact(DisplayName = "AC-18306.1 다시 찾으면 찾는 이름의 칸에게만 묻는다")]
    public void AsksOnlyWanted()
    {
        var screen = new Screen(400);
        screen.Find("txtBilCmt");
        Assert.Equal(new long[] { 50 }, screen.Find("dtpWorkDate")["dtpWorkDate"]);
        Assert.Equal(new long[] { 50 }, screen.Asked);
    }

    [Fact(DisplayName = "AC-18306.1 새로 생긴 칸은 묻고, 같은 이름이 둘이면 둘 다 창의 차례대로 준다")]
    public void AsksNewControls()
    {
        var screen = new Screen();
        screen.Find("dtpWorkDate");
        screen.Names[3] = "other3";
        screen.Names[60] = "dtpWorkDate";
        Assert.Equal(new long[] { 50, 60 }, screen.Find("dtpWorkDate")["dtpWorkDate"]);
        Assert.Equal(new long[] { 50, 60 }, screen.Asked.OrderBy(handle => handle));
    }

    [Fact(DisplayName = "AC-18306.1 사라진 칸은 주지 않고 잊는다: 같은 손잡이가 다른 칸으로 다시 생기면 새로 묻는다")]
    public void ForgetsGone()
    {
        var screen = new Screen();
        screen.Find("dtpWorkDate");
        screen.Names.Remove(1);
        screen.Find("dtpWorkDate");
        screen.Names[1] = "dtpWorkDate";
        Assert.Equal(new long[] { 1, 50 }, screen.Find("dtpWorkDate")["dtpWorkDate"]);
    }

    [Fact(DisplayName = "AC-18306.1 창마다 따로 기억한다: 다른 창을 찾아도 앞 창의 기억이 남는다")]
    public void KeepsRootsApart()
    {
        var screen = new Screen();
        screen.Find("dtpWorkDate");
        screen.Asked.Clear();
        screen.Book.Find(List, new long[] { 50 }, "dtpWorkDate");
        Assert.Equal(new long[] { 50 }, screen.Asked);
        screen.Find("dtpWorkDate");
        Assert.Equal(new long[] { 50 }, screen.Asked);
    }

    [Fact(DisplayName = "AC-18306.2 다시 물은 이름이 다르면 기억을 버리고 모두 다시 묻는다")]
    public void RescansWhenNameChanged()
    {
        var screen = new Screen();
        screen.Find("dtpWorkDate");
        screen.Names[50] = "moved";
        screen.Names[2] = "dtpWorkDate";
        Assert.Equal(new long[] { 2 }, screen.Find("dtpWorkDate")["dtpWorkDate"]);
    }

    [Fact(DisplayName = "AC-18306.2 다시 물은 이름을 못 읽으면 모두 다시 묻고, 그래도 못 읽으면 찾지 못한 것이다")]
    public void RescansWhenUnreadable()
    {
        var screen = new Screen();
        screen.Find("dtpWorkDate");
        screen.Names[50] = null;
        Assert.Empty(screen.Find("dtpWorkDate")["dtpWorkDate"]);
        Assert.Contains(1L, screen.Asked);
    }

    [Fact(DisplayName = "AC-18306.2 찾는 이름이 기억에 없으면 모두 다시 묻는다")]
    public void RescansWhenMissing()
    {
        var screen = new Screen();
        screen.Find("dtpWorkDate");
        screen.Names[4] = "btnLate";
        Assert.Equal(new long[] { 4 }, screen.Find("btnLate")["btnLate"]);
    }

    [Fact(DisplayName = "AC-18306.2 방금 모든 칸에게 물었는데 없으면 두 번 묻지 않는다")]
    public void DoesNotScanTwice()
    {
        var screen = new Screen();
        Assert.Empty(screen.Find("none")["none"]);
        Assert.Equal(7, screen.Asked.Count);
    }

    [Theory(DisplayName = "AC-18306.2 같은 이름의 칸 둘 가운데 하나만 잠깐 못 읽어도 모두 다시 물어 둘 다 준다")]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("329482")]
    public void TwinBusyOnceIsStillFound(string? busy)
    {
        var screen = new Screen();
        screen.Names[60] = "dtpWorkDate";
        screen.Find("dtpWorkDate");
        screen.Once[60] = busy;
        Assert.Equal(new long[] { 50, 60 }, screen.Find("dtpWorkDate")["dtpWorkDate"]);
    }

    [Theory(DisplayName = "AC-18306.2 앞서 그 이름이던 칸을 끝내 못 읽으면 같은 이름의 다른 칸을 대신 주지 않는다")]
    [InlineData(null)]
    [InlineData("329482")]
    public void DoesNotFallBackToTwin(string? busy)
    {
        var screen = new Screen();
        screen.Hidden.Add(50);
        screen.Names[60] = "dtpWorkDate";
        screen.Find("dtpWorkDate");
        screen.Names[60] = busy;
        var found = screen.Find("dtpWorkDate", "txtBilCmt");
        Assert.Empty(found["dtpWorkDate"]);
        Assert.Equal(new long[] { 51 }, found["txtBilCmt"]);
    }

    [Theory(DisplayName = "AC-18306.2 못 읽은 칸은 다음에 찾을 때도 이어서 본다: 그때도 숨은 칸을 주지 않고, 이름을 다시 대면 준다")]
    [InlineData(null)]
    [InlineData("329482")]
    public void LostStaysLost(string? busy)
    {
        var screen = new Screen();
        screen.Hidden.Add(50);
        screen.Names[60] = "dtpWorkDate";
        screen.Find("dtpWorkDate");
        screen.Names[60] = busy;
        for (var i = 0; i < 3; i++) Assert.Empty(screen.Find("dtpWorkDate")["dtpWorkDate"]);
        screen.Names[60] = "dtpWorkDate";
        Assert.Equal(new long[] { 50, 60 }, screen.Find("dtpWorkDate")["dtpWorkDate"]);
    }

    [Fact(DisplayName = "AC-18306.2 못 읽던 칸이 사라지거나 다른 이름을 대면 더 막지 않는다")]
    public void LostIsForgotten()
    {
        foreach (var gone in new[] { true, false })
        {
            var screen = new Screen();
            screen.Names[60] = "dtpWorkDate";
            screen.Find("dtpWorkDate");
            screen.Names[60] = null;
            Assert.Empty(screen.Find("dtpWorkDate")["dtpWorkDate"]);
            if (gone) screen.Names.Remove(60);
            else screen.Names[60] = "txtOther";
            Assert.Equal(new long[] { 50 }, screen.Find("dtpWorkDate")["dtpWorkDate"]);
        }
    }

    [Fact(DisplayName = "AC-18306.2 못 읽은 칸이 숨어 있고 이름을 댄 칸이 보이면 보이는 칸을 준다")]
    public void HiddenLostDoesNotBlock()
    {
        var screen = new Screen();
        screen.Hidden.Add(50);
        screen.Names[60] = "dtpWorkDate";
        screen.Find("dtpWorkDate");
        screen.Names[50] = null;
        for (var i = 0; i < 2; i++) Assert.Equal(new long[] { 60 }, screen.Find("dtpWorkDate")["dtpWorkDate"]);
    }

    [Fact(DisplayName = "AC-18306.2 기억으로 찾은 칸이 모두 숨었으면 모두 다시 물어 보이는 칸을 찾는다")]
    public void RescansWhenOnlyHidden()
    {
        var screen = new Screen();
        screen.Find("dtpWorkDate");
        screen.Hidden.Add(50);
        screen.Names[1] = "dtpWorkDate";
        Assert.Equal(new long[] { 1, 50 }, screen.Find("dtpWorkDate")["dtpWorkDate"]);
    }

    [Fact(DisplayName = "AC-18306.2 기억이 있어도 이번에 모든 칸에게 물었으면 다시 묻지 않는다")]
    public void DoesNotRepeatFullLook()
    {
        var screen = new Screen(0);
        screen.Names[1] = "";
        screen.Find("dtpWorkDate", "txtBilCmt");
        screen.Names[50] = "moved";
        Assert.Empty(screen.Find("dtpWorkDate", "txtBilCmt")["dtpWorkDate"]);
        Assert.Equal(new long[] { 1, 50, 51 }, screen.Asked.OrderBy(handle => handle));
    }

    [Fact(DisplayName = "AC-18306.3 못 읽은 칸 · 빈 이름 · 비트 칸이 준 숫자는 기억하지 않고 다시 묻는다")]
    public void DoesNotRememberBusyAnswers()
    {
        var screen = new Screen();
        screen.Names[1] = null;
        screen.Names[2] = "";
        screen.Names[3] = "329482";
        screen.Find("dtpWorkDate");
        screen.Names[3] = "dtpWorkDate";
        Assert.Equal(new long[] { 3, 50 }, screen.Find("dtpWorkDate")["dtpWorkDate"]);
        Assert.Equal(new long[] { 1, 2, 3, 50 }, screen.Asked.Distinct().OrderBy(handle => handle));
    }

    [Fact(DisplayName = "AC-18306.3 윈도 기본 칸의 숫자 이름은 제 이름이라 기억한다")]
    public void RemembersNativeNumbers()
    {
        var screen = new Screen();
        screen.Names[3] = "1001";
        screen.Native.Add(3);
        screen.Find("dtpWorkDate");
        screen.Find("dtpWorkDate");
        Assert.DoesNotContain(3L, screen.Asked);
    }

    private sealed class Clock : IWaitClock
    {
        public long NowMs { get; private set; }

        public void Sleep(int ms) => NowMs += ms;
    }

    private static long Settle(Func<long, string?> memo)
    {
        var clock = new Clock();
        MemoSettle.Wait(() => memo(clock.NowMs), clock);
        return clock.NowMs;
    }

    [Fact(DisplayName = "AC-18306.4 메모 칸 글이 그대로면(빈칸이어도) 1초 뒤에 넘어간다")]
    public void SettlesAfterOneSecond()
    {
        Assert.Equal(1000, Settle(_ => ""));
        Assert.Equal(1000, Settle(_ => "가상 메모"));
    }

    [Fact(DisplayName = "AC-18306.4 메모가 늦게 뜨거나 앞 진료의 메모에서 바뀌면 바뀐 때부터 1초를 다시 센다")]
    public void RestartsWhenChanged()
    {
        Assert.Equal(1800, Settle(now => now < 800 ? "" : "가상 메모"));
        Assert.Equal(1500, Settle(now => now < 500 ? "앞 진료 메모" : ""));
    }

    [Fact(DisplayName = "AC-18306.4 못 읽는 동안은 그대로로 치지 않고, 3초까지만 본다")]
    public void StopsAtThreeSeconds()
    {
        Assert.Equal(1600, Settle(now => now < 600 ? null : ""));
        Assert.Equal(3000, Settle(_ => null));
        Assert.Equal(3000, Settle(now => "가상 " + now));
    }

    [Theory(DisplayName = "AC-18306.5 저장된 글이 뜨면 바로, 안 뜨면 3초까지 기다리고 마지막에 읽은 글을 준다")]
    [InlineData(0, 0, "저장된 메모")]
    [InlineData(1200, 1200, "저장된 메모")]
    [InlineData(9000, 3000, "")]
    public void WaitsForStoredMemo(int shownAt, int ends, string last)
    {
        var clock = new Clock();
        var text = MemoSettle.Until(() => clock.NowMs < shownAt ? "" : "저장된 메모", memo => memo == "저장된 메모", clock);
        Assert.Equal(last, text);
        Assert.Equal(ends, clock.NowMs);
    }

    /// <summary>비트 DB에 저장된 메모를 답한다. 저장 확인은 쓰지 않는다.</summary>
    private sealed class StoredReads : IInputBit
    {
        public string? Text { get; set; }
        public long Visits { get; set; } = 1;

        public IReadOnlyDictionary<string, IReadOnlyList<string>>? Days(string from, string to) => null;

        public bool Saved(InputItem item, string text) => false;

        public StoredMemo? Stored(InputItem item) => Text == null ? null : new StoredMemo(Text, Visits);
    }

    private static readonly InputItem One = Sample.Item(1);

    private static (InputResult Result, RunnerRig Rig) RunOne(string? stored, Action<RunnerRig> setup)
    {
        var rig = new RunnerRig { Reads = new StoredReads { Text = stored } };
        setup(rig);
        var outcome = rig.Run(new[] { One });
        return (RunnerRig.ResultOf(outcome, One.VisitKey), rig);
    }

    [Fact(DisplayName = "AC-18306.5 칸이 비어 보여도 저장된 메모가 늦게 뜨면 그 글로 판단한다: 덮지 않는다")]
    public void LateMemoIsNotOverwritten()
    {
        var (result, rig) = RunOne("원래 있던 메모", r => r.Ui.MemoShows = "원래 있던 메모");
        Assert.Equal(InputResults.Skipped, result.Result);
        Assert.Empty(rig.Ui.Written);
        Assert.Equal(1, rig.Ui.Calls.Count(call => call == "wait-memo"));
    }

    [Fact(DisplayName = "AC-18306.5 앞 진료의 같은 메모가 떠 있어도 저장된 글(빈칸)이 뜨기를 기다린 뒤 넣는다: '이미 입력됨'으로 끝내지 않는다")]
    public void StaleSameMemoIsNotDone()
    {
        var (result, rig) = RunOne("", r =>
        {
            r.Ui.Bit[One.Chart] = One.Memo;
            r.Ui.MemoShows = "";
        });
        Assert.Equal(InputResults.Done, result.Result);
        Assert.Single(rig.Ui.Written);
    }

    [Fact(DisplayName = "AC-18306.5 기다려도 칸은 비었는데 저장된 메모가 있으면 넣지 않고 '바뀜'으로 건너뛴다")]
    public void EmptyBoxWithStoredMemoIsSkipped()
    {
        var (result, rig) = RunOne("원래 있던 메모", _ => { });
        Assert.Equal((InputResults.Skipped, "입력 직전 기존 청구메모가 변경되었습니다. 현재 내용을 다시 비교해 주세요."), (result.Result, result.Reason));
        Assert.Empty(rig.Ui.Written);
        Assert.Equal(0, rig.Ui.Saves);
    }

    [Theory(DisplayName = "AC-18306.5 저장된 글이 칸과 같거나 DB를 못 읽으면 더 기다리지 않고 지금처럼 넣는다")]
    [InlineData("")]
    [InlineData(null)]
    public void NoWaitWhenAgreedOrUnknown(string? stored)
    {
        var (result, rig) = RunOne(stored, _ => { });
        Assert.Equal(InputResults.Done, result.Result);
        Assert.DoesNotContain("wait-memo", rig.Ui.Calls);
    }

    [Fact(DisplayName = "AC-18306.5 기다리는 동안 다른 진료로 바뀌면 그 칸의 글로 '이미 입력됨'이라 하지 않고 넣지도 않는다")]
    public void VisitChangedWhileWaiting()
    {
        var (result, rig) = RunOne("원래 있던 메모", r => r.Ui.OnCall = (call, _) =>
        {
            if (call != "wait-memo") return;
            r.Ui.OpenDate = "2026-10-02";
            r.Ui.Editor = One.Memo;
        });
        Assert.Equal(InputResults.Skipped, result.Result);
        Assert.Empty(rig.Ui.Written);
        Assert.Equal(1, rig.Ui.Calls.Count(call => call == "wait-memo"));
    }

    [Theory(DisplayName = "AC-18302.4 넣는 동안 같은 날 접수가 늘었으면(연 뒤 다시 센 수) 쓰지 않고 건너뛴다. 메모가 같아 보여도 그렇다")]
    [InlineData("")]
    [InlineData("원래 있던 메모")]
    public void VisitAddedDuringBatch(string inBox)
    {
        var rig = new RunnerRig { Reads = new StoredReads { Text = inBox, Visits = 2 } };
        rig.Ui.Bit[One.Chart] = inBox;
        var result = RunnerRig.ResultOf(rig.Run(new[] { One }), One.VisitKey);
        Assert.Equal((InputResults.Skipped, "같은 날 내원이 여러 건이라 직접 입력해 주세요"), (result.Result, result.Reason));
        Assert.Empty(rig.Ui.Written);
    }

    [Theory(DisplayName = "AC-19110.4 칸에 승인한 글이 보여도 비트에 저장된 글이 그새 달라졌으면 바꾸지도 붙이지도 않고 '바뀜'으로 건너뛴다")]
    [InlineData(false)]
    [InlineData(true)]
    public void StoredChangedSinceSeen(bool append)
    {
        const string seen = "폰에서 본 메모";
        var item = append ? new InputItem(One.VisitKey, One.Chart, One.Name, One.Date, One.Memo, appends: seen) : Sample.Item(1, replaces: seen);
        InputResult Go(string? stored, out RunnerRig rig)
        {
            rig = new RunnerRig { Reads = new StoredReads { Text = stored } };
            rig.Ui.Bit[item.Chart] = seen;
            return RunnerRig.ResultOf(rig.Run(new[] { item }), item.VisitKey);
        }

        var changed = Go("그새 다른 PC가 적은 메모", out var kept);
        Assert.Equal((InputResults.Skipped, "입력 직전 기존 청구메모가 변경되었습니다. 현재 내용을 다시 비교해 주세요."), (changed.Result, changed.Reason));
        Assert.Empty(kept.Ui.Written);
        Assert.Equal(0, kept.Ui.Saves);

        foreach (var stored in new[] { seen, null })
        {
            Assert.Equal(InputResults.Done, Go(stored, out var done).Result);
            Assert.Single(done.Ui.Written);
        }
    }
}
