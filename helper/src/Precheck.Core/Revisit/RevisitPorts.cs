using System;
using System.Collections.Generic;
using System.Threading;

namespace Precheck.Core.Revisit;

/// <summary>
/// 리비짓 HTTP 통로(spec revisit-sync design.md 3-10). Windows 쪽 RevisitHttpTransport(TASK-9)가 HttpWebRequest로 만든다:
/// TLS 1.2 이상 · 넘겨받기 따라가지 않음 · 60초 · RevisitUrls.IsAllowed가 아니면 보내지 않음.
/// 답 번호는 그대로 돌려주고(4xx·5xx도 예외 아님), 연결 끊김·60초 넘음만 RevisitException(E-REVISIT-NET)으로 던진다.
/// </summary>
public interface IRevisitTransport
{
    RevisitHttpReply Send(RevisitHttpRequest request);
}

/// <summary>보낼 요청 하나. 머리 값에 열쇠·토큰이 들어 있으니 기록·예외에 싣지 않는다.</summary>
public sealed class RevisitHttpRequest
{
    public RevisitHttpRequest(string method, string url, IReadOnlyDictionary<string, string> headers, string? body)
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

    /// <summary>UTF-8로 보낼 JSON 글자(토큰·GET은 null = 몸통 없음).</summary>
    public string? Body { get; }
}

/// <summary>받은 답. 몸통은 RevisitApi가 data 칸만 읽고 버린다(기록하지 않음).</summary>
public sealed class RevisitHttpReply
{
    public int Status { get; set; }

    public string? Body { get; set; }

    /// <summary>Retry-After 머리 글자 그대로(없으면 null).</summary>
    public string? RetryAfter { get; set; }
}

/// <summary>지금 시각(토큰 다시 쓰기 · 상태 간격 · 시험 때 · idempotency-key).</summary>
public interface IRevisitClock
{
    DateTimeOffset Now { get; }
}

/// <summary>다시 하기·상태 보기 사이 기다리기.</summary>
public interface IRevisitDelay
{
    void Wait(TimeSpan time);
}

public sealed class RevisitSystemClock : IRevisitClock
{
    public DateTimeOffset Now => DateTimeOffset.Now;
}

public sealed class RevisitThreadDelay : IRevisitDelay
{
    public void Wait(TimeSpan time)
    {
        if (time > TimeSpan.Zero) Thread.Sleep(time);
    }
}

/// <summary>리비짓 열쇠 두 개 + 리비짓 병원 번호(1 이상). 열쇠 글자 꼴은 RevisitApi가 보내기 전에 본다.</summary>
public sealed class RevisitCredentials
{
    public RevisitCredentials(string clientId, string secret, int hospital)
    {
        ClientId = clientId ?? throw new ArgumentNullException(nameof(clientId));
        Secret = secret ?? throw new ArgumentNullException(nameof(secret));
        if (hospital < 1) throw new ArgumentOutOfRangeException(nameof(hospital));
        Hospital = hospital;
    }

    public string ClientId { get; }

    public string Secret { get; }

    public int Hospital { get; }
}

/// <summary>
/// 열쇠 넣기 창(spec revisit-sync AC-9713.1~9713.3, design.md 3-10). Windows RevisitKeyWindow(TASK-9)가 WinForms로 만든다:
/// 칸·[연결 시험]·[저장]의 논리는 RevisitKeyForm, 글은 RevisitPrompt. [연결 시험]은 test 콜백(RevisitApi.Ping)을 부른다.
/// [취소]·창 닫기·timeout이면 RevisitWindowResult.Cancelled.
/// </summary>
public interface IRevisitKeyWindow
{
    RevisitWindowResult Show(Func<RevisitCredentials, RevisitTestResult> test, TimeSpan timeout);
}

/// <summary>창 결과 {saved, clientId, secret, hospital, testedAt}. 열쇠는 revisit-key.dat에만 쓰고 답·기록에는 싣지 않는다.</summary>
public sealed class RevisitWindowResult
{
    public static RevisitWindowResult Cancelled => new RevisitWindowResult();

    public bool Saved { get; set; }

    public string? ClientId { get; set; }

    public string? Secret { get; set; }

    public int? Hospital { get; set; }

    /// <summary>연결 시험이 된 때.</summary>
    public DateTimeOffset? TestedAt { get; set; }
}

/// <summary>[연결 시험] 결과: 됨(때) 또는 오류 번호.</summary>
public sealed class RevisitTestResult
{
    private RevisitTestResult(bool ok, string? code, DateTimeOffset? at)
    {
        Ok = ok;
        Code = code;
        At = at;
    }

    public bool Ok { get; }

    public string? Code { get; }

    public DateTimeOffset? At { get; }

    public static RevisitTestResult Success(DateTimeOffset at) => new RevisitTestResult(true, null, at);

    public static RevisitTestResult Failure(string code) => new RevisitTestResult(false, code ?? RevisitErrors.Failed, null);
}
