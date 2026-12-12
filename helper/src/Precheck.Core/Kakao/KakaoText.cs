using System;
using System.Linq;

namespace Precheck.Core.Kakao;

/// <summary>문자 글(spec kakao-alimtalk AC-11312.4·11313.3): `{환자명}` 채우기 · EUC-KR 바이트로 SMS/LMS 정하기.</summary>
public static class KakaoText
{
    public const string NameSlot = "{환자명}";
    public const string Sms = "SMS";
    public const string Lms = "LMS";

    /// <summary>SMS 한도(https://solapi.com/developers/api/messages-sms: 90바이트, 한글 2 · 영문·숫자·빈칸·줄바꿈 1).</summary>
    public const int SmsBytes = 90;

    /// <summary>줄바꿈을 LF 하나로 맞춘다(CRLF가 2바이트로 세어져 LMS가 되지 않게).</summary>
    public static string Lines(string text) => (text ?? throw new ArgumentNullException(nameof(text))).Replace("\r\n", "\n").Replace('\r', '\n');

    public static string Fill(string text, string maskedName) => text.Replace(NameSlot, maskedName);

    /// <summary>EUC-KR로 센 길이. EUC-KR에서 ASCII는 1바이트, 그 밖의 글자는 모두 2바이트다(코드페이지 꾸러미 없이 셈).</summary>
    public static int Bytes(string text) => text.Sum(c => c < '\u0080' ? 1 : 2);

    public static string TypeOf(string text) => Bytes(text) <= SmsBytes ? Sms : Lms;
}
