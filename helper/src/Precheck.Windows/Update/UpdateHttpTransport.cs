using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using Precheck.Core.Protocol;
using Precheck.Core.Update;

namespace Precheck.Windows.Update;

/// <summary>
/// 새 판 HTTP 한 번(spec helper-direct AC-10808.4, design.md 7.2): HttpWebRequest GET, TLS 1.2(1.2 아래는 끔), 자동 넘겨주기 끔
/// (3xx는 번호 · Location 그대로), 연결 · 답 · 몸통 읽기 모두 합쳐 60초, User-Agent <c>PrecheckHelper/&lt;판&gt;</c>.
/// 보내기 전에 <see cref="UpdateHosts.IsAllowed(Uri)"/>로 주소를 다시 본다(아니면 연결하지 않고 E-UPDATE-HOST).
/// 몸통은 200일 때만 읽고, Content-Length나 실제 읽은 양이 한도를 넘으면 E-UPDATE-SIZE. 받은 내용은 어디에도 적지 않는다.
/// </summary>
public sealed class UpdateHttpTransport : IUpdateTransport
{
    /// <summary>HTTP 한 번의 가장 긴 시간.</summary>
    public static readonly TimeSpan MaxTime = TimeSpan.FromSeconds(60);

#pragma warning disable CS0618 // SSL3를 끄려고 이름을 쓴다
    private const SecurityProtocolType BelowTls12 = SecurityProtocolType.Ssl3 | SecurityProtocolType.Tls | SecurityProtocolType.Tls11;
#pragma warning restore CS0618

    private readonly Func<Uri, Uri> route;
    private readonly TimeSpan limit;
    private readonly string userAgent = UserAgent;

    public UpdateHttpTransport() : this(uri => uri, MaxTime) { }

    /// <summary>의사랑 도우미처럼 다른 프로그램이 쓸 때: 요청 머리 User-Agent만 다르다.</summary>
    public UpdateHttpTransport(string userAgent) : this()
    {
        this.userAgent = userAgent ?? throw new ArgumentNullException(nameof(userAgent));
    }

    /// <summary>시험용: 검사를 지난 주소를 route로 돌려(127.0.0.1 가짜 서버) 보내고, 한도를 짧게 둔다.</summary>
    internal UpdateHttpTransport(Func<Uri, Uri> route, TimeSpan limit)
    {
        this.route = route ?? throw new ArgumentNullException(nameof(route));
        if (limit <= TimeSpan.Zero || limit > MaxTime) throw new ArgumentOutOfRangeException(nameof(limit));
        this.limit = limit;
    }

    /// <summary>요청 머리 User-Agent.</summary>
    public static string UserAgent => "PrecheckHelper/" + HelperVersion.Value;

    public UpdateReply Get(Uri url, int maxBytes)
    {
        if (url == null) throw new ArgumentNullException(nameof(url));
        if (maxBytes <= 0) throw new ArgumentOutOfRangeException(nameof(maxBytes));
        if (!UpdateHosts.IsAllowed(url)) throw new UpdateFetchException(UpdateRunErrors.Host);

        var watch = Stopwatch.StartNew();
        ServicePointManager.SecurityProtocol = (ServicePointManager.SecurityProtocol | SecurityProtocolType.Tls12) & ~BelowTls12;

        HttpWebRequest web;
        try
        {
            web = (HttpWebRequest)WebRequest.Create(route(url));
        }
        catch (Exception e) when (e is UriFormatException || e is NotSupportedException || e is InvalidCastException || e is ArgumentException)
        {
            throw new UpdateFetchException(UpdateRunErrors.Host);
        }
        var ms = Milliseconds(limit);
        web.Method = "GET";
        web.AllowAutoRedirect = false;
        web.Timeout = ms;
        web.ReadWriteTimeout = ms;
        web.KeepAlive = false;
        web.UserAgent = userAgent;
        web.Accept = "*/*";

        HttpWebResponse response;
        try
        {
            response = (HttpWebResponse)web.GetResponse();
        }
        catch (WebException e) when (e.Response is HttpWebResponse answered)
        {
            response = answered;
        }
        catch (Exception e) when (e is WebException || e is IOException || e is ProtocolViolationException || e is InvalidOperationException)
        {
            throw new UpdateFetchException(UpdateRunErrors.Net);
        }

        using (response)
        {
            var status = (int)response.StatusCode;
            var location = response.Headers[HttpResponseHeader.Location];
            if (status != 200) return new UpdateReply(status, location, null);
            if (response.ContentLength > maxBytes) throw new UpdateFetchException(UpdateRunErrors.Size);
            try
            {
                return new UpdateReply(status, location, ReadBody(response, maxBytes, watch));
            }
            catch (Exception e) when (e is WebException || e is IOException || e is ObjectDisposedException)
            {
                throw new UpdateFetchException(UpdateRunErrors.Net);
            }
        }
    }

    private byte[] ReadBody(HttpWebResponse response, int maxBytes, Stopwatch watch)
    {
        using var stream = response.GetResponseStream();
        using var copy = new MemoryStream();
        if (stream == null) return new byte[0];
        var buffer = new byte[64 * 1024];
        int read;
        while ((read = stream.Read(buffer, 0, buffer.Length)) > 0)
        {
            if (watch.Elapsed > limit) throw new UpdateFetchException(UpdateRunErrors.Net);
            if (copy.Length + read > maxBytes) throw new UpdateFetchException(UpdateRunErrors.Size);
            copy.Write(buffer, 0, read);
        }
        return copy.ToArray();
    }

    private static int Milliseconds(TimeSpan time) => (int)Math.Max(1, Math.Min(int.MaxValue, Math.Ceiling(time.TotalMilliseconds)));
}
