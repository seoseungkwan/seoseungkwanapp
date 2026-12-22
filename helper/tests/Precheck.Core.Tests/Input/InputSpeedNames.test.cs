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
        public List<long> Asked { get; } = new List<long>();
        public ControlNames Book { get; }

        public Screen(int others = 5)
        {
            for (var i = 1; i <= others; i++) Names[i] = "other" + i;
            Names[50] = "dtpWorkDate";
            Names[51] = "txtBilCmt";
            Book = new ControlNames(Ask, handle => !Native.Contains(handle));
        }

        private string? Ask(long handle)
        {
            Asked.Add(handle);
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
}
