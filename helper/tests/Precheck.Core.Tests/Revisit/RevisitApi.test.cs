using System;
using System.Linq;
using Precheck.Core.Protocol;
using Precheck.Core.Revisit;
using Xunit;

namespace Precheck.Core.Tests.Revisit;

/// <summary>
/// 리비짓 API 부르기(spec revisit-sync REQ-9712, design.md 4-4·4-6): 토큰(메모리·14분)·묶음 넣기(idempotency-key)·상태 보기(2초·5초·5분)·
/// 다시 하기(Retry-After 120초 상한·2·4·8초·3번)·번호 정하기·api.re-visit.kr 밖 주소 막기. 가짜 통로만 쓴다.
/// </summary>
public class RevisitApiTests
{
    private const string Body = "{\"users\":[{\"name\":\"가상환자01\",\"phone\":\"010-9000-1234\",\"rrn\":\"900101-1******\",\"chartNumber\":\"1001\"}]}";
    private const string Idem = "ssk-0123456789abcdef-20261030090000-1-0000000a";

    private sealed class Kit
    {
        public Kit()
        {
            Delay = new FakeRevisitDelay(Clock);
            Server = new FakeRevisitServer(Clock);
            Api = new RevisitApi(Server, Clock, Delay);
        }

        public FakeRevisitClock Clock { get; } = new FakeRevisitClock();

        public FakeRevisitDelay Delay { get; }

        public FakeRevisitServer Server { get; }

        public RevisitApi Api { get; }

        public string Fail(Action act) => Assert.Throws<RevisitException>(act).Code;
    }

    // ── AC-9712.1 토큰 ────────────────────────────────────────

    [Fact(DisplayName = "AC-9712.1 토큰: POST https://api.re-visit.kr/v1/open-api/auth/token, 머리 x-integration-client-id·secret, 몸통 없음 → data.accessToken을 Bearer로")]
    public void TokenRequestShape()
    {
        var kit = new Kit();
        kit.Api.Submit(RevisitFake.Credentials, Body, Idem);

        var token = Assert.Single(kit.Server.TokenCalls);
        Assert.Equal("POST", token.Method);
        Assert.Equal("https://api.re-visit.kr/v1/open-api/auth/token", token.Url);
        Assert.Null(token.Body);
        Assert.Equal(RevisitFake.ClientId, token.Header("x-integration-client-id"));
        Assert.Equal(RevisitFake.Secret, token.Header("x-integration-client-secret"));
        Assert.Null(token.Header("Authorization"));
        foreach (var call in kit.Server.Calls.Where(c => c.Url != RevisitUrls.Token))
        {
            Assert.Equal("Bearer FAKE-TOKEN-1", call.Header("Authorization"));
            Assert.Null(call.Header("x-integration-client-id"));
            Assert.Null(call.Header("x-integration-client-secret"));
        }
    }

    [Fact(DisplayName = "AC-9712.1 토큰은 메모리에만 두고 받은 뒤 14분 안이면 다시 쓰고, 14분이 지나면 새로 받는다")]
    public void TokenReusedFourteenMinutes()
    {
        var kit = new Kit();
        kit.Api.Submit(RevisitFake.Credentials, Body, Idem);
        kit.Clock.Advance(TimeSpan.FromMinutes(13));
        kit.Api.Submit(RevisitFake.Credentials, Body, Idem + "b");
        Assert.Single(kit.Server.TokenCalls);

        kit.Clock.Advance(TimeSpan.FromMinutes(1) + TimeSpan.FromSeconds(1));
        kit.Api.Submit(RevisitFake.Credentials, Body, Idem + "c");
        Assert.Equal(2, kit.Server.TokenCalls.Count);
        Assert.Equal("Bearer FAKE-TOKEN-2", kit.Server.PostCalls.Last().Header("Authorization"));
    }

    [Fact(DisplayName = "AC-9712.1 토큰 답에 만료(session.accessTokenExpiresAt)가 있으면 그보다 1분 앞까지만 다시 쓴다")]
    public void TokenExpiryFromAnswer()
    {
        var kit = new Kit();
        kit.Server.ExpiresInMs = (long)TimeSpan.FromMinutes(10).TotalMilliseconds;
        kit.Api.Submit(RevisitFake.Credentials, Body, Idem);
        kit.Clock.Advance(TimeSpan.FromMinutes(8));
        kit.Api.Submit(RevisitFake.Credentials, Body, Idem + "b");
        Assert.Single(kit.Server.TokenCalls);

        kit.Clock.Advance(TimeSpan.FromMinutes(1) + TimeSpan.FromSeconds(1));
        kit.Api.Submit(RevisitFake.Credentials, Body, Idem + "c");
        Assert.Equal(2, kit.Server.TokenCalls.Count);
    }

    [Fact(DisplayName = "AC-9712.1 다른 열쇠(아이디·병원 번호가 다름)면 토큰을 다시 쓰지 않고 새로 받는다 · ForgetToken이면 새로")]
    public void TokenBelongsToKey()
    {
        var kit = new Kit();
        kit.Api.Submit(RevisitFake.Credentials, Body, Idem);
        kit.Api.ForgetToken();
        kit.Api.Submit(RevisitFake.Credentials, Body, Idem + "b");
        Assert.Equal(2, kit.Server.TokenCalls.Count);

        kit.Server.ClientId = "hospital-4321-FAKEother";
        kit.Api.Submit(new RevisitCredentials("hospital-4321-FAKEother", RevisitFake.Secret, RevisitFake.Hospital), Body, Idem + "c");
        Assert.Equal(3, kit.Server.TokenCalls.Count);
    }

    [Fact(DisplayName = "AC-9712.1 자원 API가 401이면 토큰을 한 번 새로 받아 한 번만 다시 한다(같은 idempotency-key)")]
    public void ResourceUnauthorizedRefreshOnce()
    {
        var kit = new Kit();
        kit.Api.Submit(RevisitFake.Credentials, Body, Idem);
        kit.Server.Revoke();
        kit.Api.Submit(RevisitFake.Credentials, Body, Idem + "b");

        Assert.Equal(2, kit.Server.TokenCalls.Count);
        var posts = kit.Server.PostCalls;
        Assert.Equal(3, posts.Count);
        Assert.Equal(posts[1].Header("idempotency-key"), posts[2].Header("idempotency-key"));
        Assert.Equal("Bearer FAKE-TOKEN-2", posts[2].Header("Authorization"));
    }

    [Fact(DisplayName = "AC-9712.1 새 토큰으로 다시 해도 401이면 더 하지 않고 E-REVISIT-KEY")]
    public void ResourceUnauthorizedTwice()
    {
        var kit = new Kit();
        kit.Server.PostScript.Enqueue(FakeRevisitServer.Reply(401));
        kit.Server.PostScript.Enqueue(FakeRevisitServer.Reply(401));
        Assert.Equal("E-REVISIT-KEY", kit.Fail(() => kit.Api.Submit(RevisitFake.Credentials, Body, Idem)));
        Assert.Equal(2, kit.Server.TokenCalls.Count);
        Assert.Equal(2, kit.Server.PostCalls.Count);
        Assert.Empty(kit.Server.GetCalls);
    }

    // ── AC-9712.2 묶음 넣기 · 상태 ───────────────────────────────

    [Fact(DisplayName = "AC-9712.2 묶음: POST …/hospitals/{병원}/chart-sync/jobs, 머리 Authorization·idempotency-key·Content-Type application/json, 몸통 그대로")]
    public void SubmitShape()
    {
        var kit = new Kit();
        var counts = kit.Api.Submit(RevisitFake.Credentials, Body, Idem);

        var post = Assert.Single(kit.Server.PostCalls);
        Assert.Equal("https://api.re-visit.kr/v1/open-api/hospitals/4321/chart-sync/jobs", post.Url);
        Assert.Equal(Idem, post.Header("idempotency-key"));
        Assert.Equal("application/json", post.Header("Content-Type"));
        Assert.Equal(Body, post.Body);
        var get = Assert.Single(kit.Server.GetCalls);
        Assert.Equal("https://api.re-visit.kr/v1/open-api/hospitals/4321/chart-sync/jobs/job-1", get.Url);
        Assert.Null(get.Body);
        Assert.Null(get.Header("idempotency-key"));
        Assert.Equal(1, counts.Created);
        Assert.Equal(0, counts.Updated);
    }

    [Fact(DisplayName = "AC-9712.2 답의 jobIds가 여럿이면 모두 GET으로 보고 숫자를 더한다")]
    public void ManyJobIds()
    {
        var kit = new Kit();
        kit.Server.JobIds = new[] { "job-a", "job-b" };
        kit.Server.Counts = n => "\"createdCount\":2,\"updatedCount\":1,\"duplicateCount\":1,\"invalidCount\":1,\"skippedCount\":0";
        var counts = kit.Api.Submit(RevisitFake.Credentials, Body, Idem);

        Assert.Equal(new[] { "job-a", "job-b" }, kit.Server.GetCalls.Select(c => c.Url.Split('/').Last()).OrderBy(x => x).ToArray());
        Assert.Equal(4, counts.Created);
        Assert.Equal(2, counts.Updated);
        Assert.Equal(2, counts.Duplicate);
        Assert.Equal(2, counts.Invalid);
        Assert.Equal(0, counts.Skipped);
    }

    [Fact(DisplayName = "AC-9712.2 상태는 처음 10초 동안 2초 간격, 그 뒤 5초 간격으로 본다")]
    public void PollIntervals()
    {
        var kit = new Kit();
        kit.Server.PollsUntilDone = 7;
        kit.Api.Submit(RevisitFake.Credentials, Body, Idem);

        var posted = kit.Server.PostCalls.Single().At;
        var seconds = kit.Server.GetCalls.Select(c => (int)(c.At - posted).TotalSeconds).ToArray();
        Assert.Equal(new[] { 2, 4, 6, 8, 10, 15, 20 }, seconds);
    }

    [Theory(DisplayName = "AC-9712.2 상태 waiting·active·delayed·paused는 계속 보고 completed에서 끝난다")]
    [InlineData("waiting")]
    [InlineData("active")]
    [InlineData("delayed")]
    [InlineData("paused")]
    public void PendingStatesKeepPolling(string state)
    {
        var kit = new Kit();
        kit.Server.GetScript.Enqueue(FakeRevisitServer.Reply(200, "{\"code\":200,\"message\":\"\",\"data\":{\"jobId\":\"job-1\",\"status\":\"" + state + "\"}}"));
        var counts = kit.Api.Submit(RevisitFake.Credentials, Body, Idem);
        Assert.Equal(2, kit.Server.GetCalls.Count);
        Assert.Equal(1, counts.Created);
    }

    // ── AC-9712.3 다시 하기 · 시간 ───────────────────────────────

    [Fact(DisplayName = "AC-9712.3 5분 안에 끝나지 않으면 E-REVISIT-TIMEOUT(마지막 상태 GET은 5분째, 그 뒤로 더 묻지 않음)")]
    public void PollTimeout()
    {
        var kit = new Kit();
        kit.Server.PollsUntilDone = int.MaxValue;
        Assert.Equal("E-REVISIT-TIMEOUT", kit.Fail(() => kit.Api.Submit(RevisitFake.Credentials, Body, Idem)));

        var posted = kit.Server.PostCalls.Single().At;
        var last = kit.Server.GetCalls.Last().At - posted;
        Assert.Equal(TimeSpan.FromMinutes(5), last);
        Assert.Equal(63, kit.Server.GetCalls.Count);
    }

    [Theory(DisplayName = "AC-9712.3 429·5xx·연결 끊김은 2·4·8초 기다려 3번까지 다시 하고, 그래도 안 되면 429 E-REVISIT-BUSY · 나머지 E-REVISIT-NET")]
    [InlineData(429, "E-REVISIT-BUSY")]
    [InlineData(503, "E-REVISIT-NET")]
    [InlineData(500, "E-REVISIT-NET")]
    [InlineData(502, "E-REVISIT-NET")]
    [InlineData(-1, "E-REVISIT-NET")]
    public void TransientRetriedThreeTimes(int status, string code)
    {
        var kit = new Kit();
        for (var i = 0; i < 4; i++) kit.Server.PostScript.Enqueue(status == -1 ? FakeRevisitServer.Cut : FakeRevisitServer.Reply(status));
        Assert.Equal(code, kit.Fail(() => kit.Api.Submit(RevisitFake.Credentials, Body, Idem)));
        Assert.Equal(4, kit.Server.PostCalls.Count);
        Assert.Equal(new[] { 2, 4, 8 }, kit.Delay.Waits.Select(w => (int)w.TotalSeconds).ToArray());
        Assert.Empty(kit.Server.GetCalls);
    }

    [Fact(DisplayName = "AC-9712.3 토큰 받기도 같은 다시 하기(503 두 번 뒤 됨), 다시 할 때는 같은 idempotency-key")]
    public void RetryThenSuccessSameKey()
    {
        var kit = new Kit();
        kit.Server.TokenScript.Enqueue(FakeRevisitServer.Reply(503));
        kit.Server.PostScript.Enqueue(FakeRevisitServer.Cut);
        kit.Server.PostScript.Enqueue(FakeRevisitServer.Reply(502));
        var counts = kit.Api.Submit(RevisitFake.Credentials, Body, Idem);

        Assert.Equal(1, counts.Created);
        Assert.Equal(2, kit.Server.TokenCalls.Count);
        Assert.Equal(3, kit.Server.PostCalls.Count);
        Assert.All(kit.Server.PostCalls, c => Assert.Equal(Idem, c.Header("idempotency-key")));
    }

    [Fact(DisplayName = "AC-9712.3 Retry-After(초)가 있으면 그만큼 기다리고, 120초를 넘으면 120초만")]
    public void RetryAfterHonouredAndCapped()
    {
        var kit = new Kit();
        kit.Server.PostScript.Enqueue(FakeRevisitServer.Reply(429, "{}", "5"));
        kit.Server.PostScript.Enqueue(FakeRevisitServer.Reply(503, "{}", "300"));
        kit.Server.PostScript.Enqueue(FakeRevisitServer.Reply(429, "{}", "soon"));
        kit.Api.Submit(RevisitFake.Credentials, Body, Idem);

        Assert.Equal(new[] { 5, 120, 8 }, kit.Delay.Waits.Take(3).Select(w => (int)w.TotalSeconds).ToArray());
    }

    // ── AC-9712.4 번호 정하기 ───────────────────────────────────

    [Theory(DisplayName = "AC-9712.4 토큰 답 번호: 401 E-REVISIT-KEY · 403 E-REVISIT-IP · 400·404·302 E-REVISIT-FAILED (다시 하지 않음)")]
    [InlineData(401, "E-REVISIT-KEY")]
    [InlineData(403, "E-REVISIT-IP")]
    [InlineData(400, "E-REVISIT-FAILED")]
    [InlineData(404, "E-REVISIT-FAILED")]
    [InlineData(302, "E-REVISIT-FAILED")]
    public void TokenErrors(int status, string code)
    {
        var kit = new Kit();
        kit.Server.TokenScript.Enqueue(FakeRevisitServer.Reply(status, FakeRevisitServer.Problem(status, "x")));
        Assert.Equal(code, kit.Fail(() => kit.Api.Submit(RevisitFake.Credentials, Body, Idem)));
        Assert.Single(kit.Server.TokenCalls);
        Assert.Empty(kit.Server.PostCalls);
        Assert.Empty(kit.Delay.Waits);
    }

    [Theory(DisplayName = "AC-9712.4 토큰을 받은 뒤 자원 403·404 E-REVISIT-HOSPITAL · 400·409·413·302 E-REVISIT-FAILED")]
    [InlineData(403, "E-REVISIT-HOSPITAL")]
    [InlineData(404, "E-REVISIT-HOSPITAL")]
    [InlineData(400, "E-REVISIT-FAILED")]
    [InlineData(409, "E-REVISIT-FAILED")]
    [InlineData(413, "E-REVISIT-FAILED")]
    [InlineData(302, "E-REVISIT-FAILED")]
    public void ResourceErrors(int status, string code)
    {
        var kit = new Kit();
        kit.Server.PostScript.Enqueue(FakeRevisitServer.Reply(status, FakeRevisitServer.Problem(status, "x")));
        Assert.Equal(code, kit.Fail(() => kit.Api.Submit(RevisitFake.Credentials, Body, Idem)));
        Assert.Single(kit.Server.PostCalls);
        Assert.Empty(kit.Server.GetCalls);
    }

    [Theory(DisplayName = "AC-9712.4 상태 GET 403·404는 E-REVISIT-HOSPITAL, 묶음 failed·모르는 상태는 E-REVISIT-FAILED")]
    [InlineData(403, null, "E-REVISIT-HOSPITAL")]
    [InlineData(404, null, "E-REVISIT-HOSPITAL")]
    [InlineData(200, "failed", "E-REVISIT-FAILED")]
    [InlineData(200, "stuck", "E-REVISIT-FAILED")]
    public void StatusErrors(int status, string? state, string code)
    {
        var kit = new Kit();
        kit.Server.GetScript.Enqueue(FakeRevisitServer.Reply(status, state == null ? FakeRevisitServer.Problem(status, "x")
            : "{\"code\":200,\"message\":\"\",\"data\":{\"jobId\":\"job-1\",\"status\":\"" + state + "\",\"error\":\"가짜 실패 글\"}}"));
        Assert.Equal(code, kit.Fail(() => kit.Api.Submit(RevisitFake.Credentials, Body, Idem)));
    }

    [Theory(DisplayName = "AC-9712.4 모르는 답(JSON 아님·data 없음·accessToken 없음·jobId 없음·숫자 아님)은 E-REVISIT-FAILED이고 도우미가 죽지 않는다")]
    [InlineData("token", "<html>로그인</html>")]
    [InlineData("token", "{\"code\":200,\"message\":\"\"}")]
    [InlineData("token", "{\"code\":200,\"data\":{\"accessToken\":null}}")]
    [InlineData("token", "{\"code\":200,\"data\":{\"accessToken\":\"two words\"}}")]
    [InlineData("token", "[1,2,3]")]
    [InlineData("post", "{\"code\":200,\"data\":{\"jobId\":null,\"jobIds\":[]}}")]
    [InlineData("post", "{\"code\":200,\"data\":{\"jobId\":12,\"jobIds\":[]}}")]
    [InlineData("post", "")]
    [InlineData("get", "{\"code\":200,\"data\":{\"status\":\"completed\",\"createdCount\":\"many\"}}")]
    [InlineData("get", "{\"code\":200,\"data\":{\"status\":\"completed\",\"createdCount\":-1}}")]
    [InlineData("get", "{\"code\":200,\"data\":{\"status\":\"completed\",\"createdCount\":1e400}}")]
    [InlineData("get", "{\"code\":200,\"data\":{\"status\":7}}")]
    [InlineData("get", "{\"code\":200,\"data\":\"completed\"}")]
    public void UnknownAnswers(string where, string body)
    {
        var kit = new Kit();
        var reply = FakeRevisitServer.Reply(200, body);
        if (where == "token") kit.Server.TokenScript.Enqueue(reply);
        else if (where == "post") kit.Server.PostScript.Enqueue(reply);
        else kit.Server.GetScript.Enqueue(reply);
        var e = Assert.Throws<RevisitException>(() => kit.Api.Submit(RevisitFake.Credentials, Body, Idem));
        Assert.Equal("E-REVISIT-FAILED", e.Code);
        Assert.Equal("E-REVISIT-FAILED", e.Message);
        Assert.IsAssignableFrom<HelperException>(e);
    }

    [Fact(DisplayName = "AC-9712.4 연결 시험(Ping): 토큰을 늘 새로 받고 없는 job ssk-ping-0 GET이 200·404면 됨, 403이면 E-REVISIT-HOSPITAL, 환자를 보내지 않음")]
    public void PingOutcomes()
    {
        var kit = new Kit();
        Assert.Equal(kit.Clock.Now, kit.Api.Ping(RevisitFake.Credentials));
        kit.Server.PingStatus = 200;
        kit.Api.Ping(RevisitFake.Credentials);
        kit.Server.PingStatus = 403;
        Assert.Equal("E-REVISIT-HOSPITAL", kit.Fail(() => kit.Api.Ping(RevisitFake.Credentials)));

        Assert.Equal(3, kit.Server.TokenCalls.Count);
        Assert.Empty(kit.Server.PostCalls);
        Assert.All(kit.Server.GetCalls, c => Assert.Equal("https://api.re-visit.kr/v1/open-api/hospitals/4321/chart-sync/jobs/ssk-ping-0", c.Url));
        kit.Server.TokenScript.Enqueue(FakeRevisitServer.Reply(401));
        Assert.Equal("E-REVISIT-KEY", kit.Fail(() => kit.Api.Ping(RevisitFake.Credentials)));
        kit.Server.TokenScript.Enqueue(FakeRevisitServer.Reply(403));
        Assert.Equal("E-REVISIT-IP", kit.Fail(() => kit.Api.Ping(RevisitFake.Credentials)));
    }

    [Theory(DisplayName = "AC-9712.4 열쇠 글자에 줄바꿈·빈칸·제어 글자가 있으면 보내지 않고 E-REVISIT-KEY")]
    [InlineData("hospital-4321-FAKE\r\nX-Evil: 1", RevisitFake.Secret)]
    [InlineData(RevisitFake.ClientId, "FAKE secret")]
    [InlineData(RevisitFake.ClientId, "")]
    public void BadKeyTextNotSent(string clientId, string secret)
    {
        var kit = new Kit();
        Assert.Equal("E-REVISIT-KEY", kit.Fail(() => kit.Api.Ping(new RevisitCredentials(clientId, secret, RevisitFake.Hospital))));
        Assert.Empty(kit.Server.Calls);
    }

    // ── AC-9712.5 바깥 연결은 api.re-visit.kr만 ───────────────────

    [Theory(DisplayName = "AC-9712.5 RevisitUrls.IsAllowed: https://api.re-visit.kr(기본 포트)의 정한 경로만")]
    [InlineData("https://api.re-visit.kr/v1/open-api/auth/token", true)]
    [InlineData("https://api.re-visit.kr/v1/open-api/hospitals/4321/chart-sync/jobs", true)]
    [InlineData("https://api.re-visit.kr/v1/open-api/hospitals/4321/chart-sync/jobs/job-1", true)]
    [InlineData("https://API.RE-VISIT.KR/v1/open-api/auth/token", true)]
    [InlineData("https://api.re-visit.kr:443/v1/open-api/auth/token", true)]
    [InlineData("http://api.re-visit.kr/v1/open-api/auth/token", false)]
    [InlineData("https://api.re-visit.kr:8443/v1/open-api/auth/token", false)]
    [InlineData("https://api.re-visit.kr.evil.test/v1/open-api/auth/token", false)]
    [InlineData("https://evil.test/v1/open-api/auth/token", false)]
    [InlineData("https://api.re-visit.kr@evil.test/v1/open-api/auth/token", false)]
    [InlineData("https://user:pw@api.re-visit.kr/v1/open-api/auth/token", false)]
    [InlineData("https://re-visit.kr/v1/open-api/auth/token", false)]
    [InlineData("https://api.re-visit.kr/v1/open-api/auth/token?x=1", false)]
    [InlineData("https://api.re-visit.kr/v1/open-api/auth/token#x", false)]
    [InlineData("https://api.re-visit.kr/v1/open-api/auth/token/revoke", false)]
    [InlineData("https://api.re-visit.kr/v1/open-api/hospitals/4321/patients", false)]
    [InlineData("https://api.re-visit.kr/v1/open-api/hospitals/0/chart-sync/jobs", false)]
    [InlineData("https://api.re-visit.kr/v1/open-api/hospitals/4321/chart-sync/jobs/../../patients", false)]
    [InlineData("https://api.re-visit.kr/v1/open-api/hospitals/4321/chart-sync/jobs/a%2Fb", false)]
    [InlineData(" https://api.re-visit.kr/v1/open-api/auth/token", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void AllowedUrls(string? url, bool allowed)
    {
        Assert.Equal(allowed, RevisitUrls.IsAllowed(url));
    }

    [Fact(DisplayName = "AC-9712.5 주소는 https://api.re-visit.kr에서만 만들고, 모든 부르기가 그 주소다")]
    public void BuiltUrls()
    {
        Assert.Equal("https://api.re-visit.kr", RevisitUrls.Base);
        Assert.Equal("https://api.re-visit.kr/v1/open-api/auth/token", RevisitUrls.Token);
        Assert.Equal("https://api.re-visit.kr/v1/open-api/hospitals/7/chart-sync/jobs", RevisitUrls.Jobs(7));
        Assert.Equal("https://api.re-visit.kr/v1/open-api/hospitals/7/chart-sync/jobs/ssk-ping-0", RevisitUrls.Ping(7));
        var kit = new Kit();
        kit.Api.Submit(RevisitFake.Credentials, Body, Idem);
        kit.Api.Ping(RevisitFake.Credentials);
        Assert.All(kit.Server.Calls, c => Assert.True(RevisitUrls.IsAllowed(c.Url), c.Url));
    }

    [Theory(DisplayName = "AC-9712.5 답의 jobId가 다른 주소로 가는 글자면 GET을 보내지 않고 E-REVISIT-FAILED")]
    [InlineData("../patients")]
    [InlineData("a/b")]
    [InlineData("x?y=1")]
    [InlineData("https://evil.test/x")]
    [InlineData("")]
    public void BadJobIdNotFollowed(string jobId)
    {
        var kit = new Kit();
        kit.Server.PostScript.Enqueue(FakeRevisitServer.Reply(200, "{\"code\":200,\"message\":\"\",\"data\":{\"jobId\":" + System.Text.Json.JsonSerializer.Serialize(jobId) + ",\"jobIds\":[]}}"));
        Assert.Equal("E-REVISIT-FAILED", kit.Fail(() => kit.Api.Submit(RevisitFake.Credentials, Body, Idem)));
        Assert.Empty(kit.Server.GetCalls);
    }

    [Fact(DisplayName = "AC-9712.5 병원 번호가 1 아래면 주소를 만들지 않고 아무것도 보내지 않는다")]
    public void BadHospitalNotSent()
    {
        var kit = new Kit();
        Assert.Throws<ArgumentOutOfRangeException>(() => new RevisitCredentials(RevisitFake.ClientId, RevisitFake.Secret, 0));
        Assert.Throws<ArgumentOutOfRangeException>(() => RevisitUrls.Jobs(-1));
        Assert.Empty(kit.Server.Calls);
    }
}
