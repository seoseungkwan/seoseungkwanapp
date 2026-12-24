using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using ErpAuto.Core.Contracts;
using ErpAuto.Core.Schedule;
using ErpAuto.Uis;
using Precheck.Core.Erp;
using Precheck.Core.Phone;
using Precheck.Core.Protocol;

namespace ErpAuto.Tray.Run.Door;

/// <summary>폰으로 ERP 채우기의 번호(spec phone-erp-uis design.md 2절). 글은 웹 lib/errors.ts에 있다</summary>
public static class PhoneErpErrors
{
    /// <summary>이 PC에서 [코드 설정]을 한 번도 안 했다</summary>
    public const string Setup = "E-PHONE-ERP-SETUP";
    /// <summary>폰이 본 숫자를 이제 쥐고 있지 않다(지났거나 새로 받음)</summary>
    public const string Changed = "E-PHONE-ERP-CHANGED";
}

/// <summary>
/// 폰이 시킨 받기 하나와 받은 숫자 · 채우기(spec phone-erp-uis REQ-20004 ~ 20006, design.md 3절). 창구가 하나 쥐고 연결이 바뀌어도 그대로다.
/// 쉬기를 기다리는 동안은 회차 스레드를 쥐지 않는다: 때가 되면 하루씩 받고, 사람이 PC를 만지면 놓았다가 다시 쉬면 잇는다.
/// 숫자 · 쪽지는 이 메모리에만 있다(파일 · 기록에 쓰지 않는다)
/// </summary>
public sealed class PhoneErp : IDisposable
{
    /// <summary>쉬기를 기다리는 한도(AC-20004.1). 받다가 멈추면 거기서부터 다시 센다</summary>
    private static readonly TimeSpan WaitLimit = TimeSpan.FromMinutes(30);
    /// <summary>받은 숫자를 쥐는 한도(AC-20004.5)</summary>
    private static readonly TimeSpan Keep = TimeSpan.FromHours(3);
    private const int MaxSheets = 3;
    /// <summary>ERP 창이 열리기를 기다렸다 답하는 한도</summary>
    private static readonly TimeSpan OpenWait = TimeSpan.FromSeconds(60);
    /// <summary>기관 표: 병원 값(sha256 hex 64자)의 앞 20자. 짝 · 서명 글에 든다</summary>
    private const int InstitutionLength = 20;
    private const int MaxWarn = 500;

    /// <summary>폰이 시킨 받기</summary>
    private sealed class Asked
    {
        public Asked(string from, string to, string hospital, DateTimeOffset since)
        {
            Pull = new PhonePull(from, to);
            Hospital = hospital;
            Since = since;
        }

        public readonly string Id = Guid.NewGuid().ToString("N");
        public readonly PhonePull Pull;
        public readonly string Hospital;
        /// <summary>쉬기를 기다리기 시작한 때</summary>
        public DateTimeOffset Since;
        /// <summary>회차 스레드에 넘기는 중</summary>
        public bool Starting;
        public bool Running;

        public string From => Pull.Days[0];
        public string To => Pull.Days[Pull.Days.Count - 1];
    }

    /// <summary>다 받은 숫자. Job이 폰이 보고 서명하는 글이고 그대로 ERP에 넣는다</summary>
    private sealed class Sheet
    {
        public string Id = "", From = "", To = "", Job = "", Hash = "";
        public DateTimeOffset At;
        public IReadOnlyList<PhoneDay> Days = Array.Empty<PhoneDay>();
        public UisErpSettings Codes = UisSettings.Empty();
        public IReadOnlyList<IReadOnlyList<string?>> Whys = Array.Empty<IReadOnlyList<string?>>();
        public IReadOnlyList<(string Date, string Text)> Warns = Array.Empty<(string, string)>();
        /// <summary>폰을 다시 열면 보일 것인가(채운 숫자는 다시 띄우지 않는다)</summary>
        public bool Shown = true;
    }

    private sealed class Failure
    {
        public string Id = "", From = "", To = "", Code = "";
        public DateTimeOffset At;
    }

    private readonly DoorParts parts;
    private readonly RemoteApprovals approvals;
    private readonly Timer timer;
    private readonly object gate = new();
    private readonly List<Sheet> sheets = new();
    private Asked? asked;
    private Failure? fail;
    private PhoneFill? fill;
    private string fillId = "";
    /// <summary>[병원 연결 지우기] · [늘 연결 끄기]마다 하나씩 는다. 그 앞에 넘긴 채우기는 시작하지 않는다</summary>
    private int forgets;

    internal PhoneErp(DoorParts parts, PhoneLinkStore links)
    {
        this.parts = parts;
        approvals = new RemoteApprovals(links, () => parts.Now());
        timer = new Timer(_ => Beat(), null, Timeout.InfiniteTimeSpan, Timeout.InfiniteTimeSpan);
    }

    /// <summary>폰이 시킨 것이 기다리거나 도는 중(새 판 바꾸기를 미룬다, AC-20002.6)</summary>
    public bool Active
    {
        get
        {
            lock (gate) return asked != null || Filling;
        }
    }

    private bool Filling => fill is { Run.IsLive: true };

    private bool IsIdle => IdleGate.Decide(parts.Now(), parts.Idle.LastInput, parts.Idle.Locked) == IdleDecision.Start;

    /// <summary>짝을 맺은 병원의 기관 표</summary>
    internal string Institution => (parts.Store.Clinic ?? throw new HelperException(DoorErrors.NotPaired)).Substring(0, InstitutionLength);

    // ---- 받기 ----

    /// <summary>받기를 시작한다. 받기의 번호가 곧 받은 숫자의 이름표다</summary>
    public string Nums(string from, string to, string hospital)
    {
        if (!parts.Engine.HasCodes) throw new HelperException(PhoneErpErrors.Setup);
        if (!RangeRule.IsValid(from, to, Ymd.Today(parts.Now()))) throw new HelperException(AutoErrors.DateRange);
        int stamp;
        lock (gate) stamp = forgets;
        // [병원 연결 지우기]와 겹치면 시작하지 않는다: 짝을 다시 보고, 그 뒤에 지웠는지도 본다
        _ = Institution;
        var since = parts.Now();
        Asked next;
        lock (gate)
        {
            if (stamp != forgets) throw new HelperException(DoorErrors.NotPaired);
            if (asked != null || Filling || parts.Engine.Working) throw new HelperException(AutoErrors.Busy);
            if (parts.Idle.Locked) throw new HelperException(AutoErrors.Locked);
            fail = null;
            asked = next = new Asked(from, to, hospital, since);
        }
        SetTimer(TimeSpan.Zero);
        return next.Id;
    }

    private void SetTimer(TimeSpan due)
    {
        try
        {
            timer.Change(due, due == Timeout.InfiniteTimeSpan ? due : parts.PhoneBeat);
        }
        catch (ObjectDisposedException) { } // 도우미가 끝나는 중
    }

    private void Beat()
    {
        try
        {
            Look();
        }
        catch (Exception) { } // 시계 스레드에서 나온 오류로 도우미가 죽지 않게: 다음 차례에 다시 본다
    }

    /// <summary>기다리는 받기를 한 번 본다: 잠겼거나 30분이 지났으면 끝내고, PC를 2분 넘게 안 쓰고 다른 일이 없으면 시작한다</summary>
    public void Look()
    {
        Asked one;
        lock (gate)
        {
            if (asked == null) SetTimer(Timeout.InfiniteTimeSpan);
            if (asked == null || asked.Running || asked.Starting) return;
            one = asked;
            if (parts.Idle.Locked)
            {
                End(one, AutoErrors.Locked);
                return;
            }
            if (parts.Now() - one.Since >= WaitLimit)
            {
                End(one, AutoErrors.NotIdle);
                return;
            }
            if (!IsIdle || parts.Engine.Busy) return;
            one.Starting = true;
        }
        if (parts.Queue.TryStart(engine => Receive(engine, one), parts.StartWait)) return;
        lock (gate) one.Starting = false;
    }

    /// <summary>회차 스레드에서: 받을 수 있는 데까지 받는다</summary>
    private void Receive(RunEngine engine, Asked one)
    {
        lock (gate)
        {
            one.Starting = false;
            // 넘어오는 사이에 그만뒀거나 사람이 PC를 만졌다
            if (!ReferenceEquals(asked, one) || !IsIdle) return;
            one.Running = true;
        }
        var end = engine.RunPhonePull(one.Pull);
        var (sheet, code) = end == PhonePullEnd.Done && !one.Pull.Stopping ? Make(one) : (null, one.Pull.Code);
        lock (gate)
        {
            one.Running = false;
            if (!ReferenceEquals(asked, one)) return;
            if (one.Pull.Stopping)
            {
                // 폰에서 그만뒀다. 다만 환자 엑셀이 남았을 수 있으면 알린다
                asked = null;
                if (end == PhonePullEnd.Failed && AutoErrors.MayRemain(code)) End(one, code!);
            }
            else if (end == PhonePullEnd.Again) one.Since = parts.Now();
            // 의사랑 PC에서 [멈추기]를 눌렀다
            else if (end == PhonePullEnd.Stopped) End(one, AutoErrors.Cancelled);
            else if (sheet == null) End(one, code ?? AutoErrors.Agent);
            else
            {
                asked = null;
                sheets.Add(sheet);
                if (sheets.Count > MaxSheets) sheets.RemoveAt(0);
            }
        }
    }

    /// <summary>받기를 까닭과 함께 끝낸다(gate 안에서)</summary>
    private void End(Asked one, string code)
    {
        asked = null;
        fail = new Failure { Id = one.Id, From = one.From, To = one.To, Code = code, At = parts.Now() };
    }

    /// <summary>받은 날들 → 폰이 볼 쪽지. 셈은 지금 채우기와 같은 것이다(AC-20005.2). 넣을 숫자가 없거나 쪽지가 되지 않으면 번호</summary>
    private (Sheet? Sheet, string? Code) Make(Asked one)
    {
        try
        {
            var pull = one.Pull;
            var reads = pull.Got.SelectMany(d => d.Reads).ToList();
            var at = parts.Now();
            var job = UisJob.Of(reads, pull.Codes, one.Id, at.ToUnixTimeMilliseconds(), treats: true, one.Hospital, out var whys);
            if (job == null) return (null, AutoErrors.NoValues);
            var days = new HashSet<string>(job["days"]!.AsArray().Select(d => d!["date"]!.GetValue<string>()), StringComparer.Ordinal);
            // 폰이 서명할 글 · 채울 글은 다시 읽어 쓴 이 글 하나다
            var text = FillJobCheck.Read(job.ToJsonString());
            if (text == null) return (null, ErpErrors.Job);
            var warns = UisDay.Of(reads).Where(d => days.Contains(d.Date)).SelectMany(d => UisCells.Warnings(d, pull.Codes).Select(w => (d.Date, w.Length > MaxWarn ? w.Substring(0, MaxWarn) : w))).ToList();
            return (new Sheet { Id = one.Id, From = one.From, To = one.To, At = at, Job = text, Hash = HashOf(text), Days = pull.Got.ToList(), Codes = pull.Codes, Whys = whys, Warns = warns }, null);
        }
        catch (Exception e) when (e is not OutOfMemoryException)
        {
            // 예외 글은 어디에도 남기지 않는다
            return (null, AutoErrors.Agent);
        }
    }

    private static string HashOf(string text)
    {
        using var sha = SHA256.Create();
        return string.Concat(sha.ComputeHash(Encoding.UTF8.GetBytes(text)).Select(b => b.ToString("x2", CultureInfo.InvariantCulture)));
    }

    // ---- 보기 ----

    /// <summary>uis.phone.state의 답. 칸은 웹 uisPhoneProtocol.ts와 꼭 같아야 한다</summary>
    public JsonObject State()
    {
        lock (gate)
        {
            Prune();
            var sheet = sheets.LastOrDefault(s => s.Shown);
            return new JsonObject
            {
                ["v"] = 1,
                ["institution"] = Institution,
                ["setup"] = parts.Engine.HasCodes,
                ["pull"] = PullOf(asked),
                ["sheet"] = sheet == null ? null : new JsonObject { ["id"] = sheet.Id, ["from"] = sheet.From, ["to"] = sheet.To, ["at"] = sheet.At.ToUnixTimeMilliseconds() },
                ["fail"] = fail == null ? null : new JsonObject { ["id"] = fail.Id, ["from"] = fail.From, ["to"] = fail.To, ["at"] = fail.At.ToUnixTimeMilliseconds(), ["code"] = fail.Code },
                ["fill"] = JsonSerializer.SerializeToNode((fill?.Run.Status(false) ?? FillStatus.None).Reply()),
            };
        }
    }

    private static JsonObject? PullOf(Asked? one)
    {
        if (one == null) return null;
        var i = one.Pull.Index;
        return new JsonObject
        {
            ["id"] = one.Id,
            ["from"] = one.From,
            ["to"] = one.To,
            ["i"] = i + 1,
            ["of"] = one.Pull.Days.Count,
            ["day"] = one.Pull.Days[i],
            // 일꾼이 받는 차례: 매출 → 처방 → 환자 수(보고서 둘) → 예약
            ["step"] = one.Pull.Done switch { null => "wait", 0 => "income", 1 => "rx", 2 or 3 => "visits", _ => "rsv" },
        };
    }

    /// <summary>받은 숫자: 쪽지 글 그대로와, 쪽지의 날 × 칸 차례로 비운 까닭 · 확인할 것</summary>
    public JsonObject SheetOf(string id)
    {
        lock (gate)
        {
            Prune();
            var sheet = sheets.Find(s => s.Id == id) ?? throw new HelperException(PhoneErpErrors.Changed);
            return new JsonObject
            {
                ["id"] = sheet.Id,
                ["from"] = sheet.From,
                ["to"] = sheet.To,
                ["at"] = sheet.At.ToUnixTimeMilliseconds(),
                ["job"] = sheet.Job,
                ["whys"] = new JsonArray(sheet.Whys.Select(day => (JsonNode)new JsonArray(day.Select(why => (JsonNode?)why).ToArray())).ToArray()),
                ["warns"] = new JsonArray(sheet.Warns.Select(w => (JsonNode)new JsonObject { ["date"] = w.Date, ["text"] = w.Text }).ToArray()),
            };
        }
    }

    /// <summary>[치우기](AC-20004.5)</summary>
    public void Drop(string id)
    {
        lock (gate) sheets.RemoveAll(s => s.Id == id);
    }

    private void Prune()
    {
        var now = parts.Now();
        sheets.RemoveAll(s => now - s.At >= Keep);
    }

    // ---- 채우기 ----

    /// <summary>
    /// 폰이 승인한 쪽지를 채운다(AC-20005.5 · 20006.1): 쥔 쪽지의 해시 → 서명 → 회차 스레드를 잡음 → 승인을 쓴 것으로 적음 → 시작.
    /// 회차 스레드를 못 잡으면 승인은 쓰지 않은 것으로 남는다. ERP 창을 못 열면 그 번호를 던진다
    /// </summary>
    public void Fill(string hash, string link, string at, string nonce, string sig)
    {
        Sheet sheet;
        int stamp;
        lock (gate)
        {
            Prune();
            sheet = sheets.Find(s => s.Hash == hash) ?? throw new HelperException(PhoneErpErrors.Changed);
            stamp = forgets;
        }
        var next = new PhoneFill(sheet.Job, sheet.Days, sheet.Codes, () => parts.Now());
        // 0 = 승인을 적는 중, 1 = 채운다, 2 = 그만둔다
        var word = 0;
        var told = new ManualResetEventSlim(false);
        void Tell(int what)
        {
            Interlocked.CompareExchange(ref word, what, 0);
            told.Set();
        }
        try
        {
            approvals.CheckErp(link, at, nonce, sig, sheet.Job, Institution, () =>
            {
                lock (gate)
                {
                    if (asked != null || Filling) throw new HelperException(AutoErrors.Busy);
                }
                if (!parts.Queue.TryStart(engine =>
                {
                    told.Wait();
                    if (Volatile.Read(ref word) == 1) Run(engine, sheet, next, stamp);
                }, parts.StartWait)) throw new HelperException(AutoErrors.Busy);
            });
            Tell(1);
        }
        finally
        {
            Tell(2);
        }
        if (next.WaitOpen(OpenWait) is string code) throw new HelperException(code);
    }

    /// <summary>회차 스레드에서: 채우고, 칸을 하나도 바꾸지 않고 끝났으면 받은 숫자를 다시 보인다(AC-20006.3)</summary>
    private void Run(RunEngine engine, Sheet sheet, PhoneFill next, int stamp)
    {
        PhoneFill? last;
        string lastId;
        lock (gate)
        {
            if (stamp != forgets)
            {
                next.OpenError = DoorErrors.NotPaired;
                next.Opened();
                return;
            }
            (last, lastId) = (fill, fillId);
            (fill, fillId) = (next, sheet.Id);
            sheet.Shown = false;
        }
        engine.RunPhoneFill(next, () =>
        {
            lock (gate)
            {
                if (!next.Touched && next.Report?.Status != "done") sheet.Shown = true;
                // 창을 못 열었으면 채운 적이 없는 것이다: 앞에 채운 결과를 그대로 보인다
                if (next.OpenError != null && ReferenceEquals(fill, next)) (fill, fillId) = (last, lastId);
            }
        });
    }

    /// <summary>화면에 보이던 그 받기 · 그 채우기만 멈춘다(AC-20004.4 · 20006.4)</summary>
    public void Stop(string id)
    {
        object? run = null;
        lock (gate)
        {
            if (asked is { } one && one.Id == id)
            {
                one.Pull.Stopping = true;
                if (one.Running) run = one.Pull;
                else asked = null;
            }
            else if (Filling && fillId == id)
            {
                // 창이 열리기 앞이어도 남는다: 첫 걸음에서 부탁한다
                fill!.Run.Stop();
                run = fill;
            }
        }
        if (run != null) parts.Engine.StopPhone(run);
    }

    /// <summary>[병원 연결 지우기] · [늘 연결 끄기] · 도우미가 끝날 때: 하던 것을 멈추고 숫자 · 결과를 모두 잊는다</summary>
    public void Forget()
    {
        PhonePull? pull;
        PhoneFill? filling;
        lock (gate)
        {
            forgets++;
            (pull, filling) = (asked?.Pull, Filling ? fill : null);
            if (pull != null) pull.Stopping = true;
            filling?.Run.Stop();
            asked = null;
            fail = null;
            fill = null;
            sheets.Clear();
        }
        if (pull != null) parts.Engine.StopPhone(pull);
        if (filling != null) parts.Engine.StopPhone(filling);
    }

    public void Dispose()
    {
        timer.Dispose();
        Forget();
    }
}
