using System;
using System.Text.Json;
using Precheck.Core.Protocol;

namespace Precheck.Core.Erp;

/// <summary>창 열기 한 번의 끝. Code가 null이면 열렸고 Browser에 연 브라우저(chrome · edge)가 든다.</summary>
public sealed class ErpOpenResult
{
    private ErpOpenResult(string? code, string? browser)
    {
        Code = code;
        Browser = browser;
    }

    public string? Code { get; }

    public string? Browser { get; }

    public static ErpOpenResult Opened(string browser) => new ErpOpenResult(null, browser ?? throw new ArgumentNullException(nameof(browser)));

    /// <summary>정해 둔 네 번호 밖의 글자는 E-ERP-OPEN으로 바꾼다(모르는 글자를 답 · 기록에 싣지 않는다).</summary>
    public static ErpOpenResult Failed(string? code) => new ErpOpenResult(ErpErrors.IsKnown(code) ? code : ErpErrors.Open, null);
}

/// <summary>ERP 창을 열고 쪽지를 넘긴다. 윈도 부분은 Precheck.Windows ErpWindowLauncher, 시험은 가짜.</summary>
public interface IErpOpener
{
    /// <param name="jobJson">FillJobCheck가 다시 쓴 쪽지.</param>
    ErpOpenResult Open(string jobJson);
}

/// <summary>
/// erp.open 처리기(spec erp-tab AC-11415.3 · AC-11416.1, design.md 2-2): 쪽지를 다시 보고(틀리면 창을 열지 않고 E-ERP-JOB) 창을 연 뒤
/// <c>{v:1, opened:true, browser}</c> 하나로 답한다. 비트를 읽지 않으므로 병원 등록을 보지 않는다(의사랑 의원도 쓴다).
/// 진단 기록에는 Dispatcher가 명령 이름과 오류 번호만 남긴다.
/// </summary>
public static class ErpCommands
{
    public const string OpenName = "erp.open";

    public static void Register(Dispatcher dispatcher, IErpOpener opener)
    {
        if (dispatcher == null) throw new ArgumentNullException(nameof(dispatcher));
        if (opener == null) throw new ArgumentNullException(nameof(opener));

        dispatcher.Register(OpenName, (request, sink) =>
        {
            var job = request.Args.ValueKind == JsonValueKind.Object && request.Args.TryGetProperty("job", out var raw) ? FillJobCheck.Read(raw) : null;
            if (job == null) throw new HelperException(ErpErrors.Job);

            var result = opener.Open(job);
            if (result.Code != null) throw new HelperException(result.Code);
            sink.Send(Envelope.Result(request.Id, new { v = 1, opened = true, browser = result.Browser }));
        });
    }
}
