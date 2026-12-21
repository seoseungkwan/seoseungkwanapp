using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using ErpAuto.Fstat;
using Xunit;

namespace ErpAuto.Windows.Tests.Agent;

/// <summary>
/// 날짜 칸 넣기 셈만 본다(창 없음). 칸 흉내는 의원 PC 기록(2026-12-21 점검 2)에서 드러난 규칙이다: 왼쪽 · 오른쪽은 연 · 월 · 일을 돌고,
/// 숫자는 한 글자마다 값 = 값×10 + 숫자(넘치면 그 숫자만), 연은 네 글자가 차야 들어간다
/// </summary>
internal sealed class DateBox : IDateBox
{
    public const int Left = 0x25, Up = 0x26, Right = 0x27, Down = 0x28;
    private static readonly int[] Max = { 9999, 12, 31 };
    private int _typed, _count;
    public DateBox(string at, int field = 0) { At = Parse(at); Field = field; }
    public DateTime At { get; private set; }
    public int Field { get; private set; }
    public DateTime Highest { get; set; } = DateTime.MaxValue.Date;
    public bool Dead { get; set; }
    public List<string> Seen { get; } = new();

    public static DateTime Parse(string s) => DateTime.ParseExact(s, "yyyy-MM-dd", CultureInfo.InvariantCulture);
    public string Text() => At.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
    /// <summary>프로그램이 날을 바꿈(고른 자리는 그대로)</summary>
    public void Reset(string at) => At = Parse(at);

    public void Key(int vk)
    {
        if (Dead) return;
        _typed = _count = 0;
        if (vk == Left) Field = (Field + 2) % 3;
        else if (vk == Right) Field = (Field + 1) % 3;
        else if (vk == Down) Step(-1);
        else if (vk == Up) Step(1);
    }

    private void Step(int by)
    {
        var v = Value(Field) + by;
        if (Field == 1) v = (v + 11) % 12 + 1;
        if (Field == 2) { var n = DateTime.DaysInMonth(At.Year, At.Month); v = (v - 1 + n) % n + 1; }
        Put(v, true);
    }

    private int Value(int field) => field == 0 ? At.Year : field == 1 ? At.Month : At.Day;

    private void Put(int v, bool clamp)
    {
        int y = Field == 0 ? v : At.Year, m = Field == 1 ? v : At.Month, d = Field == 2 ? v : At.Day;
        if (y < 1753 || m < 1 || m > 12 || d < 1) return;
        var days = DateTime.DaysInMonth(y, m);
        if (d > days) { if (!clamp && Field == 2) return; d = days; }
        var next = new DateTime(y, m, d);
        if (next > Highest) return;
        At = next;
        Seen.Add(Text());
    }

    public void Chars(string digits)
    {
        if (Dead) return;
        foreach (var c in digits)
        {
            var v = _typed * 10 + (c - '0');
            if (v > Max[Field]) v = c - '0';
            _typed = v;
            _count++;
            if (Field != 0 || _count == 4) Put(v, false);
        }
    }
}

public class DateTypingTests
{
    /// <summary>1.0.1 첫 판까지의 넣기(왼쪽 셋 · 연 · 오른쪽 · 월 · 오른쪽 · 일)</summary>
    private static void Old(DateBox box, string day)
    {
        var p = day.Split('-');
        for (var i = 0; i < 3; i++) box.Key(DateBox.Left);
        box.Chars(p[0]);
        box.Key(DateBox.Right);
        box.Chars(p[1]);
        box.Key(DateBox.Right);
        box.Chars(p[2]);
    }

    [Fact(DisplayName = "AC-17011.7 의원 PC 기록 재현: 옛 넣기는 됨 · 안 됨 · 안 됨이고 셋째 뒤 두 칸이 2026-06-12")]
    public void AC_17011_7_old_typing_matches_the_clinic_log()
    {
        var box = new DateBox("2026-12-21");
        Old(box, "2026-12-20");
        Assert.Equal("2026-12-20", box.Text());
        Old(box, "2026-12-19");
        Assert.NotEqual("2026-12-19", box.Text());
        Old(box, "2026-12-18");
        Assert.Equal("2026-06-12", box.Text());
        // 넷째 ~ 일곱째(보고서 1 · 2 · 3 · 5, 창이 바뀔 때마다 오늘로 돌아감): 됨 · 안 됨 · 안 됨 · 됨
        var done = Enumerable.Range(0, 4).Select(_ =>
        {
            box.Reset("2026-12-21");
            Old(box, "2026-12-20");
            return box.Text() == "2026-12-20";
        }).ToArray();
        Assert.Equal(new[] { true, false, false, true }, done);
    }

    [Theory(DisplayName = "AC-17011.7 어느 자리에서 시작해도 · 이어서 넣어도 그날이 된다")]
    [InlineData(0)]
    [InlineData(1)]
    [InlineData(2)]
    public void AC_17011_7_any_field_any_order(int field)
    {
        var box = new DateBox("2026-12-21", field);
        foreach (var day in new[] { "2026-12-20", "2026-12-19", "2026-12-18", "2026-12-20", "2026-12-21", "2026-11-30", "2026-12-31", "2026-11-30", "2027-01-31", "2026-12-31", "2027-02-28", "2026-10-31", "2024-02-29", "2026-12-01" })
        {
            Assert.True(DateTyper.Set(box, day), day);
            Assert.Equal(day, box.Text());
        }
    }

    [Theory(DisplayName = "AC-17011.7 오늘 뒤를 못 넣는 칸이어도 지난 날을 넣는다(해가 바뀌는 때 포함)")]
    [InlineData("2026-12-21", "2026-12-21", "2026-12-20")]
    [InlineData("2027-01-01", "2027-01-01", "2026-12-31")]
    [InlineData("2027-03-10", "2026-12-05", "2027-03-10")]
    [InlineData("2027-01-01", "2026-06-12", "2026-12-31")]
    [InlineData("2026-12-01", "2026-12-01", "2026-11-30")]
    public void AC_17011_7_with_a_latest_day(string highest, string from, string day)
    {
        for (var field = 0; field < 3; field++)
        {
            var box = new DateBox(from, field) { Highest = DateBox.Parse(highest) };
            Assert.True(DateTyper.Set(box, day), field.ToString());
            Assert.Equal(day, box.Text());
        }
    }

    [Fact(DisplayName = "AC-17011.7 같은 달이면 일만 바꾸고 다른 달을 지나가지 않는다")]
    public void AC_17011_7_same_month_only_changes_the_day()
    {
        var box = new DateBox("2026-12-21", 2);
        Assert.True(DateTyper.Set(box, "2026-12-19"));
        Assert.All(box.Seen, s => Assert.StartsWith("2026-12-", s));
    }

    [Fact(DisplayName = "AC-17011.7 키 말을 안 듣는 칸 · 날짜 글이 아닌 칸은 넣지 않고 안 됨")]
    public void AC_17011_7_dead_box_is_not_set()
    {
        Assert.False(DateTyper.Set(new DateBox("2026-12-21") { Dead = true }, "2026-12-20"));
        Assert.False(DateTyper.Set(new OddBox(), "2026-12-20"));
    }

    private sealed class OddBox : IDateBox
    {
        public string Text() => "2026년 12월";
        public void Key(int vk) => throw new InvalidOperationException();
        public void Chars(string digits) => throw new InvalidOperationException();
    }

    [Theory(DisplayName = "AC-17011.6 풍선 도움말 · 그림자만 창으로 치지 않는다(알림 창은 그대로 멈춤)")]
    [InlineData("tooltips_class32", true)]
    [InlineData("WindowsForms10.tooltips_class32.app.0.378734a_r3_ad1", true)]
    [InlineData("SysShadow", true)]
    [InlineData("#32770", false)]
    [InlineData("WindowsForms10.Window.8.app.0.378734a", false)]
    [InlineData("SysShadowX", false)]
    [InlineData("", false)]
    public void AC_17011_6_decoration_windows(string cls, bool skip) => Assert.Equal(skip, FstatNames.IsDecoration(cls));

    [Theory(DisplayName = "AC-17015.9 기간을 넣을 때 시작이 끝보다 뒤가 되는 순간이 없게 차례를 고른다")]
    [InlineData("2026-12-18", "2025-12-19", false)] // 1년 전 시작: 시작 먼저
    [InlineData("2026-12-18", "2026-12-18", false)]
    [InlineData("2025-03-01", "2025-12-19", true)] // 옛 기간이 남아 있음: 끝 먼저
    [InlineData("못 읽음", "2025-12-19", false)]
    public void AC_17015_9_order_of_the_two_dates(string endNow, string from, bool endFirst) => Assert.Equal(endFirst, DateTyper.EndFirst(endNow, from));

    [Fact(DisplayName = "AC-17011.16 저장을 누른 뒤 멈추면 파일이 딴 데 갔는지 본다")]
    public void AC_17011_16_stop_after_save_looks_for_a_file_saved_elsewhere()
    {
        var slept = 0;
        void Sleep(int ms) => slept += ms;
        // 저장 창은 닫혔는데 우리 자리에 파일이 없음 = 다른 곳에 저장됐을 수 있음
        Assert.True(SaveCheck.Elsewhere(() => false, () => false, Sleep));
        // 늦게라도 우리 자리에 생기면 아님
        slept = 0;
        Assert.False(SaveCheck.Elsewhere(() => false, () => slept >= 500, Sleep));
        // 저장 창이 아직 떠 있으면 저장 안 됨(멈추기가 취소를 누른다)
        slept = 0;
        Assert.False(SaveCheck.Elsewhere(() => true, () => false, Sleep));
        Assert.InRange(slept, 1000, 4000);
        // 창이 늦게 닫히고 파일이 없으면 딴 데
        slept = 0;
        Assert.True(SaveCheck.Elsewhere(() => slept < 800, () => false, Sleep));
    }

    [Theory(DisplayName = "AC-17011.6 '아니요'는 윈도의 저장 확인 창에서만 누른다")]
    [InlineData("다른 이름으로 저장 확인", true)]
    [InlineData("알림", false)]
    [InlineData("정보", false)]
    [InlineData("", false)]
    public void AC_17011_6_only_the_overwrite_question(string title, bool ours) => Assert.Equal(ours, FstatNames.IsOverwriteTitle(title));
}
