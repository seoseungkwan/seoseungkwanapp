using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Text.Json;
using Precheck.Core.Revisit;

namespace Precheck.Core.Kakao;

/// <summary>시험 문자 한 건의 끝. 거절이면 Code에 E-KAKAO-* 하나.</summary>
public sealed class SolapiOutcome
{
    public bool Sent { get; set; }

    public bool Arrived { get; set; }

    public string? Code { get; set; }

    internal static SolapiOutcome Refused(string code) => new SolapiOutcome { Code = code };
}

/// <summary>
/// 솔라피 부르기(spec kakao-alimtalk REQ-11313, design.md 3-6): 남은 돈 읽기 · 시험 문자 한 건 보내고 도착 보기.
/// 받는 번호는 저장된 열쇠(KakaoKey.Test)에서만 꺼낸다 — 이 클래스에는 받는 번호를 받는 칸이 없다.
/// 문자 보내기(POST)는 어떤 때도 다시 하지 않는다(두 번 가는 것보다 낫다).
/// </summary>
public sealed class SolapiApi
{
    /// <summary>요청 하나의 시간 한도(Windows 통로가 쓴다).</summary>
    public static readonly TimeSpan RequestTimeout = TimeSpan.FromSeconds(30);

    public static readonly TimeSpan ArrivalLimit = TimeSpan.FromSeconds(20);
    public static readonly TimeSpan ArrivalEvery = TimeSpan.FromSeconds(2);

    private const int MaxHeaderText = 200;

    private readonly ISolapiTransport transport;
    private readonly IRevisitClock clock;
    private readonly IRevisitDelay delay;
    private readonly Func<string> newSalt;

    public SolapiApi(ISolapiTransport transport, IRevisitClock clock, IRevisitDelay delay, Func<string>? newSalt = null)
    {
        this.transport = transport ?? throw new ArgumentNullException(nameof(transport));
        this.clock = clock ?? throw new ArgumentNullException(nameof(clock));
        this.delay = delay ?? throw new ArgumentNullException(nameof(delay));
        this.newSalt = newSalt ?? SolapiAuth.NewSalt;
    }

    /// <summary>남은 돈(원). 열쇠 창 [시험]과 ping이 쓴다. 아무것도 보내지 않는다. 안 되면 KakaoException(번호).</summary>
    public decimal Balance(SolapiCredentials key)
    {
        if (key == null) throw new ArgumentNullException(nameof(key));
        var reply = Exchange(key, "GET", SolapiUrls.Balance, null);
        if (!IsSuccess(reply.Status)) throw new KakaoException(HttpError(reply));
        using (var document = TryParse(reply.Body))
        {
            if (document != null && document.RootElement.ValueKind == JsonValueKind.Object
                && document.RootElement.TryGetProperty("balance", out var balance) && balance.ValueKind == JsonValueKind.Number && balance.TryGetDecimal(out var won))
            {
                return won;
            }
        }
        throw new KakaoException(KakaoErrors.Failed);
    }

    /// <summary>저장된 시험 번호로 문자 한 건을 보내고 도착을 본다. 거절·끊김도 던지지 않고 Code로 준다.</summary>
    public SolapiOutcome SendTest(KakaoKey key, string text, string type)
    {
        if (key == null) throw new ArgumentNullException(nameof(key));
        if (text == null) throw new ArgumentNullException(nameof(text));
        if (type != KakaoText.Sms && type != KakaoText.Lms) throw new ArgumentException("SMS 또는 LMS", nameof(type));
        try
        {
            var reply = Exchange(key.Credentials, "POST", SolapiUrls.Send, Body(key, text, type));
            if (!IsSuccess(reply.Status)) return SolapiOutcome.Refused(HttpError(reply));
            var groupId = Accepted(reply.Body, out var refused);
            return groupId == null ? SolapiOutcome.Refused(refused) : Watch(key.Credentials, groupId);
        }
        catch (KakaoException e)
        {
            return SolapiOutcome.Refused(e.Code);
        }
    }

    private static string Body(KakaoKey key, string text, string type)
    {
        using (var buffer = new MemoryStream())
        {
            using (var w = new Utf8JsonWriter(buffer, RevisitFile.WriterOptions))
            {
                w.WriteStartObject();
                w.WriteStartArray("messages");
                w.WriteStartObject();
                w.WriteString("to", key.Test);
                w.WriteString("from", key.Sender);
                w.WriteString("text", text);
                w.WriteString("type", type);
                w.WriteEndObject();
                w.WriteEndArray();
                w.WriteBoolean("allowDuplicates", false);
                w.WriteEndObject();
            }
            return Encoding.UTF8.GetString(buffer.ToArray());
        }
    }

    // ── 도착 보기 ──────────────────────────────────────────────

    /// <summary>2초마다 20초까지 본다. 4000이면 도착, 2000·3000·아직 없음이면 더 보고, 그 밖의 번호는 거절. 보는 길이 끊겨도 보낸 것은 보낸 것이다.</summary>
    private SolapiOutcome Watch(SolapiCredentials key, string groupId)
    {
        var url = SolapiUrls.List(groupId);
        var started = clock.Now;
        var most = (int)(ArrivalLimit.Ticks / ArrivalEvery.Ticks);
        for (var n = 0; n < most && clock.Now - started < ArrivalLimit; n++)
        {
            delay.Wait(ArrivalEvery);
            var code = MessageCode(key, url);
            if (code == null || code == "2000" || code == "3000") continue;
            if (code == "4000") return new SolapiOutcome { Sent = true, Arrived = true };
            return SolapiOutcome.Refused(CodeOf(code));
        }
        return new SolapiOutcome { Sent = true };
    }

    /// <summary>묶음에 든 한 건의 statusCode. 못 읽으면 null(다음에 다시 본다).</summary>
    private string? MessageCode(SolapiCredentials key, string url)
    {
        SolapiHttpReply reply;
        try
        {
            reply = Exchange(key, "GET", url, null);
        }
        catch (KakaoException)
        {
            return null;
        }
        if (!IsSuccess(reply.Status)) return null;
        using (var document = TryParse(reply.Body))
        {
            // messageList는 messageId를 열쇠로 쓰는 객체다(msg-getList 문서)
            if (document == null || document.RootElement.ValueKind != JsonValueKind.Object
                || !document.RootElement.TryGetProperty("messageList", out var list) || list.ValueKind != JsonValueKind.Object)
            {
                return null;
            }
            foreach (var message in list.EnumerateObject()) return Text(message.Value, "statusCode");
            return null;
        }
    }

    // ── 답 읽기 ────────────────────────────────────────────────

    /// <summary>받아졌으면 묶음 번호, 등록 때 거절이거나 읽을 수 없으면 null과 번호.</summary>
    private static string? Accepted(string? body, out string refused)
    {
        refused = KakaoErrors.Failed;
        using (var document = TryParse(body))
        {
            if (document == null || document.RootElement.ValueKind != JsonValueKind.Object) return null;
            var root = document.RootElement;
            if (root.TryGetProperty("failedMessageList", out var failed) && failed.ValueKind == JsonValueKind.Array && failed.GetArrayLength() > 0)
            {
                refused = CodeOf(Text(failed[0], "statusCode"));
                return null;
            }
            if (!root.TryGetProperty("groupInfo", out var group)) return null;
            var groupId = Text(group, "groupId");
            return SolapiUrls.IsGroupId(groupId) ? groupId : null;
        }
    }

    /// <summary>
    /// 솔라피 상태 코드 → 번호. 출처(2026-12-12 확인): https://solapi.com/developers/api/msgstatus ·
    /// https://solapi.com/message-status-codes — 1020 등록된 계정이 아니거나 패스워드가 틀림, 1030·2230 잔액 부족, 2025 잔액 차감 실패,
    /// 1062·2062 발신번호 미등록. 그 밖(문서에 없는 글자 포함)은 모두 E-KAKAO-FAILED.
    /// </summary>
    private static string CodeOf(string? statusCode)
    {
        switch (statusCode)
        {
            case "1030":
            case "2230":
            case "2025":
                return KakaoErrors.Money;
            case "1062":
            case "2062":
                return KakaoErrors.Sender;
            case "1020":
                return KakaoErrors.Key;
            default:
                return KakaoErrors.Failed;
        }
    }

    /// <summary>
    /// 2xx가 아닌 답 → 번호. 출처(2026-12-12 확인): https://solapi.com/developers/api/authentication-api-key (403 InvalidAPIKey ·
    /// SignatureDoesNotMatch · RequestTimeTooSkewed · DuplicatedSignature) · https://solapi.com/developers/api/authority (권한 없음·허용 IP 밖도 403,
    /// 이름은 문서에 없어 남은 401·403을 열쇠로 본다). 시계 어긋남·같은 서명은 열쇠를 바꿔도 낫지 않아 E-KAKAO-FAILED.
    /// 429·5xx·넘겨주기·그 밖은 E-KAKAO-FAILED.
    /// </summary>
    private static string HttpError(SolapiHttpReply reply)
    {
        string? error = null;
        using (var document = TryParse(reply.Body))
        {
            if (document != null) error = Text(document.RootElement, "errorCode");
        }
        if (error == "RequestTimeTooSkewed" || error == "DuplicatedSignature") return KakaoErrors.Failed;
        if (reply.Status == 401 || reply.Status == 403) return KakaoErrors.Key;
        return reply.Status >= 400 && reply.Status < 500 ? CodeOf(error) : KakaoErrors.Failed;
    }

    private static string? Text(JsonElement value, string name)
    {
        if (value.ValueKind != JsonValueKind.Object || !value.TryGetProperty(name, out var found) || found.ValueKind != JsonValueKind.String) return null;
        try
        {
            return found.GetString();
        }
        catch (InvalidOperationException)
        {
            return null;
        }
    }

    private static JsonDocument? TryParse(string? body)
    {
        if (string.IsNullOrEmpty(body)) return null;
        try
        {
            return JsonDocument.Parse(body!, new JsonDocumentOptions { MaxDepth = 32 });
        }
        catch (Exception e) when (e is JsonException || e is ArgumentException)
        {
            return null;
        }
    }

    private static bool IsSuccess(int status) => status >= 200 && status < 300;

    // ── 보내기 하나 ────────────────────────────────────────────

    /// <summary>주소·열쇠 글자를 보고 새로 서명해 한 번 보낸다. 끊김·시간 넘음은 모두 E-KAKAO-NET.</summary>
    private SolapiHttpReply Exchange(SolapiCredentials key, string method, string url, string? body)
    {
        if (!SolapiUrls.IsAllowed(method, url)) throw new KakaoException(KakaoErrors.Failed);
        if (!SolapiAuth.IsKeyText(key.ApiKey, MaxHeaderText) || !SolapiAuth.IsKeyText(key.Secret, MaxHeaderText)) throw new KakaoException(KakaoErrors.Key);
        var headers = new Dictionary<string, string>(StringComparer.Ordinal) { ["Authorization"] = SolapiAuth.Header(key, clock.Now, newSalt()) };
        if (body != null) headers["Content-Type"] = "application/json; charset=utf-8";
        try
        {
            return transport.Send(new SolapiHttpRequest(method, url, headers, body)) ?? throw new KakaoException(KakaoErrors.Failed);
        }
        catch (Exception e) when (e is IOException || e is TimeoutException || e is WebException)
        {
            throw new KakaoException(KakaoErrors.Net);
        }
    }
}
