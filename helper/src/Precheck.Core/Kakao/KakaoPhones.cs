using System;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace Precheck.Core.Kakao;

/// <summary>전화번호 꼴·가리기·종류와 이름 가리기(spec kakao-alimtalk AC-11312.4·11314.1). 전체 번호는 이 클래스 밖 답에 싣지 않는다.</summary>
public static class KakaoPhones
{
    /// <summary>휴대폰.</summary>
    public const string Mobile = "m";

    /// <summary>번호는 있지만 휴대폰이 아님.</summary>
    public const string NotMobile = "t";

    /// <summary>번호 없음.</summary>
    public const string None = "n";

    /// <summary>이름을 모를 때 문자에 넣는 글.</summary>
    public const string NoName = "○○";

    private const char Hidden = '○';
    private const int MaxName = 40;

    private static readonly Regex MobileShape = new Regex("^01[016789][0-9]{7,8}\\z", RegexOptions.CultureInvariant);
    private static readonly Regex SenderForm = new Regex("^(?:0[0-9]{8,10}|1[0-9]{7})\\z", RegexOptions.CultureInvariant);
    private static readonly Regex NotDigit = new Regex("[^0-9]", RegexOptions.CultureInvariant);

    // 웹 답 검사(src/lib/kakao/reply.ts hasFullPhone)와 같은 꼴: 나눔 글자를 뺀 뒤 휴대폰 꼴이 보이면 답이 통째로 버려진다
    private static readonly Regex Separators = new Regex("[^\\p{L}\\p{N}*]", RegexOptions.CultureInvariant);
    private static readonly Regex FullPhone = new Regex("(?:01|821)[0-9]{8}", RegexOptions.CultureInvariant);
    private static readonly Regex NotLetter = new Regex("[^\\p{L}]", RegexOptions.CultureInvariant);

    /// <summary>휴대폰 꼴인가(숫자만 10~11자리, 01X).</summary>
    public static bool IsMobile(string? digits) => digits != null && MobileShape.IsMatch(digits);

    /// <summary>비트 휴대폰 칸 → 없으면 집 전화 칸에서 휴대폰 꼴 하나(숫자만). 둘 다 아니면 null. 알림톡을 보낼 때만 쓴다(답에는 싣지 않음).</summary>
    internal static string? MobileOf(string? mobile, string? home) => new[] { Digits(mobile), Digits(home) }.FirstOrDefault(IsMobile);

    /// <summary>보내는 번호 꼴인가(숫자만: 지역·휴대폰·070 9~11자리, 1588 같은 대표번호 8자리).</summary>
    public static bool IsSender(string? digits) => digits != null && SenderForm.IsMatch(digits);

    /// <summary>열쇠에 둘 수 있는 보내는 번호인가: 빈 글(카톡만 보내는 열쇠, AC-11323.2)이거나 보내는 번호 꼴.</summary>
    public static bool IsSenderOrNone(string? digits) => digits == "" || IsSender(digits);

    /// <summary>비트 휴대폰·집 전화 칸 → (가린 번호, 종류). 어느 칸이든 휴대폰 꼴이 있으면 m, 없으면 집 전화 · 휴대폰 칸 차례로 t, 숫자가 7자리도 안 되면 n.</summary>
    public static (string Mask, string Kind) Describe(string? mobile, string? home)
    {
        var first = Digits(mobile);
        var second = Digits(home);
        if (IsMobile(first)) return (Mask(first), Mobile);
        if (IsMobile(second)) return (Mask(second), Mobile);
        if (second.Length >= 7) return (Mask(second), NotMobile);
        return first.Length >= 7 ? (Mask(first), NotMobile) : ("", None);
    }

    /// <summary>가린 꼴 `010-****-1234` · `051-***-1105`(앞 2~3 · 별 3~4 · 끝 4). 숫자 7자리 이상만.</summary>
    public static string Mask(string digits)
    {
        if (digits == null || digits.Length < 7 || NotDigit.IsMatch(digits)) throw new ArgumentException("숫자 7자리 이상", nameof(digits));
        var head = digits.StartsWith("02", StringComparison.Ordinal) || digits[0] != '0' || digits.Length < 9 ? 2 : 3;
        var middle = digits.Length - head - 4 >= 4 ? 4 : 3;
        // 7·8자리(지역 번호 없는 집 전화·대표번호)는 앞 2자리만 보인다
        return digits.Substring(0, head) + "-" + new string('*', digits.Length == 8 ? 4 : middle) + "-" + digits.Substring(digits.Length - 4);
    }

    /// <summary>문자에 넣을 이름: 가운데 글자를 가린다(`김○늘` · `남○○늘` · 두 글자 `김○` · 한 글자 `○` · 없으면 `○○`).</summary>
    public static string MaskName(string? name)
    {
        var trimmed = (name ?? "").Trim();
        if (trimmed.Length == 0) return NoName;
        var letters = StringInfo.ParseCombiningCharacters(trimmed);
        string At(int i) => trimmed.Substring(letters[i], (i + 1 < letters.Length ? letters[i + 1] : trimmed.Length) - letters[i]);
        if (letters.Length == 1) return Hidden.ToString();
        return letters.Length == 2 ? At(0) + Hidden : At(0) + new string(Hidden, letters.Length - 2) + At(letters.Length - 1);
    }

    /// <summary>화면에 줄 이름(40자까지). 이름 칸에 휴대폰 꼴이 섞여 있으면 글자만 남긴다.</summary>
    public static string ShownName(string? name)
    {
        var text = (name ?? "").Trim();
        if (HasFullPhone(text)) text = NotLetter.Replace(text, "");
        return KakaoText.Cut(text, MaxName);
    }

    /// <summary>나눔 글자·전각 숫자를 풀었을 때 휴대폰 꼴이 보이는가.</summary>
    public static bool HasFullPhone(string text) => FullPhone.IsMatch(Separators.Replace(Wide(text), ""));

    /// <summary>숫자만. 전각 숫자는 보통 숫자로, 나라 번호 82는 0으로.</summary>
    public static string Digits(string? text)
    {
        var digits = NotDigit.Replace(Wide(text ?? ""), "");
        return digits.StartsWith("821", StringComparison.Ordinal) && digits.Length >= 11 ? "0" + digits.Substring(2) : digits;
    }

    private static string Wide(string text)
    {
        try
        {
            return text.Normalize(NormalizationForm.FormKC);
        }
        catch (ArgumentException)
        {
            return new string(text.Where(c => !char.IsSurrogate(c)).ToArray());
        }
    }
}
