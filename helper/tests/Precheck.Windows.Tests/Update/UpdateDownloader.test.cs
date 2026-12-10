using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Text;
using Precheck.Core.Protocol;
using Precheck.Core.Update;
using Precheck.Windows.Update;
using Xunit;

namespace Precheck.Windows.Tests.Update;

/// <summary>
/// 새 판 읽기·받기(helper-direct design.md 7.2, AC-10808.4): 넘겨주기를 손으로 따라가며 hop마다 허용 host를 보고, 다섯 번까지만,
/// 알림 파일 64KB · zip 20MB 한도. 가짜 관(transport)과 이 PC 안 127.0.0.1 가짜 서버만 쓴다(진짜 네트워크 없음).
/// </summary>
public class UpdateDownloaderTests
{
    private sealed class ScriptedTransport : IUpdateTransport
    {
        private readonly Queue<Func<Uri, int, UpdateReply>> replies;

        public ScriptedTransport(params Func<Uri, int, UpdateReply>[] replies)
        {
            this.replies = new Queue<Func<Uri, int, UpdateReply>>(replies);
        }

        public List<(Uri Url, int Max)> Calls { get; } = new List<(Uri Url, int Max)>();

        public UpdateReply Get(Uri url, int maxBytes)
        {
            Calls.Add((url, maxBytes));
            if (replies.Count == 0) throw new InvalidOperationException("준비한 답보다 많이 불렀다");
            return replies.Dequeue()(url, maxBytes);
        }
    }

    private static Func<Uri, int, UpdateReply> Ok(string text) => (_, _) => new UpdateReply(200, null, Encoding.UTF8.GetBytes(text));

    private static Func<Uri, int, UpdateReply> Redirect(int status, string? location) => (_, _) => new UpdateReply(status, location, new byte[0]);

    private static string Code(Action act) => Assert.IsAssignableFrom<HelperException>(Record.Exception(act)).Code;

    [Fact(DisplayName = "AC-10808.4 알림 파일은 https://n-medi.vercel.app/helper-update/latest.json에서 64KB 한도로, zip은 알림 파일 주소에서 20MB 한도로 읽는다")]
    public void ManifestAndZipLimits()
    {
        var release = new TestRelease("0.19.0");
        var transport = new ScriptedTransport(Ok("{}"), Ok("zip"));
        var downloader = new UpdateDownloader(transport);

        Assert.Equal("{}", Encoding.UTF8.GetString(downloader.Manifest()));
        Assert.Equal("zip", Encoding.UTF8.GetString(downloader.Zip(release.Parsed)));

        Assert.Equal(new Uri("https://n-medi.vercel.app/helper-update/latest.json"), transport.Calls[0].Url);
        Assert.Equal(64 * 1024, transport.Calls[0].Max);
        Assert.Equal(new Uri("https://github.com/seoseungkwan/seoseungkwanapp/releases/download/helper-v0.19.0/precheck-helper-0.19.0.zip"), transport.Calls[1].Url);
        Assert.Equal(20 * 1024 * 1024, transport.Calls[1].Max);
    }

    [Fact(DisplayName = "AC-10808.4 넘겨주기는 허용 host 안에서 손으로 따라가고(301·302·303·307·308, 상대 주소 포함) 다섯 번까지 된다")]
    public void FollowsAllowedRedirects()
    {
        var transport = new ScriptedTransport(
            Redirect(302, "https://objects.githubusercontent.com/a?x=1"),
            Redirect(301, "/b"),
            Redirect(303, "https://release-assets.githubusercontent.com/c"),
            Redirect(307, "https://github.com/d"),
            Redirect(308, "https://n-medi.vercel.app/e"),
            Ok("다섯 번 넘겨받은 몸통"));

        var body = new UpdateDownloader(transport).Fetch(UpdateManifest.ZipUrl("0.19.0"), UpdateHosts.ZipMaxBytes);

        Assert.Equal("다섯 번 넘겨받은 몸통", Encoding.UTF8.GetString(body));
        Assert.Equal(new[]
        {
            UpdateManifest.ZipUrl("0.19.0"),
            "https://objects.githubusercontent.com/a?x=1",
            "https://objects.githubusercontent.com/b",
            "https://release-assets.githubusercontent.com/c",
            "https://github.com/d",
            "https://n-medi.vercel.app/e",
        }, transport.Calls.Select(c => c.Url.AbsoluteUri));
        Assert.All(transport.Calls, c => Assert.Equal(UpdateHosts.ZipMaxBytes, c.Max));
    }

    [Fact(DisplayName = "AC-10808.4 여섯 번째 넘겨주기에서 멈춘다(E-UPDATE-HOST, 일곱 번째 주소에는 가지 않는다)")]
    public void SixthRedirectStops()
    {
        var transport = new ScriptedTransport(Enumerable.Range(0, 6).Select(i => Redirect(302, "https://github.com/hop" + i)).ToArray());

        Assert.Equal(UpdateRunErrors.Host, Code(() => new UpdateDownloader(transport).Fetch(UpdateHosts.ManifestUrl, UpdateHosts.ManifestMaxBytes)));
        Assert.Equal(6, transport.Calls.Count);
    }

    [Theory(DisplayName = "AC-10808.4 넘겨주기가 허용 밖(다른 host · 닮은 이름 · http · 다른 번호 · 사용자 정보 · IP)으로 가면 그 주소에 가지 않고 멈춘다")]
    [InlineData("https://evil.example/zip")]
    [InlineData("https://github.com.evil.example/zip")]
    [InlineData("https://evilgithub.com/zip")]
    [InlineData("http://github.com/zip")]
    [InlineData("https://github.com:8443/zip")]
    [InlineData("https://user:pw@github.com/zip")]
    [InlineData("https://140.82.112.3/zip")]
    [InlineData("ftp://github.com/zip")]
    [InlineData("//evil.example/zip")]
    public void RedirectOffListStops(string location)
    {
        var transport = new ScriptedTransport(Redirect(302, location), Ok("가면 안 되는 곳"));

        Assert.Equal(UpdateRunErrors.Host, Code(() => new UpdateDownloader(transport).Fetch(UpdateHosts.ManifestUrl, UpdateHosts.ManifestMaxBytes)));
        Assert.Single(transport.Calls);
    }

    [Theory(DisplayName = "AC-10808.4 처음 주소가 https 허용 host가 아니면 연결하지 않는다(E-UPDATE-HOST)")]
    [InlineData("http://n-medi.vercel.app/helper-update/latest.json")]
    [InlineData("https://seoseungkwanapp.vercel.app/helper-update/latest.json")]
    [InlineData("https://127.0.0.1/helper-update/latest.json")]
    [InlineData("not a url")]
    [InlineData("")]
    public void StartOffListNeverConnects(string url)
    {
        var transport = new ScriptedTransport(Ok("가면 안 되는 곳"));

        Assert.Equal(UpdateRunErrors.Host, Code(() => new UpdateDownloader(transport).Fetch(url, UpdateHosts.ManifestMaxBytes)));
        Assert.Empty(transport.Calls);
    }

    [Theory(DisplayName = "AC-10808.4 200도 넘겨주기도 아닌 답(404 · 500 · 304 · 204)과 Location 없는 넘겨주기는 멈춘다")]
    [InlineData(404, null)]
    [InlineData(500, null)]
    [InlineData(304, null)]
    [InlineData(204, null)]
    [InlineData(302, null)]
    [InlineData(302, "  ")]
    public void OtherStatusStops(int status, string? location)
    {
        var transport = new ScriptedTransport(Redirect(status, location), Ok("다음"));

        var code = Code(() => new UpdateDownloader(transport).Fetch(UpdateHosts.ManifestUrl, UpdateHosts.ManifestMaxBytes));

        Assert.True(code == UpdateRunErrors.Net || code == UpdateRunErrors.Host, code);
        Assert.Single(transport.Calls);
    }

    [Fact(DisplayName = "AC-10808.4 관이 한도보다 큰 몸통을 돌려줘도 받는 쪽이 한 번 더 보고 E-UPDATE-SIZE로 멈춘다")]
    public void OversizedBodyRejected()
    {
        var transport = new ScriptedTransport((_, max) => new UpdateReply(200, null, new byte[max + 1]));

        Assert.Equal(UpdateRunErrors.Size, Code(() => new UpdateDownloader(transport).Fetch(UpdateHosts.ManifestUrl, UpdateHosts.ManifestMaxBytes)));
    }

    [Fact(DisplayName = "AC-10808.4 관의 오류 번호(연결 안 됨 · 크기 넘음)는 그대로 올라온다")]
    public void TransportCodesPassThrough()
    {
        var net = new ScriptedTransport((_, _) => throw new UpdateFetchException(UpdateRunErrors.Net));
        Assert.Equal(UpdateRunErrors.Net, Code(() => new UpdateDownloader(net).Manifest()));

        var size = new ScriptedTransport((_, _) => throw new UpdateFetchException(UpdateRunErrors.Size));
        Assert.Equal(UpdateRunErrors.Size, Code(() => new UpdateDownloader(size).Manifest()));
    }

    // ── 진짜 HTTP 관 (127.0.0.1 가짜 서버) ─────────────────────────

    private static UpdateHttpTransport Http(FakeHttp server, TimeSpan? limit = null) =>
        new UpdateHttpTransport(server.Route, limit ?? TimeSpan.FromSeconds(10));

    [Fact(DisplayName = "AC-10808.4 진짜 HTTP: GET 한 번, User-Agent PrecheckHelper/<판>, 넘겨주기(302)를 스스로 따라가지 않고 번호와 Location을 돌려준다")]
    public void HttpDoesNotAutoRedirect()
    {
        using var server = new FakeHttp(
            FakeHttp.Response(302, "Found", new byte[0], "Location: https://objects.githubusercontent.com/x"),
            FakeHttp.Response(200, "OK", Encoding.UTF8.GetBytes("따라가면 안 됨")));

        var reply = Http(server).Get(new Uri(UpdateHosts.ManifestUrl), UpdateHosts.ManifestMaxBytes);

        Assert.Equal(302, reply.Status);
        Assert.Equal("https://objects.githubusercontent.com/x", reply.Location);
        Assert.Equal(1, server.Accepted);
        var head = Assert.Single(server.Received);
        Assert.StartsWith("GET /helper-update/latest.json HTTP/1.1\r\n", head, StringComparison.Ordinal);
        Assert.Contains("\r\nUser-Agent: PrecheckHelper/" + HelperVersion.Value + "\r\n", head, StringComparison.Ordinal);
        Assert.Equal("PrecheckHelper/" + HelperVersion.Value, UpdateHttpTransport.UserAgent);
    }

    [Fact(DisplayName = "AC-10808.4 진짜 HTTP: 200이면 몸통을 한도까지 읽어 돌려준다")]
    public void HttpReadsBody()
    {
        var body = Encoding.UTF8.GetBytes("{\"version\":\"0.19.0\"}");
        using var server = new FakeHttp(FakeHttp.Response(200, "OK", body));

        var reply = Http(server).Get(new Uri(UpdateHosts.ManifestUrl), UpdateHosts.ManifestMaxBytes);

        Assert.Equal(200, reply.Status);
        Assert.Equal(body, reply.Body);
    }

    [Fact(DisplayName = "AC-10808.4 진짜 HTTP: Content-Length가 한도를 넘거나, 길이 없이 보낸 몸통이 한도를 넘으면 E-UPDATE-SIZE")]
    public void HttpSizeCaps()
    {
        using (var server = new FakeHttp(FakeHttp.Response(200, "OK", new byte[1025])))
        {
            Assert.Equal(UpdateRunErrors.Size, Code(() => Http(server).Get(new Uri(UpdateHosts.ManifestUrl), 1024)));
        }
        using (var server = new FakeHttp(FakeHttp.Unsized(new byte[4096])))
        {
            Assert.Equal(UpdateRunErrors.Size, Code(() => Http(server).Get(new Uri(UpdateHosts.ManifestUrl), 1024)));
        }
        using (var server = new FakeHttp(FakeHttp.Unsized(new byte[1024])))
        {
            Assert.Equal(1024, Http(server).Get(new Uri(UpdateHosts.ManifestUrl), 1024).Body.Length);
        }
    }

    [Theory(DisplayName = "AC-10808.4 진짜 HTTP: 허용 밖 주소는 연결하지 않는다(E-UPDATE-HOST)")]
    [InlineData("http://n-medi.vercel.app/helper-update/latest.json")]
    [InlineData("https://evil.example/helper-update/latest.json")]
    public void HttpRefusesOffList(string url)
    {
        using var server = new FakeHttp(FakeHttp.Response(200, "OK", new byte[1]));

        Assert.Equal(UpdateRunErrors.Host, Code(() => Http(server).Get(new Uri(url), 1024)));
        Assert.Equal(0, server.Accepted);
    }

    [Fact(DisplayName = "AC-10808.4 진짜 HTTP: 답이 시간 한도를 넘거나 연결이 안 되면 E-UPDATE-NET, 한도는 60초, TLS 1.2를 켜고 그 아래는 끈다")]
    public void HttpTimeoutAndTls()
    {
        Assert.Equal(TimeSpan.FromSeconds(60), UpdateHttpTransport.MaxTime);

        using (var slow = new FakeHttp(TimeSpan.FromSeconds(3), FakeHttp.Response(200, "OK", new byte[1])))
        {
            Assert.Equal(UpdateRunErrors.Net, Code(() => Http(slow, TimeSpan.FromMilliseconds(500)).Get(new Uri(UpdateHosts.ManifestUrl), 1024)));
        }

        var closedPort = Serve.Ports.Free();
        var refused = new UpdateHttpTransport(uri => new Uri("http://127.0.0.1:" + closedPort + uri.PathAndQuery), TimeSpan.FromSeconds(5));
        Assert.Equal(UpdateRunErrors.Net, Code(() => refused.Get(new Uri(UpdateHosts.ManifestUrl), 1024)));

        Assert.True((ServicePointManager.SecurityProtocol & SecurityProtocolType.Tls12) == SecurityProtocolType.Tls12);
        Assert.True((ServicePointManager.SecurityProtocol & SecurityProtocolType.Tls11) == 0);
        Assert.True((ServicePointManager.SecurityProtocol & SecurityProtocolType.Tls) == 0);
    }
}
