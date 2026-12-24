using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using Precheck.Core.Protocol;

namespace Precheck.Windows.Tests.Serve;

/// <summary>창구 시험이 같이 쓰는 것: 빈 번호 찾기, 작은 웹소켓 클라이언트(127.0.0.1 실제 연결), 기다리기.</summary>
internal static class Ports
{
    private static readonly HashSet<int> Given = new HashSet<int>();

    /// <summary>
    /// 지금 빈 루프백 번호 하나(잡았다 바로 놓는다). 윈도우는 방금 놓은 번호를 곧 또 준다(2026-12-24 240번에 1번) →
    /// 나란히 도는 시험 둘이 같은 번호로 서로의 창구에 붙지 않게, 한 번 준 번호는 이 프로세스에서 다시 주지 않는다.
    /// </summary>
    public static int Free()
    {
        while (true)
        {
            var probe = new TcpListener(IPAddress.Loopback, 0);
            probe.Start();
            var port = ((IPEndPoint)probe.LocalEndpoint).Port;
            probe.Stop();
            lock (Given)
            {
                if (Given.Add(port)) return port;
            }
        }
    }
}

internal static class Wait
{
    public static bool For(Func<bool> condition, int timeoutMs = 10_000)
    {
        var until = DateTime.UtcNow.AddMilliseconds(timeoutMs);
        while (DateTime.UtcNow < until)
        {
            if (condition()) return true;
            Thread.Sleep(20);
        }
        return condition();
    }
}

/// <summary>서버가 보낸 프레임 하나.</summary>
internal sealed class Frame
{
    public int Opcode { get; set; }
    public byte[] Payload { get; set; } = new byte[0];

    public string Text => Encoding.UTF8.GetString(Payload);

    public ushort? CloseCode => Payload.Length >= 2 ? (ushort)((Payload[0] << 8) | Payload[1]) : (ushort?)null;
}

/// <summary>
/// 크롬처럼 웹소켓을 여는 작은 클라이언트(RFC 6455). 시험은 다른 번호로 붙지만 Host는 표의 127.0.0.1:47613을 그대로 보낸다
/// (창구는 Host가 표의 번호와 같아야 받는다, AC-10801.3).
/// </summary>
internal sealed class WsClient : IDisposable
{
    public const string Key = "dGhlIHNhbXBsZSBub25jZQ==";
    private static readonly byte[] MaskKey = { 0x37, 0xFA, 0x21, 0x3D };

    public WsClient(int port)
    {
        Tcp = new TcpClient();
        Tcp.Connect(IPAddress.Loopback, port);
        Tcp.ReceiveTimeout = 10_000;
        Stream = Tcp.GetStream();
    }

    public TcpClient Tcp { get; }
    public NetworkStream Stream { get; }

    public static string HostOf(CommandTable table) => "127.0.0.1:" + table.DirectPort;

    /// <summary>머리를 보내고 HTTP 답 머리를 읽어 돌려준다. 흐름이 그 전에 끝나면 읽은 만큼(빈 글이면 답 없이 닫힘).</summary>
    public static (WsClient Client, string Head) Open(int port, CommandTable table, string? origin = null, string? host = null)
    {
        var client = new WsClient(port);
        client.SendHead(origin ?? table.Origin, host ?? HostOf(table));
        return (client, client.ReadHead());
    }

    public void SendHead(string origin, string host)
    {
        var head = "GET / HTTP/1.1\r\n"
            + "Host: " + host + "\r\n"
            + "Connection: Upgrade\r\n"
            + "Upgrade: websocket\r\n"
            + "Origin: " + origin + "\r\n"
            + "Sec-WebSocket-Version: 13\r\n"
            + "Sec-WebSocket-Key: " + Key + "\r\n"
            + "\r\n";
        var bytes = Encoding.ASCII.GetBytes(head);
        Stream.Write(bytes, 0, bytes.Length);
    }

    public string ReadHead()
    {
        var head = new List<byte>();
        var one = new byte[1];
        while (true)
        {
            int read;
            try
            {
                read = Stream.Read(one, 0, 1);
            }
            catch (IOException)
            {
                break;
            }
            if (read <= 0) break;
            head.Add(one[0]);
            var n = head.Count;
            if (n >= 4 && head[n - 4] == '\r' && head[n - 3] == '\n' && head[n - 2] == '\r' && head[n - 1] == '\n') break;
        }
        return Encoding.ASCII.GetString(head.ToArray());
    }

    public static string Envelope(CommandTable table, string cmd, string id, string argsJson = "{}") =>
        "{\"v\":" + table.Protocol + ",\"id\":\"" + id + "\",\"cmd\":\"" + cmd + "\",\"args\":" + argsJson + "}";

    public void SendText(string text)
    {
        var payload = Encoding.UTF8.GetBytes(text);
        var head = new List<byte> { 0x81 };
        if (payload.Length < 126)
        {
            head.Add((byte)(0x80 | payload.Length));
        }
        else
        {
            head.Add(0x80 | 126);
            head.Add((byte)(payload.Length >> 8));
            head.Add((byte)payload.Length);
        }
        head.AddRange(MaskKey);
        var body = new byte[payload.Length];
        for (var i = 0; i < payload.Length; i++) body[i] = (byte)(payload[i] ^ MaskKey[i & 3]);
        var frame = new byte[head.Count + body.Length];
        head.CopyTo(frame);
        Buffer.BlockCopy(body, 0, frame, head.Count, body.Length);
        Stream.Write(frame, 0, frame.Length);
    }

    /// <summary>서버 프레임 하나. 흐름이 끝나거나 깨지면 null.</summary>
    public Frame? ReadFrame()
    {
        var head = ReadExactly(2);
        if (head == null) return null;
        if ((head[1] & 0x80) != 0) throw new InvalidDataException("서버 프레임은 MASK가 없어야 한다");
        long length = head[1] & 0x7F;
        if (length == 126)
        {
            var more = ReadExactly(2);
            if (more == null) return null;
            length = (more[0] << 8) | more[1];
        }
        else if (length == 127)
        {
            var more = ReadExactly(8);
            if (more == null) return null;
            length = 0;
            for (var i = 0; i < 8; i++) length = (length << 8) | more[i];
        }
        var payload = ReadExactly((int)length);
        if (payload == null) return null;
        return new Frame { Opcode = head[0] & 0x0F, Payload = payload };
    }

    /// <summary>다음 글 프레임(진행·답 하나). 닫기·끝이면 null.</summary>
    public string? ReadText()
    {
        var frame = ReadFrame();
        return frame != null && frame.Opcode == 0x1 ? frame.Text : null;
    }

    /// <summary>서버가 연결을 닫았나(읽기가 끝나거나 끊김). 시간 안에 아무것도 오지 않으면 false.</summary>
    public bool ServerClosed()
    {
        var buffer = new byte[256];
        try
        {
            while (true)
            {
                var read = Stream.Read(buffer, 0, buffer.Length);
                if (read <= 0) return true;
            }
        }
        catch (IOException e) when (e.InnerException is SocketException socket && socket.SocketErrorCode == SocketError.TimedOut)
        {
            return false;
        }
        catch (IOException)
        {
            return true;
        }
    }

    /// <summary>바로 끊는다(RST): 받지 않은 답이 있어도 기다리지 않는다. 탭을 닫은 브라우저와 같다.</summary>
    public void Abort()
    {
        Tcp.Client.LingerState = new LingerOption(true, 0);
        Tcp.Close();
    }

    private byte[]? ReadExactly(int count)
    {
        var buffer = new byte[count];
        var total = 0;
        try
        {
            while (total < count)
            {
                var read = Stream.Read(buffer, total, count - total);
                if (read <= 0) return null;
                total += read;
            }
        }
        catch (IOException)
        {
            return null;
        }
        return buffer;
    }

    public void Dispose() => Tcp.Close();
}
