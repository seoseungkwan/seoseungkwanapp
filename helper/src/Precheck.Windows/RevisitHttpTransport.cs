using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Runtime.CompilerServices;
using System.Text;
using Precheck.Core.Revisit;

// 시험(Precheck.Windows.Tests)만 리비짓 주소를 이 PC 안 가짜 서버로 돌리는 만들기 길을 쓴다. 도우미는 공개 만들기 길(주소 그대로)만 쓴다
[assembly: InternalsVisibleTo("Precheck.Windows.Tests")]

namespace Precheck.Windows;

/// <summary>
/// 리비짓 Open API HTTP 한 번(spec revisit-sync AC-9712.5, design.md 3-10): HttpWebRequest, TLS 1.2(1.2 아래는 끔), 넘겨받기는 따라가지 않는다
/// (AllowAutoRedirect = false — 3xx는 번호 그대로 돌려주고 RevisitApi가 E-REVISIT-FAILED로 본다), 한 번에 60초.
/// 보내기 전에 RevisitUrls.IsAllowed로 주소를 다시 본다: https://api.re-visit.kr(기본 포트)의 정해 둔 경로가 아니면 연결하지 않고 E-REVISIT-FAILED.
/// 답 번호가 4xx·5xx여도 던지지 않고 돌려준다(번호 → 오류·다시 하기는 RevisitApi). 연결이 안 되거나 60초가 넘으면 E-REVISIT-NET.
/// 열쇠·토큰(머리)·보낸 글·받은 글은 어디에도 적지 않고 예외에도 싣지 않는다(번호만).
/// </summary>
public sealed class RevisitHttpTransport : IRevisitTransport
{
    /// <summary>HTTP 한 번의 가장 긴 시간(연결 · 보내기 · 답 받기 모두).</summary>
    public static readonly TimeSpan MaxTime = TimeSpan.FromSeconds(60);

    /// <summary>답 글 한도(리비짓 답은 몇 KB). 넘으면 E-REVISIT-FAILED.</summary>
    public const int MaxBody = 1024 * 1024;

    private static readonly UTF8Encoding Utf8 = new UTF8Encoding(false);

#pragma warning disable CS0618 // SSL3를 끄려고 이름을 쓴다
    private const SecurityProtocolType BelowTls12 = SecurityProtocolType.Ssl3 | SecurityProtocolType.Tls | SecurityProtocolType.Tls11;
#pragma warning restore CS0618

    private readonly Func<string, string> route;
    private readonly TimeSpan limit;

    public RevisitHttpTransport() : this(url => url, MaxTime) { }

    /// <summary>시험용: 막기를 지난 리비짓 주소를 route로 돌려(127.0.0.1 가짜 서버) 보내고, 한도를 짧게 둔다.</summary>
    internal RevisitHttpTransport(Func<string, string> route, TimeSpan limit)
    {
        this.route = route ?? throw new ArgumentNullException(nameof(route));
        if (limit <= TimeSpan.Zero || limit > MaxTime) throw new ArgumentOutOfRangeException(nameof(limit));
        this.limit = limit;
    }

    public RevisitHttpReply Send(RevisitHttpRequest request)
    {
        if (request == null) throw new ArgumentNullException(nameof(request));
        if (!RevisitUrls.IsAllowed(request.Url)) throw new RevisitException(RevisitErrors.Failed);
        if (request.Method != "GET" && request.Method != "POST") throw new RevisitException(RevisitErrors.Failed);

        var watch = Stopwatch.StartNew();
        ServicePointManager.SecurityProtocol = (ServicePointManager.SecurityProtocol | SecurityProtocolType.Tls12) & ~BelowTls12;

        HttpWebRequest web;
        try
        {
            web = (HttpWebRequest)WebRequest.Create(route(request.Url));
        }
        catch (Exception e) when (e is UriFormatException || e is NotSupportedException || e is InvalidCastException || e is ArgumentException)
        {
            throw new RevisitException(RevisitErrors.Failed);
        }
        var ms = Milliseconds(limit);
        web.Method = request.Method;
        web.AllowAutoRedirect = false;
        web.Timeout = ms;
        web.ReadWriteTimeout = ms;
        web.KeepAlive = false;
        web.ServicePoint.Expect100Continue = false;
        web.Accept = "application/json";
        web.UserAgent = "PrecheckHelper";
        web.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
        var contentType = "application/json; charset=utf-8";
        foreach (var header in request.Headers)
        {
            if (string.Equals(header.Key, "Content-Type", StringComparison.OrdinalIgnoreCase))
            {
                contentType = header.Value;
                continue;
            }
            try
            {
                // 줄바꿈·제어 글자가 든 값, 고칠 수 없는 머리(Host·Content-Length 등)는 ArgumentException → 보내지 않음
                web.Headers[header.Key] = header.Value;
            }
            catch (ArgumentException)
            {
                throw new RevisitException(RevisitErrors.Failed);
            }
        }

        HttpWebResponse response;
        try
        {
            if (request.Body != null)
            {
                var bytes = Utf8.GetBytes(request.Body);
                web.ContentType = contentType;
                web.ContentLength = bytes.Length;
                using (var body = web.GetRequestStream()) body.Write(bytes, 0, bytes.Length);
            }
            else if (request.Method == "POST")
            {
                // 토큰 받기: 몸통 없음(Content-Length: 0)
                web.ContentLength = 0;
            }
            response = (HttpWebResponse)web.GetResponse();
        }
        catch (WebException e) when (e.Response is HttpWebResponse answered)
        {
            response = answered;
        }
        catch (Exception e) when (e is WebException || e is IOException)
        {
            throw new RevisitException(RevisitErrors.Net);
        }
        catch (Exception e) when (e is ProtocolViolationException || e is InvalidOperationException || e is NotSupportedException || e is ArgumentException)
        {
            throw new RevisitException(RevisitErrors.Failed);
        }

        using (response)
        {
            try
            {
                return new RevisitHttpReply
                {
                    Status = (int)response.StatusCode,
                    RetryAfter = response.Headers["Retry-After"],
                    Body = ReadBody(response, watch),
                };
            }
            catch (Exception e) when (e is WebException || e is IOException)
            {
                throw new RevisitException(RevisitErrors.Net);
            }
        }
    }

    private string ReadBody(HttpWebResponse response, Stopwatch watch)
    {
        using (var stream = response.GetResponseStream())
        using (var copy = new MemoryStream())
        {
            if (stream == null) return "";
            var buffer = new byte[16 * 1024];
            int read;
            while ((read = stream.Read(buffer, 0, buffer.Length)) > 0)
            {
                if (watch.Elapsed > limit) throw new RevisitException(RevisitErrors.Net);
                if (copy.Length + read > MaxBody) throw new RevisitException(RevisitErrors.Failed);
                copy.Write(buffer, 0, read);
            }
            return Utf8.GetString(copy.ToArray());
        }
    }

    private static int Milliseconds(TimeSpan time) => (int)Math.Max(1, Math.Min(int.MaxValue, Math.Ceiling(time.TotalMilliseconds)));
}
