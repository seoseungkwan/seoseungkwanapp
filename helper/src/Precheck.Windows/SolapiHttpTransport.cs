using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Text;
using Precheck.Core.Kakao;

namespace Precheck.Windows;

/// <summary>
/// 솔라피 HTTP 한 번(spec kakao-alimtalk AC-11313.2, design.md 3-6): HttpWebRequest, TLS 1.2(1.2 아래는 끔), 넘겨주기는 따라가지 않는다
/// (3xx는 번호 그대로 돌려주고 SolapiApi가 E-KAKAO-FAILED로 본다), 연결부터 답 글 끝까지 30초.
/// 보내기 전에 SolapiUrls.IsAllowed로 방법과 주소를 다시 본다: 정해 둔 꼴이 아니면 연결하지 않고 E-KAKAO-FAILED.
/// 답 번호가 4xx·5xx여도 던지지 않고 돌려준다(번호 → 오류는 SolapiApi). 연결이 안 되거나 끊기거나 30초가 넘으면 E-KAKAO-NET.
/// 문자 보내기(POST)는 어떤 때도 저절로 다시 나가지 않는다: 연결을 이어 쓰지 않고, 보낸 몸통을 쥐고 있지 않아 .NET이 되풀이할 수 없다.
/// 열쇠(머리)·보낸 글·받은 글은 어디에도 적지 않고 예외에도 싣지 않는다(번호만).
/// </summary>
public sealed class SolapiHttpTransport : ISolapiTransport
{
    /// <summary>HTTP 한 번의 가장 긴 시간(연결 · 보내기 · 답 받기 모두).</summary>
    public static readonly TimeSpan MaxTime = SolapiApi.RequestTimeout;

    /// <summary>답 글 한도(문구 목록 한 쪽 100개가 가장 크다). 넘으면 E-KAKAO-FAILED.</summary>
    public const int MaxBody = 1024 * 1024;

    private static readonly UTF8Encoding Utf8 = new UTF8Encoding(false);

#pragma warning disable CS0618 // SSL3를 끄려고 이름을 쓴다
    private const SecurityProtocolType BelowTls12 = SecurityProtocolType.Ssl3 | SecurityProtocolType.Tls | SecurityProtocolType.Tls11;
#pragma warning restore CS0618

    private readonly Func<string, string> route;
    private readonly TimeSpan limit;

    public SolapiHttpTransport() : this(url => url, MaxTime) { }

    /// <summary>시험용: 막기를 지난 솔라피 주소를 route로 돌려(127.0.0.1 가짜 서버) 보내고, 한도를 짧게 둔다.</summary>
    internal SolapiHttpTransport(Func<string, string> route, TimeSpan limit)
    {
        this.route = route ?? throw new ArgumentNullException(nameof(route));
        if (limit <= TimeSpan.Zero || limit > MaxTime) throw new ArgumentOutOfRangeException(nameof(limit));
        this.limit = limit;
    }

    public SolapiHttpReply Send(SolapiHttpRequest request)
    {
        if (request == null) throw new ArgumentNullException(nameof(request));
        if (!SolapiUrls.IsAllowed(request.Method, request.Url)) throw new KakaoException(KakaoErrors.Failed);

        var watch = Stopwatch.StartNew();
        ServicePointManager.SecurityProtocol = (ServicePointManager.SecurityProtocol | SecurityProtocolType.Tls12) & ~BelowTls12;
        var web = Prepare(request);

        HttpWebResponse response;
        try
        {
            if (request.Body != null)
            {
                var bytes = Utf8.GetBytes(request.Body);
                web.ContentLength = bytes.Length;
                using (var body = web.GetRequestStream()) body.Write(bytes, 0, bytes.Length);
            }
            else if (request.Method == "POST")
            {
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
            throw new KakaoException(KakaoErrors.Net);
        }
        catch (Exception e) when (e is ProtocolViolationException || e is InvalidOperationException || e is NotSupportedException || e is ArgumentException)
        {
            throw new KakaoException(KakaoErrors.Failed);
        }

        using (response)
        {
            try
            {
                return new SolapiHttpReply { Status = (int)response.StatusCode, Body = ReadBody(response, watch) };
            }
            catch (Exception e) when (e is WebException || e is IOException)
            {
                throw new KakaoException(KakaoErrors.Net);
            }
        }
    }

    private HttpWebRequest Prepare(SolapiHttpRequest request)
    {
        try
        {
            var web = (HttpWebRequest)WebRequest.Create(route(request.Url));
            web.Method = request.Method;
            web.AllowAutoRedirect = false;
            web.Timeout = Milliseconds(limit);
            web.ReadWriteTimeout = Milliseconds(limit);
            web.KeepAlive = false;
            web.AllowWriteStreamBuffering = false;
            web.ServicePoint.Expect100Continue = false;
            web.Accept = "application/json";
            web.UserAgent = "PrecheckHelper";
            foreach (var header in request.Headers)
            {
                // 줄바꿈·제어 글자가 든 값, 고칠 수 없는 머리(Host·Content-Length 등)는 ArgumentException → 보내지 않음
                if (string.Equals(header.Key, "Content-Type", StringComparison.OrdinalIgnoreCase)) web.ContentType = header.Value;
                else web.Headers[header.Key] = header.Value;
            }
            return web;
        }
        catch (Exception e) when (e is UriFormatException || e is NotSupportedException || e is InvalidCastException || e is ArgumentException)
        {
            throw new KakaoException(KakaoErrors.Failed);
        }
    }

    private string ReadBody(HttpWebResponse response, Stopwatch watch)
    {
        using (var stream = response.GetResponseStream())
        using (var copy = new MemoryStream())
        {
            if (stream == null) return "";
            var buffer = new byte[16 * 1024];
            while (true)
            {
                // 머리를 기다리며 쓴 시간을 뺀 나머지만 기다린다
                var left = limit - watch.Elapsed;
                if (left <= TimeSpan.Zero) throw new KakaoException(KakaoErrors.Net);
                if (stream.CanTimeout) stream.ReadTimeout = Milliseconds(left);
                var read = stream.Read(buffer, 0, buffer.Length);
                if (read <= 0) break;
                if (copy.Length + read > MaxBody) throw new KakaoException(KakaoErrors.Failed);
                copy.Write(buffer, 0, read);
            }
            return Utf8.GetString(copy.ToArray());
        }
    }

    private static int Milliseconds(TimeSpan time) => (int)Math.Max(1, Math.Min(int.MaxValue, Math.Ceiling(time.TotalMilliseconds)));
}
