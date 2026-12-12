using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using Precheck.Core.Protocol;

namespace Precheck.Core.Kakao;

/// <summary>문자 · 카톡 글(spec kakao-alimtalk AC-11312.4·11313.3·11325.2): `{환자명}` 채우기 · EUC-KR 바이트로 SMS/LMS 정하기 · 솔라피 문구의 `#{빈칸}`.</summary>
public static class KakaoText
{
    public const string NameSlot = "{환자명}";
    public const string Sms = "SMS";
    public const string Lms = "LMS";

    /// <summary>카톡(알림톡).</summary>
    public const string Ata = "ATA";

    /// <summary>SMS 한도(https://solapi.com/developers/api/messages-sms: 90바이트, 한글 2 · 영문·숫자·빈칸·줄바꿈 1).</summary>
    public const int SmsBytes = 90;

    /// <summary>솔라피 문구 하나에 채울 수 있는 빈칸 수.</summary>
    public const int MaxBlanks = 20;

    public const int MaxBlankName = 50;

    private static readonly Regex BlankShape = new Regex("#\\{([^{}]*)\\}", RegexOptions.CultureInvariant);

    /// <summary>줄바꿈을 LF 하나로 맞춘다(CRLF가 2바이트로 세어져 LMS가 되지 않게).</summary>
    public static string Lines(string text) => (text ?? throw new ArgumentNullException(nameof(text))).Replace("\r\n", "\n").Replace('\r', '\n');

    public static string Fill(string text, string maskedName) => text.Replace(NameSlot, maskedName);

    /// <summary>EUC-KR로 센 길이. EUC-KR에서 ASCII는 1바이트, 그 밖의 글자는 모두 2바이트다(코드페이지 꾸러미 없이 셈).</summary>
    public static int Bytes(string text) => text.Sum(c => c < '\u0080' ? 1 : 2);

    public static string TypeOf(string text) => Bytes(text) <= SmsBytes ? Sms : Lms;

    /// <summary>채울 수 있는 빈칸 이름인가: 1~50자, 제어 글자와 솔라피가 빈칸 이름에 받지 않는 글자(`#{}.`)가 없음.</summary>
    public static bool IsBlankName(string name) =>
        name.Length <= MaxBlankName && name.Trim().Length > 0 && name.IndexOfAny(new[] { '#', '{', '}', '.' }) < 0
        && !name.Any(char.IsControl) && FieldSpec.IsWellFormedUtf16(name);

    /// <summary>글들에 든 빈칸 이름(나온 차례, 겹치면 하나).</summary>
    public static IReadOnlyList<string> BlanksOf(params string?[] texts) =>
        texts.SelectMany(text => BlankShape.Matches(text ?? "").Cast<Match>()).Select(match => match.Groups[1].Value).Distinct(StringComparer.Ordinal).ToList();

    /// <summary>빈칸을 값으로 한 번만 채운다(값 안의 `#{…}`는 글자 그대로). 값이 없는 빈칸은 그대로 남는다.</summary>
    public static string FillBlanks(string text, IReadOnlyDictionary<string, string> values) =>
        BlankShape.Replace(text, match => values.TryGetValue(match.Groups[1].Value, out var value) ? value : match.Value);

    /// <summary>max자까지만(짝 글자를 가르지 않는다).</summary>
    public static string Cut(string text, int max) => text.Length <= max ? text : text.Substring(0, char.IsHighSurrogate(text[max - 1]) ? max - 1 : max);
}
