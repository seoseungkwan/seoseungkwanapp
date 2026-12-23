using System;
using System.Collections.Generic;
using System.Text.Json;
using Precheck.Core.Protocol;

namespace Precheck.Core.Erp;

/// <summary>
/// 폰에서 시킨 채우기 하나(spec phone-erp design.md 5절). 쪽지에서 이름표 · 기간 · 진료 있는 날 수 · 그 날들의 빈칸 수만 읽어 둔다(칸 값 · 병원 이름은 두지 않음).
/// 걸음은 브라우저 읽기 스레드, 끝은 다른 스레드, 묻기는 관 스레드에서 오므로 안에서 잠근다. 끝은 처음 것 하나만 남는다.
/// </summary>
public sealed class FillRun
{
    /// <summary>창을 열고 첫 신호를 기다리는 한도(AC-19404.6).</summary>
    public static readonly TimeSpan FirstSignal = TimeSpan.FromMinutes(2);

    /// <summary>하던 중 신호가 없는 한도(AC-19404.6).</summary>
    public static readonly TimeSpan Silence = TimeSpan.FromMinutes(10);

    private readonly object gate = new object();
    private readonly Func<DateTimeOffset> now;
    private readonly FillFacts facts;
    private FillStep? last;
    private DateTimeOffset since;

    /// <summary>칸을 채우거나 저장한 걸음이 있었다.</summary>
    private bool touched;
    private bool stopping;
    private FillStatus? ended;

    private FillRun(FillFacts facts, Func<DateTimeOffset> now)
    {
        this.facts = facts;
        this.now = now;
        since = now();
    }

    /// <param name="jobJson">FillJobCheck가 다시 쓴 쪽지.</param>
    /// <param name="now">시계.</param>
    public static FillRun Of(string jobJson, Func<DateTimeOffset> now)
    {
        if (now == null) throw new ArgumentNullException(nameof(now));
        return new FillRun(FillFacts.Of(jobJson ?? throw new ArgumentNullException(nameof(jobJson))), now);
    }

    public bool IsLive
    {
        get
        {
            lock (gate) return ended == null;
        }
    }

    /// <summary>창을 열었다: 첫 신호를 여기서부터 기다린다.</summary>
    public void Opened()
    {
        lock (gate)
        {
            if (last == null) since = now();
        }
    }

    /// <summary>걸음 하나. 멈추기를 부탁한 뒤에 온 것이면 true(그 화면에 다시 부탁한다 — 화면이 열리기 전에 한 부탁은 사라진다).</summary>
    public bool Step(FillStep step)
    {
        lock (gate)
        {
            if (ended != null) return false;
            last = step ?? throw new ArgumentNullException(nameof(step));
            since = now();
            touched |= step.Step != FillStep.Scan;
            return stopping;
        }
    }

    /// <summary>멈추기를 부탁한다. 이미 끝났으면 false.</summary>
    public bool Stop()
    {
        lock (gate)
        {
            stopping = true;
            return ended == null;
        }
    }

    /// <summary>
    /// 끝낸다(처음 것만 true). null은 결과 모름이다. 로그인 · 다른 화면 · 다른 병원으로 끝난 보고는 셈이 늘 0이라, 칸을 채우거나 저장한 걸음이 있었으면
    /// 결과 모름으로 둔다(그 전에 저장한 날이 있을 수 있다). 건너뛴 날에서 진료 0건 날은 뺀다(AC-19405.3).
    /// </summary>
    public bool End(ErpReport? report)
    {
        lock (gate)
        {
            if (ended != null) return false;
            var known = report != null && !(touched && report.LeftPage) ? report.WithoutZeroDays(facts.ZeroDays) : null;
            ended = FillStatus.Ended(facts, now().ToUnixTimeMilliseconds(), known);
            return true;
        }
    }

    /// <summary>신호를 기다리는 한도를 넘었나.</summary>
    public bool TimedOut()
    {
        lock (gate) return ended == null && now() - since >= (last == null ? FirstSignal : Silence);
    }

    /// <param name="busy">그 창이 채우고 저장하는 중인가(사람이 시킨 것 포함).</param>
    public FillStatus Status(bool busy)
    {
        lock (gate) return ended == null ? FillStatus.Running(facts, last, busy) : ended.With(busy);
    }
}

/// <summary>쪽지에서 폰에 보일 것만: 이름표 · 첫 날 · 끝 날 · 진료 있는 날 수 · 그 날들의 빈칸 수. 진료 0건 날 수는 보고의 건너뛴 날에서 뺄 때만 쓴다(관을 건너지 않음).</summary>
internal sealed class FillFacts
{
    public FillFacts(string id, string from, string to, int days, int blank, int zeroDays = 0)
    {
        Id = id;
        From = from;
        To = to;
        Days = days;
        Blank = blank;
        ZeroDays = zeroDays;
    }

    public string Id { get; }
    public string From { get; }
    public string To { get; }
    public int Days { get; }
    public int Blank { get; }
    public int ZeroDays { get; }

    public static FillFacts Of(string jobJson)
    {
        using var json = JsonDocument.Parse(jobJson);
        var days = json.RootElement.GetProperty("days");
        var open = 0;
        var blank = 0;
        foreach (var day in days.EnumerateArray())
        {
            if (day.GetProperty("zero").GetBoolean()) continue;
            open++;
            foreach (var value in day.GetProperty("values").EnumerateArray()) if (value.ValueKind == JsonValueKind.Null) blank++;
        }
        return new FillFacts(json.RootElement.GetProperty("id").GetString()!, days[0].GetProperty("date").GetString()!, days[days.GetArrayLength() - 1].GetProperty("date").GetString()!, open, blank, days.GetArrayLength() - open);
    }
}

/// <summary>
/// erp.fillState의 답이 되는 상태: none · run · end. 창 맡은 도우미가 관으로 보내고(<see cref="Frame"/>, 바쁨 한 칸 더) 부르는 쪽이 다시 읽어 웹에 준다(<see cref="Reply"/>).
/// 칸 값 · 병원 이름은 없다. 칸의 끝: 이름표 64자 · 숫자 · 날짜뿐이라 1024바이트 안이다.
/// </summary>
public sealed class FillStatus
{
    /// <summary>연 뒤 아직 첫 걸음이 없다.</summary>
    private const string Opening = "open";
    private const int MaxId = 64;

    public static readonly FillStatus None = new FillStatus(null, null, 0, null, false);

    private readonly FillFacts? facts;
    private readonly FillStep? last;
    private readonly ErpReport? report;

    /// <summary>끝난 때(ms). 0이면 아직 도는 중이다.</summary>
    private readonly long at;

    private FillStatus(FillFacts? facts, FillStep? last, long at, ErpReport? report, bool busy)
    {
        this.facts = facts;
        this.last = last;
        this.at = at;
        this.report = report;
        Busy = busy;
    }

    /// <summary>none 없음 · run 채우는 중 · end 끝.</summary>
    public string State => facts == null ? "none" : at == 0 ? "run" : "end";

    /// <summary>새 쪽지를 받을 수 없나(폰이 시킨 것이 도는 중이거나, 사람이 그 창에서 채우는 중).</summary>
    public bool Busy { get; }

    /// <summary>폰이 시킨 것이 없는 창.</summary>
    public static FillStatus Idle(bool busy) => busy ? new FillStatus(null, null, 0, null, true) : None;

    internal static FillStatus Running(FillFacts facts, FillStep? last, bool busy) => new FillStatus(facts, last, 0, null, true);

    internal static FillStatus Ended(FillFacts facts, long at, ErpReport? report) => new FillStatus(facts, null, at, report, false);

    internal FillStatus With(bool busy) => busy == Busy ? this : new FillStatus(facts, last, at, report, busy);

    /// <summary>웹에 줄 답 {v:1, state, run?, end?}.</summary>
    public object Reply()
    {
        var reply = new Dictionary<string, object?> { ["v"] = 1, ["state"] = State };
        Body(reply);
        return reply;
    }

    /// <summary>관으로 보낼 글 {state, busy, run?, end?}.</summary>
    public byte[] Frame()
    {
        var frame = new Dictionary<string, object?> { ["state"] = State, ["busy"] = Busy };
        Body(frame);
        return JsonSerializer.SerializeToUtf8Bytes(frame, Envelope.SerializerOptions);
    }

    private void Body(Dictionary<string, object?> into)
    {
        if (facts == null) return;
        if (at == 0)
        {
            into["run"] = new { id = facts.Id, from = facts.From, to = facts.To, days = facts.Days, i = last?.I ?? 0, of = last?.Of ?? 0, day = last?.Day, step = last?.Step ?? Opening };
            return;
        }
        into["end"] = new
        {
            id = facts.Id, at, from = facts.From, to = facts.To, days = facts.Days, blank = facts.Blank,
            report = report == null ? null : new { s = report.Status, days = report.Days, cells = report.Cells, skipped = report.Skipped, failed = report.Failed, missed = report.Missed, why = report.Why },
        };
    }

    /// <summary>관으로 받은 상태를 다시 본다. 모양이 아니면 null(칸을 짐작하지 않는다).</summary>
    public static FillStatus? Read(JsonElement root)
    {
        if (root.ValueKind != JsonValueKind.Object || !(Text(root, "state") is { } state)) return null;
        if (!root.TryGetProperty("busy", out var flag) || (flag.ValueKind != JsonValueKind.True && flag.ValueKind != JsonValueKind.False)) return null;
        var busy = flag.ValueKind == JsonValueKind.True;
        if (state == "none") return Idle(busy);
        if (state != "run" && state != "end") return null;
        if (!root.TryGetProperty(state, out var body) || body.ValueKind != JsonValueKind.Object) return null;
        if (!(Text(body, "id") is { } id) || id.Length == 0 || id.Length > MaxId) return null;
        if (!(Day(body, "from") is { } from) || !(Day(body, "to") is { } to) || !(Count(body, "days") is { } days)) return null;

        if (state == "run")
        {
            if (!(Text(body, "step") is { } step) || !(Count(body, "i") is { } i) || !(Count(body, "of") is { } of)) return null;
            var facts = new FillFacts(id, from, to, days, 0);
            if (step == Opening) return i == 0 && of == 0 && body.TryGetProperty("day", out var none) && none.ValueKind == JsonValueKind.Null ? Running(facts, null, busy) : null;
            // 걸음 글과 같은 규칙으로 다시 본다
            var last = FillStep.Parse(FillStep.Prefix + Number(i) + ":" + Number(of) + ":" + Text(body, "day") + ":" + step);
            return last == null ? null : Running(facts, last, busy);
        }

        if (!(Count(body, "blank") is { } blank) || !body.TryGetProperty("at", out var when) || when.ValueKind != JsonValueKind.Number || !when.TryGetInt64(out var at) || at <= 0) return null;
        if (!body.TryGetProperty("report", out var raw)) return null;
        var report = raw.ValueKind == JsonValueKind.Null ? null : ErpReport.Parse(raw.GetRawText());
        if (report == null && raw.ValueKind != JsonValueKind.Null) return null;
        return Ended(new FillFacts(id, from, to, days, blank), at, report).With(busy);
    }

    private static string Number(int value) => value.ToString(System.Globalization.CultureInfo.InvariantCulture);

    private static string? Text(JsonElement value, string name) => value.TryGetProperty(name, out var field) && Envelope.TryGetString(field, out var text) ? text : null;

    private static string? Day(JsonElement value, string name) => Text(value, name) is { } text && FieldSpec.TryParseDate(text, out _) ? text : null;

    private static int? Count(JsonElement value, string name) =>
        value.TryGetProperty(name, out var field) && field.ValueKind == JsonValueKind.Number && field.TryGetInt32(out var number) && number >= 0 ? number : (int?)null;
}
