using System;
using System.Globalization;

namespace ErpAuto.Core.Contracts;

/// <summary>
/// 한국 날짜 글(yyyy-MM-dd) 도움. 한국 시간은 고정 UTC+9로 셈한다(spec erp-auto AC-17001.4):
/// net48 윈도에서 시간대 이름 찾기가 던질 수 있어 시간대 표를 쓰지 않는다
/// </summary>
public static class Ymd
{
    public static readonly TimeSpan Kst = TimeSpan.FromHours(9);
    private const string Format = "yyyy-MM-dd";
    private static readonly string[] Weekdays = { "월", "화", "수", "목", "금", "토", "일" };

    /// <summary>그 순간의 한국 시각</summary>
    public static DateTimeOffset ToKst(DateTimeOffset at) => at.ToOffset(Kst);

    /// <summary>그 순간의 한국 날짜 글</summary>
    public static string Today(DateTimeOffset now) => ToKst(now).ToString(Format, CultureInfo.InvariantCulture);

    public static bool IsValid(string? text) =>
        text != null && text.Length == 10 && DateTime.TryParseExact(text, Format, CultureInfo.InvariantCulture, DateTimeStyles.None, out _);

    private static DateTime Parse(string ymd)
    {
        if (!DateTime.TryParseExact(ymd, Format, CultureInfo.InvariantCulture, DateTimeStyles.None, out var day))
        {
            throw new FormatException("날짜 글이 아니다");
        }
        return day;
    }

    public static string AddDays(string ymd, int days) => Parse(ymd).AddDays(days).ToString(Format, CultureInfo.InvariantCulture);

    public static int Compare(string a, string b) => string.CompareOrdinal(a, b);

    /// <summary>그날 그 시각(한국)</summary>
    public static DateTimeOffset At(string ymd, int hour, int minute)
    {
        var day = Parse(ymd);
        return new DateTimeOffset(day.Year, day.Month, day.Day, hour, minute, 0, Kst);
    }

    /// <summary>요일 1=월 … 7=일</summary>
    public static int Weekday(string ymd)
    {
        var d = (int)Parse(ymd).DayOfWeek;
        return d == 0 ? 7 : d;
    }

    /// <summary>`12/19(토)`</summary>
    public static string Short(string ymd)
    {
        var day = Parse(ymd);
        return $"{day.Month}/{day.Day}({Weekdays[Weekday(ymd) - 1]})";
    }

    /// <summary>`12/19`</summary>
    public static string MonthDay(string ymd)
    {
        var day = Parse(ymd);
        return $"{day.Month}/{day.Day}";
    }

    /// <summary>`19:30`</summary>
    public static string Clock(DateTimeOffset at) => ToKst(at).ToString("HH:mm", CultureInfo.InvariantCulture);
}
