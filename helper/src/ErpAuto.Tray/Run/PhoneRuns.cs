using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading;
using ErpAuto.Core.Contracts;
using ErpAuto.Core.Schedule;
using ErpAuto.Uis;
using Precheck.Core.Erp;

namespace ErpAuto.Tray.Run;

// 폰이 시킨 받기 · 채우기(spec phone-erp-uis REQ-20004 ~ 20006)를 회차 스레드에 넘길 때 드는 것들. 숫자는 이 메모리에만 있다(AC-20004.8)

/// <summary>다 받은 하루. 줄(수 · 번호)은 채운 뒤 그 회차의 기록으로 남긴다</summary>
public sealed class PhoneDay
{
    public PhoneDay(string day, List<ErpUisRead> reads, int files, int blank, IReadOnlyList<LogLine> lines)
    {
        Day = day;
        Reads = reads;
        Files = files;
        Blank = blank;
        Lines = lines;
    }

    public string Day { get; }
    public List<ErpUisRead> Reads { get; }
    public int Files { get; }
    public int Blank { get; }
    public IReadOnlyList<LogLine> Lines { get; }
}

/// <summary>받기 한 번이 끝난 까닭. Again = 사람이 PC를 만졌다: 다시 쉬면 받다 만 날부터 잇는다(AC-20004.3)</summary>
public enum PhonePullEnd { Done, Again, Stopped, Failed }

/// <summary>받을 기간과 지금까지 받은 날. 회차 스레드가 쓰고 창구가 읽는다</summary>
public sealed class PhonePull
{
    /// <summary>쥐고 있는 숫자를 셀 때 쓴 규칙(바뀌면 처음부터 다시 받는다)</summary>
    internal string? Rules;
    private volatile int index;
    private volatile int done;
    private volatile bool receiving;
    private volatile bool stopping;

    public PhonePull(string from, string to)
    {
        Days = RangeRule.Days(from, to);
    }

    public IReadOnlyList<string> Days { get; }
    /// <summary>다 받은 날들(회차 스레드에서만 고침)</summary>
    public List<PhoneDay> Got { get; } = new();
    public UisErpSettings Codes { get; internal set; } = UisSettings.Empty();
    /// <summary>Failed일 때 까닭 번호</summary>
    public string? Code { get; internal set; }

    /// <summary>받는 중이거나 다음에 받을 날의 자리(0부터)</summary>
    public int Index => Math.Min(index, Days.Count - 1);
    /// <summary>엑셀을 받는 중이면 그날 끝난 보고서 수, 아니면 null(쉬기를 기다림)</summary>
    public int? Done => receiving ? done : null;

    /// <summary>그만두기(아무 스레드에서). 이미 도는 것은 <see cref="RunEngine.StopPhone"/>이 멈춘다</summary>
    public bool Stopping
    {
        get => stopping;
        set => stopping = value;
    }

    internal void Begin()
    {
        index = Got.Count;
        done = 0;
        receiving = true;
    }

    internal void Reports(int n) => done = n;

    internal void Rest()
    {
        receiving = false;
        index = Got.Count;
    }
}

/// <summary>채울 쪽지 하나와 그 숫자를 받을 때 것. 걸음은 브라우저 읽기 스레드, 묻기는 창구 스레드에서 온다</summary>
public sealed class PhoneFill
{
    private readonly object gate = new();
    private readonly List<FillStep> steps = new();
    private readonly ManualResetEventSlim opened = new(false);

    /// <param name="job">폰이 보고 서명한 쪽지 글 그대로</param>
    public PhoneFill(string job, IReadOnlyList<PhoneDay> days, UisErpSettings codes, Func<DateTimeOffset> now)
    {
        Job = job;
        Days = days;
        Codes = codes;
        Run = FillRun.Of(job, now);
    }

    public string Job { get; private set; }
    public IReadOnlyList<PhoneDay> Days { get; private set; }
    public UisErpSettings Codes { get; }
    /// <summary>폰에 보일 진행 · 끝</summary>
    public FillRun Run { get; }

    /// <summary>ERP 창을 못 열었으면 그 번호</summary>
    public string? OpenError { get; internal set; }
    /// <summary>erp-fill이 보낸 끝. 없으면 null(결과 모름)</summary>
    public ErpReport? Report { get; internal set; }

    /// <summary>칸을 채우거나 저장한 걸음이 있었다</summary>
    public bool Touched
    {
        get
        {
            lock (gate) return steps.Any(s => s.Step != FillStep.Scan);
        }
    }

    internal IReadOnlyList<FillStep> Steps
    {
        get
        {
            lock (gate) return steps.ToList();
        }
    }

    /// <summary>걸음 하나. 멈추기를 부탁한 뒤에 온 것이면 true(그 화면에 다시 부탁한다)</summary>
    internal bool Step(FillStep step)
    {
        lock (gate) steps.Add(step);
        return Run.Step(step);
    }

    /// <summary>다 끝났다: 숫자는 놓고 진행 · 끝만 남긴다(AC-20004.8)</summary>
    internal void Forget()
    {
        Job = "";
        Days = Array.Empty<PhoneDay>();
    }

    /// <summary>ERP 창을 열었거나, 못 열고(<see cref="OpenError"/>) 다 치웠다</summary>
    internal void Opened() => opened.Set();

    /// <summary>창이 열리기를 기다린다. 열렸거나 limit이 지나면 null, 못 열었으면 그 번호</summary>
    public string? WaitOpen(TimeSpan limit)
    {
        opened.Wait(limit);
        return OpenError;
    }

    /// <summary>날마다 쪽지에 든 것(<see cref="PhoneOutcome"/>)</summary>
    internal IReadOnlyList<PhoneFillDay> Plan(Func<IReadOnlyList<ErpUisRead>, bool> isZero)
    {
        using var doc = JsonDocument.Parse(Job);
        var job = doc.RootElement.GetProperty("days").EnumerateArray().ToDictionary(
            d => d.GetProperty("date").GetString()!,
            d => (Zero: d.GetProperty("zero").GetBoolean(), Cells: d.GetProperty("values").EnumerateArray().Count(v => v.ValueKind != JsonValueKind.Null)),
            StringComparer.Ordinal);
        return Days.Select(d => job.TryGetValue(d.Day, out var one)
            ? new PhoneFillDay(d.Day, one.Zero ? 0 : one.Cells, one.Zero)
            : new PhoneFillDay(d.Day, null, isZero(d.Reads))).ToList();
    }
}

/// <summary>쪽지의 하루: 넣을 칸 수(넣을 값이 없어 쪽지에서 빠졌으면 null) · 진료 0건인가</summary>
public sealed class PhoneFillDay
{
    public PhoneFillDay(string day, int? cells, bool zero)
    {
        Day = day;
        Cells = cells;
        Zero = zero;
    }

    public string Day { get; }
    public int? Cells { get; }
    public bool Zero { get; }
}

/// <summary>
/// 여러 날 한 번에 채운 보고(합계 하나)와 걸음으로 날마다의 결과를 정한다(AC-20006.5). 하루짜리는 [지금 채우기]와 같은 표(<see cref="ReportMap"/>)다.
/// 어느 날이 저장에 실패했는지 보고로 알 수 없으면 저장했다고 하지 않는다. null = 안 한 날
/// </summary>
public static class PhoneOutcome
{
    public static IReadOnlyList<DayOutcome?> Of(IReadOnlyList<PhoneFillDay> days, IReadOnlyList<FillStep> steps, string? openError, ErpReport? report)
    {
        var of = days.Select(d => d.Zero ? new DayOutcome(DayStatus.Zero, null, false) : d.Cells == null ? DayOutcome.Fail(AutoErrors.NoValues) : null).ToArray();
        var open = Enumerable.Range(0, days.Count).Where(i => of[i] == null).ToList();
        if (open.Count == 0) return of;
        if (openError != null)
        {
            of[open[0]] = DayOutcome.Fail(openError == ErpErrors.Busy ? AutoErrors.Busy : AutoErrors.ErpStopped);
            return of;
        }
        if (days.Count == 1)
        {
            of[0] = ReportMap.Of(report);
            return of;
        }

        var saved = Where(FillStep.Save);
        var filled = Where(FillStep.Fill);
        filled.UnionWith(saved);
        var whole = report?.Status == "done" || report?.Status == "failed";
        var stopped = report?.Status == "stopped";
        // 로그인 · 다른 화면으로 끝난 보고는 셈이 늘 0이라 앞날이 저장됐는지 모른다
        var kept = whole || stopped || report?.Status == "blocked";
        if (!whole && filled.Count == 0)
        {
            var at = stopped || steps.Count == 0 ? open[0] : At(steps[steps.Count - 1].Day);
            of[at < 0 ? open[0] : at] = ReportMap.Of(report);
            return of;
        }

        var reach = whole ? days.Count - 1 : filled.Max();
        if (!whole && !stopped)
        {
            var stuck = reach;
            // 저장한 날이 모두 저장됐다면 막힌 곳은 그다음 날이다
            if (kept && saved.Contains(stuck) && report!.Days >= saved.Count) stuck = open.FirstOrDefault(i => i > reach) is var next && next > 0 ? next : stuck;
            var why = ReportMap.Of(report);
            of[stuck] = new DayOutcome(why.Status, why.Code, why.Retry, saved.Contains(stuck) ? days[stuck].Cells!.Value : 0, 0, why.Held);
            saved.Remove(stuck);
            filled.Remove(stuck);
        }
        filled.ExceptWith(saved);

        var unsaved = Math.Max(0, saved.Count - (report?.Days ?? 0));
        var unopened = Math.Min(filled.Count, Math.Max(0, (report?.Failed ?? 0) - unsaved));
        // 살펴보다 못 연 날: 걸음이 없어 확정한 날과 가를 수 없다
        var unseen = Math.Max(0, (report?.Failed ?? 0) - unsaved - unopened);
        var missed = report?.Missed ?? 0;
        foreach (var i in open.Where(i => of[i] == null && i <= reach))
        {
            var cells = days[i].Cells!.Value;
            if (saved.Contains(i))
            {
                // 못 넣은 칸 수도 합계뿐이다: 저장한 날이 하나면 그날 것, 여럿이면 어느 날인지 몰라 칸 수를 적지 않는다(0)
                var known = missed == 0 || saved.Count == 1;
                of[i] = !kept || unsaved > 0 ? new DayOutcome(DayStatus.Partial, AutoErrors.ErpSave, false, cells)
                    : known ? new DayOutcome(DayStatus.Done, null, false, Math.Max(0, cells - missed), Math.Min(cells, missed))
                    : new DayOutcome(DayStatus.Done, null, false);
            }
            else
            {
                var failed = filled.Contains(i) ? !kept || unopened > 0 : unseen > 0;
                of[i] = failed ? new DayOutcome(DayStatus.Partial, AutoErrors.ErpSave, false) : new DayOutcome(DayStatus.Skipped, null, false);
            }
        }
        return of;

        int At(string day)
        {
            foreach (var i in open) if (days[i].Day == day) return i;
            return -1;
        }

        HashSet<int> Where(string step) => new(steps.Where(s => s.Step == step).Select(s => At(s.Day)).Where(i => i >= 0));
    }
}
