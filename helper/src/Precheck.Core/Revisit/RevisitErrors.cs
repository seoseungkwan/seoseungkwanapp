using Precheck.Core.Protocol;

namespace Precheck.Core.Revisit;

/// <summary>
/// 리비짓 넣기 오류 번호(spec revisit-sync AC-9712.3·9712.4, design.md 3-11). 글은 웹 lib/errors.ts 한 곳에 있다(TASK-6).
/// 도우미는 E-REVISIT-READ·SAVE·TAGS(웹이 정함)를 내지 않는다.
/// </summary>
public static class RevisitErrors
{
    /// <summary>토큰 401 · 자원 401이 새 토큰으로도 되풀이됨 · 열쇠 글자가 틀림.</summary>
    public const string Key = "E-REVISIT-KEY";

    /// <summary>토큰 403(허용 IP 밖).</summary>
    public const string Ip = "E-REVISIT-IP";

    /// <summary>토큰을 받은 뒤 자원 403·404(병원 번호가 맞지 않음).</summary>
    public const string Hospital = "E-REVISIT-HOSPITAL";

    /// <summary>429가 다시 하기 3번 뒤에도 · 이 PC에서 다른 넣기가 돌고 있음.</summary>
    public const string Busy = "E-REVISIT-BUSY";

    /// <summary>5xx·연결 끊김·60초 넘음이 다시 하기 3번 뒤에도.</summary>
    public const string Net = "E-REVISIT-NET";

    /// <summary>묶음 상태를 5분 동안 보아도 끝나지 않음.</summary>
    public const string Timeout = "E-REVISIT-TIMEOUT";

    /// <summary>400·409·413·넘겨받기·묶음 failed·모르는 답·막은 주소.</summary>
    public const string Failed = "E-REVISIT-FAILED";

    /// <summary>이 PC에 리비짓 열쇠가 없음.</summary>
    public const string NoKey = "E-REVISIT-NOKEY";
}

/// <summary>리비짓 오류 번호 하나를 싣는 예외. 글에는 번호만 들어간다(답 몸통·주소·열쇠·토큰을 싣지 않는다, AC-9713.5).</summary>
public sealed class RevisitException : HelperException
{
    public RevisitException(string code) : base(code) { }
}
