using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Precheck.Core.Contact;
using Precheck.Core.Protocol;
using Precheck.Core.Revisit;
using Precheck.Core.Tests.Bit;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Revisit;

/// <summary>
/// 리비짓 시험이 같이 쓰는 지어낸 값(spec revisit-sync TASK-3). 열쇠·병원 번호·PC 표시·이름·전화·주민번호·차트번호는 모두 지어낸 것이다.
/// 진짜 리비짓(api.re-visit.kr)에 붙는 시험은 없다(가짜 통로 FakeRevisitServer만).
/// </summary>
internal static class RevisitFake
{
    public const string ClientId = "hospital-4321-FAKEclientFAKEclient01";
    public const string Secret = "FAKEsecretFAKEsecretFAKEsecret0123456789";
    public const int Hospital = 4321;
    public const string PcTag = "0123456789abcdef";
    public const string OtherPcTag = "fedcba9876543210";
    public const string TestedAt = "2026-10-29T18:00:00+09:00";
    public const string Name = "가상환자01";
    public const string Mobile = "01090001234";
    public const string Rrn7 = "9001011";

    /// <summary>가짜 시계 처음: 2026-10-30 09:00 한국(Synthetic.Today와 같은 날).</summary>
    public static readonly DateTimeOffset Start = new DateTimeOffset(2026, 10, 30, 9, 0, 0, TimeSpan.FromHours(9));

    public static RevisitCredentials Credentials => new RevisitCredentials(ClientId, Secret, Hospital);

    public static RevisitKey Key(int hospital = Hospital, string pcTag = PcTag) => new RevisitKey
    {
        ClientId = ClientId,
        Secret = Secret,
        Hospital = hospital,
        PcTag = pcTag,
        TestedAt = TestedAt,
    };

    /// <summary>Charts SQL 한 줄: [차트, 이름, 주민번호 앞 7자리, 성별, 생일, 휴대폰, 마지막 접수 시각, 보험].</summary>
    public static object?[] Person(string chart, string? name = Name, string? rrn7 = Rrn7, string? sex = "M", string? birth = "19900101",
        string? mobile = Mobile, string? visit = "202610300910", object? insurance = null) =>
        new object?[] { chart, name, rrn7, sex, birth, mobile, visit, insurance ?? 31 };
}

/// <summary>가짜 시계(리비짓 토큰·상태 간격·시험 시각).</summary>
internal sealed class FakeRevisitClock : IRevisitClock
{
    public DateTimeOffset Now { get; set; } = RevisitFake.Start;

    public void Advance(TimeSpan by) => Now += by;
}

/// <summary>가짜 기다리기: 기다린 시간을 적고 시계를 그만큼 민다(진짜로 자지 않는다).</summary>
internal sealed class FakeRevisitDelay : IRevisitDelay
{
    private readonly FakeRevisitClock clock;

    public FakeRevisitDelay(FakeRevisitClock clock) { this.clock = clock; }

    public List<TimeSpan> Waits { get; } = new List<TimeSpan>();

    public void Wait(TimeSpan time)
    {
        Waits.Add(time);
        clock.Advance(time);
    }
}

/// <summary>가짜 넣기 잠금(이름 붙은 잠금 Revisit.push 대신).</summary>
internal sealed class FakeRevisitLock : IWorkLock
{
    public bool Free { get; set; } = true;

    public List<TimeSpan> Waits { get; } = new List<TimeSpan>();

    public int Held { get; private set; }

    public IDisposable? TryEnter(TimeSpan wait)
    {
        Waits.Add(wait);
        if (!Free) return null;
        Held++;
        return new Release(this);
    }

    private sealed class Release : IDisposable
    {
        private FakeRevisitLock? owner;

        public Release(FakeRevisitLock owner) { this.owner = owner; }

        public void Dispose()
        {
            if (owner == null) return;
            owner.Held--;
            owner = null;
        }
    }
}

/// <summary>가짜 열쇠 창: 정해 둔 값으로 [연결 시험]을 눌러 되면 [저장]한다(Answer로 바꿀 수 있다).</summary>
internal sealed class FakeKeyWindow : IRevisitKeyWindow
{
    public string ClientId { get; set; } = RevisitFake.ClientId;

    public string Secret { get; set; } = RevisitFake.Secret;

    /// <summary>창이 할 일. null이면 처음 값(시험 → 되면 저장, 안 되면 취소).</summary>
    public Func<Func<RevisitCredentials, RevisitTestResult>, RevisitWindowResult>? Answer { get; set; }

    public List<TimeSpan> Timeouts { get; } = new List<TimeSpan>();

    public List<RevisitTestResult> Tests { get; } = new List<RevisitTestResult>();

    public RevisitWindowResult Show(Func<RevisitCredentials, RevisitTestResult> test, TimeSpan timeout)
    {
        Timeouts.Add(timeout);
        if (Answer != null) return Answer(test);
        var form = new RevisitKeyForm();
        form.SetClientId(ClientId);
        form.SetSecret(Secret);
        Tests.Add(form.Test(test));
        return form.CanSave ? form.Save() : RevisitWindowResult.Cancelled;
    }
}

/// <summary>가짜 리비짓 한 번 부르기 기록.</summary>
internal sealed class RevisitCall
{
    public RevisitCall(RevisitHttpRequest request, DateTimeOffset at)
    {
        Method = request.Method;
        Url = request.Url;
        Headers = request.Headers.ToDictionary(p => p.Key, p => p.Value, StringComparer.OrdinalIgnoreCase);
        Body = request.Body;
        At = at;
    }

    public string Method { get; }

    public string Url { get; }

    public Dictionary<string, string> Headers { get; }

    public string? Body { get; }

    public DateTimeOffset At { get; }

    public string? Header(string name) => Headers.TryGetValue(name, out var value) ? value : null;
}

/// <summary>
/// 가짜 리비짓 Open API(IRevisitTransport). 토큰·묶음 넣기·상태 보기를 흉내 낸다(design.md 4-4·4-6, 리비짓 안내 docs).
/// 대본(TokenScript·PostScript·GetScript)이 있으면 그 답을 먼저 차례로 준다. Cut은 연결 끊김(RevisitException E-REVISIT-NET)이다.
/// </summary>
internal sealed class FakeRevisitServer : IRevisitTransport
{
    /// <summary>대본에 넣으면 연결 끊김·60초 넘음(통로가 E-REVISIT-NET을 던진다).</summary>
    public static readonly RevisitHttpReply Cut = new RevisitHttpReply { Status = -1 };

    private readonly FakeRevisitClock clock;
    private readonly HashSet<string> live = new HashSet<string>(StringComparer.Ordinal);
    private readonly Dictionary<string, int> users = new Dictionary<string, int>(StringComparer.Ordinal);
    private readonly Dictionary<string, int> polls = new Dictionary<string, int>(StringComparer.Ordinal);
    private int tokens;
    private int jobs;

    public FakeRevisitServer(FakeRevisitClock clock) { this.clock = clock; }

    public string ClientId { get; set; } = RevisitFake.ClientId;

    public string Secret { get; set; } = RevisitFake.Secret;

    public Queue<RevisitHttpReply> TokenScript { get; } = new Queue<RevisitHttpReply>();

    public Queue<RevisitHttpReply> PostScript { get; } = new Queue<RevisitHttpReply>();

    public Queue<RevisitHttpReply> GetScript { get; } = new Queue<RevisitHttpReply>();

    /// <summary>토큰 답 session.accessTokenExpiresAt(받은 때 + 이 밀리초). null이면 만료 칸 없음.</summary>
    public long? ExpiresInMs { get; set; }

    /// <summary>묶음이 끝나기까지 상태 GET 수(그 GET에서 끝남).</summary>
    public int PollsUntilDone { get; set; } = 1;

    /// <summary>끝난 상태 글자(completed·failed 등).</summary>
    public string FinalStatus { get; set; } = "completed";

    /// <summary>보낸 사람 수 → 상태 답 숫자 칸 글자. null이면 모두 새로(createdCount = 보낸 수).</summary>
    public Func<int, string>? Counts { get; set; }

    /// <summary>POST 답의 jobIds(null이면 하나 job-N).</summary>
    public string[]? JobIds { get; set; }

    /// <summary>연결 시험 GET(없는 job ssk-ping-0)의 답 번호.</summary>
    public int PingStatus { get; set; } = 404;

    public List<RevisitCall> Calls { get; } = new List<RevisitCall>();

    public List<RevisitCall> TokenCalls => Calls.Where(c => c.Url == RevisitUrls.Token).ToList();

    public List<RevisitCall> PostCalls => Calls.Where(c => c.Method == "POST" && c.Url != RevisitUrls.Token).ToList();

    public List<RevisitCall> GetCalls => Calls.Where(c => c.Method == "GET").ToList();

    /// <summary>지금까지 POST로 받은 사람 칸(JSON 객체) 전부.</summary>
    public List<JsonElement> PostedUsers => PostCalls.SelectMany(c => Json.Parse(c.Body!).GetProperty("users").EnumerateArray()).ToList();

    /// <summary>준 토큰을 모두 죽인다(다음 자원 부르기는 401).</summary>
    public void Revoke() => live.Clear();

    public RevisitHttpReply Send(RevisitHttpRequest request)
    {
        Calls.Add(new RevisitCall(request, clock.Now));
        if (request.Url == RevisitUrls.Token)
        {
            if (TokenScript.Count > 0) return Scripted(TokenScript.Dequeue());
            return Token(request);
        }
        if (request.Method == "POST")
        {
            if (PostScript.Count > 0) return Scripted(PostScript.Dequeue());
            return Submit(request);
        }
        if (GetScript.Count > 0) return Scripted(GetScript.Dequeue());
        return Status(request);
    }

    public static RevisitHttpReply Reply(int status, string body = "{}", string? retryAfter = null) =>
        new RevisitHttpReply { Status = status, Body = body, RetryAfter = retryAfter };

    private static RevisitHttpReply Scripted(RevisitHttpReply reply)
    {
        if (reply.Status == -1) throw new RevisitException(RevisitErrors.Net);
        return new RevisitHttpReply { Status = reply.Status, Body = reply.Body, RetryAfter = reply.RetryAfter };
    }

    private RevisitHttpReply Token(RevisitHttpRequest request)
    {
        if (request.Body != null) return Reply(400, Problem(400, "bad_request"));
        if (Get(request, "x-integration-client-id") != ClientId || Get(request, "x-integration-client-secret") != Secret)
        {
            return Reply(401, Problem(401, "unauthorized"));
        }
        var token = "FAKE-TOKEN-" + (++tokens).ToString(CultureInfo.InvariantCulture);
        live.Add(token);
        var session = ExpiresInMs.HasValue
            ? "{\"accessTokenExpiresAt\":" + (clock.Now.ToUnixTimeMilliseconds() + ExpiresInMs.Value).ToString(CultureInfo.InvariantCulture) + "}"
            : "null";
        return Reply(200, "{\"code\":200,\"message\":\"\",\"data\":{\"accessToken\":\"" + token + "\",\"accessClaims\":null,\"session\":" + session + "}}");
    }

    private bool Authorized(RevisitHttpRequest request)
    {
        var header = Get(request, "Authorization") ?? "";
        return header.StartsWith("Bearer ", StringComparison.Ordinal) && live.Contains(header.Substring(7));
    }

    private RevisitHttpReply Submit(RevisitHttpRequest request)
    {
        if (!Authorized(request)) return Reply(401, Problem(401, "unauthorized"));
        if (request.Url != RevisitUrls.Jobs(RevisitFake.Hospital)) return Reply(403, Problem(403, "forbidden"));
        var count = Json.Parse(request.Body!).GetProperty("users").GetArrayLength();
        var ids = JobIds ?? new[] { "job-" + (++jobs).ToString(CultureInfo.InvariantCulture) };
        foreach (var id in ids) users[id] = count;
        return Reply(200, "{\"code\":200,\"message\":\"\",\"data\":{\"jobId\":\"" + ids[0] + "\",\"jobIds\":[" + string.Join(",", ids.Select(i => "\"" + i + "\""))
            + "],\"hospitalId\":" + RevisitFake.Hospital + ",\"idempotencyKey\":\"" + Get(request, "idempotency-key") + "\",\"reused\":false,\"totalCount\":" + count
            + ",\"batchCount\":1,\"integrationClientId\":21}}");
    }

    private RevisitHttpReply Status(RevisitHttpRequest request)
    {
        if (!Authorized(request)) return Reply(401, Problem(401, "unauthorized"));
        var prefix = RevisitUrls.Jobs(RevisitFake.Hospital) + "/";
        if (!request.Url.StartsWith(prefix, StringComparison.Ordinal)) return Reply(403, Problem(403, "forbidden"));
        var id = request.Url.Substring(prefix.Length);
        if (id == RevisitUrls.PingJob) return Reply(PingStatus, PingStatus == 200 ? StatusBody(id, "waiting", 0) : Problem(PingStatus, "not_found"));
        if (!users.TryGetValue(id, out var count)) return Reply(404, Problem(404, "not_found"));
        polls[id] = polls.TryGetValue(id, out var n) ? n + 1 : 1;
        return Reply(200, polls[id] >= PollsUntilDone ? StatusBody(id, FinalStatus, count) : StatusBody(id, "active", count));
    }

    private string StatusBody(string id, string status, int count)
    {
        var done = status == "completed";
        var numbers = done
            ? (Counts != null ? Counts(count) : "\"createdCount\":" + count + ",\"updatedCount\":0,\"duplicateCount\":0,\"invalidCount\":0,\"skippedCount\":0")
            : "\"createdCount\":null,\"updatedCount\":null,\"duplicateCount\":null,\"invalidCount\":null,\"skippedCount\":null";
        return "{\"code\":200,\"message\":\"\",\"data\":{\"jobId\":\"" + id + "\",\"hospitalId\":" + RevisitFake.Hospital + ",\"status\":\"" + status
            + "\",\"progress\":" + (done ? 100 : 40) + ",\"totalCount\":" + count + ",\"processedCount\":" + (done ? count.ToString(CultureInfo.InvariantCulture) : "null")
            + "," + numbers + ",\"error\":null}}";
    }

    public static string Problem(int status, string code) =>
        "{\"statusCode\":" + status + ",\"errorCode\":\"" + code + "\",\"message\":\"가짜 오류 글\",\"path\":\"/v1/open-api\",\"requestId\":null,\"timestamp\":\"2026-10-30T00:00:00.000Z\"}";

    private static string? Get(RevisitHttpRequest request, string name) =>
        request.Headers.FirstOrDefault(p => string.Equals(p.Key, name, StringComparison.OrdinalIgnoreCase)).Value;
}

/// <summary>
/// 가짜 비트 사람 줄: Visits SQL(기간 안 센 접수 차트·그 기간 마지막 날)과 Charts SQL(차트 100칸 → 사람 줄)에 답한다.
/// </summary>
internal sealed class FakeBitPeople
{
    public Dictionary<string, object?[]> Rows { get; } = new Dictionary<string, object?[]>(StringComparer.Ordinal);

    /// <summary>기간 안에 온 차트 → 그 기간 마지막 접수 날(yyyyMMdd).</summary>
    public Dictionary<string, string> Visits { get; } = new Dictionary<string, string>(StringComparer.Ordinal);

    public List<Dictionary<string, object?>> ChartsArgs { get; } = new List<Dictionary<string, object?>>();

    public FakeBitPeople Add(object?[] row, string? visitDay = "20261030")
    {
        var chart = (string)row[0]!;
        Rows[chart] = row;
        if (visitDay != null) Visits[chart] = visitDay;
        return this;
    }

    public void Install(FakeSession db)
    {
        db.Answer(RevisitSql.VisitsSql, _ => Visits.Select(v => new object?[] { v.Key + " ", v.Value }).ToArray());
        db.Answer(RevisitSql.ChartsSql, args =>
        {
            ChartsArgs.Add(args.ToDictionary(p => p.Key, p => p.Value));
            var wanted = Enumerable.Range(0, RevisitSql.ChartSlots).Select(i => (string)args[RevisitSql.Slot(i)]!).Where(c => c.Length > 0).ToList();
            return wanted.Where(Rows.ContainsKey).Distinct().Select(c => Rows[c]).ToArray();
        });
    }
}

/// <summary>설계 3-9 명령 넷을 더한 명령 표(embedded commands.json은 TASK-8이 고친다). 이미 있으면 같은 글로 바꾼다.</summary>
internal static class RevisitTable
{
    public const string Design = @"{
""revisit.status"": { ""patient"": false, ""args"": {} },
""revisit.link"":   { ""patient"": false, ""confirm"": true, ""args"": {} },
""revisit.ping"":   { ""patient"": false, ""args"": {} },
""revisit.push"":   { ""patient"": true, ""send"": true, ""args"": { ""payload"": { ""type"": ""payload"", ""fields"": {
  ""v"":        { ""type"": ""int"", ""min"": 1, ""max"": 1 },
  ""run"":      { ""type"": ""enum"", ""values"": [""first"", ""open"", ""evening"", ""manual""] },
  ""from"":     { ""type"": ""date"", ""optional"": true },
  ""to"":       { ""type"": ""date"", ""optional"": true },
  ""dry"":      { ""type"": ""bool"" },
  ""tagNames"": { ""type"": ""array"", ""min"": 0, ""max"": 10, ""items"": { ""type"": ""string"", ""min"": 1, ""max"": 20, ""pattern"": ""^\\S{1,20}$"" } },
  ""tags"":     { ""type"": ""json"", ""of"": ""object"" } } } } }
}";

    private static readonly Lazy<CommandTable> Table = new Lazy<CommandTable>(Build);

    public static CommandTable Value => Table.Value;

    private static CommandTable Build()
    {
        var root = JsonNode.Parse(Encoding.UTF8.GetString(CommandTable.EmbeddedBytes()))!.AsObject();
        var commands = root["commands"]!.AsObject();
        foreach (var pair in JsonNode.Parse(Design)!.AsObject().ToList())
        {
            commands[pair.Key] = pair.Value!.DeepClone();
        }
        return CommandTable.Parse(Encoding.UTF8.GetBytes(root.ToJsonString()));
    }
}

/// <summary>
/// 리비짓 명령 처리기(RevisitCommands)를 가짜 비트(Rig)·가짜 저장 폴더·가짜 리비짓·가짜 창·가짜 잠금에 붙인 Dispatcher.
/// 한국 오늘은 2026-10-30(Synthetic.Today). 기록기는 (명령 이름, 오류 번호)를 모은다.
/// </summary>
internal sealed class RevisitRig : IDisposable
{
    public const string Id = "r-1";

    private int random;

    public RevisitRig(bool registered = true)
    {
        Bit = registered ? new Rig().Registered() : new Rig();
        Keys = new RevisitKeyStore(Bit.Folder, Bit.Protector);
        Sent = new RevisitSentStore(Bit.Folder, Bit.Protector);
        Delay = new FakeRevisitDelay(Clock);
        Server = new FakeRevisitServer(Clock);
        Services = new RevisitServices(Bit.Services, Keys, Sent, Server, Window, Lock, Clock, Delay,
            newPcTag: () => RevisitFake.PcTag,
            random: () => (++random).ToString("x8", CultureInfo.InvariantCulture));
        Dispatcher = new Dispatcher(RevisitTable.Value, (name, code) => Log.Add((name, code)));
        RevisitCommands.Register(Dispatcher, Services);
        People.Install(Bit.Session);
    }

    public Rig Bit { get; }

    public RevisitKeyStore Keys { get; }

    public RevisitSentStore Sent { get; }

    public FakeRevisitClock Clock { get; } = new FakeRevisitClock();

    public FakeRevisitDelay Delay { get; }

    public FakeRevisitServer Server { get; }

    public FakeKeyWindow Window { get; } = new FakeKeyWindow();

    public FakeRevisitLock Lock { get; } = new FakeRevisitLock();

    public FakeBitPeople People { get; } = new FakeBitPeople();

    public RevisitServices Services { get; }

    public Dispatcher Dispatcher { get; }

    public List<(string? Name, string? Code)> Log { get; } = new List<(string? Name, string? Code)>();

    public ListSink Sink { get; private set; } = new ListSink();

    /// <summary>모든 답 바이트를 이은 글자(지금까지).</summary>
    public StringBuilder AllReplies { get; } = new StringBuilder();

    public bool BitTouched => Bit.Locator.Calls > 0 || Bit.Connector.Opened.Count > 0;

    public int ChartsReads => Bit.Session.Sqls.Count(s => s == RevisitSql.ChartsSql);

    public int VisitsReads => Bit.Session.Sqls.Count(s => s == RevisitSql.VisitsSql);

    public RevisitRig Linked(int hospital = RevisitFake.Hospital, string pcTag = RevisitFake.PcTag)
    {
        Keys.Save(RevisitFake.Key(hospital, pcTag));
        return this;
    }

    /// <summary>날을 하루씩 민다(비트 오늘·시계 모두).</summary>
    public void NextDay()
    {
        Bit.Today = Bit.Today.AddDays(1);
        Clock.Advance(TimeSpan.FromDays(1));
    }

    public List<JsonElement> Send(string cmd, string argsJson)
    {
        Sink = new ListSink();
        Dispatcher.Handle(Encoding.UTF8.GetBytes(Requests.Envelope(cmd, argsJson, Id)), Sink);
        foreach (var m in Sink.Messages) AllReplies.Append(Encoding.UTF8.GetString(m)).Append('\n');
        return Sink.Replies;
    }

    public JsonElement Result(string cmd)
    {
        var reply = Assert.Single(Send(cmd, "{}"));
        Assert.True(reply.GetProperty("type").GetString() == "result", reply.GetRawText());
        return reply.GetProperty("data");
    }

    public string Error(string cmd, string argsJson = "{}")
    {
        var reply = Assert.Single(Send(cmd, argsJson));
        Assert.True(reply.GetProperty("type").GetString() == "error", reply.GetRawText());
        return reply.GetProperty("code").GetString()!;
    }

    /// <summary>revisit.push: 조각(chunk … end)만 오는지 보고 이은 JSON을 돌려준다.</summary>
    public JsonElement Push(string payload)
    {
        var replies = Send(RevisitCommands.Push, Args(payload));
        Assert.True(replies.Count >= 2, string.Join("\n", replies.Select(r => r.GetRawText())));
        Assert.Equal("end", replies.Last().GetProperty("type").GetString());
        var text = new StringBuilder();
        foreach (var chunk in replies.Take(replies.Count - 1))
        {
            Assert.Equal("chunk", chunk.GetProperty("type").GetString());
            text.Append(chunk.GetProperty("data").GetString());
        }
        return Json.Parse(text.ToString());
    }

    public string PushError(string payload) => Error(RevisitCommands.Push, Args(payload));

    public static string Args(string payload) => "{\"payload\":" + JsonSerializer.Serialize(payload) + "}";

    /// <summary>revisit.push payload 글자(design.md 3-9).</summary>
    public static string Payload(string run = "open", string? from = "2026-10-29", string? to = "2026-10-30", bool dry = false,
        string[]? tagNames = null, string tags = "{}")
    {
        var text = new StringBuilder("{\"v\":1,\"run\":\"" + run + "\"");
        if (from != null) text.Append(",\"from\":\"" + from + "\"");
        if (to != null) text.Append(",\"to\":\"" + to + "\"");
        text.Append(",\"dry\":" + (dry ? "true" : "false"));
        text.Append(",\"tagNames\":" + JsonSerializer.Serialize(tagNames ?? new string[0]));
        text.Append(",\"tags\":" + tags + "}");
        return text.ToString();
    }

    /// <summary>이 PC revisit-sent.dat을 풀어 JSON으로(가짜 암호화).</summary>
    public JsonElement SentFile()
    {
        var data = System.IO.File.ReadAllBytes(Sent.FilePath);
        var header = Encoding.ASCII.GetBytes("PRECHECK-STORE-1\n");
        Assert.True(data.Take(header.Length).SequenceEqual(header));
        return Json.Parse(Bit.Protector.Unprotect(data.Skip(header.Length).ToArray()));
    }

    public void Dispose() => Bit.Dispose();
}
