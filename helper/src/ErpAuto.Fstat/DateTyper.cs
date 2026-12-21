using System;
using System.Diagnostics;
using System.Globalization;
using System.Threading;

namespace ErpAuto.Fstat;

/// <summary>날짜 칸 하나: 보이는 글 읽기 · 그 칸에만 가는 키 말 · 숫자 글자</summary>
public interface IDateBox
{
    string Text();
    void Key(int vk);
    void Chars(string digits);
}

/// <summary>
/// 날짜 칸(SysDateTimePick32, yyyy-MM-dd)에 그날 넣기(AC-17011.7). 왼쪽 · 오른쪽 키는 연 · 월 · 일을 돌아서 '왼쪽 셋'은 제자리다 —
/// 그래서 의원 PC 12-21에 됨 · 안 됨 · 안 됨이 되풀이되고 연도가 월 자리에 들어가 2026-06-12가 됐다.
/// 먼저 아래 키(안 바뀌면 위 키)로 무엇이 바뀌는지 봐서 지금 자리를 알아내고, 자리마다 넣은 뒤 다시 읽어 다르면 그 자리에서 선다
/// </summary>
public static class DateTyper
{
    private const int Year = 0, Month = 1, Day = 2;
    private static readonly TimeSpan Settle = TimeSpan.FromMilliseconds(500);

    /// <summary>그날이 되면 true. 자리를 못 알아내거나 넣은 값이 다르면 더 넣지 않고 false</summary>
    public static bool Set(IDateBox box, string day)
    {
        if (box.Text() == day) return true;
        if (Parts(box.Text()) == null || Parts(day) is not string[] want) return false;
        if (!(Where(box) is int at)) return false;
        var now = Parts(box.Text())!;
        if (now[Year] != want[Year] || now[Month] != want[Month])
        {
            // 31일에서 짧은 달로 가다 막히지 않게 1일부터. 앞날을 못 넣는 칸이 있을 수 있어 해가 줄 때는 연 먼저, 아니면 월 먼저
            if (!Put(box, ref at, Day, "01")) return false;
            var back = string.CompareOrdinal(want[Year], now[Year]) < 0;
            foreach (var field in back ? new[] { Year, Month } : new[] { Month, Year })
            {
                if (!Put(box, ref at, field, want[field])) return false;
            }
        }
        return Put(box, ref at, Day, want[Day]) && box.Text() == day;
    }

    /// <summary>
    /// 두 칸(시작 · 끝)에 기간을 넣을 때 끝 칸부터인가(AC-17015.9): 새 시작이 지금 끝보다 뒤면 끝부터 — 시작이 끝보다 뒤가 되는 순간이 없게.
    /// 지금 끝을 못 읽으면 시작부터(넣은 뒤 다시 읽어 틀리면 검색하지 않음)
    /// </summary>
    public static bool EndFirst(string endNow, string from) => Parts(endNow) != null && string.CompareOrdinal(from, endNow) > 0;

    private static string[]? Parts(string text) =>
        DateTime.TryParseExact(text, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _) ? text.Split('-') : null;

    /// <summary>
    /// 지금 고른 자리: 아래(안 되면 위) 키를 한 번 보내 가장 앞에서 바뀐 자리. 그 자리가 어느 쪽으로도 안 바뀌면(예: 앞날을 못 넣는 칸의 1일)
    /// 오른쪽 자리로 옮겨 다시 본다. 세 자리 모두 안 바뀌면 null
    /// </summary>
    private static int? Where(IDateBox box)
    {
        for (var tries = 0; tries < 3; tries++)
        {
            if (tries > 0) box.Key(Native.VK_RIGHT);
            foreach (var vk in new[] { Native.VK_DOWN, Native.VK_UP })
            {
                var before = box.Text();
                box.Key(vk);
                if (!Until(() => box.Text() != before)) continue;
                var a = Parts(before);
                var b = Parts(box.Text());
                if (a == null || b == null) return null;
                return a[Year] != b[Year] ? Year : a[Month] != b[Month] ? Month : Day;
            }
        }
        return null;
    }

    private static bool Put(IDateBox box, ref int at, int field, string digits)
    {
        if (Parts(box.Text()) is string[] p && p[field] == digits) return true;
        for (; at != field; at = (at + 1) % 3) box.Key(Native.VK_RIGHT);
        box.Chars(digits);
        return Until(() => Parts(box.Text()) is string[] now && now[field] == digits);
    }

    private static bool Until(Func<bool> done)
    {
        var clock = Stopwatch.StartNew();
        for (;;)
        {
            if (done()) return true;
            if (clock.Elapsed >= Settle) return false;
            Thread.Sleep(20);
        }
    }
}
