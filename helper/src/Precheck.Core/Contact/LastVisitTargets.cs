using System;
using System.Collections.Generic;
using Precheck.Core.Bit;
using Precheck.Core.Claim;
using Precheck.Core.Protocol;
using Precheck.Core.Registration;

namespace Precheck.Core.Contact;

/// <summary>
/// contact.targets {kind:'lastvisit', from, to}(spec revisit-sync AC-9714.1·9714.2). from~to는 마지막 내원일 기간이다(웹은 24달 전 다음 날 ~ 오늘).
/// 리비짓 꼬리표(장기 미방문·마지막 진료)를 Worker가 판정할 마지막 내원 줄이다. 장기 미방문(LapsedTargets)과 같은 차례이고 다른 점은 둘:
/// 오늘 접수까지 세고(to = 오늘 됨), 한 번 온 분도 준다(날 수 2 이상 조건 없음). 이름·전화·주민번호는 읽지 않는다.
/// 차례: 기간 검사(비트를 건드리지 않음) → 등록 병원 확인(HospitalGate) → 마지막 내원 SQL 하나(ListSql.LastVisitSql) → 환자마다 한 줄로 모음 → JSON 하나.
/// 답 {v:1, kind, from, to, today, rows}, 줄 = [차트번호, 마지막 내원일 YYYYMMDD, 내원한 날 수, 마지막 진료 처방 [[코드, 이름|null], …]].
/// 처방은 처음 나온 차례로 겹침 없이 20개까지다. 기록은 하지 않는다(Dispatcher가 명령 이름·오류 번호만 남긴다).
/// </summary>
public static class LastVisitTargets
{
    public const string Kind = "lastvisit";

    /// <summary>마지막 내원 기간 날 수 한도(시작·끝 포함, 명령 표 1,100일과 같다).</summary>
    public const int MaxDays = 1100;

    /// <summary>한 환자의 마지막 진료 처방 수 한도(장기 미방문과 같다).</summary>
    public const int MaxRx = 20;

    private const int Cells = 5;

    public static string Build(BitServices services, DateTime from, DateTime to)
    {
        if (services == null) throw new ArgumentNullException(nameof(services));
        from = from.Date;
        to = to.Date;
        var today = services.Today().Date;
        // 오늘 접수도 센다(장기 미방문과 다름). 앞날은 없다
        if (from > to || to > today || (to - from).Days + 1 > MaxDays) throw new ProtocolException(ErrorCodes.BadMessage);

        IReadOnlyList<IReadOnlyList<object?>> rows;
        using (var hospital = HospitalGate.Open(services))
        {
            var args = new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["@from"] = ClaimText.Day(from),
                ["@to"] = ClaimText.Day(to),
                ["@until"] = ClaimText.Stamp(today.AddDays(1)),
                ["@hospital"] = hospital.Registration.Scope,
            };
            rows = ListSql.Read(hospital.Db, ListSql.LastVisitSql, args, Cells);
        }

        // SQL은 처방 하나에 한 줄이다. 차트번호로 모으고 환자는 처음 나온 차례로 둔다
        var patients = new List<Patient>();
        var byChart = new Dictionary<string, Patient>(StringComparer.Ordinal);
        foreach (var row in rows)
        {
            var chart = ClaimText.Cell(row, 0);
            if (chart.Length == 0) throw new BitException(BitErrors.ReadFailed);
            if (!byChart.TryGetValue(chart, out var patient))
            {
                patient = new Patient(chart, row);
                byChart[chart] = patient;
                patients.Add(patient);
            }
            patient.AddRx(row);
        }

        return ListSql.Payload(Kind, from, to, today, writer =>
        {
            foreach (var patient in patients)
            {
                writer.WriteStartArray();
                ListSql.Text(writer, patient.Chart);
                ListSql.Text(writer, patient.LastDay);
                writer.WriteNumberValue(patient.Days);
                writer.WriteStartArray();
                foreach (var (code, name) in patient.Rx)
                {
                    writer.WriteStartArray();
                    ListSql.Text(writer, code);
                    ListSql.Text(writer, name);
                    writer.WriteEndArray();
                }
                writer.WriteEndArray();
                writer.WriteEndArray();
            }
        });
    }

    /// <summary>환자 한 줄. 마지막 내원일·날 수는 그 환자의 첫 SQL 줄에서 읽는다(줄마다 같다).</summary>
    private sealed class Patient
    {
        private readonly HashSet<string> seen = new HashSet<string>(StringComparer.Ordinal);

        public Patient(string chart, IReadOnlyList<object?> row)
        {
            Chart = chart;
            LastDay = ClaimText.Cell(row, 1);
            Days = ClaimText.Long(row, 2);
        }

        public string Chart { get; }

        public string LastDay { get; }

        public long Days { get; }

        public List<(string Code, string? Name)> Rx { get; } = new List<(string Code, string? Name)>();

        /// <summary>처방 칸이 비면(처방 없는 환자) 넘긴다. 같은 코드는 처음 한 번, 20개까지.</summary>
        public void AddRx(IReadOnlyList<object?> row)
        {
            var code = ClaimText.Cell(row, 3).ToUpperInvariant();
            if (code.Length == 0 || Rx.Count >= MaxRx || !seen.Add(code)) return;
            Rx.Add((code, ListSql.Optional(row, 4)));
        }
    }
}
