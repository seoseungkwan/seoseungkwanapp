using System;
using System.Text.Json;
using Precheck.Core.Bit;
using Precheck.Core.Protocol;
using Precheck.Core.Registration;

namespace Precheck.Core.Stats;

/// <summary>
/// stats.rows 처리기를 Dispatcher에 붙인다(AC-503.1). args {from, to, report?}는 명령 표가 이미 검사했다(날짜, 800일 이하).
/// 처음에 등록 확인 관문 HospitalGate.Open(도우미 Commands/RequireHospital이 감싸는 같은 관문, Core에서 부를 수 있는 쪽)을
/// 지나고, 돌려받은 세션으로만 통계 줄(StatsRows)과 보고 네 벌(StatsReport), 그 뒤 비트 전용 세 칸 자료(StatsExtra, AC-2701.1)를 읽는다.
/// 다 만든 JSON(v5, 끝에 환자·날 금액 pays)을 세션을 닫은 뒤 Chunker로 chunk … end에 보낸다.
/// 막히면 BitException 번호로 error 답만 간다(Dispatcher, 반쪽 자료 없음, AC-503.3).
/// </summary>
public static class StatsCommands
{
    public const string RowsName = "stats.rows";

    public static void Register(Dispatcher dispatcher, BitServices services)
    {
        if (dispatcher == null) throw new ArgumentNullException(nameof(dispatcher));
        if (services == null) throw new ArgumentNullException(nameof(services));

        dispatcher.Register(RowsName, (request, sink) =>
        {
            var from = Arg(request, "from");
            var to = Arg(request, "to");
            string json;
            using (var hospital = HospitalGate.Open(services))
            {
                var rows = StatsRows.Read(hospital.Db, hospital.Registration.Scope, from, to);
                var report = SkipsReport(request) ? StatsReportResult.None : StatsReport.Read(hospital.Db, hospital.Registration.Scope, to);
                // 지금 읽기 차례를 바꾸지 않으려고 새 자료는 보고 뒤에 읽는다(AC-2701.7)
                var extra = StatsExtra.Read(hospital.Db, hospital.Registration.Scope, from, to);
                json = StatsPayload.Build(from, to, rows, report, extra);
            }
            Chunker.Send(sink, request.Id, json);
        });
    }

    /// <summary>선택 칸 report(명령 표가 참거짓만 통과시킨다). 정확히 JSON false일 때만 보고 네 벌을 읽지 않는다(spec quiet-upload AC-18208.2, 오늘만 올리기).</summary>
    private static bool SkipsReport(Request request) =>
        request.Args.ValueKind == JsonValueKind.Object
        && request.Args.TryGetProperty("report", out var value)
        && value.ValueKind == JsonValueKind.False;

    private static string Arg(Request request, string name)
    {
        if (request.Args.ValueKind != JsonValueKind.Object
            || !request.Args.TryGetProperty(name, out var value)
            || !Envelope.TryGetString(value, out var text))
        {
            throw new HelperException(ErrorCodes.BadMessage);
        }
        return text;
    }
}
