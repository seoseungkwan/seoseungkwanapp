using System;
using System.IO;
using System.Linq;
using System.Text;
using Precheck.Core.Direct;
using Precheck.Core.Protocol;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Direct;

/// <summary>웹소켓 여는 요청 검사(design.md 4.1 WsHandshake, AC-10801.2·.3).</summary>
public class WsHandshakeTests
{
    private static readonly CommandTable Table = CommandTable.LoadEmbedded();

    private static HandshakeResult Read(byte[] head) => WsHandshake.Read(new MemoryStream(head), Table);

    private static void AssertStatus(int status, byte[] head)
    {
        var result = Read(head);
        Assert.False(result.Ok);
        Assert.Equal(status, result.Status);
        Assert.Null(result.Accept);
    }

    // ---- 받아들이는 요청 --------------------------------------------------------------------------

    [Fact(DisplayName = "AC-10801.2 Origin이 표의 origin(https://n-medi.vercel.app)이면 101과 Sec-WebSocket-Accept(RFC 6455 보기 값)")]
    public void AcceptsMainOrigin()
    {
        Assert.Equal("https://n-medi.vercel.app", Table.Origin);
        var result = Read(Head.Ok(Table));

        Assert.True(result.Ok);
        Assert.Equal(101, result.Status);
        Assert.Equal(Head.KeyAccept, result.Accept);
    }

    [Fact(DisplayName = "AC-10801.2 Origin이 표의 oldOrigin(https://seoseungkwanapp.vercel.app)이어도 101")]
    public void AcceptsOldOrigin()
    {
        Assert.Equal("https://seoseungkwanapp.vercel.app", Table.OldOrigin);
        var result = Read(Head.With(Table, "Origin", Table.OldOrigin));

        Assert.True(result.Ok);
        Assert.Equal(101, result.Status);
    }

    [Fact(DisplayName = "AC-10801.2 101 답은 Upgrade·Connection·Sec-WebSocket-Accept만 싣고 확장(permessage-deflate)·하위 규약은 받지 않는다")]
    public void SwitchingResponseShape()
    {
        var result = Read(Head.Ok(Table));
        var text = Encoding.ASCII.GetString(WsHandshake.Response(result));

        Assert.Equal(
            "HTTP/1.1 101 Switching Protocols\r\n"
            + "Upgrade: websocket\r\n"
            + "Connection: Upgrade\r\n"
            + "Sec-WebSocket-Accept: " + Head.KeyAccept + "\r\n"
            + "\r\n",
            text);
    }

    [Fact(DisplayName = "AC-10801.2 머리 이름은 대소문자를 가리지 않고, 값 앞뒤 빈칸은 떼고, Upgrade·Connection 값은 쉼표 목록 안에서 찾는다")]
    public void HeaderNamesAndListsAreLenient()
    {
        var headers = Head.Default(Table)
            .Select(h => Head.Pair(h.Key.ToLowerInvariant(), h.Value))
            .Where(h => h.Key != "connection" && h.Key != "upgrade" && h.Key != "origin")
            .ToList();
        headers.Add(Head.Pair("CONNECTION", "keep-alive, Upgrade"));
        headers.Add(Head.Pair("Upgrade", "WebSocket"));
        headers.Add(Head.Pair("Origin", "  " + Table.Origin + "\t"));

        var result = Read(Head.Build(headers));

        Assert.True(result.Ok);
        Assert.Equal(Head.KeyAccept, result.Accept);
    }

    [Fact(DisplayName = "AC-10801.2 머리 끝(빈 줄)까지만 읽고 그 뒤 바이트(첫 프레임)는 남겨 둔다, 한 바이트씩 와도 된다")]
    public void ReadsOnlyTheHead()
    {
        var head = Head.Ok(Table);
        var stream = new DuplexStream(Client.Concat(head, Client.Hello()), trickle: true);

        var result = WsHandshake.Read(stream, Table);

        Assert.True(result.Ok);
        Assert.Equal(head.Length, stream.ReadPosition);
    }

    [Fact(DisplayName = "AC-10801.2 머리는 끝 빈 줄까지 8,192바이트까지 받고 하나라도 넘으면 400")]
    public void HeadLimitIsEightKilobytes()
    {
        Assert.Equal(8192, WsHandshake.MaxHeadBytes);
        var bare = Head.Build(Head.Default(Table).Concat(new[] { Head.Pair("X-Pad", "") }));
        var fill = WsHandshake.MaxHeadBytes - bare.Length;

        var exact = Head.Build(Head.Default(Table).Concat(new[] { Head.Pair("X-Pad", new string('a', fill)) }));
        Assert.Equal(WsHandshake.MaxHeadBytes, exact.Length);
        Assert.True(Read(exact).Ok);

        var over = Head.Build(Head.Default(Table).Concat(new[] { Head.Pair("X-Pad", new string('a', fill + 1)) }));
        AssertStatus(400, over);
    }

    [Fact(DisplayName = "AC-10801.2 쿠키 등 다른 머리 값에 0x80~0xFF 바이트가 있어도 받는다(Host·Origin은 정확히 같아야 함)")]
    public void ObsTextInOtherHeadersIsAllowed()
    {
        var headers = Head.Default(Table).Concat(new[] { Head.Pair("Cookie", "a=éÿ") });

        Assert.True(Read(Head.Build(headers)).Ok);
    }

    // ---- AC-10801.2 Origin 403 --------------------------------------------------------------------

    [Theory(DisplayName = "AC-10801.2 Origin이 origin·oldOrigin이 아니면 403")]
    [InlineData("https://evil.example")]
    [InlineData("http://n-medi.vercel.app")]
    [InlineData("https://n-medi.vercel.app/")]
    [InlineData("https://n-medi.vercel.app.evil.example")]
    [InlineData("https://n-medi.vercel.app:443")]
    [InlineData("HTTPS://N-MEDI.VERCEL.APP")]
    [InlineData("https://seoseungkwanapp.vercel.app.evil.example")]
    [InlineData("null")]
    [InlineData("chrome-extension://cmnefbmfclmjkfbnjnbfnlndlpjnihka")]
    [InlineData("")]
    public void RejectsOtherOrigins(string origin)
    {
        AssertStatus(403, Head.With(Table, "Origin", origin));
    }

    [Fact(DisplayName = "AC-10801.2 Origin 머리가 없으면 403")]
    public void RejectsMissingOrigin()
    {
        AssertStatus(403, Head.With(Table, "Origin", null));
    }

    [Fact(DisplayName = "AC-10801.2 Origin 머리가 둘이면(하나가 맞아도) 403")]
    public void RejectsDuplicateOrigin()
    {
        var headers = Head.Default(Table).Concat(new[] { Head.Pair("Origin", "https://evil.example") });
        AssertStatus(403, Head.Build(headers));

        var same = Head.Default(Table).Concat(new[] { Head.Pair("Origin", Table.Origin) });
        AssertStatus(403, Head.Build(same));
    }

    [Fact(DisplayName = "AC-10801.2 403 답은 본문 없이 닫는다(Connection: close, Content-Length: 0)")]
    public void ForbiddenResponseShape()
    {
        var result = Read(Head.With(Table, "Origin", "https://evil.example"));

        Assert.Equal(
            "HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
            Encoding.ASCII.GetString(WsHandshake.Response(result)));
    }

    // ---- AC-10801.3 Host 403 ----------------------------------------------------------------------

    [Fact(DisplayName = "AC-10801.3 Host는 정확히 127.0.0.1:47613(표의 directUrl 번호)일 때만 받는다")]
    public void HostMustBeLoopbackWithPort()
    {
        Assert.Equal(47613, Table.DirectPort);
        Assert.True(Read(Head.With(Table, "Host", "127.0.0.1:47613")).Ok);
    }

    [Theory(DisplayName = "AC-10801.3 Host가 127.0.0.1:47613이 아니면 403(남의 이름으로 우회해 들어오기 막기)")]
    [InlineData("localhost:47613")]
    [InlineData("127.0.0.1")]
    [InlineData("127.0.0.1:47614")]
    [InlineData("127.0.0.1:047613")]
    [InlineData("evil.example:47613")]
    [InlineData("127.0.0.1.evil.example:47613")]
    [InlineData("[::1]:47613")]
    [InlineData("127.0.0.2:47613")]
    [InlineData("")]
    public void RejectsOtherHosts(string host)
    {
        AssertStatus(403, Head.With(Table, "Host", host));
    }

    [Fact(DisplayName = "AC-10801.3 Host 머리가 없거나 둘이면 403")]
    public void RejectsMissingOrDuplicateHost()
    {
        AssertStatus(403, Head.With(Table, "Host", null));
        var twice = Head.Default(Table).Concat(new[] { Head.Pair("Host", "127.0.0.1:47613") });
        AssertStatus(403, Head.Build(twice));
    }

    // ---- 모양이 틀린 요청 400 ---------------------------------------------------------------------

    [Theory(DisplayName = "AC-10801.2 요청 줄이 정확히 GET / HTTP/1.1이 아니면 400")]
    [InlineData("POST / HTTP/1.1")]
    [InlineData("get / HTTP/1.1")]
    [InlineData("GET /x HTTP/1.1")]
    [InlineData("GET /?a=1 HTTP/1.1")]
    [InlineData("GET http://127.0.0.1:47613/ HTTP/1.1")]
    [InlineData("GET / HTTP/1.0")]
    [InlineData("GET  / HTTP/1.1")]
    [InlineData("GET /")]
    public void RejectsOtherRequestLines(string requestLine)
    {
        AssertStatus(400, Head.With(Table, "X-None", null, requestLine));
    }

    [Theory(DisplayName = "AC-10801.2 Upgrade·Connection·Sec-WebSocket-Version·Sec-WebSocket-Key가 틀리거나 없으면 400")]
    [InlineData("Upgrade", null)]
    [InlineData("Upgrade", "h2c")]
    [InlineData("Upgrade", "websocket2")]
    [InlineData("Connection", null)]
    [InlineData("Connection", "keep-alive")]
    [InlineData("Connection", "Upgraded")]
    [InlineData("Sec-WebSocket-Version", null)]
    [InlineData("Sec-WebSocket-Version", "8")]
    [InlineData("Sec-WebSocket-Version", "13, 8")]
    [InlineData("Sec-WebSocket-Key", null)]
    [InlineData("Sec-WebSocket-Key", "")]
    [InlineData("Sec-WebSocket-Key", "not base64 at all!!!!!==")]
    [InlineData("Sec-WebSocket-Key", "AAAAAAAAAAAAAAAAAAAA")]
    [InlineData("Sec-WebSocket-Key", "AAAAAAAAAAAAAAAAAAAAAAAAAA==")]
    [InlineData("Sec-WebSocket-Key", "dGhlIHNhbXBsZSBub25jZQ")]
    public void RejectsBadUpgradeFields(string name, string? value)
    {
        AssertStatus(400, Head.With(Table, name, value));
    }

    [Fact(DisplayName = "AC-10801.2 Sec-WebSocket-Key·Sec-WebSocket-Version이 두 줄이면 400")]
    public void RejectsDuplicateKeyOrVersion()
    {
        AssertStatus(400, Head.Build(Head.Default(Table).Concat(new[] { Head.Pair("Sec-WebSocket-Key", Head.Key) })));
        AssertStatus(400, Head.Build(Head.Default(Table).Concat(new[] { Head.Pair("Sec-WebSocket-Version", "13") })));
    }

    [Fact(DisplayName = "AC-10801.2 줄 끝이 CRLF가 아니거나(맨 LF·CR) 이름에 빈칸·콜론 없는 줄·이어 쓴 줄·제어 글자가 있으면 400")]
    public void RejectsBrokenLines()
    {
        var ok = Encoding.ASCII.GetString(Head.Ok(Table));

        AssertStatus(400, Head.Latin1(ok.Replace("Pragma: no-cache\r\n", "Pragma: no-cache\n")));
        AssertStatus(400, Head.Latin1(ok.Replace("Pragma: no-cache\r\n", "Pragma: no\rcache\r\n")));
        AssertStatus(400, Head.Latin1(ok.Replace("Pragma: no-cache\r\n", "Pragma : no-cache\r\n")));
        AssertStatus(400, Head.Latin1(ok.Replace("Pragma: no-cache\r\n", "Pragma no-cache\r\n")));
        AssertStatus(400, Head.Latin1(ok.Replace("Pragma: no-cache\r\n", "Pragma: no-cache\r\n continued\r\n")));
        AssertStatus(400, Head.Latin1(ok.Replace("Pragma: no-cache\r\n", ": no-cache\r\n")));
        AssertStatus(400, Head.Latin1(ok.Replace("Pragma: no-cache\r\n", "Pragma: no\u0000cache\r\n")));
        AssertStatus(400, Head.Latin1(ok.Replace("Pragma: no-cache\r\n", "Pragma: no\u007Fcache\r\n")));
    }

    [Fact(DisplayName = "AC-10801.2 머리가 끝나기 전에 흐름이 닫히면 받지 않는다(400)")]
    public void RejectsTruncatedHead()
    {
        var ok = Head.Ok(Table);
        var cut = new byte[ok.Length - 2];
        Buffer.BlockCopy(ok, 0, cut, 0, cut.Length);

        AssertStatus(400, cut);
        AssertStatus(400, new byte[0]);
    }

    [Fact(DisplayName = "AC-10801.2 400 답은 본문 없이 닫는다(Connection: close, Content-Length: 0)")]
    public void BadRequestResponseShape()
    {
        var result = Read(Head.With(Table, "Sec-WebSocket-Version", "8"));

        Assert.Equal(
            "HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
            Encoding.ASCII.GetString(WsHandshake.Response(result)));
    }

    [Fact(DisplayName = "AC-10801.2 Sec-WebSocket-Accept = base64(SHA1(열쇠 + 258EAFA5-E914-47DA-95CA-C5AB0DC85B11))")]
    public void AcceptValue()
    {
        Assert.Equal(Head.KeyAccept, WsHandshake.AcceptFor(Head.Key));
        Assert.Equal("258EAFA5-E914-47DA-95CA-C5AB0DC85B11", WsHandshake.Guid);
    }
}
