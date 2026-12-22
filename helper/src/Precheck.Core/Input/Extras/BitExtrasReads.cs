using System;
using System.Collections.Generic;
using System.Linq;
using Precheck.Core.Bit;
using Precheck.Core.Claim;
using Precheck.Core.Registration;

namespace Precheck.Core.Input;

/// <summary>
/// IExtrasBit의 진짜 구현(dx-input AC-18506.5). BitInputReads처럼 볼 때마다 등록 병원을 확인해 열고 바로 닫는다: 스냅숏 격리면 연 때의 모습만 보인다.
/// 읽은 글은 견주기만 하고 어디에도 남기지 않는다. 하나라도 못 읽으면 전체가 '모름'(null)이다.
/// </summary>
public sealed class BitExtrasReads : IExtrasBit
{
    private const int VisitNumberLength = 10;
    private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(5);

    private readonly BitServices services;

    public BitExtrasReads(BitServices services)
    {
        this.services = services ?? throw new ArgumentNullException(nameof(services));
    }

    public VisitExtras? Read(InputItem item)
    {
        if (item == null) throw new ArgumentNullException(nameof(item));
        var key = item.VisitKey;
        if (key.Length == 0 || key.Length > VisitNumberLength || key.Any(c => c < '0' || c > '9')) return null;
        try
        {
            using var hospital = HospitalGate.Open(services);
            var args = new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["@visit"] = key.PadLeft(VisitNumberLength),
                ["@hospital"] = hospital.Registration.Scope,
            };
            IReadOnlyList<IReadOnlyList<object?>> Rows(string sql) => ReadOnlyGuard.Query(hospital.Db, sql, args, Timeout);

            var visits = Rows(Sql.ExtraVisitSql);
            if (visits.Count != 1
                || !string.Equals(ChartRules.Digits(ClaimText.Cell(visits[0], 0)), ChartRules.Digits(item.Chart), StringComparison.Ordinal)
                || !string.Equals(ChartRules.Digits(ClaimText.Cell(visits[0], 1)), ChartRules.Digits(item.Date), StringComparison.Ordinal))
            {
                return null;
            }
            return new VisitExtras(
                ClaimText.Cell(visits[0], 2),
                Rows(Sql.ExtraOrdersSql).Select(row => new OrderLine(ClaimText.Cell(row, 0), ClaimText.Cell(row, 1))).ToList(),
                Rows(Sql.ExtraNotesSql).Select(row => new LineNote(ClaimText.Cell(row, 0), ClaimText.Raw(row, 1) as string ?? "")).ToList(),
                Rows(Sql.ExtraDxSql).Select(row => new VisitDx(ClaimText.Cell(row, 0), ClaimText.Cell(row, 1))).ToList(),
                item.Dx.Where(code => Known(hospital.Db, code, item.Date)).ToList());
        }
        catch (Exception e) when (e is not OutOfMemoryException)
        {
            return null;
        }
    }

    private static bool Known(IBitDb db, string code, string date)
    {
        var args = new Dictionary<string, object?>(StringComparer.Ordinal) { ["@code"] = code, ["@day"] = ChartRules.Digits(date) };
        return ReadOnlyGuard.Query(db, Sql.ExtraKnownDxSql, args, Timeout).Any();
    }
}
