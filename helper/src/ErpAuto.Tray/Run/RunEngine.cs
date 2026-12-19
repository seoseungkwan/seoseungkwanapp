using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using ErpAuto.Core.Contracts;
using ErpAuto.Core.Schedule;
using ErpAuto.Uis;
using Precheck.Core.Erp;

namespace ErpAuto.Tray.Run;

/// <summary>
/// 트레이 돌리기 몸통(spec erp-auto TASK-7, design.md 7 · 8절). 한 스레드에서만 부른다(Tick · Handle).
/// 시간표 규칙(TASK-1) → 쉬기 · 잠김 → 일꾼 export → UisJob.Of → ErpWindow.Open(auto) · 최소화 → report → 상태 · 다시 하기 · 기록.
/// 트레이로는 합계 숫자 · 칸 수 · 번호만 온다. 기록 줄에는 날짜 · 결과 · 칸 수만 쓴다
/// </summary>
public sealed class RunEngine
{
    /// <summary>ERP 단계에서 report:를 기다리는 시간(AC-17013.8)</summary>
    public static readonly TimeSpan FillWait = TimeSpan.FromMinutes(10);
    public const string HeldFile = "held.json";

    private sealed class Pending
    {
        public Pending(DateTimeOffset at, RetryFrom from, List<ErpUisRead>? reads)
        {
            At = at;
            From = from;
            Reads = reads;
        }

        public DateTimeOffset At { get; }
        public RetryFrom From { get; }
        public List<ErpUisRead>? Reads { get; }
    }

    private sealed class DayJob
    {
        public DayJob(string day, RunHow how, RetryFrom from, List<ErpUisRead>? reads, int k = 0, int n = 0)
        {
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
            Skipped = Skipped,
            Failed = Failed.Select(f => new RangeFail { Day = f.Day, Code = f.Code }).ToArray(),
            NotRun = NotRun.ToArray(),
            Finished = Finished,
        };
    }

    private readonly RunParts p;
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
    private int runNo;
    /// <summary>회차가 도는 중(그동안 시간표 · 다른 채우기는 시작하지 않음, AC-17023.3)</summary>
    private volatile bool busy;
    /// <summary>잠들지 않게 쥔 겹 수(기간 채우기는 기간 끝까지 한 번, AC-17023.3)</summary>
    private int awakeDepth;
    private volatile bool stopAsked;
    /// <summary>엑셀 받기 중(일꾼 export가 도는 중)</summary>
    private volatile bool exporting;
    /// <summary>이번 export에 [멈추기]로 cancel을 보냄</summary>
    private volatile bool stopSent;
    /// <summary>이번 export에 사람 입력으로 cancel을 보냄(AC-17008.3)</summary>
    private volatile bool pauseSent;

    public RunEngine(RunParts parts)
    {
        p = parts ?? throw new ArgumentNullException(nameof(parts));
    }

    public event Action<TrayState>? Changed;

    /// <summary>회차가 도는 중</summary>
    public bool Busy => busy;

    /// <summary>회차를 시작하는 명령(도는 중에는 받지 않음 — 화면도 단추를 끈다)</summary>
    public static bool StartsRun(UiCommandKind kind) => kind switch
    {
        UiCommandKind.FillNow or UiCommandKind.FillRange or UiCommandKind.RetryRange or UiCommandKind.StartNow
            or UiCommandKind.RetryNow or UiCommandKind.RetryDay or UiCommandKind.RefreshCodes => true,
        _ => false,
    };

    /// <summary>다시 할 날과 그 때</summary>
    public IReadOnlyDictionary<string, DateTimeOffset> RetryAt => pending.ToDictionary(k => k.Key, v => v.Value.At, StringComparer.Ordinal);

    /// <summary>
    /// [멈추기](아무 스레드에서): 엑셀 받기 중이면 일꾼에게 지금 cancel을 보내고 그날은 '멈춤'(다시 안 함, AC-17016.2 · 17011.8).
    /// ERP 단계는 끊지 않고 그 단계가 끝난 뒤 남은 날을 시작하지 않는다
    /// </summary>
    public void AskStop()
    {
        stopAsked = true;
        var view = runView;
        if (view != null) view.StopAsked = true;
        if (exporting && !stopSent)
        {
            stopSent = true;
            p.Agent.Cancel();
        }
    }

    private string Today => Ymd.Today(p.Clock.Now);

    // ---- 시간표 ----

    /// <summary>1분마다 · 깸 · 시계 바뀜에 부른다</summary>
    public void Tick()
    {
        // 기간 채우기 등이 도는 중이면 시간표는 그 회차가 끝난 뒤 다음 Tick에 쉬는지 본다(AC-17023.3)
        if (busy) return;
        var now = p.Clock.Now;
        var today = Ymd.Today(now);
        var s = p.Store.ReadSettings();
        var st = p.Store.ReadState(today);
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
                st = p.Store.ReadState(today);
            }
        }
        var jobs = DueJobs(s, st, now);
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
        var text = p.Store.ReadText(HeldFile);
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
        p.Store.WriteText(HeldFile, root.ToJsonString());
    }

    /// <summary>지금 돌릴 날: 때가 된 다시 하기 + (때 됨이면) 놓친 날 · 오늘 것. readOnly로 막힌 날 · 기다리는 다시 하기 · 오늘 다 쓴 날은 뺀다</summary>
    private List<DayJob> DueJobs(ErpAutoSettings s, ErpAutoState st, DateTimeOffset now)
    {
        var list = new List<DayJob>();
        var heldDays = Held();
        foreach (var pair in pending.Where(x => x.Value.At <= now).OrderBy(x => x.Key, StringComparer.Ordinal))
        {
            list.Add(new DayJob(pair.Key, RunHow.Retry, pair.Value.From, pair.Value.Reads));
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
        return list;
    }

    private void GiveUp(string day, string code, DateTimeOffset now)
    {
        var today = Ymd.Today(now);
        var st = p.Store.ReadState(today);
        st.Days.TryGetValue(day, out var old);
        if (old != null && ScheduleRules.IsFinished(old)) return;
        st.Days[day] = new DayState { S = DayStatus.Failed, Tries = old?.Tries ?? 0, Cells = 0, Code = code, How = RunHow.Auto };
        p.Store.WriteState(st, today);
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
        try
        {
            foreach (var job in jobs)
            {
                if (!ScheduleRules.KeepGoing(start, p.Clock.Now) || stopAsked) break;
                // 사람 입력으로 멈춤: 남은 날도 쉬기를 다시 기다린 뒤에(AC-17008.3)
                if (!RunDay(job, byPerson, waited)) break;
            }
        }
        finally
        {
            busy = false;
            stopAsked = false;
        }
        Publish();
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
                    if (code == lastCode)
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
        }
        r.Finished = true;
        runView = null;
        phase = TrayPhase.RangeDone;
        Publish();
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

    /// <summary>날 하나. 사람 입력으로 엑셀 받기를 멈췄으면 false(그날은 기록하지 않고 2분 쉬기 뒤 받기부터 다시)</summary>
    private bool RunDay(DayJob job, bool byPerson, int waited)
    {
        var t0 = p.Clock.Now;
        var today = Ymd.Today(t0);
        var s = p.Store.ReadSettings();
        runView = new RunView { Day = job.Day, Step = RunStep.Export, ByPerson = byPerson, How = job.How };
        phase = TrayPhase.Running;
        Publish();

        DayOutcome? outcome = null;
        var reads = job.From == RetryFrom.Fill ? job.Reads : null;
        var files = 0;
        var blank = 0;
        var paused = false;
        AwakeOn();
        try
        {
            if (reads == null)
            {
                var sinceMs = t0.ToUnixTimeMilliseconds();
                var lastDone = 0;
                var inputSeen = false;
                stopSent = false;
                pauseSent = false;
                exporting = true;
                AgentReply reply;
                try
                {
                    reply = p.Agent.Call(AgentCommand.Export, job.Day, pr =>
                    {
                        var view = runView;
                        if (view != null)
                        {
                            view.ReportsDone = pr.Done;
                            view.ReportsTotal = pr.Total;
                        }
                        // 저절로 회차만: 사람 입력을 보면(일꾼 inputAt 뒤 1초 안은 뺌) 보고서 하나가 끝난 자리에서 cancel
                        if (!stopSent && !pauseSent)
                        {
                            if (ScheduleRules.PauseForInput(byPerson, RunStep.Export, p.Idle.LastInput.ToUnixTimeMilliseconds(), sinceMs, pr.InputAt)) inputSeen = true;
                            var boundary = pr.Done > lastDone;
                            if (inputSeen && boundary)
                            {
                                pauseSent = true;
                                p.Agent.Cancel();
                            }
                        }
                        if (pr.Done > lastDone) lastDone = pr.Done;
                        Publish();
                    });
                }
                finally
                {
                    exporting = false;
                }
                if (stopSent)
                {
                    outcome = new DayOutcome(DayStatus.Stopped, null, false);
                }
                else if (pauseSent && !reply.Ok)
                {
                    paused = true;
                }
                else if (!reply.Ok)
                {
                    outcome = DayOutcome.Fail(reply.Code ?? AutoErrors.Agent);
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
                            if ((f.Report == 5 || f.Report == 6) && AutoErrors.IsScreen(f.Code))
                            {
                                blank++;
                                Log(new LogLine { At = p.Clock.Now, Run = runNo, Step = LogStep.Export, Day = job.Day, Report = f.Report, Status = f.Code, How = job.How, RangeK = job.K, RangeN = job.N });
                                continue;
                            }
                            code ??= f.Code;
                            continue;
                        }
                        if (f.ReadJson == null) continue;
                        try
                        {
                            list.Add(UisRead.FromJson(f.ReadJson));
                            files++;
                        }
                        catch (Exception e) when (e is JsonException || e is FormatException || e is InvalidOperationException || e is KeyNotFoundException)
                        {
                            code ??= AutoErrors.UisFormat;
                        }
                    }
                    // 그날 기간별처방통계(보고서 2)를 읽었으면 다른 보고서가 못 해 그날이 못 함이어도 코드 줄은 둔다
                    // (코드 · 이름 · 총투여량뿐, AC-17015.2. 의원 PC 13:26 보고서 5에서 멈춰 코드 고르기가 비었음)
                    PutCodes(job.Day, list, today);
                    if (code != null) outcome = DayOutcome.Fail(code);
                    else reads = list;
                }
            }

            if (!paused && outcome == null && reads != null)
            {
                runView.Step = RunStep.Plan;
                var jobJson = UisJob.Of(reads, CodeSettings(s), JobId.Make(job.Day, p.Random8), p.Clock.Now.ToUnixTimeMilliseconds());
                if (jobJson == null)
                {
                    outcome = IsZero(reads) ? new DayOutcome(DayStatus.Zero, null, false) : DayOutcome.Fail(AutoErrors.NoValues);
                }
                else
                {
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
                        var report = p.Erp.WaitReport(FillWait);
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
        Apply(job, outcome ?? DayOutcome.Fail(AutoErrors.Agent), reads, files, blank, waited, t0);
        return true;
    }

    private void Apply(DayJob job, DayOutcome o, List<ErpUisRead>? reads, int files, int blank, int waited, DateTimeOffset t0)
    {
        var now = p.Clock.Now;
        var today = Ymd.Today(now);
        var st = p.Store.ReadState(today);
        st.Days.TryGetValue(job.Day, out var old);
        var tries = Math.Min(RetryRule.MaxTries, (old?.Tries ?? 0) + 1);
        st.Days[job.Day] = new DayState { S = o.Status, Tries = tries, Cells = o.Cells, Code = o.Code, How = job.How };
        var good = o.Status == DayStatus.Done || o.Status == DayStatus.Zero || o.Status == DayStatus.Skipped;
        if ((job.How == RunHow.Now || job.How == RunHow.Range) && good) st.FirstNowDone = true;
        p.Store.WriteState(st, today);
        pending.Remove(job.Day);
        if (o.Held) Hold(job.Day, today);

        if (job.How == RunHow.Range && range != null)
        {
            // 기간 채우기: 날마다 알림을 바꾸지 않고 센다(끝 알림은 RunRange가). 다시 하기 없음 — 오늘 다시 시도하지 않을 날로
            if (o.Status == DayStatus.Done || o.Status == DayStatus.Zero) range.Filled++;
            else if (o.Status == DayStatus.Skipped) range.Skipped++;
            else if (o.Status == DayStatus.Stopped) range.NotRun.Add(job.Day);
            else
            {
                range.Failed.Add(new RangeFail { Day = job.Day, Code = o.Code ?? AutoErrors.Agent });
                spent.Add(job.Day);
            }
        }
        else
        {
            Finish(job, o, reads, blank, tries, now, good);
        }

        Log(new LogLine
        {
            At = now,
            Run = runNo,
            Step = LogStep.Done,
            Day = job.Day,
            Status = o.Code ?? o.Status.ToString().ToLowerInvariant(),
            Files = files,
            Cells = o.Cells,
            NotPut = o.Missed,
            Blank = blank,
            WaitedMinutes = waited,
            Ms = (long)(now - t0).TotalMilliseconds,
            Try = tries,
            How = job.How,
            RangeK = job.K,
            RangeN = job.N,
        });
    }

    /// <summary>한 날 회차(기간 채우기 밖)의 알림 · 다시 하기</summary>
    private void Finish(DayJob job, DayOutcome o, List<ErpUisRead>? reads, int blank, int tries, DateTimeOffset now, bool good)
    {
        runView = null;
        if (good)
        {
            phase = TrayPhase.Done;
            doneView = new DoneView { Day = job.Day, Cells = o.Cells, ManualCells = o.Missed, BlankCells = blank };
            failView = null;
        }
        else if (o.Status == DayStatus.Stopped)
        {
            phase = TrayPhase.Idle;
        }
        else
        {
            var code = o.Code ?? AutoErrors.Agent;
            var plan = o.Retry ? RetryRule.After(code, tries, job.How, now) : new RetryPlan(false, null, 0);
            if (plan.Retry && plan.At != null) pending[job.Day] = new Pending(plan.At.Value, RetryRule.From(code, reads != null), reads);
            else spent.Add(job.Day);
            phase = TrayPhase.Failed;
            failView = new FailView { Day = job.Day, Code = code, RetryAt = plan.At, Left = plan.Left, Final = !plan.Retry };
        }
    }

    private void Log(LogLine line)
    {
        try
        {
            p.Store.Append(line);
        }
        catch (IOException) { }
    }

    /// <summary>그날 기간별처방통계(보고서 2) 코드 줄을 codes.json에(AC-17015.2)</summary>
    private void PutCodes(string day, IReadOnlyList<ErpUisRead> reads, string today)
    {
        var rx = reads.OfType<RxRead>().FirstOrDefault(r => r.Date == day) ?? reads.OfType<RxRead>().FirstOrDefault();
        if (rx == null) return;
        p.Store.WriteText(CodesFile.FileName, CodesFile.Put(p.Store.ReadText(CodesFile.FileName), day, CodesFile.Of(rx), today));
    }

    // ---- 화면 명령 ----

    /// <summary>[지금 채우기]로 고를 수 있는 날: 오늘부터 62일 전까지(AC-17014.3)</summary>
    private static bool Pickable(string? day, string today) =>
        Ymd.IsValid(day) && Ymd.Compare(day!, today) <= 0 && Ymd.Compare(day!, Ymd.AddDays(today, -RangeRule.BackDays)) >= 0;

    public void Handle(UiCommand c)
    {
        // 도는 중에는 다른 채우기 · 코드 받기를 시작하지 않는다(화면도 단추를 끔, AC-17023.3)
        if (busy && StartsRun(c.Kind)) return;
        var now = p.Clock.Now;
        var today = Ymd.Today(now);
        var s = p.Store.ReadSettings();
        var st = p.Store.ReadState(today);
        switch (c.Kind)
        {
            case UiCommandKind.SaveSettings:
                if (c.Settings != null)
                {
                    c.Settings.Auto.On = s.Auto.On;
                    c.Settings.ScheduleOwner = s.ScheduleOwner;
                    p.Store.WriteSettings(c.Settings);
                }
                break;
            case UiCommandKind.TurnOn:
                if (AutoSwitch.TurnOn(s, st, today).Ok)
                {
                    p.Store.WriteSettings(s);
                    p.Store.WriteState(st, today);
                }
                break;
            case UiCommandKind.TurnOff:
                AutoSwitch.TurnOff(s, st);
                p.Store.WriteSettings(s);
                p.Store.WriteState(st, today);
                pending.Clear();
                break;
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
                ScheduleRules.SkipDay(st, ScheduleRules.TargetDay(s.Auto, today), RunHow.Auto);
                p.Store.WriteState(st, today);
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
                    var day = c.Kind == UiCommandKind.RetryDay && Ymd.IsValid(c.Day) ? c.Day! : failView?.Day ?? ScheduleRules.TargetDay(s.Auto, today);
                    pending.TryGetValue(day, out var had);
                    pending.Remove(day);
                    spent.Remove(day);
                    held?.Remove(day);
                    // 사람이 누른 [다시 하기]는 '지금 채우기'와 같이 센다: 기록 글이 '저절로'가 되지 않고, 못 해도 저절로 다시 하지 않는다
                    RunDays(new[] { new DayJob(day, RunHow.Now, had?.From ?? RetryFrom.Export, had?.Reads) }, byPerson: true, 0);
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
            case UiCommandKind.RefreshCodes:
                {
                    // 1판: 일꾼 codes = 어제 하루 보고서 2(사람이 누른 일이라 입력으로 멈추지 않음)
                    var reply = p.Agent.Call(AgentCommand.Codes, null, null);
                    if (reply.Ok && reply.Rows != null)
                    {
                        var day = Ymd.AddDays(today, -1);
                        var rows = reply.Rows.Select(r => new DayCode(r.Code, r.Name, r.Qty, 0));
                        p.Store.WriteText(CodesFile.FileName, CodesFile.Put(p.Store.ReadText(CodesFile.FileName), day, rows, today));
                    }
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
        if (phase == TrayPhase.Running && runView != null) return ScheduleText.Running(runView.Day);
        if (phase == TrayPhase.Waiting && waitView != null) return ScheduleText.Waiting(waitView.Day, waitView.Since);
        if (pending.Count > 0) return ScheduleText.Retry(pending.Values.Min(x => x.At), now);
        var next = ScheduleRules.NextAt(s, st, now);
        return next == null ? ScheduleText.Off : ScheduleText.Next(next.Value, now);
    }

    /// <summary>지금 상태를 화면에 보낸다(둘째 트레이가 첫째를 부를 때도)</summary>
    public void Publish(string? nextLine = null)
    {
        var now = p.Clock.Now;
        var today = Ymd.Today(now);
        var s = p.Store.ReadSettings();
        var st = p.Store.ReadState(today);
        var codes = CodesFile.Group(p.Store.ReadText(CodesFile.FileName), today, out var codesAt);
        var state = new TrayState
        {
            Settings = s,
            CanTurnOn = st.FirstNowDone,
            Erp = erp,
            ErpCheckedAt = erpAt,
            NextLine = nextLine ?? NextLine(s, st, now),
            Phase = phase,
            Run = runView,
            Wait = waitView,
            Done = doneView,
            Fail = failView,
            Range = range?.View(),
            Log = p.Store.Log,
            Codes = codes,
            CodesAt = codesAt,
        };
        Changed?.Invoke(state);
    }
}
