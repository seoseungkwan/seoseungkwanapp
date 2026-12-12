using System;
using System.Globalization;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace Precheck.Core.Kakao;

/// <summary>
/// 솔라피 서명 머리(spec kakao-alimtalk AC-11313.2): `HMAC-SHA256 apiKey={키}, date={UTC ISO}, salt={무작위 32자}, signature={16진}`.
/// 서명 = HMAC-SHA256(date + salt, 비밀 열쇠) 소문자 16진. 솔라피는 시계가 15분 넘게 어긋나거나 같은 서명이 또 오면 거절한다.
/// https://solapi.com/developers/api/authentication-api-key
/// </summary>
public static class SolapiAuth
{
    // 머리에 넣는 글자: 보이는 ASCII에서 쉼표 뺌(줄바꿈·쉼표로 다른 칸을 끼워 넣지 못하게)
    private static readonly Regex KeyText = new Regex("^[\\x21-\\x2B\\x2D-\\x7E]+\\z", RegexOptions.CultureInvariant);

    /// <summary>열쇠 칸 글자인가: 빈칸·제어 글자·쉼표·한글 없는 1~max자.</summary>
    public static bool IsKeyText(string? text, int max) => text != null && text.Length <= max && KeyText.IsMatch(text);

    public static string Header(SolapiCredentials key, DateTimeOffset now, string salt)
    {
        if (key == null) throw new ArgumentNullException(nameof(key));
        if (salt == null) throw new ArgumentNullException(nameof(salt));
        var date = now.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);
        return "HMAC-SHA256 apiKey=" + key.ApiKey + ", date=" + date + ", salt=" + salt + ", signature=" + Signature(key.Secret, date, salt);
    }

    public static string Signature(string secret, string date, string salt)
    {
        using (var hmac = new HMACSHA256(Encoding.UTF8.GetBytes(secret)))
        {
            return Hex(hmac.ComputeHash(Encoding.UTF8.GetBytes(date + salt)));
        }
    }

    /// <summary>무작위 32자(16진). 요청마다 새로 만든다.</summary>
    public static string NewSalt()
    {
        var bytes = new byte[16];
        using (var random = RandomNumberGenerator.Create()) random.GetBytes(bytes);
        return Hex(bytes);
    }

    private static string Hex(byte[] bytes) => string.Concat(bytes.Select(b => b.ToString("x2", CultureInfo.InvariantCulture)));
}
