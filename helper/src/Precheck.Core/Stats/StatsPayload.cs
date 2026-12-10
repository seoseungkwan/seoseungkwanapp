using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Text.Json;
using Precheck.Core.Protocol;

namespace Precheck.Core.Stats;

/// <summary>
/// stats.rows 답 JSON(design.md '도우미 → Worker JSON'). 정해 둔 열쇠만, 이 차례로 쓴다:
/// { v, from, to, summary{visits, patients, newPatients, noChart, duplicate, noFirst},
///   days[[날짜, 내원, 실환자, 신환]], patientDays[[차트번호, 진료일, 접수 건수, 첫 내원일|null]],
///   codes[[코드, 이름]], rows[[차트번호, 진료일, 처방코드, 첫 내원일|null]],
///   report{daily[], monthly[]} }. 보고 한 벌은 { ok:true, period, totalVisits, newPatients, returnPatients, totalAmount,
///   insurerAmount, noncoveredAmount, cashAmount, cardAmount, transferAmount, treatments{manual, eswt, carm, sono, cryo},
///   laCodes[{code, count}], financeUnconfirmed, financeUnconfirmedReason(확인 필요일 때만), notes[] } 또는 { ok:false, period, reason }.
/// v3(stats-bit-sections AC-2701.1)는 v2 열쇠를 같은 차례·같은 값으로 쓴 뒤 비트 전용 세 칸 열쇠 넷을 이 차례로 더한다:
///   visits[[차트번호|null, 진료일, 접수 시각 HHmm|null, 보험 이름|null, 진료의 코드|null]], people[[차트번호, 생년월일|null, 주소 앞부분|null]],
///   doctors[[코드, 이름|null]], doctorDays[[수납일, 진료의 코드, 총진료비]].
/// v4(spec first90 AC-4401.1, 도우미 0.7.0)는 v3과 열쇠·차례가 같고 patientDays 줄만 다섯 칸이다:
///   patientDays[[차트번호, 진료일, 접수 건수, 첫 내원일|null, 90일초진 접수 수]].
/// v5(spec new-mark AC-6201.1)는 v4와 열쇠·차례가 같고 patientDays 줄만 여섯 칸이다:
///   patientDays[[차트번호, 진료일, 접수 건수, 첫 내원일|null, 90일초진 접수 수, 신환 표시 접수 수]].
/// 도우미 0.11.0의 v5(spec stats-insights AC-6106.1)는 doctorDays 뒤 마지막에 열쇠 하나를 더한다(v는 그대로 5):
///   pays[[차트번호, 수납일, 총진료비(원 단위 정수, 음수일 수 있음)]].
/// v6(spec room-rx AC-9902.2, 도우미 0.17.0)은 v5 열쇠를 같은 차례·같은 값으로 쓴 뒤 pays 뒤 맨 끝에 열쇠 하나를 더한다:
///   doses[[차트번호, 진료일, 처방 코드, 양(소수 셋째 자리까지 반올림한 숫자)]]. 진료 줄 rows에 있는 (차트번호, 진료일)의 줄만 싣는다.
/// v7(spec stats-board AC-10018.1, 도우미 0.18.0)은 v6 열쇠를 같은 차례·같은 값으로 쓴 뒤 doses 뒤 맨 끝에 열쇠 셋을 이 차례로 더한다:
///   sexes[[차트번호, 'M'|'F'|null]], dx[[차트번호, 진료일, 상병 코드(대문자·점 없음), 주상병 1|0]], nonPays[[차트번호, 수납일, 비급여 금액(원 단위 정수)]].
///   세 열쇠 모두 접수 줄 patientDays에 있는 환자의 줄만 싣는다(dx는 그 환자·진료일 쌍이 있어야 한다).
/// v8(spec new-stay AC-10901.3, 판 낼 때 도우미 0.20.0)은 v7 열쇠를 같은 차례·같은 값으로 쓴 뒤 nonPays 뒤 맨 끝에 열쇠 하나를 더한다:
///   stays[[차트번호, 진료일, 접수 시각 HHmm|null, 머문 분(0~1439 정수)|null]]. 접수 줄 patientDays에 있는 (차트번호, 진료일) 쌍의 줄만 싣는다(dx와 같은 거르기).
/// 줄은 객체보다 작은 배열이다. 다 만든 글자를 Chunker가 나눠 보낸다.
/// </summary>
public static class StatsPayload
{
    public const int Version = 8;

    public static string Build(string from, string to, StatsRowsResult rows, StatsReportResult report, StatsExtraResult extra)
    {
        if (from == null) throw new ArgumentNullException(nameof(from));
        if (to == null) throw new ArgumentNullException(nameof(to));
        if (rows == null) throw new ArgumentNullException(nameof(rows));
        if (report == null) throw new ArgumentNullException(nameof(report));
        if (extra == null) throw new ArgumentNullException(nameof(extra));

        using var buffer = new MemoryStream();
        using (var writer = new Utf8JsonWriter(buffer, Envelope.WriterOptions))
        {
            writer.WriteStartObject();
            writer.WriteNumber("v", Version);
            writer.WriteString("from", from);
            writer.WriteString("to", to);

            var summary = rows.Summary;
            writer.WriteStartObject("summary");
            writer.WriteNumber("visits", summary.Visits);
            writer.WriteNumber("patients", summary.Patients);
            writer.WriteNumber("newPatients", summary.NewPatients);
            writer.WriteNumber("noChart", summary.NoChart);
            writer.WriteNumber("duplicate", summary.Duplicate);
            writer.WriteNumber("noFirst", summary.NoFirst);
            writer.WriteEndObject();

            writer.WriteStartArray("days");
            foreach (var day in rows.Days)
            {
                writer.WriteStartArray();
                writer.WriteStringValue(day.Day);
                writer.WriteNumberValue(day.Visits);
                writer.WriteNumberValue(day.Patients);
                writer.WriteNumberValue(day.NewPatients);
                writer.WriteEndArray();
            }
            writer.WriteEndArray();

            writer.WriteStartArray("patientDays");
            foreach (var day in rows.PatientDays)
            {
                writer.WriteStartArray();
                WriteText(writer, day.Chart);
                WriteText(writer, day.Day);
                writer.WriteNumberValue(day.Visits);
                WriteText(writer, day.FirstDay);
                writer.WriteNumberValue(day.First90);
                writer.WriteNumberValue(day.NewMark);
                writer.WriteEndArray();
            }
            writer.WriteEndArray();

            writer.WriteStartArray("codes");
            foreach (var code in rows.Codes)
            {
                writer.WriteStartArray();
                writer.WriteStringValue(code.Code);
                writer.WriteStringValue(code.Name);
                writer.WriteEndArray();
            }
            writer.WriteEndArray();

            writer.WriteStartArray("rows");
            foreach (var row in rows.Rows)
            {
                writer.WriteStartArray();
                WriteText(writer, row.Chart);
                WriteText(writer, row.Day);
                WriteText(writer, row.Code);
                WriteText(writer, row.FirstDay);
                writer.WriteEndArray();
            }
            writer.WriteEndArray();

            writer.WriteStartObject("report");
            WriteSets(writer, "daily", report.Daily);
            WriteSets(writer, "monthly", report.Monthly);
            writer.WriteEndObject();

            WriteExtra(writer, extra);
            WriteDoses(writer, rows.Rows, extra.Doses);
            WriteBoard(writer, rows.PatientDays, extra);

            writer.WriteEndObject();
        }
        return Encoding.UTF8.GetString(buffer.ToArray());
    }

    /// <summary>
    /// v6 열쇠 doses(spec room-rx AC-9902.2): 처방 양 줄을 읽은 차례 그대로. 진료 줄 rows와 양 줄은 따로 도는 SQL이라 그 사이에 처방이 더해지면
    /// 진료 줄에 없는 (차트번호, 진료일)의 양 줄이 올 수 있다. 웹은 그런 줄이 하나라도 있으면 답 전체를 거절하므로 진료 줄에 있는 쌍의 줄만 싣는다.
    /// </summary>
    private static void WriteDoses(Utf8JsonWriter writer, IReadOnlyList<StatsVisitRow> visitRows, IReadOnlyList<StatsDoseLine> doses)
    {
        var pairs = new HashSet<(string? Chart, string? Day)>();
        foreach (var row in visitRows) pairs.Add((row.Chart, row.Day));

        writer.WriteStartArray("doses");
        foreach (var dose in doses)
        {
            if (!pairs.Contains((dose.Chart, dose.Day))) continue;
            if (dose.Qty < 0m) continue; // 양 합이 0보다 작은 줄(반납 등)은 싣지 않는다(AC-9902.2) — 웹은 0 미만 양이 있으면 답 전체를 거절한다
            writer.WriteStartArray();
            writer.WriteStringValue(dose.Chart);
            writer.WriteStringValue(dose.Day);
            writer.WriteStringValue(dose.Code);
            writer.WriteNumberValue(dose.Qty);
            writer.WriteEndArray();
        }
        writer.WriteEndArray();
    }

    /// <summary>
    /// v7 열쇠 sexes·dx·nonPays(spec stats-board AC-10018.1·10018.2): 읽은 차례 그대로. 접수 줄 patientDays와 새 줄은 따로 도는 SQL이라 그 사이에
    /// 접수가 바뀌면 접수 줄에 없는 환자(dx는 환자·진료일)의 줄이 올 수 있다. 웹은 그런 줄이 하나라도 있으면 답 전체를 거절하므로 접수 줄에 있는 것만 싣는다.
    /// nonPays도 접수 줄 환자만이다: 원장님별 비급여 몫(AC-10015.4)은 접수 원장님으로 나누므로 기간 접수가 없는 환자(지난 미수 입금만)는 쓰지 않는다.
    /// v8 열쇠 stays(spec new-stay AC-10901.3)도 같은 까닭으로 dx처럼 접수 줄에 있는 (차트번호, 진료일) 쌍의 줄만 싣는다.
    /// </summary>
    private static void WriteBoard(Utf8JsonWriter writer, IReadOnlyList<StatsPatientDay> patientDays, StatsExtraResult extra)
    {
        var charts = new HashSet<string>(StringComparer.Ordinal);
        var pairs = new HashSet<(string Chart, string Day)>();
        foreach (var day in patientDays)
        {
            if (day.Chart == null) continue;
            charts.Add(day.Chart);
            if (day.Day != null) pairs.Add((day.Chart, day.Day));
        }

        writer.WriteStartArray("sexes");
        foreach (var sex in extra.Sexes)
        {
            if (!charts.Contains(sex.Chart)) continue;
            writer.WriteStartArray();
            writer.WriteStringValue(sex.Chart);
            WriteText(writer, sex.Sex);
            writer.WriteEndArray();
        }
        writer.WriteEndArray();

        writer.WriteStartArray("dx");
        foreach (var dx in extra.Dx)
        {
            if (!pairs.Contains((dx.Chart, dx.Day))) continue;
            writer.WriteStartArray();
            writer.WriteStringValue(dx.Chart);
            writer.WriteStringValue(dx.Day);
            writer.WriteStringValue(dx.Code);
            writer.WriteNumberValue(dx.Main ? 1 : 0);
            writer.WriteEndArray();
        }
        writer.WriteEndArray();

        writer.WriteStartArray("nonPays");
        foreach (var pay in extra.NonPays)
        {
            if (!charts.Contains(pay.Chart)) continue;
            writer.WriteStartArray();
            writer.WriteStringValue(pay.Chart);
            writer.WriteStringValue(pay.Day);
            writer.WriteNumberValue(pay.Amount);
            writer.WriteEndArray();
        }
        writer.WriteEndArray();

        writer.WriteStartArray("stays");
        foreach (var stay in extra.Stays)
        {
            if (!pairs.Contains((stay.Chart, stay.Day))) continue;
            writer.WriteStartArray();
            writer.WriteStringValue(stay.Chart);
            writer.WriteStringValue(stay.Day);
            WriteText(writer, stay.Time);
            if (stay.Minutes == null) writer.WriteNullValue();
            else writer.WriteNumberValue(stay.Minutes.Value);
            writer.WriteEndArray();
        }
        writer.WriteEndArray();
    }

    /// <summary>v3 열쇠 넷(AC-2701.1·2701.3·2701.4·2701.5). 차트번호·이름 글은 v2와 같이 WriteText(없으면 null).</summary>
    private static void WriteExtra(Utf8JsonWriter writer, StatsExtraResult extra)
    {
        writer.WriteStartArray("visits");
        foreach (var visit in extra.Visits)
        {
            writer.WriteStartArray();
            WriteText(writer, visit.Chart);
            WriteText(writer, visit.Day);
            WriteText(writer, visit.Time);
            WriteText(writer, visit.Insurance);
            WriteText(writer, visit.Doctor);
            writer.WriteEndArray();
        }
        writer.WriteEndArray();

        writer.WriteStartArray("people");
        foreach (var person in extra.People)
        {
            writer.WriteStartArray();
            writer.WriteStringValue(person.Chart);
            WriteText(writer, person.Birth);
            WriteText(writer, person.Area);
            writer.WriteEndArray();
        }
        writer.WriteEndArray();

        writer.WriteStartArray("doctors");
        foreach (var doctor in extra.Doctors)
        {
            writer.WriteStartArray();
            writer.WriteStringValue(doctor.Code);
            WriteText(writer, doctor.Name);
            writer.WriteEndArray();
        }
        writer.WriteEndArray();

        writer.WriteStartArray("doctorDays");
        foreach (var day in extra.DoctorDays)
        {
            writer.WriteStartArray();
            writer.WriteStringValue(day.Day);
            writer.WriteStringValue(day.Doctor);
            writer.WriteNumberValue(day.Amount);
            writer.WriteEndArray();
        }
        writer.WriteEndArray();

        // 도우미 0.11.0의 v5(spec stats-insights AC-6106.1): 환자·날 금액 줄
        writer.WriteStartArray("pays");
        foreach (var pay in extra.Pays)
        {
            writer.WriteStartArray();
            writer.WriteStringValue(pay.Chart);
            writer.WriteStringValue(pay.Day);
            writer.WriteNumberValue(pay.Amount);
            writer.WriteEndArray();
        }
        writer.WriteEndArray();
    }

    private static void WriteSets(Utf8JsonWriter writer, string name, IReadOnlyList<StatsReportSet> sets)
    {
        writer.WriteStartArray(name);
        foreach (var set in sets) WriteSet(writer, set);
        writer.WriteEndArray();
    }

    private static void WriteSet(Utf8JsonWriter writer, StatsReportSet set)
    {
        writer.WriteStartObject();
        writer.WriteBoolean("ok", set.Ok);
        writer.WriteString("period", set.Period);
        if (!set.Ok)
        {
            writer.WriteString("reason", set.Reason);
            writer.WriteEndObject();
            return;
        }

        writer.WriteNumber("totalVisits", set.TotalVisits);
        writer.WriteNumber("newPatients", set.NewPatients);
        writer.WriteNumber("returnPatients", set.ReturnPatients);
        writer.WriteNumber("totalAmount", set.TotalAmount);
        writer.WriteNumber("insurerAmount", set.InsurerAmount);
        writer.WriteNumber("noncoveredAmount", set.NoncoveredAmount);
        writer.WriteNumber("cashAmount", set.CashAmount);
        writer.WriteNumber("cardAmount", set.CardAmount);
        writer.WriteNumber("transferAmount", set.TransferAmount);

        writer.WriteStartObject("treatments");
        writer.WriteNumber("manual", set.Treatments.Manual);
        writer.WriteNumber("eswt", set.Treatments.Eswt);
        writer.WriteNumber("carm", set.Treatments.Carm);
        writer.WriteNumber("sono", set.Treatments.Sono);
        writer.WriteNumber("cryo", set.Treatments.Cryo);
        writer.WriteEndObject();

        writer.WriteStartArray("laCodes");
        foreach (var code in set.LaCodes)
        {
            writer.WriteStartObject();
            writer.WriteString("code", code.Code);
            writer.WriteNumber("count", code.Count);
            writer.WriteEndObject();
        }
        writer.WriteEndArray();

        writer.WriteBoolean("financeUnconfirmed", set.FinanceUnconfirmed);
        if (set.FinanceUnconfirmed) writer.WriteString("financeUnconfirmedReason", set.FinanceUnconfirmedReason);

        writer.WriteStartArray("notes");
        foreach (var note in set.Notes) writer.WriteStringValue(note);
        writer.WriteEndArray();

        writer.WriteEndObject();
    }

    private static void WriteText(Utf8JsonWriter writer, string? text)
    {
        if (text == null) writer.WriteNullValue();
        else writer.WriteStringValue(text);
    }
}
