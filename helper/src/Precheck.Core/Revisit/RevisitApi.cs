using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Precheck.Core.Revisit;

/// <summary>리비짓이 끝낸 묶음의 숫자(jobIds 여럿이면 더한 값). 없는 칸(null)은 0.</summary>
public sealed class RevisitJobCounts
{
    public int Created { get; set; }

    public int Updated { get; set; }

    public int Duplicate { get; set; }

    public int Invalid { get; set; }

    public int Skipped { get; set; }
}

/// <summary>
/// 리비짓 Open API 부르기(spec revisit-sync REQ-9712, design.md 4-4·4-6). 토큰 받기 · 묶음 넣기 · 상태 보기 · 다시 하기 · 번호 정하기.
/// 토큰은 이 객체 메모리에만 둔다(받은 뒤 14분, 답에 만료가 있으면 그보다 1분 앞). 답 몸통은 data 칸만 읽고 버린다.
/// 모든 실패는 RevisitException(번호만)이다. 어떤 답에도 다른 예외로 도우미를 죽이지 않는다.
/// </summary>
public sealed class RevisitApi
{
    public static readonly TimeSpan TokenLife = TimeSpan.FromMinutes(14);
    public static readonly TimeSpan PollLimit = TimeSpan.FromMinutes(5);
    public static readonly TimeSpan RetryAfterCap = TimeSpan.FromSeconds(120);
    public const int Retries = 3;

    private static readonly TimeSpan TokenMargin = TimeSpan.FromMinutes(1);
    private static readonly TimeSpan FastPoll = TimeSpan.FromSeconds(2);
    private static readonly TimeSpan SlowPoll = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan FastPollWindow = TimeSpan.FromSeconds(10);

    // 머리에 넣는 글자: 보이는 ASCII(빈칸·제어 글자 없음). 줄바꿈으로 머리를 끼워 넣지 못하게 보내기 전에 본다
    private static readonly Regex HeaderText = new Regex("^[\\x21-\\x7E]{1,4096}\\z", RegexOptions.CultureInvariant);

    private static readonly HashSet<string> Pending = new HashSet<string>(StringComparer.Ordinal) { "waiting", "active", "delayed", "paused" };

    private readonly IRevisitTransport transport;
    private readonly IRevisitClock clock;
    private readonly IRevisitDelay delay;
    private readonly object gate = new object();

    private string? tokenOwner;
    private string? token;
    private DateTimeOffset tokenUntil;

    public RevisitApi(IRevisitTransport transport, IRevisitClock clock, IRevisitDelay delay)
    {
        this.transport = transport ?? throw new ArgumentNullException(nameof(transport));
        this.clock = clock ?? throw new ArgumentNullException(nameof(clock));
        this.delay = delay ?? throw new ArgumentNullException(nameof(delay));
    }

    /// <summary>메모리 토큰을 버린다(열쇠를 새로 저장했을 때).</summary>
    public void ForgetToken()
    {
        lock (gate)
        {
            token = null;
            tokenOwner = null;
        }
    }

    /// <summary>
    /// 묶음 하나를 넣고(POST jobs, 같은 idempotency-key로만 다시 함) 끝날 때까지 상태를 본다(2초 · 처음 10초 뒤 5초 · 5분).
    /// completed면 숫자, failed·모르는 상태는 E-REVISIT-FAILED, 5분이면 E-REVISIT-TIMEOUT.
    /// </summary>
    public RevisitJobCounts Submit(RevisitCredentials key, string body, string idempotencyKey)
    {
        if (key == null) throw new ArgumentNullException(nameof(key));
        if (body == null) throw new ArgumentNullException(nameof(body));
        if (idempotencyKey == null || !HeaderText.IsMatch(idempotencyKey) || idempotencyKey.Length > 64) throw new ArgumentException("idempotency-key 꼴", nameof(idempotencyKey));
        RequireKeyText(key);

        var url = RevisitUrls.Jobs(key.Hospital);
        var data = Resource(key, bearer => Request("POST", url, body, bearer, idempotencyKey));
        var jobIds = JobIds(data);

        var counts = new RevisitJobCounts();
        var left = new List<string>(jobIds);
        var started = clock.Now;
        while (left.Count > 0)
        {
            delay.Wait(clock.Now - started < FastPollWindow ? FastPoll : SlowPoll);
            if (clock.Now - started > PollLimit) throw new RevisitException(RevisitErrors.Timeout);
            foreach (var jobId in left.ToList())
            {
                var jobUrl = RevisitUrls.Job(key.Hospital, jobId);
                var status = Resource(key, bearer => Request("GET", jobUrl, null, bearer, null));
                if (Read(status, counts)) left.Remove(jobId);
            }
        }
        return counts;
    }

    /// <summary>
    /// 연결 시험(design.md 4-6): 토큰을 늘 새로 받고 GET …/jobs/ssk-ping-0(없는 job). 200·404 → 된 때,
    /// 403 → E-REVISIT-HOSPITAL, 토큰 401·403 → E-REVISIT-KEY·E-REVISIT-IP. 환자를 보내지 않는다.
    /// </summary>
    public DateTimeOffset Ping(RevisitCredentials key)
    {
        if (key == null) throw new ArgumentNullException(nameof(key));
        RequireKeyText(key);
        lock (gate)
        {
            token = null;
            tokenOwner = null;
        }
        var url = RevisitUrls.Ping(key.Hospital);
        var reply = Authorized(key, bearer => Request("GET", url, null, bearer, null));
        if (reply.Status == 404 || IsSuccess(reply.Status)) return clock.Now;
        throw new RevisitException(ResourceError(reply.Status));
    }

    // ── 토큰 ───────────────────────────────────────────────

    private static void RequireKeyText(RevisitCredentials key)
    {
        if (!HeaderText.IsMatch(key.ClientId) || !HeaderText.IsMatch(key.Secret)) throw new RevisitException(RevisitErrors.Key);
    }

    private static string Owner(RevisitCredentials key) =>
        key.ClientId + "\n" + key.Secret + "\n" + key.Hospital.ToString(CultureInfo.InvariantCulture);

    private string Token(RevisitCredentials key, bool fresh)
    {
        var owner = Owner(key);
        lock (gate)
        {
            if (!fresh && token != null && tokenOwner == owner && clock.Now < tokenUntil) return token;
        }

        var headers = new Dictionary<string, string>(StringComparer.Ordinal)
        {
            ["x-integration-client-id"] = key.ClientId,
            ["x-integration-client-secret"] = key.Secret,
        };
        var reply = Exchange(new RevisitHttpRequest("POST", RevisitUrls.Token, headers, null));
        if (reply.Status == 401) throw new RevisitException(RevisitErrors.Key);
        if (reply.Status == 403) throw new RevisitException(RevisitErrors.Ip);
        if (!IsSuccess(reply.Status)) throw new RevisitException(RevisitErrors.Failed);

        var received = clock.Now;
        string value;
        DateTimeOffset? expires;
        using (var document = Parse(reply.Body))
        {
            var data = Data(document);
            if (!data.TryGetProperty("accessToken", out var access) || access.ValueKind != JsonValueKind.String) throw Failed();
            value = access.GetString() ?? "";
            if (!HeaderText.IsMatch(value)) throw Failed();
            expires = Expiry(data);
        }

        var life = TokenLife;
        if (expires.HasValue)
        {
            var left = expires.Value - TokenMargin - received;
            // 시계가 어긋나 1분 아래로 나오면 14분을 쓰고 401이면 한 번 새로 받는다(토큰 받기 1분 10번 한도를 지키려고)
            if (left >= TimeSpan.FromMinutes(1) && left < TokenLife) life = left;
        }
        lock (gate)
        {
            token = value;
            tokenOwner = owner;
            tokenUntil = received + life;
        }
        return value;
    }

    /// <summary>data.session.accessTokenExpiresAt(밀리초) 또는 data.accessClaims.exp(초). 없거나 꼴이 틀리면 null.</summary>
    private static DateTimeOffset? Expiry(JsonElement data)
    {
        try
        {
            if (data.TryGetProperty("session", out var session) && session.ValueKind == JsonValueKind.Object
                && session.TryGetProperty("accessTokenExpiresAt", out var ms) && ms.ValueKind == JsonValueKind.Number && ms.TryGetInt64(out var millis) && millis > 0)
            {
                return DateTimeOffset.FromUnixTimeMilliseconds(millis);
            }
            if (data.TryGetProperty("accessClaims", out var claims) && claims.ValueKind == JsonValueKind.Object
                && claims.TryGetProperty("exp", out var exp) && exp.ValueKind == JsonValueKind.Number && exp.TryGetInt64(out var seconds) && seconds > 0)
            {
                return DateTimeOffset.FromUnixTimeSeconds(seconds);
            }
        }
        catch (ArgumentOutOfRangeException)
        {
            // 범위 밖 숫자는 만료 없음으로 본다
        }
        return null;
    }

    // ── 자원 부르기 ────────────────────────────────────────────

    /// <summary>토큰으로 자원을 부르고 2xx면 data 칸(복사본). 403·404는 E-REVISIT-HOSPITAL, 그 밖은 E-REVISIT-FAILED.</summary>
    private JsonElement Resource(RevisitCredentials key, Func<string, RevisitHttpRequest> build)
    {
        var reply = Authorized(key, build);
        if (!IsSuccess(reply.Status)) throw new RevisitException(ResourceError(reply.Status));
        using (var document = Parse(reply.Body))
        {
            return Data(document).Clone();
        }
    }

    /// <summary>자원 401이면 토큰을 한 번 새로 받아 한 번만 다시 한다. 또 401이면 E-REVISIT-KEY.</summary>
    private RevisitHttpReply Authorized(RevisitCredentials key, Func<string, RevisitHttpRequest> build)
    {
        var reply = Exchange(build(Token(key, false)));
        if (reply.Status != 401) return reply;
        reply = Exchange(build(Token(key, true)));
        if (reply.Status == 401)
        {
            ForgetToken();
            throw new RevisitException(RevisitErrors.Key);
        }
        return reply;
    }

    private static string ResourceError(int status) => status == 403 || status == 404 ? RevisitErrors.Hospital : RevisitErrors.Failed;

    private static RevisitHttpRequest Request(string method, string url, string? body, string bearer, string? idempotencyKey)
    {
        var headers = new Dictionary<string, string>(StringComparer.Ordinal) { ["Authorization"] = "Bearer " + bearer };
        if (idempotencyKey != null) headers["idempotency-key"] = idempotencyKey;
        if (body != null) headers["Content-Type"] = "application/json";
        return new RevisitHttpRequest(method, url, headers, body);
    }

    /// <summary>
    /// 보내기 하나 + 다시 하기: 429·5xx·연결 끊김·60초 넘음이면 Retry-After(초, 120 상한) 또는 2·4·8초 기다려 3번까지.
    /// 그래도 안 되면 429는 E-REVISIT-BUSY, 나머지는 E-REVISIT-NET. 막은 주소는 보내지 않고 E-REVISIT-FAILED.
    /// </summary>
    private RevisitHttpReply Exchange(RevisitHttpRequest request)
    {
        if (!RevisitUrls.IsAllowed(request.Url)) throw new RevisitException(RevisitErrors.Failed);
        for (var attempt = 0; ; attempt++)
        {
            RevisitHttpReply? reply = null;
            try
            {
                reply = transport.Send(request) ?? throw new RevisitException(RevisitErrors.Failed);
            }
            catch (RevisitException e) when (e.Code == RevisitErrors.Net)
            {
                reply = null;
            }
            catch (Exception e) when (e is IOException || e is TimeoutException || e is WebException)
            {
                reply = null;
            }

            var transient = reply == null || reply.Status == 429 || reply.Status >= 500 || reply.Status < 100;
            if (!transient) return reply!;
            if (attempt >= Retries) throw new RevisitException(reply != null && reply.Status == 429 ? RevisitErrors.Busy : RevisitErrors.Net);
            delay.Wait(Backoff(reply?.RetryAfter, attempt));
        }
    }

    private static TimeSpan Backoff(string? retryAfter, int attempt)
    {
        var text = retryAfter?.Trim();
        if (!string.IsNullOrEmpty(text) && Regex.IsMatch(text, "^[0-9]{1,9}\\z", RegexOptions.CultureInvariant))
        {
            var seconds = TimeSpan.FromSeconds(int.Parse(text, NumberStyles.None, CultureInfo.InvariantCulture));
            return seconds > RetryAfterCap ? RetryAfterCap : seconds;
        }
        return TimeSpan.FromSeconds(2 << attempt);
    }

    private static bool IsSuccess(int status) => status >= 200 && status < 300;

    // ── 답 읽기 ────────────────────────────────────────────────

    private static RevisitException Failed() => new RevisitException(RevisitErrors.Failed);

    private static JsonDocument Parse(string? body)
    {
        if (body == null || body.Length == 0) throw Failed();
        try
        {
            return JsonDocument.Parse(body, new JsonDocumentOptions { MaxDepth = 32 });
        }
        catch (JsonException)
        {
            throw Failed();
        }
    }

    /// <summary>{data: {…}} 또는 {code, message, data: {…}}의 data 객체(design.md 10절 5). 없으면 E-REVISIT-FAILED.</summary>
    private static JsonElement Data(JsonDocument document)
    {
        var root = document.RootElement;
        if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("data", out var data) || data.ValueKind != JsonValueKind.Object) throw Failed();
        return data;
    }

    /// <summary>POST 답의 jobIds(비면 jobId). 모두 경로 한 조각 꼴이어야 한다.</summary>
    private static List<string> JobIds(JsonElement data)
    {
        var ids = new List<string>();
        if (data.TryGetProperty("jobIds", out var many) && many.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in many.EnumerateArray())
            {
                if (item.ValueKind != JsonValueKind.String) throw Failed();
                ids.Add(item.GetString() ?? "");
            }
        }
        else if (data.TryGetProperty("jobIds", out var other) && other.ValueKind != JsonValueKind.Null)
        {
            throw Failed();
        }
        if (ids.Count == 0)
        {
            if (!data.TryGetProperty("jobId", out var one) || one.ValueKind != JsonValueKind.String) throw Failed();
            ids.Add(one.GetString() ?? "");
        }
        ids = ids.Distinct(StringComparer.Ordinal).ToList();
        if (ids.Count > 100 || ids.Any(id => !RevisitUrls.IsJobId(id))) throw Failed();
        return ids;
    }

    /// <summary>상태 답: completed면 숫자를 더하고 true, 기다리는 상태면 false, failed·모르는 상태·틀린 숫자는 E-REVISIT-FAILED.</summary>
    private static bool Read(JsonElement data, RevisitJobCounts counts)
    {
        if (!data.TryGetProperty("status", out var status) || status.ValueKind != JsonValueKind.String) throw Failed();
        var state = status.GetString() ?? "";
        if (Pending.Contains(state)) return false;
        if (state != "completed") throw Failed();
        var created = Count(data, "createdCount");
        var updated = Count(data, "updatedCount");
        var duplicate = Count(data, "duplicateCount");
        var invalid = Count(data, "invalidCount");
        var skipped = Count(data, "skippedCount");
        checked
        {
            try
            {
                counts.Created += created;
                counts.Updated += updated;
                counts.Duplicate += duplicate;
                counts.Invalid += invalid;
                counts.Skipped += skipped;
            }
            catch (OverflowException)
            {
                throw Failed();
            }
        }
        return true;
    }

    private static int Count(JsonElement data, string name)
    {
        if (!data.TryGetProperty(name, out var value) || value.ValueKind == JsonValueKind.Null) return 0;
        if (value.ValueKind != JsonValueKind.Number || !value.TryGetInt32(out var number) || number < 0) throw Failed();
        return number;
    }
}
