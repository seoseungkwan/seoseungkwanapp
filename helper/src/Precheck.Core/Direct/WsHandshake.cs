using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Precheck.Core.Protocol;

namespace Precheck.Core.Direct;

/// <summary>웹소켓 여는 요청을 본 결과. Ok면 Status 101과 Accept, 아니면 400(모양)·403(Origin·Host).</summary>
public sealed class HandshakeResult
{
    public HandshakeResult(bool ok, int status, string? accept)
    {
        Ok = ok;
        Status = status;
        Accept = accept;
    }

    public bool Ok { get; }
    public int Status { get; }

    /// <summary>Sec-WebSocket-Accept 값. Ok일 때만 있다.</summary>
    public string? Accept { get; }
}

/// <summary>
/// 바로 잇기 창구의 웹소켓 여는 요청(RFC 6455 4.2.1) 검사 (helper-direct design.md 4.1, AC-10801.2·.3).
/// 요청 머리(끝 빈 줄까지 8KB, 줄 끝 CRLF)를 읽어 GET / HTTP/1.1, Host == 127.0.0.1:&lt;표의 번호&gt;,
/// Origin ∈ {표의 origin, oldOrigin}, Upgrade: websocket, Connection에 Upgrade, Sec-WebSocket-Version: 13,
/// Sec-WebSocket-Key(base64 16바이트)를 본다. 확장(permessage-deflate)·하위 규약은 받지 않는다(답에 싣지 않음).
/// </summary>
public static class WsHandshake
{
    public const int MaxHeadBytes = 8 * 1024;

    /// <summary>RFC 6455가 정한 글자. Accept = base64(SHA1(열쇠 + 이 글자)).</summary>
    public const string Guid = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

    private const int Switching = 101;
    private const int BadRequest = 400;
    private const int Forbidden = 403;

    private static readonly Regex KeyShape = new Regex(@"^[A-Za-z0-9+/]{22}==\z", RegexOptions.CultureInvariant);

    private static readonly HandshakeResult Malformed = new HandshakeResult(false, BadRequest, null);
    private static readonly HandshakeResult Denied = new HandshakeResult(false, Forbidden, null);

    /// <summary>
    /// 요청 머리를 끝 빈 줄까지만 읽고(그 뒤 바이트는 흐름에 남긴다) 검사한다. 8KB 안에 끝나지 않거나 그 전에 흐름이 닫히면 400.
    /// 읽기 오류(IOException 등)는 부르는 쪽으로 올린다.
    /// </summary>
    public static HandshakeResult Read(Stream input, CommandTable table)
    {
        if (input == null) throw new ArgumentNullException(nameof(input));
        if (table == null) throw new ArgumentNullException(nameof(table));

        var head = new byte[MaxHeadBytes];
        var one = new byte[1];
        var length = 0;
        while (length < MaxHeadBytes)
        {
            // 한 바이트씩: 머리 뒤의 첫 프레임을 먼저 집어 오지 않게
            if (input.Read(one, 0, 1) <= 0) return Malformed;
            head[length++] = one[0];
            if (length >= 4 && head[length - 4] == '\r' && head[length - 3] == '\n' && head[length - 2] == '\r' && head[length - 1] == '\n')
            {
                return Check(head, length, table);
            }
        }
        return Malformed;
    }

    /// <summary>검사 결과에 맞는 HTTP 답 머리. 101 말고는 본문 없이 닫는 답이다.</summary>
    public static byte[] Response(HandshakeResult result)
    {
        if (result == null) throw new ArgumentNullException(nameof(result));
        string text;
        if (result.Ok)
        {
            text = "HTTP/1.1 101 Switching Protocols\r\n"
                + "Upgrade: websocket\r\n"
                + "Connection: Upgrade\r\n"
                + "Sec-WebSocket-Accept: " + result.Accept + "\r\n"
                + "\r\n";
        }
        else
        {
            var reason = result.Status == Forbidden ? "403 Forbidden" : "400 Bad Request";
            text = "HTTP/1.1 " + reason + "\r\nConnection: close\r\nContent-Length: 0\r\n\r\n";
        }
        return Encoding.ASCII.GetBytes(text);
    }

    public static string AcceptFor(string key)
    {
        if (key == null) throw new ArgumentNullException(nameof(key));
        using var sha1 = SHA1.Create();
        return Convert.ToBase64String(sha1.ComputeHash(Encoding.ASCII.GetBytes(key + Guid)));
    }

    private static HandshakeResult Check(byte[] head, int length, CommandTable table)
    {
        // 글자 하나 = 바이트 하나. 0x80~0xFF(obs-text)는 다른 머리 값에 올 수 있다. Host·Origin은 ASCII 그대로 견주므로 맞지 않는다
        var chars = new char[length - 4];
        for (var i = 0; i < chars.Length; i++) chars[i] = (char)head[i];
        var lines = new string(chars).Split(new[] { "\r\n" }, StringSplitOptions.None);

        if (!RequestLineOk(lines[0])) return Malformed;

        var headers = new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase);
        for (var i = 1; i < lines.Length; i++)
        {
            if (!TryParseHeader(lines[i], out var name, out var value)) return Malformed;
            if (!headers.TryGetValue(name, out var values)) headers[name] = values = new List<string>();
            values.Add(value);
        }

        // Host·Origin: 정확히 한 줄, 정확히 같은 값(DNS 다시 묶기·다른 사이트 막기)
        var host = "127.0.0.1:" + table.DirectPort.ToString(CultureInfo.InvariantCulture);
        if (!Single(headers, "Host", out var hostValue) || !string.Equals(hostValue, host, StringComparison.Ordinal)) return Denied;
        if (!Single(headers, "Origin", out var origin)
            || !(string.Equals(origin, table.Origin, StringComparison.Ordinal) || string.Equals(origin, table.OldOrigin, StringComparison.Ordinal)))
        {
            return Denied;
        }

        if (!Single(headers, "Upgrade", out var upgrade) || !HasToken(upgrade, "websocket")) return Malformed;
        if (!headers.TryGetValue("Connection", out var connection) || !connection.Exists(v => HasToken(v, "Upgrade"))) return Malformed;
        if (!Single(headers, "Sec-WebSocket-Version", out var version) || !string.Equals(version, "13", StringComparison.Ordinal)) return Malformed;
        if (!Single(headers, "Sec-WebSocket-Key", out var key) || !KeyOk(key)) return Malformed;

        return new HandshakeResult(true, Switching, AcceptFor(key));
    }

    private static bool RequestLineOk(string line) => string.Equals(line, "GET / HTTP/1.1", StringComparison.Ordinal);

    /// <summary>이름: 값. 이름은 토큰 글자만(빈칸·이어 쓴 줄 없음), 값은 앞뒤 빈칸·탭을 떼고 제어 글자가 없어야 한다.</summary>
    private static bool TryParseHeader(string line, out string name, out string value)
    {
        name = "";
        value = "";
        var colon = line.IndexOf(':');
        if (colon <= 0) return false;
        for (var i = 0; i < colon; i++)
        {
            if (!IsTokenChar(line[i])) return false;
        }
        for (var i = colon + 1; i < line.Length; i++)
        {
            var c = line[i];
            if ((c < 0x20 && c != '\t') || c == 0x7F) return false;
        }
        name = line.Substring(0, colon);
        value = line.Substring(colon + 1).Trim(' ', '\t');
        return true;
    }

    private static bool IsTokenChar(char c) =>
        (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || "!#$%&'*+-.^_`|~".IndexOf(c) >= 0;

    private static bool Single(Dictionary<string, List<string>> headers, string name, out string value)
    {
        value = "";
        if (!headers.TryGetValue(name, out var values) || values.Count != 1) return false;
        value = values[0];
        return true;
    }

    /// <summary>쉼표 목록 안에 낱말이 있나(대소문자 무시).</summary>
    private static bool HasToken(string list, string token)
    {
        foreach (var part in list.Split(','))
        {
            if (string.Equals(part.Trim(' ', '\t'), token, StringComparison.OrdinalIgnoreCase)) return true;
        }
        return false;
    }

    private static bool KeyOk(string key)
    {
        if (!KeyShape.IsMatch(key)) return false;
        try
        {
            return Convert.FromBase64String(key).Length == 16;
        }
        catch (FormatException)
        {
            return false;
        }
    }
}
