using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace ErpAuto.Core.Contracts;

public enum PullReplyKind { Piece, File, Miss, Progress, Done, Fail }

/// <summary>자료 불러오기(sheet · rx) 답 한 줄(spec uis-helper design.md 3절). 자유 글 · 경로 없음</summary>
public sealed class PullReply
{
    public PullReplyKind Kind { get; set; }
    public int Id { get; set; }
    // piece · file: 몇째 엑셀인가(부탁 하나 안에서 0부터)
    public int File { get; set; }
    public int Seq { get; set; }
    public byte[] Data { get; set; } = Array.Empty<byte>();
    public int Pieces { get; set; }
    public long Bytes { get; set; }
    public string Sha256 { get; set; } = "";
    // file · miss: 처방 환자 줄이면 그 코드 · 이름 · 위쪽 표의 총투여량
    public string? Code { get; set; }
    public string? Name { get; set; }
    public double? Qty { get; set; }
    /// <summary>miss · fail의 까닭 번호</summary>
    public string? Why { get; set; }
    public int Done { get; set; }
    public int Total { get; set; }
}

/// <summary>다 이어진 엑셀 하나(메모리에만)</summary>
public sealed class PullFile
{
    public PullFile(byte[] bytes, string? code, string? name, double? qty)
    {
        Bytes = bytes;
        Code = code;
        Name = name;
        Qty = qty;
    }

    public byte[] Bytes { get; }
    public string? Code { get; }
    public string? Name { get; }
    public double? Qty { get; }
}

/// <summary>자료 불러오기 관 말(REQ-18103 · 18104): 요청 쓰기 · 기간 검사 · 답 쓰기 · 읽기</summary>
public static class PullMessages
{
    /// <summary>한 번에 조회하는 날수 한도(AC-18103.3)</summary>
    public const int MaxDays = 92;
    public const string FirstDay = "2020-01-01";
    /// <summary>볼 처방 코드 수 한도</summary>
    public const int MaxCodes = 500;
    private const int MaxCodeText = 40;
    private const int MaxPick = 4;
    /// <summary>한 조각의 엑셀 바이트 수. base64와 봉투를 더해도 관 한 줄(1MiB) 안</summary>
    public const int PieceBytes = 512 * 1024;
    /// <summary>엑셀 하나 한도(읽고 바로 지우기의 한도와 같음)</summary>
    public const int MaxFile = 64 * 1024 * 1024;

    /// <summary>처방 하나를 못 받은 까닭으로 쓰는 번호</summary>
    public static readonly string[] MissCodes = { AutoErrors.PullTwin, AutoErrors.PullUnsure, AutoErrors.PullRow };

    private static readonly HashSet<string> Uppers = new(StringComparer.Ordinal) { "income", "rx", "visits", "rsv" };
    private static readonly HashSet<string> Lowers = new(StringComparer.Ordinal) { "income", "visits", "rsv" };

    // ---- 요청 ----

    public static string SheetRequest(int id, string report, string grid, string from, string to, int? pick = null, long? since = null) => Json.Write(w =>
    {
        Head(w, id, "sheet");
        w.WriteString("report", report);
        w.WriteString("grid", grid);
        w.WriteString("from", from);
        w.WriteString("to", to);
        if (pick != null) w.WriteNumber("pick", pick.Value);
        if (since != null) w.WriteNumber("since", since.Value);
        w.WriteEndObject();
    });

    public static string RxRequest(int id, string from, string to, IReadOnlyList<string>? codes = null, long? since = null) => Json.Write(w =>
    {
        Head(w, id, "rx");
        w.WriteString("from", from);
        w.WriteString("to", to);
        if (codes != null && codes.Count > 0)
        {
            w.WriteStartArray("codes");
            foreach (var c in codes) w.WriteStringValue(c);
            w.WriteEndArray();
        }
        if (since != null) w.WriteNumber("since", since.Value);
        w.WriteEndObject();
    });

    private static void Head(Utf8JsonWriter w, int id, string cmd)
    {
        w.WriteStartObject();
        w.WriteNumber("v", 1);
        w.WriteNumber("id", id);
        w.WriteString("cmd", cmd);
    }

    /// <summary>정한 보고서 · 표 · 줄 · 코드인가(AC-18103.2). 맞으면 request의 Pick · Codes · Since를 채운다</summary>
    internal static bool Fits(AgentRequest request, JsonElement root)
    {
        if (!Ymd.IsValid(request.From) || !Ymd.IsValid(request.To)) return false;
        if (root.TryGetProperty("since", out var at))
        {
            if (at.ValueKind != JsonValueKind.Number || !at.TryGetInt64(out var since) || since <= 0) return false;
            request.Since = since;
        }
        if (request.Command == AgentCommand.Rx) return ReadCodes(request, root);
        var lower = request.Grid == "lower";
        if (!lower && request.Grid != "upper") return false;
        if (!(lower ? Lowers : Uppers).Contains(request.Report!)) return false;
        if (!root.TryGetProperty("pick", out _)) return true;
        if (!lower || !Json.TryInt(root, "pick", out var pick) || pick < 0 || pick > MaxPick) return false;
        request.Pick = pick;
        return true;
    }

    private static bool ReadCodes(AgentRequest request, JsonElement root)
    {
        if (!root.TryGetProperty("codes", out var array)) return true;
        if (array.ValueKind != JsonValueKind.Array || array.GetArrayLength() > MaxCodes) return false;
        var codes = new List<string>();
        foreach (var c in array.EnumerateArray())
        {
            var text = c.ValueKind == JsonValueKind.String ? c.GetString() : null;
            if (string.IsNullOrEmpty(text) || text!.Length > MaxCodeText) return false;
            codes.Add(text);
        }
        request.Codes = codes;
        return true;
    }

    /// <summary>기간 검사(AC-18103.3): 거꾸로 · 2020년 앞 · 92일 넘음 · 예약 말고 오늘 뒤면 `E-AUTO-PIPE-BAD`, 아니면 null</summary>
    public static string? CheckSpan(string report, string from, string to, string today)
    {
        if (!Ymd.IsValid(from) || !Ymd.IsValid(to)) return AutoErrors.PipeBad;
        if (Ymd.Compare(from, to) > 0 || Ymd.Compare(from, FirstDay) < 0) return AutoErrors.PipeBad;
        if (Ymd.Compare(to, Ymd.AddDays(from, MaxDays - 1)) > 0) return AutoErrors.PipeBad;
        if (report != "rsv" && Ymd.Compare(to, today) > 0) return AutoErrors.PipeBad;
        return null;
    }

    // ---- 답 쓰기(일꾼) ----

    private static string Reply(int id, string type, Action<Utf8JsonWriter> body) => Json.Write(w =>
    {
        w.WriteStartObject();
        w.WriteNumber("v", 1);
        w.WriteNumber("id", id);
        w.WriteString("type", type);
        body(w);
        w.WriteEndObject();
    });

    /// <summary>엑셀 하나를 관 줄들로: 조각들 → 끝 줄(크기 · SHA-256). file = 부탁 하나 안에서 몇째 엑셀인가</summary>
    public static IEnumerable<string> File(int id, int file, byte[] bytes, string? code = null, string? name = null, double? qty = null)
    {
        var pieces = 0;
        for (var at = 0; at < bytes.Length; at += PieceBytes)
        {
            var (seq, from, size) = (pieces++, at, Math.Min(PieceBytes, bytes.Length - at));
            yield return Reply(id, "piece", w =>
            {
                w.WriteNumber("file", file);
                w.WriteNumber("seq", seq);
                w.WriteBase64String("data", new ReadOnlySpan<byte>(bytes, from, size));
            });
        }
        yield return Reply(id, "file", w =>
        {
            w.WriteNumber("file", file);
            w.WriteNumber("pieces", pieces);
            w.WriteNumber("bytes", bytes.Length);
            w.WriteString("sha256", Hash(bytes));
            if (code != null) w.WriteString("code", code);
            if (name != null) w.WriteString("name", name);
            if (qty != null) w.WriteNumber("qty", qty.Value);
        });
    }

    /// <summary>처방 하나(또는 줄 하나)를 못 받음. 짐작한 줄을 넘기지 않는다(AC-18104.2)</summary>
    public static string Miss(int id, string why, string? code = null, string? name = null) => Reply(id, "miss", w =>
    {
        w.WriteString("why", AutoErrors.IsKnown(why) ? why : AutoErrors.Agent);
        if (code != null) w.WriteString("code", code);
        if (name != null) w.WriteString("name", name);
    });

    internal static string Hash(byte[] bytes)
    {
        using var sha = SHA256.Create();
        var text = new StringBuilder(64);
        foreach (var b in sha.ComputeHash(bytes)) text.Append(b.ToString("x2", System.Globalization.CultureInfo.InvariantCulture));
        return text.ToString();
    }

    // ---- 답 읽기(트레이) ----

    /// <summary>답 한 줄. 모양이 아니면 null(부르는 쪽이 관을 끊는다)</summary>
    public static PullReply? ReadReply(string line)
    {
        try
        {
            using var doc = JsonDocument.Parse(line);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object || !Json.TryInt(root, "v", out var v) || v != 1) return null;
            if (!Json.TryInt(root, "id", out var id) || id < 1) return null;
            var reply = new PullReply { Id = id, Code = Json.Str(root, "code"), Name = Json.Str(root, "name") };
            if (!root.TryGetProperty("type", out _))
            {
                // 끝 답은 다른 명령과 같다: { ok: true } · { ok: false, code }
                if (!Json.TryBool(root, "ok", out var ok)) return null;
                reply.Kind = ok ? PullReplyKind.Done : PullReplyKind.Fail;
                reply.Why = ok ? null : AutoErrors.IsKnown(reply.Code) ? reply.Code : AutoErrors.Agent;
                reply.Code = null;
                return reply;
            }
            switch (Json.Str(root, "type"))
            {
                case "piece":
                    if (!Json.TryInt(root, "file", out var pieceFile) || !Json.TryInt(root, "seq", out var seq) || !root.TryGetProperty("data", out var data)) return null;
                    if (data.ValueKind != JsonValueKind.String || !data.TryGetBytesFromBase64(out var bytes) || bytes.Length > PieceBytes) return null;
                    (reply.Kind, reply.File, reply.Seq, reply.Data) = (PullReplyKind.Piece, pieceFile, seq, bytes);
                    return reply;
                case "file":
                    if (!Json.TryInt(root, "file", out var file) || !Json.TryInt(root, "pieces", out var pieces) || !Json.TryInt(root, "bytes", out var size)) return null;
                    (reply.Kind, reply.File, reply.Pieces, reply.Bytes, reply.Sha256) = (PullReplyKind.File, file, pieces, size, Json.Str(root, "sha256") ?? "");
                    if (root.TryGetProperty("qty", out var qty) && qty.ValueKind == JsonValueKind.Number) reply.Qty = qty.GetDouble();
                    return reply;
                case "miss":
                    var why = Json.Str(root, "why");
                    if (!AutoErrors.IsKnown(why)) return null;
                    (reply.Kind, reply.Why) = (PullReplyKind.Miss, why);
                    return reply;
                case "progress":
                    if (!Json.TryInt(root, "done", out var done) || !Json.TryInt(root, "total", out var total)) return null;
                    (reply.Kind, reply.Done, reply.Total) = (PullReplyKind.Progress, done, total);
                    return reply;
                default:
                    return null;
            }
        }
        catch (JsonException)
        {
            return null;
        }
    }
}

/// <summary>조각을 엑셀 하나로 잇기. 차례 · 크기 · SHA-256이 다르면 InvalidDataException(글은 번호뿐, 값 없음)</summary>
public sealed class PullFileJoin
{
    private MemoryStream _buffer = new();
    private int _file = -1;
    private int _pieces;

    /// <summary>조각이면 모으고 null, 끝 줄이면 다 이어진 엑셀. 다른 답(miss · progress …)은 그대로 null</summary>
    public PullFile? Take(PullReply reply)
    {
        if (reply.Kind == PullReplyKind.Piece)
        {
            if (_pieces == 0) _file = reply.File;
            if (reply.File != _file || reply.Seq != _pieces || _buffer.Length + reply.Data.Length > PullMessages.MaxFile) throw Broken();
            _buffer.Write(reply.Data, 0, reply.Data.Length);
            _pieces++;
            return null;
        }
        if (reply.Kind != PullReplyKind.File) return null;
        var bytes = _buffer.ToArray();
        var fits = reply.Pieces == _pieces && reply.Bytes == bytes.Length && (_pieces == 0 || reply.File == _file) && reply.Sha256 == PullMessages.Hash(bytes);
        Clear();
        if (!fits) throw Broken();
        return new PullFile(bytes, reply.Code, reply.Name, reply.Qty);
    }

    private void Clear()
    {
        _buffer = new MemoryStream();
        _file = -1;
        _pieces = 0;
    }

    private InvalidDataException Broken()
    {
        Clear();
        return new InvalidDataException(AutoErrors.PipeBad);
    }
}
