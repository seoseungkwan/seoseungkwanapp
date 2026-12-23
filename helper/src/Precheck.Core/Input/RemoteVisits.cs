using System;
using System.Collections.Generic;
using System.Linq;
using Precheck.Core.Bit;
using Precheck.Core.Claim;

namespace Precheck.Core.Input;

/// <summary>
/// 폰 묶음(remote) 사람의 내원 확인(spec phone-memo AC-19110.3). 폰 묶음은 PC 앞에 사람이 없다: 폰이 서명한 것은 내원번호 · 넣을 글뿐이고 도우미는 차트번호 · 이름 · 날짜로 환자를 연다.
/// 그래서 그 내원번호가 등록한 병원 범위 안에서 비트에 하나 있고 그 차트번호 · 내원일과 같을 때만 연다. 내원번호 모양이 아니거나 · 줄이 하나가 아니거나 · 차트번호나 날짜가 다르거나 ·
/// 읽지 못하면(확인할 수 없음) 그 사람은 열지도 쓰지도 않고 확인 필요("차트를 열지 못함 · PC에서 확인", 시안 ⑦ 글)로 둔다. 입력 기록은 바꾸지 않는다.
/// 읽은 값은 견주기만 하고 답 · 기록에 싣지 않는다. PC 확인 창 길(remote 아님)은 부르지 않는다.
/// </summary>
internal static class RemoteVisits
{
    /// <summary>내원을 확인하지 못한 폰 묶음 사람의 결과 글(시안 ⑦ "차트를 열지 못함 · PC에서 확인").</summary>
    public const string NotMatched = "차트를 열지 못함 · PC에서 확인";

    private const int VisitNumberLength = 10;
    private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(5);

    /// <summary>열면 안 되는 사람의 내원 열쇠. scope는 등록한 병원 범위다.</summary>
    public static HashSet<string> Unmatched(IBitDb db, string scope, IReadOnlyList<InputItem> items)
    {
        if (db == null) throw new ArgumentNullException(nameof(db));
        if (items == null) throw new ArgumentNullException(nameof(items));
        var unmatched = new HashSet<string>(StringComparer.Ordinal);
        foreach (var item in items)
        {
            if (!Matches(db, scope, item)) unmatched.Add(item.VisitKey);
        }
        return unmatched;
    }

    /// <summary>확인하지 못한 사람의 결과 줄(받은 차례대로).</summary>
    public static IReadOnlyList<InputResult> Lines(IReadOnlyList<InputItem> items, HashSet<string> unmatched) =>
        items.Where(item => unmatched.Contains(item.VisitKey)).Select(item => new InputResult(item.VisitKey, InputResults.Check, NotMatched)).ToList();

    private static bool Matches(IBitDb db, string scope, InputItem item)
    {
        var key = item.VisitKey;
        if (key.Length == 0 || key.Length > VisitNumberLength || key.Any(c => c < '0' || c > '9')) return false;
        var chart = ChartRules.Digits(item.Chart);
        var day = ChartRules.Digits(item.Date);
        if (chart.Length == 0 || day.Length == 0) return false;
        try
        {
            var args = new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["@visit"] = key.PadLeft(VisitNumberLength),
                ["@hospital"] = scope,
            };
            var rows = ReadOnlyGuard.Query(db, Sql.ExtraVisitSql, args, Timeout);
            return rows.Count == 1
                && string.Equals(ChartRules.Digits(ClaimText.Cell(rows[0], 0)), chart, StringComparison.Ordinal)
                && string.Equals(ChartRules.Digits(ClaimText.Cell(rows[0], 1)), day, StringComparison.Ordinal);
        }
        catch (Exception e) when (e is not OutOfMemoryException)
        {
            return false;
        }
    }
}
