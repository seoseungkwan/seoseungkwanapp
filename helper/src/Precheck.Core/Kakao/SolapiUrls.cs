using System;
using System.Text.RegularExpressions;

namespace Precheck.Core.Kakao;

/// <summary>
/// 도우미가 붙는 솔라피 주소는 https://api.solapi.com의 정해 둔 셋뿐이다(spec kakao-alimtalk AC-11313.2, design.md 3-6).
/// 보내기 직전(SolapiApi · Windows 통로)마다 IsAllowed로 방법과 주소를 짝으로 본다 — POST /cash/v1/balance는 충전이라 막아야 한다.
/// Uri로 풀지 않고 글자 그대로 본다(점 조각·퍼센트 글자가 풀려 다른 경로가 되는 것을 막는다).
/// </summary>
public static class SolapiUrls
{
    public const string Base = "https://api.solapi.com";

    /// <summary>메시지 보내기(한 건). https://solapi.com/developers/api/messages</summary>
    public const string Send = Base + "/messages/v4/send-many/detail";

    /// <summary>남은 돈 읽기. https://solapi.com/developers/api/getBalance</summary>
    public const string Balance = Base + "/cash/v1/balance";

    private const string ListHead = Base + "/messages/v4/list?groupId=";
    private const string ListTail = "&limit=1";

    private static readonly Regex GroupShape = new Regex("^[A-Za-z0-9]{1,64}\\z", RegexOptions.CultureInvariant);

    /// <summary>솔라피 답의 묶음 번호가 주소 한 조각으로만 쓰일 글자인가.</summary>
    public static bool IsGroupId(string? groupId) => groupId != null && GroupShape.IsMatch(groupId);

    /// <summary>묶음의 메시지 한 건 보기(도착 확인). https://solapi.com/developers/api/msg-getList</summary>
    public static string List(string? groupId)
    {
        if (!IsGroupId(groupId)) throw new KakaoException(KakaoErrors.Failed);
        return ListHead + groupId + ListTail;
    }

    /// <summary>정해 둔 (방법, 주소) 셋과 글자 그대로 같은가.</summary>
    public static bool IsAllowed(string? method, string? url)
    {
        if (url == null) return false;
        if (method == "POST") return url == Send;
        if (method != "GET") return false;
        if (url == Balance) return true;
        return url.StartsWith(ListHead, StringComparison.Ordinal) && url.EndsWith(ListTail, StringComparison.Ordinal)
            && url.Length > ListHead.Length + ListTail.Length
            && IsGroupId(url.Substring(ListHead.Length, url.Length - ListHead.Length - ListTail.Length));
    }
}
