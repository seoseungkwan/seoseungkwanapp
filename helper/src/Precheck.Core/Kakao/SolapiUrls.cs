using System;
using System.Text.RegularExpressions;

namespace Precheck.Core.Kakao;

/// <summary>
/// 도우미가 붙는 솔라피 주소는 https://api.solapi.com의 정해 둔 꼴뿐이다: 보내기 · 도착 보기 · 남은 돈 셋과 카톡 채널 · 문구 읽기
/// (spec kakao-alimtalk AC-11313.2 · AC-11325.4, design.md 3-6 · 3-8). POST는 보내기 하나라 문구 만들기 · 지우기 · 채널 잇기가 모두 막힌다.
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

    /// <summary>카톡 채널 목록.</summary>
    public const string Channels = Base + "/kakao/v2/channels?limit=100";

    /// <summary>알림톡 문구 목록 첫 쪽.</summary>
    public const string Templates = Base + "/kakao/v2/templates?limit=100";

    private const string NextHead = Templates + "&startKey=";
    private const string TemplateHead = Base + "/kakao/v2/templates?templateId=";

    private static readonly Regex IdShape = new Regex("^[A-Za-z0-9_-]{1,64}\\z", RegexOptions.CultureInvariant);
    private static readonly Regex GroupShape = new Regex("^[A-Za-z0-9]{1,64}\\z", RegexOptions.CultureInvariant);

    /// <summary>솔라피 답의 묶음 번호가 주소 한 조각으로만 쓰일 글자인가.</summary>
    public static bool IsGroupId(string? groupId) => groupId != null && GroupShape.IsMatch(groupId);

    /// <summary>묶음의 메시지 한 건 보기(도착 확인). https://solapi.com/developers/api/msg-getList</summary>
    public static string List(string? groupId)
    {
        if (!IsGroupId(groupId)) throw new KakaoException(KakaoErrors.Failed);
        return ListHead + groupId + ListTail;
    }

    /// <summary>채널 · 문구 번호(다음 쪽 열쇠도)가 주소 한 조각으로만 쓰일 글자인가.</summary>
    public static bool IsId(string? id) => id != null && IdShape.IsMatch(id);

    /// <summary>알림톡 문구 목록 다음 쪽.</summary>
    public static string TemplatesNext(string? startKey) => NextHead + Id(startKey);

    /// <summary>문구 하나(보내기 바로 전에 다시 본다).</summary>
    public static string Template(string? templateId) => TemplateHead + Id(templateId) + ListTail;

    private static string Id(string? id) => id != null && IsId(id) ? id : throw new KakaoException(KakaoErrors.Failed);

    /// <summary>정해 둔 (방법, 주소) 꼴과 글자 그대로 같은가.</summary>
    public static bool IsAllowed(string? method, string? url)
    {
        if (url == null) return false;
        if (method == "POST") return url == Send;
        if (method != "GET") return false;
        if (url == Balance || url == Channels || url == Templates) return true;
        return IsGroupId(Between(url, ListHead, ListTail)) || IsId(Between(url, NextHead, "")) || IsId(Between(url, TemplateHead, ListTail));
    }

    /// <summary>head와 tail 사이 글자. 그 꼴이 아니면 null.</summary>
    private static string? Between(string url, string head, string tail) =>
        url.Length > head.Length + tail.Length && url.StartsWith(head, StringComparison.Ordinal) && url.EndsWith(tail, StringComparison.Ordinal)
            ? url.Substring(head.Length, url.Length - head.Length - tail.Length)
            : null;
}
