using System;
using System.Linq;
using System.Text;
using Precheck.Core.Direct;
using Precheck.Core.Protocol;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Direct;

/// <summary>RFC 6455 서버 쪽 프레임 읽기·쓰기(design.md 4.1 WsFrames, AC-10801.6).</summary>
public class WsFramesTests
{
    private static (WsConnection Connection, DuplexStream Stream) Open(byte[] incoming, bool trickle = false, int? maxMessage = null)
    {
        var stream = new DuplexStream(incoming, trickle);
        var connection = maxMessage.HasValue ? new WsConnection(stream, maxMessage.Value) : new WsConnection(stream);
        return (connection, stream);
    }

    private static ServerFrame SingleClose(DuplexStream stream)
    {
        var frame = Assert.Single(Server.Frames(stream.Output.ToArray()));
        Assert.Equal(Client.Close, frame.Opcode);
        Assert.True(frame.Fin);
        return frame;
    }

    // ---- 읽기: 글 메시지 --------------------------------------------------------------------------

    [Fact(DisplayName = "AC-10801.6 MASK 켠 글 프레임 하나를 풀어 메시지 하나로 준다(길이 7·16·64비트 모두)")]
    public void ReadsMaskedTextOfAllLengthForms()
    {
        foreach (var size in new[] { 0, 1, 125, 126, 300, 65535, 65536, 70000 })
        {
            var payload = Enumerable.Range(0, size).Select(i => (byte)('a' + (i % 26))).ToArray();
            var (connection, _) = Open(Client.Frame(Client.Text, payload));

            Assert.Equal(payload, connection.ReadText());
            Assert.Null(connection.ReadText());
            Assert.Equal(WsEnd.Lost, connection.End);
        }
    }

    [Fact(DisplayName = "AC-10801.6 바이트가 하나씩 와도 프레임을 끝까지 모아 읽는다")]
    public void ReadsTrickledFrames()
    {
        var payload = Encoding.UTF8.GetBytes(new string('가', 200));
        var (connection, _) = Open(Client.Concat(Client.Frame(Client.Text, payload), Client.TextFrame("둘")), trickle: true);

        Assert.Equal(payload, connection.ReadText());
        Assert.Equal("둘", Encoding.UTF8.GetString(connection.ReadText()!));
    }

    [Fact(DisplayName = "AC-10801.6 조각(FIN 0 글 + 이어짐 … FIN 1 이어짐)을 이어 붙여 메시지 하나로 준다")]
    public void ReassemblesFragments()
    {
        var (connection, stream) = Open(Client.Concat(
            Client.TextFrame("{\"v\":1,", fin: false),
            Client.ContinuationFrame("\"id\":\"a\",", fin: false),
            Client.ContinuationFrame("\"x\":1}", fin: true),
            Client.TextFrame("next")));

        Assert.Equal("{\"v\":1,\"id\":\"a\",\"x\":1}", Encoding.UTF8.GetString(connection.ReadText()!));
        Assert.Equal("next", Encoding.UTF8.GetString(connection.ReadText()!));
        Assert.Empty(stream.Output.ToArray());
    }

    [Fact(DisplayName = "AC-10801.6 조각 사이에 온 핑에는 같은 본문의 퐁으로 바로 답하고 메시지는 그대로 이어 붙인다, 퐁은 버린다")]
    public void AnswersPingBetweenFragments()
    {
        var (connection, stream) = Open(Client.Concat(
            Client.TextFrame("ab", fin: false),
            Client.Frame(Client.Ping, new byte[] { 1, 2, 3 }),
            Client.Frame(Client.Pong, new byte[] { 9 }),
            Client.ContinuationFrame("cd", fin: true)));

        Assert.Equal("abcd", Encoding.UTF8.GetString(connection.ReadText()!));
        var pong = Assert.Single(Server.Frames(stream.Output.ToArray()));
        Assert.Equal(Client.Pong, pong.Opcode);
        Assert.True(pong.Fin);
        Assert.Equal(new byte[] { 1, 2, 3 }, pong.Payload);
    }

    // ---- 읽기: 닫기 ---------------------------------------------------------------------------------

    [Fact(DisplayName = "AC-10801.6 닫기를 받으면 같은 번호의 닫기로 답하고 끝(뒤 프레임은 읽지 않음)")]
    public void EchoesClose()
    {
        var (connection, stream) = Open(Client.Concat(Client.CloseFrame(1000), Client.TextFrame("after")));

        Assert.Null(connection.ReadText());
        Assert.Equal(WsEnd.PeerClosed, connection.End);
        Assert.Equal((ushort)1000, SingleClose(stream).CloseCode);
        Assert.Null(connection.ReadText());
        Assert.Single(Server.Frames(stream.Output.ToArray()));
    }

    [Fact(DisplayName = "AC-10801.6 번호 없는 닫기에는 번호 없는 닫기로, 4000번대 닫기에는 같은 번호로 답한다")]
    public void EchoesEmptyAndPrivateClose()
    {
        var (empty, emptyStream) = Open(Client.CloseFrame(null));
        Assert.Null(empty.ReadText());
        Assert.Empty(SingleClose(emptyStream).Payload);

        var (custom, customStream) = Open(Client.CloseFrame(4001));
        Assert.Null(custom.ReadText());
        Assert.Equal((ushort)4001, SingleClose(customStream).CloseCode);
    }

    [Fact(DisplayName = "AC-10801.6 닫기 본문이 1바이트이거나 보낼 수 없는 번호(1005·1006·999)면 1002로 닫는다")]
    public void BadCloseIsProtocolError()
    {
        foreach (var frame in new[]
                 {
                     Client.Frame(Client.Close, new byte[] { 3 }),
                     Client.CloseFrame(1005),
                     Client.CloseFrame(1006),
                     Client.CloseFrame(999),
                 })
        {
            var (connection, stream) = Open(frame);
            Assert.Null(connection.ReadText());
            Assert.Equal(WsEnd.ProtocolError, connection.End);
            Assert.Equal((ushort)1002, SingleClose(stream).CloseCode);
        }
    }

    [Fact(DisplayName = "AC-10801.6 프레임 중간에 흐름이 끊기면 닫기를 쓰지 않고 끝(Lost)")]
    public void LostMidFrame()
    {
        var whole = Client.TextFrame("hello there");
        var cut = whole.Take(whole.Length - 3).ToArray();
        var (connection, stream) = Open(cut);

        Assert.Null(connection.ReadText());
        Assert.Equal(WsEnd.Lost, connection.End);
        Assert.Empty(stream.Output.ToArray());
    }

    // ---- 읽기: 규칙 어김 ----------------------------------------------------------------------------

    [Fact(DisplayName = "AC-10801.6 바이너리 프레임은 받지 않고 1003으로 닫는다")]
    public void BinaryIsUnsupported()
    {
        var (connection, stream) = Open(Client.Concat(Client.Frame(Client.Binary, new byte[] { 1, 2 }), Client.TextFrame("x")));

        Assert.Null(connection.ReadText());
        Assert.Equal(WsEnd.Unsupported, connection.End);
        Assert.Equal((ushort)1003, SingleClose(stream).CloseCode);
        Assert.Null(connection.ReadText());
    }

    [Fact(DisplayName = "AC-10801.6 MASK 없는 클라이언트 프레임은 1002로 닫는다")]
    public void UnmaskedIsProtocolError()
    {
        var (connection, stream) = Open(Client.Frame(Client.Text, Encoding.UTF8.GetBytes("x"), mask: false));

        Assert.Null(connection.ReadText());
        Assert.Equal(WsEnd.ProtocolError, connection.End);
        Assert.Equal((ushort)1002, SingleClose(stream).CloseCode);
    }

    [Fact(DisplayName = "AC-10801.6 RSV 비트·모르는 opcode·FIN 0 제어·125바이트 넘는 제어·시작 없는 이어짐·조각 중 새 글·64비트 길이 맨 위 비트는 1002")]
    public void ProtocolErrors()
    {
        var cases = new[]
        {
            Client.Frame(Client.Text, Encoding.UTF8.GetBytes("x"), rsv: 4),
            Client.Frame(Client.Text, Encoding.UTF8.GetBytes("x"), rsv: 1),
            Client.Frame(0x3, new byte[] { 1 }),
            Client.Frame(0xB, new byte[] { 1 }),
            Client.Frame(Client.Ping, new byte[] { 1 }, fin: false),
            Client.Frame(Client.Ping, new byte[126]),
            Client.ContinuationFrame("x", fin: true),
            Client.Concat(Client.TextFrame("a", fin: false), Client.TextFrame("b")),
            Client.Concat(Client.TextFrame("a", fin: false), Client.Frame(Client.Binary, new byte[] { 1 })),
            Client.RawLength64(Client.Text, new byte[] { 0x80, 0, 0, 0, 0, 0, 0, 1 }),
        };
        foreach (var incoming in cases)
        {
            var (connection, stream) = Open(incoming);
            Assert.Null(connection.ReadText());
            Assert.Equal(WsEnd.ProtocolError, connection.End);
            Assert.Equal((ushort)1002, SingleClose(stream).CloseCode);
        }
    }

    [Fact(DisplayName = "AC-10801.6 한 메시지 한도는 네이티브와 같은 64MiB(Framing.MaxIncoming)")]
    public void MessageLimitMatchesNative()
    {
        Assert.Equal(64 * 1024 * 1024, WsFrames.MaxMessage);
        Assert.Equal(Framing.MaxIncoming, WsFrames.MaxMessage);
    }

    [Fact(DisplayName = "AC-10801.6 한도를 넘는 길이는 본문을 읽지 않고 1009로 닫는다(64MiB + 1, 64비트 아주 큰 값)")]
    public void TooBigByHeader()
    {
        foreach (var length in new[] { (long)WsFrames.MaxMessage + 1, long.MaxValue })
        {
            // 본문 없이 머리만 보낸다: 본문을 읽으려 하면 흐름이 끝나 Lost가 된다
            var (connection, stream) = Open(Client.Header(Client.Text, length));
            Assert.Null(connection.ReadText());
            Assert.Equal(WsEnd.TooBig, connection.End);
            Assert.Equal((ushort)1009, SingleClose(stream).CloseCode);
        }
    }

    [Fact(DisplayName = "AC-10801.6 한도는 조각을 합친 길이로 잰다: 한도와 같으면 받고 1바이트라도 넘으면 1009")]
    public void LimitCountsFragments()
    {
        var (exact, _) = Open(Client.Concat(
            Client.Frame(Client.Text, new byte[60], fin: false),
            Client.Frame(Client.Continuation, new byte[40])), maxMessage: 100);
        Assert.Equal(100, exact.ReadText()!.Length);

        var (single, _) = Open(Client.Frame(Client.Text, new byte[100]), maxMessage: 100);
        Assert.Equal(100, single.ReadText()!.Length);

        var (over, overStream) = Open(Client.Concat(
            Client.Frame(Client.Text, new byte[60], fin: false),
            Client.Header(Client.Continuation, 41, fin: true)), maxMessage: 100);
        Assert.Null(over.ReadText());
        Assert.Equal(WsEnd.TooBig, over.End);
        Assert.Equal((ushort)1009, SingleClose(overStream).CloseCode);
    }

    // ---- 쓰기 -------------------------------------------------------------------------------------

    [Fact(DisplayName = "AC-10801.6 서버 글 프레임은 MASK 없이 FIN 1, 길이는 125까지 7비트·65535까지 16비트·그 위 64비트")]
    public void WritesTextFrameLengths()
    {
        Assert.Equal(new byte[] { 0x81, 0 }, WsFrames.Text(new byte[0]));
        Assert.Equal(new byte[] { 0x81, 125 }, WsFrames.Text(new byte[125]).Take(2).ToArray());
        Assert.Equal(new byte[] { 0x81, 126, 0x00, 0x7E }, WsFrames.Text(new byte[126]).Take(4).ToArray());
        Assert.Equal(new byte[] { 0x81, 126, 0xFF, 0xFF }, WsFrames.Text(new byte[65535]).Take(4).ToArray());
        Assert.Equal(new byte[] { 0x81, 127, 0, 0, 0, 0, 0, 1, 0, 0 }, WsFrames.Text(new byte[65536]).Take(10).ToArray());

        foreach (var size in new[] { 0, 125, 126, 65535, 65536 })
        {
            var payload = Enumerable.Range(0, size).Select(i => (byte)i).ToArray();
            var frame = Assert.Single(Server.Frames(WsFrames.Text(payload)));
            Assert.Equal(payload, frame.Payload);
        }
    }

    [Fact(DisplayName = "AC-10801.6 SendText는 글 프레임 하나를 쓰고, 닫기를 보낸 뒤에는 쓰지 않는다(false)")]
    public void SendTextThenClose()
    {
        var (connection, stream) = Open(new byte[0]);

        Assert.True(connection.SendText(Encoding.UTF8.GetBytes("하나")));
        connection.Close(WsFrames.CloseNormal);
        connection.Close(WsFrames.CloseNormal);
        Assert.False(connection.SendText(Encoding.UTF8.GetBytes("둘")));

        var frames = Server.Frames(stream.Output.ToArray());
        Assert.Equal(2, frames.Count);
        Assert.Equal("하나", frames[0].Text);
        Assert.Equal(Client.Close, frames[1].Opcode);
        Assert.Equal((ushort)1000, frames[1].CloseCode);
        Assert.Equal(WsEnd.ClosedByUs, connection.End);
        Assert.Null(connection.ReadText());
    }

    [Fact(DisplayName = "AC-10801.6 끊긴 연결에 쓰기는 던지지 않고 false로 조용히 버린다(닫기도 마찬가지)")]
    public void WritesToBrokenStreamAreSwallowed()
    {
        var (connection, stream) = Open(new byte[0]);
        stream.FailWrites = true;

        Assert.False(connection.SendText(Encoding.UTF8.GetBytes("x")));
        Assert.False(connection.SendText(Encoding.UTF8.GetBytes("y")));
        connection.Close(WsFrames.CloseNormal);

        stream.FailWrites = false;
        Assert.False(connection.SendText(Encoding.UTF8.GetBytes("z")));
        Assert.Empty(stream.Output.ToArray());
    }

    [Fact(DisplayName = "AC-10801.6 WsSink는 답 하나를 글 프레임 하나로 쓰고, 네이티브와 같이 1,000,000바이트(머리 4 포함) 넘는 답은 던진다")]
    public void SinkWritesOneFramePerReply()
    {
        var (connection, stream) = Open(new byte[0]);
        var sink = new WsSink(connection);

        sink.Send(Envelope.Error("a-1", "E-HELPER-BAD-MESSAGE"));
        sink.Send(Envelope.Progress("a-1", 1, 2));
        sink.Send(new byte[Framing.MaxOutgoing - Framing.HeaderSize]);
        Assert.Throws<ArgumentException>(() => sink.Send(new byte[Framing.MaxOutgoing - Framing.HeaderSize + 1]));

        var frames = Server.Frames(stream.Output.ToArray());
        Assert.Equal(3, frames.Count);
        Assert.All(frames, f => Assert.True(f.Fin && f.Opcode == Client.Text));
        Assert.Equal(Envelope.Error("a-1", "E-HELPER-BAD-MESSAGE"), frames[0].Payload);
        Assert.Equal(Envelope.Progress("a-1", 1, 2), frames[1].Payload);
    }

    [Fact(DisplayName = "AC-10801.8 WsSink는 끊긴 연결에 쓰면 ReplyGoneException(IOException 아님 — bit.input은 닫힘으로 보지 않는다)을 던지고 아무것도 쓰지 않는다")]
    public void SinkThrowsReplyGoneOnBrokenConnection()
    {
        var (connection, stream) = Open(new byte[0]);
        stream.FailWrites = true;
        var sink = new WsSink(connection);

        Assert.Throws<ReplyGoneException>(() => sink.Send(Envelope.Progress("a-1", 1, 2)));
        Assert.Throws<ReplyGoneException>(() => sink.Send(Envelope.Progress("a-1", 2, 2)));
        Assert.Empty(stream.Output.ToArray());
        Assert.False(typeof(System.IO.IOException).IsAssignableFrom(typeof(ReplyGoneException)));
        Assert.False(typeof(ObjectDisposedException).IsAssignableFrom(typeof(ReplyGoneException)));
    }
}
