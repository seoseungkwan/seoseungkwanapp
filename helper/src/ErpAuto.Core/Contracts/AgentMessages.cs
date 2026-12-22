using System;
using System.Collections.Generic;
using System.Text;
using System.Text.Json;

namespace ErpAuto.Core.Contracts;

public enum AgentCommand { Check, Export, Codes, Cancel, Update, CodesYear, Sheet, Rx }

public enum FstatState { Running, Login, None }

/// <summary>같이 있으면 세지 않을 처방 하나(AC-17024.4). 줄 이름과 코드 글자만 — 옳은 줄 · 코드인지는 일꾼이 본다</summary>
public sealed class ExportRule
{
    public ExportRule(string key, string code, IReadOnlyList<string> with, bool all)
    {
        Key = key;
        Code = code;
        With = with;
        All = all;
    }

    public string Key { get; }
    public string Code { get; }
    public IReadOnlyList<string> With { get; }
    public bool All { get; }
}

/// <summary>치료별 신환을 셀 줄 하나(AC-17025.2). 줄 이름과 코드 글자만 — 옳은 줄 · 코드인지는 일꾼이 본다</summary>
public sealed class ExportGroup
{
    public ExportGroup(string key, IReadOnlyList<string> codes)
    {
        Key = key;
        Codes = codes;
    }

    public string Key { get; }
    public IReadOnlyList<string> Codes { get; }
}

/// <summary>트레이 → 일꾼 요청. 경로 · 화면 이름 · 글 · 스크립트를 받는 칸이 없다(AC-17003.1)</summary>
public sealed class AgentRequest
{
    public int Id { get; set; }
    public AgentCommand Command { get; set; }
    /// <summary>export만: yyyy-MM-dd</summary>
    public string? Date { get; set; }
    /// <summary>export만: 같이 있으면 세지 않을 처방(없으면 빈 목록, AC-17024.4)</summary>
    public IReadOnlyList<ExportRule> Rules { get; set; } = Array.Empty<ExportRule>();
    /// <summary>export만: 치료별 신환을 셀 줄(없으면 빈 목록, AC-17025.2)</summary>
    public IReadOnlyList<ExportGroup> Treats { get; set; } = Array.Empty<ExportGroup>();
    /// <summary>codes-year만: 어제까지 받을 날수(30 · 91 · 365, AC-17015.15)</summary>
    public int Days { get; set; }
    /// <summary>update만(2판)</summary>
    public string? Version { get; set; }
    public string? Sha256 { get; set; }
    public string? Sig { get; set; }
    public string? Zip { get; set; }
    // sheet · rx만(spec uis-helper REQ-18103 · 18104)
    /// <summary>sheet: income · visits · rsv · rx(위쪽만)</summary>
    public string? Report { get; set; }
    /// <summary>sheet: upper · lower</summary>
    public string? Grid { get; set; }
    public string? From { get; set; }
    public string? To { get; set; }
    /// <summary>sheet 아래쪽만: 검색하지 않고 위 표의 이 줄(0 ~ 4)을 눌러 다시 받는다</summary>
    public int? Pick { get; set; }
    /// <summary>rx: 이 코드의 줄만 누른다(비었으면 모두, AC-18104.3)</summary>
    public IReadOnlyList<string> Codes { get; set; } = Array.Empty<string>();
    /// <summary>sheet · rx를 저절로 불러올 때만: 이 뒤(유닉스 ms)의 사람 입력을 보면 다음 누르기 앞에 멈춘다(AC-18118.3). 없으면 보지 않는다</summary>
    public long? Since { get; set; }
}

/// <summary>요청 읽은 것: Request 아니면 Code(`E-AUTO-PIPE-BAD`)</summary>
public sealed class ParsedRequest
{
    public ParsedRequest(AgentRequest? request, string? code, int id)
    {
        Request = request;
        Code = code;
        Id = id;
    }

    public AgentRequest? Request { get; }
    public string? Code { get; }
    /// <summary>읽을 수 있었던 요청 번호(없으면 0) — 실패 답에 쓴다</summary>
    public int Id { get; }
}

/// <summary>export 답의 보고서 하나. read는 원 JSON(트레이가 TASK-2 UisRead.FromJson으로 다시 봄)</summary>
public sealed class ExportFile
{
    public int Report { get; set; }
    public string? ReadJson { get; set; }
    public string? Code { get; set; }
}

/// <summary>날짜 기간(시작 ~ 끝, yyyy-MM-dd)</summary>
public sealed class DaySpan
{
    public DaySpan(string from, string to)
    {
        From = from;
        To = to;
    }

    public string From { get; }
    public string To { get; }
}

/// <summary>코드 목록 한 줄(codes 답 · codes.json)</summary>
public sealed class CodeRow
{
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public double Qty { get; set; }
    /// <summary>그 코드의 총액 합계(원)</summary>
    public long Amount { get; set; }
    /// <summary>최근 30일에는 없고 전부 가져오기 · 엑셀로만 받은 코드(화면용, 관 말에는 없음, AC-17015.10)</summary>
    public bool Old { get; set; }
}

/// <summary>기간별처방통계의 환자 줄을 보는 진행(수만, AC-17003.4): 몇째 줄 · 볼 줄 수 · 못 읽은 줄 수 · 그 가운데 검색 뒤 수가 바뀐 줄 수</summary>
public sealed class RxStep
{
    public RxStep(int at, int of, int unread, int moved)
    {
        At = at;
        Of = of;
        Unread = unread;
        Moved = moved;
    }

    public int At { get; }
    public int Of { get; }
    public int Unread { get; }
    public int Moved { get; }
}

/// <summary>일꾼 → 트레이 답(진행 또는 마지막 답)</summary>
public sealed class AgentReply
{
    public int Id { get; set; }
    public bool IsProgress { get; set; }
    public bool Ok { get; set; }
    public string? Code { get; set; }
    // check
    public FstatState? Fstat { get; set; }
    public string? FstatVersion { get; set; }
    public bool? Screen { get; set; }
    // progress
    public int Done { get; set; }
    public int Total { get; set; }
    public int Report { get; set; }
    public long InputAt { get; set; }
    /// <summary>환자 줄을 보는 동안만</summary>
    public RxStep? Rx { get; set; }
    // export · codes
    public IReadOnlyList<ExportFile>? Files { get; set; }
    public IReadOnlyList<CodeRow>? Rows { get; set; }
    /// <summary>codes: 그 코드 줄의 날(yyyy-MM-dd, AC-17015.2)</summary>
    public string? Date { get; set; }
    // codes-year(AC-17015.9)
    public string? From { get; set; }
    public string? To { get; set; }
    /// <summary>나눠 받다가 못 받은 기간(있으면 Code가 그 까닭)</summary>
    public IReadOnlyList<DaySpan> Missing { get; set; } = Array.Empty<DaySpan>();
    /// <summary>한도를 넘어 뺀 코드 수</summary>
    public int Cut { get; set; }
}

/// <summary>관 말(design.md 4절). 모든 말에 `v: 1` · `id`(1 ~ 2^31-1). 실패 답은 `{ ok: false, code }`뿐</summary>
public static class AgentMessages
{
    public static readonly string[] Commands = { "check", "export", "codes", "cancel", "update", "codes-year", "sheet", "rx" };
    public const int MaxDaysBack = 62;
    /// <summary>규칙은 17줄 × 20개까지, 같이 있을 처방은 다섯까지(AC-17024.3)</summary>
    public const int MaxRules = 340;
    private const int MaxWith = 5;
    /// <summary>셀 줄은 아홉, 줄마다 코드 스무 개까지(AC-17025.2)</summary>
    private const int MaxTreats = 9;
    private const int MaxCodes = 20;

    private static readonly Dictionary<string, (AgentCommand cmd, string[] fields)> Shapes = new()
    {
        ["check"] = (AgentCommand.Check, new string[0]),
        ["export"] = (AgentCommand.Export, new[] { "date" }),
        ["codes"] = (AgentCommand.Codes, new string[0]),
        ["cancel"] = (AgentCommand.Cancel, new string[0]),
        ["update"] = (AgentCommand.Update, new[] { "version", "sha256", "sig", "zip" }),
        ["codes-year"] = (AgentCommand.CodesYear, new[] { "days" }),
        ["sheet"] = (AgentCommand.Sheet, new[] { "report", "grid", "from", "to" }),
        ["rx"] = (AgentCommand.Rx, new[] { "from", "to" }),
    };

    /// <summary>codes-year로 받을 수 있는 날수: 30일 · 3개월 · 1년(AC-17015.15)</summary>
    public static readonly int[] CodeDays = { 30, 91, 365 };

    private static ParsedRequest Bad(int id) => new(null, AutoErrors.PipeBad, id);

    /// <summary>요청 한 줄 읽기. 표 밖 명령 · 칸 · 모양은 `E-AUTO-PIPE-BAD`. 1판 일꾼은 allowUpdate 없이 불러 update도 거절한다</summary>
    public static ParsedRequest ParseRequest(string line, bool allowUpdate = false)
    {
        var bytes = Encoding.UTF8.GetByteCount(line);
        if (bytes > PipeLine.UpdateMax) return Bad(0);
        try
        {
            using var doc = JsonDocument.Parse(line);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return Bad(0);
            var id = Json.TryInt(root, "id", out var n) && n >= 1 ? n : 0;
            if (id == 0) return Bad(0);
            if (!Json.TryInt(root, "v", out var v) || v != 1) return Bad(id);
            var cmd = Json.Str(root, "cmd");
            if (cmd == null || !Shapes.TryGetValue(cmd, out var shape)) return Bad(id);
            if (shape.cmd == AgentCommand.Update ? !allowUpdate : bytes > PipeLine.RequestMax) return Bad(id);
            var allowed = new HashSet<string>(shape.fields) { "v", "id", "cmd" };
            if (shape.cmd == AgentCommand.Export) allowed.UnionWith(new[] { "rules", "treats" });
            if (shape.cmd == AgentCommand.Sheet) allowed.UnionWith(new[] { "pick", "since" });
            if (shape.cmd == AgentCommand.Rx) allowed.UnionWith(new[] { "codes", "since" });
            foreach (var p in root.EnumerateObject())
            {
                if (!allowed.Contains(p.Name)) return Bad(id);
            }
            var request = new AgentRequest { Id = id, Command = shape.cmd };
            foreach (var field in shape.fields)
            {
                if (field == "days")
                {
                    if (!Json.TryInt(root, field, out var days) || Array.IndexOf(CodeDays, days) < 0) return Bad(id);
                    request.Days = days;
                    continue;
                }
                var value = Json.Str(root, field);
                if (string.IsNullOrEmpty(value)) return Bad(id);
                switch (field)
                {
                    case "date": request.Date = value; break;
                    case "version": request.Version = value; break;
                    case "sha256": request.Sha256 = value; break;
                    case "sig": request.Sig = value; break;
                    case "zip": request.Zip = value; break;
                    case "report": request.Report = value; break;
                    case "grid": request.Grid = value; break;
                    case "from": request.From = value; break;
                    case "to": request.To = value; break;
                }
            }
            if (request.Command == AgentCommand.Export && !Ymd.IsValid(request.Date)) return Bad(id);
            if ((request.Command == AgentCommand.Sheet || request.Command == AgentCommand.Rx) && !PullMessages.Fits(request, root)) return Bad(id);
            if (root.TryGetProperty("rules", out var rules))
            {
                if (ReadRules(rules) is not IReadOnlyList<ExportRule> list) return Bad(id);
                request.Rules = list;
            }
            if (root.TryGetProperty("treats", out var treats))
            {
                if (ReadTreats(treats) is not IReadOnlyList<ExportGroup> list) return Bad(id);
                request.Treats = list;
            }
            return new ParsedRequest(request, null, id);
        }
        catch (JsonException)
        {
            return Bad(0);
        }
    }

    /// <summary>규칙 읽기: 1 ~ 340개, 칸은 key · code · with(1 ~ 5개) · all 넷뿐. 모양이 아니면 null</summary>
    private static List<ExportRule>? ReadRules(JsonElement rules)
    {
        if (rules.ValueKind != JsonValueKind.Array || rules.GetArrayLength() < 1 || rules.GetArrayLength() > MaxRules) return null;
        var list = new List<ExportRule>();
        foreach (var r in rules.EnumerateArray())
        {
            if (r.ValueKind != JsonValueKind.Object) return null;
            foreach (var p in r.EnumerateObject())
            {
                if (p.Name != "key" && p.Name != "code" && p.Name != "with" && p.Name != "all") return null;
            }
            var key = Json.Str(r, "key");
            var code = Json.Str(r, "code");
            if (string.IsNullOrEmpty(key) || string.IsNullOrEmpty(code) || !Json.TryBool(r, "all", out var all)) return null;
            if (ReadCodes(r, "with", MaxWith) is not List<string> with) return null;
            list.Add(new ExportRule(key!, code!, with, all));
        }
        return list;
    }

    /// <summary>코드 글자 목록 1 ~ max개. 모양이 아니면 null</summary>
    private static List<string>? ReadCodes(JsonElement o, string name, int max)
    {
        if (!o.TryGetProperty(name, out var array) || array.ValueKind != JsonValueKind.Array || array.GetArrayLength() < 1 || array.GetArrayLength() > max) return null;
        var codes = new List<string>();
        foreach (var c in array.EnumerateArray())
        {
            var text = c.ValueKind == JsonValueKind.String ? c.GetString() : null;
            if (string.IsNullOrEmpty(text)) return null;
            codes.Add(text!);
        }
        return codes;
    }

    /// <summary>셀 줄 읽기(AC-17025.2): 1 ~ 9개, 칸은 key · codes(1 ~ 20개) 둘뿐. 모양이 아니면 null</summary>
    private static List<ExportGroup>? ReadTreats(JsonElement treats)
    {
        if (treats.ValueKind != JsonValueKind.Array || treats.GetArrayLength() < 1 || treats.GetArrayLength() > MaxTreats) return null;
        var list = new List<ExportGroup>();
        foreach (var t in treats.EnumerateArray())
        {
            if (t.ValueKind != JsonValueKind.Object) return null;
            foreach (var p in t.EnumerateObject())
            {
                if (p.Name != "key" && p.Name != "codes") return null;
            }
            var key = Json.Str(t, "key");
            if (string.IsNullOrEmpty(key) || ReadCodes(t, "codes", MaxCodes) is not List<string> codes) return null;
            list.Add(new ExportGroup(key!, codes));
        }
        return list;
    }

    /// <summary>export 날짜 검사(AC-17003.2): 오늘보다 뒤거나 62일보다 앞이면 `E-AUTO-DATE-RANGE`, 아니면 null</summary>
    public static string? CheckExportDate(string date, string today)
    {
        if (!Ymd.IsValid(date)) return AutoErrors.PipeBad;
        if (Ymd.Compare(date, today) > 0) return AutoErrors.DateRange;
        if (Ymd.Compare(date, Ymd.AddDays(today, -MaxDaysBack)) < 0) return AutoErrors.DateRange;
        return null;
    }

    // ---- 요청 쓰기(트레이) ----

    /// <summary>새 판 넘기기(erp-auto AC-17018.3). 일꾼이 해시 · 서명 · 판을 스스로 다시 본다</summary>
    public static string UpdateRequest(int id, string version, string sha256, string sig, byte[] zip) => Json.Write(w =>
    {
        w.WriteStartObject();
        w.WriteNumber("v", 1);
        w.WriteNumber("id", id);
        w.WriteString("cmd", "update");
        w.WriteString("version", version);
        w.WriteString("sha256", sha256);
        w.WriteString("sig", sig);
        w.WriteBase64String("zip", zip);
        w.WriteEndObject();
    });

    /// <summary>arg = export의 날짜 · codes-year의 날수. rules = export의 규칙, treats = 치료별 신환을 셀 줄(없으면 칸도 없음)</summary>
    public static string Request(int id, AgentCommand command, string? arg = null, IReadOnlyList<ExportRule>? rules = null, IReadOnlyList<ExportGroup>? treats = null) => Json.Write(w =>
    {
        w.WriteStartObject();
        w.WriteNumber("v", 1);
        w.WriteNumber("id", id);
        w.WriteString("cmd", Commands[(int)command]);
        if (command == AgentCommand.Export) w.WriteString("date", arg ?? throw new ArgumentNullException(nameof(arg)));
        if (command == AgentCommand.Export && rules != null && rules.Count > 0)
        {
            w.WriteStartArray("rules");
            foreach (var r in rules)
            {
                w.WriteStartObject();
                w.WriteString("key", r.Key);
                w.WriteString("code", r.Code);
                w.WriteStartArray("with");
                foreach (var c in r.With) w.WriteStringValue(c);
                w.WriteEndArray();
                w.WriteBoolean("all", r.All);
                w.WriteEndObject();
            }
            w.WriteEndArray();
        }
        if (command == AgentCommand.Export && treats != null && treats.Count > 0)
        {
            w.WriteStartArray("treats");
            foreach (var t in treats)
            {
                w.WriteStartObject();
                w.WriteString("key", t.Key);
                w.WriteStartArray("codes");
                foreach (var c in t.Codes) w.WriteStringValue(c);
                w.WriteEndArray();
                w.WriteEndObject();
            }
            w.WriteEndArray();
        }
        if (command == AgentCommand.CodesYear) w.WriteNumber("days", int.Parse(arg ?? throw new ArgumentNullException(nameof(arg)), System.Globalization.CultureInfo.InvariantCulture));
        w.WriteEndObject();
    });

    // ---- 답 쓰기(일꾼) ----

    private static string Reply(int id, Action<Utf8JsonWriter> body) => Json.Write(w =>
    {
        w.WriteStartObject();
        w.WriteNumber("v", 1);
        w.WriteNumber("id", id);
        body(w);
        w.WriteEndObject();
    });

    /// <summary>
    /// 실패 답: 번호와, export가 보고서 2를 읽은 뒤 멈췄으면 그 코드 줄(코드 · 이름 · 총투여량 · 총액)만(AC-17003.3 · 17015.2).
    /// 코드 줄이 없으면 `{ ok: false, code }` 그대로
    /// </summary>
    public static string Fail(int id, string code, IEnumerable<CodeRow>? rows = null)
    {
        var list = rows == null ? null : new List<CodeRow>(rows);
        return Reply(id, w =>
        {
            w.WriteBoolean("ok", false);
            w.WriteString("code", AutoErrors.IsKnown(code) ? code : AutoErrors.Agent);
            if (list != null && list.Count > 0) WriteRows(w, list);
        });
    }

    public static string Ok(int id) => Reply(id, w => w.WriteBoolean("ok", true));

    private static void WriteRows(Utf8JsonWriter w, IEnumerable<CodeRow> rows)
    {
        w.WriteStartArray("rows");
        foreach (var r in rows)
        {
            w.WriteStartObject();
            w.WriteString("code", r.Code);
            w.WriteString("name", r.Name);
            w.WriteNumber("qty", r.Qty);
            w.WriteNumber("amount", r.Amount);
            w.WriteEndObject();
        }
        w.WriteEndArray();
    }

    /// <summary>코드 줄 읽기: 줄마다 code · name · qty(수) · amount(원 정수)만. 모양이 아니면 null — 총액 없는 줄을 0원으로 받지 않는다(AC-17015.14)</summary>
    private static List<CodeRow>? ReadRows(JsonElement rows)
    {
        var list = new List<CodeRow>();
        foreach (var r in rows.EnumerateArray())
        {
            if (r.ValueKind != JsonValueKind.Object || !r.TryGetProperty("qty", out var qty) || qty.ValueKind != JsonValueKind.Number) return null;
            if (!r.TryGetProperty("amount", out var amount) || amount.ValueKind != JsonValueKind.Number || !amount.TryGetInt64(out var won)) return null;
            foreach (var p in r.EnumerateObject())
            {
                if (p.Name != "code" && p.Name != "name" && p.Name != "qty" && p.Name != "amount") return null;
            }
            list.Add(new CodeRow { Code = Json.Str(r, "code") ?? "", Name = Json.Str(r, "name") ?? "", Qty = qty.GetDouble(), Amount = won });
        }
        return list;
    }

    private static readonly string[] FstatNames = { "running", "login", "none" };

    public static string CheckReply(int id, FstatState fstat, string? version, bool screen) => Reply(id, w =>
    {
        w.WriteBoolean("ok", true);
        w.WriteString("fstat", FstatNames[(int)fstat]);
        if (version == null) w.WriteNull("version"); else w.WriteString("version", version);
        w.WriteBoolean("screen", screen);
    });

    public static string Progress(int id, int done, int total, int report, long inputAt, RxStep? rx = null) => Reply(id, w =>
    {
        w.WriteString("type", "progress");
        w.WriteNumber("done", done);
        w.WriteNumber("total", total);
        w.WriteNumber("report", report);
        w.WriteNumber("inputAt", inputAt);
        if (rx == null) return;
        w.WriteStartObject("rx");
        w.WriteNumber("at", rx.At);
        w.WriteNumber("of", rx.Of);
        w.WriteNumber("unread", rx.Unread);
        w.WriteNumber("moved", rx.Moved);
        w.WriteEndObject();
    });

    public static string ExportReply(int id, IEnumerable<ExportFile> files) => Reply(id, w =>
    {
        w.WriteBoolean("ok", true);
        w.WriteStartArray("files");
        foreach (var f in files)
        {
            w.WriteStartObject();
            w.WriteNumber("report", f.Report);
            if (f.ReadJson != null)
            {
                w.WritePropertyName("read");
                using var read = JsonDocument.Parse(f.ReadJson);
                read.RootElement.WriteTo(w);
            }
            if (f.Code != null) w.WriteString("code", f.Code);
            w.WriteEndObject();
        }
        w.WriteEndArray();
    });

    public static string CodesReply(int id, IEnumerable<CodeRow> rows, string? date = null) => Reply(id, w =>
    {
        w.WriteBoolean("ok", true);
        if (date != null) w.WriteString("date", date);
        WriteRows(w, rows);
    });

    /// <summary>codes-year 답: 코드 줄 · 받은 기간, 일부만 받았으면 못 받은 기간과 까닭, 한도를 넘었으면 뺀 수(AC-17015.9)</summary>
    public static string YearReply(int id, string from, string to, IEnumerable<CodeRow> rows, IReadOnlyList<DaySpan> missing, string? code, int cut) => Reply(id, w =>
    {
        w.WriteBoolean("ok", true);
        w.WriteString("from", from);
        w.WriteString("to", to);
        if (missing.Count > 0)
        {
            w.WriteStartArray("missing");
            foreach (var span in missing)
            {
                w.WriteStartObject();
                w.WriteString("from", span.From);
                w.WriteString("to", span.To);
                w.WriteEndObject();
            }
            w.WriteEndArray();
            w.WriteString("code", AutoErrors.IsKnown(code) ? code : AutoErrors.Agent);
        }
        if (cut > 0) w.WriteNumber("cut", cut);
        WriteRows(w, rows);
    });

    private static DaySpan? ReadSpan(JsonElement o)
    {
        var from = o.ValueKind == JsonValueKind.Object ? Json.Str(o, "from") : null;
        var to = from == null ? null : Json.Str(o, "to");
        return Ymd.IsValid(from) && Ymd.IsValid(to) ? new DaySpan(from!, to!) : null;
    }

    // ---- 답 읽기(트레이) ----

    /// <summary>답 한 줄 읽기. 모양이 아니면(실패 답에 번호 · 코드 줄 밖의 칸이 붙는 것도) null</summary>
    public static AgentReply? ParseReply(string line)
    {
        try
        {
            using var doc = JsonDocument.Parse(line);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return null;
            if (!Json.TryInt(root, "v", out var v) || v != 1) return null;
            if (!Json.TryInt(root, "id", out var id) || id < 1) return null;
            var reply = new AgentReply { Id = id };
            if (Json.Str(root, "type") == "progress")
            {
                if (!Json.TryInt(root, "done", out var done) || !Json.TryInt(root, "total", out var total) || !Json.TryInt(root, "report", out var report)) return null;
                if (!root.TryGetProperty("inputAt", out var input) || !input.TryGetInt64(out var inputAt)) return null;
                reply.IsProgress = true;
                reply.Done = done;
                reply.Total = total;
                reply.Report = report;
                reply.InputAt = inputAt;
                if (root.TryGetProperty("rx", out var rx))
                {
                    if (rx.ValueKind != JsonValueKind.Object || !Json.TryInt(rx, "at", out var at) || !Json.TryInt(rx, "of", out var of)
                        || !Json.TryInt(rx, "unread", out var unread) || !Json.TryInt(rx, "moved", out var moved)) return null;
                    if (at < 1 || at > of || unread < 0 || unread > of || moved < 0 || moved > unread) return null;
                    reply.Rx = new RxStep(at, of, unread, moved);
                }
                return reply;
            }
            if (!Json.TryBool(root, "ok", out var ok)) return null;
            reply.Ok = ok;
            if (!ok)
            {
                foreach (var p in root.EnumerateObject())
                {
                    if (p.Name != "v" && p.Name != "id" && p.Name != "ok" && p.Name != "code" && p.Name != "rows") return null;
                }
                var code = Json.Str(root, "code");
                if (!AutoErrors.IsKnown(code)) return null;
                reply.Code = code;
                // 보고서 2를 읽은 뒤 멈춘 export: 그 코드 줄(AC-17015.2)
                if (root.TryGetProperty("rows", out var failRows))
                {
                    if (failRows.ValueKind != JsonValueKind.Array) return null;
                    reply.Rows = ReadRows(failRows);
                    if (reply.Rows == null) return null;
                }
                return reply;
            }
            var fstat = Json.Str(root, "fstat");
            if (fstat != null)
            {
                var i = Array.IndexOf(FstatNames, fstat);
                if (i < 0) return null;
                reply.Fstat = (FstatState)i;
                reply.FstatVersion = Json.Str(root, "version");
                reply.Screen = Json.TryBool(root, "screen", out var screen) && screen;
            }
            if (root.TryGetProperty("files", out var files) && files.ValueKind == JsonValueKind.Array)
            {
                var list = new List<ExportFile>();
                foreach (var f in files.EnumerateArray())
                {
                    if (f.ValueKind != JsonValueKind.Object || !Json.TryInt(f, "report", out var report) || report < 1 || report > 6) return null;
                    var code = Json.Str(f, "code");
                    list.Add(new ExportFile
                    {
                        Report = report,
                        ReadJson = f.TryGetProperty("read", out var read) && read.ValueKind == JsonValueKind.Object ? read.GetRawText() : null,
                        Code = AutoErrors.IsKnown(code) ? code : null,
                    });
                }
                reply.Files = list;
            }
            if (root.TryGetProperty("rows", out var rows) && rows.ValueKind == JsonValueKind.Array)
            {
                reply.Rows = ReadRows(rows);
                if (reply.Rows == null) return null;
            }
            var day = Json.Str(root, "date");
            if (day != null)
            {
                if (!Ymd.IsValid(day)) return null;
                reply.Date = day;
            }
            if (root.TryGetProperty("from", out _))
            {
                var span = ReadSpan(root);
                if (span == null) return null;
                reply.From = span.From;
                reply.To = span.To;
                if (root.TryGetProperty("missing", out var missing))
                {
                    if (missing.ValueKind != JsonValueKind.Array) return null;
                    var spans = new List<DaySpan>();
                    foreach (var m in missing.EnumerateArray())
                    {
                        if (ReadSpan(m) is not DaySpan lost) return null;
                        spans.Add(lost);
                    }
                    reply.Missing = spans;
                    var why = Json.Str(root, "code");
                    if (!AutoErrors.IsKnown(why)) return null;
                    reply.Code = why;
                }
                if (Json.TryInt(root, "cut", out var cut) && cut > 0) reply.Cut = cut;
            }
            return reply;
        }
        catch (JsonException)
        {
            return null;
        }
        catch (FormatException)
        {
            return null;
        }
    }
}
