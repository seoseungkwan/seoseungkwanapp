using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using Precheck.Core.Bit;
using Precheck.Core.Claim;
using Precheck.Core.Stats;

namespace Precheck.Core.Contact;

/// <summary>
/// F/U 기록에 덧붙이는 원장님(spec fu-doctor REQ-15701): 내원마다 진료의 코드(ListSql.VisitDoctorsSql)와 코드마다 이름(통계와 같은 StatsExtra.DoctorNames).
/// 웹은 이것으로 F/U 명단 · 예정 인원을 원장님별로 나눈다. 덧붙이는 칸이라 못 읽으면(BitException) 명단을 막지 않고 두 칸을 뺀다(AC-15701.2).
/// </summary>
internal sealed class ContactDoctors
{
    /// <summary>이 칸을 주는 kind. 정기 주사(injection)에는 없다.</summary>
    public const string Kind = "followup";

    // 웹 Worker가 받는 코드 길이(통계 진료의 코드와 같은 한도)
    private const int MaxCodeLength = 40;

    private readonly IReadOnlyList<(string Visit, string Chart, string Day, string? Doctor)> _visits;
    private readonly IReadOnlyList<StatsDoctor> _names;

    private ContactDoctors(IReadOnlyList<(string, string, string, string?)> visits, IReadOnlyList<StatsDoctor> names)
    {
        _visits = visits;
        _names = names;
    }

    /// <summary>기간의 내원마다 진료의. 비트를 못 읽거나 값의 모양이 틀리면 null.</summary>
    public static ContactDoctors? TryRead(IBitDb db, string hospitalScope, DateTime from, DateTime to)
    {
        try
        {
            return Read(db, hospitalScope, from, to);
        }
        catch (BitException)
        {
            return null;
        }
    }

    private static ContactDoctors Read(IBitDb db, string hospitalScope, DateTime from, DateTime to)
    {
        var args = new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["@from"] = ClaimText.Stamp(from),
            ["@to"] = ClaimText.Stamp(to.AddDays(1)),
            ["@hospital"] = hospitalScope,
        };
        var visits = new List<(string, string, string, string?)>();
        var codes = new SortedSet<string>(StringComparer.Ordinal);
        foreach (var row in ListSql.Read(db, ListSql.VisitDoctorsSql, args, 4))
        {
            var visit = ListSql.Optional(row, 0);
            var chart = ListSql.Optional(row, 1);
            var doctor = ListSql.Optional(row, 3);
            if (visit == null || chart == null) continue;
            if (doctor != null && doctor.Length > MaxCodeLength) throw new BitException(BitErrors.ReadFailed);
            if (doctor != null) codes.Add(doctor);
            visits.Add((visit, chart, IsoDay(ClaimText.Cell(row, 2)), doctor));
        }
        return new ContactDoctors(visits, StatsExtra.DoctorNames(db, codes));
    }

    private static string IsoDay(string text) =>
        text.Length == 8 && text.All(c => c >= '0' && c <= '9')
        && DateTime.TryParseExact(text, "yyyyMMdd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day)
            ? ClaimText.Iso(day)
            : throw new BitException(BitErrors.ReadFailed);

    /// <summary>visitDoctors [[내원번호, 차트번호, YYYY-MM-DD, 코드|null]] · doctors [[코드, 이름|null]](AC-15701.1).</summary>
    public void Write(Utf8JsonWriter writer)
    {
        writer.WriteStartArray("visitDoctors");
        foreach (var (visit, chart, day, doctor) in _visits)
        {
            writer.WriteStartArray();
            ListSql.Text(writer, visit);
            ListSql.Text(writer, chart);
            writer.WriteStringValue(day);
            ListSql.Text(writer, doctor);
            writer.WriteEndArray();
        }
        writer.WriteEndArray();
        writer.WriteStartArray("doctors");
        foreach (var doctor in _names)
        {
            writer.WriteStartArray();
            ListSql.Text(writer, doctor.Code);
            ListSql.Text(writer, doctor.Name);
            writer.WriteEndArray();
        }
        writer.WriteEndArray();
    }
}
