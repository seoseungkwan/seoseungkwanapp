using System;
using System.Globalization;
using Precheck.Core.Protocol;

namespace Precheck.Core.Revisit;

/// <summary>
/// 리비짓 명령 넷(spec revisit-sync design.md 3-9·3-10). Precheck.Helper Program.cs(TASK-9)가 Register 한 줄로 붙인다.
/// revisit.status·link·ping은 result(환자 자료 아님), revisit.push는 환자 자료 명령이라 조각(chunk … end)으로 답한다.
/// 답에는 숫자·병원 번호·pcTag·시각만 있다(열쇠·토큰·이름·전화·주민번호·차트번호 없음). 기록 줄은 Dispatcher가 (이름, 번호)만 남긴다.
/// </summary>
public static class RevisitCommands
{
    public const string Status = "revisit.status";
    public const string Link = "revisit.link";
    public const string Ping = "revisit.ping";
    public const string Push = "revisit.push";

    private static readonly TimeSpan Korea = TimeSpan.FromHours(9);

    public static void Register(Dispatcher dispatcher, RevisitServices services)
    {
        if (dispatcher == null) throw new ArgumentNullException(nameof(dispatcher));
        if (services == null) throw new ArgumentNullException(nameof(services));
        dispatcher.Register(Status, (request, sink) => sink.Send(Envelope.Result(request.Id, StatusOf(services))));
        dispatcher.Register(Link, (request, sink) => sink.Send(Envelope.Result(request.Id, LinkKey(services))));
        dispatcher.Register(Ping, (request, sink) => sink.Send(Envelope.Result(request.Id, PingKey(services))));
        dispatcher.Register(Push, (request, sink) => Chunker.Send(sink, request.Id, RevisitPush.Run(services, request.Args)));
    }

    /// <summary>웹으로 가는 시각 글: 한국 시각 yyyy-MM-ddTHH:mm:ss+09:00(25자, 웹 lib/revisit/reply가 30자까지 받음).</summary>
    public static string TimeText(DateTimeOffset at) =>
        at.ToOffset(Korea).ToString("yyyy-MM-dd'T'HH:mm:ss'+09:00'", CultureInfo.InvariantCulture);

    /// <summary>idempotency-key: ssk-{pcTag}-{yyyyMMddHHmmss 한국}-{묶음 번호}-{무작위 8}(64자 이하). 묶음마다 새로, 다시 하기 때만 같다.</summary>
    public static string IdempotencyKey(string pcTag, DateTimeOffset at, int number, string random) =>
        "ssk-" + pcTag + "-" + at.ToOffset(Korea).ToString("yyyyMMddHHmmss", CultureInfo.InvariantCulture) + "-"
        + number.ToString(CultureInfo.InvariantCulture) + "-" + random;

    private static object StatusOf(RevisitServices services)
    {
        var key = services.Keys.Load();
        return new
        {
            v = 1,
            hasKey = key != null,
            hospital = key?.Hospital,
            pcTag = key?.PcTag,
            testedAt = key?.TestedAt,
        };
    }

    /// <summary>
    /// 열쇠 넣기 창(10분). [연결 시험]은 RevisitApi.Ping. [저장]이면 아이디·비밀·병원·시험 때·pcTag(없을 때만 새로)를 revisit-key.dat에 쓴다.
    /// [취소]·창 닫기·10분·모양이 틀린 결과는 {v:1, saved:false}이고 아무것도 바꾸지 않는다.
    /// </summary>
    private static object LinkKey(RevisitServices services)
    {
        var result = services.Window.Show(credentials => Test(services, credentials), RevisitPrompt.Timeout);
        if (result == null || !result.Saved || !result.Hospital.HasValue || !result.TestedAt.HasValue
            || !RevisitKeyForm.IsKeyText(result.ClientId, RevisitKeyForm.MaxClientId) || !RevisitKeyForm.IsKeyText(result.Secret, RevisitKeyForm.MaxSecret)
            || result.Hospital.Value < 1)
        {
            return new { v = 1, saved = false };
        }

        var old = services.Keys.Load();
        var pcTag = old != null ? old.PcTag : services.NewPcTag();
        var key = new RevisitKey
        {
            ClientId = result.ClientId!,
            Secret = result.Secret!,
            Hospital = result.Hospital.Value,
            PcTag = pcTag,
            TestedAt = TimeText(result.TestedAt.Value),
        };
        if (!RevisitKeyStore.IsValid(key)) return new { v = 1, saved = false };
        services.Keys.Save(key);
        services.Api.ForgetToken();
        return new { v = 1, saved = true, hospital = key.Hospital, pcTag = key.PcTag, testedAt = key.TestedAt };
    }

    private static RevisitTestResult Test(RevisitServices services, RevisitCredentials credentials)
    {
        try
        {
            return RevisitTestResult.Success(services.Api.Ping(credentials));
        }
        catch (RevisitException e)
        {
            return RevisitTestResult.Failure(e.Code);
        }
    }

    /// <summary>저장된 열쇠로 연결 시험. 되면 시험 때를 바꿔 쓰고 {v:1, ok:true, hospital, testedAt}, 아니면 오류 번호.</summary>
    private static object PingKey(RevisitServices services)
    {
        var key = services.Keys.Load() ?? throw new RevisitException(RevisitErrors.NoKey);
        var at = services.Api.Ping(key.Credentials);
        key.TestedAt = TimeText(at);
        services.Keys.Save(key);
        return new { v = 1, ok = true, hospital = key.Hospital, testedAt = key.TestedAt };
    }
}
