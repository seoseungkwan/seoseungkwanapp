using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Precheck.Core.Bit;
using Precheck.Core.Protocol;

namespace Precheck.Core.Closing;

/// <summary>처방 코드 한 줄: 앞뒤 공백 없는 대문자 코드·비트 코드표 이름(없으면 null)·나온 진료 수.</summary>
public sealed class ClosingCode
{
    [JsonPropertyName("code")]
    public string Code { get; set; } = "";

    [JsonPropertyName("name")]
    public string? Name { get; set; }

    [JsonPropertyName("visits")]
    public long Visits { get; set; }
}

/// <summary>비트 예약 메모 한 줄: 번호('Memo'+번호 꼴이면 번호만)·이름(없으면 null).</summary>
public sealed class ClosingMemoKind
{
    [JsonPropertyName("kind")]
    public string Kind { get; set; } = "";

    [JsonPropertyName("name")]
    public string? Name { get; set; }
}

/// <summary>closing.codes 답 { codes, kinds }(design.md 2절 ClosingCodes).</summary>
public sealed class ClosingCodesResult
{
    public ClosingCodesResult(IReadOnlyList<ClosingCode> codes, IReadOnlyList<ClosingMemoKind> kinds)
    {
        Codes = codes;
        Kinds = kinds;
    }

    [JsonPropertyName("codes")]
    public IReadOnlyList<ClosingCode> Codes { get; }

    [JsonPropertyName("kinds")]
    public IReadOnlyList<ClosingMemoKind> Kinds { get; }
}

/// <summary>closing.findCodes 코드 한 줄: 앞뒤 공백 없는 대문자 코드·비트 코드표 이름(없으면 null).</summary>
public sealed class ClosingFoundCode
{
    [JsonPropertyName("code")]
    public string Code { get; set; } = "";

    [JsonPropertyName("name")]
    public string? Name { get; set; }
}

/// <summary>closing.findCodes 답 { codes }(erp-closing-range design.md 10절).</summary>
public sealed class ClosingFindCodesResult
{
    public ClosingFindCodesResult(IReadOnlyList<ClosingFoundCode> codes)
    {
        Codes = codes;
    }

    [JsonPropertyName("codes")]
    public IReadOnlyList<ClosingFoundCode> Codes { get; }
}

/// <summary>
/// closing.codes(REQ-3602, design.md 3-2·3-3): 어제까지 365일 동안 이 병원 외래 진료에 나온 처방 코드를 진료 수 차례로 2,000개까지,
/// 이름은 비트 코드표 첫 줄. 코드·진료 수·이름은 문장 하나 ClosingSql.CodeListSql(50초, TASK-16 AC-3616.3)로 읽고, 예약 메모 목록은 ClosingSql.MemoKindsSql(15초).
/// 환자 줄은 읽지 않는다(코드·이름·수만). 예약 메모 번호 규칙 MemoKind는 closing.day 예약 표(ClosingDay)도 같이 쓴다(AC-3616.1).
/// closing.findCodes(erp-closing-range REQ-3708)도 여기 있다(Find): 비트 코드표에 등록된 코드 전부에서 글자로 30개까지 찾는다.
/// </summary>
public static class ClosingCodes
{
    public const int MaxCodes = 2000;

    /// <summary>closing.findCodes 답 코드 수(FindCodesSql TOP 30).</summary>
    public const int MaxFound = 30;

    /// <summary>closing.findCodes 글자 길이(앞뒤 공백 뗀 뒤, commands.json text min·max와 같다).</summary>
    public const int MinFindText = 2;
    public const int MaxFindText = 20;

    /// <summary>어제까지 며칠(오늘은 넣지 않는다).</summary>
    public const int Days = 365;

    private const int MaxNameLength = 100;

    // AC-3602.2: 이름에 남기면 안 되는 글자는 revenue.days 코드 이름 규칙(RevenueDays.CleanName)과 같다:
    // 줄바꿈·제어 문자(C0·DEL·C1·U+2028·U+2029)와 짝 없는 대리쌍. 이어진 것은 빈칸 하나로 바꾼다
    private static readonly Regex NameJunk = new Regex(
        @"(?:[\u0000-\u001F\u007F-\u009F\u2028\u2029]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF])+",
        RegexOptions.CultureInvariant);

    // 비트 예약 메모 코드 'Memo14' → 예약의 RsvRefMem '14'(대소문자 무시). 예약 표의 옛 줄도 'Memo1' 꼴이다(AC-3616.1)
    private static readonly Regex MemoNumber = new Regex(@"^Memo([0-9]+)\z", RegexOptions.CultureInvariant | RegexOptions.IgnoreCase);

    private static readonly IReadOnlyDictionary<string, object?> NoValues = new Dictionary<string, object?>();

    public static ClosingCodesResult Read(IBitDb db, string hospitalScope, DateTime today)
    {
        if (db == null) throw new ArgumentNullException(nameof(db));
        var end = today.Date;
        var first = end.AddDays(-Days);
        var last = end.AddDays(-1);

        // CodeListSql: 반열린 기간(@from 0시 ≤ 접수 시각 < 오늘 0시) Char(12)와 코드표 줄을 고를 첫날·마지막 날 Char(8)(design.md 3-2)
        var listArgs = new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["@from"] = Key(first) + "0000",
            ["@to"] = Key(end) + "0000",
            ["@first"] = Key(first),
            ["@last"] = Key(last),
            ["@hospital"] = hospitalScope,
        };

        var list = ClosingRead.Query(db, ClosingSql.CodeListSql, listArgs, ClosingSql.CodesTimeout);
        var memos = ClosingRead.Query(db, ClosingSql.MemoKindsSql, NoValues, Sql.MetaTimeout);
        return new ClosingCodesResult(Codes(list), Kinds(memos));
    }

    /// <summary>
    /// closing.findCodes(REQ-3708 AC-3708.1, design.md 10절): 앞뒤 공백 뗀 2~20자 글자로 FindCodesSql(15초) 한 번. @day = 도우미 PC 오늘,
    /// @starts = 글자 + '%', @contains = '%' + 글자 + '%'(글자 안의 %·_·[는 [%]·[_]·[[]). 글자가 틀리면 DB에 닿기 전에 E-HELPER-BAD-MESSAGE
    /// (명령 표가 먼저 막는다). 답 줄은 도우미에서도 앞뒤 공백 뗀 대문자 코드로 겹침 없이(먼저 온 이름) 코드 글자 차례 30개까지, 빈 코드는 빼고
    /// 이름은 revenue.days 규칙(CleanName)으로 지운다. 환자 표는 읽지 않는다(코드표만).
    /// </summary>
    public static ClosingFindCodesResult Find(IBitDb db, string? text, DateTime today)
    {
        if (db == null) throw new ArgumentNullException(nameof(db));
        var wanted = (text ?? "").Trim();
        if (wanted.Length < MinFindText || wanted.Length > MaxFindText) throw new HelperException(ErrorCodes.BadMessage);

        var like = LikeText(wanted);
        var args = new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["@day"] = Key(today.Date),
            ["@starts"] = like + "%",
            ["@contains"] = "%" + like + "%",
        };

        var found = new Dictionary<string, ClosingFoundCode>(StringComparer.Ordinal);
        foreach (var row in ClosingRead.Query(db, ClosingSql.FindCodesSql, args, ClosingSql.FindTimeout))
        {
            if (row == null || row.Count < 2) throw ClosingRead.ReadFailed();
            var code = ClosingDay.NormalCode(ClosingRead.Text(row[0]));
            var name = CleanName(ClosingRead.Text(row[1]));
            if (code.Length == 0) continue;
            if (found.TryGetValue(code, out var same))
            {
                same.Name ??= name;
                continue;
            }
            found[code] = new ClosingFoundCode { Code = code, Name = name };
        }
        return new ClosingFindCodesResult(found.Values.OrderBy(code => code.Code, StringComparer.Ordinal).Take(MaxFound).ToList());
    }

    /// <summary>LIKE 글자 그대로 찾기: %·_·[를 [%]·[_]·[[]로 바꾼다(그 밖의 글자는 그대로, ]는 [ 없이 글자 그대로다).</summary>
    private static string LikeText(string text)
    {
        var like = new StringBuilder(text.Length);
        foreach (var c in text)
        {
            if (c == '%' || c == '_' || c == '[') like.Append('[').Append(c).Append(']');
            else like.Append(c);
        }
        return like.ToString();
    }

    /// <summary>
    /// 예약 메모 번호 하나(AC-3616.1): 앞뒤 공백을 떼고, 'Memo'+숫자(대소문자 무시)면 숫자만 남긴다. 다른 꼴('A1'·'MemoA'·'Memo 1')은 앞뒤 공백만 뗀다.
    /// closing.codes kinds와 closing.day reservations.kinds가 같은 번호가 되도록 둘 다 이 함수를 쓴다.
    /// </summary>
    public static string MemoKind(string? raw)
    {
        var kind = (raw ?? "").Trim();
        var number = MemoNumber.Match(kind);
        return number.Success ? number.Groups[1].Value : kind;
    }

    /// <summary>
    /// CodeListSql 줄 [코드, 진료 수, 이름]: 공백을 떼어 같아진 코드는 진료 수를 더해 한 줄(이름은 먼저 있는 것), 빈 코드는 뺀다.
    /// 진료 수 많은 차례(같으면 코드 글자 차례)로 2,000개까지. 이름은 revenue.days 규칙으로 지운다(CleanName).
    /// </summary>
    private static IReadOnlyList<ClosingCode> Codes(IReadOnlyList<IReadOnlyList<object?>> list)
    {
        var merged = new Dictionary<string, ClosingCode>(StringComparer.Ordinal);
        foreach (var row in list)
        {
            if (row == null || row.Count < 3) throw ClosingRead.ReadFailed();
            var code = ClosingDay.NormalCode(ClosingRead.Text(row[0]));
            var visits = ClosingRead.Number(row[1]);
            var name = CleanName(ClosingRead.Text(row[2]));
            if (code.Length == 0) continue;
            if (merged.TryGetValue(code, out var same))
            {
                same.Visits += visits;
                same.Name ??= name;
                continue;
            }
            merged[code] = new ClosingCode { Code = code, Name = name, Visits = visits };
        }
        return merged.Values
            .OrderByDescending(code => code.Visits)
            .ThenBy(code => code.Code, StringComparer.Ordinal)
            .Take(MaxCodes)
            .ToList();
    }

    /// <summary>예약 메모 목록 차례 그대로. 'Memo'+숫자는 숫자만, 다른 꼴은 앞뒤 공백만 뗀다. 빈 번호·겹친 번호는 뺀다(첫 줄이 남는다).</summary>
    private static IReadOnlyList<ClosingMemoKind> Kinds(IReadOnlyList<IReadOnlyList<object?>> memos)
    {
        var kinds = new List<ClosingMemoKind>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var row in memos)
        {
            if (row == null || row.Count < 2) throw ClosingRead.ReadFailed();
            var kind = MemoKind(ClosingRead.Text(row[0]));
            if (kind.Length == 0 || !seen.Add(kind)) continue;
            kinds.Add(new ClosingMemoKind { Kind = kind, Name = CleanName(ClosingRead.Text(row[1])) });
        }
        return kinds;
    }

    /// <summary>revenue.days 이름 규칙: 줄바꿈·제어 문자·짝 없는 대리쌍을 빈칸 하나로 바꾸고 앞뒤 공백을 뺀 뒤 100자까지(대리쌍은 쪼개지 않는다). 비면 null.</summary>
    internal static string? CleanName(string? raw)
    {
        if (raw == null) return null;
        var name = NameJunk.Replace(raw, " ").Trim();
        if (name.Length > MaxNameLength)
        {
            var cut = char.IsHighSurrogate(name[MaxNameLength - 1]) ? MaxNameLength - 1 : MaxNameLength;
            name = name.Substring(0, cut).TrimEnd();
        }
        return name.Length == 0 ? null : name;
    }

    private static string Key(DateTime day) => day.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
}
