using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using Precheck.Core.Kakao;
using Precheck.Core.Tests.Revisit;
using Xunit;

namespace Precheck.Core.Tests.Kakao;

/// <summary>솔라피 요청 — 정해 둔 주소 · 서명 머리 · 남은 돈(spec kakao-alimtalk AC-11313.2·11325.4, design.md 3-6·3-8). 가짜 통로만.</summary>
public class KakaoSolapiTests
{
    private static readonly SolapiCredentials Key = new SolapiCredentials(KakaoFake.ApiKey, KakaoFake.Secret);

    // ── 서명 ───────────────────────────────────────────────────

    [Fact(DisplayName = "AC-11313.2 서명은 HMAC-SHA256(date+salt, 비밀 열쇠) 소문자 16진: RFC 4231 시험 2번 값과 같다")]
    public void KnownSignature()
    {
        // RFC 4231 4.3: key "Jefe", data "what do ya want for nothing?"
        Assert.Equal("5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
            SolapiAuth.Signature("Jefe", "what do ya want ", "for nothing?"));
    }

    [Fact(DisplayName = "AC-11313.2 머리는 HMAC-SHA256 apiKey=…, date=…(UTC ISO), salt=…, signature=… 그대로(미리 셈한 값)")]
    public void KnownHeader()
    {
        var at = new DateTimeOffset(2026, 10, 30, 9, 0, 0, TimeSpan.FromHours(9));
        Assert.Equal("HMAC-SHA256 apiKey=FAKEKEYFAKEKEY01, date=2026-10-30T00:00:00Z, salt=0123456789abcdef0123456789abcdef, "
            + "signature=49fbb306b1b0d23e3f7d4f21fce42a1f5d3c1f0651f4dbd3ac75dad7e1057283",
            SolapiAuth.Header(Key, at, "0123456789abcdef0123456789abcdef"));
    }

    [Fact(DisplayName = "AC-11313.2 salt는 무작위 32자(16진)이고 부를 때마다 다르다")]
    public void Salt()
    {
        var salts = Enumerable.Range(0, 50).Select(_ => SolapiAuth.NewSalt()).ToList();
        Assert.All(salts, s => Assert.Matches("^[0-9a-f]{32}\\z", s));
        Assert.Equal(50, salts.Distinct().Count());
    }

    [Fact(DisplayName = "AC-11313.2 요청마다 새 salt·새 날짜로 서명하고 비밀 열쇠는 머리·주소·몸통에 없다")]
    public void EveryRequestSigned()
    {
        using var rig = new KakaoRig().Linked();
        rig.Solapi.ListScript.Enqueue(FakeSolapi.Message("3000"));
        rig.Send();
        rig.Run("{\"do\":\"ping\"}");
        Assert.Equal(4, rig.Solapi.Calls.Count);
        var salts = new HashSet<string>();
        foreach (var call in rig.Solapi.Calls)
        {
            var match = Regex.Match(call.Headers["Authorization"],
                "^HMAC-SHA256 apiKey=([^,]+), date=([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z), salt=([0-9a-f]{32}), signature=([0-9a-f]{64})\\z");
            Assert.True(match.Success, call.Headers["Authorization"]);
            Assert.Equal(KakaoFake.ApiKey, match.Groups[1].Value);
            Assert.Equal(SolapiAuth.Signature(KakaoFake.Secret, match.Groups[2].Value, match.Groups[3].Value), match.Groups[4].Value);
            Assert.True(salts.Add(match.Groups[3].Value));
            Assert.DoesNotContain(KakaoFake.Secret, string.Join("\n", call.Headers.Values) + call.Url + call.Body);
            Assert.True(SolapiUrls.IsAllowed(call.Method, call.Url));
            Assert.Equal(call.Method == "POST", call.Body != null);
        }
    }

    // ── 정해 둔 주소 ────────────────────────────────────────────

    [Theory(DisplayName = "AC-11313.2 방법과 주소가 정해 둔 셋(보내기 · 도착 보기 · 남은 돈)과 글자 그대로 같을 때만 보낸다")]
    [InlineData("POST", "https://api.solapi.com/messages/v4/send-many/detail", true)]
    [InlineData("GET", "https://api.solapi.com/messages/v4/list?groupId=G4V2026FAKE&limit=1", true)]
    [InlineData("GET", "https://api.solapi.com/cash/v1/balance", true)]
    [InlineData("POST", "https://api.solapi.com/cash/v1/balance", false)]
    [InlineData("GET", "https://api.solapi.com/messages/v4/send-many/detail", false)]
    [InlineData("DELETE", "https://api.solapi.com/messages/v4/list?groupId=G4V2026FAKE&limit=1", false)]
    [InlineData("post", "https://api.solapi.com/messages/v4/send-many/detail", false)]
    [InlineData("POST", "http://api.solapi.com/messages/v4/send-many/detail", false)]
    [InlineData("POST", "https://api.solapi.com:8443/messages/v4/send-many/detail", false)]
    [InlineData("POST", "https://api.solapi.com.example.test/messages/v4/send-many/detail", false)]
    [InlineData("POST", "https://user@api.solapi.com/messages/v4/send-many/detail", false)]
    [InlineData("POST", "https://api.solapi.com/messages/v4/send-many/detail/", false)]
    [InlineData("POST", "https://api.solapi.com/messages/v4/send-many/detail?x=1", false)]
    [InlineData("POST", "https://api.solapi.com/messages/v4/send-many/detail\n", false)]
    [InlineData("POST", "https://api.solapi.com/messages/v4/send", false)]
    [InlineData("POST", "https://api.solapi.com/messages/v4/groups", false)]
    [InlineData("GET", "https://api.solapi.com/messages/v4/list", false)]
    [InlineData("GET", "https://api.solapi.com/messages/v4/list?groupId=&limit=1", false)]
    [InlineData("GET", "https://api.solapi.com/messages/v4/list?groupId=G4V&limit=100", false)]
    [InlineData("GET", "https://api.solapi.com/messages/v4/list?groupId=G4V&to=01011112222&limit=1", false)]
    [InlineData("GET", "https://api.solapi.com/messages/v4/list?groupId=..%2Fx&limit=1", false)]
    [InlineData("GET", "https://api.solapi.com/kakao/v2/templates", false)]
    [InlineData("GET", null, false)]
    [InlineData(null, "https://api.solapi.com/cash/v1/balance", false)]
    public void OnlyThree(string? method, string? url, bool allowed)
    {
        Assert.Equal(allowed, SolapiUrls.IsAllowed(method, url));
    }

    [Theory(DisplayName = "AC-11325.4 채널 · 문구는 정해 둔 꼴의 GET 읽기만 된다: 문구 만들기 · 고치기 · 지우기 · 심사 넣기, 채널 잇기 · 지우기, 충전, 다른 물음은 막힌다")]
    [InlineData("GET", "https://api.solapi.com/kakao/v2/channels?limit=100", true)]
    [InlineData("GET", "https://api.solapi.com/kakao/v2/templates?limit=100", true)]
    [InlineData("GET", "https://api.solapi.com/kakao/v2/templates?limit=100&startKey=KA01TP_a-1", true)]
    [InlineData("GET", "https://api.solapi.com/kakao/v2/templates?templateId=KA01TP_a-1&limit=1", true)]
    [InlineData("POST", "https://api.solapi.com/kakao/v2/templates", false)]
    [InlineData("POST", "https://api.solapi.com/kakao/v2/templates?limit=100", false)]
    [InlineData("PUT", "https://api.solapi.com/kakao/v2/templates/KA01TP_a-1", false)]
    [InlineData("DELETE", "https://api.solapi.com/kakao/v2/templates/KA01TP_a-1", false)]
    [InlineData("DELETE", "https://api.solapi.com/kakao/v2/templates?templateId=KA01TP_a-1&limit=1", false)]
    [InlineData("PUT", "https://api.solapi.com/kakao/v2/templates/KA01TP_a-1/inspection", false)]
    [InlineData("POST", "https://api.solapi.com/kakao/v2/channels", false)]
    [InlineData("POST", "https://api.solapi.com/kakao/v2/channels/token", false)]
    [InlineData("DELETE", "https://api.solapi.com/kakao/v2/channels/KA01PF_a-1", false)]
    [InlineData("POST", "https://api.solapi.com/cash/v1/balance", false)]
    [InlineData("GET", "https://api.solapi.com/kakao/v2/channels", false)]
    [InlineData("GET", "https://api.solapi.com/kakao/v2/channels?limit=1000", false)]
    [InlineData("GET", "https://api.solapi.com/kakao/v2/channels?limit=100&startKey=KA01PF_a-1", false)]
    [InlineData("GET", "https://api.solapi.com/kakao/v2/channels/KA01PF_a-1", false)]
    [InlineData("GET", "https://api.solapi.com/kakao/v2/templates/sendable", false)]
    [InlineData("GET", "https://api.solapi.com/kakao/v2/templates?limit=100&startKey=", false)]
    [InlineData("GET", "https://api.solapi.com/kakao/v2/templates?limit=100&startKey=a&isHidden=true", false)]
    [InlineData("GET", "https://api.solapi.com/kakao/v2/templates?limit=100&startKey=a\n", false)]
    [InlineData("GET", "https://api.solapi.com/kakao/v2/templates?templateId=&limit=1", false)]
    [InlineData("GET", "https://api.solapi.com/kakao/v2/templates?templateId=a%2F..&limit=1", false)]
    [InlineData("GET", "https://api.solapi.com/kakao/v2/templates?templateId=a&x=1&limit=1", false)]
    [InlineData("GET", "https://api.solapi.com/kakao/v2/templates?templateId=12345678901234567890123456789012345678901234567890123456789012345&limit=1", false)]
    [InlineData("GET", "http://api.solapi.com/kakao/v2/templates?limit=100", false)]
    [InlineData("GET", "https://api.solapi.com.example.test/kakao/v2/templates?limit=100", false)]
    [InlineData("GET", "https://api.solapi.com/kakao/v1/templates?limit=100", false)]
    [InlineData("GET", "https://api.solapi.com/kakao/v2/brand-templates?limit=100", false)]
    public void TalkAddresses(string method, string url, bool allowed)
    {
        Assert.Equal(allowed, SolapiUrls.IsAllowed(method, url));
    }

    [Fact(DisplayName = "AC-11313.2 한 요청은 30초까지이고, 열쇠 글자에 줄바꿈·빈칸·쉼표가 있으면 머리에 끼워 넣지 않고 E-KAKAO-KEY")]
    public void HeaderInjection()
    {
        Assert.Equal(TimeSpan.FromSeconds(30), SolapiApi.RequestTimeout);
        foreach (var (apiKey, secret) in new[] { ("FAKE\r\nX: 1", "FAKEsecret"), ("FAKE, date=1", "FAKEsecret"), ("", "FAKEsecret"), ("FAKEKEY", "한글"), ("FAKEKEY", "") })
        {
            var solapi = new FakeSolapi();
            var clock = new FakeRevisitClock();
            var api = new SolapiApi(solapi, clock, new FakeRevisitDelay(clock));
            Assert.Equal("E-KAKAO-KEY", Assert.Throws<KakaoException>(() => api.Balance(new SolapiCredentials(apiKey, secret))).Code);
            Assert.Empty(solapi.Calls);
        }
    }

    // ── 남은 돈 · 끊김 ──────────────────────────────────────────

    [Fact(DisplayName = "AC-11313.2 ping은 남은 돈을 읽기만 해 {ok, code}를 준다(열쇠 없음·거절·끊김은 번호, 남은 돈은 답에 없음)")]
    public void Ping()
    {
        using var rig = new KakaoRig();
        (bool, string?) Ask()
        {
            var reply = rig.Run("{\"do\":\"ping\"}");
            Assert.Equal(new[] { "v", "kind", "do", "ok", "code" }, Protocol.Json.Keys(reply));
            return (reply.GetProperty("ok").GetBoolean(), reply.GetProperty("code").GetString());
        }

        Assert.Equal((false, "E-KAKAO-NOKEY"), Ask());
        Assert.Empty(rig.Solapi.Calls);
        rig.Linked();
        Assert.Equal((true, (string?)null), Ask());
        var call = Assert.Single(rig.Solapi.Calls);
        Assert.Equal(("GET", "https://api.solapi.com/cash/v1/balance"), (call.Method, call.Url));

        rig.Solapi.BalanceScript.Enqueue(FakeSolapi.Error(403, "InvalidAPIKey"));
        Assert.Equal((false, "E-KAKAO-KEY"), Ask());
        rig.Solapi.BalanceScript.Enqueue(FakeSolapi.Cut);
        Assert.Equal((false, "E-KAKAO-NET"), Ask());
        foreach (var body in new[] { null, "", "x", "[]", "{}", "{\"balance\":\"24000\"}" })
        {
            rig.Solapi.BalanceScript.Enqueue(FakeSolapi.Reply(200, body));
            Assert.Equal((false, "E-KAKAO-FAILED"), Ask());
        }
        Assert.DoesNotContain("24000", rig.Everything.ToString());
        Assert.False(rig.BitTouched);
    }

    [Fact(DisplayName = "AC-11313.2 통로가 던지는 끊김(IOException·TimeoutException·WebException)은 모두 E-KAKAO-NET 하나다")]
    public void TransportFailures()
    {
        foreach (var thrown in new Exception[] { new IOException("가짜 " + KakaoFake.ApiKey), new TimeoutException(), new System.Net.WebException("가짜") })
        {
            var clock = new FakeRevisitClock();
            var api = new SolapiApi(new Throwing(thrown), clock, new FakeRevisitDelay(clock));
            var e = Assert.Throws<KakaoException>(() => api.Balance(Key));
            Assert.Equal("E-KAKAO-NET", e.Code);
            Assert.DoesNotContain(KakaoFake.ApiKey, e.ToString());
        }
    }

    private sealed class Throwing : ISolapiTransport
    {
        private readonly Exception thrown;

        public Throwing(Exception thrown) { this.thrown = thrown; }

        public SolapiHttpReply Send(SolapiHttpRequest request) => throw thrown;
    }
}
