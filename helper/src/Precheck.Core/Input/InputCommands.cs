using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text.Json;
using Precheck.Core.Bit;
using Precheck.Core.Phone;
using Precheck.Core.Protocol;
using Precheck.Core.Registration;

namespace Precheck.Core.Input;

/// <summary>bit.input이 쓰는 부품 한 벌. 도우미는 Precheck.Windows의 것을, 시험은 가짜를 넣는다.</summary>
public sealed class InputServices
{
    public InputServices(
        BitServices bit,
        HostSignal signal,
        Func<string, IChartUi> openUi,
        IInputConfirm confirm,
        Func<int, IProgressWindow> openProgress,
        Func<HospitalRegistration, IBatchJournal> openJournal,
        IMemoMatcher matcher,
        Func<IDisposable?>? tryLock = null,
        Action<string?, string?>? log = null,
        NoAskSwitch? noAsk = null,
        Action<string, IReadOnlyDictionary<string, long>>? logCounts = null,
        RemoteApprovals? phone = null,
        Func<int, IProgressWindow>? openPhoneProgress = null,
        Func<int?>? idleSeconds = null,
        Func<bool>? stopAsked = null)
    {
        Bit = bit ?? throw new ArgumentNullException(nameof(bit));
        Signal = signal ?? throw new ArgumentNullException(nameof(signal));
        OpenUi = openUi ?? throw new ArgumentNullException(nameof(openUi));
        Confirm = confirm ?? throw new ArgumentNullException(nameof(confirm));
        OpenProgress = openProgress ?? throw new ArgumentNullException(nameof(openProgress));
        OpenJournal = openJournal ?? throw new ArgumentNullException(nameof(openJournal));
        Matcher = matcher ?? throw new ArgumentNullException(nameof(matcher));
        TryLock = tryLock ?? (() => WorkLock.TryAcquire(WorkLock.InputWait));
        Log = log;
        NoAsk = noAsk ?? new NoAskSwitch();
        LogCounts = logCounts;
        Phone = phone;
        OpenPhoneProgress = openPhoneProgress ?? openProgress;
        IdleSeconds = idleSeconds ?? (() => null);
        StopAsked = stopAsked ?? (() => false);
    }

    public BitServices Bit { get; }
    public HostSignal Signal { get; }

    /// <summary>등록한 설치 위치로 비트 화면을 잡는다.</summary>
    public Func<string, IChartUi> OpenUi { get; }

    public IInputConfirm Confirm { get; }

    /// <summary>진행 창을 띄운다(인자: 전체 수). [확인] 뒤, 또는 비트를 켜거나 [외래환자]를 누르기 바로 앞에 부른다(bit-open AC-19601.5).</summary>
    public Func<int, IProgressWindow> OpenProgress { get; }

    public Func<HospitalRegistration, IBatchJournal> OpenJournal { get; }
    public IMemoMatcher Matcher { get; }

    /// <summary>작업 잠금. 못 잡으면 null.</summary>
    public Func<IDisposable?> TryLock { get; }

    public Action<string?, string?>? Log { get; }

    /// <summary>묶음에서 잰 숫자를 남긴다(memo-input-speed AC-18305.1). 숫자만 받는다.</summary>
    public Action<string, IReadOnlyDictionary<string, long>>? LogCounts { get; }

    /// <summary>이 도우미 프로세스의 묻지 않기(AC-037.4). Program.cs가 처리기를 한 번 붙이므로 프로세스마다 하나다.</summary>
    public NoAskSwitch NoAsk { get; }

    /// <summary>폰 묶음(remote) 승인 검사(spec phone-memo REQ-19110). 프로세스마다 하나다. 없으면 폰 묶음은 E-PHONE-NOT-PAIRED.</summary>
    public RemoteApprovals? Phone { get; }

    /// <summary>폰 묶음 진행 창(인자: 폰 묶음 전체 수 of, AC-19110.6). 숫자는 from + 이 묶음에서 한 수로 간다. 없으면 보통 진행 창.</summary>
    public Func<int, IProgressWindow> OpenPhoneProgress { get; }

    /// <summary>그 PC의 마우스 · 키보드를 쓰지 않은 초(bit.listPeriod idle, spec phone-memo AC-19105.3). 모르면 null.</summary>
    public Func<int?> IdleSeconds { get; }

    /// <summary>늘 연결 카드의 [멈추기]를 눌렀나(spec phone-always AC-19704.2). 진행 창의 [멈추기]와 같다: 지금 사람까지.</summary>
    public Func<bool> StopAsked { get; }
}

/// <summary>
/// bit.input 처리기: 묶음 검사(받은 그대로) → 잠금 → 등록 확인·내원 수 → 입력 기록 열기 → 달 파일 검사·쓰다 멈춘 사람 검사 → 빼기(InputBatch)
/// → InputRunner(비트와 내원내역 열기 → 지문 → PC 확인 창 → [확인] 뒤 차례는 InputRunner.RunConfirmed) → 결과 기록 → 조각으로 답. 남는 사람도 풀 사람도 없으면 창 없이 finished다(AC-035.8).
/// 묻지 않기(AC-037.4)는 services.NoAsk에 있고 웹 메시지에서 읽지 않는다. 끝 JSON에 상태를 싣는다.
/// 진행은 progress 숫자만. 결과는 끝에 JSON 하나를 조각으로(AC-017.6). 보낼 곳이 닫혔으면 보내기 실패는 무시하고 멈춤으로 다룬다(AC-017.9).
/// 칸 ID 목록은 error 봉투에 실을 수 없어(번호만, AC-001.6) E-BIT-UI-CHANGED도 stopped 조각으로 답한다.
/// 폰 묶음(remote, spec phone-memo REQ-19110)은 승인 검사 → 내원 확인(RemoteVisits: 승인한 내원번호가 그 차트 · 날짜의 내원인 사람만 연다) 뒤에 돌고,
/// 남은 사람이 있는 묶음의 마지막 사람 때 누른 [멈추기]도 멈춤으로 답하며, 묶음이 멈추거나 · 실패하거나 · 마지막 묶음이면 그 승인을 닫는다.
/// </summary>
public static class InputCommands
{
    public const string Name = "bit.input";

    /// <summary>비트 내원내역 창의 조회 기간만 읽는다(spec phone-memo AC-19105.3). bit.input과 같은 부품(잠금 · 등록 확인 · 비트 화면)을 쓴다.</summary>
    public const string ListPeriodName = "bit.listPeriod";

    public static void Register(Dispatcher dispatcher, InputServices services)
    {
        if (dispatcher == null) throw new ArgumentNullException(nameof(dispatcher));
        if (services == null) throw new ArgumentNullException(nameof(services));
        dispatcher.Register(Name, (request, sink) => Handle(request, sink, services));
        dispatcher.Register(ListPeriodName, (request, sink) => sink.Send(Envelope.Result(request.Id, ListPeriod(services))));
    }

    /// <summary>
    /// 잠금 → 등록 확인 → 비트 화면 → 내원내역 기간. 비트가 꺼져 있거나 창이 없거나 여럿이거나 날짜를 못 읽으면 from · to가 null이다(bit-open AC-19603.1).
    /// idle은 그 PC를 쓰지 않은 초다(폰 자동 승인이 비트를 쓰는 사람을 막지 않게, AC-19116.6). 비트를 켜거나 누르지 않고, 아무도 열지 않고, 칸에 쓰지 않는다(읽기만).
    /// </summary>
    private static object ListPeriod(InputServices services)
    {
        using var workLock = services.TryLock() ?? throw new HelperException(InputErrors.Busy);
        HospitalRegistration registration;
        using (var hospital = HospitalGate.Open(services.Bit))
        {
            registration = hospital.Registration;
        }
        using var ui = services.OpenUi(registration.InstallPath);
        var filter = ui.ReadListFilter();
        var ok = filter.Error == null && FieldSpec.TryParseDate(filter.From, out _) && FieldSpec.TryParseDate(filter.To, out _)
            && string.CompareOrdinal(filter.From, filter.To) <= 0;
        return new { from = ok ? filter.From : null, to = ok ? filter.To : null, idle = services.IdleSeconds() };
    }

    private static void Handle(Request request, IReplySink sink, InputServices services)
    {
        var items = ReadItems(request);
        var code = ReadCode(request);
        var remote = RemoteRequest.Read(request.Args, request.Id);

        // 받은 그대로 먼저 검사한다: 뺀 뒤에 하면 다 빠진 묶음을 틀린 묶음으로 본다(AC-035.8)
        BatchCheck.Validate(items);
        BatchCheck.ValidateCode(code);
        // 폰 묶음은 PC에서만 정하는 칸(checkedByHand)을 받지 않는다(spec phone-memo AC-19110.3)
        if (remote != null) RemoteApprovals.CheckItems(remote, items);

        // 다른 프로세스가 쥐고 있으면 확인 창도 비트도 건드리지 않는다(AC-017.10)
        using var workLock = services.TryLock() ?? throw new HelperException(InputErrors.Busy);

        // 승인 검사를 지난 폰 승인: 이 묶음이 멈추거나 · 실패하거나(예외 포함) · 마지막 묶음이면 닫는다. 같은 승인으로는 바로 다음 묶음만 받는다(AC-19110.2)
        RemoteApprovals? approved = null;
        var goesOn = false;
        InputOutcome outcome;
        try
        {
            // 입력하는 동안 DB 세션(되돌리는 트랜잭션)을 붙잡지 않는다
            HospitalRegistration registration;
            IReadOnlyDictionary<string, long> visits;
            var unmatched = new HashSet<string>(StringComparer.Ordinal);
            using (var hospital = HospitalGate.Open(services.Bit))
            {
                registration = hospital.Registration;
                // 폰 승인은 이 PC 등록 기관기호로 확인한다: 틀리면 내원 수도 읽지 않고 아무도 열지 않는다(AC-19110.1~.3)
                if (remote != null)
                {
                    var phone = services.Phone ?? throw new HelperException(PhoneErrors.NotPaired);
                    phone.Check(remote, registration.InstitutionCode, items);
                    approved = phone;
                }
                visits = InputBatch.ReadVisits(hospital.Db, items);
                // 폰 묶음은 승인한 내원번호가 그 차트 · 날짜의 내원일 때만 연다: 아니거나 확인할 수 없으면 열지 않고 확인 필요다(AC-19110.3)
                if (remote != null) unmatched = RemoteVisits.Unmatched(hospital.Db, registration.Scope, items);
            }

            var journal = services.OpenJournal(registration);
            var open = unmatched.Count == 0 ? items : items.Where(item => !unmatched.Contains(item.VisitKey)).ToList();
            var batch = InputBatch.Prepare(open, visits, journal, code);
            // 폰 묶음 뒤에 보낼 사람이 남았나(from + 이 묶음 사람 수 < of)
            var more = remote != null && remote.From + items.Count < remote.Of;
            // 확인 창이 꼭 필요한 묶음은 폰에서 넣지 않는다: 비트 화면도 진행 창도 열지 않는다(AC-19110.5)
            var stop = batch.Stop ?? (remote != null && batch.MustAsk ? NeedPc() : null);
            outcome = stop ?? RunPrepared(batch, registration, journal, request.Id, sink, services, remote, more);
            // 비트를 열지 못했으면 아무도 시작하지 않은 것이라 결과 줄이 하나도 없다(bit-open AC-19601.4)
            if (outcome.Code != InputErrors.Open) outcome = outcome.WithLines(RemoteVisits.Lines(items, unmatched)).TellExtras(items);

            if (outcome.Results.Count > 0)
            {
                try
                {
                    journal.SaveResults(outcome);
                }
                catch (HelperException e)
                {
                    outcome = outcome.WithCode(e.Code);
                }
            }
            goesOn = more && outcome.Status == InputStatus.Finished && outcome.Code == null;
        }
        finally
        {
            if (approved != null && !goesOn) approved.Close(remote!);
        }
        if (outcome.Code != null) services.Log?.Invoke(Name, outcome.Code);

        try
        {
            Chunker.Send(sink, request.Id, outcome.ToJson(services.NoAsk.IsOn));
        }
        catch (Exception e) when (IsClosedOutput(e) || e is ReplyGoneException)
        {
            // 보낼 곳이 닫혔다. 결과는 이미 작업 저장에 있다
        }
    }

    /// <summary>폰 묶음이 PC 확인이 필요해 멈춤(AC-19110.5): 아무도 열지 않아 결과 줄이 없다.</summary>
    internal static InputOutcome NeedPc() => new InputOutcome(InputStatus.Stopped, PhoneErrors.NeedPc, null, null, null);

    /// <param name="more">폰 묶음이고 이 묶음 뒤에 보낼 사람이 남았다.</param>
    private static InputOutcome RunPrepared(InputBatch batch, HospitalRegistration registration, IInputJournal journal, string requestId, IReplySink sink, InputServices services, RemoteRequest? remote, bool more)
    {
        if (batch.Remaining.Count == 0 && batch.Released.Count == 0)
        {
            return batch.WithExcluded(new InputOutcome(InputStatus.Finished, null, null, null, null));
        }

        // 폰 묶음은 진행 창에 폰 글로 폰 묶음 전체 숫자(from + 한 수 / of)를 보인다. 웹에는 이 묶음 안 숫자 그대로 간다(AC-19110.6)
        using var reply = remote == null
            ? new ProgressReply(sink, requestId, services.OpenProgress)
            : new ProgressReply(sink, requestId, _ => services.OpenPhoneProgress(remote.Of), remote.From, remote.Of);
        using var ui = services.OpenUi(registration.InstallPath);
        bool StopPressed() => reply.StopPressed || services.StopAsked();
        var runner = new InputRunner(ui, services.Confirm, reply, journal, services.Matcher,
            () => services.Signal.StdinClosed || StopPressed() || reply.OutputClosed,
            new BitInputReads(services.Bit),
            ui is IHasChartExtras screen ? new ExtrasRunner(screen.Extras, new BitExtrasReads(services.Bit), new SystemWaitClock(), services.Bit.Today) : null,
            peerGone: () => services.Signal.IsGone);
        var outcome = runner.Run(batch, registration, services.NoAsk, remote: remote != null);
        if (runner.Pace.People > 0) services.LogCounts?.Invoke(Name, runner.Pace.Counts(reply.ElapsedMs));
        // 마지막 사람을 넣는 동안 누른 도우미 [멈추기]: 지금 사람까지 했고, 폰 묶음 뒤에 남은 사람이 있으면 멈춘 것으로 답해 다음 묶음이 가지 않게 한다(AC-19111.3)
        if (more && outcome.Status == InputStatus.Finished && StopPressed()) outcome = outcome.AsStopped(InputErrors.Stopped);
        return outcome;
    }

    private static List<InputItem> ReadItems(Request request)
    {
        if (request.Args.ValueKind != JsonValueKind.Object
            || !request.Args.TryGetProperty("items", out var array)
            || array.ValueKind != JsonValueKind.Array)
        {
            throw new ProtocolException(ErrorCodes.BadMessage, request.Id);
        }
        var items = new List<InputItem>(array.GetArrayLength());
        foreach (var element in array.EnumerateArray())
        {
            var checkedByHand = element.TryGetProperty("checkedByHand", out var hand) && hand.ValueKind == JsonValueKind.True;
            var replaces = element.TryGetProperty("replaces", out _) ? Text(element, "replaces", request) : null;
            // 뒤에 붙이기(AC-6611.2). replaces와 함께 오면 BatchCheck가 거절한다
            var appends = element.TryGetProperty("appends", out _) ? Text(element, "appends", request) : null;
            // 특정내역 · 상병(dx-input AC-18505.1). extraOnly면 메모 칸이 없어도 된다: 함께 왔거나 둘 다 없으면 BatchCheck가 거절한다
            var extraOnly = element.TryGetProperty("extraOnly", out var only) && only.ValueKind == JsonValueKind.True;
            var memo = extraOnly && !element.TryGetProperty("memo", out _) ? "" : Text(element, "memo", request);
            items.Add(new InputItem(Text(element, "visitKey", request), Text(element, "chart", request), Text(element, "name", request), Text(element, "date", request), memo, checkedByHand, replaces, appends,
                ReadNotes(element, request), ReadDx(element, request), extraOnly));
        }
        return items;
    }

    private static List<NoteItem>? ReadNotes(JsonElement element, Request request)
    {
        if (!element.TryGetProperty("notes", out var array)) return null;
        if (array.ValueKind != JsonValueKind.Array) throw new ProtocolException(ErrorCodes.BadMessage, request.Id);
        var notes = new List<NoteItem>(array.GetArrayLength());
        foreach (var note in array.EnumerateArray()) notes.Add(new NoteItem(Text(note, "code", request), Text(note, "text", request),
            note.TryGetProperty("ifEmpty", out var only) && only.ValueKind == JsonValueKind.True));
        return notes;
    }

    private static List<string>? ReadDx(JsonElement element, Request request)
    {
        if (!element.TryGetProperty("dx", out var array)) return null;
        if (array.ValueKind != JsonValueKind.Array) throw new ProtocolException(ErrorCodes.BadMessage, request.Id);
        var dx = new List<string>(array.GetArrayLength());
        foreach (var code in array.EnumerateArray())
        {
            if (!Envelope.TryGetString(code, out var text)) throw new ProtocolException(ErrorCodes.BadMessage, request.Id);
            dx.Add(text);
        }
        return dx;
    }

    /// <summary>고른 처방코드. 칸이 없으면 null이다. 있는데 글자가 아니면 null로 보지 않고 틀린 메시지다(AC-036.1).</summary>
    private static string? ReadCode(Request request) =>
        request.Args.TryGetProperty("code", out _) ? Text(request.Args, "code", request) : null;

    private static string Text(JsonElement element, string name, Request request)
    {
        if (element.ValueKind != JsonValueKind.Object
            || !element.TryGetProperty(name, out var value)
            || !Envelope.TryGetString(value, out var text))
        {
            throw new ProtocolException(ErrorCodes.BadMessage, request.Id);
        }
        return text;
    }

    private static bool IsClosedOutput(Exception e) => e is IOException || e is ObjectDisposedException;

    /// <summary>진행 숫자를 진행 창과 웹에 보낸다. 창은 첫 알림(= [확인] 뒤)이나 비트를 열기 바로 앞에 띄우고 끝날 때까지 하나다. 숫자만 받는다.</summary>
    private sealed class ProgressReply : IInputProgress, IDisposable
    {
        private readonly IReplySink sink;
        private readonly string requestId;
        private readonly Func<int, IProgressWindow> openWindow;
        private readonly Stopwatch watch = new Stopwatch();
        private readonly int offset;
        private readonly int? overall;
        private IProgressWindow? window;

        /// <param name="offset">창 숫자에 더할 앞서 한 수(폰 묶음의 from). 웹에 보내는 숫자에는 더하지 않는다.</param>
        /// <param name="overall">창의 전체 수(폰 묶음의 of). 없으면 이 묶음 수.</param>
        public ProgressReply(IReplySink sink, string requestId, Func<int, IProgressWindow> openWindow, int offset = 0, int? overall = null)
        {
            this.sink = sink;
            this.requestId = requestId;
            this.openWindow = openWindow;
            this.offset = offset;
            this.overall = overall;
        }

        public bool StopPressed => window != null && window.StopPressed;

        /// <summary>첫 알림(= [확인] 뒤)부터 지난 시간: 확인 창에서 기다린 시간은 넣지 않는다.</summary>
        public long ElapsedMs => watch.ElapsedMilliseconds;

        public bool OutputClosed { get; private set; }

        /// <summary>창구 연결이 끊겼다(AC-10803.1): 답만 그만 보내고 입력은 HostSignal(30분)이 정할 때까지 이어 간다</summary>
        private bool replyGone;

        public void Opening(int total) => window ??= openWindow(overall ?? total);

        public void Report(int done, int total)
        {
            watch.Start();
            window ??= openWindow(overall ?? total);
            window.Update(offset + done, overall ?? total);
            if (OutputClosed || replyGone) return;
            try
            {
                sink.Send(Envelope.Progress(requestId, done, total));
            }
            catch (ReplyGoneException)
            {
                replyGone = true;
            }
            catch (Exception e) when (IsClosedOutput(e))
            {
                OutputClosed = true;
            }
        }

        public void Dispose() => window?.Dispose();
    }
}
