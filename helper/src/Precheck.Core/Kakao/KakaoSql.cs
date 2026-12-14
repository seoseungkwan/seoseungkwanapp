using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using Precheck.Core.Bit;
using Precheck.Core.Claim;

namespace Precheck.Core.Kakao;

/// <summary>비트 사람 한 줄. 번호는 도우미 안에서만 쓰고 답에는 가린 글만 싣는다.</summary>
public sealed class KakaoPerson
{
    public string Name { get; set; } = "";

    /// <summary>휴대폰 칸(PbsCelPhn).</summary>
    public string Mobile { get; set; } = "";

    /// <summary>집 전화 칸(PbsPhnNum).</summary>
    public string Home { get; set; } = "";

    /// <summary>같은 차트번호의 다른 줄과 이름이나 휴대폰이 다르다. 환자에게 보내기(KakaoLive)만 본다.</summary>
    public bool Mixed { get; set; }
}

/// <summary>
/// 카톡알림이 비트 DB에 돌리는 문장 하나(허용 목록, spec kakao-alimtalk AC-11314.1, design.md 3-6). 매개변수를 받는 SELECT이고 비트는 읽기만 한다.
/// 차트번호·이름·휴대폰·집 전화만 읽는다. 비트 차트번호는 앞에 빈칸이 있어(char 14 오른쪽 맞춤) LTRIM(RTRIM())으로 떼어 견준다.
/// 진짜 비트에서 돌려면 Bit/Sql.cs 허용 목록 사슬(IsAllowed·ParametersOf)에 이 클래스를 이어야 한다.
/// 줄바꿈은 "\n"으로 적는다(윈도우 받기 CRLF에서 글이 달라지지 않게).
/// </summary>
public static class KakaoSql
{
    /// <summary>한 번에 읽는 차트 칸 수(@c00~@c99). 남는 칸은 빈 글이다.</summary>
    public const int ChartSlots = 100;

    public static readonly TimeSpan ReadTimeout = TimeSpan.FromSeconds(60);

    /// <summary>[차트번호, 이름, 휴대폰, 집 전화].</summary>
    public static readonly string PeopleSql =
        "SELECT LTRIM(RTRIM(b.PbsChtNum)),RTRIM(b.PbsPatNam),RTRIM(b.PbsCelPhn),RTRIM(b.PbsPhnNum)\n"
        + "FROM dbo.PbsInf b\n"
        + "WHERE LTRIM(RTRIM(b.PbsChtNum))<>'' AND LTRIM(RTRIM(b.PbsChtNum)) IN (" + string.Join(",", Enumerable.Range(0, ChartSlots).Select(Slot)) + ")";

    private static readonly Dictionary<string, SqlParam[]> Allowed = new Dictionary<string, SqlParam[]>(StringComparer.Ordinal)
    {
        [PeopleSql] = Enumerable.Range(0, ChartSlots).Select(i => new SqlParam(Slot(i), SqlParamKind.VarChar, 20)).ToArray(),
    };

    public static string Slot(int index) => "@c" + index.ToString("00", CultureInfo.InvariantCulture);

    public static IReadOnlyCollection<string> All => Allowed.Keys;

    public static bool IsAllowed(string? sql) => sql != null && Allowed.ContainsKey(sql);

    public static IReadOnlyList<SqlParam> ParametersOf(string? sql)
    {
        if (sql == null || !Allowed.TryGetValue(sql, out var declared)) throw new BitException(BitErrors.ReadFailed);
        return declared;
    }

    /// <summary>허용 목록 문장 그대로 · 정해 둔 매개변수(이름·개수·글자·길이)만. 아니면 E-BIT-READ-FAILED.</summary>
    public static void Require(string? sql, IReadOnlyDictionary<string, object?>? args)
    {
        var declared = ParametersOf(sql);
        if (args == null || args.Count != declared.Count) throw new BitException(BitErrors.ReadFailed);
        foreach (var param in declared)
        {
            if (!args.TryGetValue(param.Name, out var value) || !(value is string given) || given.Length > param.Size) throw new BitException(BitErrors.ReadFailed);
        }
    }

    /// <summary>차트 100개까지의 사람 줄(차트번호 → 줄, 같은 차트가 둘이면 첫 줄이고, 이름이나 휴대폰이 다르면 Mixed). 빈 목록이면 비트를 읽지 않는다.</summary>
    public static Dictionary<string, KakaoPerson> Read(IBitDb db, IReadOnlyList<string> charts)
    {
        if (db == null) throw new ArgumentNullException(nameof(db));
        if (charts == null) throw new ArgumentNullException(nameof(charts));
        if (charts.Count > ChartSlots) throw new ArgumentException("차트는 100개까지", nameof(charts));
        var people = new Dictionary<string, KakaoPerson>(StringComparer.Ordinal);
        if (charts.Count == 0) return people;

        var args = new Dictionary<string, object?>(StringComparer.Ordinal);
        for (var i = 0; i < ChartSlots; i++) args[Slot(i)] = i < charts.Count ? charts[i] : "";
        Require(PeopleSql, args);
        var rows = db.Query(PeopleSql, args, ReadTimeout);
        if (rows == null || rows.Count > Contact.ContactTargets.MaxRows || rows.Any(row => row == null || row.Count < 4)) throw new BitException(BitErrors.ReadFailed);
        foreach (var row in rows)
        {
            var chart = ClaimText.Cell(row, 0);
            if (chart.Length == 0) continue;
            var person = new KakaoPerson { Name = ClaimText.Cell(row, 1), Mobile = ClaimText.Cell(row, 2), Home = ClaimText.Cell(row, 3) };
            if (!people.TryGetValue(chart, out var first)) people[chart] = person;
            else if (first.Name != person.Name || KakaoPhones.MobileOf(first.Mobile, first.Home) != KakaoPhones.MobileOf(person.Mobile, person.Home)) first.Mixed = true;
        }
        return people;
    }
}
