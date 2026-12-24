using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using ErpAuto.Core.Contracts;
using ErpAuto.Core.Schedule;
using Precheck.Core.Phone;
using Precheck.Core.Protocol;
using Precheck.Core.Quiet;

namespace ErpAuto.Tray.Run.Door;

/// <summary>
/// 연결 하나의 명령들(spec uis-helper design.md 2.1). 짝을 맺은 연결만 hello · uis.pair 말고 다른 명령을 쓴다(REQ-18102).
/// 칸 모양 · 날수는 명령 표가 먼저 본다. 회차가 필요한 것은 회차 스레드(RunQueue)에 넘긴다
/// </summary>
internal sealed class DoorCommands
{
    private readonly DoorParts parts;
    private readonly Dispatcher dispatcher;
    private readonly QuietLink quiet;
    private readonly Func<bool> lost;
    private readonly Func<PullSession?> pull;
    private readonly Action<PullSession> setPull;
    private readonly Action begin, use;
    private readonly PhoneCard card;
    /// <summary>이 연결이 못 쓰는 까닭. null = 짝을 맺음</summary>
    private string? refusal = DoorErrors.NotPaired;
    /// <summary>짝을 맺은 때의 자료 도장. 그 뒤 [병원 연결 지우기]를 누르면 달라진다</summary>
    private int stamp;
    /// <summary>이 연결이 연 불러오기</summary>
    private PullSession? mine;
    /// <summary>이 연결이 마지막에 청한 불러오기가 저절로였나(uis.quiet.done이 누구의 끝인지)</summary>
    private bool lastQuiet;

    public DoorCommands(DoorParts parts, Dispatcher dispatcher, QuietLink quiet, Func<bool> lost, Func<PullSession?> pull, Action<PullSession> setPull, Action begin, Action use, PhoneCard card)
    {
        this.parts = parts;
        this.dispatcher = dispatcher;
        this.quiet = quiet;
        this.lost = lost;
        this.pull = pull;
        this.setPull = setPull;
        this.begin = begin;
        this.use = use;
        this.card = card;
        card.Asked = Asked;
    }

    private static readonly JsonObject Nothing = new();
    /// <summary>웹이 붙어 있는 동안 내내 부르는 상태 읽기. '쓰는 중'으로 치지 않는다(AC-18116.6)</summary>
    private const string StateName = "uis.state";

    public void Register(CommandTable table)
    {
        Hello.Register(dispatcher, table, HelloMode.Direct, () =>
        {
            begin();
            parts.OnHello();
        }, TrayState.ProductVersion);
        dispatcher.Register("uis.pair", (r, sink) =>
        {
            begin();
            Pair(Text(r, "clinic"));
            sink.Send(Envelope.Result(r.Id, new JsonObject { ["paired"] = true }));
        });

        On(StateName, _ => DoorState.Of(parts.Engine.Facts(), parts.Update(), (parts.Store.QuietDone != null, quiet.Due)));

        On("uis.pull.start", Start);
        On("uis.pull.sheet", r => Ask(r, PullAsk.Sheet(Text(r, "report"), Text(r, "grid"), Text(r, "from"), Text(r, "to"), r.Args.TryGetProperty("pick", out var pick) ? pick.GetInt32() : null)));
        On("uis.pull.rx", r => Ask(r, PullAsk.Rx(Text(r, "from"), Text(r, "to"), r.Args.TryGetProperty("codes", out var codes) ? codes.EnumerateArray().Select(c => c.GetString()!).ToList() : null)));
        Patient("uis.pull.next", r => Mine(r)?.Next(parts.NextWait) ?? PullSession.ClosedJson);
        On("uis.pull.stop", r => { Mine(r)?.Stop(); return Nothing; });
        On("uis.pull.close", r => { Mine(r)?.Close(); return Nothing; });

        On("uis.store.list", _ => new JsonObject
        {
            ["items"] = new JsonArray(parts.Store.List().Select(f => (JsonNode)new JsonObject { ["name"] = f.Name, ["bytes"] = f.Bytes, ["at"] = f.At.ToString("yyyy-MM-dd'T'HH:mm:sszzz", System.Globalization.CultureInfo.InvariantCulture) }).ToArray()),
        });
        Patient("uis.store.load", r => parts.Store.Load(Text(r, "name")) is byte[] bytes ? "{\"data\":\"" + Convert.ToBase64String(bytes) + "\"}" : "{\"data\":null}");
        On("uis.store.save", r =>
        {
            parts.Store.While(stamp, () => parts.Store.Save(Text(r, "name"), r.Args.GetProperty("part").GetInt32(), r.Args.GetProperty("parts").GetInt32(), Text(r, "data")));
            return Saved();
        });

        On("uis.quiet.done", r =>
        {
            var ok = r.Args.GetProperty("ok").GetBoolean();
            // 버튼으로 한 것은 끝낸 때만 알려 온다: 사람이 되는 것을 봤으니 이제부터 저절로 한다(AC-18118.5)
            if (ok && !lastQuiet && !quiet.Ours)
            {
                var today = Ymd.Today(parts.Now());
                parts.Store.While(stamp, () => parts.Store.QuietDone = today);
                return Nothing;
            }
            quiet.Ended(ok);
            // 못 했다고 알린 쪽은 남은 부탁이 없다: 닫는 것을 잊어도 회차 스레드를 놓는다(AC-18118.4)
            if (!ok && mine is { Quiet: true } left) left.Close();
            return Nothing;
        });

        // read만 짝 앞에도 된다: 조용한 쪽은 열쇠로 병원을 알아낸 뒤 짝을 맺는다(AC-18118.7)
        var keep = Guard("uis.key", (r, sink) => Reply(r, sink, KeyOf(parts.Store.While(stamp, () => quiet.Keep(Text(r, "key"), parts.Store.Clinic)))));
        dispatcher.Register("uis.key", (r, sink) =>
        {
            begin();
            if (Text(r, "key") == UploadKeyStore.Read) Reply(r, sink, KeyOf(quiet.Read()));
            else keep(r, sink);
        });

        On("uis.erp.fill", Fill);
        On("uis.erp.stop", _ =>
        {
            if (parts.Engine.Facts().Busy == "erp") parts.Engine.AskStop();
            return Nothing;
        });
        On("uis.erp.window", _ =>
        {
            if (parts.Engine.Busy) throw new HelperException(AutoErrors.Busy);
            parts.Queue.Handle(UiCommand.Of(UiCommandKind.OpenErpWindow));
            return Nothing;
        });
        On("uis.erp.auto", r => Refuse(parts.Engine.SetAuto(Schedule(r.Args))));
        On("uis.erp.codes", _ => new JsonObject { ["codes"] = parts.Engine.Facts().Settings.CodesJson is string codes ? JsonNode.Parse(codes) : null });
        On("uis.erp.codes.save", r =>
        {
            var codes = r.Args.GetProperty("codes");
            if (!codes.TryGetProperty("v", out var v) || v.ValueKind != JsonValueKind.Number || !v.TryGetInt32(out var version) || version != 1) throw new HelperException(ErrorCodes.BadMessage);
            // 두 칸이 없는 글을 그대로 두면 읽을 때 코드가 하나도 없는 것이 된다(AC-18114.5)
            if (!IsObject(codes, "counts") || !IsObject(codes, "sales")) throw new HelperException(ErrorCodes.BadMessage);
            parts.Engine.SetCodes(codes.GetRawText());
            return Saved();
        });

        // 폰 자리의 명령은 폰 자리에서만(spec phone-erp-uis AC-20002.1). 이 자리는 카드에서 켜고 끄기만 한다
        foreach (var name in PhoneSeat.Only) PhoneSeat.Refuse(dispatcher, name);
        PhoneHostCommands.Register(dispatcher, card, seat: null);
    }

    /// <summary>카드가 늘 연결에 시키기 앞: 짝을 맺은 연결만. 내내 묻는 상태는 '쓰는 중'으로 치지 않는다</summary>
    private void Asked(string what)
    {
        Check();
        if (what != "state") use();
    }

    private static bool IsObject(JsonElement at, string name) => at.TryGetProperty(name, out var one) && one.ValueKind == JsonValueKind.Object;

    private static JsonObject KeyOf(string key) => new() { ["key"] = key };

    private static JsonObject Saved() => new() { ["saved"] = true };

    private static JsonObject Refuse(string? code) => code == null ? Nothing : throw new HelperException(code);

    private static string Text(Request r, string name) => r.Args.GetProperty(name).GetString()!;

    /// <summary>
    /// 짝을 맺은 연결만 받는 명령. 불러오기 중이면 '명령이 있었다'고 적는다(AC-18105.3). 상태 읽기는 뺀다: 불러오던 웹 일꾼이 죽어도
    /// 화면은 상태를 계속 묻는다
    /// </summary>
    private Action<Request, IReplySink> Guard(string cmd, Action<Request, IReplySink> run) => (r, sink) =>
    {
        Check();
        if (cmd != StateName) use();
        var session = cmd == StateName ? null : mine;
        session?.Enter();
        try { run(r, sink); }
        finally { session?.Leave(); }
    };

    private void Check()
    {
        begin();
        if (refusal == null && stamp != parts.Store.Stamp) refusal = DoorErrors.NotPaired;
        if (refusal != null) throw new HelperException(refusal);
    }

    private static void Reply(Request r, IReplySink sink, JsonObject data) => sink.Send(Envelope.Result(r.Id, data));

    private void On(string cmd, Func<Request, JsonObject> run) => dispatcher.Register(cmd, Guard(cmd, (r, sink) => Reply(r, sink, run(r))));

    /// <summary>환자 자료 답: 조각으로 나눠 보낸다</summary>
    private void Patient(string cmd, Func<Request, string> run) => dispatcher.Register(cmd, Guard(cmd, (r, sink) => Chunker.Send(sink, r.Id, run(r))));

    // ---- 짝(REQ-18102) ----

    private void Pair(string clinic)
    {
        refusal = DoorErrors.NotPaired;
        stamp = parts.Store.Stamp;
        var known = parts.Store.Clinic;
        if (known != null && known != clinic)
        {
            refusal = DoorErrors.OtherClinic;
            mine?.Close();
            throw new HelperException(refusal);
        }
        if (known == null) parts.Store.Pair(clinic);
        refusal = null;
        if (known == null) parts.PairChanged();
    }

    // ---- 불러오기(REQ-18105) ----

    private JsonObject Start(Request r)
    {
        lastQuiet = quiet.Ours || (r.Args.TryGetProperty("quiet", out var asked) && asked.GetBoolean());
        // 저절로 불러오기는 ERP 저절로 회차처럼 PC를 2분 넘게 안 쓸 때만 시작한다(AC-18118.3)
        if (lastQuiet && !quiet.Idle) throw new HelperException(AutoErrors.NotIdle);
        var session = new PullSession(parts, lastQuiet, lost);
        if (!parts.Queue.TryStart(e => e.RunPull(session.Run), parts.StartWait)) throw new HelperException(AutoErrors.Busy);
        if (lastQuiet) quiet.Started(session);
        setPull(session);
        if (session.WaitOpen() is string code) throw new HelperException(code);
        mine = session;
        return new JsonObject { ["pull"] = session.Id };
    }

    /// <summary>이 연결이 연 그 번호의 불러오기. 모르는 번호면 null</summary>
    private PullSession? Mine(Request r) => mine is { } session && session.Id == Text(r, "pull") && ReferenceEquals(session, pull()) ? session : null;

    private JsonObject Ask(Request r, PullAsk ask) => new() { ["ask"] = (Mine(r) ?? throw new HelperException(DoorErrors.Pull)).Add(ask) };

    // ---- ERP(REQ-18114) ----

    private JsonObject Fill(Request r)
    {
        var (from, to) = (Text(r, "from"), Text(r, "to"));
        if (!RangeRule.IsValid(from, to, Ymd.Today(parts.Now()))) throw new HelperException(AutoErrors.DateRange);
        var fill = new UiCommand { Kind = UiCommandKind.FillRange, Day = from, End = to };
        if (!parts.Queue.TryStart(e => e.Handle(fill), parts.StartWait)) throw new HelperException(AutoErrors.Busy);
        return new JsonObject { ["started"] = true };
    }

    private static AutoSettings Schedule(JsonElement a) => new()
    {
        On = a.GetProperty("on").GetBoolean(),
        Hour = a.GetProperty("hour").GetInt32(),
        // 도우미 시간표는 5분 단위(설정 창 · 설정 파일과 같음)
        Minute = a.GetProperty("minute").GetInt32() / 5 * 5,
        Days = new SortedSet<int>(a.GetProperty("days").EnumerateArray().Select(d => d.GetInt32())).ToArray(),
        Which = a.GetProperty("which").GetString() == "yesterday" ? FillWhich.PrevDay : FillWhich.SameDay,
        Missed = a.GetProperty("missed").GetBoolean(),
    };
}
