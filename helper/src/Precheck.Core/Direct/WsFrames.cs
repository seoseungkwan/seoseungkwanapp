using System;
using System.IO;
using Precheck.Core.Protocol;

namespace Precheck.Core.Direct;

/// <summary>
/// RFC 6455 서버 쪽 프레임 (helper-direct design.md 4.1). 서버가 쓰는 프레임은 MASK 없이 FIN 1 하나다.
/// 길이는 125까지 7비트, 65535까지 16비트, 그 위는 64비트(빅 엔디언).
/// </summary>
public static class WsFrames
{
    /// <summary>한 메시지(조각을 합친 길이) 최대 = 네이티브 메시징과 같은 64MiB.</summary>
    public const int MaxMessage = Framing.MaxIncoming;

    /// <summary>제어 프레임(닫기·핑·퐁) 본문 최대(RFC 6455 5.5).</summary>
    public const int MaxControlPayload = 125;

    public const ushort CloseNormal = 1000;
    public const ushort CloseProtocolError = 1002;
    public const ushort CloseUnsupportedData = 1003;
    public const ushort CloseTooBig = 1009;
    public const ushort CloseInternalError = 1011;
    public const ushort CloseTryAgainLater = 1013;

    internal const int OpContinuation = 0x0;
    internal const int OpText = 0x1;
    internal const int OpBinary = 0x2;
    internal const int OpClose = 0x8;
    internal const int OpPing = 0x9;
    internal const int OpPong = 0xA;

    /// <summary>글 프레임 하나(FIN 1, MASK 없음).</summary>
    public static byte[] Text(byte[] payload) => Build(OpText, payload);

    /// <summary>닫기 프레임. code가 없으면 본문 없는 닫기.</summary>
    public static byte[] Close(ushort? code) =>
        Build(OpClose, code.HasValue ? new[] { (byte)(code.Value >> 8), (byte)(code.Value & 0xFF) } : new byte[0]);

    internal static byte[] Pong(byte[] payload) => Build(OpPong, payload);

    /// <summary>보낼 수 있는 닫기 번호인가(1005·1006·1015 등 선 위에 오면 안 되는 번호는 아니다).</summary>
    internal static bool IsSendableCloseCode(int code) =>
        (code >= 1000 && code <= 1003) || (code >= 1007 && code <= 1014) || (code >= 3000 && code <= 4999);

    private static byte[] Build(int opcode, byte[] payload)
    {
        if (payload == null) throw new ArgumentNullException(nameof(payload));
        var length = payload.Length;
        var headSize = length < 126 ? 2 : length <= 0xFFFF ? 4 : 10;
        var frame = new byte[headSize + length];
        frame[0] = (byte)(0x80 | opcode);
        if (length < 126)
        {
            frame[1] = (byte)length;
        }
        else if (length <= 0xFFFF)
        {
            frame[1] = 126;
            frame[2] = (byte)(length >> 8);
            frame[3] = (byte)length;
        }
        else
        {
            frame[1] = 127;
            var value = (ulong)length;
            for (var i = 0; i < 8; i++) frame[2 + i] = (byte)(value >> (56 - 8 * i));
        }
        Buffer.BlockCopy(payload, 0, frame, headSize, length);
        return frame;
    }
}

/// <summary>연결이 어떻게 끝났나. Open = 아직 열림.</summary>
public enum WsEnd
{
    Open,

    /// <summary>상대가 닫기를 보내 같은 닫기로 답했다.</summary>
    PeerClosed,

    /// <summary>흐름이 끝나거나 읽기가 깨졌다(닫기를 쓰지 않음).</summary>
    Lost,

    /// <summary>규칙 어김(MASK 없음·RSV·모르는 opcode·틀린 조각·틀린 닫기)으로 1002를 보냈다.</summary>
    ProtocolError,

    /// <summary>바이너리 프레임이라 1003을 보냈다.</summary>
    Unsupported,

    /// <summary>한 메시지 한도를 넘어 1009를 보냈다(본문은 읽지 않음).</summary>
    TooBig,

    /// <summary>이쪽(Close)이 먼저 닫았다.</summary>
    ClosedByUs,
}

/// <summary>
/// 웹소켓 연결 하나(손잡기 뒤). 읽기는 한 스레드(세션)만 한다. 쓰기(SendText·Close·퐁)는 잠금으로 한 번에 하나씩이고,
/// 끊긴 연결에 쓰면 던지지 않고 false로 버린다(비트 입력이 연결이 끊긴 뒤에도 끝까지 도는 데 필요, AC-10803.1).
/// 닫기를 보낸 뒤에는 글을 쓰지 않는다.
/// </summary>
public sealed class WsConnection
{
    private readonly Stream stream;
    private readonly int maxMessage;
    private readonly object writeLock = new object();
    private bool closeSent;
    private bool broken;
    private volatile WsEnd end = WsEnd.Open;

    public WsConnection(Stream stream) : this(stream, WsFrames.MaxMessage) { }

    /// <summary>maxMessage는 시험용(작은 한도로 경계를 본다). 도우미는 늘 WsFrames.MaxMessage다.</summary>
    public WsConnection(Stream stream, int maxMessage)
    {
        this.stream = stream ?? throw new ArgumentNullException(nameof(stream));
        if (maxMessage < 0) throw new ArgumentOutOfRangeException(nameof(maxMessage));
        this.maxMessage = maxMessage;
    }

    public WsEnd End => end;

    /// <summary>
    /// 다음 글 메시지(조각을 이어 붙인 바이트). 핑에는 퐁으로 답하고 퐁은 버린다. null = 끝(End에 까닭):
    /// 닫기를 받으면 같은 번호로 답하고, 규칙 어김·바이너리·한도 넘김은 1002·1003·1009 닫기를 보낸다. 흐름이 끝나면 쓰지 않는다.
    /// 글이 UTF-8인지는 보지 않는다: 봉투 검사(Dispatcher)가 네이티브와 같이 E-HELPER-BAD-MESSAGE로 답한다.
    /// </summary>
    public byte[]? ReadText()
    {
        if (end != WsEnd.Open) return null;
        try
        {
            var message = ReadMessage();
            // 읽는 사이 다른 스레드가 Close했으면 그 뒤에 온 메시지는 처리하지 않는다
            return end == WsEnd.Open ? message : null;
        }
        catch (IOException)
        {
            return Lose();
        }
        catch (ObjectDisposedException)
        {
            return Lose();
        }
    }

    /// <summary>글 프레임 하나를 쓴다. 닫기를 보냈거나 연결이 끊겼으면 쓰지 않고 false(던지지 않는다).</summary>
    public bool SendText(byte[] utf8)
    {
        if (utf8 == null) throw new ArgumentNullException(nameof(utf8));
        lock (writeLock)
        {
            if (closeSent) return false;
            return TryWrite(WsFrames.Text(utf8));
        }
    }

    /// <summary>닫기 프레임을 한 번만 보낸다(끊겼으면 조용히 넘어간다). 그 뒤 읽기는 null이다.</summary>
    public void Close(ushort code) => SendClose(code, WsEnd.ClosedByUs);

    private byte[]? ReadMessage()
    {
        var head = new byte[8];
        MemoryStream? fragments = null;
        long total = 0;
        while (true)
        {
            if (!ReadExactly(head, 2)) return Lose();
            var fin = (head[0] & 0x80) != 0;
            var rsv = head[0] & 0x70;
            var opcode = head[0] & 0x0F;
            var masked = (head[1] & 0x80) != 0;
            long length = head[1] & 0x7F;

            if (rsv != 0 || !masked) return Fail(WsFrames.CloseProtocolError, WsEnd.ProtocolError);
            if (length == 126)
            {
                if (!ReadExactly(head, 2)) return Lose();
                length = (head[0] << 8) | head[1];
            }
            else if (length == 127)
            {
                if (!ReadExactly(head, 8)) return Lose();
                if ((head[0] & 0x80) != 0) return Fail(WsFrames.CloseProtocolError, WsEnd.ProtocolError);
                length = 0;
                for (var i = 0; i < 8; i++) length = (length << 8) | head[i];
            }

            var control = (opcode & 0x8) != 0;
            if (control)
            {
                if (opcode != WsFrames.OpClose && opcode != WsFrames.OpPing && opcode != WsFrames.OpPong)
                {
                    return Fail(WsFrames.CloseProtocolError, WsEnd.ProtocolError);
                }
                if (!fin || length > WsFrames.MaxControlPayload) return Fail(WsFrames.CloseProtocolError, WsEnd.ProtocolError);

                var payload = ReadPayload((int)length);
                if (payload == null) return Lose();
                if (opcode == WsFrames.OpPing)
                {
                    lock (writeLock)
                    {
                        if (!closeSent) TryWrite(WsFrames.Pong(payload));
                    }
                    continue;
                }
                if (opcode == WsFrames.OpPong) continue;
                return AnswerClose(payload);
            }

            switch (opcode)
            {
                case WsFrames.OpText:
                    if (fragments != null) return Fail(WsFrames.CloseProtocolError, WsEnd.ProtocolError);
                    break;
                case WsFrames.OpContinuation:
                    if (fragments == null) return Fail(WsFrames.CloseProtocolError, WsEnd.ProtocolError);
                    break;
                case WsFrames.OpBinary:
                    if (fragments != null) return Fail(WsFrames.CloseProtocolError, WsEnd.ProtocolError);
                    return Fail(WsFrames.CloseUnsupportedData, WsEnd.Unsupported);
                default:
                    return Fail(WsFrames.CloseProtocolError, WsEnd.ProtocolError);
            }

            // 본문을 읽기 전에 한도를 본다(큰 길이를 적어 보내도 자리를 잡지 않는다). total ≤ maxMessage라 빼기는 넘치지 않는다
            if (length > maxMessage - total) return Fail(WsFrames.CloseTooBig, WsEnd.TooBig);
            var data = ReadPayload((int)length);
            if (data == null) return Lose();
            total += length;

            if (fin && fragments == null) return data;
            fragments ??= new MemoryStream();
            fragments.Write(data, 0, data.Length);
            if (fin) return fragments.ToArray();
        }
    }

    /// <summary>MASK 열쇠 4바이트 + 본문을 읽어 푼다. 흐름이 끝나면 null.</summary>
    private byte[]? ReadPayload(int length)
    {
        var key = new byte[4];
        if (!ReadExactly(key, 4)) return null;
        var payload = new byte[length];
        if (!ReadExactly(payload, length)) return null;
        for (var i = 0; i < length; i++) payload[i] ^= key[i & 3];
        return payload;
    }

    private byte[]? AnswerClose(byte[] payload)
    {
        if (payload.Length == 0)
        {
            SendClose(null, WsEnd.PeerClosed);
            return null;
        }
        var code = payload.Length >= 2 ? (payload[0] << 8) | payload[1] : -1;
        if (!WsFrames.IsSendableCloseCode(code)) return Fail(WsFrames.CloseProtocolError, WsEnd.ProtocolError);
        SendClose((ushort)code, WsEnd.PeerClosed);
        return null;
    }

    private byte[]? Fail(ushort code, WsEnd why)
    {
        SendClose(code, why);
        return null;
    }

    private byte[]? Lose()
    {
        lock (writeLock)
        {
            if (end == WsEnd.Open) end = WsEnd.Lost;
        }
        return null;
    }

    private void SendClose(ushort? code, WsEnd why)
    {
        lock (writeLock)
        {
            if (end == WsEnd.Open) end = why;
            if (closeSent) return;
            closeSent = true;
            TryWrite(WsFrames.Close(code));
        }
    }

    /// <summary>쓰기 잠금 안에서만 부른다. 한 번 깨지면 다시 쓰지 않는다.</summary>
    private bool TryWrite(byte[] frame)
    {
        if (broken) return false;
        try
        {
            stream.Write(frame, 0, frame.Length);
            stream.Flush();
            return true;
        }
        catch (IOException)
        {
            broken = true;
        }
        catch (ObjectDisposedException)
        {
            broken = true;
        }
        catch (NotSupportedException)
        {
            broken = true;
        }
        return false;
    }

    private bool ReadExactly(byte[] buffer, int count)
    {
        var total = 0;
        while (total < count)
        {
            var read = stream.Read(buffer, total, count - total);
            if (read <= 0) return false;
            total += read;
        }
        return true;
    }
}

/// <summary>
/// 창구의 답 받는 곳: 답 봉투 하나 = 글 프레임 하나(AC-10801.6). 크기 한도는 네이티브(StreamSink)와 같아
/// 머리 4바이트 포함 1,000,000바이트를 넘는 답은 던진다(환자 자료는 Chunker가 이미 그 아래로 자른다).
/// 끊긴 연결에 쓰면 ReplyGoneException을 던진다(AC-10801.8): 명령은 멈추고 세션은 자리를 놓는다.
/// bit.input만 그것을 받아 넘기고 끝까지 이어 간다(AC-10803.1).
/// </summary>
public sealed class WsSink : IReplySink
{
    private readonly WsConnection connection;

    public WsSink(WsConnection connection)
    {
        this.connection = connection ?? throw new ArgumentNullException(nameof(connection));
    }

    public void Send(byte[] utf8Json)
    {
        if (utf8Json == null) throw new ArgumentNullException(nameof(utf8Json));
        if ((long)Framing.HeaderSize + utf8Json.Length > Framing.MaxOutgoing)
        {
            throw new ArgumentException("메시지가 머리 포함 1,000,000바이트를 넘는다", nameof(utf8Json));
        }
        if (!connection.SendText(utf8Json)) throw new ReplyGoneException();
    }
}
