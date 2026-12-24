using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using ErpAuto.Core.Contracts;
using ErpAuto.Core.Schedule;
using ErpAuto.Tray.Run.Door;
using ErpAuto.Uis;
using Precheck.Core.Erp;

namespace ErpAuto.Tray.Run;

/// <summary>
/// 트레이 돌리기 몸통(spec erp-auto TASK-7, design.md 7 · 8절). 회차 · 시간표(Tick · Handle)는 한 스레드에서만 부른다.
/// [멈추기](AskStop) · 설정 명령(ApplySettings) · Publish는 아무 스레드에서 불러도 된다(파일은 한 번에 하나씩, AC-17023.3).
/// 시간표 규칙(TASK-1) → 쉬기 · 잠김 → 일꾼 export → UisJob.Of → ErpWindow.Open(auto) · 최소화 → report → 상태 · 다시 하기 · 기록.
/// 트레이로는 합계 숫자 · 칸 수 · 번호만 온다. 기록 줄에는 날짜 · 결과 · 칸 수만 쓴다
/// </summary>
public sealed class RunEngine
{
    /// <summary>ERP 단계에서 report:를 기다리는 시간(AC-17013.8)</summary>
    public static readonly TimeSpan FillWait = TimeSpan.FromMinutes(10);
    public const string HeldFile = "held.json";
    /// <summary>폰 채우기의 끝을 기다리며 끊겼는지 보는 간격(spec phone-erp-uis AC-20006.2)</summary>
    private static readonly TimeSpan PhoneBeat = TimeSpan.FromSeconds(5);

    private sealed class Pending
    {
        public Pending(DateTimeOffset at, RetryFrom from, List<ErpUisRead>? reads, string rules)
        {
            At = at;
            From = from;
            Reads = reads;
            Rules = rules;
        }

        public DateTimeOffset At { get; }
        public RetryFrom From { get; }
        public List<ErpUisRead>? Reads { get; }
        /// <summary>Reads를 받을 때 보낸 규칙(<see cref="RuleText"/>)</summary>
        public string Rules { get; }
    }

    private sealed class DayJob
    {
        public DayJob(string day, RunHow how, RetryFrom from, List<ErpUisRead>? reads, int k = 0, int n = 0, string rules = "")
        {
            Rules = rules;
            Day = day;
            How = how;
            From = from;
            Reads = reads;
            K = k;
            N = n;
        }

        public string Day { get; }
        public RunHow How { get; }
        public RetryFrom From { get; }
        public List<ErpUisRead>? Reads { get; }
        /// <summary>Reads를 받을 때 보낸 규칙. 회차가 돌면 이번에 쓴 규칙으로 바뀐다</summary>
        public string Rules { get; set; }
        /// <summary>기간 채우기의 몇째 날 · 날 수(그 밖은 0)</summary>
        public int K { get; }
        public int N { get; }
    }

    /// <summary>도는 기간 채우기(REQ-17023). 알릴 때는 RangeView로 새로 만든다</summary>
    private sealed class RangeRun
    {
        public string Start = "";
        public string End = "";
        public int K;
        public int N;
        public int Filled;
        public bool MoreLeft;
        public int Skipped;
        public readonly List<RangeFail> Failed = new();
        public readonly List<string> NotRun = new();
        public bool Finished;

        public RangeView View() => new()
        {
            Start = Start,
            End = End,
            K = K,
            N = N,
            Filled = Filled,
            MoreLeft = MoreLeft,
            Skipped = Skipped,
            Failed = Failed.Select(f => new RangeFail { Day = f.Day, Code = f.Code }).ToArray(),
            NotRun = NotRun.ToArray(),
            Finished = Finished,
        };
    }

    /// <summary>파일 하나하나를 한 번에 하나씩(설정 명령은 화면 줄에서 바로 오므로 회차 스레드와 겹칠 수 있다, AC-17023.3)</summary>
    private sealed class LockedStore : IRunStore
    {
        private readonly IRunStore inner;
        private readonly object gate;

        public LockedStore(IRunStore inner, object gate)
        {
            this.inner = inner ?? throw new ArgumentNullException(nameof(inner));
            this.gate = gate;
        }

        public ErpAutoSettings ReadSettings() { lock (gate) return inner.ReadSettings(); }
        public void WriteSettings(ErpAutoSettings s) { lock (gate) inner.WriteSettings(s); }
        public ErpAutoState ReadState(string today) { lock (gate) return inner.ReadState(today); }
        public void WriteState(ErpAutoState st, string today) { lock (gate) inner.WriteState(st, today); }
        public void Append(LogLine line) { lock (gate) inner.Append(line); }
        public IReadOnlyList<LogLine> Log { get { lock (gate) return inner.Log; } }
        public string? ReadText(string name) { lock (gate) return inner.ReadText(name); }
        public void WriteText(string name, string text) { lock (gate) inner.WriteText(name, text); }
    }

    private readonly RunParts p;
    /// <summary>파일(설정 · 상태 · 기록 · 작은 글)은 이것으로만</summary>
    private readonly IRunStore store;
    /// <summary>파일 읽고 고쳐 쓰기 · 다시 하기 표(pending)를 지킨다. 이 안에서 Publish · 일꾼 · ERP를 부르지 않는다</summary>
    private readonly object gate = new();
    /// <summary>[멈추기]와 엑셀 받기 시작 · 끝을 맞춘다(AC-17016.2)</summary>
    private readonly object stopGate = new();
    /// <summary>폰 채우기의 멈추기 부탁이 ERP 화면에 닿는 동안 쥔다. 채우기는 이것을 얻어야 끝난다(늦은 부탁이 다음 채우기를 멈추지 않게)</summary>
    private readonly object haltGate = new();
    private readonly Dictionary<string, Pending> pending = new(StringComparer.Ordinal);
    /// <summary>오늘 더 시도하지 않을 날(다시 하기를 다 썼음). 날이 바뀌면 비운다</summary>
    private readonly HashSet<string> spent = new(StringComparer.Ordinal);
    private string spentOn = "";
    private HashSet<string>? held;

    private ErpLink erp = ErpLink.Unknown;
    private DateTimeOffset? erpAt;
    private TrayPhase phase = TrayPhase.Idle;
    private RunView? runView;
    private WaitView? waitView;
    private DoneView? doneView;
    private FailView? failView;
    private string? waitDay;
    private DateTimeOffset? waitSince;
    private RangeRun? range;
    /// <summary>[의사랑에서 다시 받기]가 못 받은 까닭 번호(AC-17015.7)</summary>
    private string? codesFail;
    /// <summary>[의사랑 코드 전부 가져오기]가 도는 중 · 마지막 끝(AC-17015.12 · 13)</summary>
    private CodesRunView? codesRun;
    private CodesNote? codesNote;
    /// <summary>의사랑 통계 상태: 마지막 export · codes 답으로만 정한다(AC-17014.4). 아직 답이 없으면 '확인 전'</summary>
    private UisLink uis;
    /// <summary>이때까지 저절로 돌지 않는다(환자 엑셀이 남았을 수 있음, AC-17011.16). 사람이 누른 회차는 된다</summary>
    private DateTimeOffset? quietUntil;
    /// <summary>이때까지 자료를 저절로 불러오지 않는다(불러오던 엑셀이 남았을 수 있음, spec uis-helper AC-18118.3). ERP 회차 · 버튼 불러오기는 그대로 된다</summary>
    private DateTimeOffset? pullQuietUntil;
    private int runNo;
    /// <summary>회차가 도는 중(그동안 시간표 · 다른 채우기는 시작하지 않음, AC-17023.3)</summary>
    private volatile bool busy;
    /// <summary>잠들지 않게 쥔 겹 수(기간 채우기는 기간 끝까지 한 번, AC-17023.3)</summary>
    private int awakeDepth;
    private volatile bool stopAsked;
    /// <summary>엑셀 받기 중(일꾼 export가 도는 중 — 일꾼에 붙는 중 포함)</summary>
    private volatile bool exporting;
    /// <summary>이번 export에 [멈추기]로 cancel을 보냄</summary>
    private volatile bool stopSent;
    /// <summary>이번 export에 사람 입력으로 cancel을 보냄(AC-17008.3)</summary>
    private volatile bool pauseSent;
    /// <summary>지금 도는 폰이 시킨 일(PhonePull · PhoneFill, spec phone-erp-uis). 없으면 null. stopGate 안에서 바꾼다</summary>
    private object? phoneRun;

    public RunEngine(RunParts parts)
    {
        p = parts ?? throw new ArgumentNullException(nameof(parts));
        store = new LockedStore(p.Store, gate);
    }

    public event Action<TrayState>? Changed;

    /// <summary>회차가 도는 중</summary>
    public bool Busy => busy;
    /// <summary>회차가 아니어도 의사랑을 누르는 일([의사랑에서 다시 받기])까지</summary>
    public bool Working => busy || refreshing;

    /// <summary>웹앱의 자료 불러오기가 이 스레드를 쥠(spec uis-helper REQ-18105)</summary>
    private volatile bool pulling;
    /// <summary>새 판을 일꾼에게 넘기는 중(spec uis-helper REQ-18116)</summary>
    private volatile bool updating;
    /// <summary>[의사랑에서 다시 받기]가 도는 중</summary>
    private volatile bool refreshing;
    /// <summary>ERP 단계 안의 자리: 3 창 열기 · 4 칸 채우기 · 5 저장 확인(웹의 다섯 단계, AC-18114.2)</summary>
    private volatile int fillStep = 3;

    /// <summary>창구 uis.state가 보는 것(아무 스레드에서)</summary>
    public DoorFacts Facts()
    {
        var today = Today;
        var run = runView;
        var settings = store.ReadSettings();
        return new DoorFacts
        {
            Today = today,
            Settings = settings,
            CanTurnOn = store.ReadState(today).FirstNowDone,
            Uis = uis,
            Busy = updating ? null : pulling ? "pull" : refreshing || codesRun != null ? "codes" : busy ? "erp" : null,
            Run = run,
            Range = busy ? RangeNow() : null,
            FillStep = run?.Step == RunStep.Fill ? fillStep : 0,
            Codes = CodeSettings(settings),
            Log = store.Log,
        };
    }

    /// <summary>회차 스레드가 못 한 날을 적는 바로 그때 읽으면 한 번 더 본다</summary>
    private RangeView? RangeNow()
    {
        for (var n = 0; ; n++)
        {
            try { return range?.View(); }
            catch (Exception e) when (n < 3 && (e is InvalidOperationException || e is ArgumentException)) { System.Threading.Thread.Sleep(1); }
        }
    }

    /// <summary>
    /// 웹앱의 자료 불러오기 한 번(AC-18105.1 · 18105.4): 끝날 때까지 이 스레드를 쥔다. 그동안 시간표 · 다른 회차는 시작하지 않고,
    /// 저절로 채울 때가 지났으면 끝난 뒤 다음 Tick이 놓친 회차 규칙대로 돈다
    /// </summary>
    public void RunPull(Action body) => Hold(body, on => pulling = on);

    /// <summary>새 판 넘기기: 불러오기처럼 이 스레드를 쥐어 그동안 다른 회차가 시작하지 않는다(AC-18116.3)</summary>
    public void RunUpdate(Action body) => Hold(body, on => updating = on);

    private void Hold(Action body, Action<bool> mark)
    {
        busy = true;
        mark(true);
        AwakeOn();
        try
        {
            SafePublish();
            body();
        }
        finally
        {
            AwakeOff();
            mark(false);
            busy = false;
            SafePublish();
        }
    }

    /// <summary>
    /// 지금 저절로 불러올 때(REQ-18118). 때가 아니거나, ERP 저절로 회차가 남았거나(다시 하기 · 놓친 날 포함), 다른 쪽이 시간표를 맡았으면 null.
    /// 회차 스레드에서만 부른다
    /// </summary>
    public (DateTime At, int Tries)? QuietSlot()
    {
        var now = p.Clock.Now;
        var s = store.ReadSettings();
        var st = store.ReadState(Ymd.Today(now));
        var slot = QuietTimes.Slot(s, st, now);
        if (slot == null || s.ScheduleOwner != ScheduleOwner.Standalone || !p.OwnSchedule() || (quietUntil != null && now < quietUntil) || (pullQuietUntil != null && now < pullQuietUntil)) return null;
        lock (gate)
        {
            if (s.Auto.On && pending.Count > 0) return null;
        }
        return DueJobs(s, st, now).Count == 0 ? slot : null;
    }

    /// <summary>불러오기가 ERP 저절로 회차를 기다리게 하는 한도 · 자정이 이만큼 남으면 더 기다리게 하지 않음(AC-18105.4)</summary>
    private static readonly TimeSpan PullGrace = TimeSpan.FromMinutes(30), LastHour = TimeSpan.FromMinutes(60);

    /// <summary>
    /// since에 시작한 불러오기가 오늘의 ERP 저절로 회차에 비킬 때인가(AC-18105.4): 채울 시각이 지났고 그날 것이 남았는데, 그 시각과 불러오기 시작 가운데
    /// 늦은 쪽에서 30분이 지났거나 자정까지 한 시간이 안 남았다. 놓친 날만 남았으면 비키지 않는다. 회차 스레드에서만 부른다
    /// </summary>
    public bool PullYields(DateTimeOffset since)
    {
        var now = p.Clock.Now;
        var today = Ymd.Today(now);
        var s = store.ReadSettings();
        var at = Ymd.At(today, s.Auto.Hour, s.Auto.Minute);
        if (now < at || s.ScheduleOwner != ScheduleOwner.Standalone || !p.OwnSchedule() || (quietUntil != null && now < quietUntil)) return false;
        if (now - (since > at ? since : at) < PullGrace && Ymd.At(Ymd.AddDays(today, 1), 0, 0) - now > LastHour) return false;
        var target = ScheduleRules.TargetDay(s.Auto, today);
        return DueJobs(s, store.ReadState(today), now).Any(job => job.Day == target);
    }

    /// <summary>불러오던 엑셀이 남았을 수 있다(번호는 <see cref="AutoErrors.MayRemain"/>): 저절로 불러오기만 쉰다</summary>
    public void PullRemains(string code)
    {
        if (RestUntil(code, p.Clock.Now) is { } until && (pullQuietUntil == null || pullQuietUntil < until)) pullQuietUntil = until;
    }

    /// <summary>
    /// 로그인해 둔 ERP 창을 닫아도 되나(새 판으로 바꾸기, AC-18116.3): 오늘 저절로 회차가 있으면 그것이 끝난 뒤, 없으면 PC를 2분 넘게 안 쓰거나 잠겼을 때.
    /// 회차 스레드에서만 부른다
    /// </summary>
    public bool MayCloseErp()
    {
        var now = p.Clock.Now;
        var today = Ymd.Today(now);
        var s = store.ReadSettings();
        var st = store.ReadState(today);
        var runs = AutoSwitch.IsOn(s, st) && s.ScheduleOwner == ScheduleOwner.Standalone && p.OwnSchedule()
            && s.Auto.Days.Contains(Ymd.Weekday(ScheduleRules.TargetDay(s.Auto, today)));
        if (!runs) return p.Idle.Locked || now - p.Idle.LastInput >= IdleGate.IdleFor;
        lock (gate)
        {
            if (pending.Count > 0) return false;
        }
        return now >= Ymd.At(today, s.Auto.Hour, s.Auto.Minute) && DueJobs(s, st, now).Count == 0;
    }

    /// <summary>
    /// 새 판으로 바꾸느라 닫힌 ERP 창을 다시 열어(작게 내려 둠) 로그인이 살아 있나 본다. 풀렸으면 '로그인 필요' 알림을 바로 띄운다(AC-18116.3).
    /// 주소가 마감일지로 열렸다가 로그인 화면으로 넘어갈 수 있어 hold 동안 그대로일 때만 살아 있다고 본다. 못 보면 '확인 전' 그대로다
    /// </summary>
    public void ReopenErp(TimeSpan limit, TimeSpan hold, TimeSpan beat)
    {
        if (p.Erp.OnErp() == null) return;
        p.Erp.Minimize();
        var watch = Stopwatch.StartNew();
        TimeSpan? since = null;
        for (; watch.Elapsed < limit; Thread.Sleep(beat))
        {
            var signed = p.Erp.Signed();
            if (signed == null) since = null;
            else if (signed == true && watch.Elapsed - (since ??= watch.Elapsed) < hold) continue;
            else
            {
                erp = signed == true ? ErpLink.LoggedIn : ErpLink.LoginNeeded;
                erpAt = p.Clock.Now;
                if (signed == false)
                {
                    phase = TrayPhase.Failed;
                    failView = new FailView { Code = AutoErrors.ErpLogin, Final = true };
                }
                break;
            }
        }
        SafePublish();
    }

    /// <summary>불러오기를 열 때 일꾼이 본 의사랑 통계 상태(AC-18105.2). 모르면 그대로</summary>
    public void SeeFstat(FstatState? seen)
    {
        if (seen == null) return;
        uis = seen switch { FstatState.Running => UisLink.Ok, FstatState.Login => UisLink.NotLoggedIn, _ => UisLink.NotRunning };
        SafePublish();
    }

    /// <summary>웹 ERP 마감 탭의 저절로 채우기(AC-18114.3): 시각 · 요일을 두고 켜거나 끈다. 켤 수 없으면 번호, 아무것도 안 바꾼다</summary>
    public string? SetAuto(AutoSettings next)
    {
        lock (gate)
        {
            var today = Today;
            var s = store.ReadSettings();
            var st = store.ReadState(today);
            var was = s.Auto.On;
            if (next.On && !was && !AutoSwitch.TurnOn(s, st, today).Ok) return AutoErrors.First;
            if (!next.On && was)
            {
                AutoSwitch.TurnOff(s, st);
                pending.Clear();
            }
            s.Auto = next;
            store.WriteSettings(s);
            if (next.On != was) store.WriteState(st, today);
        }
        SafePublish();
        return null;
    }

    /// <summary>웹 [코드 설정]의 저장(AC-18114.5): 받은 글 그대로('같이 있으면 세지 않을 처방' 포함). 시간표는 그대로 둔다</summary>
    public void SetCodes(string codesJson)
    {
        lock (gate)
        {
            var s = store.ReadSettings();
            s.CodesJson = codesJson;
            store.WriteSettings(s);
        }
        SafePublish();
    }

    /// <summary>회차를 시작하는 명령(도는 중에는 받지 않음 — 화면도 단추를 끈다)</summary>
    public static bool StartsRun(UiCommandKind kind) => kind switch
    {
        UiCommandKind.FillNow or UiCommandKind.FillRange or UiCommandKind.RetryRange or UiCommandKind.StartNow
            or UiCommandKind.RetryNow or UiCommandKind.RetryDay or UiCommandKind.RefreshCodes
            or UiCommandKind.AllCodes or UiCommandKind.LoadCodes => true,
        _ => false,
    };

    /// <summary>설정 명령(켜기 · 끄기 · [저장]): 줄 서지 않고 바로 적용한다(AC-17023.3)</summary>
    public static bool IsSettings(UiCommandKind kind) =>
        kind == UiCommandKind.SaveSettings || kind == UiCommandKind.TurnOn || kind == UiCommandKind.TurnOff;

    /// <summary>다시 할 날과 그 때</summary>
    public IReadOnlyDictionary<string, DateTimeOffset> RetryAt
    {
        get
        {
            lock (gate) return pending.ToDictionary(k => k.Key, v => v.Value.At, StringComparer.Ordinal);
        }
    }

    /// <summary>
    /// [멈추기](아무 스레드에서): 엑셀 받기 중이면 일꾼에게 지금 cancel을 보내고 그날은 '멈춤'(다시 안 함, AC-17016.2 · 17011.8).
    /// 일꾼에 붙는 중 · 요청을 쓰는 중이어도 버려지지 않는다(일꾼 쪽이 붙은 바로 뒤 보냄). ERP 단계는 끊지 않고 그 단계가 끝난 뒤 남은 날을 시작하지 않는다
    /// </summary>
    public void AskStop() => AskStop(null);

    /// <summary>폰이 시킨 그 일이 지금 도는 것일 때만 [멈추기](spec phone-erp-uis AC-20006.4). 그새 끝나 다른 회차가 돌면 아무 일도 없다</summary>
    public void StopPhone(object run) => AskStop(run);

    private void AskStop(object? only)
    {
        var send = false;
        PhoneFill? fill;
        lock (stopGate)
        {
            if (only != null && !ReferenceEquals(only, phoneRun)) return;
            stopAsked = true;
            var view = runView;
            if (view != null) view.StopAsked = true;
            if (exporting && !stopSent)
            {
                stopSent = true;
                send = true;
            }
            fill = phoneRun as PhoneFill;
        }
        if (send) p.Agent.Cancel();
        // 폰으로 채우기는 여러 날이 한 번에 돌므로 ERP 화면에 부탁한다: 채우던 날의 저장까지 하고 멈춘다
        if (fill != null && fill.Run.Stop()) Halt(fill);
    }

    /// <summary>걸음이 오는 브라우저 읽기 스레드 · 화면 줄에서 부르므로 따로 돌린다</summary>
    private void Halt(PhoneFill fill) => ThreadPool.QueueUserWorkItem(_ =>
    {
        try
        {
            lock (haltGate)
            {
                if (ReferenceEquals(phoneRun, fill)) p.Erp.Halt();
            }
        }
        catch (Exception) { } // 다음 걸음에서 한 번 더 부탁한다
    });

    private string Today => Ymd.Today(p.Clock.Now);

    // ---- 시간표 ----

    /// <summary>1분마다 · 깸 · 시계 바뀜에 부른다</summary>
    public void Tick()
    {
        // 기간 채우기 등이 도는 중이면 시간표는 그 회차가 끝난 뒤 다음 Tick에 쉬는지 본다(AC-17023.3)
        if (busy) return;
        var now = p.Clock.Now;
        var today = Ymd.Today(now);
        var s = store.ReadSettings();
        var st = store.ReadState(today);
        if (spentOn != today)
        {
            spent.Clear();
            spentOn = today;
        }
        if (s.ScheduleOwner != ScheduleOwner.Standalone || !p.OwnSchedule())
        {
            Publish(ScheduleText.OtherOwner);
            return;
        }
        var locked = p.Idle.Locked;
        if (waitDay != null)
        {
            var give = ScheduleRules.GiveUpCode(waitDay, now, locked);
            if (give != null)
            {
                GiveUp(ScheduleRules.TargetDay(s.Auto, waitDay), give, now);
                waitDay = null;
                waitSince = null;
                waitView = null;
                st = store.ReadState(today);
            }
        }
        var jobs = quietUntil != null && now < quietUntil ? new List<DayJob>() : DueJobs(s, st, now);
        if (jobs.Count == 0)
        {
            if (phase == TrayPhase.Waiting) phase = TrayPhase.Idle;
            waitView = null;
            waitDay = null;
            waitSince = null;
            Publish();
            return;
        }
        if (IdleGate.Decide(now, p.Idle.LastInput, locked) == IdleDecision.Wait)
        {
            waitDay ??= today;
            waitSince ??= now;
            phase = TrayPhase.Waiting;
            waitView = new WaitView { Day = jobs[jobs.Count - 1].Day, Since = waitSince.Value };
            Publish();
            return;
        }
        var waited = waitSince == null ? 0 : (int)Math.Max(0, (now - waitSince.Value).TotalMinutes);
        waitDay = null;
        waitSince = null;
        waitView = null;
        RunDays(jobs, byPerson: false, waited);
    }

    private HashSet<string> Held()
    {
        if (held != null) return held;
        held = new HashSet<string>(StringComparer.Ordinal);
        var text = store.ReadText(HeldFile);
        if (text == null) return held;
        try
        {
            using var doc = JsonDocument.Parse(text);
            if (doc.RootElement.TryGetProperty("days", out var days) && days.ValueKind == JsonValueKind.Array)
            {
                foreach (var d in days.EnumerateArray())
                {
                    if (d.ValueKind == JsonValueKind.String && Ymd.IsValid(d.GetString())) held.Add(d.GetString()!);
                }
            }
        }
        catch (JsonException) { }
        return held;
    }

    private void Hold(string day, string today)
    {
        var set = Held();
        set.Add(day);
        var oldest = Ymd.AddDays(today, -StateFile.KeepDays);
        set.RemoveWhere(d => Ymd.Compare(d, oldest) < 0);
        var root = new JsonObject { ["v"] = 1, ["days"] = new JsonArray(set.OrderBy(d => d, StringComparer.Ordinal).Select(d => (JsonNode)JsonValue.Create(d)!).ToArray()) };
        store.WriteText(HeldFile, root.ToJsonString());
    }

    /// <summary>지금 돌릴 날: 때가 된 다시 하기 + (때 됨이면) 놓친 날 · 오늘 것. readOnly로 막힌 날 · 기다리는 다시 하기 · 오늘 다 쓴 날은 뺀다</summary>
    private List<DayJob> DueJobs(ErpAutoSettings s, ErpAutoState st, DateTimeOffset now)
    {
        var list = new List<DayJob>();
        var heldDays = Held();
        lock (gate)
        {
            foreach (var pair in pending.Where(x => s.Auto.On && x.Value.At <= now).OrderBy(x => x.Key, StringComparer.Ordinal))
            {
                list.Add(new DayJob(pair.Key, RunHow.Retry, pair.Value.From, pair.Value.Reads, rules: pair.Value.Rules));
            }
            if (ScheduleRules.IsDue(s, st, now))
            {
                var target = ScheduleRules.TargetDay(s.Auto, Ymd.Today(now));
                foreach (var day in ScheduleRules.DaysToFill(s, st, now))
                {
                    if (heldDays.Contains(day) || pending.ContainsKey(day) || spent.Contains(day)) continue;
                    list.Add(new DayJob(day, Ymd.Compare(day, target) < 0 ? RunHow.Missed : RunHow.Auto, RetryFrom.Export, null));
                }
            }
        }
        return list;
    }

    private void GiveUp(string day, string code, DateTimeOffset now)
    {
        var today = Ymd.Today(now);
        lock (gate)
        {
            var st = store.ReadState(today);
            st.Days.TryGetValue(day, out var old);
            if (old != null && ScheduleRules.IsFinished(old)) return;
            st.Days[day] = new DayState { S = DayStatus.Failed, Tries = old?.Tries ?? 0, Cells = 0, Code = code, How = RunHow.Auto };
            store.WriteState(st, today);
        }
        Log(new LogLine { At = now, Run = ++runNo, Step = LogStep.Wait, Day = day, Status = code, How = RunHow.Auto });
        phase = TrayPhase.Failed;
        failView = new FailView { Day = day, Code = code, Final = true };
    }

    private void RunDays(IReadOnlyList<DayJob> jobs, bool byPerson, int waited)
    {
        stopAsked = false;
        busy = true;
        range = null;
        var start = p.Clock.Now;
        runNo++;
        string? last = null;
        try
        {
            foreach (var job in jobs)
            {
                if (!ScheduleRules.KeepGoing(start, p.Clock.Now) || stopAsked) break;
                // 도는 중에 끄기를 눌렀으면 남은 저절로 날(다시 하기 · 놓친 날 · 그날 것)은 하지 않는다(설정은 바로 적용, AC-17023.3)
                if (IsAutoHow(job.How) && !AutoOnNow()) break;
                last = job.Day;
                // 사람 입력으로 멈춤: 남은 날도 쉬기를 다시 기다린 뒤에(AC-17008.3)
                if (!RunDay(job, byPerson, waited)) break;
                if (quietUntil != null && p.Clock.Now < quietUntil) break; // 환자 엑셀이 남았을 수 있음: 남은 날을 하지 않는다(AC-17011.16)
            }
        }
        finally
        {
            busy = false;
            stopAsked = false;
            // 무엇이 빠져나와도 화면은 '채우는 중'에 남지 않는다(AC-17009.6)
            if (phase == TrayPhase.Running)
            {
                runView = null;
                phase = last == null ? TrayPhase.Idle : TrayPhase.Failed;
                if (last != null) failView = new FailView { Day = last, Code = AutoErrors.Agent, Final = true };
            }
            SafePublish();
        }
    }

    /// <summary>
    /// [기간 채우기](AC-17023.3 ~ 17023.5): 옛날 날부터 하루씩 [지금 채우기]와 같은 한 날을 한 회차로 돈다. 40분 한도 없음 · 다시 하기 없음.
    /// 못 한 날은 기록하고 다음 날로, 같은 까닭 번호로 두 날 잇달아 못 하거나 [멈추기]면 남은 날은 '안 한 날'(기록 · 상태 줄 없음)
    /// </summary>
    private void RunRange(IReadOnlyList<string> days)
    {
        if (days.Count == 0) return;
        stopAsked = false;
        busy = true;
        runNo++;
        var r = new RangeRun { Start = days[0], End = days[days.Count - 1], N = days.Count };
        range = r;
        AwakeOn();
        try
        {
            string? lastCode = null;
            for (var i = 0; i < days.Count; i++)
            {
                if (stopAsked)
                {
                    r.NotRun.AddRange(days.Skip(i));
                    break;
                }
                r.K = i + 1;
                var failedBefore = r.Failed.Count;
                RunDay(new DayJob(days[i], RunHow.Range, RetryFrom.Export, null, i + 1, days.Count), byPerson: true, 0);
                if (r.Failed.Count > failedBefore)
                {
                    var code = r.Failed[r.Failed.Count - 1].Code;
                    if (code == lastCode || AutoErrors.MayRemain(code))
                    {
                        r.NotRun.AddRange(days.Skip(i + 1));
                        break;
                    }
                    lastCode = code;
                }
                else lastCode = null;
            }
        }
        finally
        {
            AwakeOff();
            busy = false;
            stopAsked = false;
            // 무엇이 빠져나와도 끝 알림으로(AC-17009.6)
            r.Finished = true;
            runView = null;
            phase = TrayPhase.RangeDone;
            SafePublish();
        }
    }

    private void AwakeOn()
    {
        if (awakeDepth++ == 0) p.Awake.Hold();
    }

    private void AwakeOff()
    {
        if (awakeDepth > 0 && --awakeDepth == 0) p.Awake.Release();
    }

    // ---- 날 하나 ----

    private static (int Count, IReadOnlyList<string> Names) LeftOf(IReadOnlyList<ErpUisRead> reads, UisErpSettings codes)
    {
        var days = UisDay.Of(reads).Select(day => UisCells.Left(day, codes, treats: true)).ToList();
        return (days.Sum(d => d.Count), days.SelectMany(d => d.Names).Distinct(StringComparer.Ordinal).ToList());
    }

    private static UisErpSettings CodeSettings(ErpAutoSettings s)
    {
        if (s.CodesJson == null) return UisSettings.Empty();
        try
        {
            using var doc = JsonDocument.Parse(s.CodesJson);
            return UisSettings.Read(doc.RootElement);
        }
        catch (JsonException)
        {
            return UisSettings.Empty();
        }
    }

    /// <summary>환자 줄로 세는 것(규칙 · 치료별 신환의 줄과 코드)을 견줄 글(차례는 무시, AC-17009.4 · 17025.9)</summary>
    private static string RuleText(UisErpSettings codes) => string.Join("\n", codes.Rules.Select(r => r.Id)
        .Concat(RxTreats.Of(codes).SelectMany(t => t.Codes.Select(c => t.Key + ":" + UisSettings.CodeKey(c)))).OrderBy(id => id, StringComparer.Ordinal));

    /// <summary>쪽지가 null일 때: 받은 것이 모두 진료 0건이면 zero</summary>
    private static bool IsZero(IReadOnlyList<ErpUisRead> reads)
    {
        var seen = false;
        foreach (var r in reads)
        {
            switch (r)
            {
                case VisitsRead v:
                    if (v.People != 0) return false;
                    seen = true;
                    break;
                case IncomeRead i:
                    if (i.Heads != 0) return false;
                    seen = true;
                    break;
                case VisitPatientsRead vp:
                    if (vp.Rows != 0) return false;
                    seen = true;
                    break;
            }
        }
        return seen;
    }

    /// <summary>
    /// 날 하나. 사람 입력으로 엑셀 받기를 멈췄으면 false(그날은 기록하지 않고 2분 쉬기 뒤 받기부터 다시).
    /// 트레이 안에서 예기치 않은 오류(기록 · 상태 파일 쓰기 등)가 나면 그날은 E-AUTO-AGENT로 못 함(AC-17009.6)
    /// </summary>
    private bool RunDay(DayJob job, bool byPerson, int waited)
    {
        var t0 = p.Clock.Now;
        try
        {
            return RunDayCore(job, byPerson, waited, t0);
        }
        catch (Exception)
        {
            // 예외 글(경로 등)은 어디에도 남기지 않는다
            Unexpected(job, waited, t0);
            return true;
        }
    }

    private bool RunDayCore(DayJob job, bool byPerson, int waited, DateTimeOffset t0)
    {
        var s = store.ReadSettings();
        runView = new RunView { Day = job.Day, Step = RunStep.Export, ByPerson = byPerson, How = job.How, Codes = RxTreats.LineCodes(CodeSettings(s)) };
        phase = TrayPhase.Running;
        Publish();

        DayOutcome? outcome = null;
        var codes = CodeSettings(s);
        // 받아 둔 숫자는 그때 규칙으로 센 것이라, 규칙이 바뀌었으면 받기부터 한다(AC-17009.4)
        var rules = RuleText(codes);
        var reads = job.From == RetryFrom.Fill && job.Rules == rules ? job.Reads : null;
        job.Rules = rules;
        var files = 0;
        var blank = 0;
        (int Count, IReadOnlyList<string> Names) todo = (0, Array.Empty<string>());
        var paused = false;
        AwakeOn();
        try
        {
            if (reads == null)
            {
                var got = Receive(job, codes, byPerson, t0, pr =>
                {
                    var view = runView;
                    if (view != null)
                    {
                        view.ReportsDone = pr.Done;
                        view.ReportsTotal = pr.Total;
                        view.Rx = pr.Rx ?? view.Rx;
                    }
                }, Log);
                (outcome, reads, files, blank, paused) = (got.Outcome, got.Reads, got.Files, got.Blank, got.Paused);
            }

            if (!paused && outcome == null && reads != null)
            {
                runView.Step = RunStep.Plan;
                Publish();
                todo = LeftOf(reads, codes);
                var jobJson = UisJob.Of(reads, codes, JobId.Make(job.Day, p.Random8), p.Clock.Now.ToUnixTimeMilliseconds(), treats: true);
                if (jobJson == null)
                {
                    outcome = IsZero(reads) ? new DayOutcome(DayStatus.Zero, null, false) : DayOutcome.Fail(AutoErrors.NoValues);
                }
                else if (stopAsked)
                {
                    // ERP를 열기 전(화면은 아직 엑셀 받기 · 셈 단계)에 누른 [멈추기]: ERP를 열지 않고 '멈춤'(AC-17016.2. ERP 단계부터는 AC-17013.9)
                    outcome = new DayOutcome(DayStatus.Stopped, null, false);
                }
                else
                {
                    fillStep = 3;
                    runView.Step = RunStep.Fill;
                    Publish();
                    var opened = p.Erp.Open(jobJson.ToJsonString(), new FillOptions { Auto = true, SkipConfirmed = job.How != RunHow.Now });
                    if (opened != null)
                    {
                        outcome = DayOutcome.Fail(opened == ErpErrors.Busy ? AutoErrors.Busy : AutoErrors.ErpStopped);
                    }
                    else
                    {
                        p.Erp.Minimize();
                        // 쪽지가 이미 가 있다: 화면에 알리다 난 오류로 ERP가 채우는 것을 놓치지 않는다
                        fillStep = 4;
                        SafePublish();
                        var report = p.Erp.WaitReport(FillWait);
                        fillStep = 5;
                        SafePublish();
                        if (report == null) p.Erp.Drop();
                        else
                        {
                            erp = report.Status == "login" ? ErpLink.LoginNeeded : ErpLink.LoggedIn;
                            erpAt = p.Clock.Now;
                        }
                        outcome = ReportMap.Of(report);
                    }
                }
            }
        }
        finally
        {
            AwakeOff();
        }
        if (paused)
        {
            // 1판: 이어 받기 대신 2분 쉰 뒤 그날 받기를 처음부터 다시(받은 파일은 일꾼이 지움)
            var now = p.Clock.Now;
            runView = null;
            phase = TrayPhase.Waiting;
            waitDay = Ymd.Today(now);
            waitSince = now;
            waitView = new WaitView { Day = job.Day, Since = now };
            Log(new LogLine { At = now, Run = runNo, Step = LogStep.Wait, Day = job.Day, Status = "-", Ms = (long)(now - t0).TotalMilliseconds, How = job.How, RangeK = job.K, RangeN = job.N });
            Publish();
            return false;
        }
        Apply(job, outcome ?? DayOutcome.Fail(AutoErrors.Agent), reads, files, blank, todo, waited, t0);
        return true;
    }

    /// <summary>한 날 엑셀 받기의 끝. 셋 가운데 하나다: 읽은 것(Reads) · 끝난 까닭(Outcome) · 사람 입력으로 멈춤(Paused)</summary>
    private sealed class Received
    {
        public DayOutcome? Outcome;
        public List<ErpUisRead>? Reads;
        public int Files;
        public int Blank;
        public bool Paused;
        /// <summary>받는 사이에 사람이 PC를 만졌다(다 받은 뒤에 보였어도)</summary>
        public bool Touched;
        /// <summary>일꾼이 마지막으로 누른 때(사람이 만진 것과 가름)</summary>
        public long InputAt;
    }

    /// <summary>그날 엑셀 받기(저절로 · 지금 채우기 · 기간 채우기 · 폰이 시킨 받기가 함께 쓴다)</summary>
    /// <param name="seen">일꾼이 알린 진행</param>
    /// <param name="note">기록 줄(수 · 번호). 폰이 시킨 받기는 채울 때까지 들고 있는다</param>
    private Received Receive(DayJob job, UisErpSettings codes, bool byPerson, DateTimeOffset t0, Action<AgentReply> seen, Action<LogLine> note)
    {
        var got = new Received();
        var sinceMs = t0.ToUnixTimeMilliseconds();
        var lastDone = 0;
        RxStep? rx = null;
        bool go;
        lock (stopGate)
        {
            stopSent = false;
            pauseSent = false;
            // 이 날이 막 시작할 때 누른 [멈추기]: 일꾼을 부르지 않고 '멈춤'(ERP에 채우지 않음, AC-17016.2)
            go = !stopAsked;
            exporting = go;
        }
        AgentReply? reply = null;
        if (go)
        {
            try
            {
                reply = p.Agent.Call(AgentCommand.Export, job.Day, pr =>
                {
                    rx = pr.Rx ?? rx;
                    seen(pr);
                    if (pr.InputAt > 0) got.InputAt = pr.InputAt;
                    // 저절로 회차만: 사람 입력을 보면(일꾼 inputAt 뒤 1초 안은 뺌) 보고서 하나가 끝난 자리에서 cancel
                    if (!stopSent && !pauseSent)
                    {
                        if (ScheduleRules.PauseForInput(byPerson, RunStep.Export, p.Idle.LastInput.ToUnixTimeMilliseconds(), sinceMs, pr.InputAt)) got.Touched = true;
                        var boundary = pr.Done > lastDone;
                        if (got.Touched && boundary)
                        {
                            pauseSent = true;
                            p.Agent.Cancel();
                        }
                    }
                    if (pr.Done > lastDone) lastDone = pr.Done;
                    Publish();
                }, codes.Rules.Select(r => new ExportRule(r.Key, r.Code, r.With, r.All)).ToList(), RxTreats.Of(codes).Select(t => new ExportGroup(t.Key, t.Codes)).ToList());
            }
            finally
            {
                lock (stopGate) exporting = false;
            }
            // 환자 줄을 몇이나 못 읽었나(수만, AC-17017.5)
            if (rx != null)
                note(new LogLine { At = p.Clock.Now, Run = runNo, Step = LogStep.Export, Day = job.Day, Report = 2, Cells = rx.At, NotPut = rx.Moved, Blank = rx.Unread, How = job.How, RangeK = job.K, RangeN = job.N });
            // 실패 · 멈춤으로 끝나도 일꾼이 실은 보고서 2 코드 줄(코드 · 이름 · 총투여량)은 둔다(AC-17015.2, 의원 PC 13:25 백업 멈춤)
            if (!reply.Ok && reply.Rows != null && reply.Rows.Count > 0)
            {
                // 코드 목록 파일을 못 써도 회차의 까닭(특히 '엑셀이 남았을 수 있음')을 가리지 않는다(AC-17012.6)
                try
                {
                    PutRows(job.Day, reply.Rows, Ymd.Today(t0));
                }
                catch (Exception e) when (e is System.IO.IOException || e is UnauthorizedAccessException) { }
            }
            SeeUis(reply);
        }
        if (reply != null && !reply.Ok && AutoErrors.MayRemain(reply.Code))
        {
            // 환자 엑셀이 남았을 수 있음: [멈추기] · 사람 입력으로 멈춘 회차라도 '못 함'으로 알린다. 멈추기를 눌렀으면 상태는 stopped로 두어 저절로 다시 하지 않는다(AC-17012.6)
            got.Outcome = stopSent ? new DayOutcome(DayStatus.Stopped, reply.Code, false) : DayOutcome.Fail(reply.Code!);
        }
        else if (reply == null || stopSent)
        {
            got.Outcome = new DayOutcome(DayStatus.Stopped, null, false);
        }
        else if (pauseSent && !reply.Ok)
        {
            got.Paused = true;
        }
        else if (!reply.Ok)
        {
            got.Outcome = DayOutcome.Fail(reply.Code ?? AutoErrors.Agent);
        }
        else
        {
            var list = new List<ErpUisRead>();
            string? code = null;
            foreach (var f in reply.Files ?? Array.Empty<ExportFile>())
            {
                if (f.Code != null)
                {
                    // 예약환자통계 창이 다르면 보고서 5 · 6만 받지 않는다(그 칸 missing, 회차 실패 아님, AC-17020.2).
                    // 기록에는 일꾼이 실은 단계 번호 그대로(AC-17011.14, 예 E-AUTO-UIS-SCREEN-COND-DATE. IsScreen이라 정한 번호뿐)
                    // 아래쪽 표(4 · 6)는 어떤 번호든 그 칸만 빈다(AC-17011.16)
                    if (f.Report == 4 || f.Report == 6 || (f.Report == 5 && AutoErrors.IsScreen(f.Code)))
                    {
                        got.Blank++;
                        note(new LogLine { At = p.Clock.Now, Run = runNo, Step = LogStep.Export, Day = job.Day, Report = f.Report, Status = f.Code, How = job.How, RangeK = job.K, RangeN = job.N });
                        continue;
                    }
                    code ??= f.Code;
                    continue;
                }
                if (f.ReadJson == null) continue;
                try
                {
                    list.Add(UisRead.FromJson(f.ReadJson));
                    got.Files++;
                }
                catch (Exception e) when (e is JsonException || e is FormatException || e is InvalidOperationException || e is KeyNotFoundException)
                {
                    code ??= AutoErrors.UisFormat;
                }
            }
            // 그날 기간별처방통계(보고서 2)를 읽었으면 다른 보고서가 못 해 그날이 못 함이어도 코드 줄은 둔다
            // (코드 · 이름 · 총투여량뿐, AC-17015.2. 의원 PC 13:26 보고서 5에서 멈춰 코드 고르기가 비었음)
            try { PutCodes(job.Day, list, Ymd.Today(t0)); }
            catch (Exception e) when (e is System.IO.IOException || e is UnauthorizedAccessException) { } // 목록을 못 써도 받은 숫자로 채운다
            if (code != null) got.Outcome = DayOutcome.Fail(code);
            else got.Reads = list;
        }
        return got;
    }

    // ---- 폰이 시킨 것(spec phone-erp-uis) ----

    /// <summary>한 번이라도 [코드 설정]을 저장했나(AC-20005.3)</summary>
    public bool HasCodes => store.ReadSettings().CodesJson != null;

    /// <summary>
    /// 받기만(AC-20004.1 ~ 20004.3): 남은 날을 하루씩 받아 <see cref="PhonePull.Got"/>에 쌓고 ERP는 열지 않는다. 불러오기처럼 이 스레드를 쥔다.
    /// 숫자를 보지 않은 채 끝날 수 있어 기록은 남기지 않는다(채울 때 남긴다)
    /// </summary>
    public PhonePullEnd RunPhonePull(PhonePull pull)
    {
        var end = PhonePullEnd.Failed;
        Hold(() => end = ReceiveDays(pull), on => pulling = on);
        return end;
    }

    private PhonePullEnd ReceiveDays(PhonePull pull)
    {
        stopAsked = false;
        lock (stopGate) phoneRun = pull;
        try
        {
            // 이 스레드가 집기 앞에 누른 그만두기
            if (pull.Stopping) return PhonePullEnd.Stopped;
            pull.Code = null;
            var codes = CodeSettings(store.ReadSettings());
            var rules = RuleText(codes);
            // 받아 둔 숫자는 그때 규칙으로 센 것이다(AC-17009.4)
            if (pull.Rules != rules) pull.Got.Clear();
            pull.Rules = rules;
            pull.Codes = codes;
            var since = p.Clock.Now;
            while (pull.Got.Count < pull.Days.Count)
            {
                if (stopAsked) return PhonePullEnd.Stopped;
                pull.Begin();
                var day = pull.Days[pull.Got.Count];
                var lines = new List<LogLine>();
                var got = Receive(new DayJob(day, RunHow.Range, RetryFrom.Export, null), codes, byPerson: false, since, pr => pull.Reports(pr.Done), lines.Add);
                if (got.Outcome?.Code is string code)
                {
                    pull.Code = code;
                    if (RestUntil(code, p.Clock.Now) is { } until) Quiet(until);
                    return PhonePullEnd.Failed;
                }
                if (got.Outcome != null) return PhonePullEnd.Stopped;
                if (got.Reads == null) return PhonePullEnd.Again;
                pull.Got.Add(new PhoneDay(day, got.Reads, got.Files, got.Blank, lines));
                if (pull.Got.Count == pull.Days.Count) break;
                // 다음 날을 누르기 앞에 한 번 더 본다. 이 뒤에 만진 것은 다음 날이 본다
                var before = since.ToUnixTimeMilliseconds();
                since = p.Clock.Now;
                if (got.Touched || p.Idle.Locked || ScheduleRules.PauseForInput(false, RunStep.Export, p.Idle.LastInput.ToUnixTimeMilliseconds(), before, got.InputAt)) return PhonePullEnd.Again;
            }
            return PhonePullEnd.Done;
        }
        catch (Exception)
        {
            // 예외 글(경로 등)은 어디에도 남기지 않는다
            pull.Code = AutoErrors.Agent;
            return PhonePullEnd.Failed;
        }
        finally
        {
            pull.Rest();
            lock (stopGate) phoneRun = null;
            stopAsked = false;
        }
    }

    /// <summary>
    /// 폰에서 본 쪽지 그대로 채우기(AC-20006.1): 엑셀을 다시 받지 않고 한 번에 넣어 날마다 저장한다. ERP에서 확정한 날은 건너뛴다.
    /// 기록 · 상태는 하루면 [지금 채우기], 여러 날이면 [기간 채우기]와 같다(AC-20006.5). 다시 하기는 없다
    /// </summary>
    /// <param name="ended">끝이 정해진 뒤, '채우는 중'을 풀기 바로 앞에 부른다</param>
    public void RunPhoneFill(PhoneFill fill, Action ended)
    {
        var t0 = p.Clock.Now;
        var n = fill.Days.Count;
        var many = n > 1;
        var jobs = fill.Days.Select((d, i) => new DayJob(d.Day, many ? RunHow.Range : RunHow.Now, RetryFrom.Fill, d.Reads, many ? i + 1 : 0, many ? n : 0)).ToList();
        stopAsked = false;
        busy = true;
        runNo++;
        range = many ? new RangeRun { Start = jobs[0].Day, End = jobs[n - 1].Day, K = 1, N = n } : null;
        fillStep = 3;
        runView = new RunView { Day = jobs[0].Day, Step = RunStep.Fill, ByPerson = true, How = jobs[0].How, Codes = RxTreats.LineCodes(fill.Codes) };
        phase = TrayPhase.Running;
        var open = false;

        void OnStep(FillStep step)
        {
            if (fill.Step(step)) Halt(fill);
            var at = jobs.FindIndex(j => j.Day == step.Day);
            if (range is { } r && at >= 0) r.K = at + 1;
            if (runView is { } view) view.Day = step.Day;
            fillStep = step.Step == FillStep.Save ? 5 : 4;
            SafePublish();
        }
        void OnLost() => fill.Run.End(null);

        AwakeOn();
        p.Erp.Stepped += OnStep;
        p.Erp.Lost += OnLost;
        try
        {
            lock (stopGate) phoneRun = fill;
            SafePublish();
            fill.OpenError = p.Erp.Open(fill.Job, new FillOptions { Auto = true, SkipConfirmed = true, Steps = true });
            open = fill.OpenError == null;
            if (open)
            {
                fill.Run.Opened();
                p.Erp.Minimize();
                if (fillStep == 3) fillStep = 4;
                fill.Opened();
                SafePublish();
                fill.Report = WaitFill(fill.Run);
                if (fill.Report != null)
                {
                    erp = fill.Report.NeedsLogin ? ErpLink.LoginNeeded : ErpLink.LoggedIn;
                    erpAt = p.Clock.Now;
                }
            }
            Settle(fill, jobs, PhoneOutcome.Of(fill.Plan(IsZero), fill.Steps, fill.OpenError, fill.Report), t0);
            // ERP가 받지 않은 칸이 어느 날 것인지 모를 수 있다
            if (range != null && fill.Report?.Missed > 0) range.MoreLeft = true;
            // 의사랑 PC 앞의 사람이 로그인하게(AC-20006.3)
            if (fill.Report is { NeedsLogin: true }) ShowErp();
        }
        catch (Exception)
        {
            // 창을 연 뒤에 난 오류면 넣은 쪽지가 뒤늦게 혼자 채우지 않게 뺀다
            try
            {
                if (fill.Run.IsLive) p.Erp.Drop();
            }
            catch (Exception) { }
            if (!open) fill.OpenError ??= AutoErrors.Agent;
            Unexpected(jobs[0], 0, t0);
            range?.NotRun.AddRange(jobs.Skip(1).Select(j => j.Day));
        }
        finally
        {
            p.Erp.Stepped -= OnStep;
            p.Erp.Lost -= OnLost;
            fill.Run.End(null);
            lock (haltGate)
            lock (stopGate) phoneRun = null;
            ended();
            fill.Forget();
            AwakeOff();
            busy = false;
            stopAsked = false;
            // 무엇이 빠져나와도 화면은 '채우는 중'에 남지 않는다(AC-17009.6)
            runView = null;
            if (many)
            {
                range!.Finished = true;
                phase = TrayPhase.RangeDone;
            }
            else if (phase == TrayPhase.Running)
            {
                phase = TrayPhase.Failed;
                failView = new FailView { Day = jobs[0].Day, Code = AutoErrors.Agent, Final = true };
            }
            SafePublish();
            fill.Opened();
        }
    }

    private void ShowErp()
    {
        try
        {
            p.Erp.ToFront();
        }
        catch (Exception) { } // 못 불러도 폰과 도우미 창에는 '로그인 필요'가 보인다
    }

    /// <summary>폰 채우기의 끝을 기다린다. 신호가 없거나 끊기면 null(결과 모름, AC-20006.2)</summary>
    private ErpReport? WaitFill(FillRun run)
    {
        while (run.IsLive)
        {
            if (p.Erp.WaitReport(PhoneBeat) is { } report)
            {
                run.End(report);
                return report;
            }
            if (run.TimedOut() && run.End(null)) p.Erp.Drop();
        }
        return null;
    }

    /// <summary>날마다 받을 때의 줄과 결과를 이 회차의 기록 · 상태로 남긴다</summary>
    private void Settle(PhoneFill fill, IReadOnlyList<DayJob> jobs, IReadOnlyList<DayOutcome?> outcomes, DateTimeOffset t0)
    {
        for (var i = 0; i < jobs.Count; i++)
        {
            var (job, got) = (jobs[i], fill.Days[i]);
            if (outcomes[i] is not { } outcome)
            {
                range?.NotRun.Add(job.Day);
                continue;
            }
            // 이 회차에서는 엑셀을 받지 않았다: 앞서 엑셀이 남아 쉬던 것은 그대로 둔다
            var rest = quietUntil;
            try
            {
                foreach (var line in got.Lines)
                {
                    line.At = p.Clock.Now;
                    line.Run = runNo;
                    (line.How, line.RangeK, line.RangeN) = (job.How, job.K, job.N);
                    Log(line);
                }
                Apply(job, outcome, got.Reads, got.Files, got.Blank, LeftOf(got.Reads, fill.Codes), 0, t0);
            }
            catch (Exception)
            {
                Unexpected(job, 0, t0);
            }
            quietUntil = rest;
        }
    }

    private void Apply(DayJob job, DayOutcome o, List<ErpUisRead>? reads, int files, int blank, (int Count, IReadOnlyList<string> Names) todo, int waited, DateTimeOffset t0)
    {
        var now = p.Clock.Now;
        var today = Ymd.Today(now);
        var good = o.Status == DayStatus.Done || o.Status == DayStatus.Zero || o.Status == DayStatus.Skipped;
        int tries;
        lock (gate)
        {
            var st = store.ReadState(today);
            st.Days.TryGetValue(job.Day, out var old);
            tries = Math.Min(RetryRule.MaxTries, (old?.Tries ?? 0) + 1);
            st.Days[job.Day] = new DayState { S = o.Status, Tries = tries, Cells = o.Cells, Code = o.Code, How = job.How };
            // 켜기 문(AC-17002.6): [지금 채우기]는 끝난 날(done · zero · skipped), 기간 채우기의 한 날은 done일 때만
            if ((job.How == RunHow.Now && good) || (job.How == RunHow.Range && o.Status == DayStatus.Done)) st.FirstNowDone = true;
            store.WriteState(st, today);
            pending.Remove(job.Day);
        }
        if (o.Held) Hold(job.Day, today);
        // 환자 엑셀이 남았을 수 있으면 저절로 더 받지 않는다: 다운로드 폴더 쪽은 그 달력 날 끝까지, 받는 폴더 쪽은 10분(AC-17011.16)
        if (RestUntil(o.Code, now) is { } until) Quiet(until);
        else if (good) quietUntil = null;

        // 채운 날의 직접 넣을 칸 = 늘 있는 하나(주사1회환자) + 그날 넣지 못한 칸 + ERP가 받지 않은 칸(AC-17016.3). 못 한 날 · 건너뛴 날은 ERP가 받지 않은 칸만
        var manual = o.Missed + (o.Status == DayStatus.Done ? Ui.Texts.ManualNames.Count + todo.Count : 0);
        // 기록을 먼저: 여기서 예기치 않은 오류가 나면 그날은 아래 셈 · 알림 없이 E-AUTO-AGENT로 간다(AC-17009.6, 두 번 세지 않게)
        Log(new LogLine
        {
            At = now,
            Run = runNo,
            Step = LogStep.Done,
            Day = job.Day,
            Status = o.Code ?? o.Status.ToString().ToLowerInvariant(),
            Files = files,
            Cells = o.Cells,
            NotPut = manual,
            Blank = blank,
            WaitedMinutes = waited,
            Ms = (long)(now - t0).TotalMilliseconds,
            Try = tries,
            How = job.How,
            RangeK = job.K,
            RangeN = job.N,
        });

        if (job.How == RunHow.Range && range != null)
        {
            // 기간 채우기: 날마다 알림을 바꾸지 않고 센다(끝 알림은 RunRange가). 다시 하기 없음 — 오늘 다시 시도하지 않을 날로
            if (manual > Ui.Texts.ManualNames.Count) range.MoreLeft = true;
            if (o.Status == DayStatus.Done || o.Status == DayStatus.Zero) range.Filled++;
            else if (o.Status == DayStatus.Skipped) range.Skipped++;
            else if (o.Status == DayStatus.Stopped && o.Code == null) range.NotRun.Add(job.Day);
            else
            {
                range.Failed.Add(new RangeFail { Day = job.Day, Code = o.Code ?? AutoErrors.Agent });
                spent.Add(job.Day);
            }
        }
        else
        {
            Finish(job, o, reads, blank, manual, todo.Names, tries, now, good);
        }
    }

    /// <summary>
    /// 예기치 않은 오류로 끝난 날(AC-17009.6): 상태 · 기록에 E-AUTO-AGENT(못 하면 그냥 넘어감), 저절로 다시 하지 않음.
    /// 기간이면 못 한 날로 세고 다음 날로, 아니면 '못 함' 알림. 이 안에서는 어떤 예외도 밖으로 내지 않는다
    /// </summary>
    private void Unexpected(DayJob job, int waited, DateTimeOffset t0)
    {
        const string code = AutoErrors.Agent;
        var now = t0;
        var tries = 1;
        try
        {
            now = p.Clock.Now;
            var today = Ymd.Today(now);
            lock (gate)
            {
                pending.Remove(job.Day);
                var st = store.ReadState(today);
                st.Days.TryGetValue(job.Day, out var old);
                tries = Math.Min(RetryRule.MaxTries, (old?.Tries ?? 0) + 1);
                st.Days[job.Day] = new DayState { S = DayStatus.Failed, Tries = tries, Cells = 0, Code = code, How = job.How };
                store.WriteState(st, today);
            }
        }
        catch (Exception) { }
        spent.Add(job.Day);
        if (job.How == RunHow.Range && range != null)
        {
            range.Failed.Add(new RangeFail { Day = job.Day, Code = code });
        }
        else
        {
            runView = null;
            phase = TrayPhase.Failed;
            failView = new FailView { Day = job.Day, Code = code, Final = true };
        }
        try
        {
            store.Append(new LogLine
            {
                At = now,
                Run = runNo,
                Step = LogStep.Done,
                Day = job.Day,
                Status = code,
                WaitedMinutes = waited,
                Ms = (long)Math.Max(0, (now - t0).TotalMilliseconds),
                Try = tries,
                How = job.How,
                RangeK = job.K,
                RangeN = job.N,
            });
        }
        catch (Exception) { }
    }

    /// <summary>한 날 회차(기간 채우기 밖)의 알림 · 다시 하기</summary>
    private void Finish(DayJob job, DayOutcome o, List<ErpUisRead>? reads, int blank, int manual, IReadOnlyList<string> names, int tries, DateTimeOffset now, bool good)
    {
        runView = null;
        if (good)
        {
            phase = TrayPhase.Done;
            doneView = new DoneView { Day = job.Day, Cells = o.Cells, ManualCells = manual, ManualNames = names, BlankCells = blank };
            failView = null;
        }
        else if (o.Status == DayStatus.Stopped && o.Code == null)
        {
            phase = TrayPhase.Idle;
        }
        else
        {
            var code = o.Code ?? AutoErrors.Agent;
            var plan = o.Retry ? RetryRule.After(code, tries, job.How, now) : new RetryPlan(false, null, 0);
            lock (gate)
            {
                // 도는 중에 끄기를 눌렀으면 10분 뒤 다시 하지 않는다(설정은 바로 적용, AC-17023.3 · 17009.1은 저절로 회차만).
                // 끈 탓이면 오늘 다 쓴 날로 두지 않는다: 같은 날 다시 켜면 그날을 다시 채운다. 끄기(ApplySettings)와 같은 잠금 안에서 보고 쓴다
                var off = plan.Retry && !AutoOnNow();
                if (off) plan = new RetryPlan(false, null, 0);
                if (plan.Retry && plan.At != null) pending[job.Day] = new Pending(plan.At.Value, RetryRule.From(code, reads != null), reads, job.Rules);
                else if (!off) spent.Add(job.Day);
            }
            phase = TrayPhase.Failed;
            failView = new FailView { Day = job.Day, Code = code, RetryAt = plan.At, Left = plan.Left, Final = !plan.Retry };
        }
    }

    /// <summary>저절로 회차의 날(시간표 · 놓친 날 · 10분 뒤 다시 · [지금 시작])</summary>
    private static bool IsAutoHow(RunHow how) => how == RunHow.Auto || how == RunHow.Missed || how == RunHow.Retry;

    /// <summary>지금 켜기가 켜져 있나(설정 파일을 못 읽으면 켜짐으로 — 예전처럼 다시 하기를 남김)</summary>
    private bool AutoOnNow()
    {
        try
        {
            return store.ReadSettings().Auto.On;
        }
        catch (Exception)
        {
            return true;
        }
    }

    private void Log(LogLine line)
    {
        try
        {
            store.Append(line);
        }
        catch (IOException) { }
    }

    /// <summary>그날 기간별처방통계(보고서 2) 코드 줄을 codes.json에(AC-17015.2)</summary>
    private void PutCodes(string day, IReadOnlyList<ErpUisRead> reads, string today)
    {
        var rx = reads.OfType<RxRead>().FirstOrDefault(r => r.Date == day) ?? reads.OfType<RxRead>().FirstOrDefault();
        if (rx == null) return;
        lock (gate) store.WriteText(CodesFile.FileName, CodesFile.Put(store.ReadText(CodesFile.FileName), day, CodesFile.Of(rx), today));
    }

    /// <summary>일꾼이 실은 코드 줄(코드 · 이름 · 총투여량 · 총액)을 그날 것으로 codes.json에(AC-17015.2)</summary>
    private void PutRows(string day, IEnumerable<CodeRow> rows, string today)
    {
        var list = rows.Select(r => new DayCode(r.Code, r.Name, r.Qty, r.Amount)).ToList();
        lock (gate) store.WriteText(CodesFile.FileName, CodesFile.Put(store.ReadText(CodesFile.FileName), day, list, today));
    }

    /// <summary>
    /// [의사랑 코드 전부 가져오기](AC-17015.9 ~ 13): 일꾼 codes-year. 도는 동안 시간표 · 다른 채우기를 시작하지 않고 잠들지 않게 하며,
    /// [멈추기]는 바로 일꾼에게 간다. 못 받으면 목록은 그대로다. 골라 둔 코드(settings.json)는 건드리지 않는다
    /// </summary>
    private void FetchYear(string today, int days)
    {
        var started = p.Clock.Now;
        stopAsked = false;
        busy = true;
        codesNote = null;
        codesFail = null;
        codesRun = new CodesRunView { StartedAt = started, Days = days };
        AwakeOn();
        AgentReply reply;
        var stopped = false;
        try
        {
            lock (stopGate)
            {
                stopSent = false;
                exporting = true;
            }
            Publish();
            reply = p.Agent.Call(AgentCommand.CodesYear, days.ToString(System.Globalization.CultureInfo.InvariantCulture), pr =>
            {
                codesRun = new CodesRunView { StartedAt = started, Days = days, Done = pr.Done, Total = pr.Total };
                Publish();
            });
        }
        finally
        {
            lock (stopGate)
            {
                exporting = false;
                stopped = stopSent;
            }
            AwakeOff();
            codesRun = null;
            busy = false;
            stopAsked = false;
        }
        SeeUis(reply);
        CodesNote Failed(string? code) => new() { Kind = CodesNoteKind.Fail, Code = code ?? AutoErrors.Agent, Days = days };
        // [멈추기]가 늦게 닿아 다 받았다고 왔어도 목록은 그대로 둔다(AC-17015.12)
        if (!reply.Ok || reply.Rows == null) codesNote = Failed(reply.Code);
        else if (stopped) codesNote = Failed(AutoErrors.Cancelled);
        else
        {
            try { codesNote = PutAll(reply.Rows, days, today, reply.Cut, reply.Missing, reply.Code); }
            catch (Exception e) when (e is System.IO.IOException || e is UnauthorizedAccessException) { codesNote = Failed(null); }
        }
    }

    private CodesNote PutAll(IEnumerable<CodeRow> rows, int days, string today, int cut, IReadOnlyList<DaySpan> missing, string? code)
    {
        int added;
        int count;
        lock (gate)
        {
            var text = CodesFile.PutAll(store.ReadText(CodesFile.FileName), rows, missing.Count == 0 ? days : 0, today, out added);
            store.WriteText(CodesFile.FileName, text);
            count = CodesFile.Group(text, today, out _).Count;
        }
        return new CodesNote { Kind = missing.Count > 0 ? CodesNoteKind.Part : CodesNoteKind.Done, Count = count, Added = added, Cut = cut, Days = days, Missing = missing, Code = code };
    }

    /// <summary>
    /// [엑셀에서 불러오기](AC-17015.11): 사람이 고른 기간별처방통계 엑셀을 읽기만 한다(열려 있어도). 다른 엑셀이면 종류만 보고 버리며,
    /// 파일 이름 · 경로 · 글은 어디에도 남기지 않는다
    /// </summary>
    private CodesNote LoadCodes(string file, string today)
    {
        byte[] bytes;
        try
        {
            using var stream = new System.IO.FileStream(file, System.IO.FileMode.Open, System.IO.FileAccess.Read, System.IO.FileShare.ReadWrite | System.IO.FileShare.Delete);
            if (stream.Length > CodesFile.MaxBytes) return new CodesNote { Kind = CodesNoteKind.Unreadable };
            using var copy = new System.IO.MemoryStream();
            stream.CopyTo(copy);
            bytes = copy.ToArray();
        }
        catch (Exception e) when (e is System.IO.IOException || e is UnauthorizedAccessException || e is ArgumentException || e is NotSupportedException)
        {
            return new CodesNote { Kind = CodesNoteKind.Unreadable };
        }
        var read = UisErpRead.ReadCodes(bytes, today, null);
        if (read.Status != "read" || read.Read is not RxRead rx) return new CodesNote { Kind = read.Code == "E-UIS-KIND" ? CodesNoteKind.NotRx : CodesNoteKind.Unreadable };
        var rows = UisCodes.All(new ErpUisRead[] { rx }, out var cut).Select(r => new CodeRow { Code = r.Code, Name = r.Name ?? "", Qty = r.Qty, Amount = r.Amount }).ToList();
        if (rows.Count == 0) return new CodesNote { Kind = CodesNoteKind.Empty };
        try { return PutAll(rows, 0, today, cut, Array.Empty<DaySpan>(), null); }
        catch (Exception e) when (e is System.IO.IOException || e is UnauthorizedAccessException) { return new CodesNote { Kind = CodesNoteKind.Fail, Code = AutoErrors.Agent }; }
    }

    /// <summary>엑셀이 남았을 수 있을 때 저절로 쉬는 끝: 다운로드 폴더 쪽은 그 달력 날 끝까지, 받는 폴더 쪽은 10분. 그 밖은 null</summary>
    private static DateTimeOffset? RestUntil(string? code, DateTimeOffset now) => code switch
    {
        AutoErrors.UisSaveFile => Ymd.At(Ymd.AddDays(Ymd.Today(now), 1), 0, 0),
        AutoErrors.UisLeft => now + RetryRule.Wait,
        _ => null,
    };

    /// <summary>저절로 쉬는 끝은 늦은 쪽으로만 옮긴다(하루 쉬기가 10분으로 줄지 않게)</summary>
    private void Quiet(DateTimeOffset until)
    {
        if (quietUntil == null || quietUntil < until) quietUntil = until;
    }

    /// <summary>답에서 의사랑 통계 상태만: 받았거나 통계 화면까지 갔으면 로그인됨, 로그인 번호면 로그인 필요, 그 밖은 그대로</summary>
    private void SeeUis(AgentReply reply)
    {
        if (reply.Ok || AutoErrors.IsScreen(reply.Code)) uis = UisLink.Ok;
        else if (reply.Code == AutoErrors.UisLogin) uis = UisLink.NotLoggedIn;
    }

    // ---- 화면 명령 ----

    /// <summary>[지금 채우기]로 고를 수 있는 날: 오늘부터 62일 전까지(AC-17014.3)</summary>
    private static bool Pickable(string? day, string today) =>
        Ymd.IsValid(day) && Ymd.Compare(day!, today) <= 0 && Ymd.Compare(day!, Ymd.AddDays(today, -RangeRule.BackDays)) >= 0;

    /// <summary>
    /// 설정 명령(켜기 · 끄기 · [저장])을 아무 스레드에서 바로 적용한다: 기간 채우기 등이 도는 동안에도 줄 서지 않고,
    /// 기간 뒤 밀린 시간표 보기는 새 설정으로 한다(AC-17023.3)
    /// </summary>
    public void ApplySettings(UiCommand c)
    {
        if (c == null || !IsSettings(c.Kind)) return;
        lock (gate)
        {
            var today = Ymd.Today(p.Clock.Now);
            var s = store.ReadSettings();
            var st = store.ReadState(today);
            switch (c.Kind)
            {
                case UiCommandKind.SaveSettings:
                    if (c.Settings != null)
                    {
                        c.Settings.Auto.On = s.Auto.On;
                        c.Settings.ScheduleOwner = s.ScheduleOwner;
                        if (c.Base != null) KeepOthers(c.Settings, c.Base, s);
                        store.WriteSettings(c.Settings);
                    }
                    break;
                case UiCommandKind.TurnOn:
                    if (AutoSwitch.TurnOn(s, st, today).Ok)
                    {
                        store.WriteSettings(s);
                        store.WriteState(st, today);
                    }
                    break;
                case UiCommandKind.TurnOff:
                    AutoSwitch.TurnOff(s, st);
                    store.WriteSettings(s);
                    store.WriteState(st, today);
                    pending.Clear();
                    break;
            }
        }
        // 회차 스레드가 기간 셈을 바꾸는 중일 수 있다: 알림이 한 번 못 가도 다음 알림이 간다
        SafePublish();
    }

    /// <summary>창에서 안 바꾼 칸(창이 보고 있던 것과 같음)은 저장된 값으로: 창이 열려 있는 동안 웹에서 바꾼 것을 덮지 않는다</summary>
    private static void KeepOthers(ErpAutoSettings next, ErpAutoSettings seen, ErpAutoSettings saved)
    {
        var (a, b, c) = (next.Auto, seen.Auto, saved.Auto);
        if ((a.Hour, a.Minute) == (b.Hour, b.Minute)) (a.Hour, a.Minute) = (c.Hour, c.Minute);
        if (a.Days.SequenceEqual(b.Days)) a.Days = c.Days;
        if (a.Which == b.Which) a.Which = c.Which;
        if (a.Missed == b.Missed) a.Missed = c.Missed;
        if (next.CodesJson == seen.CodesJson) next.CodesJson = saved.CodesJson;
    }

    public void Handle(UiCommand c)
    {
        if (c == null) return;
        if (IsSettings(c.Kind))
        {
            ApplySettings(c);
            return;
        }
        // 도는 중에는 다른 채우기 · 코드 받기를 시작하지 않는다(화면도 단추를 끔, AC-17023.3)
        if (busy && StartsRun(c.Kind)) return;
        var now = p.Clock.Now;
        var today = Ymd.Today(now);
        var s = store.ReadSettings();
        var st = store.ReadState(today);
        switch (c.Kind)
        {
            case UiCommandKind.FillNow:
                {
                    // 고른 날(없거나 고를 수 없는 날이면 오늘 채울 날)
                    var day = Pickable(c.Day, today) ? c.Day! : ScheduleRules.TargetDay(s.Auto, today);
                    RunDays(new[] { new DayJob(day, RunHow.Now, RetryFrom.Export, null) }, byPerson: true, 0);
                    return;
                }
            case UiCommandKind.FillRange:
                if (RangeRule.IsValid(c.Day, c.End, today))
                {
                    RunRange(RangeRule.Days(c.Day!, c.End!));
                    return;
                }
                break;
            case UiCommandKind.RetryRange:
                {
                    // [못 한 날 다시]: 그 날들만 옛날부터(없으면 지난 기간의 못 한 날 · 안 한 날)
                    var days = (c.Days ?? range?.View().RetryDays ?? Array.Empty<string>())
                        .Where(d => Pickable(d, today)).Distinct(StringComparer.Ordinal).OrderBy(d => d, StringComparer.Ordinal)
                        .Take(RangeRule.MaxDays).ToList();
                    if (days.Count > 0)
                    {
                        RunRange(days);
                        return;
                    }
                    break;
                }
            case UiCommandKind.StartNow:
                {
                    var jobs = ScheduleRules.DaysToFill(s, st, now).Where(d => !Held().Contains(d))
                        .Select(d => new DayJob(d, RunHow.Auto, RetryFrom.Export, null)).ToList();
                    waitDay = null;
                    waitSince = null;
                    waitView = null;
                    if (jobs.Count > 0) RunDays(jobs, byPerson: true, 0);
                    return;
                }
            case UiCommandKind.SkipToday:
                lock (gate)
                {
                    var fresh = store.ReadState(today);
                    ScheduleRules.SkipDay(fresh, ScheduleRules.TargetDay(s.Auto, today), RunHow.Auto);
                    store.WriteState(fresh, today);
                }
                waitDay = null;
                waitSince = null;
                waitView = null;
                if (phase == TrayPhase.Waiting) phase = TrayPhase.Idle;
                break;
            case UiCommandKind.Stop:
                AskStop();
                break;
            case UiCommandKind.RetryNow:
            case UiCommandKind.RetryDay:
                {
                    var day = c.Kind == UiCommandKind.RetryDay && Ymd.IsValid(c.Day) ? c.Day! : Ymd.IsValid(failView?.Day) ? failView!.Day : ScheduleRules.TargetDay(s.Auto, today);
                    Pending? had;
                    lock (gate)
                    {
                        pending.TryGetValue(day, out had);
                        pending.Remove(day);
                    }
                    spent.Remove(day);
                    held?.Remove(day);
                    // 사람이 누른 [다시 하기]는 '지금 채우기'와 같이 센다: 기록 글이 '저절로'가 되지 않고, 못 해도 저절로 다시 하지 않는다
                    RunDays(new[] { new DayJob(day, RunHow.Now, had?.From ?? RetryFrom.Export, had?.Reads, rules: had?.Rules ?? "") }, byPerson: true, 0);
                    return;
                }
            case UiCommandKind.OpenErpWindow:
                {
                    var tab = p.Erp.OnErp();
                    if (tab != null)
                    {
                        erp = tab.Value ? ErpLink.LoggedIn : ErpLink.LoginNeeded;
                        erpAt = p.Clock.Now;
                    }
                    break;
                }
            case UiCommandKind.AllCodes:
                if (Array.IndexOf(AgentMessages.CodeDays, c.Span) >= 0) FetchYear(today, c.Span);
                break;
            case UiCommandKind.LoadCodes:
                if (c.File == null) break;
                codesFail = null;
                codesNote = LoadCodes(c.File, today);
                break;
            case UiCommandKind.RefreshCodes:
                {
                    codesNote = null;
                    // 1판: 일꾼 codes = 처방이 있는 가장 가까운 지난 날 하루 보고서 2(사람이 누른 일이라 입력으로 멈추지 않음)
                    AgentReply reply;
                    refreshing = true;
                    try { reply = p.Agent.Call(AgentCommand.Codes, null, null); }
                    finally { refreshing = false; }
                    SeeUis(reply);
                    if (reply.Ok && reply.Rows != null)
                    {
                        PutRows(reply.Date ?? Ymd.AddDays(today, -1), reply.Rows, today);
                        codesFail = null;
                    }
                    else codesFail = reply.Code ?? AutoErrors.Agent; // 말없이 넘기지 않고 코드 설정 탭에 까닭을 보인다(AC-17015.7)
                    break;
                }
            case UiCommandKind.ExportSettings:
                // 가져오기는 화면(Ui)이 한다. 내보내기는 화면이 실어 보낸 설정(없으면 저장된 것)을 사람이 고른 파일에
                if (c.File != null) ExportSettings(c.Settings ?? s, c.File);
                break;
        }
        Publish();
    }

    /// <summary>`ERP자동마감_설정.json` = `{ v: 1, auto, codes }`(UTF-8, scheduleOwner 빼고)</summary>
    public static void ExportSettings(ErpAutoSettings s, string file)
    {
        try
        {
            var node = JsonNode.Parse(SettingsFile.ToJson(s))!.AsObject();
            node.Remove("scheduleOwner");
            File.WriteAllText(file, node.ToJsonString(new JsonSerializerOptions { WriteIndented = true }), new UTF8Encoding(false));
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException || e is ArgumentException || e is NotSupportedException) { }
    }

    // ---- 화면에 알리기 ----

    private string NextLine(ErpAutoSettings s, ErpAutoState st, DateTimeOffset now)
    {
        if (updating) return Ui.Texts.Updating;
        if (pulling) return Ui.Texts.Pulling;
        if (phase == TrayPhase.Running && runView != null) return ScheduleText.Running(runView.Day);
        if (phase == TrayPhase.Waiting && waitView != null) return ScheduleText.Waiting(waitView.Day, waitView.Since);
        DateTimeOffset? retry;
        lock (gate) retry = pending.Count > 0 ? pending.Values.Min(x => x.At) : null;
        if (retry != null) return ScheduleText.Retry(retry.Value, now);
        var next = ScheduleRules.NextAt(s, st, now);
        return next == null ? ScheduleText.Off : ScheduleText.Next(next.Value, now);
    }

    /// <summary>창구가 바꾼 것(짝 등)을 화면에 알림. 못 알려도 다음 알림이 간다</summary>
    public void PublishSafe() => SafePublish();

    /// <summary>끝자리(finally)에서 알림: 여기서 난 오류가 앞의 오류를 덮거나 회차 스레드를 죽이지 않게</summary>
    private void SafePublish()
    {
        try
        {
            Publish();
        }
        catch (Exception) { }
    }

    /// <summary>지금 상태를 화면에 보낸다(둘째 트레이가 첫째를 부를 때도). 아무 스레드에서</summary>
    public void Publish(string? nextLine = null)
    {
        var now = p.Clock.Now;
        var today = Ymd.Today(now);
        var s = store.ReadSettings();
        var st = store.ReadState(today);
        var codesText = store.ReadText(CodesFile.FileName);
        var codes = CodesFile.Group(codesText, today, out var codesAt);
        codesAt = CodesFile.ReceivedAt(codesText, codesAt, out var codesDays);
        var state = new TrayState
        {
            Settings = s,
            CanTurnOn = st.FirstNowDone,
            Uis = uis,
            Erp = erp,
            ErpCheckedAt = erpAt,
            NextLine = nextLine ?? NextLine(s, st, now),
            Phase = phase,
            Run = runView,
            Wait = waitView,
            Done = doneView,
            Fail = failView,
            Range = range?.View(),
            Log = store.Log,
            Codes = codes,
            CodesAt = codesAt,
            CodesFail = codesFail,
            CodesDays = codesDays,
            CodesRun = codesRun,
            CodesNote = codesNote,
        };
        Changed?.Invoke(state);
    }
}
