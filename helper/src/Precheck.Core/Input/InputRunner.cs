using System;
using System.Collections.Generic;
using System.Linq;
using Precheck.Core.Claim;
using Precheck.Core.Protocol;
using Precheck.Core.Registration;

namespace Precheck.Core.Input;

/// <summary>
/// 묶음 하나를 끝까지 돈다. 원본 mx999_v22.html runAutoRange·autoOne 고리와 vendor/range_bridge ApplyRange 차례를 도우미로 옮겼다.
/// 비트와 내원내역 열기(bit-open) → 지문 → 묶음 검사 → PC 확인 창(묻지 않기가 켜져 있으면 물을 일이 있는 묶음만) → 해시 저장 → 입력 기록 읽기 → 풀 사람 기록 → 내원내역 기간 확인 → 사람마다(열기 → 검사 → 메모 다시 읽기 → 쓰기 → 다시 읽기 → 검사 → 저장 → 다시 읽기).
/// 사람 하나의 안전한 자리는 '쓰기 전'과 '저장 뒤 다시 읽기까지'다(AC-017.9). 뜻밖의 일이면 짐작하지 않고 멈춘다.
/// 다른 메모는 사람이 승인했거나(item.Replaces) 묶음을 시작할 때 묻지 않기가 켜져 있을 때만 바꾼다(design.md 19-6 표). 바꾸는 사람은 원래 메모가 디스크에 남은 뒤에야 writing을 남기고 칸에 쓴다(AC-037.1).
/// 뒤에 붙이기(item.Appends, clinic-profile AC-6611.2)는 사람이 고른 진료에만, 칸 글이 그 글일 때만 '앞 글.TrimEnd() + 줄바꿈 + 우리 메모'를 같은 쓰기 길로 넣는다. 묻지 않기로는 붙이지 않는다.
/// 합친 글이 비트 메모 칸 3,000바이트(BitBytes)를 넘으면 쓰지 않는다(AC-6611.4).
/// 예외 글은 어디에도 남기지 않는다(AC-001.6).
/// 전에 쓰다 멈춘 사람(입력 기록의 마지막이 Writing·WriteUnconfirmed)은 칸 글을 그대로 믿지 않는다. 칸이 우리 글과 같아도 저장됐는지 모르고, 다르면 쓰다 만 글일 수 있다.
/// 그 기록은 저장을 확인해야만(또는 칸이 비어 처음처럼 입력해 확인해야만) 풀린다. 그 전에는 건너뛰지 않고 묶음을 멈춘다.
/// 또 하나의 푸는 길이 직접 확인(item.CheckedByHand, AC-035.5)이다. [확인] 뒤 그 사람은 쓰다 멈춘 사람으로 보지 않고 비교대로 하되, 완료로 끝나지도 칸에 글을 남기지도 않으면 SkippedByHand를 남긴다.
/// 빠질 자리의 그런 사람(풀 사람, AC-035.8)은 줄을 열지도 쓰지도 않고 [확인] 뒤 SkippedByHand만 남긴다.
/// 조회 모드 안내창을 눌러 연 진료(AC-036.5)는 칸이 입력을 받지 않아도 아무것도 쓰이지 않은 것이라 그 사람만 확인 필요로 두고 다음 사람으로 간다. 쓰다 멈춘 사람이면 저장 안 된 글이 남았을 수 있어 멈춘다.
/// 저장 안 한 처방 창(AC-017.12)은 [확인] 뒤 사람 시작·쓰기 직전·열기를 기다리는 동안(VisitOpener)에만 누른다. PC 확인 창 앞과 [취소] 뒤에는 누르지 않고, 쓰다 멈춘 사람(직접 확인·풀어 준 사람 포함)의 차례와 같은 묶음의 그 뒷사람 차례에는 어디서도 누르지 않는다.
/// </summary>
public sealed class InputRunner
{
    public static readonly TimeSpan ConfirmTimeout = TimeSpan.FromMinutes(5);

    public const string NotDone = "미처리";
    public const string AlreadyInput = "이미 입력됨";
    public const string AlreadyOther = "이미 있음";
    public const string Written = "입력";
    public const string ReplacedOther = "바꿈(기존 메모 덮어씀)";
    public const string Appended = "붙임(기존 메모 뒤에)";
    public const string TooLong = "길이 넘음(비트 메모 칸 3,000바이트)";

    private const int MaxFailureRun = 3;

    // 원본 문구
    internal const string Unexpected = "비트 입력 작업을 완료하지 못했습니다. 대상 화면과 권한을 확인해 주세요.";
    internal const string WriteUnknown = "입력 완료를 확인하지 못했습니다. 다시 실행하기 전에 비트의 실제 메모와 저장 여부를 확인해 주세요.";
    private const string NotEditable = "청구메모 칸이 편집할 수 없는 상태입니다.";
    private const string ChangedBefore = "입력 직전 기존 청구메모가 변경되었습니다. 현재 내용을 다시 비교해 주세요.";
    private const string WriteNotConfirmed = "청구메모 입력을 확인하지 못해 저장을 누르지 않았습니다. U차트 화면을 확인해 주세요.";
    private const string ChangedAfter = "입력 후 U차트 화면이 바뀌어 저장을 누르지 않았습니다. U차트 화면을 확인해 주세요.";
    private const string SaveNotPressed = "입력은 했지만 청구메모 저장 단추를 누르지 못했습니다. 비트에서 직접 [저장](전 버전은 [임시저장])을 눌러 주세요.";
    private const string SaveDiffers = "저장을 눌렀지만 메모 칸 내용이 달라 보입니다. U차트 화면을 확인해 주세요.";

    // 이 도우미에서 더한 문구: 원본 GetText는 읽기 실패를 빈칸으로 돌려줬다
    private const string MemoUnreadable = "청구메모 칸을 읽지 못해 입력하지 않았습니다. 비트 화면을 확인해 주세요.";

    // 이 도우미에서 더한 문구: 쓰기 바로 앞 확인에서 막히면 칸에 아무것도 넣지 않았다
    private const string NothingEntered = "이 환자에게는 아무것도 입력하지 않았습니다. 입력 직전에 비트 화면이나 메모 칸이 바뀌었으니 확인한 뒤 다시 실행해 주세요.";

    // 이 도우미에서 더한 문구: 확인할 수 없는 기록을 묻는 창에서 [확인]을 받지 못했다(AC-035.9)
    private const string RecordsNotConfirmed = "입력 기록의 일부를 확인할 수 없어 아무도 열지 않았습니다. 비트에 열려 있는 환자의 메모 칸을 확인한 뒤 다시 눌러 주세요.";

    // 이 도우미에서 더한 문구: 전에 쓰다 멈췄는데 칸 글이 다르다. 덮어쓰지도, 남의 메모로 보고 넘어가지도 않는다
    private const string CheckMemoBox = "이전 입력이 끝나지 않았고 메모 칸 내용이 입력할 글과 다릅니다. 이 환자의 청구메모 칸을 직접 확인해 주세요.";

    // 이 도우미에서 더한 문구: 깨진 달 파일의 이름만 바꿔 아무도 열지 않았다. 번호의 일반 문구만으로는 다시 누르면 된다는 것을 알 수 없다(AC-035.9)
    private const string RecordSetAside = "그 달의 입력 기록 파일을 읽지 못해 따로 치워 두었습니다. 아무도 열지 않았으니 다시 눌러 이어서 해 주세요.";

    // 이 도우미에서 더한 문구: 조회 모드로 열린 진료의 칸이 글을 받지 않았다(AC-036.5)
    private const string NotAccepted = "메모 칸이 입력을 받지 않아 입력하지 못했습니다";

    /// <summary>extraOnly 사람의 완료 글(dx-input AC-18509.1).</summary>
    public const string ExtrasWritten = "특정내역 · 상병 입력";

    // 이 도우미에서 더한 문구: 특정내역 · 상병만 넣는 사람의 칸에 저장된 메모와 다른 글이 있다
    private const string MemoUnsaved = "청구메모 칸이 저장된 메모와 달라 넣지 않았습니다. 비트 화면을 확인해 주세요.";

    private readonly IChartUi ui;
    private readonly IInputConfirm confirm;
    private readonly IInputProgress progress;
    private readonly IInputJournal journal;
    private readonly IMemoMatcher matcher;
    private readonly Func<bool> stopRequested;
    private readonly Func<bool> peerGone;
    private readonly IInputBit? bit;
    private readonly ExtrasRunner? extras;

    /// <param name="bit">비트 DB에서 읽는 빠른 길 재료(memo-input-speed). 없으면 줄 수도 저장도 모르는 것이라 지금 방식이다.</param>
    /// <param name="extras">특정내역 · 상병 넣기(dx-input). 없으면 그 칸이 있는 사람도 메모만 넣는다.</param>
    /// <param name="peerGone">브라우저가 닫혔나(bit-open AC-19601.5). 비트를 여는 동안에만 멈출 까닭이 된다: 넣기는 끊겨도 이어 간다.</param>
    public InputRunner(IChartUi ui, IInputConfirm confirm, IInputProgress progress, IInputJournal journal, IMemoMatcher matcher, Func<bool> stopRequested, IInputBit? bit = null, ExtrasRunner? extras = null, Func<bool>? peerGone = null)
    {
        this.extras = extras;
        this.peerGone = peerGone ?? (() => false);
        this.ui = ui ?? throw new ArgumentNullException(nameof(ui));
        this.confirm = confirm ?? throw new ArgumentNullException(nameof(confirm));
        this.progress = progress ?? throw new ArgumentNullException(nameof(progress));
        this.journal = journal ?? throw new ArgumentNullException(nameof(journal));
        this.matcher = matcher ?? throw new ArgumentNullException(nameof(matcher));
        this.stopRequested = stopRequested ?? throw new ArgumentNullException(nameof(stopRequested));
        this.bit = bit;
    }

    /// <summary>이 묶음의 빠른 길 재료와 잰 숫자(memo-input-speed).</summary>
    public InputPace Pace { get; private set; } = new InputPace(null);

    /// <summary>묶음을 돈다. 묶음이나 고른 처방코드 검사가 틀리면 HelperException(E-HELPER-BAD-MESSAGE).</summary>
    public InputOutcome Run(IReadOnlyList<InputItem> items, HospitalRegistration registration, string? code = null)
    {
        if (items == null) throw new ArgumentNullException(nameof(items));
        return Run(InputBatch.Plain(items, code), registration).TellExtras(items);
    }

    /// <summary>처리기가 다듬은 묶음을 돈다: 열 사람, 미리 뺀 사람, 풀 사람, 묻는 글. 미리 뺀 사람의 줄은 어떻게 끝났는지에 따라 여기서 더한다.</summary>
    /// <param name="remote">
    /// 폰에서 승인한 묶음(spec phone-memo AC-19110.4 · .5): 승인은 처리기가 이미 확인했다. PC 확인 창을 띄우지 않고, 이 도우미의 묻지 않기를 쓰지도 켜지도 않는다
    /// (비트에 다른 메모가 있는 사람은 폰에서 본 그 글(replaces · appends)일 때만 바꾸거나 붙인다). 확인 창이 꼭 필요한 묶음(MustAsk)이면 아무도 열지 않고 stopped · E-PHONE-NEED-PC다.
    /// </param>
    internal InputOutcome Run(InputBatch batch, HospitalRegistration registration, NoAskSwitch? noAsk = null, bool remote = false)
    {
        if (batch == null) throw new ArgumentNullException(nameof(batch));
        if (registration == null) throw new ArgumentNullException(nameof(registration));
        var items = batch.Remaining;

        if (remote && batch.MustAsk) return InputCommands.NeedPc();

        // 비트가 꺼져 있거나 내원내역이 없으면 사람 대신 연다. 여는 곳은 여기뿐이다(bit-open REQ-19601). 넣을 사람이 없으면(풀 사람만) 열지 않는다
        // 못 열었으면 아무것도 하지 않은 것이라 기록도 결과 줄도 없다
        if (items.Count > 0)
        {
            var opened = false;
            bool Stopping() => stopRequested() || peerGone();
            var closed = ui.OpenVisits(Stopping, () =>
            {
                opened = true;
                progress.Opening(items.Count);
            });
            // 여는 중에 멈췄거나 브라우저가 닫혔다(AC-19601.5). 막 다 열린 순간이어도 확인 창을 띄우지 않는다
            if ((opened || closed != null) && Stopping()) return NotConfirmed(batch);
            if (closed != null) return new InputOutcome(InputStatus.Stopped, InputErrors.Open, closed, null, null);
        }

        // 묶음을 시작할 때의 값이다: 이 묶음의 창에서 막 켠 체크는 다음 묶음부터 친다(AC-037.6). 폰 묶음은 늘 꺼진 것으로 본다
        var noAskOn = !remote && noAsk != null && noAsk.IsOn;

        var fingerprint = ui.CheckFingerprint();
        if (!fingerprint.Ok) return batch.WithExcluded(new InputOutcome(InputStatus.Stopped, InputErrors.UiChanged, null, fingerprint.Problems, null));

        // 풀 사람만 있으면 빈 묶음이라 이 검사에 들어가지 않는다(받은 그대로의 검사는 처리기 맨 앞에서 끝났다)
        if (items.Count > 0 || batch.Released.Count == 0) BatchCheck.Validate(items);
        BatchCheck.ValidateCode(batch.Code);

        if (stopRequested()) return NotConfirmed(batch);
        if (!remote && (!noAskOn || batch.MustAsk))
        {
            var text = InputPrompt.Build(items, registration, batch.Excluded.Count, batch.Released.Count, batch.AckRecords != null, batch.Code, noAskOn);
            var answer = confirm.Ask(text, noAskOn, ConfirmTimeout, stopRequested, out var ticked);
            if (!answer || stopRequested()) return NotConfirmed(batch);
            if (ticked) noAsk?.TurnOn();
        }

        return RunConfirmed(batch, noAskOn, remote);
    }

    /// <summary>[확인]을 받지 못함: 아무것도 하지 않은 것이라 기록도 결과도 없다(AC-017.2). 확인할 수 없는 기록을 묻던 창이면 cancelled가 아니라 stopped다(AC-035.9).</summary>
    private static InputOutcome NotConfirmed(InputBatch batch) =>
        batch.AckRecords == null
            ? InputOutcome.Cancelled()
            : new InputOutcome(InputStatus.Stopped, InputErrors.Stopped, RecordsNotConfirmed, null, null);

    /// <summary>
    /// [확인] 뒤의 차례는 여기 한 곳에서 정한다(AC-035.8·AC-035.9): 해시 저장 → 입력 기록 읽기 → 풀 사람 Mark → 내원내역 칸 확인 → 사람마다.
    /// 앞의 둘에서 막히면 아무 기록도 남기지 않는다. Mark가 읽기보다 먼저면 읽지 못한 묶음도 풀려 AC-035.5의 '그대로'에 어긋난다.
    /// </summary>
    private InputOutcome RunConfirmed(InputBatch batch, bool noAskOn, bool remote)
    {
        var items = batch.Remaining;

        var stop = SaveRecordAcks(batch);
        if (stop != null) return LeaveRecords(batch, stop);

        // 묶음의 진료 전부를 읽는다: 미리 뺀 사람의 달을 못 읽어도 끝의 SaveResults가 아니라 여기서, 아무도 열기 전에 멈춘다(AC-035.9)
        var everyone = items.Concat(batch.Released.Select(person => person.Item)).Concat(batch.Excluded).ToList();
        var earlier = ReadEarlierWrites(everyone, out stop);
        if (earlier == null) return LeaveRecords(batch, stop!);

        var released = Release(batch, ref stop);
        if (items.Count == 0 && stop == null) return batch.WithExcludedConfirmed(new InputOutcome(InputStatus.Finished, null, null, null, released));

        // 쓰다 멈춘 사람이 먼저다: 칸에 저장 안 된 글이 있는 채 다른 사람 줄을 열면 그 글이 다른 환자에게 들어갈 수 있다(StopAfterWrite)
        // 나머지는 처음 나온 차례대로 같은 환자끼리 잇는다: 한 번 찾은 목록으로 여러 날을 넣는다(memo-input-speed AC-18303.1)
        bool StuckBefore(InputItem item) => earlier.Writes.Contains(item.VisitKey) || earlier.HandStuck.Contains(item.VisitKey);
        var ordered = items.Where(StuckBefore)
            .Concat(items.Where(item => !StuckBefore(item)).GroupBy(item => ChartRules.Digits(item.Chart), StringComparer.Ordinal).SelectMany(days => days))
            .ToList();
        Person PersonOf(InputItem item) => new Person
        {
            EarlierWrite = earlier.Writes.Contains(item.VisitKey),
            HandStuck = earlier.HandStuck.Contains(item.VisitKey),
            HandRecord = earlier.ByHand.Contains(item.VisitKey),
            CheckedByHand = item.CheckedByHand,
            NoAsk = noAskOn,
        };

        var results = new List<InputResult>(items.Count);
        stop = stop ?? CheckListPeriod(items, batch.Code, remote) ?? CheckNoteWindow(items);
        var failureRun = 0;
        string? failedChart = null;

        // 풀어 준 사람의 칸에도 저장 안 된 글이 남았을 수 있다. 쓰다 멈춘 사람의 차례가 오면 그 뒤로 이 묶음에서는 누르지 않는다(AC-017.12)
        var afterStuck = batch.Released.Any(person => earlier.HandStuck.Contains(person.Item.VisitKey));

        if (stop == null)
        {
            progress.Report(0, items.Count);
            foreach (var item in ordered)
            {
                if (stopRequested())
                {
                    stop = new BatchStop(InputErrors.Stopped, null);
                    break;
                }

                var person = PersonOf(item);
                person.AfterStuck = afterStuck;
                afterStuck = person.NoRxPress;
                var result = RunGuarded(item, person, ref stop);
                // 메모의 끝을 먼저 남긴다: 뒤의 특정내역 · 상병에서 멈춰도 메모 완료는 남는다(dx-input 설계 2절)
                MarkFinal(item, result, person, ref stop);
                if (item.HasExtras) result = RunExtras(item, result, person, ref stop);
                results.Add(result);
                progress.Report(results.Count, items.Count);
                if (stop != null) break;

                if (result.Result == InputResults.Done)
                {
                    failureRun = 0;
                    failedChart = null;
                    continue;
                }
                // 승인한 뒤 누가 메모를 고친 것·붙인 글이 길이를 넘는 것은 설정 문제가 아니다: 3번 잇따른 실패에 세지 않는다(AC-037.2·AC-6611.4)
                // [확인]한 뒤 같은 날 접수가 늘어난 것도 그렇다(memo-input-speed AC-18302.4)
                if (!ChartRules.IsPatientSkip(result.Reason) && !string.Equals(result.Reason, InputBatch.TwoVisits, StringComparison.Ordinal) && !string.Equals(result.Reason, ChangedBefore, StringComparison.Ordinal) && !string.Equals(result.Reason, TooLong, StringComparison.Ordinal) && !(item.ExtraOnly && person.Review))
                {
                    // 같은 환자의 여러 날을 이어 넣으므로 그 환자는 한 번만 센다(memo-input-speed AC-18303.3)
                    var chart = ChartRules.Digits(item.Chart);
                    if (!string.Equals(chart, failedChart, StringComparison.Ordinal)) failureRun++;
                    failedChart = chart;
                    if (failureRun >= MaxFailureRun && !person.Review)
                    {
                        stop = new BatchStop(InputErrors.Stopped, "연속 3명 실패 — 설정 문제일 수 있어 멈췄습니다. 마지막 사유: " + result.Reason);
                        break;
                    }
                }
            }
        }

        if (stop == null) return batch.WithExcludedConfirmed(new InputOutcome(InputStatus.Finished, null, null, null, released.Concat(results).ToList()));

        // 멈추면 남은 사람은 '확인 필요: 미처리'(AC-017.5). 전에 쓰다 멈춘 사람은 미처리로 읽히면 안 된다: 기록을 덮으면 다음 실행에 거짓 완료가 된다
        foreach (var item in ordered.Skip(results.Count))
        {
            var person = PersonOf(item);
            var rest = new InputResult(item.VisitKey, InputResults.Check, person.Unconfirmed ? WriteUnknown : NotDone);
            results.Add(rest);
            MarkFinal(item, rest, person, ref stop);
        }
        return batch.WithExcludedConfirmed(new InputOutcome(InputStatus.Stopped, stop!.Code, stop.Reason, stop.Fields, released.Concat(results).ToList()));
    }

    private static BatchStop? SaveRecordAcks(InputBatch batch)
    {
        if (batch.AckRecords == null) return null;
        try
        {
            batch.AckRecords();
            return null;
        }
        catch (HelperException e)
        {
            return new BatchStop(e.Code, null);
        }
        catch (Exception e) when (e is not OutOfMemoryException)
        {
            return new BatchStop(InputErrors.Stopped, Unexpected);
        }
    }

    /// <summary>해시를 못 남겼거나 누가 쓰다 멈췄는지 몰라 아무도 열지 않고 멈춘다: 기록은 그대로이고 결과 줄만 있다. 미처리로 덮으면 쓰다 멈춘 사람을 잃고, 미리 뺀 사람에게 skipped를 적어도 안 된다(AC-035.5). 풀 사람의 줄은 없다.</summary>
    private static InputOutcome LeaveRecords(InputBatch batch, BatchStop stop)
    {
        var unread = batch.Remaining.Select(item => new InputResult(item.VisitKey, InputResults.Check, NotDone)).ToList();
        return batch.WithExcludedLines(new InputOutcome(InputStatus.Stopped, stop.Code, stop.Reason, stop.Fields, unread));
    }

    /// <summary>
    /// 풀 사람마다 SkippedByHand를 남기고, 남긴 뒤에만 줄을 넣는다(AC-035.8). 못 남기면 거기서 멈춘다: 풀리지 않은 사람에게 줄이 있으면 건너뜀으로 끝난 것처럼 보인다.
    /// 쓰다 멈추지 않았는데 미리 빠진 checkedByHand 사람도 같은 자리에서 남긴다(AC-035.5): skipped로 두면 다음 묻지 않기가 승인 없이 바꾼다. 이 사람의 줄은 WithExcludedConfirmed가 더한다.
    /// </summary>
    private List<InputResult> Release(InputBatch batch, ref BatchStop? stop)
    {
        var lines = new List<InputResult>(batch.Released.Count);
        foreach (var person in batch.Released)
        {
            stop = MarkByHand(person.Item);
            if (stop != null) return lines;
            lines.Add(person.Line);
        }
        foreach (var item in batch.Excluded.Where(person => person.CheckedByHand))
        {
            stop = MarkByHand(item);
            if (stop != null) return lines;
        }
        return lines;
    }

    private BatchStop? MarkByHand(InputItem item)
    {
        try
        {
            journal.Mark(item, JournalState.SkippedByHand);
            return null;
        }
        catch (HelperException e)
        {
            return new BatchStop(e.Code, null);
        }
        catch (Exception e) when (e is not OutOfMemoryException)
        {
            return new BatchStop(InputErrors.Stopped, Unexpected);
        }
    }

    /// <summary>묶음의 앞선 기록을 읽는다. 입력 기록을 못 읽으면 null과 멈춤 이유: '기록 없음'으로 보지 않는다. 깨진 달 파일을 치웠을 뿐이면 다시 누르라는 글을 싣는다(AC-035.9).</summary>
    private EarlierRecords? ReadEarlierWrites(IReadOnlyList<InputItem> items, out BatchStop? stop)
    {
        stop = null;
        try
        {
            var found = new EarlierRecords();
            foreach (var item in items)
            {
                var last = journal.LastState(item);
                if (last == JournalState.Writing || last == JournalState.WriteUnconfirmed) (item.CheckedByHand ? found.HandStuck : found.Writes).Add(item.VisitKey);
                if (last == JournalState.SkippedByHand) found.ByHand.Add(item.VisitKey);
            }
            return found;
        }
        catch (RecordSetAsideException e)
        {
            stop = new BatchStop(e.Code, RecordSetAside);
        }
        catch (HelperException e)
        {
            stop = new BatchStop(e.Code, null);
        }
        catch (Exception e) when (e is not OutOfMemoryException)
        {
            stop = new BatchStop(InputErrors.Stopped, Unexpected);
        }
        return null;
    }

    private BatchStop? CheckListPeriod(IReadOnlyList<InputItem> items, string? code, bool remote)
    {
        try
        {
            var filter = ui.ReadListFilter();
            // 날짜가 묶음 기간과 다르면(폰 묶음은 다 담지 않을 때만) 사람 대신 한 번 맞추고 다시 읽는다(input-period REQ-19101, bit-open AC-19602.3). [확인] 뒤, 첫 사람 앞인 여기뿐이다
            string? unset = null;
            if (ChartRules.PeriodToSet(filter, items, holdingIsEnough: remote) is (string first, string last))
            {
                unset = ui.SetListPeriod(first, last, stopRequested);
                if (unset != null && stopRequested()) return new BatchStop(InputErrors.Stopped, null);
                filter = ui.ReadListFilter();
            }
            var problem = ChartRules.ListProblem(filter, items, code);
            if (unset != null) problem = (problem ?? "U차트 내원내역 날짜를 맞추다 멈췄습니다.") + "\n(저절로 맞추지 못했습니다: " + unset + ")";
            if (problem != null) return new BatchStop(InputErrors.Stopped, problem);

            // 내원내역 기간의 줄 수를 미리 안다(memo-input-speed AC-18301.1). 못 읽으면 모르는 것으로 두고 지금 방식으로 한다
            Pace = new InputPace(items.Count == 0 ? null : bit?.Days(filter.From ?? "", filter.To ?? ""), filter.From, filter.To);
            ui.UsePace(Pace);
            return null;
        }
        catch (Exception e) when (e is not OutOfMemoryException)
        {
            return new BatchStop(InputErrors.Stopped, Unexpected);
        }
    }

    /// <summary>특정내역 창이 이미 떠 있으면 그 창이 앞 환자의 것일 수 있다: 아무도 열지 않고 멈춘다(dx-input AC-18507.4).</summary>
    private BatchStop? CheckNoteWindow(IReadOnlyList<InputItem> items)
    {
        if (extras == null || !items.Any(item => item.HasExtras)) return null;
        try
        {
            var blocked = extras.BlockedAtStart();
            return blocked == null ? null : new BatchStop(InputErrors.Stopped, blocked);
        }
        catch (Exception e) when (e is not OutOfMemoryException)
        {
            return new BatchStop(InputErrors.Stopped, Unexpected);
        }
    }

    /// <summary>
    /// 메모가 완료로 끝난 사람(또는 extraOnly로 환자를 확인한 사람)에게 특정내역 · 상병을 넣고 그 줄을 결과에 더한다(dx-input REQ-18506).
    /// 메모 결과는 바꾸지 않는다. extraOnly 사람의 결과만 여기서 정한다: 넣었거나 이미 있으면 완료, 멈췄으면 확인 필요, 모두 못 넣었으면 건너뜀(AC-18509.1).
    /// </summary>
    private InputResult RunExtras(InputItem item, InputResult result, Person person, ref BatchStop? stop)
    {
        if (result.Result != InputResults.Done || stop != null) return result.WithExtras(ExtrasRunner.AllSkipped(item, item.ExtraOnly ? result.Reason : ExtrasRunner.MemoFirst));

        ExtrasOutcome outcome;
        try
        {
            if (extras == null)
            {
                outcome = new ExtrasOutcome(ExtrasRunner.AllSkipped(item, ExtrasRunner.Unreadable), null);
            }
            else
            {
                LocateOrStop();
                // 이미 조회 모드로 열려 있던 진료는 안내창이 없다: 이번에 메모를 쓰지 않았으면 칸이 입력을 받는지로 본다(AC-18506.6)
                var viewMode = person.ViewMode || (!person.WriteStarted && !ui.IsMemoEditable());
                outcome = extras.Run(item, viewMode, () => CheckTarget(item), stopRequested, (code, text) => journal.SaveNoteOriginal(item, code, text));
            }
        }
        catch (BatchStopException e)
        {
            stop = e.Stop;
            outcome = new ExtrasOutcome(ExtrasRunner.AllSkipped(item, ExtrasRunner.StoppedBefore), null);
        }
        catch (Exception e) when (e is not OutOfMemoryException)
        {
            // 어디까지 넣었는지 모른다
            outcome = new ExtrasOutcome(ExtrasRunner.AllSkipped(item, Unexpected).Select(line => new ExtraResult(line.Kind, line.Code, ExtraStates.Check, Unexpected)).ToList(), Unexpected);
        }
        if (outcome.Stop != null) stop = new BatchStop(InputErrors.Stopped, outcome.Stop);
        if (!item.ExtraOnly) return result.WithExtras(outcome.Results);

        var check = outcome.Results.FirstOrDefault(line => line.State == ExtraStates.Check);
        if (check != null) return new InputResult(item.VisitKey, InputResults.Check, check.Reason ?? Unexpected, null, outcome.Results);
        if (outcome.Results.Any(line => line.State != ExtraStates.Skip)) return new InputResult(item.VisitKey, InputResults.Done, ExtrasWritten, null, outcome.Results);
        person.Review = true;
        return new InputResult(item.VisitKey, InputResults.Skipped, outcome.Results[0].Reason ?? Unexpected, null, outcome.Results);
    }

    private InputResult RunGuarded(InputItem item, Person person, ref BatchStop? stop)
    {
        try
        {
            return RunPerson(item, person);
        }
        catch (BatchStopException e)
        {
            stop = e.Stop;
            if (e.Result != null) return e.Result;
        }
        catch (HelperException e)
        {
            // 입력 기록을 남기지 못함(E-STORE-FAILED)
            stop = new BatchStop(e.Code, null);
        }
        catch (Exception e) when (e is not OutOfMemoryException)
        {
            stop = new BatchStop(InputErrors.Stopped, Unexpected);
        }
        if (person.Unconfirmed) return new InputResult(item.VisitKey, InputResults.Check, WriteUnknown);
        return new InputResult(item.VisitKey, InputResults.Check, stop!.Reason == null ? NotDone : NotDone + " · " + stop.Reason);
    }

    private void MarkFinal(InputItem item, InputResult result, Person person, ref BatchStop? stop)
    {
        // 특정내역 · 상병만 넣은 사람은 메모 입력 기록을 바꾸지 않는다(dx-input AC-18509.2)
        if (item.ExtraOnly) return;
        try
        {
            journal.Mark(item, FinalState(result, person));
        }
        catch (HelperException e)
        {
            stop = stop ?? new BatchStop(e.Code, null);
        }
        catch (Exception ex) when (ex is not OutOfMemoryException)
        {
            stop = stop ?? new BatchStop(InputErrors.Stopped, Unexpected);
        }
    }

    /// <summary>
    /// 사람 하나의 마지막 기록. 직접 확인으로 왔거나 직접 확인 기록이 남은 사람은 어떤 까닭이든 완료가 아니면 SkippedByHand다(결과 글은 그대로): Skipped·Check로 두면 다음 묶음의 묻지 않기가
    /// 직원이 다루던 칸을 승인 없이 바꾼다. 쓰기를 시작해 칸에 글이 남았을 수 있을 때만 WriteUnconfirmed다(AC-035.5·AC-037.6).
    /// </summary>
    private static JournalState FinalState(InputResult result, Person person)
    {
        if (result.Result == InputResults.Done) return JournalState.Done;
        if (person.ByHand) return person.WriteStarted && !person.NothingLeft ? JournalState.WriteUnconfirmed : JournalState.SkippedByHand;
        if (result.Result == InputResults.Skipped) return JournalState.Skipped;
        return person.Unconfirmed ? JournalState.WriteUnconfirmed : JournalState.Check;
    }

    private InputResult RunPerson(InputItem item, Person person)
    {
        var fingerprint = ui.CheckFingerprint();
        if (!fingerprint.Ok) throw Stop(InputErrors.UiChanged, null, fingerprint.Problems);

        // 확인 창이 떠 있는 동안 같은 날 접수가 늘었으면 어느 내원이 열릴지 모른다: 미리 뺄 때(InputBatch)와 같은 글로 건너뛴다(memo-input-speed AC-18302.4).
        // 열지 않을 사람 때문에 처방 창을 누르지 않게 그 앞에서 본다
        if (Pace.VisitsOn(item.Chart, item.Date) > 1) return SkipUnlessEarlierWrite(item, InputBatch.TwoVisits, person);

        var presses = 0;
        while (PressUnsavedRx(person, ref presses))
        {
            // 또 떠 있으면 이 자리에서 다시 누른다. 넷째로 보이면 PressUnsavedRx가 멈춘다
        }

        var opened = ui.OpenPatient(item.Chart, item.Name, item.Date, !person.NoRxPress);
        switch (opened.Kind)
        {
            case ChartOpenKind.UnsavedRx:
                throw Stop(InputErrors.UnsavedRx, null);
            case ChartOpenKind.UiChanged:
                throw Stop(InputErrors.UiChanged, opened.Message, opened.Fields);
            case ChartOpenKind.Failed:
                if (ChartRules.IsFatalOpenMessage(opened.Message)) throw Stop(InputErrors.Stopped, opened.Message);
                return SkipUnlessEarlierWrite(item, opened.Message, person);
        }
        Pace.CountPerson();
        person.ViewMode = opened.ViewMode;

        LocateOrStop();

        var failure = CheckTarget(item);
        if (failure != null) return SkipUnlessEarlierWrite(item, failure, person);

        // 바로 앞에서 비트 메모 다시 읽기: 같으면 완료, 비었으면 입력, 다르면 design.md 19-6 표대로(AC-017.3·AC-037.1·AC-037.6)
        var existing = ui.ReadMemo();
        var stored = bit?.Stored(item);
        // 넣는 동안 같은 날 접수가 늘었으면 새 접수가 열렸을 수 있다: 차트번호 · 이름 · 날짜가 같아 화면으로는 가리지 못한다(memo-input-speed AC-18302.4)
        if (stored != null && stored.SameDayVisits > 1) return SkipUnlessEarlierWrite(item, InputBatch.TwoVisits, person);
        if (stored != null && existing != null && !MemoCompare.Matches(existing, stored.Text))
        {
            // 아직 앞 진료의 메모이거나 덜 뜬 빈칸일 수 있다. 기다리는 동안 화면이 바뀌었을 수 있어 환자를 다시 확인한 뒤 읽는다(AC-18306.5)
            ui.WaitMemo(text => MemoCompare.Matches(text, stored.Text));
            LocateOrStop();
            failure = CheckTarget(item);
            if (failure != null) return SkipUnlessEarlierWrite(item, failure, person);
            existing = ui.ReadMemo();
            // 비트에는 메모가 있는데 칸은 비었다: 넣으면 있던 메모를 덮는다
            if (!item.ExtraOnly && matcher.Compare(item.Memo, existing) == MemoMatch.Absent && matcher.Compare(item.Memo, stored.Text) != MemoMatch.Absent)
            {
                person.Review = true;
                return SkipUnlessEarlierWrite(item, ChangedBefore, person);
            }
        }
        if (item.ExtraOnly)
        {
            if (existing == null) throw Stop(InputErrors.Stopped, MemoUnreadable);
            // 칸이 저장된 메모와 다르면 덜 뜬 화면이거나 저장하지 않은 글이다: [저장]을 누르면 그 글까지 들어간다
            if (stored != null && MemoCompare.Matches(existing, stored.Text)) return new InputResult(item.VisitKey, InputResults.Done, ExtrasWritten);
            person.Review = true;
            return Skip(item, stored == null ? ExtrasRunner.Unreadable : MemoUnsaved);
        }
        var match = matcher.Compare(item.Memo, existing);
        if (person.EarlierWrite)
        {
            // 비교기는 정확히 같을 때만 같음이다(AC-6611.3). 붙이다 멈춘 사람은 칸 글이 '마지막 원본 + 줄바꿈 + 우리 메모'일 때만 되살린다(자기 입력 기록의 앞 글, AC-6611.2)
            if (match == MemoMatch.Same || (match == MemoMatch.Different && IsOwnAppend(item, existing))) return FinishEarlierWrite(item, existing ?? throw Stop(InputErrors.Stopped, MemoUnreadable));
            if (match == MemoMatch.Different) throw StopAfterWrite(item, CheckMemoBox);
        }
        switch (match)
        {
            case MemoMatch.Same:
                return new InputResult(item.VisitKey, InputResults.Done, AlreadyInput);
            case MemoMatch.Different:
                if (existing == null) throw Stop(InputErrors.Stopped, MemoUnreadable);
                var refused = WhyNotReplace(item, existing, stored?.Text, person);
                if (refused != null)
                {
                    person.Review = true;
                    return Skip(item, refused);
                }
                if (item.Appends != null) person.Appending = true;
                else person.Replacing = true;
                break;
            case MemoMatch.Absent:
                // 붙일 앞 글이 그새 지워졌다: 화면에서 본 글과 다르니 우리 메모만 넣지 않고 '바뀜'이다(AC-6611.2). 직접 확인으로 온 사람은 붙이지 않으므로 지금처럼 쓴다
                if (item.Appends != null && !person.CheckedByHand)
                {
                    person.Review = true;
                    return SkipUnlessEarlierWrite(item, ChangedBefore, person);
                }
                break;
            default:
                throw Stop(InputErrors.Stopped, MemoUnreadable);
        }
        if (existing == null) throw Stop(InputErrors.Stopped, MemoUnreadable);

        // 칸에 넣을 글: 붙이는 사람은 칸에서 막 읽은 앞 글 뒤에 줄바꿈 + 우리 메모(AC-6611.2). 비트에 들어가는 윈도우 줄바꿈 모양으로 바이트를 센다(AC-6611.4)
        var text = ChartRules.ToWin(person.Appending ? MemoCompare.Join(existing, item.Memo) : item.Memo);
        if (person.Appending && BitBytes.Of(text) > BitBytes.MaxMemo)
        {
            person.Review = true;
            return SkipUnlessEarlierWrite(item, TooLong, person);
        }

        return WriteMemo(item, existing, text, person);
    }

    /// <summary>
    /// 칸에 다른 메모가 있을 때 바꾸거나 붙이지 않는 까닭(design.md 19-6 표). 바꾸거나 붙여도 되면 null이다. 차례가 곧 우선순위다: 직접 확인으로 온 사람은 replaces·appends가 함께 와도 손대지 않고(AC-035.5),
    /// 승인이 있으면 칸 글이 그 글일 때만 바꾸며(AC-037.1·AC-037.2), [뒤에 붙이기]를 고른 사람은 칸 글이 그때 본 글일 때만 붙이고(AC-6611.2, 묻지 않기와 상관없다),
    /// 둘 다 없으면 묶음 시작 때 묻지 않기가 켜져 있고 직접 확인 기록이 없을 때만 바꾼다(AC-037.6). 묻지 않기는 붙이지 않는다.
    /// 칸에 그 글이 보여도 비트에 저장된 글(stored)이 그새 달라졌으면 바꾸지 않는다: 다른 PC가 적은 글을 덮는다(phone-memo AC-19110.4). 저장된 글을 읽지 못하면(null) 칸 글만 본다.
    /// </summary>
    private static string? WhyNotReplace(InputItem item, string existing, string? stored, Person person)
    {
        if (person.CheckedByHand) return AlreadyOther;
        var seen = item.Replaces ?? item.Appends;
        if (seen != null) return MemoApproval.Matches(existing, seen) && (stored == null || MemoApproval.Matches(stored, seen)) ? null : ChangedBefore;
        return person.NoAsk && !person.HandRecord ? null : AlreadyOther;
    }

    /// <summary>
    /// 쓰기부터 저장 뒤 다시 읽기까지. existing은 쓰기 바로 앞에 칸에 있어야 할 글이다(빈칸, 또는 바꾸거나 붙이는 사람이면 원래 메모). text는 칸에 넣을 윈도우 줄바꿈 글이다(붙이는 사람은 합친 글).
    /// 바꾸거나 붙이는 사람은 원래 메모를 먼저 달 파일에 남긴다(AC-037.1·AC-6611.2): 못 남기면 번호 있는 예외로 멈추고 writing도 쓰기도 없다. 저장 뒤 다시 읽기도 text와 견준다.
    /// writing을 남긴 뒤로는 멈춤 신호를 보지 않는다: 시작한 사람은 끝까지 한다(AC-017.9).
    /// 쓰기 바로 앞에 저장 안 한 처방 창을 눌렀으면 칸을 다시 찾아 아래 확인을 처음부터 다시 한다(AC-017.12): 옛 환자로 확인을 통과한 뒤 화면이 바뀌면 메모가 다른 환자에게 간다.
    /// </summary>
    private InputResult WriteMemo(InputItem item, string existing, string text, Person person)
    {
        var presses = 0;
        for (;;)
        {
            if (!ui.IsMemoEditable())
            {
                if (!person.ViewMode) return SkipUnlessEarlierWrite(item, NotEditable, person);
                if (person.EarlierWrite) throw StopAfterWrite(item, WriteUnknown);
                return new InputResult(item.VisitKey, InputResults.Check, NotAccepted);
            }

            var failure = CheckTarget(item);
            if (failure != null) return SkipUnlessEarlierWrite(item, failure + " (입력 직전 화면이 바뀜)", person);

            var current = ui.ReadMemo();
            if (current == null) throw Stop(InputErrors.Stopped, MemoUnreadable);
            if (!MemoApproval.Matches(current, existing))
            {
                person.Review = true;
                return SkipUnlessEarlierWrite(item, ChangedBefore, person);
            }
            if (!PressUnsavedRx(person, ref presses)) break;
            LocateOrStop();
        }
        if (stopRequested()) throw Stop(InputErrors.Stopped, null);

        if (person.Replacing || person.Appending) journal.SaveOriginal(item, existing);
        journal.Mark(item, JournalState.Writing);
        person.WriteStarted = true;

        switch (MemoWriter.Write(ui, text, existing, () => CheckTarget(item) == null))
        {
            case MemoWrite.NotWritten:
                if (person.EarlierWrite) throw StopAfterWrite(item, WriteUnknown);
                person.NothingLeft = true;
                // 칸을 못 읽어 막힌 것이면 '바뀜'으로 보고 다음 사람을 열지 않는다(AC-037.2·AC-037.6)
                if (ui.ReadMemo() == null) throw Stop(InputErrors.Stopped, MemoUnreadable);
                return Skip(item, NothingEntered);
            case MemoWrite.WrittenDifferent:
                // 다시 읽어 쓰기 전과 같으면 칸에 우리 글이 남지 않았다. 못 읽으면 같음으로 치지 않는다(AC-035.5·AC-036.5)
                if ((person.ByHand || person.ViewMode) && MemoApproval.Matches(ui.ReadMemo(), existing)) person.NothingLeft = true;
                // 조회 모드로 열려 아무것도 쓰이지 않았으면 그 사람만 확인 필요다. 쓰다 멈춘 사람은 전에 남은 글을 모르니 멈춘다(AC-036.5)
                if (person.ViewMode && person.NothingLeft && !person.EarlierWrite) return new InputResult(item.VisitKey, InputResults.Check, NotAccepted);
                throw StopAfterWrite(item, WriteNotConfirmed);
        }

        var saved = SaveAndConfirm(item, text);
        if (person.Replacing) return new InputResult(item.VisitKey, InputResults.Done, ReplacedOther, existing);
        // 앞 글은 칸에 그대로 남았다: previousMemo(덮어쓴 메모)를 싣지 않는다
        return person.Appending ? new InputResult(item.VisitKey, InputResults.Done, Appended) : saved;
    }

    /// <summary>칸 글이 이 진료의 마지막 원본(입력 기록이 남긴 쓰기 전 글)으로 붙인 글인가(AC-6611.2). 원본이 없거나 칸을 못 읽었으면 아니다.</summary>
    private bool IsOwnAppend(InputItem item, string? existing)
    {
        var original = journal.LastOriginal(item);
        return original != null && MemoCompare.Matches(existing, MemoCompare.Join(original, item.Memo));
    }

    /// <summary>
    /// 전에 쓰다 멈췄고 칸 글이 우리 글과 같다: 저장됐는지 모르니 '이미 입력됨'으로 끝내지 않고 저장을 눌러 다시 읽는다. 다시 쓰지는 않는다.
    /// 기록은 이미 쓰다 멈춤이라 도중에 끝나도 다음 실행이 다시 여기로 온다. 시작한 사람은 끝까지 하므로 멈춤 신호를 보지 않는다(AC-017.9).
    /// 칸이 편집 불가면 저장을 눌러도 저장됐다고 볼 수 없어 누르지 않고 멈춘다(AC-036.5). 조회 모드 표시를 함께 보지 않는다:
    /// 조회 모드로 멈춘 뒤 다시 실행하면 내원이 이미 열려 있어 안내창이 없고 표시도 없다.
    /// 바꾸다 멈춘 사람이면 남겨 둔 원래 메모를 결과에 준다(AC-037.1). 저장을 누르기 전에 읽는다: 못 읽으면 기록이 쓰다 멈춤 그대로 남는다.
    /// 붙이다 멈춘 사람(AC-6611.2)은 칸 글이 '마지막 원본 + 줄바꿈 + 우리 메모'일 때만 그 글로 저장을 확인한다(붙임, previousMemo 없음).
    /// 칸 끝이 우리 메모여도 앞 글이 마지막 원본이 아니면 우리가 쓴 글인지 모르니 저장을 누르지 않고 멈춘다(칸 글이 다를 때와 같다).
    /// </summary>
    private InputResult FinishEarlierWrite(InputItem item, string existing)
    {
        if (!ui.IsMemoEditable()) throw StopAfterWrite(item, WriteUnknown);
        if (ui.HasUnsavedRxDialog()) throw Stop(InputErrors.UnsavedRx, null);
        var original = journal.LastOriginal(item);
        if (MemoCompare.Matches(existing, item.Memo))
        {
            var saved = SaveAndConfirm(item, ChartRules.ToWin(item.Memo));
            return original == null ? saved : new InputResult(item.VisitKey, InputResults.Done, ReplacedOther, original);
        }
        if (original == null || !MemoCompare.Matches(existing, MemoCompare.Join(original, item.Memo))) throw StopAfterWrite(item, CheckMemoBox);
        SaveAndConfirm(item, ChartRules.ToWin(MemoCompare.Join(original, item.Memo)));
        return new InputResult(item.VisitKey, InputResults.Done, Appended);
    }

    private InputResult SaveAndConfirm(InputItem item, string text)
    {
        if (CheckTarget(item) != null) throw StopAfterWrite(item, ChangedAfter);

        // 비트 DB와 화면 칸이 모두 넣은 글과 같으면 0.7초를 다 쉬지 않는다(memo-input-speed AC-18304.1). 칸을 못 읽으면(비트가 아직 바쁨) 저장된 것으로 보지 않는다
        var seen = false;
        bool Saved() => seen = bit != null && bit.Saved(item, text) && ChartRules.Same(ui.ReadMemo(), text);
        if (!ui.ClickSave(Saved)) throw StopAfterWrite(item, SaveNotPressed);
        if (seen) Pace.CountSaved();
        if (!ChartRules.Same(ui.ReadMemo(), text) && !(seen && SameAfterRest(text))) throw StopAfterWrite(item, SaveDiffers);
        return new InputResult(item.VisitKey, InputResults.Done, Written);
    }

    /// <summary>일찍 넘어갔는데 칸 글이 다르거나 못 읽었다: 비트가 화면을 다시 그리는 중일 수 있어 0.7초를 채우고 한 번 더 읽는다(AC-18304.4).</summary>
    private bool SameAfterRest(string text)
    {
        ui.RestAfterSave();
        return ChartRules.Same(ui.ReadMemo(), text);
    }

    /// <summary>
    /// 저장 안 한 처방 창이 떠 있으면 [확인]을 눌렀다고 true, 창이 없으면 false(AC-017.12). 누른 뒤의 기다림은 UChartAutomation에 있다: 여기에는 시계가 없다.
    /// 쓰다 멈춘 사람(직접 확인·풀어 준 사람 포함)과 같은 묶음의 그 뒷사람은 누르지 않고 멈춘다: 넘어가면 칸에 남은 저장 안 된 글이 다른 환자에게 가거나 사라질 수 있다. [멈추기]를 먼저 본다: 직원이 멈춘 뒤에 쓰던 처방이 넘어가지 않게 한다.
    /// presses는 자리마다 새로 센다. 넷째로 보이거나 [확인] 단추가 없으면 멈춘다.
    /// </summary>
    private bool PressUnsavedRx(Person person, ref int presses)
    {
        if (!ui.HasUnsavedRxDialog()) return false;
        if (person.NoRxPress) throw Stop(InputErrors.UnsavedRx, null);
        if (stopRequested()) throw Stop(InputErrors.Stopped, null);
        if (presses >= OpenWaiter.MaxUnsavedRxPresses || !ui.PressUnsavedRxOk()) throw Stop(InputErrors.UnsavedRx, null);
        presses++;
        return true;
    }

    private void LocateOrStop()
    {
        var located = ui.Locate();
        if (located.Ok) return;
        throw located.Fields.Count > 0
            ? Stop(InputErrors.UiChanged, located.Error, located.Fields)
            : Stop(InputErrors.Stopped, located.Error);
    }

    private string? CheckTarget(InputItem item) => ChartRules.CheckFailure(ui.ReadTarget(), item.Chart, item.Name, item.Date);

    private static InputResult Skip(InputItem item, string reason) => new InputResult(item.VisitKey, InputResults.Skipped, reason);

    /// <summary>전에 쓰다 멈춘 사람은 건너뛰지 않는다: 칸을 확인하지 못한 채 다음 사람을 열면 안 되고, 건너뜀으로 적으면 쓰다 멈춘 기록을 잃는다.</summary>
    private static InputResult SkipUnlessEarlierWrite(InputItem item, string reason, Person person)
    {
        if (person.EarlierWrite) throw Stop(InputErrors.Stopped, reason);
        return Skip(item, reason);
    }

    private static BatchStopException Stop(string code, string? reason, IReadOnlyList<string>? fields = null) =>
        new BatchStopException(new BatchStop(code, reason, fields));

    /// <summary>
    /// 쓴 뒤 저장을 확인하지 못함: 우리 글이 저장 안 된 채 칸에 남았을 수 있다. 여기서 목록을 눌러 넘어가면 비트가 그 글을 저장할 때 다른 환자에게 들어갈 수 있고,
    /// 화면을 확인하라는 안내도 따를 수 없다. 그 사람은 원본 문구 그대로 확인 필요로 두고 묶음을 멈춘다.
    /// </summary>
    private static BatchStopException StopAfterWrite(InputItem item, string reason) =>
        new BatchStopException(new BatchStop(InputErrors.Stopped, reason), new InputResult(item.VisitKey, InputResults.Check, reason));

    /// <summary>묶음 앞에 읽은 입력 기록: 쓰다 멈춘 진료(직접 확인으로 온 사람은 빼고), 직접 확인으로 온 쓰다 멈춘 진료(풀 사람 포함), 마지막이 SkippedByHand인 진료.</summary>
    private sealed class EarlierRecords
    {
        public HashSet<string> Writes { get; } = new HashSet<string>(StringComparer.Ordinal);
        public HashSet<string> HandStuck { get; } = new HashSet<string>(StringComparer.Ordinal);
        public HashSet<string> ByHand { get; } = new HashSet<string>(StringComparer.Ordinal);
    }

    private sealed class Person
    {
        /// <summary>입력 기록: 전 실행에서 쓰기를 시작했고 저장을 확인하지 못했다.</summary>
        public bool EarlierWrite;

        /// <summary>직접 확인으로 왔지만 입력 기록의 마지막이 Writing·WriteUnconfirmed다. AC-035.5대로 쓰다 멈춘 사람으로 보지 않되 저장 안 한 처방 창은 누르지 않는다(AC-017.12).</summary>
        public bool HandStuck;

        /// <summary>같은 묶음의 앞사람이 쓰다 멈춘 사람이었다(풀어 준 사람 포함): 칸에 저장 안 된 글이 남았을 수 있다(AC-017.12).</summary>
        public bool AfterStuck;

        /// <summary>저장 안 한 처방 창을 누르지 않고 멈추는 차례다(AC-017.12).</summary>
        public bool NoRxPress => EarlierWrite || HandStuck || AfterStuck;

        /// <summary>입력 기록의 마지막이 SkippedByHand다: 사람이 새로 승인했을 때만 바꾼다(AC-037.6).</summary>
        public bool HandRecord;

        /// <summary>묶음을 시작할 때 묻지 않기가 켜져 있었다.</summary>
        public bool NoAsk;

        /// <summary>칸의 다른 메모를 바꾸는 중이다: 원래 메모를 먼저 남기고 결과에 준다(AC-037.1).</summary>
        public bool Replacing;

        /// <summary>칸의 다른 메모 뒤에 붙이는 중이다: 원래 메모를 먼저 남기고(되살리기용) 결과에는 주지 않는다(AC-6611.2).</summary>
        public bool Appending;

        /// <summary>이번 실행에서 writing을 남겼다.</summary>
        public bool WriteStarted;

        /// <summary>직원이 비트에서 칸을 손으로 확인하고 보냈다(AC-035.5).</summary>
        public bool CheckedByHand;

        /// <summary>writing을 남겼지만 칸에 글이 남지 않았다: 쓰기 앞 확인에서 막혔거나, 쓴 뒤 다시 읽어 쓰기 전과 같다.</summary>
        public bool NothingLeft;

        /// <summary>원본 res.review: 기존 메모 때문에 건너뜀. 이것만으로 3번 실패 멈춤을 일으키지 않는다.</summary>
        public bool Review;

        /// <summary>이 사람을 여는 동안 조회 모드 안내창을 눌렀다(AC-036.4·AC-036.5).</summary>
        public bool ViewMode;

        /// <summary>직원이 손으로 다루던 칸의 사람: 이번에 직접 확인으로 왔거나 그 기록이 남았다.</summary>
        public bool ByHand => CheckedByHand || HandRecord;

        /// <summary>확인 필요로 끝나면 우리 글이 칸에 남았을 수 있는 사람.</summary>
        public bool Unconfirmed => EarlierWrite || (WriteStarted && !NothingLeft);
    }

    private sealed class BatchStop
    {
        public BatchStop(string code, string? reason, IReadOnlyList<string>? fields = null)
        {
            Code = code;
            Reason = reason;
            Fields = fields;
        }

        public string Code { get; }
        public string? Reason { get; }
        public IReadOnlyList<string>? Fields { get; }
    }

    private sealed class BatchStopException : Exception
    {
        public BatchStopException(BatchStop stop, InputResult? result = null) : base(stop.Code)
        {
            Stop = stop;
            Result = result;
        }

        public BatchStop Stop { get; }

        /// <summary>지금 사람의 결과가 이미 정해졌으면 그 결과. 없으면 RunGuarded가 정한다.</summary>
        public InputResult? Result { get; }
    }
}
