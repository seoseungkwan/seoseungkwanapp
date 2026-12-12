using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Precheck.Core.Kakao;
using Precheck.Core.Revisit;
using Precheck.Windows;
using Xunit;

namespace Precheck.Windows.Tests.Kakao;

/// <summary>
/// 솔라피 진짜 HTTP(spec kakao-alimtalk TASK-9, AC-11313.2): HttpWebRequest · TLS 1.2 · 넘겨주기 안 따라감 · 30초 · SolapiUrls 밖 주소 안 보냄 ·
/// 문자 보내기를 저절로 두 번 하지 않음. 진짜 솔라피에는 붙지 않는다 — 이 PC 안 127.0.0.1의 작은 가짜 서버(TcpListener)만 쓴다.
/// 열쇠·번호·묶음 번호는 지어낸 것이다.
/// </summary>
public class KakaoTransportTests
{
    private const string ApiKey = "FAKEKEYFAKEKEY01";
    private const string Secret = "FAKEsecretFAKEsecretFAKEsecret01";
    private const string Sender = "0510001105";
    private const string TestNumber = "01090001234";
    private const string Group = "G4V20261030090000FAKEFAKEFAKEFAK";

    private static readonly string[] Hidden = { ApiKey, Secret, Sender, TestNumber, "127.0.0.1", "api.solapi" };

    // ── 가짜 서버 ─────────────────────────────────────────────

    /// <summary>
    /// 받은 요청마다 serve(몇 번째 요청인지, 통로)를 부르는 가짜 서버. 받은 요청 글(머리 + 몸통)을 모아 둔다.
    /// keepOpen(몇 번째)이 참이면 답한 뒤 연결을 끊지 않고 같은 연결에서 다음 요청을 기다린다.
    /// </summary>
    private sealed class FakeServer : IDisposable
    {
        private readonly TcpListener listener = new TcpListener(IPAddress.Loopback, 0);
        private readonly Task serving;
        private readonly object gate = new object();
        private readonly List<string> received = new List<string>();
        private int accepted;

        public FakeServer(params string[] responses) : this((index, stream) => Write(stream, responses[Math.Min(index, responses.Length - 1)])) { }

        public FakeServer(Action<int, NetworkStream> serve, Func<int, bool>? keepOpen = null)
        {
            listener.Start();
            serving = Task.Run(() =>
            {
                while (true)
                {
                    TcpClient client;
                    try
                    {
                        client = listener.AcceptTcpClient();
                    }
                    catch (Exception e) when (e is SocketException || e is ObjectDisposedException || e is InvalidOperationException)
                    {
                        return;
                    }
                    Interlocked.Increment(ref accepted);
                    using (client)
                    using (var stream = client.GetStream())
                    {
                        try
                        {
                            while (true)
                            {
                                var text = ReadRequest(stream);
                                if (text.Length == 0) break;
                                int index;
                                lock (gate)
                                {
                                    received.Add(text);
                                    index = received.Count - 1;
                                }
                                serve(index, stream);
                                if (keepOpen == null || !keepOpen(index)) break;
                            }
                        }
                        catch (IOException)
                        {
                            // 받는 쪽이 시간이 지나 끊었다
                        }
                    }
                }
            });
        }

        public int Port => ((IPEndPoint)listener.LocalEndpoint).Port;

        public int Accepted => Volatile.Read(ref accepted);

        public List<string> Received
        {
            get
            {
                lock (gate) return received.ToList();
            }
        }

        /// <summary>솔라피 주소를 이 서버로 돌린다(경로·물음표 뒤는 그대로).</summary>
        public string Route(string url) => url.Replace(SolapiUrls.Base, "http://127.0.0.1:" + Port);

        public static void Write(NetworkStream stream, string text)
        {
            var bytes = Encoding.UTF8.GetBytes(text);
            stream.Write(bytes, 0, bytes.Length);
        }

        private static string ReadRequest(NetworkStream stream)
        {
            var head = new List<byte>();
            while (!(head.Count >= 4 && head[head.Count - 4] == '\r' && head[head.Count - 3] == '\n' && head[head.Count - 2] == '\r' && head[head.Count - 1] == '\n'))
            {
                var b = stream.ReadByte();
                if (b < 0) break;
                head.Add((byte)b);
            }
            var text = Encoding.ASCII.GetString(head.ToArray());
            var length = text.Split('\n').Select(l => l.Trim()).Where(l => l.StartsWith("Content-Length:", StringComparison.OrdinalIgnoreCase))
                .Select(l => int.Parse(l.Substring("Content-Length:".Length).Trim(), CultureInfo.InvariantCulture)).FirstOrDefault();
            var body = new byte[length];
            var read = 0;
            while (read < length)
            {
                var n = stream.Read(body, read, length - read);
                if (n <= 0) break;
                read += n;
            }
            return text + Encoding.UTF8.GetString(body, 0, read);
        }

        public void Dispose()
        {
            listener.Stop();
            try
            {
                serving.Wait(TimeSpan.FromSeconds(5));
            }
            catch (AggregateException)
            {
                // 멈춘 서버
            }
        }
    }

    private static string Head(int status, string reason, int length, params string[] headers) =>
        "HTTP/1.1 " + status + " " + reason + "\r\n" + string.Concat(headers.Select(h => h + "\r\n"))
        + "Content-Type: application/json; charset=utf-8\r\nContent-Length: " + length + "\r\nConnection: close\r\n\r\n";

    private static string Response(int status, string reason, string body = "", params string[] headers) =>
        Head(status, reason, Encoding.UTF8.GetByteCount(body), headers) + body;

    private static SolapiHttpTransport Transport(FakeServer server, TimeSpan? limit = null) =>
        new SolapiHttpTransport(server.Route, limit ?? TimeSpan.FromSeconds(10));

    private static readonly DateTimeOffset Now = new DateTimeOffset(2026, 10, 30, 14, 21, 0, TimeSpan.FromHours(9));

    private static Dictionary<string, string> Signed(bool json = false)
    {
        var headers = new Dictionary<string, string> { ["Authorization"] = SolapiAuth.Header(new SolapiCredentials(ApiKey, Secret), Now, new string('a', 32)) };
        if (json) headers["Content-Type"] = "application/json; charset=utf-8";
        return headers;
    }

    private const string Message = "{\"messages\":[{\"to\":\"01090001234\",\"from\":\"0510001105\",\"text\":\"가상의원 예약은 내일 10:00예요.\",\"type\":\"SMS\"}],\"allowDuplicates\":false}";

    private static SolapiHttpRequest SendRequest() => new SolapiHttpRequest("POST", SolapiUrls.Send, Signed(json: true), Message);

    private static SolapiHttpRequest BalanceRequest() => new SolapiHttpRequest("GET", SolapiUrls.Balance, Signed(), null);

    private static string Header(string request, string name) =>
        request.Split('\n').Select(l => l.TrimEnd('\r')).Where(l => l.StartsWith(name + ":", StringComparison.OrdinalIgnoreCase))
            .Select(l => l.Substring(name.Length + 1).Trim()).FirstOrDefault() ?? "";

    private static string Body(string request) => request.Substring(request.IndexOf("\r\n\r\n", StringComparison.Ordinal) + 4);

    private static void OnlyCode(KakaoException e, string code)
    {
        Assert.Equal(code, e.Code);
        Assert.Null(e.InnerException);
        foreach (var secret in Hidden) Assert.DoesNotContain(secret, e.ToString(), StringComparison.OrdinalIgnoreCase);
    }

    // ── AC-11313.2 ────────────────────────────────────────────

    [Fact(DisplayName = "AC-11313.2 SolapiHttpTransport: 문자 보내기 POST는 경로 · HMAC 머리 · Content-Type · UTF-8 몸통(한글 그대로)이 Core가 준 그대로 한 번 나가고, 200 답 글을 UTF-8로 읽는다")]
    public void SendPost()
    {
        const string Answer = "{\"groupInfo\":{\"groupId\":\"G4V\"},\"말\":\"가상 답\"}";
        using var server = new FakeServer(Response(200, "OK", Answer));

        var reply = Transport(server).Send(SendRequest());

        Assert.Equal(200, reply.Status);
        Assert.Equal(Answer, reply.Body);
        var request = Assert.Single(server.Received);
        Assert.StartsWith("POST /messages/v4/send-many/detail HTTP/1.1", request, StringComparison.Ordinal);
        Assert.Equal(Signed()["Authorization"], Header(request, "Authorization"));
        Assert.StartsWith("HMAC-SHA256 apiKey=" + ApiKey + ", date=", Header(request, "Authorization"), StringComparison.Ordinal);
        Assert.Equal("application/json; charset=utf-8", Header(request, "Content-Type"));
        Assert.Equal(Encoding.UTF8.GetByteCount(Message).ToString(CultureInfo.InvariantCulture), Header(request, "Content-Length"));
        Assert.Equal(Message, Body(request));
        Assert.Equal("", Header(request, "Expect"));
        Assert.DoesNotContain(Secret, request, StringComparison.Ordinal);
    }

    [Fact(DisplayName = "AC-11313.2 SolapiHttpTransport: 남은 돈 GET · 도착 보기 GET(groupId · limit=1)은 경로 그대로 몸통 없이 나간다")]
    public void BalanceAndList()
    {
        using var server = new FakeServer(Response(200, "OK", "{\"balance\":24000}"), Response(200, "OK", "{\"messageList\":{}}"));
        var transport = Transport(server);

        Assert.Equal("{\"balance\":24000}", transport.Send(BalanceRequest()).Body);
        Assert.Equal(200, transport.Send(new SolapiHttpRequest("GET", SolapiUrls.List(Group), Signed(), null)).Status);

        Assert.StartsWith("GET /cash/v1/balance HTTP/1.1", server.Received[0], StringComparison.Ordinal);
        Assert.StartsWith("GET /messages/v4/list?groupId=" + Group + "&limit=1 HTTP/1.1", server.Received[1], StringComparison.Ordinal);
        Assert.All(server.Received, request => Assert.Equal("", Body(request)));
        Assert.All(server.Received, request => Assert.Equal(Signed()["Authorization"], Header(request, "Authorization")));
    }

    [Fact(DisplayName = "AC-11325.4 SolapiHttpTransport: 채널 · 문구 읽기 GET은 정해 둔 꼴 그대로 몸통 없이 나가고 답 글을 UTF-8로 읽는다")]
    public void TalkReads()
    {
        using var server = new FakeServer(Response(200, "OK", "{\"channelList\":[],\"말\":\"가상 답\"}"));
        var transport = Transport(server);
        foreach (var query in new[] { "channels?limit=100", "templates?limit=100", "templates?limit=100&startKey=KA01TP_a-1", "templates?templateId=KA01TP_a-1&limit=1" })
        {
            Assert.Contains("가상 답", transport.Send(new SolapiHttpRequest("GET", SolapiUrls.Base + "/kakao/v2/" + query, Signed(), null)).Body);
            Assert.StartsWith("GET /kakao/v2/" + query + " HTTP/1.1", server.Received.Last(), StringComparison.Ordinal);
            Assert.Equal("", Body(server.Received.Last()));
        }
    }

    [Fact(DisplayName = "AC-11313.2 SolapiHttpTransport: 넘겨주기(302)는 따라가지 않고 번호 그대로 돌려준다(Location 주소에 붙지 않음)")]
    public void DoesNotFollowRedirect()
    {
        using var elsewhere = new FakeServer(Response(200, "OK", "{}"));
        using var server = new FakeServer(Response(302, "Found", "", "Location: http://127.0.0.1:" + elsewhere.Port + "/cash/v1/balance"));

        Assert.Equal(302, Transport(server).Send(BalanceRequest()).Status);
        Assert.Equal(302, Transport(server).Send(SendRequest()).Status);

        Assert.Equal(2, server.Received.Count);
        Thread.Sleep(200);
        Assert.Equal(0, elsewhere.Accepted);
    }

    [Theory(DisplayName = "AC-11313.2 SolapiHttpTransport: 4xx·5xx는 던지지 않고 번호와 글 그대로(오류 번호 고르기는 Core SolapiApi)")]
    [InlineData(400, "Bad Request")]
    [InlineData(401, "Unauthorized")]
    [InlineData(403, "Forbidden")]
    [InlineData(429, "Too Many Requests")]
    [InlineData(500, "Internal Server Error")]
    [InlineData(503, "Service Unavailable")]
    public void ErrorStatusIsReturned(int status, string reason)
    {
        using var server = new FakeServer(Response(status, reason, "{\"errorCode\":\"InvalidAPIKey\"}"));

        var reply = Transport(server).Send(SendRequest());

        Assert.Equal(status, reply.Status);
        Assert.Equal("{\"errorCode\":\"InvalidAPIKey\"}", reply.Body);
        Assert.Single(server.Received);
    }

    public static IEnumerable<object[]> Blocked() => new[]
    {
        new object[] { "GET", "http://api.solapi.com/cash/v1/balance" },
        new object[] { "GET", "https://api.solapi.com.evil.example/cash/v1/balance" },
        new object[] { "GET", "https://evil.example/cash/v1/balance" },
        new object[] { "GET", "https://api.solapi.com:8443/cash/v1/balance" },
        new object[] { "GET", "https://user@api.solapi.com/cash/v1/balance" },
        new object[] { "POST", "https://api.solapi.com/cash/v1/balance" },
        new object[] { "GET", "https://api.solapi.com/messages/v4/send-many/detail" },
        new object[] { "PUT", "https://api.solapi.com/messages/v4/send-many/detail" },
        new object[] { "POST", "https://api.solapi.com/messages/v4/send-many/detail?x=1" },
        new object[] { "POST", "https://api.solapi.com/kakao/v2/templates" },
        new object[] { "DELETE", "https://api.solapi.com/kakao/v2/templates?templateId=KA01TP1&limit=1" },
        new object[] { "POST", "https://api.solapi.com/kakao/v2/channels" },
        new object[] { "GET", "https://api.solapi.com/kakao/v2/channels" },
        new object[] { "GET", "https://api.solapi.com/kakao/v2/templates?templateId=../x&limit=1" },
        new object[] { "GET", "https://api.solapi.com/messages/v4/list" },
        new object[] { "GET", "https://api.solapi.com/messages/v4/list?groupId=../../x&limit=1" },
        new object[] { "GET", "http://127.0.0.1/cash/v1/balance" },
    };

    [Theory(DisplayName = "AC-11313.2 SolapiHttpTransport: 정해 둔 (방법, 주소) 밖(http·다른 host·포트·사용자 정보·다른 경로·바꾼 방법·물음표)은 연결하지 않고 E-KAKAO-FAILED")]
    [MemberData(nameof(Blocked))]
    public void RefusesOtherAddresses(string method, string url)
    {
        using var server = new FakeServer(Response(200, "OK", "{}"));
        // 막지 않으면 모든 주소가 가짜 서버로 간다: 막혔다면 서버는 아무 연결도 받지 않는다
        var transport = new SolapiHttpTransport(_ => "http://127.0.0.1:" + server.Port + "/cash/v1/balance", TimeSpan.FromSeconds(5));

        OnlyCode(Assert.Throws<KakaoException>(() => transport.Send(new SolapiHttpRequest(method, url, Signed(), null))), KakaoErrors.Failed);

        Thread.Sleep(100);
        Assert.Equal(0, server.Accepted);
    }

    [Fact(DisplayName = "AC-11313.2 SolapiHttpTransport: 머리 값에 줄바꿈이 있으면 보내지 않고 E-KAKAO-FAILED(값은 예외 글에 없음)")]
    public void RefusesBrokenHeader()
    {
        using var server = new FakeServer(Response(200, "OK", "{}"));
        var headers = new Dictionary<string, string> { ["Authorization"] = "HMAC-SHA256 apiKey=" + ApiKey + "\r\nX-Other: 1" };

        OnlyCode(Assert.Throws<KakaoException>(() => Transport(server).Send(new SolapiHttpRequest("GET", SolapiUrls.Balance, headers, null))), KakaoErrors.Failed);

        Thread.Sleep(100);
        Assert.Equal(0, server.Accepted);
    }

    [Fact(DisplayName = "AC-11313.2 SolapiHttpTransport: 한도 시간(진짜 통로 30초 = SolapiApi.RequestTimeout) 안에 답이 없으면 E-KAKAO-NET")]
    public void TimesOutAsNet()
    {
        Assert.Equal(TimeSpan.FromSeconds(30), SolapiHttpTransport.MaxTime);
        Assert.Equal(SolapiApi.RequestTimeout, SolapiHttpTransport.MaxTime);
        using var server = new FakeServer((index, stream) => Thread.Sleep(TimeSpan.FromSeconds(3)));

        OnlyCode(Assert.Throws<KakaoException>(() => Transport(server, TimeSpan.FromMilliseconds(500)).Send(BalanceRequest())), KakaoErrors.Net);
    }

    [Fact(DisplayName = "AC-11313.2 SolapiHttpTransport: 한도는 연결부터 답 글 끝까지 통틀어 하나다(머리를 늦게 받고 글이 멎어도 한도에서 E-KAKAO-NET, 두 배가 되지 않음)")]
    public void LimitCoversWholeExchange()
    {
        using var server = new FakeServer((index, stream) =>
        {
            Thread.Sleep(TimeSpan.FromSeconds(2));
            FakeServer.Write(stream, Head(200, "OK", 1000) + "{");
            Thread.Sleep(TimeSpan.FromSeconds(4));
        });

        var watch = Stopwatch.StartNew();
        OnlyCode(Assert.Throws<KakaoException>(() => Transport(server, TimeSpan.FromSeconds(3)).Send(BalanceRequest())), KakaoErrors.Net);

        Assert.True(watch.Elapsed < TimeSpan.FromSeconds(4.5), "걸린 시간 " + watch.Elapsed);
    }

    [Fact(DisplayName = "AC-11313.2 SolapiHttpTransport: 문자 POST를 받은 뒤 답 없이 끊겨도 다시 보내지 않는다(같은 문자가 두 번 가지 않게) — 한 번만 나가고 E-KAKAO-NET")]
    public void PostIsNeverSentTwice()
    {
        using var server = new FakeServer((index, stream) => { });

        OnlyCode(Assert.Throws<KakaoException>(() => Transport(server).Send(SendRequest())), KakaoErrors.Net);

        Thread.Sleep(500);
        Assert.Equal(1, server.Accepted);
        Assert.Equal(Message, Body(Assert.Single(server.Received)));
    }

    [Fact(DisplayName = "AC-11313.2 SolapiHttpTransport: 앞 요청에 이어 보낸 문자 POST도 한 번만 나간다(이어 쓰던 연결이 끊겨 저절로 다시 보내는 일이 없음)")]
    public void PostAfterAnotherRequestIsSentOnce()
    {
        // 첫 답 뒤에는 연결을 열어 두고, 문자 POST는 다 받은 뒤 답 없이 끊는다(이어 쓰던 연결이 끊기는, 되풀이가 가장 일어나기 쉬운 때)
        using var server = new FakeServer((index, stream) =>
        {
            if (index == 0) FakeServer.Write(stream, "HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}");
        }, keepOpen: index => index == 0);
        var transport = Transport(server);
        Assert.Equal(200, transport.Send(BalanceRequest()).Status);

        OnlyCode(Assert.Throws<KakaoException>(() => transport.Send(SendRequest())), KakaoErrors.Net);

        Thread.Sleep(500);
        Assert.Equal(1, server.Received.Count(request => request.StartsWith("POST ", StringComparison.Ordinal)));
    }

    [Fact(DisplayName = "AC-11313.2 SolapiHttpTransport: 연결이 안 되면 E-KAKAO-NET, 답 글이 한도(1MB)를 넘으면 E-KAKAO-FAILED, 예외 글에는 번호만(열쇠·번호·주소 없음)")]
    public void RefusedAndTooBig()
    {
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        listener.Stop();
        var closed = new SolapiHttpTransport(url => url.Replace(SolapiUrls.Base, "http://127.0.0.1:" + port), TimeSpan.FromSeconds(5));
        OnlyCode(Assert.Throws<KakaoException>(() => closed.Send(SendRequest())), KakaoErrors.Net);

        using var server = new FakeServer(Response(200, "OK", new string('x', SolapiHttpTransport.MaxBody + 1)));
        OnlyCode(Assert.Throws<KakaoException>(() => Transport(server).Send(BalanceRequest())), KakaoErrors.Failed);
    }

    [Fact(DisplayName = "AC-11313.2 SolapiHttpTransport: 보낼 때 TLS 1.2를 켜고 1.2 아래(SSL3·TLS 1.0·1.1)는 끈다")]
    public void Tls12AndAbove()
    {
        using var server = new FakeServer(Response(200, "OK", "{}"));
        Transport(server).Send(BalanceRequest());

        var protocols = ServicePointManager.SecurityProtocol;
        Assert.True(protocols.HasFlag(SecurityProtocolType.Tls12));
        Assert.False(protocols.HasFlag(SecurityProtocolType.Tls11));
        Assert.False(protocols.HasFlag(SecurityProtocolType.Tls));
#pragma warning disable CS0618 // SSL3이 꺼졌는지만 본다
        Assert.False(protocols.HasFlag(SecurityProtocolType.Ssl3));
#pragma warning restore CS0618
    }

    [Fact(DisplayName = "AC-11313.2 진짜 통로 + Core SolapiApi: 남은 돈 읽기와 시험 문자 한 건(POST 한 번 → 도착 4000)이 가짜 서버로 끝까지 돈다")]
    public void WorksWithSolapiApi()
    {
        using var server = new FakeServer(
            Response(200, "OK", "{\"balance\":24000.5,\"point\":0}"),
            Response(200, "OK", "{\"groupInfo\":{\"groupId\":\"" + Group + "\"},\"failedMessageList\":[]}"),
            Response(200, "OK", "{\"messageList\":{\"M4V\":{\"statusCode\":\"4000\"}}}"));
        var api = new SolapiApi(Transport(server), new FixedClock(), new NoDelay());
        var key = new KakaoKey { ApiKey = ApiKey, Secret = Secret, Sender = Sender, Test = TestNumber, PcTag = "0123456789abcdef", TestedAt = "2026-10-29T18:00:00+09:00" };

        Assert.Equal(24000.5m, api.Balance(key.Credentials));
        var outcome = api.SendTest(key, "가상의원 예약은 내일 10:00예요.", KakaoText.Sms);

        Assert.True(outcome.Sent);
        Assert.True(outcome.Arrived);
        Assert.Equal(new[] { "GET /cash/v1/balance", "POST /messages/v4/send-many/detail", "GET /messages/v4/list?groupId=" + Group + "&limit=1" },
            server.Received.Select(request => request.Substring(0, request.IndexOf(" HTTP/1.1", StringComparison.Ordinal))));
        Assert.Equal(Message, Body(server.Received[1]));
    }

    private sealed class FixedClock : IRevisitClock
    {
        public DateTimeOffset Now => KakaoTransportTests.Now;
    }

    private sealed class NoDelay : IRevisitDelay
    {
        public void Wait(TimeSpan time) { }
    }
}
