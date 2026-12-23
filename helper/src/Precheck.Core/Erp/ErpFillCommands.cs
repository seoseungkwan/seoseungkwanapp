using System;
using System.Globalization;
using System.Text.Json;
using Precheck.Core.Input;
using Precheck.Core.Phone;
using Precheck.Core.Protocol;

namespace Precheck.Core.Erp;

/// <summary>폰에서 시킨 채우기의 창 쪽(spec phone-erp design.md 5절). 윈도 부분은 Precheck.Windows ErpWindowLauncher, 시험은 가짜.</summary>
public interface IErpFiller
{
    /// <summary>지금 채우기를 받을 수 있나. 받을 수 있으면 null, 아니면 오류 번호(E-ERP-BUSY · E-ERP-WINDOW · E-ERP-OPEN). 창을 켜지 않는다.</summary>
    string? Probe();

    /// <param name="jobJson">FillJobCheck가 다시 쓴 쪽지.</param>
    ErpOpenResult Fill(string jobJson);

    /// <summary>지금 상태. 창 맡은 도우미가 있는데 답을 못 받으면 null. 창을 켜지 않는다.</summary>
    FillStatus? State();

    /// <summary>지금 날까지 하고 멈추게 한다. 채우는 중이 아니어도 true. 창 맡은 도우미가 있는데 닿지 못하면 false.</summary>
    bool Stop();
}

/// <summary>
/// 폰으로 ERP 채우기 명령 셋(spec phone-erp REQ-19403 · 19404, design.md 4절).
/// erp.fill 차례: 받은 글을 쪽지로 다시 봄(비트 쪽지 · 31일 안, 아니면 E-ERP-JOB) → 짝 · 병원 · 서명 · 때(RemoteApprovals.CheckErp, 서명은 받은 글 그대로) →
/// 창이 받을 수 있나(바쁨 · 앞 판 창이면 승인 때를 쓰지 않고 그 번호) → 일 잠금(비트에 입력하는 중이면 E-BRIDGE-BUSY, AC-19403.6) → 승인 때를 파일에 남김 → 창을 열어 넘김.
/// 답은 {v, started, browser} · {v, state, run?, end?} · {v, ok}뿐이고, 진단 기록에는 Dispatcher가 명령 이름과 오류 번호만 남긴다.
/// </summary>
public static class ErpFillCommands
{
    public const string FillName = "erp.fill";
    public const string StateName = "erp.fillState";
    public const string StopName = "erp.fillStop";

    /// <summary>한 번에 채우는 날의 끝(첫 날 ~ 끝 날, AC-19403.5).</summary>
    public const int MaxDays = 31;

    /// <param name="approvals">청구메모 폰 묶음과 같은 승인 검사(때가 한 줄로만 늦어진다).</param>
    /// <param name="institution">이 PC 등록 기관기호. 등록이 없거나 못 읽으면 null.</param>
    /// <param name="tryLock">일 잠금(WorkLock). 창에 넘길 때까지 쥔다: 비트 화면에 넣는 동안 ERP 창이 뜨지 않게. 못 잡으면 null.</param>
    public static void Register(Dispatcher dispatcher, IErpFiller filler, RemoteApprovals approvals, Func<string?> institution, Func<IDisposable?>? tryLock = null)
    {
        if (dispatcher == null) throw new ArgumentNullException(nameof(dispatcher));
        if (filler == null) throw new ArgumentNullException(nameof(filler));
        if (approvals == null) throw new ArgumentNullException(nameof(approvals));
        if (institution == null) throw new ArgumentNullException(nameof(institution));

        var acquire = tryLock ?? (() => WorkLock.TryAcquire(WorkLock.StoreSaveWait));

        dispatcher.Register(FillName, (request, sink) =>
        {
            var text = Text(request, "job");
            var job = FillJobCheck.Read(text);
            if (job == null || !IsShortBitJob(job)) throw new HelperException(ErpErrors.Job);
            // 등록을 못 읽은 때는 짝을 지우지 않는다(다른 병원으로 다시 등록한 것과 다르다)
            var registered = institution() ?? throw new HelperException(PhoneErrors.NotPaired);

            IDisposable? held = null;
            ErpOpenResult result;
            try
            {
                approvals.CheckErp(Text(request, "link"), Text(request, "at"), Text(request, "nonce"), Text(request, "sig"), text, registered, ready: () =>
                {
                    if (filler.Probe() is { } blocked) throw new HelperException(ErpOpenResult.Failed(blocked).Code!);
                    held = acquire() ?? throw new HelperException(InputErrors.Busy);
                });
                result = filler.Fill(job);
            }
            finally
            {
                held?.Dispose();
            }
            if (result.Code != null) throw new HelperException(result.Code);
            sink.Send(Envelope.Result(request.Id, new { v = 1, started = true, browser = result.Browser }));
        });

        dispatcher.Register(StateName, (request, sink) =>
        {
            var status = filler.State() ?? throw new HelperException(ErpErrors.Open);
            sink.Send(Envelope.Result(request.Id, status.Reply()));
        });

        dispatcher.Register(StopName, (request, sink) =>
        {
            if (!filler.Stop()) throw new HelperException(ErpErrors.Open);
            sink.Send(Envelope.Result(request.Id, new { v = 1, ok = true }));
        });
    }

    /// <summary>비트 쪽지이고 첫 날부터 끝 날까지 31일 안인가(날은 날짜 차례다, FillJobCheck).</summary>
    private static bool IsShortBitJob(string job)
    {
        using var json = JsonDocument.Parse(job);
        if (json.RootElement.GetProperty("source").GetString() != "bit") return false;
        var days = json.RootElement.GetProperty("days");
        return (Date(days[days.GetArrayLength() - 1]) - Date(days[0])).TotalDays < MaxDays;
    }

    private static DateTime Date(JsonElement day) =>
        DateTime.ParseExact(day.GetProperty("date").GetString()!, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None);

    private static string Text(Request request, string name) =>
        request.Args.TryGetProperty(name, out var value) && Envelope.TryGetString(value, out var text) ? text : throw new ProtocolException(ErrorCodes.BadMessage, request.Id);
}
