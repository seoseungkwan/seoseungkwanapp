using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using Precheck.Core.Claim;
using Precheck.Core.Protocol;

namespace Precheck.Core.Input;

/// <summary>사람 하나의 특정내역 · 상병 결과. Stop이 있으면 묶음을 멈춘다: 비트 화면에 무엇이 남았을 수 있다.</summary>
public sealed class ExtrasOutcome
{
    public ExtrasOutcome(IReadOnlyList<ExtraResult> results, string? stop)
    {
        Results = results;
        Stop = stop;
    }

    public IReadOnlyList<ExtraResult> Results { get; }
    public string? Stop { get; }
}

/// <summary>
/// 청구메모가 끝난 사람(또는 extraOnly)에게 특정내역 → 상병 차례로 넣는다(dx-input REQ-18506~18508).
/// 넣기 전에 비트 DB를 읽어 넣을 것만 고르고, 하나 넣을 때마다 환자를 다시 확인하고, 넣은 뒤 DB에서 같은 글 · 코드를 봐야 '넣음'이다. 짐작하지 않는다.
/// 글 · 상병코드 · 처방코드를 기록에 남기지 않는다(AC-18509.4).
/// </summary>
public sealed class ExtrasRunner
{
    public const string Medicaid = "보호환자라 상병은 비트에서 직접 넣어 주세요";
    public const string Unreadable = "비트에서 저장된 내용을 읽지 못해 넣지 않았습니다";
    public const string ViewMode = "다른 PC에서 보는 중이라 넣지 않았습니다";
    public const string MemoFirst = "청구메모가 끝나지 않아 넣지 않았습니다";
    public const string StopPressed = "멈추기를 눌러 넣지 않았습니다";
    public const string StoppedBefore = "앞에서 멈춰 넣지 않았습니다";
    public const string NoOrder = "이 진료에 그 처방이 없습니다";
    public const string TwoOrders = "같은 처방이 두 줄이라 직접 넣어 주세요";
    public const string TwoNotes = "비트에 그 처방의 특정내역이 두 줄이라 직접 고쳐 주세요";
    public const string NoteThere = "비트에 이미 다른 특정내역이 있어 문구로 만든 글을 넣지 않았습니다";
    public const string NoteReplaced = "비트에 있던 글을 바꿨습니다. 원래 글은 이 PC 기록에 남겼습니다";
    public const string NoteNotKept = "비트에 있던 글을 기록에 남기지 못해 넣지 않았습니다";
    public const string RuledOut = "배제상병으로 들어 있어 넣지 않았습니다";
    public const string UnknownDx = "비트에 없는 상병코드입니다";
    public const string TodayDx = "오늘 진료는 비트에서 직접 넣어 주세요";
    public const string NoteUnknown = "특정내역을 넣었는지 확인하지 못했습니다. 비트 화면을 확인해 주세요.";
    public const string DxUnknown = "상병을 저장했는지 확인하지 못했습니다. 비트 화면을 확인해 주세요.";
    public const string DxChanged = "상병을 넣은 뒤 화면이 바뀌어 저장을 누르지 않았습니다. 비트 화면을 확인해 주세요.";
    public const string StrayWindow = "비트에 특정내역 창이 떠 있습니다. 그 창을 닫은 뒤 다시 눌러 주세요.";

    private const int NoteWaitMs = 5000;
    private const int DxWaitMs = 10000;
    private const int LookMs = 250;

    /// <summary>의료급여(비트 OcmInsCod): 51 보호1종 · 52 보호2종. [저장]을 눌러야 하는 상병만 넣지 않는다(AC-18506.2).</summary>
    private static readonly string[] MedicaidCodes = { "51", "52" };

    private readonly IChartExtras chart;
    private readonly IExtrasBit bit;
    private readonly IWaitClock clock;
    private readonly Func<DateTime> today;

    public ExtrasRunner(IChartExtras chart, IExtrasBit bit, IWaitClock clock, Func<DateTime> today)
    {
        this.chart = chart ?? throw new ArgumentNullException(nameof(chart));
        this.bit = bit ?? throw new ArgumentNullException(nameof(bit));
        this.clock = clock ?? throw new ArgumentNullException(nameof(clock));
        this.today = today ?? throw new ArgumentNullException(nameof(today));
    }

    /// <summary>묶음을 시작할 때 특정내역 창이 떠 있으면 멈출 글(AC-18507.4). 없으면 null.</summary>
    public string? BlockedAtStart() => chart.NoteWindowOpen() ? StrayWindow : null;

    /// <summary>모두 같은 까닭으로 넣지 않은 줄.</summary>
    public static IReadOnlyList<ExtraResult> AllSkipped(InputItem item, string reason) =>
        item.Notes.Select(note => new ExtraResult(ExtraKinds.Note, note.Code, ExtraStates.Skip, reason))
            .Concat(item.Dx.Select(code => new ExtraResult(ExtraKinds.Dx, code, ExtraStates.Skip, reason)))
            .ToList();

    /// <param name="recheck">지금 화면이 그 환자 · 그 진료일인지. 맞으면 null, 아니면 까닭.</param>
    /// <param name="keep">바꾸기 전 비트에 있던 특정내역(처방코드, 글)을 그 PC 기록에 남긴다. 못 남기면 예외다.</param>
    public ExtrasOutcome Run(InputItem item, bool viewMode, Func<string?> recheck, Func<bool> stopRequested, Action<string, string> keep)
    {
        if (viewMode) return new ExtrasOutcome(AllSkipped(item, ViewMode), null);
        var visit = bit.Read(item);
        // 보험 칸이 비어 있으면 보호환자인지 알 수 없다: 못 읽은 것으로 본다
        if (visit == null || NoInsurance(visit)) return new ExtrasOutcome(AllSkipped(item, Unreadable), null);
        var medicaid = IsMedicaid(visit);

        var results = new List<ExtraResult>();
        string? stop = null;
        foreach (var note in item.Notes)
        {
            var barred = stop != null ? StoppedBefore : NoInsurance(visit) ? Unreadable : null;
            results.Add(barred != null
                ? new ExtraResult(ExtraKinds.Note, note.Code, ExtraStates.Skip, barred)
                : NoteVerdict(note, visit) ?? EnterNote(item, note, recheck, stopRequested, keep, ref visit, ref stop));
        }
        // 특정내역을 넣으며 다시 읽은 보험도 본다. 한 번이라도 보호환자였거나 이제 보험을 모르면 상병을 넣지 않는다
        var dxBarred = stop != null ? StoppedBefore : medicaid || IsMedicaid(visit) ? Medicaid : NoInsurance(visit) ? Unreadable : null;
        results.AddRange(dxBarred != null
            ? item.Dx.Select(code => new ExtraResult(ExtraKinds.Dx, code, ExtraStates.Skip, dxBarred))
            : EnterDx(item, visit, recheck, stopRequested, ref stop));
        return new ExtrasOutcome(results, stop);
    }

    private static bool NoInsurance(VisitExtras visit) => visit.Insurance.Trim().Length == 0;

    private static bool IsMedicaid(VisitExtras visit) => MedicaidCodes.Contains(visit.Insurance.Trim(), StringComparer.Ordinal);

    // ── 특정내역 ────────────────────────────────────────────

    /// <summary>비트를 건드리지 않고 끝나는 줄(AC-18506.3). null이면 넣는다.</summary>
    private static ExtraResult? NoteVerdict(NoteItem note, VisitExtras visit)
    {
        ExtraResult Skip(string reason) => new ExtraResult(ExtraKinds.Note, note.Code, ExtraStates.Skip, reason);
        var orders = visit.Orders.Where(line => GridPick.SameCode(line.Code, note.Code)).ToList();
        if (orders.Count == 0) return Skip(NoOrder);
        if (orders.Count > 1) return Skip(TwoOrders);
        var there = NotesOf(note, visit);
        if (there.Any(line => MemoCompare.Matches(line.Text, note.Text))) return new ExtraResult(ExtraKinds.Note, note.Code, ExtraStates.Already);
        if (there.Count > 1) return Skip(TwoNotes);
        return there.Count == 1 && note.IfEmpty ? Skip(NoteThere) : null;
    }

    /// <summary>비트에 있는 그 처방 줄의 특정내역(보통 하나뿐이다).</summary>
    private static List<LineNote> NotesOf(NoteItem note, VisitExtras visit)
    {
        var order = visit.Orders.First(line => GridPick.SameCode(line.Code, note.Code));
        return visit.Notes.Where(line => string.Equals(line.OrderSeq, order.Seq, StringComparison.Ordinal)).ToList();
    }

    private ExtraResult EnterNote(InputItem item, NoteItem note, Func<string?> recheck, Func<bool> stopRequested, Action<string, string> keep, ref VisitExtras visit, ref string? stop)
    {
        ExtraResult Is(string state, string? reason = null) => new ExtraResult(ExtraKinds.Note, note.Code, state, reason);
        if (stopRequested()) return Is(ExtraStates.Skip, StopPressed);
        var changed = recheck();
        if (changed != null) return Is(ExtraStates.Skip, changed);

        // 비트에 다른 글이 있으면 바꾼다(AC-18506.7): 원래 글을 먼저 남기고, 못 남기면 건드리지 않는다
        var existing = NotesOf(note, visit).FirstOrDefault()?.Text;
        if (existing != null)
        {
            try
            {
                keep(note.Code, existing);
            }
            catch (HelperException)
            {
                return Is(ExtraStates.Skip, NoteNotKept);
            }
        }

        var step = chart.EnterNote(note.Code, note.Text, existing, () => recheck() == null);
        if (step.Kind == ExtraStepKind.Skip) return Is(ExtraStates.Skip, step.Reason);
        if (step.Kind == ExtraStepKind.Stop)
        {
            stop = step.Reason ?? NoteUnknown;
            return Is(ExtraStates.Check, stop);
        }
        var saved = Seen(item, NoteWaitMs, now => NoteVerdict(note, now)?.State == ExtraStates.Already && NotesOf(note, now).Count == 1);
        if (saved != null)
        {
            // 다음 것은 방금 읽은 것으로 정한다
            visit = saved;
            return Is(ExtraStates.Done, existing == null ? null : NoteReplaced);
        }
        stop = NoteUnknown;
        return Is(ExtraStates.Check, stop);
    }

    // ── 상병 ────────────────────────────────────────────────

    /// <summary>비트를 건드리지 않고 끝나는 상병(AC-18506.4). null이면 넣는다.</summary>
    private ExtraResult? DxVerdict(string code, VisitExtras visit, bool past)
    {
        ExtraResult Skip(string reason) => new ExtraResult(ExtraKinds.Dx, code, ExtraStates.Skip, reason);
        var there = visit.Dx.Where(dx => GridPick.SameCode(dx.Code, code)).ToList();
        if (there.Any(dx => !IsRuledOut(dx))) return new ExtraResult(ExtraKinds.Dx, code, ExtraStates.Already);
        if (there.Count > 0) return Skip(RuledOut);
        if (!visit.KnownDx.Any(known => GridPick.SameCode(known, code))) return Skip(UnknownDx);
        return past ? null : Skip(TodayDx);
    }

    private static bool IsRuledOut(VisitDx dx) => string.Equals(dx.Role.Trim(), "3", StringComparison.Ordinal);

    private IReadOnlyList<ExtraResult> EnterDx(InputItem item, VisitExtras visit, Func<string?> recheck, Func<bool> stopRequested, ref string? stop)
    {
        // 수납 전 환자의 [저장]은 접수 화면의 상태를 바꾼다: 지난 진료에만 넣는다
        var past = DateTime.TryParseExact(item.Date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day) && day.Date < today().Date;
        var settled = item.Dx.ToDictionary(code => code, code => DxVerdict(code, visit, past), StringComparer.Ordinal);
        var codes = item.Dx.Where(code => settled[code] == null).ToList();

        IReadOnlyList<ExtraResult> With(string state, string? reason = null) =>
            item.Dx.Select(code => settled[code] ?? new ExtraResult(ExtraKinds.Dx, code, state, reason)).ToList();

        if (codes.Count == 0) return With(ExtraStates.Skip);
        if (stopRequested()) return With(ExtraStates.Skip, StopPressed);
        var changed = recheck();
        if (changed != null) return With(ExtraStates.Skip, changed);

        var step = chart.TypeDx(codes, visit.Dx.Select(dx => dx.Code).ToList(), () => recheck() == null);
        if (step.Kind == ExtraStepKind.Skip) return With(ExtraStates.Skip, step.Reason);
        if (step.Kind == ExtraStepKind.Done)
        {
            step = recheck() == null ? chart.SaveChart(() => recheck() == null) : ExtraStep.Stop(DxChanged);
            if (step.Kind == ExtraStepKind.Done)
            {
                // 저장한 뒤에는 상병표(KnownDx)를 다시 묻지 않는다: 주 · 부상병으로 들어갔는지만 본다
                bool Saved(VisitExtras now) => codes.All(code => now.Dx.Any(dx => GridPick.SameCode(dx.Code, code) && !IsRuledOut(dx)));
                if (Seen(item, DxWaitMs, Saved) != null) return With(ExtraStates.Done, step.Reason);
                step = ExtraStep.Stop(step.Reason == null ? DxUnknown : DxUnknown + " " + step.Reason);
            }
        }
        // 친 상병이 저장 안 된 채 표에 남았을 수 있다: 까닭이 Skip이어도 넘어가지 않는다
        stop = step.Reason ?? DxUnknown;
        return With(ExtraStates.Check, stop);
    }

    /// <summary>DB에서 볼 때까지 기다린다. 잠깐 못 읽은 것은 아직 아닌 것으로 본다.</summary>
    private VisitExtras? Seen(InputItem item, int waitMs, Func<VisitExtras, bool> there)
    {
        var started = clock.NowMs;
        for (;;)
        {
            var now = bit.Read(item);
            if (now != null && there(now)) return now;
            if (clock.NowMs - started >= waitMs) return null;
            clock.Sleep(LookMs);
        }
    }
}
