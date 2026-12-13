using System;
using System.Collections.Generic;

namespace Precheck.Core.Kakao;

/// <summary>
/// 솔라피 HTTP 통로(spec kakao-alimtalk AC-11313.2, design.md 3-6). Windows 쪽 SolapiHttpTransport(TASK-9)가 만든다:
/// TLS 1.2 이상 · 넘겨주기 따라가지 않음 · SolapiApi.RequestTimeout(30초) · SolapiUrls.IsAllowed가 아니면 보내지 않음.
/// 답 번호는 그대로 돌려주고(4xx·5xx도 예외 아님), 연결 끊김·30초 넘음만 KakaoException(E-KAKAO-NET)으로 던진다.
/// </summary>
public interface ISolapiTransport
{
    SolapiHttpReply Send(SolapiHttpRequest request);
}

/// <summary>보낼 요청 하나. 머리에 API 열쇠, 몸통에 시험 번호가 들어 있으니 기록·예외에 싣지 않는다.</summary>
public sealed class SolapiHttpRequest
{
    public SolapiHttpRequest(string method, string url, IReadOnlyDictionary<string, string> headers, string? body)
    {
        Method = method ?? throw new ArgumentNullException(nameof(method));
        Url = url ?? throw new ArgumentNullException(nameof(url));
        Headers = headers ?? throw new ArgumentNullException(nameof(headers));
        Body = body;
    }

    /// <summary>"GET" 또는 "POST".</summary>
    public string Method { get; }

    public string Url { get; }

    public IReadOnlyDictionary<string, string> Headers { get; }

    /// <summary>UTF-8로 보낼 JSON 글자(GET은 null = 몸통 없음).</summary>
    public string? Body { get; }
}

/// <summary>받은 답. 몸통에는 전체 전화번호·문구가 되돌아오므로 SolapiApi가 정한 칸만 읽고 버린다(기록하지 않음).</summary>
public sealed class SolapiHttpReply
{
    public int Status { get; set; }

    public string? Body { get; set; }
}

/// <summary>솔라피 API 열쇠 + 비밀 열쇠. 글자 꼴은 SolapiApi가 보내기 전에 본다.</summary>
public sealed class SolapiCredentials
{
    public SolapiCredentials(string apiKey, string secret)
    {
        ApiKey = apiKey ?? throw new ArgumentNullException(nameof(apiKey));
        Secret = secret ?? throw new ArgumentNullException(nameof(secret));
    }

    public string ApiKey { get; }

    public string Secret { get; }
}

/// <summary>
/// 열쇠 넣기 창(spec kakao-alimtalk AC-11313.1). Windows KakaoKeyWindow(TASK-9)가 WinForms로 만든다: 칸·[시험]·[저장]의 논리는
/// KakaoKeyForm, 글은 KakaoPrompt. [시험]은 test 콜백(남은 돈 읽기)을 부른다. [취소]·창 닫기·timeout이면 KakaoWindowResult.Cancelled.
/// </summary>
public interface IKakaoKeyWindow
{
    KakaoWindowResult Show(Func<SolapiCredentials, KakaoTestResult> test, TimeSpan timeout);
}

/// <summary>창 결과. 값은 kakao-key.dat에만 쓰고 답·기록에는 싣지 않는다.</summary>
public sealed class KakaoWindowResult
{
    public static KakaoWindowResult Cancelled => new KakaoWindowResult();

    public bool Saved { get; set; }

    public string? ApiKey { get; set; }

    public string? Secret { get; set; }

    /// <summary>보내는 번호(숫자만, 솔라피에 등록한 발신번호). 빈 글이면 카톡만 보내는 열쇠.</summary>
    public string? Sender { get; set; }

    /// <summary>시험 번호(숫자만, 휴대폰). 시험판의 받는 번호는 이것 하나뿐이다.</summary>
    public string? Test { get; set; }

    /// <summary>[시험]이 된 때.</summary>
    public DateTimeOffset? TestedAt { get; set; }
}

/// <summary>[시험] 결과: 됨(때·남은 돈) 또는 오류 번호. 남은 돈은 창 안에만 보인다.</summary>
public sealed class KakaoTestResult
{
    private KakaoTestResult(bool ok, string? code, DateTimeOffset? at, decimal? balance)
    {
        Ok = ok;
        Code = code;
        At = at;
        Balance = balance;
    }

    public bool Ok { get; }

    public string? Code { get; }

    public DateTimeOffset? At { get; }

    /// <summary>솔라피에 남은 돈(원).</summary>
    public decimal? Balance { get; }

    public static KakaoTestResult Success(DateTimeOffset at, decimal balance) => new KakaoTestResult(true, null, at, balance);

    public static KakaoTestResult Failure(string code) => new KakaoTestResult(false, code ?? KakaoErrors.Failed, null, null);
}
