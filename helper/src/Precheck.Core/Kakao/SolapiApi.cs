using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Text.Json;
using Precheck.Core.Revisit;

namespace Precheck.Core.Kakao;

/// <summary>문자 · 카톡 한 건의 끝. 거절이면 Code에 E-KAKAO-* 하나.</summary>
public sealed class SolapiOutcome
{
    public bool Sent { get; set; }

    public bool Arrived { get; set; }

    public string? Code { get; set; }

    /// <summary>POST를 보낸 뒤라 갔는지 알 수 없다(끊김 · 5xx · 못 읽는 답 · 문서에 없는 번호). 환자에게 보내기(KakaoLive)만 본다 — 시험 길은 Code만 쓴다.</summary>
    public bool Unsure { get; set; }

    internal static SolapiOutcome Refused(string code) => new SolapiOutcome { Code = code };

    internal static SolapiOutcome Unclear(string code) => new SolapiOutcome { Code = code, Unsure = true };
}

/// <summary>
/// 솔라피 부르기(spec kakao-alimtalk REQ-11313·11325, design.md 3-6·3-8): 남은 돈 · 카톡 채널 · 문구 읽기, 시험 문자나 시험 카톡(알림톡) 한 건 보내고 도착 보기.
/// 시험 길의 받는 번호는 저장된 열쇠(KakaoKey.Test)뿐이다. SendTalk의 받는 번호는 시험 카톡이 KakaoKey.Test를, 환자에게 보내기(KakaoLive, spec kakao-fu-send)가 비트에서 읽은 휴대폰을 넘긴다.
/// 보내기(POST)는 Post 한 자리뿐이고 어떤 때도 다시 하지 않는다(두 번 가는 것보다 낫다).
/// </summary>
public sealed class SolapiApi
{
    /// <summary>요청 하나의 시간 한도(Windows 통로가 쓴다).</summary>
    public static readonly TimeSpan RequestTimeout = TimeSpan.FromSeconds(30);

    public static readonly TimeSpan ArrivalLimit = TimeSpan.FromSeconds(20);
    public static readonly TimeSpan ArrivalEvery = TimeSpan.FromSeconds(2);

    private const int MaxHeaderText = 200;

    /// <summary>목록 한 쪽의 줄 수(SolapiUrls의 limit=100)와 문구를 읽을 쪽 수(200개까지).</summary>
    private const int PageSize = 100;
    private const int TemplatePages = 2;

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

    // ── 카톡 채널 · 문구 읽기 ────────────────────────────────────

    /// <summary>솔라피에 이어 둔 카톡 채널(100개까지). 번호 꼴이 틀린 줄은 뺀다. 안 되면 KakaoException(번호).</summary>
    public IReadOnlyList<SolapiChannel> Channels(SolapiCredentials key)
    {
        if (key == null) throw new ArgumentNullException(nameof(key));
        return Lines(key, SolapiUrls.Channels, "channelList", SolapiChannel.Read, out _).Take(PageSize).ToList();
    }

    /// <summary>알림톡 문구(200개까지). 번호 꼴이 틀린 줄 · 채널 묶음 문구는 뺀다. 안 되면 KakaoException(번호).</summary>
    public IReadOnlyList<SolapiTemplate> Templates(SolapiCredentials key)
    {
        if (key == null) throw new ArgumentNullException(nameof(key));
        var found = new List<SolapiTemplate>();
        var url = SolapiUrls.Templates;
        for (var page = 0; page < TemplatePages; page++)
        {
            found.AddRange(TemplateLines(key, url, out var next));
            if (!SolapiUrls.IsId(next)) break;
            url = SolapiUrls.TemplatesNext(next);
        }
        return found.Take(TemplatePages * PageSize).ToList();
    }

    private List<SolapiTemplate> TemplateLines(SolapiCredentials key, string url, out string? next) =>
        Lines(key, url, "templateList", SolapiTemplate.Read, out next);

    /// <summary>목록 답 한 쪽: list 칸의 줄들과 다음 쪽 열쇠(nextKey). 정한 칸만 읽고 나머지(채널 관리자 번호 · 심사 글 등)는 버린다.</summary>
    private List<T> Lines<T>(SolapiCredentials key, string url, string list, Func<JsonElement, T?> read, out string? next) where T : class
    {
        var reply = Exchange(key, "GET", url, null);
        if (!IsSuccess(reply.Status)) throw new KakaoException(HttpError(reply));
        using (var document = TryParse(reply.Body))
        {
            if (document == null || document.RootElement.ValueKind != JsonValueKind.Object
                || !document.RootElement.TryGetProperty(list, out var lines) || lines.ValueKind != JsonValueKind.Array)
            {
                throw new KakaoException(KakaoErrors.Failed);
            }
            next = Text(document.RootElement, "nextKey");
            return lines.EnumerateArray().Where(line => line.ValueKind == JsonValueKind.Object).Select(read).OfType<T>().ToList();
        }
    }

    // ── 시험 문자 · 시험 카톡 보내기 ─────────────────────────────

    /// <summary>저장된 시험 번호로 문자 한 건을 보내고 도착을 본다. 거절·끊김도 던지지 않고 Code로 준다.</summary>
    public SolapiOutcome SendTest(KakaoKey key, string text, string type)
    {
        if (key == null) throw new ArgumentNullException(nameof(key));
        if (text == null) throw new ArgumentNullException(nameof(text));
        if (type != KakaoText.Sms && type != KakaoText.Lms) throw new ArgumentException("SMS 또는 LMS", nameof(type));
        try
        {
            return Post(key, key.Test, false, w =>
            {
                w.WriteString("from", key.Sender);
                w.WriteString("text", text);
                w.WriteString("type", type);
            });
        }
        catch (KakaoException e)
        {
            return SolapiOutcome.Refused(e.Code);
        }
    }

    /// <summary>
    /// to(휴대폰, 숫자만)로 알림톡 한 통(spec AC-11325.2, design.md 3-8 · kakao-fu-send REQ-15003): 그 문구를 다시 읽어 통과 · 같은 채널 · 빈칸 이름이 vars와 꼭 같은지 보고
    /// (아니면 보내지 않고 E-KAKAO-TEMPLATE) 한 번 보낸 뒤 문자와 같이 도착을 본다. 문구 글은 보내지 않는다(솔라피가 문구 번호 + 빈칸 값으로 만든다).
    /// 거절·끊김도 던지지 않고 Code로 준다.
    /// </summary>
    public SolapiOutcome SendTalk(KakaoKey key, string to, string channelId, string templateId, IReadOnlyList<KeyValuePair<string, string>> vars)
    {
        if (key == null) throw new ArgumentNullException(nameof(key));
        if (vars == null) throw new ArgumentNullException(nameof(vars));
        if (!KakaoPhones.IsMobile(to)) throw new ArgumentException("휴대폰 꼴이 아니다", nameof(to));
        try
        {
            var template = TemplateLines(key.Credentials, SolapiUrls.Template(templateId), out _).FirstOrDefault(line => line.Id == templateId);
            if (template == null || template.State != SolapiTemplate.Ok || template.Channel != channelId
                || vars.Count != template.Blanks.Count || template.Blanks.Except(vars.Select(v => v.Key), StringComparer.Ordinal).Any())
            {
                return SolapiOutcome.Refused(KakaoErrors.Template);
            }
            return Post(key, to, true, w =>
            {
                w.WriteString("type", KakaoText.Ata);
                TalkCells(w, template, vars);
            });
        }
        catch (KakaoException e)
        {
            return SolapiOutcome.Refused(e.Code);
        }
    }

    /// <summary>알림톡 칸. 칸 이름의 출처(2026-12-13): https://solapi.com/developers/api/messages · 공식 SDK solapi-nodejs kakaoOption.ts.</summary>
    private static void TalkCells(Utf8JsonWriter w, SolapiTemplate template, IReadOnlyList<KeyValuePair<string, string>> vars)
    {
        w.WriteStartObject("kakaoOptions");
        w.WriteString("pfId", template.Channel);
        w.WriteString("templateId", template.Id);
        w.WriteStartObject("variables");
        foreach (var v in vars) w.WriteString("#{" + v.Key + "}", v.Value);
        w.WriteEndObject();
        // 카톡이 안 가도 문자로 대신 보내지 않는다
        w.WriteBoolean("disableSms", true);
        // 제목은 강조 문구에만 넣는다(강조인데 없으면 1055, 강조가 아닌데 있으면 1059)
        if (template.Title != null) w.WriteString("title", KakaoText.FillBlanks(template.Title, vars.ToDictionary(v => v.Key, v => v.Value, StringComparer.Ordinal)));
        if (template.Buttons.Count > 0)
        {
            w.WriteStartArray("buttons");
            foreach (var button in template.Buttons)
            {
                w.WriteStartObject();
                foreach (var cell in button) w.WriteString(cell.Key, cell.Value);
                w.WriteEndObject();
            }
            w.WriteEndArray();
        }
        w.WriteEndObject();
    }

    /// <summary>
    /// 문자 · 카톡이 함께 쓰는 한 번의 보내기. 받는 번호는 Body 한 자리에서만 적는다.
    /// 솔라피가 안 보냈다고 분명히 말한 것(4xx · 문서에 있는 거절 번호)만 Refused이고, 떠난 뒤의 나머지는 모두 Unclear다(spec kakao-fu-send AC-15003.6).
    /// </summary>
    private SolapiOutcome Post(KakaoKey key, string to, bool strict, Action<Utf8JsonWriter> cells)
    {
        var left = false;
        SolapiHttpReply reply;
        try
        {
            reply = Exchange(key.Credentials, "POST", SolapiUrls.Send, Body(to, strict, cells), () => left = true);
        }
        catch (KakaoException e) when (left)
        {
            return SolapiOutcome.Unclear(e.Code);
        }
        if (!IsSuccess(reply.Status)) return reply.Status >= 400 && reply.Status < 500 ? SolapiOutcome.Refused(HttpError(reply)) : SolapiOutcome.Unclear(HttpError(reply));
        var groupId = Accepted(reply.Body, out var refused);
        return groupId == null ? refused : Watch(key.Credentials, groupId);
    }

    private static string Body(string to, bool strict, Action<Utf8JsonWriter> cells)
    {
        using (var buffer = new MemoryStream())
        {
            using (var w = new Utf8JsonWriter(buffer, RevisitFile.WriterOptions))
            {
                w.WriteStartObject();
                w.WriteStartArray("messages");
                w.WriteStartObject();
                w.WriteString("to", to);
                cells(w);
                w.WriteEndObject();
                w.WriteEndArray();
                w.WriteBoolean("allowDuplicates", false);
                if (strict) w.WriteBoolean("strict", true);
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
            return RefusedBy(code);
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

    /// <summary>받아졌으면 묶음 번호, 등록 때 거절이거나 읽을 수 없으면 null과 그 끝.</summary>
    private static string? Accepted(string? body, out SolapiOutcome refused)
    {
        refused = SolapiOutcome.Unclear(KakaoErrors.Failed);
        using (var document = TryParse(body))
        {
            if (document == null || document.RootElement.ValueKind != JsonValueKind.Object) return null;
            var root = document.RootElement;
            if (root.TryGetProperty("failedMessageList", out var failed) && failed.ValueKind == JsonValueKind.Array && failed.GetArrayLength() > 0)
            {
                refused = RefusedBy(Text(failed[0], "statusCode"));
                return null;
            }
            if (!root.TryGetProperty("groupInfo", out var group)) return null;
            var groupId = Text(group, "groupId");
            return SolapiUrls.IsGroupId(groupId) ? groupId : null;
        }
    }

    /// <summary>
    /// 문서에 있는 거절 번호(2026-12-15 확인, https://solapi.com/message-status-codes). 여기 없는 번호는 갔는지 모르는 것으로 본다.
    /// 문서에 있어도 '알 수 없는 상태 · 번호'인 3014 · 3048은 거절이 아니라 넣지 않는다.
    /// </summary>
    private static readonly HashSet<string> Refusals = new HashSet<string>((
        "1010 1011 1013 1014 1020 1021 1022 1023 1024 1025 1026 1027 1028 1029 1030 1031 1032 1033 1034 1035 1036 1037 1039 1040 1041 1042 1043 1044 1045 1046 1047 1048 1049 "
        + "1050 1052 1053 1054 1055 1056 1057 1058 1059 1060 1061 1062 1064 1065 1070 1157 1158 1159 "
        + "2011 2012 2024 2025 2061 2062 2064 2065 2230 2254 "
        + "3010 3011 3012 3013 3024 3031 3032 3040 3041 3042 3043 3044 3045 3046 3047 3050 3051 3052 3053 3054 3055 3056 3057 3058 3060 3061 3062 3063 "
        + "3101 3102 3103 3104 3105 3106 3107 3108 3109 3110 3111 3112 3113 3114 3115 3116 3117 3118").Split(' '), StringComparer.Ordinal);

    private static SolapiOutcome RefusedBy(string? statusCode) =>
        statusCode != null && Refusals.Contains(statusCode) ? SolapiOutcome.Refused(CodeOf(statusCode)) : SolapiOutcome.Unclear(CodeOf(statusCode));

    /// <summary>
    /// 솔라피 상태 코드 → 번호. 출처(2026-12-12 확인): https://solapi.com/developers/api/msgstatus ·
    /// https://solapi.com/message-status-codes — 1020 등록된 계정이 아니거나 패스워드가 틀림, 1030·2230 잔액 부족, 2025 잔액 차감 실패,
    /// 1062·2062 발신번호 미등록. 카톡(design.md 3-8, 2026-12-13 확인): 1041~1043·1046·1055·1057·1059는 채널 · 문구 · 단추 · 제목 · 빈칸이 통과한 것과 다름,
    /// 3101·3103·3105·3106은 채널 문제 등. 2026-12-15 확인(kakao-fu-send AC-15003.4): 3104·3107 카톡을 안 쓰는 번호, 3010 없는 번호, 3108 밤이라 막힘. 그 밖(문서에 없는 글자 포함)은 모두 E-KAKAO-FAILED.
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
            case "1041":
            case "1042":
            case "1043":
            case "1046":
            case "1055":
            case "1057":
            case "1059":
            case "3101":
            case "3103":
            case "3105":
            case "3106":
                return KakaoErrors.Talk;
            case "3104":
            case "3107":
                return KakaoErrors.NoTalk;
            case "3010":
                return KakaoErrors.Phone;
            case "3108":
                return KakaoErrors.Night;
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

    /// <summary>객체의 글자 칸. 객체가 아니거나 칸이 없거나 글자가 아니거나 깨진 글자면 null.</summary>
    internal static string? Text(JsonElement value, string name)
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

    /// <summary>주소·열쇠 글자를 보고 새로 서명해 한 번 보낸다. 끊김·시간 넘음은 모두 E-KAKAO-NET. leaving은 통로에 넘기기 바로 전에 부른다.</summary>
    private SolapiHttpReply Exchange(SolapiCredentials key, string method, string url, string? body, Action? leaving = null)
    {
        if (!SolapiUrls.IsAllowed(method, url)) throw new KakaoException(KakaoErrors.Failed);
        if (!SolapiAuth.IsKeyText(key.ApiKey, MaxHeaderText) || !SolapiAuth.IsKeyText(key.Secret, MaxHeaderText)) throw new KakaoException(KakaoErrors.Key);
        var headers = new Dictionary<string, string>(StringComparer.Ordinal) { ["Authorization"] = SolapiAuth.Header(key, clock.Now, newSalt()) };
        if (body != null) headers["Content-Type"] = "application/json; charset=utf-8";
        leaving?.Invoke();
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
