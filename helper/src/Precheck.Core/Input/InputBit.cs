using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using Precheck.Core.Bit;
using Precheck.Core.Claim;
using Precheck.Core.Registration;

namespace Precheck.Core.Input;

/// <summary>입력하는 동안 비트 DB에서 읽는 빠른 길 재료(memo-input-speed). 읽지 못해도 묶음을 멈추지 않는다: 모르는 것으로 두고 지금 방식으로 한다.</summary>
public interface IInputBit
{
    /// <summary>기간(yyyy-MM-dd, 끝날 포함)의 차트번호(숫자만) → 접수 시각(yyyyMMddHHmm, 시각을 모르면 yyyyMMdd. 옛날 → 최근, 같은 날 둘이면 두 번). 모르면 null.</summary>
    IReadOnlyDictionary<string, IReadOnlyList<string>>? Days(string from, string to);

    /// <summary>그 내원의 청구메모가 비트 DB에서 넣은 글과 같아졌는가(차트번호 · 내원일도 같을 때만). 모르면 false.</summary>
    bool Saved(InputItem item, string text);

    /// <summary>그 내원에 지금 저장된 청구메모와 그 환자의 그날 접수 수(차트번호 · 내원일도 같을 때만). 모르면 null. 견주기에만 쓴다(AC-18306.5 · AC-18302.4).</summary>
    StoredMemo? Stored(InputItem item);
}

/// <summary>비트 DB의 내원 하나. 메모가 비었으면 Text는 빈 글이다.</summary>
public sealed class StoredMemo
{
    public StoredMemo(string text, long sameDayVisits)
    {
        Text = text ?? throw new ArgumentNullException(nameof(text));
        SameDayVisits = sameDayVisits;
    }

    public string Text { get; }

    /// <summary>그 환자의 그날 접수 수(취소된 접수도). 둘 이상이면 어느 내원이 열렸는지 모른다.</summary>
    public long SameDayVisits { get; }
}

/// <summary>
/// 진짜 구현. 볼 때마다 등록 병원을 확인해 열고 바로 닫는다: 입력하는 동안 DB를 붙잡지 않고, 스냅숏 격리면 연 때의 모습만 보이기 때문이다(AC-18304.3).
/// 저장 확인은 실패하면 바로, 0.3초를 두 번 잇달아 넘으면 그 묶음에서 끈다(AC-18304.2): 보통 0.1초인데 가끔 한 번씩 늦는다. 저장된 메모 읽기(Stored)는 덮어쓰기를 막는 일이라 느려도 끄지 않는다. 읽은 글은 견주기만 하고 어디에도 남기지 않는다.
/// </summary>
public sealed class BitInputReads : IInputBit
{
    public const int MaxPeriodDays = 92;
    public const int MaxSavedReadMs = 300;
    public const int MaxSlowRun = 2;

    private const int VisitNumberLength = 10;
    /// <summary>진행 창이 뜨기 전에 읽는다. 없어도 되는 재료라 여는 시간까지 합쳐 오래 붙잡지 않는다(AC-18301.5).</summary>
    private static readonly TimeSpan DaysTimeout = TimeSpan.FromSeconds(5);

    private static readonly TimeSpan SavedTimeout = TimeSpan.FromSeconds(1);

    private readonly BitServices services;
    private readonly IWaitClock clock;
    private bool readFailed;
    private bool savedOff;
    private int slowRun;

    public BitInputReads(BitServices services, IWaitClock? clock = null)
    {
        this.services = services ?? throw new ArgumentNullException(nameof(services));
        this.clock = clock ?? new SystemWaitClock();
    }

    public IReadOnlyDictionary<string, IReadOnlyList<string>>? Days(string from, string to)
    {
        if (!TryDay(from, out var first) || !TryDay(to, out var last) || last < first || (last - first).TotalDays >= MaxPeriodDays) return null;
        var started = clock.NowMs;
        try
        {
            IReadOnlyDictionary<string, long> visits;
            var times = new Dictionary<string, (string First, string Last)>(StringComparer.Ordinal);
            using (var hospital = HospitalGate.Open(services))
            {
                // 여는 데 쓴 시간을 뺀 나머지만 기다린다. SQL 시간 제한은 1초가 가장 짧다
                var left = DaysTimeout - TimeSpan.FromMilliseconds(clock.NowMs - started);
                if (left < TimeSpan.FromSeconds(1)) return null;
                visits = InputBatch.ReadVisits(hospital.Db, first, last, left, times);
            }
            var days = new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal);
            // 접수 시각은 목록 자리를 셈하는 데만 쓴다(AC-18307.1). 그날 것이 아니거나 모르면 날짜만 담는다
            IEnumerable<string> Arrivals(string key, string day, int count)
            {
                var (early, late) = times.TryGetValue(key, out var known) ? known : ("", "");
                bool OfDay(string at) => at.Length == 12 && at.StartsWith(day, StringComparison.Ordinal);
                // 세 번 넘게 온 날의 가운데 시각은 모르므로 첫 시각으로 둔다
                return Enumerable.Range(0, count).Select(n => !OfDay(early) || !OfDay(late) ? day : n > 0 && n == count - 1 ? late : early);
            }
            foreach (var patient in visits.Select(visit => (Key: visit.Key.Split('|'), Count: visit.Value)).GroupBy(visit => visit.Key[0], StringComparer.Ordinal))
            {
                days[patient.Key] = patient
                    .OrderBy(visit => visit.Key[1], StringComparer.Ordinal)
                    .SelectMany(visit => Arrivals(visit.Key[0] + "|" + visit.Key[1], visit.Key[1], (int)Math.Max(0, Math.Min(visit.Count, 1000))))
                    .ToList();
            }
            return days;
        }
        catch (Exception e) when (e is not OutOfMemoryException)
        {
            return null;
        }
    }

    public bool Saved(InputItem item, string text)
    {
        if (savedOff) return false;
        var started = clock.NowMs;
        // 띄어쓰기만 고치는 바꾸기에서 옛 글을 저장된 것으로 보지 않게, 다듬지 않은 값을 글자 그대로 견준다
        var saved = Read(item, out var raw, out _) && MemoCompare.Matches(raw, text);
        slowRun = clock.NowMs - started > MaxSavedReadMs ? slowRun + 1 : 0;
        if (slowRun >= MaxSlowRun) savedOff = true;
        return saved;
    }

    public StoredMemo? Stored(InputItem item) => Read(item, out var raw, out var visits) ? new StoredMemo(raw ?? "", visits) : null;

    /// <summary>그 내원에 저장된 메모(다듬지 않은 값, 없으면 null). 차트번호 · 내원일이 같은 내원 하나가 아니거나 못 읽으면 false다.</summary>
    private bool Read(InputItem item, out string? raw, out long visits)
    {
        if (item == null) throw new ArgumentNullException(nameof(item));
        raw = null;
        visits = 0;
        if (readFailed || !IsVisitNumber(item.VisitKey)) return false;
        try
        {
            using var hospital = HospitalGate.Open(services);
            var args = new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["@visit"] = item.VisitKey.PadLeft(VisitNumberLength),
                ["@hospital"] = hospital.Registration.Scope,
            };
            var rows = ReadOnlyGuard.Query(hospital.Db, Sql.SavedMemoSql, args, SavedTimeout);
            if (rows.Count != 1
                || !string.Equals(ChartRules.Digits(ClaimText.Cell(rows[0], 0)), ChartRules.Digits(item.Chart), StringComparison.Ordinal)
                || !string.Equals(ChartRules.Digits(ClaimText.Cell(rows[0], 1)), ChartRules.Digits(item.Date), StringComparison.Ordinal))
            {
                return false;
            }
            raw = ClaimText.Raw(rows[0], 2) as string;
            visits = ClaimText.Long(rows[0], 3);
            return true;
        }
        catch (Exception e) when (e is not OutOfMemoryException)
        {
            readFailed = true;
            return false;
        }
    }

    /// <summary>비트 내원번호의 모양. OcmNum(char 10)은 앞을 빈칸으로 채운 숫자이고, 화면에서 온 열쇠는 빈칸을 뗀 숫자다. 다른 모양이면 DB에서 찾을 수 없다.</summary>
    private static bool IsVisitNumber(string key) => key.Length > 0 && key.Length <= VisitNumberLength && key.All(c => c >= '0' && c <= '9');

    private static bool TryDay(string text, out DateTime day) =>
        DateTime.TryParseExact(text, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out day);
}
