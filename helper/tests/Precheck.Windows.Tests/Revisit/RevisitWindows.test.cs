using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Precheck.Core.Revisit;
using Precheck.Windows;
using Xunit;

namespace Precheck.Windows.Tests.Revisit;

/// <summary>
/// 리비짓 넣기의 윈도우 부분(spec revisit-sync TASK-9, AC-9712.5·AC-9713.1·AC-9713.3): 진짜 HTTP(HttpWebRequest · TLS 1.2 · 넘김 안 따라감 · 60초 ·
/// api.re-visit.kr 밖 주소 안 보냄), 열쇠 창(띄우지 않고 만든 컨트롤만 본다), revisit-key.dat·revisit-sent.dat 실제 DPAPI 왕복.
/// 진짜 리비짓에는 붙지 않는다 — 이 PC 안 127.0.0.1의 작은 가짜 서버(TcpListener)만 쓴다. 열쇠·토큰·병원 번호·차트번호는 지어낸 것이다.
/// 창을 실제로 띄워 누르는 것은 의원 비트 PC 시험이다.
/// </summary>
public class RevisitWindowsTests
{
    private const string ClientId = "hospital-4321-FAKEclientFAKEclient01";
    private const string Secret = "FAKEsecretFAKEsecretFAKEsecret0123456789";
    private const string Token = "FAKE-TOKEN-1";

    // ── 가짜 서버 ─────────────────────────────────────────────

    /// <summary>요청을 차례로 받아 정해 둔 답을 쓰는 가짜 서버. 받은 요청 글(머리 + 몸통)을 모아 둔다.</summary>
    private sealed class FakeServer : IDisposable
    {
        private readonly TcpListener listener = new TcpListener(IPAddress.Loopback, 0);
        private readonly Task serving;
        private readonly object gate = new object();
        private readonly List<string> received = new List<string>();
        private int accepted;

        public FakeServer(params string[] responses) : this(TimeSpan.Zero, responses) { }

        public FakeServer(TimeSpan delay, params string[] responses)
        {
            listener.Start();
            serving = Task.Run(() =>
            {
                foreach (var response in responses)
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
                        var text = ReadRequest(stream);
                        lock (gate) received.Add(text);
                        if (delay > TimeSpan.Zero) Thread.Sleep(delay);
                        var bytes = Encoding.UTF8.GetBytes(response);
                        try
                        {
                            stream.Write(bytes, 0, bytes.Length);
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

        /// <summary>리비짓 주소를 이 서버로 돌린다(경로·물음표 뒤는 그대로).</summary>
        public string Route(string url) => url.Replace(RevisitUrls.Base, "http://127.0.0.1:" + Port);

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
                .Select(l => int.Parse(l.Substring("Content-Length:".Length).Trim(), System.Globalization.CultureInfo.InvariantCulture)).FirstOrDefault();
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

    private static string Response(int status, string reason, string body = "", params string[] headers) =>
        "HTTP/1.1 " + status + " " + reason + "\r\n"
        + string.Concat(headers.Select(h => h + "\r\n"))
        + "Content-Type: application/json; charset=utf-8\r\nContent-Length: " + Encoding.UTF8.GetByteCount(body) + "\r\nConnection: close\r\n\r\n" + body;

    private static RevisitHttpTransport Transport(FakeServer server, TimeSpan? limit = null) =>
        new RevisitHttpTransport(server.Route, limit ?? TimeSpan.FromSeconds(10));

    private static RevisitHttpRequest TokenRequest() => new RevisitHttpRequest("POST", RevisitUrls.Token,
        new Dictionary<string, string> { ["x-integration-client-id"] = ClientId, ["x-integration-client-secret"] = Secret }, null);

    private static RevisitHttpRequest JobsRequest(string body) => new RevisitHttpRequest("POST", RevisitUrls.Jobs(4321),
        new Dictionary<string, string>
        {
            ["Authorization"] = "Bearer " + Token,
            ["idempotency-key"] = "ssk-0123456789abcdef-20261030090000-1-0000000a",
            ["Content-Type"] = "application/json",
        },
        body);

    private static RevisitHttpRequest StatusRequest() => new RevisitHttpRequest("GET", RevisitUrls.Job(4321, "job-1"),
        new Dictionary<string, string> { ["Authorization"] = "Bearer " + Token }, null);

    private static string Header(string request, string name) =>
        request.Split('\n').Select(l => l.TrimEnd('\r')).Where(l => l.StartsWith(name + ":", StringComparison.OrdinalIgnoreCase))
            .Select(l => l.Substring(name.Length + 1).Trim()).FirstOrDefault() ?? "";

    private static string Body(string request) => request.Substring(request.IndexOf("\r\n\r\n", StringComparison.Ordinal) + 4);

    // ── AC-9712.5 진짜 HTTP ───────────────────────────────────

    [Fact(DisplayName = "AC-9712.5 RevisitHttpTransport: 토큰 POST는 경로 그대로 · 머리 x-integration-* · 몸통 없음(Content-Length: 0)으로 한 번, 200 답 글을 UTF-8로 읽는다")]
    public void TokenPost()
    {
        const string Answer = "{\"code\":200,\"message\":\"가상 답\",\"data\":{\"accessToken\":\"FAKE-TOKEN-1\"}}";
        using var server = new FakeServer(Response(200, "OK", Answer));

        var reply = Transport(server).Send(TokenRequest());

        Assert.Equal(200, reply.Status);
        Assert.Equal(Answer, reply.Body);
        Assert.Null(reply.RetryAfter);
        var request = Assert.Single(server.Received);
        Assert.StartsWith("POST /v1/open-api/auth/token HTTP/1.1", request, StringComparison.Ordinal);
        Assert.Equal(ClientId, Header(request, "x-integration-client-id"));
        Assert.Equal(Secret, Header(request, "x-integration-client-secret"));
        Assert.Equal("0", Header(request, "Content-Length"));
        Assert.Equal("", Body(request));
    }

    [Fact(DisplayName = "AC-9712.5 RevisitHttpTransport: 묶음 POST는 Authorization · idempotency-key · Content-Type: application/json, 몸통은 UTF-8(한글 그대로), 상태 GET은 몸통 없음")]
    public void JobsPostAndStatusGet()
    {
        const string Users = "{\"users\":[{\"name\":\"가상환자01\",\"chartNumber\":\"1001\"}]}";
        using var server = new FakeServer(
            Response(202, "Accepted", "{\"data\":{\"jobId\":\"job-1\"}}"),
            Response(200, "OK", "{\"data\":{\"status\":\"completed\"}}"));
        var transport = Transport(server);

        Assert.Equal(202, transport.Send(JobsRequest(Users)).Status);
        Assert.Equal(200, transport.Send(StatusRequest()).Status);

        var post = server.Received[0];
        Assert.StartsWith("POST /v1/open-api/hospitals/4321/chart-sync/jobs HTTP/1.1", post, StringComparison.Ordinal);
        Assert.Equal("Bearer " + Token, Header(post, "Authorization"));
        Assert.Equal("ssk-0123456789abcdef-20261030090000-1-0000000a", Header(post, "idempotency-key"));
        Assert.StartsWith("application/json", Header(post, "Content-Type"), StringComparison.Ordinal);
        Assert.Equal(Encoding.UTF8.GetByteCount(Users).ToString(System.Globalization.CultureInfo.InvariantCulture), Header(post, "Content-Length"));
        Assert.Equal(Users, Body(post));

        var get = server.Received[1];
        Assert.StartsWith("GET /v1/open-api/hospitals/4321/chart-sync/jobs/job-1 HTTP/1.1", get, StringComparison.Ordinal);
        Assert.Equal("", Body(get));
    }

    [Fact(DisplayName = "AC-9712.5 RevisitHttpTransport: 넘겨받기(302)는 따라가지 않고 번호 그대로 돌려준다(Location 주소에 붙지 않음)")]
    public void DoesNotFollowRedirect()
    {
        using var elsewhere = new FakeServer(Response(200, "OK", "{}"));
        using var server = new FakeServer(Response(302, "Found", "", "Location: http://127.0.0.1:" + elsewhere.Port + "/v1/open-api/auth/token"));

        var reply = Transport(server).Send(TokenRequest());

        Assert.Equal(302, reply.Status);
        Assert.Single(server.Received);
        Thread.Sleep(200);
        Assert.Equal(0, elsewhere.Accepted);
    }

    [Theory(DisplayName = "AC-9712.5 RevisitHttpTransport: 4xx·5xx는 던지지 않고 번호 그대로, Retry-After 머리는 글자 그대로(다시 하기는 Core가 정함)")]
    [InlineData(401, "Unauthorized", null)]
    [InlineData(403, "Forbidden", null)]
    [InlineData(404, "Not Found", null)]
    [InlineData(429, "Too Many Requests", "7")]
    [InlineData(503, "Service Unavailable", "130")]
    [InlineData(500, "Internal Server Error", null)]
    public void ErrorStatusIsReturned(int status, string reason, string? retryAfter)
    {
        var headers = retryAfter != null ? new[] { "Retry-After: " + retryAfter } : new string[0];
        using var server = new FakeServer(Response(status, reason, "{\"code\":" + status + "}", headers));

        var reply = Transport(server).Send(StatusRequest());

        Assert.Equal(status, reply.Status);
        Assert.Equal("{\"code\":" + status + "}", reply.Body);
        Assert.Equal(retryAfter, reply.RetryAfter);
    }

    public static IEnumerable<object[]> Blocked() => new[]
    {
        new object[] { "http://api.re-visit.kr/v1/open-api/auth/token" },
        new object[] { "https://api.re-visit.kr.evil.example/v1/open-api/auth/token" },
        new object[] { "https://evil.example/v1/open-api/auth/token" },
        new object[] { "https://api.re-visit.kr:8443/v1/open-api/auth/token" },
        new object[] { "https://user@api.re-visit.kr/v1/open-api/auth/token" },
        new object[] { "https://api.re-visit.kr/v1/open-api/hospitals/4321/patients" },
        new object[] { "https://api.re-visit.kr/v1/open-api/hospitals/4321/chart-sync/jobs/../../../x" },
        new object[] { "https://api.re-visit.kr/v1/open-api/auth/token?next=https://evil.example" },
        new object[] { "http://127.0.0.1/v1/open-api/auth/token" },
    };

    [Theory(DisplayName = "AC-9712.5 RevisitHttpTransport: api.re-visit.kr 밖 주소(http·다른 host·포트·사용자 정보·다른 경로·물음표)는 연결하지 않고 E-REVISIT-FAILED")]
    [MemberData(nameof(Blocked))]
    public void RefusesOtherAddresses(string url)
    {
        using var server = new FakeServer(Response(200, "OK", "{}"));
        // 막지 않으면 모든 주소가 가짜 서버로 간다: 막혔다면 서버는 아무 연결도 받지 않는다
        var transport = new RevisitHttpTransport(_ => "http://127.0.0.1:" + server.Port + "/v1/open-api/auth/token", TimeSpan.FromSeconds(5));

        var e = Assert.Throws<RevisitException>(() => transport.Send(new RevisitHttpRequest("POST", url, new Dictionary<string, string>(), null)));

        Assert.Equal(RevisitErrors.Failed, e.Code);
        Thread.Sleep(200);
        Assert.Equal(0, server.Accepted);
    }

    [Fact(DisplayName = "AC-9712.5 RevisitHttpTransport: 머리 값에 줄바꿈이 있으면 보내지 않고 E-REVISIT-FAILED(값은 예외 글에 없음)")]
    public void RefusesBrokenHeader()
    {
        using var server = new FakeServer(Response(200, "OK", "{}"));
        var request = new RevisitHttpRequest("GET", RevisitUrls.Job(4321, "job-1"),
            new Dictionary<string, string> { ["Authorization"] = "Bearer " + Token + "\r\nX-Other: 1" }, null);

        var e = Assert.Throws<RevisitException>(() => Transport(server).Send(request));

        Assert.Equal(RevisitErrors.Failed, e.Code);
        Assert.DoesNotContain(Token, e.ToString(), StringComparison.Ordinal);
        Thread.Sleep(200);
        Assert.Equal(0, server.Accepted);
    }

    [Fact(DisplayName = "AC-9712.5 RevisitHttpTransport: 한도 시간(진짜 통로 60초) 안에 답이 없으면 E-REVISIT-NET")]
    public void TimesOutAsNet()
    {
        Assert.Equal(TimeSpan.FromSeconds(60), RevisitHttpTransport.MaxTime);
        using var server = new FakeServer(TimeSpan.FromSeconds(3), Response(200, "OK", "{}"));

        var e = Assert.Throws<RevisitException>(() => Transport(server, TimeSpan.FromMilliseconds(500)).Send(StatusRequest()));

        Assert.Equal(RevisitErrors.Net, e.Code);
    }

    [Fact(DisplayName = "AC-9712.5 RevisitHttpTransport: 연결이 안 되면 E-REVISIT-NET, 예외 글에는 번호만(열쇠·토큰·주소 없음)")]
    public void RefusedIsNet()
    {
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        listener.Stop();
        var transport = new RevisitHttpTransport(url => url.Replace(RevisitUrls.Base, "http://127.0.0.1:" + port), TimeSpan.FromSeconds(5));

        var e = Assert.Throws<RevisitException>(() => transport.Send(TokenRequest()));

        Assert.Equal(RevisitErrors.Net, e.Code);
        var text = e.ToString();
        foreach (var secret in new[] { ClientId, Secret, "127.0.0.1", "re-visit" }) Assert.DoesNotContain(secret, text, StringComparison.Ordinal);
    }

    [Fact(DisplayName = "AC-9712.5 RevisitHttpTransport: 보낼 때 TLS 1.2를 켜고 1.2 아래(SSL3·TLS 1.0·1.1)는 끈다")]
    public void Tls12AndAbove()
    {
        using var server = new FakeServer(Response(200, "OK", "{}"));
        Transport(server).Send(StatusRequest());

        var protocols = ServicePointManager.SecurityProtocol;
        Assert.True(protocols.HasFlag(SecurityProtocolType.Tls12));
        Assert.False(protocols.HasFlag(SecurityProtocolType.Tls11));
        Assert.False(protocols.HasFlag(SecurityProtocolType.Tls));
#pragma warning disable CS0618 // SSL3이 꺼졌는지만 본다
        Assert.False(protocols.HasFlag(SecurityProtocolType.Ssl3));
#pragma warning restore CS0618
    }

    // ── AC-9713.3 열쇠·보낸 기록 실제 DPAPI ─────────────────────

    [Fact(DisplayName = "AC-9713.3 revisit-key.dat: 도우미 저장 폴더에 실제 DPAPI(CurrentUser + entropy Revisit.key.v1)로 왕복, 파일에는 머리만 보이고 열쇠가 없으며 다른 entropy로는 풀리지 않는다")]
    public void KeyFileRoundTrip()
    {
        var folder = Path.Combine(Path.GetTempPath(), "precheck-revisit-" + Guid.NewGuid().ToString("N"));
        try
        {
            var store = new RevisitKeyStore(folder, new DpapiProtector(RevisitKeyStore.EntropyBytes));
            store.Save(new RevisitKey { ClientId = ClientId, Secret = Secret, Hospital = 4321, PcTag = "0123456789abcdef", TestedAt = "2026-10-29T18:00:00+09:00" });

            var back = new RevisitKeyStore(folder, new DpapiProtector(RevisitKeyStore.EntropyBytes)).Load();
            Assert.NotNull(back);
            Assert.Equal(ClientId, back!.ClientId);
            Assert.Equal(Secret, back.Secret);
            Assert.Equal(4321, back.Hospital);
            Assert.Equal("0123456789abcdef", back.PcTag);
            Assert.Equal("2026-10-29T18:00:00+09:00", back.TestedAt);

            Assert.Equal(Path.Combine(folder, "revisit-key.dat"), store.FilePath);
            var bytes = File.ReadAllBytes(store.FilePath);
            var text = Encoding.UTF8.GetString(bytes);
            Assert.StartsWith("PRECHECK-STORE-1\n", Encoding.ASCII.GetString(bytes), StringComparison.Ordinal);
            Assert.DoesNotContain(ClientId, text, StringComparison.Ordinal);
            Assert.DoesNotContain(Secret, text, StringComparison.Ordinal);
            Assert.DoesNotContain("hospital-4321", text, StringComparison.Ordinal);

            // 보낸 기록·도우미 저장 entropy로는 풀리지 않는다 → 열쇠 없음
            Assert.Null(new RevisitKeyStore(folder, new DpapiProtector(RevisitSentStore.EntropyBytes)).Load());
            Assert.Null(new RevisitKeyStore(folder, new DpapiProtector()).Load());
        }
        finally
        {
            if (Directory.Exists(folder)) Directory.Delete(folder, true);
        }
    }

    [Fact(DisplayName = "AC-9713.3 revisit-sent.dat: 실제 DPAPI(entropy Revisit.sent.v1)로 왕복, 파일에 차트번호·꼬리표 글자가 보이지 않고 열쇠 entropy로는 빈 기록")]
    public void SentFileRoundTrip()
    {
        var folder = Path.Combine(Path.GetTempPath(), "precheck-revisit-" + Guid.NewGuid().ToString("N"));
        try
        {
            var store = new RevisitSentStore(folder, new DpapiProtector(RevisitSentStore.EntropyBytes));
            var sent = new RevisitSent { Hospital = 4321 };
            sent.Charts["9000123"] = new RevisitSentEntry { Day = "20261030", Tags = new List<string> { "가상꼬리표" }, Sent = "20261030", Ok = true };
            store.Save(sent);

            var back = new RevisitSentStore(folder, new DpapiProtector(RevisitSentStore.EntropyBytes)).Load();
            Assert.Equal(4321, back.Hospital);
            var entry = Assert.Single(back.Charts);
            Assert.Equal("9000123", entry.Key);
            Assert.Equal("20261030", entry.Value.Day);
            Assert.Equal(new[] { "가상꼬리표" }, entry.Value.Tags);
            Assert.True(entry.Value.Ok);

            Assert.Equal(Path.Combine(folder, "revisit-sent.dat"), store.FilePath);
            var bytes = File.ReadAllBytes(store.FilePath);
            var text = Encoding.UTF8.GetString(bytes);
            Assert.StartsWith("PRECHECK-STORE-1\n", Encoding.ASCII.GetString(bytes), StringComparison.Ordinal);
            Assert.DoesNotContain("9000123", text, StringComparison.Ordinal);
            Assert.DoesNotContain("가상꼬리표", text, StringComparison.Ordinal);

            Assert.Empty(new RevisitSentStore(folder, new DpapiProtector(RevisitKeyStore.EntropyBytes)).Load().Charts);
        }
        finally
        {
            if (Directory.Exists(folder)) Directory.Delete(folder, true);
        }
    }

    // ── AC-9713.1 열쇠 창 ─────────────────────────────────────

    private static readonly DateTimeOffset TestedAt = new DateTimeOffset(2026, 10, 30, 14, 21, 0, TimeSpan.FromHours(9));

    private static string AllText(Control root) =>
        string.Join("\n", new[] { root.Text }.Concat(root.Controls.Cast<Control>().Select(AllText)));

    private static IEnumerable<Control> All(Control root) => root.Controls.Cast<Control>().SelectMany(c => new[] { c }.Concat(All(c)));

    /// <summary>창을 만든다(띄우지 않음). 연결 시험은 이 스레드에서 바로 돈다.</summary>
    private static RevisitKeyDialog Dialog(Func<RevisitCredentials, RevisitTestResult> test, List<Action>? held = null) =>
        new RevisitKeyDialog(test, TimeSpan.FromMinutes(10), held == null ? work => work() : (Action<Action>)(work => held.Add(work)));

    private static RevisitTestResult Ok(RevisitCredentials _) => RevisitTestResult.Success(TestedAt);

    [Fact(DisplayName = "AC-9713.1 창: 제목 · 너비 600 · 맑은 고딕 · 맨 위, 글은 RevisitPrompt 그대로, 비밀 칸은 가림 + [보기], [연결 시험] [저장](막힘) [취소](기본 단추)")]
    public void Builds()
    {
        using var dialog = Dialog(Ok);

        Assert.Equal(RevisitPrompt.Title, dialog.Text);
        Assert.Equal("리비짓 열쇠 넣기 — 서승관 비트 도우미", dialog.Text);
        Assert.True(dialog.TopMost);
        Assert.Equal(RevisitPrompt.Width, dialog.Width);
        Assert.Equal(600, dialog.Width);
        Assert.Contains(dialog.Font.Name, new[] { RevisitPrompt.Font, "Malgun Gothic" });

        var text = AllText(dialog);
        Assert.Contains(RevisitPrompt.Intro, text);
        Assert.Contains(RevisitPrompt.ClientIdLabel, text);
        Assert.Contains(RevisitPrompt.SecretLabel, text);
        Assert.Contains(RevisitPrompt.Untested, text);
        Assert.Contains(RevisitPrompt.Note, text);
        Assert.Contains("리비짓 원장 계정의 Open API 화면에서 만든 열쇠 두 개를 붙여 넣어 주세요. 열쇠는 이 PC에만 잠가 두고 웹앱 · 서버로 보내지 않아요.", text);
        Assert.Contains("연결 시험은 리비짓에 들어가 보기만 해요. 환자는 아직 보내지 않아요. 10분 동안 아무것도 안 하면 창이 저절로 닫혀요.", text);

        Assert.True(dialog.SecretBox.UseSystemPasswordChar);
        Assert.Equal("보기", dialog.Reveal.Text);
        Assert.Equal("연결 시험", dialog.Test.Text);
        Assert.Equal("저장", dialog.Save.Text);
        Assert.Equal("취소", dialog.Cancel.Text);
        Assert.False(dialog.Save.Enabled);
        Assert.Same(dialog.Cancel, dialog.CancelButton);
        Assert.Same(dialog.Cancel, dialog.ActiveControl);
        Assert.NotSame(dialog.Save, dialog.AcceptButton);
        Assert.Equal(DialogResult.Cancel, dialog.Cancel.DialogResult);
        Assert.Equal(DialogResult.None, dialog.Save.DialogResult);
        Assert.False(dialog.Result.Saved);
    }

    [Fact(DisplayName = "AC-9713.1 창 손잡이를 만들어도(띄우기 바로 전과 같음) 너비 600 그대로이고 높이는 내용만큼(납작하게 줄지 않음)")]
    public void HandleKeepsSize()
    {
        var size = Sta.Run(() =>
        {
            using var dialog = Dialog(Ok);
            dialog.ClientIdBox.Text = ClientId;
            _ = dialog.Handle;
            dialog.PerformLayout();
            return dialog.Size;
        });

        Assert.Equal(600, size.Width);
        Assert.True(size.Height > 300, "높이 " + size.Height);
    }

    [Fact(DisplayName = "AC-9713.1 [보기]/[숨기기]: 비밀 칸 가림을 바꾸고 단추 글이 바뀐다")]
    public void RevealToggles()
    {
        using var dialog = Dialog(Ok);
        dialog.SecretBox.Text = Secret;

        dialog.ToggleSecret();
        Assert.False(dialog.SecretBox.UseSystemPasswordChar);
        Assert.Equal("숨기기", dialog.Reveal.Text);

        dialog.ToggleSecret();
        Assert.True(dialog.SecretBox.UseSystemPasswordChar);
        Assert.Equal("보기", dialog.Reveal.Text);
        Assert.Equal(Secret, dialog.SecretBox.Text);
    }

    [Fact(DisplayName = "AC-9713.1 병원 번호: Client ID에서 읽으면 `리비짓 병원 번호: {번호} (Client ID에서 읽었어요)` + [고치기], 못 읽으면 9절 글 + 숫자 칸(리비짓 병원 번호)")]
    public void HospitalLine()
    {
        using var dialog = Dialog(Ok);

        dialog.ClientIdBox.Text = ClientId;
        Assert.Equal("리비짓 병원 번호: 4321 (Client ID에서 읽었어요)", dialog.HospitalLine.Text);
        Assert.True(dialog.FixShown);
        Assert.False(dialog.NumberShown);
        Assert.Equal("고치기", dialog.FixNumber.Text);

        dialog.ClientIdBox.Text = "FAKEclient-without-number";
        Assert.Equal("리비짓 병원 번호: (Client ID에서 읽지 못했어요)", dialog.HospitalLine.Text);
        Assert.True(dialog.NumberShown);
        Assert.False(dialog.FixShown);
        Assert.Contains(RevisitPrompt.HospitalLabel, AllText(dialog));

        dialog.HospitalBox.Text = "77";
        Assert.Equal("리비짓 병원 번호: 77", dialog.HospitalLine.Text);

        // 읽었어도 [고치기]로 숫자 칸을 연다(지금 번호가 들어 있음)
        dialog.ClientIdBox.Text = ClientId;
        dialog.StartFix();
        Assert.True(dialog.NumberShown);
        Assert.Equal("4321", dialog.HospitalBox.Text);
        dialog.HospitalBox.Text = "1234";
        Assert.Equal("리비짓 병원 번호: 1234", dialog.HospitalLine.Text);
    }

    [Fact(DisplayName = "AC-9713.1 시험 전 [저장] 막힘 → [연결 시험]이 되면 열림·`✓ 연결됐어요 … (HH:MM)` → 칸(아이디·비밀·번호)을 바꾸면 다시 막힘·시험 전 글")]
    public void SaveNeedsTest()
    {
        var calls = new List<RevisitCredentials>();
        using var dialog = Dialog(c =>
        {
            calls.Add(c);
            return RevisitTestResult.Success(TestedAt);
        });
        dialog.ClientIdBox.Text = ClientId;
        dialog.SecretBox.Text = Secret;
        Assert.False(dialog.Save.Enabled);
        Assert.Equal(RevisitPrompt.Untested, dialog.Status.Text);

        dialog.RunTest();
        var call = Assert.Single(calls);
        Assert.Equal(ClientId, call.ClientId);
        Assert.Equal(Secret, call.Secret);
        Assert.Equal(4321, call.Hospital);
        Assert.True(dialog.Save.Enabled);
        Assert.Equal("✓ 연결됐어요 — 리비짓이 열쇠와 이 의원 인터넷 주소를 받았어요 (14:21)", dialog.Status.Text);

        dialog.SecretBox.Text = Secret + "x";
        Assert.False(dialog.Save.Enabled);
        Assert.Equal(RevisitPrompt.Untested, dialog.Status.Text);

        dialog.SecretBox.Text = Secret;
        dialog.RunTest();
        Assert.True(dialog.Save.Enabled);
        dialog.ClientIdBox.Text = ClientId + "2";
        Assert.False(dialog.Save.Enabled);

        dialog.ClientIdBox.Text = ClientId;
        dialog.RunTest();
        Assert.True(dialog.Save.Enabled);
        dialog.StartFix();
        Assert.True(dialog.Save.Enabled);
        dialog.HospitalBox.Text = "4322";
        Assert.False(dialog.Save.Enabled);
        Assert.Equal(RevisitPrompt.Untested, dialog.Status.Text);
    }

    [Theory(DisplayName = "AC-9713.1 시험 실패 글(9절)은 창 안에만 보이고 [저장]은 막힌 채")]
    [InlineData("E-REVISIT-KEY", "✗ 리비짓이 열쇠를 받지 않았어요. Client ID · Client Secret을 다시 붙여 넣어 주세요.")]
    [InlineData("E-REVISIT-IP", "✗ 리비짓이 이 의원 인터넷 주소를 막았어요. 리비짓 허용 IP에 이 의원 주소를 더해 주세요.")]
    [InlineData("E-REVISIT-HOSPITAL", "✗ 이 병원 번호로 들어갈 수 없어요. 번호를 확인해 주세요.")]
    [InlineData("E-REVISIT-NET", "✗ 리비짓에 닿지 못했어요. 인터넷 연결을 보고 다시 눌러 주세요.")]
    public void FailureLines(string code, string line)
    {
        using var dialog = Dialog(_ => RevisitTestResult.Failure(code));
        dialog.ClientIdBox.Text = ClientId;
        dialog.SecretBox.Text = Secret;

        dialog.RunTest();

        Assert.Equal(line, dialog.Status.Text);
        Assert.False(dialog.Save.Enabled);
        dialog.SaveKey();
        Assert.False(dialog.Result.Saved);
        Assert.Equal(DialogResult.None, dialog.DialogResult);
    }

    [Fact(DisplayName = "AC-9713.1 칸이 틀리면(빈 비밀·번호 없음) 시험 함수를 부르지 않고 열쇠 실패 글")]
    public void InvalidFieldsDoNotCallTest()
    {
        var calls = 0;
        using var dialog = Dialog(_ =>
        {
            calls++;
            return RevisitTestResult.Success(TestedAt);
        });
        dialog.ClientIdBox.Text = ClientId;

        dialog.RunTest();

        Assert.Equal(0, calls);
        Assert.Equal(RevisitPrompt.TestLine(RevisitTestResult.Failure(RevisitErrors.Key)), dialog.Status.Text);
        Assert.False(dialog.Save.Enabled);
    }

    [Fact(DisplayName = "AC-9713.1 [저장]: 시험이 된 칸 값(아이디·비밀·번호·시험 때)으로 saved 결과, 창은 OK로 닫힌다")]
    public void SaveReturnsTestedValues()
    {
        using var dialog = Dialog(Ok);
        dialog.ClientIdBox.Text = "  " + ClientId + "\r\n";
        dialog.SecretBox.Text = Secret;
        dialog.RunTest();

        dialog.SaveKey();

        Assert.Equal(DialogResult.OK, dialog.DialogResult);
        Assert.True(dialog.Result.Saved);
        Assert.Equal(ClientId, dialog.Result.ClientId);
        Assert.Equal(Secret, dialog.Result.Secret);
        Assert.Equal(4321, dialog.Result.Hospital);
        Assert.Equal(TestedAt, dialog.Result.TestedAt);
    }

    [Fact(DisplayName = "AC-9713.1 시험 중에는 `연결 시험 중…`·칸과 단추가 잠기고 10분 시계가 멈추며, 끝나면 다시 열리고 시계가 다시 센다")]
    public void TestingLocksFields()
    {
        var held = new List<Action>();
        using var dialog = Dialog(Ok, held);
        dialog.Arm();
        Assert.True(dialog.Idle.Enabled);
        dialog.ClientIdBox.Text = ClientId;
        dialog.SecretBox.Text = Secret;

        dialog.RunTest();

        Assert.True(dialog.Testing);
        Assert.Equal(RevisitPrompt.Testing, dialog.Status.Text);
        Assert.False(dialog.ClientIdBox.Enabled);
        Assert.False(dialog.SecretBox.Enabled);
        Assert.False(dialog.HospitalBox.Enabled);
        Assert.False(dialog.Test.Enabled);
        Assert.False(dialog.Save.Enabled);
        Assert.False(dialog.Idle.Enabled);
        dialog.RunTest();
        Assert.Single(held);

        held[0]();

        Assert.False(dialog.Testing);
        Assert.True(dialog.ClientIdBox.Enabled);
        Assert.True(dialog.Test.Enabled);
        Assert.True(dialog.Save.Enabled);
        Assert.True(dialog.Idle.Enabled);
    }

    [Fact(DisplayName = "AC-9713.1 시험 함수가 던져도 창이 죽지 않고 실패 글(그 밖), [저장] 막힘")]
    public void ThrowingTestIsFailure()
    {
        using var dialog = Dialog(_ => throw new InvalidOperationException("가상 고장"));
        dialog.ClientIdBox.Text = ClientId;
        dialog.SecretBox.Text = Secret;

        dialog.RunTest();

        Assert.False(dialog.Testing);
        Assert.Equal("✗ 리비짓에 닿지 못했어요. 인터넷 연결을 보고 다시 눌러 주세요.", dialog.Status.Text);
        Assert.False(dialog.Save.Enabled);
    }

    [Fact(DisplayName = "AC-9713.1 10분 동안 아무것도 안 하면 닫힘: 시계 간격은 넘겨받은 시간, 다 되면 [취소]와 같음(saved 거짓)")]
    public void IdleClosesAsCancel()
    {
        using var dialog = new RevisitKeyDialog(Ok, RevisitPrompt.Timeout, work => work());
        Assert.Equal((int)RevisitPrompt.Timeout.TotalMilliseconds, dialog.Idle.Interval);
        Assert.Equal(600_000, dialog.Idle.Interval);
        Assert.False(dialog.Idle.Enabled);
        dialog.Arm();
        dialog.ClientIdBox.Text = ClientId;
        Assert.True(dialog.Idle.Enabled);

        dialog.TimeUp();

        Assert.False(dialog.Idle.Enabled);
        Assert.Equal(DialogResult.Cancel, dialog.DialogResult);
        Assert.False(dialog.Result.Saved);
    }

    [Fact(DisplayName = "AC-9713.1 RevisitKeyWindow는 IRevisitKeyWindow: 시간이 0이면 창을 띄우지 않고 Cancelled")]
    public void ZeroTimeoutIsCancelled()
    {
        IRevisitKeyWindow window = new RevisitKeyWindow();
        var calls = 0;
        var result = window.Show(_ =>
        {
            calls++;
            return RevisitTestResult.Success(TestedAt);
        }, TimeSpan.Zero);

        Assert.False(result.Saved);
        Assert.Null(result.Secret);
        Assert.Equal(0, calls);
    }

    [Fact(DisplayName = "AC-9713.1 창이 이미 떠 있으면(이름 붙은 잠금을 다른 쪽이 쥠) 두 번째 부르기는 창 없이 Cancelled")]
    public void SecondWindowIsCancelled()
    {
        using var open = new Mutex(false, RevisitKeyWindow.OpenLockName);
        Assert.True(open.WaitOne(0));
        try
        {
            // 잠금은 이 스레드가 쥐었다(Mutex는 쥔 스레드에서 다시 잡히므로 다른 스레드에서 부른다)
            RevisitWindowResult? result = null;
            var other = new Thread(() => result = new RevisitKeyWindow().Show(Ok, TimeSpan.FromSeconds(30))) { IsBackground = true };
            other.Start();
            Assert.True(other.Join(TimeSpan.FromSeconds(10)), "두 번째 창이 떴다");
            Assert.NotNull(result);
            Assert.False(result!.Saved);
            Assert.Null(result.Secret);
        }
        finally
        {
            open.ReleaseMutex();
        }
    }
}
