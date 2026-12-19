using System;
using System.Globalization;
using System.Text.RegularExpressions;

namespace ErpAuto.Uis.Read;

// 웹 lib/parsers/uisarang/cells.ts · lib/analytics/dates.ts(날짜 칸) · erp/rxCode.ts · payload isUisRxText 옮김.
// 칸 값(Cell)은 null · double · string 셋 중 하나다(웹 Cell = string | number | null)
internal static class Cells
{
    private static readonly Regex Spaces = new Regex(@"\s+");
    private static readonly Regex NumberText = new Regex(@"^-?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$");
    private static readonly Regex Ymd = new Regex(@"^([0-9]{4})-([0-9]{2})-([0-9]{2})$");
    private static readonly Regex Compact = new Regex(@"^([0-9]{4})([0-9]{2})([0-9]{2})$");
    private static readonly Regex Separated = new Regex(@"^([0-9]{4})([-./])([0-9]{1,2})\2([0-9]{1,2})(?:(?:\s+|T)[0-9]{1,2}:[0-9]{2}(?::[0-9]{2}(?:\.[0-9]+)?)?)?$");
    private static readonly Regex Serial = new Regex(@"^[0-9]+(?:\.[0-9]+)?$");
    private const int ExcelEpoch = 25569;
    private const double MaxSafe = 9007199254740991d;

    /** 웹 String(cell) */
    public static string Text(object? cell)
    {
        switch (cell)
        {
            case null: return "";
            case string s: return s;
            case double d: return JsNumber(d);
            default: return Convert.ToString(cell, CultureInfo.InvariantCulture) ?? "";
        }
    }

    public static string JsNumber(double d)
    {
        if (double.IsNaN(d)) return "NaN";
        if (d == Math.Floor(d) && Math.Abs(d) < 1e21) return ((decimal)d).ToString(CultureInfo.InvariantCulture);
        return d.ToString("R", CultureInfo.InvariantCulture);
    }

    public static string Squash(object? cell) => cell == null ? "" : Spaces.Replace(Text(cell), "");

    public static string TextOf(object? cell) => cell == null ? "" : Text(cell).Trim();

    /** 빈칸 = null · 숫자 아닌 글자 = NaN */
    public static double? NumberOf(object? cell)
    {
        if (cell == null) return null;
        if (cell is double d) return double.IsInfinity(d) || double.IsNaN(d) ? double.NaN : d;
        var text = Regex.Replace(Text(cell), @"[\s,]", "");
        if (text == "") return null;
        return NumberText.IsMatch(text) ? double.Parse(text, NumberStyles.Float, CultureInfo.InvariantCulture) : double.NaN;
    }

    public static long Won(double n) => (long)Math.Truncate(n);

    public static bool IsCount(double? n) => n.HasValue && !double.IsNaN(n.Value) && n.Value == Math.Floor(n.Value) && Math.Abs(n.Value) <= MaxSafe && n.Value >= 0;

    public static bool IsSafeInteger(double d) => !double.IsNaN(d) && !double.IsInfinity(d) && d == Math.Floor(d) && Math.Abs(d) <= MaxSafe;

    public static string? FromDay(long day)
    {
        var date = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddDays(day);
        return date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
    }

    public static bool IsYmd(string s)
    {
        var m = Ymd.Match(s);
        if (!m.Success) return false;
        int y = int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture), mo = int.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture), d = int.Parse(m.Groups[3].Value, CultureInfo.InvariantCulture);
        // 웹 Date.UTC는 0 ~ 99년을 1900년대로 본다 → 그 해는 날짜가 아니다
        return y >= 100 && mo >= 1 && mo <= 12 && d >= 1 && d <= DateTime.DaysInMonth(y, mo);
    }

    public static int CompareYmd(string a, string b) => string.CompareOrdinal(a, b) < 0 ? -1 : string.CompareOrdinal(a, b) > 0 ? 1 : 0;

    private static string? SerialInRange(double n)
    {
        if (!(n >= 20000 && n <= 80000)) return null;
        var ymd = FromDay((long)Math.Floor(n) - ExcelEpoch);
        return ymd != null && IsYmd(ymd) ? ymd : null;
    }

    private static string? YmdFrom(string y, string m, string d)
    {
        var ymd = y + "-" + m.PadLeft(2, '0') + "-" + d.PadLeft(2, '0');
        return IsYmd(ymd) ? ymd : null;
    }

    /** 웹 parseDateCell */
    public static string? ParseDateCell(object? value)
    {
        if (value is double n) return SerialInRange(n);
        if (!(value is string text)) return null;
        var s = text.Trim();
        var compact = Compact.Match(s);
        if (compact.Success) return YmdFrom(compact.Groups[1].Value, compact.Groups[2].Value, compact.Groups[3].Value);
        var separated = Separated.Match(s);
        if (separated.Success) return YmdFrom(separated.Groups[1].Value, separated.Groups[3].Value, separated.Groups[4].Value);
        return Serial.IsMatch(s) ? SerialInRange(double.Parse(s, CultureInfo.InvariantCulture)) : null;
    }

    /** 웹 cells.ts dayOf */
    public static string? DayOf(object? cell)
    {
        if (cell is double d && IsSafeInteger(d) && d >= 10_000_000) return ParseDateCell(JsNumber(d));
        return ParseDateCell(cell);
    }

    /** 웹 rxCodeOf */
    public static string RxCodeOf(object? cell) => cell == null ? "" : Spaces.Replace(Text(cell), " ").Trim().ToUpperInvariant();

    /** 웹 addQty(소수 여섯 자리까지 오차 없이) */
    public static double AddQty(double a, double b)
    {
        double micro = JsRound(a * 1_000_000) + JsRound(b * 1_000_000);
        return IsSafeInteger(micro) ? micro / 1_000_000 + 0 : a + b;
    }

    private static double JsRound(double x) => Math.Floor(x + 0.5);

    private static readonly Regex Phone = new Regex(@"(?<![0-9])(?:0[0-9]{1,2}[-. ][0-9]{3,4}[-. ][0-9]{4}|01[016789][0-9]{7,8})(?![0-9])");
    private static readonly Regex NationalId = new Regex(@"(?<![0-9])[0-9]{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01])-[0-9]{7}(?![0-9])");
    private static readonly Regex Mail = new Regex(@"[^\s@]+@[^\s@]+\.[^\s@]+");

    private static bool HasControl(string s)
    {
        foreach (var ch in s)
        {
            var cat = char.GetUnicodeCategory(ch);
            if (cat == UnicodeCategory.Control || cat == UnicodeCategory.LineSeparator || cat == UnicodeCategory.ParagraphSeparator) return true;
        }
        return false;
    }

    /** 웹 isUisRxText: 1 ~ 100자 · 제어 글자 없음 · 전화 · 주민번호 · 메일 모양 없음 */
    public static bool IsUisRxText(string s) =>
        s.Length > 0 && s.Length <= 100 && !Phone.IsMatch(s) && !NationalId.IsMatch(s) && !Mail.IsMatch(s) && !HasControl(s);
}
