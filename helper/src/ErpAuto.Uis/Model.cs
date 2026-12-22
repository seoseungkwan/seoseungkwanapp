using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace ErpAuto.Uis;

// 웹 src/types/erp.ts 의 ErpUisRead · ErpUisFile 모양 그대로(칸 이름 같음). 숫자만 — 환자 글자는 없다 (spec erp-auto TASK-2)

/** 의사랑 엑셀 하나에서 읽은 하루 숫자. Kind = income · rx · visits · visitPatients · rsv · rsvPatients */
public abstract class ErpUisRead
{
    protected ErpUisRead(string kind, string date, IReadOnlyList<string> columns)
    {
        Kind = kind;
        Date = date;
        Columns = columns;
    }

    public string Kind { get; }
    public string Date { get; }
    /** 못 찾은 칸 이름 */
    public IReadOnlyList<string> Columns { get; }

    protected abstract void Write(JsonObject o);

    public JsonObject ToJson()
    {
        var o = new JsonObject { ["kind"] = Kind, ["date"] = Date };
        Write(o);
        o["columns"] = Json.Strings(Columns);
        return o;
    }

    /** 있을 때만 있는 수 칸 */
    private static double? NumberOf(JsonElement e, string name) => e.TryGetProperty(name, out var n) && n.ValueKind == JsonValueKind.Number ? n.GetDouble() : (double?)null;

    public static ErpUisRead FromJson(JsonElement e)
    {
        string kind = e.GetProperty("kind").GetString() ?? "";
        string date = e.GetProperty("date").GetString() ?? "";
        var columns = e.TryGetProperty("columns", out var c) ? c.EnumerateArray().Select(x => x.GetString() ?? "").ToList() : new List<string>();
        switch (kind)
        {
            case "income":
                return new IncomeRead(date, Json.Long(e, "total"), Json.Long(e, "covered"), Json.Long(e, "insurer"), Json.Long(e, "received"),
                    Json.Long(e, "noncovered"), Json.Long(e, "first"), Json.Long(e, "again"), Json.Long(e, "heads"), Json.Long(e, "cash"), Json.Long(e, "card"), columns);
            case "rx":
                return new RxRead(date, e.GetProperty("rows").EnumerateArray().Select(r => new RxLine(
                    r.GetProperty("code").GetString() ?? "",
                    r.GetProperty("name").ValueKind == JsonValueKind.String ? r.GetProperty("name").GetString() : null,
                    r.GetProperty("qty").GetDouble(),
                    r.GetProperty("amount").GetInt64(),
                    r.TryGetProperty("unread", out var unread) && unread.ValueKind == JsonValueKind.True,
                    r.TryGetProperty("unreadQty", out var unreadQty) && unreadQty.ValueKind == JsonValueKind.True,
                    r.TryGetProperty("zero", out var zero) && zero.ValueKind == JsonValueKind.True)).ToList(), Json.Long(e, "sum"), columns)
                    .With(e.TryGetProperty("excluded", out var ex) && ex.ValueKind == JsonValueKind.Array
                        ? ex.EnumerateArray().Select(x => new RxExcluded(x.GetProperty("key").GetString() ?? "", x.GetProperty("code").GetString() ?? "", NumberOf(x, "qty"))).ToList()
                        : null,
                        e.TryGetProperty("treats", out var treats) && treats.ValueKind == JsonValueKind.Array
                        ? treats.EnumerateArray().Select(x => new RxTreat(x.GetProperty("key").GetString() ?? "", (long?)NumberOf(x, "fresh"), (long?)NumberOf(x, "rest"))).ToList()
                        : null,
                        e.TryGetProperty("injection", out var shots) && shots.ValueKind == JsonValueKind.Object ? new RxInjection((long?)NumberOf(shots, "fresh"), NumberOf(shots, "qty")) : null);
            case "visits":
                return new VisitsRead(date, Json.Long(e, "people"), Json.Long(e, "fresh"), columns);
            case "visitPatients":
                return new VisitPatientsRead(date, e.GetProperty("rows").GetInt32(), e.GetProperty("fresh").GetInt32(),
                    e.GetProperty("bands").EnumerateArray().Select(b => new AgeBand(b.GetProperty("fresh").GetInt32(), b.GetProperty("rest").GetInt32())).ToList(),
                    e.GetProperty("noAge").GetInt32(), columns);
            case "rsv":
                return new RsvRead(date, Json.Long(e, "total"), Json.Long(e, "visited"), columns);
            case "rsvPatients":
                return new RsvPatientsRead(date, e.GetProperty("rows").GetInt32(), e.GetProperty("visited").GetInt32(), e.GetProperty("people").GetInt32(), columns);
            default:
                throw new FormatException("E-AUTO-UIS-KIND");
        }
    }
}

public sealed class IncomeRead : ErpUisRead
{
    public IncomeRead(string date, long? total, long? covered, long? insurer, long? received, long? noncovered, long? first, long? again, long? heads, long? cash, long? card, IReadOnlyList<string> columns)
        : base("income", date, columns)
    {
        Total = total; Covered = covered; Insurer = insurer; Received = received; Noncovered = noncovered;
        First = first; Again = again; Heads = heads; Cash = cash; Card = card;
    }

    public long? Total { get; }
    public long? Covered { get; }
    public long? Insurer { get; }
    public long? Received { get; }
    public long? Noncovered { get; }
    public long? First { get; }
    public long? Again { get; }
    public long? Heads { get; }
    public long? Cash { get; }
    public long? Card { get; }

    protected override void Write(JsonObject o)
    {
        o["total"] = Total; o["covered"] = Covered; o["insurer"] = Insurer; o["received"] = Received; o["noncovered"] = Noncovered;
        o["first"] = First; o["again"] = Again; o["heads"] = Heads; o["cash"] = Cash; o["card"] = Card;
    }
}

public sealed class RxLine
{
    public RxLine(string code, string? name, double qty, long amount, bool unread = false, bool unreadQty = false, bool zero = false)
    {
        Code = code; Name = name; Qty = qty; Amount = amount; Unread = unread; UnreadQty = unreadQty; Zero = zero;
    }

    public string Code { get; }
    public string? Name { get; set; }
    public double Qty { get; set; }
    public long Amount { get; set; }
    /** 총액 칸이 비었거나 글자라 못 읽은 줄이 섞임(AC-17005.5). 웹에는 없는 칸이라 참일 때만 싣는다 */
    public bool Unread { get; set; }
    /** 총투여량이 글자거나, 비었는데 총액이 0원이 아닌 줄이 섞임(AC-17005.6). 참일 때만 싣는다 */
    public bool UnreadQty { get; set; }
    /** 총액이 0원인 줄이 섞임(AC-17005.5). 합친 총액이 0원이 아닐 때만 싣는다 */
    public bool Zero { get; set; }
}

/** 기간별처방통계 엑셀의 줄 하나를 차례 그대로(화면 줄 차례와 같음, REQ-17024). 합계 줄 · 코드가 빈 줄은 Code가 빈 글. 일꾼 안에서만 쓰고 관으로 보내지 않는다 */
public sealed class RxRow
{
    public RxRow(string code, string? name, double? qty)
    {
        Code = code; Name = name; NameKey = Read.Cells.Squash(name); Qty = qty;
    }

    public string Code { get; }
    /** 처방명칭(엑셀 그대로) */
    public string? Name { get; }
    /** 처방명칭(빈칸 뺌) */
    public string NameKey { get; }
    /** 총투여량. 못 읽었거나, 0인데 총액이 0원이 아니면 null */
    public double? Qty { get; }
}

public sealed class RxRead : ErpUisRead
{
    public RxRead(string date, IReadOnlyList<RxLine> rows, long? sum, IReadOnlyList<string> columns) : base("rx", date, columns)
    {
        Rows = rows; Sum = sum;
    }

    public IReadOnlyList<RxLine> Rows { get; }
    public long? Sum { get; }
    /** 엑셀 줄 그대로(일꾼 안에서만, JSON에 없음) */
    public IReadOnlyList<RxRow> Lines { get; internal set; } = Array.Empty<RxRow>();
    /** 규칙 때문에 뺄 수(AC-17024.4). 규칙이 없던 회차면 null */
    public IReadOnlyList<RxExcluded>? Excluded { get; private set; }

    /** 치료별 신환 · 재진(AC-17025.2). 셀 줄이 없던 회차면 null */
    public IReadOnlyList<RxTreat>? Treats { get; private set; }
    /** 신환주사(AC-17025.5). 씨암 · SONO를 세지 않은 회차면 null */
    public RxInjection? Injection { get; private set; }

    /** 뺄 수 · 치료별 신환을 붙인 같은 읽은 것 */
    public RxRead With(IReadOnlyList<RxExcluded>? excluded, IReadOnlyList<RxTreat>? treats = null, RxInjection? injection = null) =>
        new RxRead(Date, Rows, Sum, Columns) { Lines = Lines, Excluded = excluded, Treats = treats, Injection = injection };

    protected override void Write(JsonObject o)
    {
        var rows = new JsonArray();
        foreach (var r in Rows)
        {
            var row = new JsonObject { ["code"] = r.Code, ["name"] = r.Name, ["qty"] = Json.Num(r.Qty), ["amount"] = r.Amount };
            if (r.Unread) row["unread"] = true;
            if (r.UnreadQty) row["unreadQty"] = true;
            if (r.Zero && r.Amount != 0) row["zero"] = true;
            rows.Add(row);
        }
        o["rows"] = rows;
        o["sum"] = Sum;
        if (Excluded != null)
        {
            var excluded = new JsonArray();
            foreach (var x in Excluded)
            {
                var one = new JsonObject { ["key"] = x.Key, ["code"] = x.Code };
                if (x.Qty.HasValue) one["qty"] = Json.Num(x.Qty.Value);
                excluded.Add(one);
            }
            o["excluded"] = excluded;
        }
        if (Treats != null)
        {
            var treats = new JsonArray();
            foreach (var t in Treats)
            {
                var one = new JsonObject { ["key"] = t.Key };
                if (t.Fresh.HasValue) one["fresh"] = t.Fresh.Value;
                if (t.Rest.HasValue) one["rest"] = t.Rest.Value;
                treats.Add(one);
            }
            o["treats"] = treats;
        }
        if (Injection != null)
        {
            var shots = new JsonObject();
            if (Injection.Fresh.HasValue) shots["fresh"] = Injection.Fresh.Value;
            if (Injection.Qty.HasValue) shots["qty"] = Json.Num(Injection.Qty.Value);
            o["injection"] = shots;
        }
    }
}

public sealed class VisitsRead : ErpUisRead
{
    public VisitsRead(string date, long? people, long? fresh, IReadOnlyList<string> columns) : base("visits", date, columns)
    {
        People = people; Fresh = fresh;
    }

    public long? People { get; }
    public long? Fresh { get; }
    /** 표에 있는 줄 수(머리 줄 · 빈 줄 빼고 합계 줄 넣음, AC-17022.8). 일꾼 안에서만 쓰고 JSON에는 없다. 모르면 null */
    public int? Lines { get; set; }

    protected override void Write(JsonObject o)
    {
        o["people"] = People; o["fresh"] = Fresh;
    }
}

public sealed class AgeBand
{
    public AgeBand(int fresh, int rest)
    {
        Fresh = fresh; Rest = rest;
    }

    public int Fresh { get; set; }
    public int Rest { get; set; }
}

public sealed class VisitPatientsRead : ErpUisRead
{
    public VisitPatientsRead(string date, int rows, int fresh, IReadOnlyList<AgeBand> bands, int noAge, IReadOnlyList<string> columns) : base("visitPatients", date, columns)
    {
        Rows = rows; Fresh = fresh; Bands = bands; NoAge = noAge;
    }

    public int Rows { get; }
    public int Fresh { get; }
    /** 10대미만 ~ 90대 열 개 */
    public IReadOnlyList<AgeBand> Bands { get; }
    public int NoAge { get; }
    /** 차트번호 → 신규인가(AC-17025.7). 일꾼 안에서만 쓰고 JSON에는 없다 */
    public IReadOnlyDictionary<long, bool>? Charts { get; set; }

    protected override void Write(JsonObject o)
    {
        o["rows"] = Rows; o["fresh"] = Fresh;
        var bands = new JsonArray();
        foreach (var b in Bands) bands.Add(new JsonObject { ["fresh"] = b.Fresh, ["rest"] = b.Rest });
        o["bands"] = bands;
        o["noAge"] = NoAge;
    }
}

public sealed class RsvRead : ErpUisRead
{
    public RsvRead(string date, long? total, long? visited, IReadOnlyList<string> columns) : base("rsv", date, columns)
    {
        Total = total; Visited = visited;
    }

    public long? Total { get; }
    public long? Visited { get; }
    /** 표에 있는 줄 수(AC-17022.8). JSON에는 없다 */
    public int? Lines { get; set; }

    protected override void Write(JsonObject o)
    {
        o["total"] = Total; o["visited"] = Visited;
    }
}

public sealed class RsvPatientsRead : ErpUisRead
{
    public RsvPatientsRead(string date, int rows, int visited, int people, IReadOnlyList<string> columns) : base("rsvPatients", date, columns)
    {
        Rows = rows; Visited = visited; People = people;
    }

    public int Rows { get; }
    public int Visited { get; }
    /** 서로 다른 차트번호 수(차트번호 자체는 남기지 않는다) */
    public int People { get; }
    /** 차트번호를 못 읽는 예약 줄 수 · 그 가운데 방문(AC-17022.9). 위의 셋에는 들어 있지 않고 JSON에는 없다 */
    public int Blank { get; set; }
    public int BlankVisited { get; set; }

    protected override void Write(JsonObject o)
    {
        o["rows"] = Rows; o["visited"] = Visited; o["people"] = People;
    }
}

/** 웹 ErpUisFile: read(읽음) · same(같은 날 같은 엑셀이라 하나만) · refused(받지 않음, 번호만) */
public sealed class ErpUisFile
{
    private ErpUisFile(string status, ErpUisRead? read, string? kind, string? date, string? code, YmdSpan? span)
    {
        Status = status; Read = read; Kind = kind; Date = date; Code = code; Span = span;
    }

    public string Status { get; }
    public ErpUisRead? Read { get; }
    public string? Kind { get; }
    public string? Date { get; }
    public string? Code { get; }
    public YmdSpan? Span { get; }

    public static ErpUisFile OfRead(ErpUisRead read) => new ErpUisFile("read", read, read.Kind, read.Date, null, null);
    public static ErpUisFile Same(string kind, string date) => new ErpUisFile("same", null, kind, date, null, null);
    public static ErpUisFile Refused(string code, string? kind, YmdSpan? span) => new ErpUisFile("refused", null, kind, null, code, span);

    public JsonObject ToJson()
    {
        switch (Status)
        {
            case "read":
                return new JsonObject { ["status"] = "read", ["read"] = Read!.ToJson() };
            case "same":
                return new JsonObject { ["status"] = "same", ["kind"] = Kind, ["date"] = Date };
            default:
                return new JsonObject
                {
                    ["status"] = "refused", ["code"] = Code, ["kind"] = Kind,
                    ["span"] = Span == null ? null : new JsonObject { ["from"] = Span.From, ["to"] = Span.To },
                };
        }
    }

    public static ErpUisFile FromJson(JsonElement e)
    {
        string status = e.GetProperty("status").GetString() ?? "";
        if (status == "read") return OfRead(ErpUisRead.FromJson(e.GetProperty("read")));
        if (status == "same") return Same(e.GetProperty("kind").GetString() ?? "", e.GetProperty("date").GetString() ?? "");
        var kind = e.GetProperty("kind");
        var span = e.GetProperty("span");
        return Refused(e.GetProperty("code").GetString() ?? "", kind.ValueKind == JsonValueKind.String ? kind.GetString() : null,
            span.ValueKind == JsonValueKind.Object ? new YmdSpan(span.GetProperty("from").GetString() ?? "", span.GetProperty("to").GetString() ?? "") : null);
    }
}

public sealed class YmdSpan
{
    public YmdSpan(string from, string to)
    {
        From = from; To = to;
    }

    public string From { get; set; }
    public string To { get; set; }
}

internal static class Json
{
    public static JsonArray Strings(IEnumerable<string> items)
    {
        var a = new JsonArray();
        foreach (var s in items) a.Add(s);
        return a;
    }

    public static long? Long(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetInt64() : (long?)null;

    /** 정수면 정수 글자(웹 JSON.stringify와 같게) */
    public static JsonNode Num(double d) =>
        Math.Abs(d) < 9007199254740992d && d == Math.Floor(d) ? JsonValue.Create((long)d) : JsonValue.Create(d);
}
