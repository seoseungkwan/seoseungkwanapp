using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Threading;
using ErpAuto.Core.Contracts;
using ErpAuto.Core.Schedule;
using Precheck.Core.Protocol;

namespace ErpAuto.Tray.Run.Door;

/// <summary>웹의 부탁 하나(표 하나 또는 처방 환자 줄들)</summary>
public sealed class PullAsk
{
    private readonly bool rx;
    private readonly string report, grid, from, to;
    private readonly int? pick;
    private readonly IReadOnlyList<string>? codes;

    private PullAsk(bool rx, string report, string grid, string from, string to, int? pick, IReadOnlyList<string>? codes)
    {
        this.rx = rx;
        this.report = report;
        this.grid = grid;
        this.from = from;
        this.to = to;
        this.pick = pick;
        this.codes = codes;
    }

    public static PullAsk Sheet(string report, string grid, string from, string to, int? pick) => new(false, report, grid, from, to, pick, null);

    public static PullAsk Rx(string from, string to, IReadOnlyList<string>? codes) => new(true, "rx", "upper", from, to, null, codes);

    public int Id { get; internal set; }

    /// <summary>바로 앞 표의 줄을 누르는 부탁: 같은 관에서만 된다(REQ-18103.4)</summary>
    public bool Picks => pick != null;

    /// <param name="since">저절로 부탁이면 일꾼이 누르기 바로 앞마다 이 뒤의 사람 입력을 본다(AC-18118.3)</param>
    public string Line(int id, long? since) => rx ? PullMessages.RxRequest(id, from, to, codes, since) : PullMessages.SheetRequest(id, report, grid, from, to, pick, since);

    /// <summary>일꾼의 한도: 기간 표 3분, 처방은 코드마다 30초 더(많아야 90분), 앞 검색이 덜 끝났으면 5분 더</summary>
    public TimeSpan Need => TimeSpan.FromMinutes(3 + 5) + (rx ? TimeSpan.FromSeconds(Math.Min(180, codes is { Count: > 0 } ? codes.Count : 180) * 30) : TimeSpan.Zero);
}

/// <summary>
/// 불러오기 한 번(spec uis-helper REQ-18105): 회차 스레드가 <see cref="Run"/>으로 일꾼 관을 연 채 부탁을 차례로 넘기고, 창구 스레드는
/// <see cref="Add"/> · <see cref="Next"/> · <see cref="Stop"/>만 부른다. 엑셀 바이트는 이 줄(메모리)에만 있다가 next로 나가고, 닫히면 버린다
/// </summary>
public sealed class PullSession
{
    /// <summary>웹이 가져가지 않은 엑셀은 이만큼까지만 들고 있는다(넘으면 일꾼을 기다리게 함)</summary>
    private const int MaxHeld = 8;
    private const long MaxHeldBytes = 96L * 1024 * 1024;
    /// <summary>백업을 기다리는 동안 일꾼이 더 쓰는 때 + 넉넉히</summary>
    private static readonly TimeSpan Slack = TimeSpan.FromMinutes(31);
    /// <summary>일꾼 예약 작업은 2시간이면 윈도가 끈다(PT2H): 그 앞에 관을 새로 연다</summary>
    private static readonly TimeSpan PipeLife = TimeSpan.FromMinutes(110);
    private static readonly TimeSpan Beat = TimeSpan.FromMilliseconds(100);

    private sealed class Happened
    {
        public string Type = "";
        public int Ask;
        public string? Code, Name, Why;
        public double? Qty;
        public byte[]? Bytes;
    }

    private readonly DoorParts parts;
    private readonly bool quiet;
    private readonly Func<bool> lost;
    private readonly object gate = new();
    private readonly Queue<PullAsk> asks = new();
    private readonly LinkedList<Happened> events = new();
    private readonly ManualResetEventSlim opened = new(false);
    private readonly Stopwatch clock = Stopwatch.StartNew();
    private string? openCode;
    private TimeSpan heard;
    private int inside;
    private long heldBytes;
    private int lastAsk, done, total;
    private PullAsk? running;
    private bool stopping, closing, closed;
    /// <summary>이 불러오기에서 더 누르지 않는 까닭(사람이 씀 · ERP 차례 · 엑셀이 남았을 수 있음). 남은 · 새 부탁이 모두 이 번호로 끝난다</summary>
    private string? over;
    private long sinceMs, agentInput;
    private readonly DateTimeOffset began;
    /// <summary>마지막으로 일이 나아간 때(<see cref="DoorParts.Elapsed"/>)</summary>
    private TimeSpan moved;
    /// <summary>ERP 회차에 비킨 때 · 비킬지 마지막으로 본 때</summary>
    private TimeSpan? yielded;
    private TimeSpan looked;

    public PullSession(DoorParts parts, bool quiet, Func<bool> lost)
    {
        this.parts = parts;
        this.quiet = quiet;
        this.lost = lost;
        Id = Guid.NewGuid().ToString("N");
        began = parts.Now();
        sinceMs = began.ToUnixTimeMilliseconds();
        moved = parts.Elapsed();
    }

    /// <summary>32자 16진</summary>
    public string Id { get; }

    /// <summary>저절로 하는 것(버튼이 아님)</summary>
    public bool Quiet => quiet;

    // ---- 창구 스레드 ----

    /// <summary>명령 하나가 들어옴 · 나감(조용함을 재는 자리, AC-18105.3)</summary>
    public void Enter()
    {
        lock (gate) inside++;
    }

    public void Leave()
    {
        lock (gate)
        {
            inside--;
            heard = clock.Elapsed;
        }
    }

    /// <summary>일꾼 관이 열릴 때까지. 열렸으면 null, 아니면 까닭 번호. 그 사이 닫히면(조용한 쪽이 비킴 · 병원 연결 지우기) 더 기다리지 않는다</summary>
    public string? WaitOpen()
    {
        while (!opened.Wait(Beat))
        {
            lock (gate)
            {
                if (closing) return AutoErrors.Cancelled;
            }
        }
        return openCode;
    }

    public int Add(PullAsk ask)
    {
        lock (gate)
        {
            if (closed || closing) throw new HelperException(DoorErrors.Pull);
            ask.Id = ++lastAsk;
            asks.Enqueue(ask);
            moved = parts.Elapsed();
            Monitor.PulseAll(gate);
            return ask.Id;
        }
    }

    /// <summary>도는 부탁과 남은 부탁을 버린다. 부탁마다 fail E-AUTO-CANCELLED가 온다</summary>
    public void Stop()
    {
        lock (gate)
        {
            stopping = running != null;
            while (asks.Count > 0) Put(new Happened { Type = "fail", Ask = asks.Dequeue().Id, Why = AutoErrors.Cancelled });
            Monitor.PulseAll(gate);
        }
    }

    public void Close()
    {
        lock (gate)
        {
            closing = true;
            Monitor.PulseAll(gate);
        }
    }

    /// <summary>다음 사건 하나(없으면 wait까지 기다림)를 PullNext JSON으로</summary>
    public string Next(TimeSpan wait)
    {
        Happened? one = null;
        string state;
        int at, of;
        lock (gate)
        {
            var until = clock.Elapsed + wait;
            while (events.Count == 0 && !closed && !closing)
            {
                var left = until - clock.Elapsed;
                if (left <= TimeSpan.Zero || !Monitor.Wait(gate, left)) break;
            }
            if (events.First is { } first && !closing)
            {
                one = first.Value;
                events.RemoveFirst();
                heldBytes -= one.Bytes?.Length ?? 0;
                Monitor.PulseAll(gate);
            }
            state = closed || closing ? "closed" : running != null || asks.Count > 0 ? "busy" : "idle";
            (at, of) = (done, total);
        }
        return Json(state, at, of, one);
    }

    /// <summary>모르거나 닫힌 불러오기의 next</summary>
    public static string ClosedJson { get; } = Json("closed", 0, 0, null);

    private static string Json(string state, int done, int total, Happened? e)
    {
        using var buffer = new MemoryStream();
        using (var w = new Utf8JsonWriter(buffer, new JsonWriterOptions { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping }))
        {
            w.WriteStartObject();
            w.WriteString("state", state);
            w.WriteNumber("done", done);
            w.WriteNumber("total", total);
            if (e == null) w.WriteNull("event");
            else
            {
                w.WriteStartObject("event");
                w.WriteString("type", e.Type);
                w.WriteNumber("ask", e.Ask);
                if (e.Type == "fail") w.WriteString("code", e.Why);
                else if (e.Code != null) w.WriteString("code", e.Code);
                if (e.Name != null) w.WriteString("name", e.Name);
                if (e.Type == "miss") w.WriteString("why", e.Why);
                if (e.Qty is double qty) w.WriteNumber("qty", qty);
                if (e.Bytes != null) w.WriteBase64String("data", e.Bytes);
                w.WriteEndObject();
            }
            w.WriteEndObject();
        }
        return Encoding.UTF8.GetString(buffer.GetBuffer(), 0, (int)buffer.Length);
    }

    // ---- 회차 스레드 ----

    /// <summary>닫힐 때까지. 연결이 끊기거나, 정한 시간 동안 아무 명령이 없거나, 일이 나아가지 않거나, ERP 회차에 비켰으면 스스로 닫는다</summary>
    public void Run()
    {
        IPullPipe? pipe = null;
        try
        {
            pipe = parts.Link.OpenPull(out openCode);
            if (pipe == null)
            {
                openCode ??= AutoErrors.Agent;
                return;
            }
            var opening = clock.Elapsed;
            parts.Engine.SeeFstat(pipe.Check());
            lock (gate)
            {
                heard = clock.Elapsed;
                moved = parts.Elapsed();
            }
            opened.Set();
            while (Take() is PullAsk ask)
            {
                // 앞 표와 이 표 사이에 사람이 썼나: 한 번 누르고 나면 마지막 입력이 그 누름으로 덮여 모른다
                Watch(agentInput);
                var code = over;
                if (code == null)
                {
                    // pick은 앞 표와 같은 관이어야 하므로 그대로 넘긴다
                    if (pipe != null && (pipe.Broken || (!ask.Picks && clock.Elapsed - opening + ask.Need > PipeLife && clock.Elapsed - opening > TimeSpan.FromMinutes(1))))
                    {
                        pipe.Dispose();
                        pipe = null;
                    }
                    if (pipe == null)
                    {
                        pipe = parts.Link.OpenPull(out code);
                        opening = clock.Elapsed;
                        if (pipe == null) code ??= AutoErrors.Agent;
                    }
                    if (pipe != null) code = One(pipe, ask);
                }
                Finish(ask, code);
            }
        }
        finally
        {
            lock (gate)
            {
                closed = true;
                running = null;
                asks.Clear();
                events.Clear();
                heldBytes = 0;
                Monitor.PulseAll(gate);
            }
            // 관을 놓으면 일꾼은 cancel과 같이 하고 회차 폴더를 지운다
            pipe?.Dispose();
            // 열다가 뜻밖의 오류로 끝나면 '열렸다'고 답하지 않는다
            if (!opened.IsSet) openCode ??= AutoErrors.Agent;
            opened.Set();
        }
    }

    /// <summary>
    /// 연결이 끊겼거나, 조용한 지 오래됐거나(명령을 처리하는 동안은 조용한 것이 아님), 일이 나아간 지 오래됐거나, 비킨 지 오래됨
    /// </summary>
    private bool Gone() => lost() || (inside == 0 && clock.Elapsed - heard > parts.Silence)
        || parts.Elapsed() - moved > parts.Stall || (yielded is { } at && clock.Elapsed - at > parts.Silence);

    /// <summary>
    /// ERP 저절로 회차는 그날 안에 돌아야 한다(AC-18105.4): 비킬 때가 됐으면 도는 부탁을 멈추고 남은 · 새 부탁도 누르지 않는다.
    /// 웹은 받은 데까지 두고 닫으며, 안 닫아도 <see cref="DoorParts.Silence"/> 뒤에는 스스로 닫는다. gate를 쥐지 않고 부른다
    /// </summary>
    private void Yield()
    {
        if (yielded != null || clock.Elapsed - looked < parts.YieldBeat) return;
        looked = clock.Elapsed;
        if (!parts.Engine.PullYields(began)) return;
        lock (gate)
        {
            over ??= AutoErrors.Busy;
            yielded = clock.Elapsed;
        }
    }

    private PullAsk? Take()
    {
        for (;;)
        {
            Yield();
            lock (gate)
            {
                if (closing || Gone()) return null;
                if (asks.Count == 0)
                {
                    Monitor.Wait(gate, Beat);
                    continue;
                }
                running = asks.Dequeue();
                stopping = false;
                done = total = 0;
                moved = parts.Elapsed();
                return running;
            }
        }
    }

    private bool Halt()
    {
        Yield();
        lock (gate)
        {
            // 멈춘 부탁의 끝이 '일이 나아감'으로 세어져 다시 이어지지 않게, 한 번 닫기로 했으면 닫는다
            if (Gone()) closing = true;
            return stopping || closing || over != null;
        }
    }

    private string? One(IPullPipe pipe, PullAsk ask)
    {
        var join = new PullFileJoin();
        // 일꾼이 제 누름을 사람 입력으로 보지 않게, 앞 부탁에서 마지막으로 누른 때의 1초 뒤부터 본다
        long? since = !quiet ? null : agentInput == 0 ? sinceMs : Math.Max(sinceMs, agentInput + ScheduleRules.AgentInputGraceMs);
        return pipe.Ask(id => ask.Line(id, since), ask.Need + Slack, (reply, inputAt) =>
        {
            lock (gate) moved = parts.Elapsed();
            if (reply.Kind == PullReplyKind.Miss)
            {
                Offer(new Happened { Type = "miss", Ask = ask.Id, Code = reply.Code, Name = reply.Name, Why = reply.Why });
            }
            else if (reply.Kind == PullReplyKind.Progress)
            {
                Watch(inputAt);
                lock (gate) (done, total) = (reply.Done, reply.Total);
            }
            else if (join.Take(reply) is PullFile file)
            {
                Offer(new Happened { Type = "file", Ask = ask.Id, Code = file.Code, Name = file.Name, Qty = file.Qty, Bytes = file.Bytes });
            }
        }, Halt);
    }

    /// <summary>저절로 불러오기만(AC-18118.3): 사람이 쓰기 시작하면 다음 누르기 전에 멈춘다. 일꾼이 누른 입력은 뺀다(ERP 저절로 회차와 같은 규칙)</summary>
    private void Watch(long inputAt)
    {
        if (inputAt > agentInput) agentInput = inputAt;
        if (quiet && over == null && ScheduleRules.PauseForInput(false, RunStep.Export, parts.Idle.LastInput.ToUnixTimeMilliseconds(), sinceMs, agentInput)) over = AutoErrors.NotIdle;
    }

    private void Finish(PullAsk ask, string? code)
    {
        if (code == AutoErrors.UisLogin) parts.Engine.SeeFstat(FstatState.Login);
        // 엑셀이 남았을 수 있으면 새 엑셀을 더 만들지 않는다(ERP 회차의 AC-17011.16과 같은 까닭)
        if (AutoErrors.MayRemain(code)) parts.Engine.PullRemains(code!);
        lock (gate)
        {
            if (code == AutoErrors.Cancelled && over != null && !stopping) code = over;
            // 일꾼이 누르기 바로 앞에 사람을 봄
            if (AutoErrors.MayRemain(code) || code == AutoErrors.NotIdle) over = code;
            running = null;
            stopping = false;
            moved = parts.Elapsed();
            Put(new Happened { Type = code == null ? "done" : "fail", Ask = ask.Id, Why = code });
            Monitor.PulseAll(gate);
        }
    }

    private void Offer(Happened one)
    {
        for (;;)
        {
            Yield();
            lock (gate)
            {
                if (events.Count > 0 && (events.Count >= MaxHeld || heldBytes + (one.Bytes?.Length ?? 0) > MaxHeldBytes) && !stopping && !closing && !Gone())
                {
                    Monitor.Wait(gate, Beat);
                    continue;
                }
                Put(one);
                Monitor.PulseAll(gate);
                return;
            }
        }
    }

    private void Put(Happened one)
    {
        events.AddLast(one);
        heldBytes += one.Bytes?.Length ?? 0;
    }
}
