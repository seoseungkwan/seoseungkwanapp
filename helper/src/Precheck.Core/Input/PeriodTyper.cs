using System;
using System.Globalization;

namespace Precheck.Core.Input;

/// <summary>내원내역의 날짜 칸 하나(보이는 글 yyyy-MM-dd). Key · Chars는 그 칸에만 가고, 비트가 답하지 않거나 칸이 잠겼거나 다른 창이 떠 있으면 false다.</summary>
public interface IDateCell
{
    /// <summary>칸에 보이는 글. 비트가 바빠 답이 없으면 null이다.</summary>
    string? Text();

    bool Key(int vk);

    bool Chars(string digits);
}

/// <summary>
/// 윈도우 날짜 칸에 기간 넣기(input-period AC-19101.4 · AC-19101.5). 의사랑 자동 마감의 DateTyper(erp-auto AC-17011.7)에서 된 방법이다:
/// 왼쪽 · 오른쪽 키는 연 · 월 · 일을 돌아서 지금 자리를 알 수 없으므로, 위 · 아래 키로 무엇이 바뀌는지 먼저 본다.
/// 아무도 누르지 않은 칸은 고른 자리가 없고 오른쪽 키 하나면 '연'이 된다(한 해가 튄다). 그래서 오른쪽을 세 번 눌러 '일'에서 시작한다: 자리가 있던 칸은 제자리다.
/// 넣는 동안에도 시작이 끝을 넘지 않게, 자리를 볼 때 시작은 앞으로 · 끝은 뒤로 움직이고, 넓어지는 칸은 연 → 월 → 일, 좁아지는 칸은 일 → 월 → 연 차례로 넣는다.
/// 칸 글을 못 읽었거나 날짜가 아니면 그 뒤로 키를 하나도 보내지 않는다.
/// </summary>
public static class PeriodTyper
{
    private const int VK_UP = 0x26;
    private const int VK_RIGHT = 0x27;
    private const int VK_DOWN = 0x28;
    private const int Year = 0;
    private const int Month = 1;
    private const int Day = 2;
    private const int SettleMs = 500;
    private const int BusyMs = 10000;
    private const int PollMs = 20;

    private static readonly int[] CoarseFirst = { Year, Month, Day };
    private static readonly int[] FineFirst = { Day, Month, Year };

    /// <summary>두 칸을 first ~ last로. 끝이 뒤로 늘어나면 끝부터, 아니면 시작부터다. 앞 칸을 못 맞추면 뒤 칸은 건드리지 않는다.</summary>
    public static bool SetPeriod(IDateCell from, IDateCell to, string first, string last, IWaitClock clock)
    {
        if (from == null) throw new ArgumentNullException(nameof(from));
        if (to == null) throw new ArgumentNullException(nameof(to));
        if (clock == null) throw new ArgumentNullException(nameof(clock));
        var start = new Typing(from, clock);
        var end = new Typing(to, clock);
        if (!start.Readable || !end.Readable) return false;
        if (start.Now == first && end.Now == last) return true;
        // 두 칸이 같은 날이고 달의 끝날이면 시작을, 첫날이면 끝을 먼저 하루 벌려 둔다: 다른 칸의 자리를 볼 때 하루가 뒤바뀌지 않게
        if (start.Now == end.Now && start.OnLastDay && !start.Loosen(false)) return false;
        if (start.Now == end.Now && start.OnFirstDay && !end.Loosen(true)) return false;
        bool Start() => start.Set(first, false);
        bool End() => end.Set(last, true);
        var done = Before(end.Now, last) ? End() && Start() : Start() && End();
        return done && start.Read() && end.Read() && start.Now == first && end.Now == last;
    }

    /// <summary>한 칸을 그날로. 한 차례로 안 되면(앞날을 못 넣는 칸, 그 달에 없는 날) 다른 차례로 한 번 더 한다. 답이 없으면 바로 끝낸다.</summary>
    public static bool Set(IDateCell cell, string day, bool isEnd, IWaitClock clock)
    {
        if (cell == null) throw new ArgumentNullException(nameof(cell));
        if (clock == null) throw new ArgumentNullException(nameof(clock));
        var typing = new Typing(cell, clock);
        return typing.Readable && typing.Set(day, isEnd);
    }

    private static bool Before(string a, string b) => string.CompareOrdinal(a, b) < 0;

    /// <summary>앞 열 글자가 날짜면 그 날짜. 뒤에 요일이 붙은 칸도 있다.</summary>
    private static string? DayOf(string? text) => text != null && text.Length >= 10 && IsDay(text.Substring(0, 10)) ? text.Substring(0, 10) : null;

    private static bool IsDay(string? text) => DateTime.TryParseExact(text, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);

    private sealed class Typing
    {
        private readonly IDateCell cell;
        private readonly IWaitClock clock;
        private int at;
        private bool dead;

        public Typing(IDateCell cell, IWaitClock clock)
        {
            this.cell = cell;
            this.clock = clock;
            Readable = Read();
        }

        public bool Readable { get; }

        /// <summary>마지막으로 읽은 날(yyyy-MM-dd).</summary>
        public string Now { get; private set; } = "";

        public bool Set(string day, bool isEnd)
        {
            if (Now == day) return true;
            if (!IsDay(day)) return false;
            var widening = isEnd ? Before(Now, day) : Before(day, Now);
            return Pass(day, isEnd, widening) || (!dead && Pass(day, isEnd, !widening));
        }

        /// <summary>칸을 다시 읽는다. 비트가 목록을 읽느라 답이 늦으면 10초까지 기다리고, 끝내 못 읽거나 날짜가 아니면 그 뒤로 아무것도 보내지 않는다.</summary>
        public bool Read()
        {
            if (dead) return false;
            var end = clock.NowMs + BusyMs;
            var text = cell.Text();
            while (text == null && clock.NowMs < end)
            {
                clock.Sleep(PollMs);
                text = cell.Text();
            }
            var day = DayOf(text);
            if (day == null) dead = true;
            else Now = day;
            return !dead;
        }

        private bool Pass(string day, bool isEnd, bool coarseFirst)
        {
            if (!Read()) return false;
            if (Now == day) return true;
            if (!Find(UpFirst(isEnd))) return false;
            var want = day.Split('-');
            foreach (var field in coarseFirst ? CoarseFirst : FineFirst)
            {
                if (!Put(field, want[field])) return false;
            }
            // '일'에 두고 끝낸다: 다음에 자리를 볼 때 해나 달이 튀지 않게
            return Now == day && MoveTo(Day);
        }

        public bool OnFirstDay => Part(Now, Day) == "01";

        public bool OnLastDay => DateTime.ParseExact(Now, "yyyy-MM-dd", CultureInfo.InvariantCulture).AddDays(1).Day == 1;

        /// <summary>기간이 넓어지는 쪽으로 한 칸.</summary>
        public bool Loosen(bool isEnd) => Find(UpFirst(isEnd));

        /// <summary>끝 칸은 뒤로, 시작 칸은 앞으로. 다만 달의 끝날에서 위, 첫날에서 아래는 그 달을 한 바퀴 돌아 시작과 끝이 뒤바뀌므로 반대로 한다.</summary>
        private bool UpFirst(bool isEnd) => isEnd ? !OnLastDay : OnFirstDay;

        /// <summary>지금 고른 자리: 오른쪽을 세 번 누른 뒤 위나 아래로 한 칸 움직여 무엇이 바뀌는지 본다. 어느 쪽으로도 안 바뀌면 오른쪽 자리로 옮겨 다시 본다.</summary>
        private bool Find(bool up)
        {
            for (var press = 0; press < 3; press++)
            {
                if (!Key(VK_RIGHT)) return false;
            }
            for (var tries = 0; tries < 3; tries++)
            {
                if (tries > 0 && !Key(VK_RIGHT)) return false;
                foreach (var vk in up ? new[] { VK_UP, VK_DOWN } : new[] { VK_DOWN, VK_UP })
                {
                    var before = Now;
                    if (!Key(vk)) return false;
                    if (!Until(() => Now != before))
                    {
                        if (dead) return false;
                        continue;
                    }
                    at = Part(before, Year) != Part(Now, Year) ? Year : Part(before, Month) != Part(Now, Month) ? Month : Day;
                    return true;
                }
            }
            return false;
        }

        private bool Put(int field, string digits)
        {
            if (Part(Now, field) == digits) return true;
            if (!MoveTo(field)) return false;
            if (!cell.Chars(digits)) dead = true;
            return Until(() => Part(Now, field) == digits);
        }

        private bool MoveTo(int field)
        {
            for (; at != field; at = (at + 1) % 3)
            {
                if (!Key(VK_RIGHT)) return false;
            }
            return true;
        }

        private static string Part(string day, int field) => day.Split('-')[field];

        private bool Key(int vk)
        {
            if (!cell.Key(vk)) dead = true;
            return !dead;
        }

        private bool Until(Func<bool> done)
        {
            if (!Read()) return false;
            var end = clock.NowMs + SettleMs;
            while (!done())
            {
                if (clock.NowMs >= end) return false;
                clock.Sleep(PollMs);
                if (!Read()) return false;
            }
            return true;
        }
    }
}
