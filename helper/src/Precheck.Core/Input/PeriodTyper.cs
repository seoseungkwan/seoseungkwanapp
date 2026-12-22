using System;
using System.Globalization;

namespace Precheck.Core.Input;

/// <summary>내원내역의 날짜 칸 하나(보이는 글 yyyy-MM-dd). Key · Chars는 그 칸에만 가고, 비트가 답하지 않거나 다른 창이 떠 있으면 false다.</summary>
public interface IDateCell
{
    string Text();

    bool Key(int vk);

    bool Chars(string digits);
}

/// <summary>
/// 윈도우 날짜 칸에 기간 넣기(input-period AC-19101.4 · AC-19101.5). 의사랑 자동 마감의 DateTyper(erp-auto AC-17011.7)에서 된 방법이다:
/// 왼쪽 · 오른쪽 키는 연 · 월 · 일을 돌아서 지금 자리를 알 수 없으므로, 위 · 아래 키로 무엇이 바뀌는지 먼저 본다.
/// 넣는 동안에도 시작이 끝을 넘지 않게, 기간이 넓어지는 칸은 연 → 월 → 일, 좁아지는 칸은 일 → 월 → 연 차례로 넣는다.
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
    private const int PollMs = 20;

    private static readonly int[] CoarseFirst = { Year, Month, Day };
    private static readonly int[] FineFirst = { Day, Month, Year };

    /// <summary>두 칸을 first ~ last로. 새 시작이 지금 끝보다 늦으면 끝부터다. 앞 칸을 못 맞추면 뒤 칸은 건드리지 않는다.</summary>
    public static bool SetPeriod(IDateCell from, IDateCell to, string first, string last, IWaitClock clock)
    {
        if (from == null) throw new ArgumentNullException(nameof(from));
        if (to == null) throw new ArgumentNullException(nameof(to));
        bool Start() => Set(from, first, Before(first, from.Text()), clock);
        bool End() => Set(to, last, Before(to.Text(), last), clock);
        var done = Before(to.Text(), first) ? End() && Start() : Start() && End();
        return done && from.Text() == first && to.Text() == last;
    }

    /// <summary>한 칸을 그날로. 한 차례로 안 되면(앞날을 못 넣는 칸, 그 달에 없는 날) 다른 차례로 한 번 더 한다. 답이 없으면 바로 끝낸다.</summary>
    public static bool Set(IDateCell cell, string day, bool widening, IWaitClock clock)
    {
        if (cell == null) throw new ArgumentNullException(nameof(cell));
        if (clock == null) throw new ArgumentNullException(nameof(clock));
        if (cell.Text() == day) return true;
        if (Parts(cell.Text()) == null || !(Parts(day) is string[] want)) return false;
        var typing = new Typing(cell, clock);
        return typing.Pass(day, want, widening) || (!typing.Dead && typing.Pass(day, want, !widening));
    }

    private static bool Before(string a, string b) => string.CompareOrdinal(a, b) < 0;

    private static string[]? Parts(string text) =>
        DateTime.TryParseExact(text, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _) ? text.Split('-') : null;

    private sealed class Typing
    {
        private readonly IDateCell cell;
        private readonly IWaitClock clock;
        private int at;

        public Typing(IDateCell cell, IWaitClock clock)
        {
            this.cell = cell;
            this.clock = clock;
        }

        /// <summary>키 하나에 답이 없었다. 그 뒤로는 아무것도 보내지 않는다.</summary>
        public bool Dead { get; private set; }

        public bool Pass(string day, string[] want, bool coarseFirst)
        {
            if (cell.Text() == day) return true;
            if (!Find(Before(cell.Text(), day)) || !(Parts(cell.Text()) is string[] now)) return false;
            var moves = now[Year] != want[Year] || now[Month] != want[Month];
            // 31일에서 짧은 달로 가다 막히지 않게. 28일은 어느 달에나 있다
            if (coarseFirst && moves && string.CompareOrdinal(now[Day], "28") > 0 && !Put(Day, "28")) return false;
            foreach (var field in coarseFirst ? CoarseFirst : FineFirst)
            {
                if (!Put(field, want[field])) return false;
            }
            return cell.Text() == day;
        }

        /// <summary>지금 고른 자리: 넣을 날 쪽으로 한 칸 움직여 무엇이 바뀌는지 본다. 어느 쪽으로도 안 바뀌면 오른쪽 자리로 옮겨 다시 본다.</summary>
        private bool Find(bool up)
        {
            for (var tries = 0; tries < 3; tries++)
            {
                if (tries > 0 && !Key(VK_RIGHT)) return false;
                foreach (var vk in up ? new[] { VK_UP, VK_DOWN } : new[] { VK_DOWN, VK_UP })
                {
                    var before = cell.Text();
                    if (!Key(vk)) return false;
                    if (!Until(() => cell.Text() != before)) continue;
                    if (!(Parts(before) is string[] a) || !(Parts(cell.Text()) is string[] b)) return false;
                    at = a[Year] != b[Year] ? Year : a[Month] != b[Month] ? Month : Day;
                    return true;
                }
            }
            return false;
        }

        private bool Put(int field, string digits)
        {
            if (Is(field, digits)) return true;
            for (; at != field; at = (at + 1) % 3)
            {
                if (!Key(VK_RIGHT)) return false;
            }
            if (!cell.Chars(digits)) Dead = true;
            return !Dead && Until(() => Is(field, digits));
        }

        private bool Is(int field, string digits) => Parts(cell.Text()) is string[] now && now[field] == digits;

        private bool Key(int vk)
        {
            if (!cell.Key(vk)) Dead = true;
            return !Dead;
        }

        private bool Until(Func<bool> done)
        {
            var end = clock.NowMs + SettleMs;
            while (!done())
            {
                if (clock.NowMs >= end) return false;
                clock.Sleep(PollMs);
            }
            return true;
        }
    }
}
