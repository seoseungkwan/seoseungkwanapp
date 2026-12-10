using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using Precheck.Core.Protocol;
using Precheck.Core.Tests.Protocol;

namespace Precheck.Core.Tests.Direct;

/// <summary>
/// 바로 잇기 창구 시험이 같이 쓰는 것: 웹소켓 여는 요청 머리 만들기, 브라우저(클라이언트) 프레임 만들기,
/// 도우미(서버) 출력 풀기, 메모리 안의 양방향 흐름. 실제 소켓·실제 브라우저는 쓰지 않는다.
/// </summary>
internal static class Head
{
    /// <summary>RFC 6455 1.3의 보기 열쇠와 그 답.</summary>
    public const string Key = "dGhlIHNhbXBsZSBub25jZQ==";
    public const string KeyAccept = "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=";
    public const string RequestLine = "GET / HTTP/1.1";

    /// <summary>크롬이 보내는 모양의 머리 줄(차례도 크롬과 비슷하게).</summary>
    public static List<KeyValuePair<string, string>> Default(CommandTable table) => new List<KeyValuePair<string, string>>
    {
        Pair("Host", "127.0.0.1:" + table.DirectPort),
        Pair("Connection", "Upgrade"),
        Pair("Pragma", "no-cache"),
        Pair("Cache-Control", "no-cache"),
        Pair("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) test"),
        Pair("Upgrade", "websocket"),
        Pair("Origin", table.Origin),
        Pair("Sec-WebSocket-Version", "13"),
        Pair("Accept-Encoding", "gzip, deflate, br"),
        Pair("Sec-WebSocket-Key", Key),
        Pair("Sec-WebSocket-Extensions", "permessage-deflate; client_max_window_bits"),
    };

    public static KeyValuePair<string, string> Pair(string name, string value) => new KeyValuePair<string, string>(name, value);

    public static byte[] Build(IEnumerable<KeyValuePair<string, string>> headers, string requestLine = RequestLine)
    {
        var text = new StringBuilder();
        text.Append(requestLine).Append("\r\n");
        foreach (var header in headers) text.Append(header.Key).Append(": ").Append(header.Value).Append("\r\n");
        text.Append("\r\n");
        return Latin1(text.ToString());
    }

    /// <summary>기본 머리에서 이름이 같은 줄(대소문자 무시)을 value로 바꾼다. value가 null이면 그 줄을 뺀다.</summary>
    public static byte[] With(CommandTable table, string name, string? value, string requestLine = RequestLine)
    {
        var headers = Default(table)
            .Where(h => !string.Equals(h.Key, name, StringComparison.OrdinalIgnoreCase))
            .ToList();
        if (value != null) headers.Add(Pair(name, value));
        return Build(headers, requestLine);
    }

    public static byte[] Ok(CommandTable table) => Build(Default(table));

    /// <summary>글자 하나 = 바이트 하나(0~255). 머리 시험에 255 넘는 글자를 쓰지 않는다.</summary>
    public static byte[] Latin1(string text)
    {
        var bytes = new byte[text.Length];
        for (var i = 0; i < text.Length; i++)
        {
            if (text[i] > 0xFF) throw new ArgumentException("머리 글자는 0~255만", nameof(text));
            bytes[i] = (byte)text[i];
        }
        return bytes;
    }
}

/// <summary>브라우저가 보내는 프레임(RFC 6455 5.2). 기본은 MASK 켜짐·FIN 켜짐.</summary>
internal static class Client
{
    public const int Continuation = 0x0;
    public const int Text = 0x1;
    public const int Binary = 0x2;
    public const int Close = 0x8;
    public const int Ping = 0x9;
    public const int Pong = 0xA;

    private static readonly byte[] MaskKey = { 0x37, 0xFA, 0x21, 0x3D };

    public static byte[] Frame(int opcode, byte[] payload, bool fin = true, bool mask = true, int rsv = 0)
    {
        var head = Header(opcode, payload.LongLength, fin, mask, rsv);
        var body = new byte[payload.Length];
        for (var i = 0; i < payload.Length; i++) body[i] = mask ? (byte)(payload[i] ^ MaskKey[i & 3]) : payload[i];
        return Concat(head, body);
    }

    /// <summary>머리(+ MASK 열쇠)만. 길이는 적힌 값 그대로(본문은 붙이지 않는다).</summary>
    public static byte[] Header(int opcode, long length, bool fin = true, bool mask = true, int rsv = 0)
    {
        var head = new List<byte> { (byte)((fin ? 0x80 : 0) | ((rsv & 0x7) << 4) | (opcode & 0xF)) };
        var maskBit = mask ? 0x80 : 0;
        if (length < 126)
        {
            head.Add((byte)(maskBit | (int)length));
        }
        else if (length <= 0xFFFF)
        {
            head.Add((byte)(maskBit | 126));
            head.Add((byte)((length >> 8) & 0xFF));
            head.Add((byte)(length & 0xFF));
        }
        else
        {
            head.Add((byte)(maskBit | 127));
            for (var shift = 56; shift >= 0; shift -= 8) head.Add((byte)((length >> shift) & 0xFF));
        }
        if (mask) head.AddRange(MaskKey);
        return head.ToArray();
    }

    /// <summary>64비트 길이 칸에 아무 8바이트나(맨 위 비트 시험용).</summary>
    public static byte[] RawLength64(int opcode, byte[] eightBytes)
    {
        var head = new List<byte> { (byte)(0x80 | opcode), 0x80 | 127 };
        head.AddRange(eightBytes);
        head.AddRange(MaskKey);
        return head.ToArray();
    }

    public static byte[] TextFrame(string text, bool fin = true) => Frame(Text, Encoding.UTF8.GetBytes(text), fin);

    public static byte[] ContinuationFrame(string text, bool fin) => Frame(Continuation, Encoding.UTF8.GetBytes(text), fin);

    public static byte[] CloseFrame(ushort? code) =>
        Frame(Close, code.HasValue ? new[] { (byte)(code.Value >> 8), (byte)(code.Value & 0xFF) } : new byte[0]);

    public static byte[] Hello(string id = "h-1") => TextFrame(Requests.Envelope("hello", "{}", id));

    public static byte[] Concat(params byte[][] parts)
    {
        var all = new List<byte>();
        foreach (var part in parts) all.AddRange(part);
        return all.ToArray();
    }
}

/// <summary>도우미가 쓴 프레임 하나. 서버 프레임은 MASK가 없어야 한다(풀 때 확인).</summary>
internal sealed class ServerFrame
{
    public bool Fin { get; set; }
    public int Opcode { get; set; }
    public byte[] Payload { get; set; } = new byte[0];

    public string Text => Encoding.UTF8.GetString(Payload);

    /// <summary>닫기 프레임의 번호. 본문이 없으면 null.</summary>
    public ushort? CloseCode => Payload.Length >= 2 ? (ushort)((Payload[0] << 8) | Payload[1]) : (ushort?)null;
}

internal sealed class ServerOutput
{
    public string Head { get; set; } = "";
    public List<ServerFrame> Frames { get; set; } = new List<ServerFrame>();

    public int Status => int.Parse(Head.Substring(9, 3), System.Globalization.CultureInfo.InvariantCulture);

    public List<ServerFrame> TextFrames => Frames.Where(f => f.Opcode == Client.Text).ToList();
}

internal static class Server
{
    /// <summary>도우미 출력 = HTTP 답 머리 + 프레임들. 프레임이 아닌 바이트·MASK 켠 프레임이 있으면 실패한다.</summary>
    public static ServerOutput Parse(byte[] output)
    {
        var text = Encoding.ASCII.GetString(output);
        var end = text.IndexOf("\r\n\r\n", StringComparison.Ordinal);
        if (end < 0) throw new InvalidDataException("HTTP 답 머리가 없다");
        var result = new ServerOutput { Head = text.Substring(0, end + 4) };
        result.Frames = Frames(output, end + 4);
        return result;
    }

    public static List<ServerFrame> Frames(byte[] output, int start = 0)
    {
        var frames = new List<ServerFrame>();
        var pos = start;
        while (pos < output.Length)
        {
            if (output.Length - pos < 2) throw new InvalidDataException("프레임 머리가 잘렸다");
            var b0 = output[pos];
            var b1 = output[pos + 1];
            pos += 2;
            if ((b0 & 0x70) != 0) throw new InvalidDataException("서버 프레임에 RSV 비트가 켜졌다");
            if ((b1 & 0x80) != 0) throw new InvalidDataException("서버 프레임은 MASK가 없어야 한다");
            long length = b1 & 0x7F;
            if (length == 126)
            {
                length = (output[pos] << 8) | output[pos + 1];
                pos += 2;
            }
            else if (length == 127)
            {
                length = 0;
                for (var i = 0; i < 8; i++) length = (length << 8) | output[pos + i];
                pos += 8;
            }
            if (output.Length - pos < length) throw new InvalidDataException("프레임 본문이 잘렸다");
            var payload = new byte[length];
            Buffer.BlockCopy(output, pos, payload, 0, (int)length);
            pos += (int)length;
            frames.Add(new ServerFrame { Fin = (b0 & 0x80) != 0, Opcode = b0 & 0x0F, Payload = payload });
        }
        return frames;
    }
}

/// <summary>
/// 메모리 안의 양방향 흐름: 읽기는 정해 둔 바이트(브라우저가 보낸 것), 쓰기는 Output에 모은다.
/// Trickle이면 한 번에 1바이트씩만 준다. FailWrites면 쓰기가 IOException(연결이 끊김)이다.
/// </summary>
internal sealed class DuplexStream : Stream
{
    private readonly MemoryStream input;

    public DuplexStream(byte[] incoming, bool trickle = false)
    {
        input = new MemoryStream(incoming);
        Trickle = trickle;
    }

    public MemoryStream Output { get; } = new MemoryStream();
    public bool Trickle { get; }
    public bool FailWrites { get; set; }
    public long ReadPosition => input.Position;

    public override bool CanRead => true;
    public override bool CanSeek => false;
    public override bool CanWrite => true;
    public override long Length => throw new NotSupportedException();
    public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
    public override void Flush() { if (FailWrites) throw new IOException("closed"); }

    public override int Read(byte[] buffer, int offset, int count) =>
        input.Read(buffer, offset, Trickle ? Math.Min(1, count) : count);

    public override void Write(byte[] buffer, int offset, int count)
    {
        if (FailWrites) throw new IOException("closed");
        Output.Write(buffer, offset, count);
    }

    public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
    public override void SetLength(long value) => throw new NotSupportedException();
}
