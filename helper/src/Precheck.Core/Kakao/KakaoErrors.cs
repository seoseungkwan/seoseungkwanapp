using Precheck.Core.Protocol;

namespace Precheck.Core.Kakao;

/// <summary>
/// 카톡알림 오류 번호(spec kakao-alimtalk design.md 7절). 글은 웹 lib/errors.ts 한 곳에 있다(TASK-1).
/// 도우미는 E-KAKAO-READ·SAVE(웹이 정함)를 내지 않는다. 열쇠·돈·한도 거절은 통로 오류가 아니라 답의 code 칸으로 준다(design.md 3-5).
/// </summary>
public static class KakaoErrors
{
    /// <summary>이 PC에 솔라피 열쇠가 없음.</summary>
    public const string NoKey = "E-KAKAO-NOKEY";

    /// <summary>솔라피가 열쇠를 받지 않음(틀린 열쇠·서명·권한·허용 IP 밖) · 열쇠 글자가 틀림.</summary>
    public const string Key = "E-KAKAO-KEY";

    /// <summary>남은 돈 부족.</summary>
    public const string Money = "E-KAKAO-MONEY";

    /// <summary>보내는 번호가 솔라피에 등록되지 않음.</summary>
    public const string Sender = "E-KAKAO-SENDER";

    /// <summary>연결 끊김 · 30초 넘음. POST가 끊겼으면 솔라피가 받았을 수도 있다(그래서 같은 줄을 다시 보내지 않는다). 환자에게 보내기는 POST 뒤 갔는지 모르는 답도 모두 이 번호다.</summary>
    public const string Net = "E-KAKAO-NET";

    /// <summary>그 밖의 거절 · 모르는 번호 · 읽을 수 없는 답 · 막은 주소 · 다른 도우미가 잠금을 쥠.</summary>
    public const string Failed = "E-KAKAO-FAILED";

    /// <summary>이 PC에서 오늘 10건을 이미 보냄.</summary>
    public const string Limit = "E-KAKAO-LIMIT";

    /// <summary>같은 줄 번호를 이미 보냄(보내기를 시작함).</summary>
    public const string Again = "E-KAKAO-AGAIN";

    /// <summary>솔라피가 카톡을 거절: 통과한 문구와 안 맞음 · 채널 문제.</summary>
    public const string Talk = "E-KAKAO-TALK";

    /// <summary>문구를 솔라피 것과 다시 이어야 함: 통과한 문구가 아님 · 채널이나 빈칸이 다름 · 카톡만 보내는 열쇠로 문자를 보내려 함. 보내지 않았다.</summary>
    public const string Template = "E-KAKAO-TEMPLATE";

    /// <summary>한국 시각 밤 9시~아침 8시라 환자에게 보내지 않음 · 솔라피가 밤이라 막음(3108).</summary>
    public const string Night = "E-KAKAO-NIGHT";

    /// <summary>카톡을 안 쓰는(알림톡을 못 받는) 번호(3104 · 3107).</summary>
    public const string NoTalk = "E-KAKAO-NOTALK";

    /// <summary>비트에 이름이나 휴대폰이 없음 · 같은 차트번호에 다른 이름이나 휴대폰이 섞여 있음 · 솔라피가 없는 번호라고 함(3010).</summary>
    public const string Phone = "E-KAKAO-PHONE";
}

/// <summary>카톡알림 오류 번호 하나를 싣는 예외. 글에는 번호만 들어간다(답 몸통·열쇠·전화번호를 싣지 않는다, AC-11313.1).</summary>
public sealed class KakaoException : HelperException
{
    public KakaoException(string code) : base(code) { }
}
