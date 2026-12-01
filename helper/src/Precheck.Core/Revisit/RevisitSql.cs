using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using Precheck.Core.Bit;
using Precheck.Core.Claim;

namespace Precheck.Core.Revisit;

/// <summary>
/// 리비짓 넣기가 비트 DB에 돌리는 문장 전부(허용 목록, spec revisit-sync design.md 4-2). 모두 매개변수를 받는 SELECT 하나이고 비트는 읽기만 한다.
/// 센 접수 = 외래 · WN·HN·TN·PN · OcmRsuYon ≠ 'O' · 이 병원 진료실(Contact.ListSql·Calendar.CalendarSql과 같은 조건).
/// 주민번호는 LEFT(b.PbsResNum,7)로만 읽는다(뒤 6자리는 도우미에도 오지 않음). 주소·집 전화·메모 칸은 읽지 않는다.
/// Bit/Sql.cs 허용 목록 사슬(ReadOnlyGuard · Windows SqlBitDb)에는 TASK-9가 잇는다. 그 전까지 Core는 여기 Require로 막고 IBitDb로 돌린다.
/// 줄바꿈은 "\n"으로 적는다(윈도우 받기 CRLF에서 글이 달라지지 않게).
/// </summary>
public static class RevisitSql
{
    /// <summary>Charts 한 번에 읽는 차트 칸 수(@c00~@c99). 남는 칸은 빈 글('')이다(관문은 글자 매개변수만 받는다).</summary>
    public const int ChartSlots = 100;

    public static readonly TimeSpan ReadTimeout = TimeSpan.FromSeconds(150);

    private const string Counted =
        "c.OcmPatTyp='O' AND c.OcmComStt IN ('WN','HN','TN','PN') AND c.OcmRsuYon<>'O'\n"
        + "  AND EXISTS(SELECT 1 FROM dbo.DepMst d WHERE d.DepCod=c.OcmDepCod AND d.DepHspNum=@hospital\n"
        + "              AND LEFT(c.OcmAcpDtm,8) BETWEEN d.DepAdpDte AND d.DepExpDte)";

    /// <summary>
    /// [차트번호, 기간 안 마지막 접수 날 yyyyMMdd]. 기간(@from ≤ 접수 시각 &lt; @toNext) 센 접수가 있는 차트마다 한 줄, 빈 차트번호는 NULL.
    /// 마지막 날을 함께 읽어 같은 날까지 이미 보낸 차트를 dry에서도 뺀다.
    /// </summary>
    public const string VisitsSql =
        "SELECT NULLIF(RTRIM(c.OcmChtNum),''),MAX(LEFT(c.OcmAcpDtm,8))\n"
        + "FROM dbo.OcmInf c\n"
        + "WHERE c.OcmAcpDtm>=@from AND c.OcmAcpDtm<@toNext AND " + Counted + "\n"
        + "GROUP BY NULLIF(RTRIM(c.OcmChtNum),'')";

    private const string ChartsHead =
        "SELECT RTRIM(b.PbsChtNum),RTRIM(b.PbsPatNam),LEFT(b.PbsResNum,7),RTRIM(b.PbsSexTyp),RTRIM(b.PbsBirDte),RTRIM(b.PbsCelPhn),v.OcmAcpDtm,v.OcmInsCod\n"
        + "FROM dbo.PbsInf b\n"
        + "OUTER APPLY (SELECT TOP 1 c.OcmAcpDtm,c.OcmInsCod FROM dbo.OcmInf c\n"
        + " WHERE c.OcmChtNum=b.PbsChtNum AND c.OcmAcpDtm<@until AND " + Counted + "\n"
        + " ORDER BY c.OcmAcpDtm DESC) v\n"
        + "WHERE LTRIM(RTRIM(b.PbsChtNum))<>'' AND LTRIM(RTRIM(b.PbsChtNum)) IN (";

    /// <summary>
    /// [차트번호, 이름, 주민번호 앞 7자리, 성별, 생일, 휴대폰, 마지막 센 접수 시각, 그 접수 보험]. 차트 100칸(@c00~@c99)의 사람 줄,
    /// 마지막 센 접수는 내일 0시(@until) 전까지(오늘 지금까지 포함).
    /// </summary>
    public static readonly string ChartsSql =
        ChartsHead + string.Join(",", Enumerable.Range(0, ChartSlots).Select(Slot)) + ")";

    private static readonly SqlParam Hospital = new SqlParam("@hospital", SqlParamKind.VarChar, 32);

    private static readonly Dictionary<string, SqlParam[]> Allowed = new Dictionary<string, SqlParam[]>(StringComparer.Ordinal)
    {
        [VisitsSql] = new[] { new SqlParam("@from", SqlParamKind.Char, 12), new SqlParam("@toNext", SqlParamKind.Char, 12), Hospital },
        [ChartsSql] = Enumerable.Range(0, ChartSlots).Select(i => new SqlParam(Slot(i), SqlParamKind.VarChar, 20))
            .Concat(new[] { new SqlParam("@until", SqlParamKind.Char, 12), Hospital }).ToArray(),
    };

    // 비트시트 BitDb.Require의 쓰기 낱말(Sheet.SheetSql과 같음)
    private static readonly string[] Forbidden =
    {
        "INSERT", "UPDATE", "DELETE", "MERGE", "EXEC", "EXECUTE", "DROP", "ALTER", "CREATE", "TRUNCATE", "GRANT", "REVOKE", "DENY",
        "INTO", "BACKUP", "RESTORE", "DBCC", "SHUTDOWN", "KILL", "OPENROWSET", "OPENQUERY", "OPENDATASOURCE", "WAITFOR", "SET",
        "BEGIN", "COMMIT", "ROLLBACK", "DECLARE", "USE", "BULK", "RECONFIGURE", "CHECKPOINT",
    };

    private static readonly Regex LineComment = new Regex("--[^\\n]*", RegexOptions.CultureInvariant);
    private static readonly Regex BlockComment = new Regex("/\\*.*?\\*/", RegexOptions.Singleline | RegexOptions.CultureInvariant);
    private static readonly Regex Quoted = new Regex("N?'([^']|'')*'", RegexOptions.CultureInvariant);
    private static readonly Regex ChartShape = new Regex("^[0-9]{1,20}\\z", RegexOptions.CultureInvariant);
    private static readonly Regex DayShape = new Regex("^[0-9]{8}\\z", RegexOptions.CultureInvariant);

    /// <summary>Charts 차트 칸 이름(@c00~@c99).</summary>
    public static string Slot(int index) => "@c" + index.ToString("00", CultureInfo.InvariantCulture);

    public static IReadOnlyCollection<string> All => Allowed.Keys;

    public static bool IsAllowed(string? sql) => sql != null && Allowed.ContainsKey(sql);

    public static IReadOnlyList<SqlParam> ParametersOf(string? sql)
    {
        if (sql == null || !Allowed.TryGetValue(sql, out var declared)) throw new BitException(BitErrors.ReadFailed);
        return declared;
    }

    /// <summary>허용 목록 문장 · SELECT 하나 · 쓰기 낱말 없음 · 정해 둔 매개변수(이름·개수·글자·길이)만. 아니면 E-BIT-READ-FAILED.</summary>
    public static void Require(string? sql, IReadOnlyDictionary<string, object?>? args)
    {
        if (sql == null || !IsAllowed(sql)) throw new BitException(BitErrors.ReadFailed);
        var text = LineComment.Replace(sql, " ");
        text = BlockComment.Replace(text, " ");
        text = Quoted.Replace(text, "''").Trim();
        if (!text.StartsWith("SELECT", StringComparison.OrdinalIgnoreCase) || text.Contains(";")) throw new BitException(BitErrors.ReadFailed);
        foreach (var word in Forbidden)
        {
            if (Regex.IsMatch(text, "(?<![A-Za-z0-9_@#])" + word + "(?![A-Za-z0-9_])", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant))
            {
                throw new BitException(BitErrors.ReadFailed);
            }
        }
        var declared = ParametersOf(sql);
        if (args == null || args.Count != declared.Count) throw new BitException(BitErrors.ReadFailed);
        foreach (var param in declared)
        {
            if (!args.TryGetValue(param.Name, out var value) || !(value is string given) || given.Length > param.Size) throw new BitException(BitErrors.ReadFailed);
        }
    }

    /// <summary>검사를 지난 문장만 비트 연결로 돌린다. 줄이 300,000을 넘거나 칸이 모자라면 E-BIT-READ-FAILED.</summary>
    public static IReadOnlyList<IReadOnlyList<object?>> Query(IBitDb db, string sql, IReadOnlyDictionary<string, object?> args, int cells)
    {
        if (db == null) throw new ArgumentNullException(nameof(db));
        Require(sql, args);
        var rows = db.Query(sql, args, ReadTimeout);
        if (rows == null || rows.Count > Contact.ContactTargets.MaxRows || rows.Any(row => row == null || row.Count < cells)) throw new BitException(BitErrors.ReadFailed);
        return rows;
    }

    /// <summary>기간(from~to, 한국 날) 센 접수 차트 → 기간 안 마지막 날. 차트번호 꼴(숫자 1~20자리)이 아닌 줄은 뺀다.</summary>
    public static Dictionary<string, string> ReadVisits(IBitDb db, DateTime from, DateTime to, string hospital)
    {
        var args = new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["@from"] = ClaimText.Stamp(from.Date),
            ["@toNext"] = ClaimText.Stamp(to.Date.AddDays(1)),
            ["@hospital"] = hospital,
        };
        var visits = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var row in Query(db, VisitsSql, args, 2))
        {
            var chart = ClaimText.Cell(row, 0);
            var day = ClaimText.Cell(row, 1);
            if (!ChartShape.IsMatch(chart) || !DayShape.IsMatch(day)) continue;
            if (!visits.TryGetValue(chart, out var known) || string.CompareOrdinal(known, day) < 0) visits[chart] = day;
        }
        return visits;
    }

    /// <summary>차트 100개까지의 사람 줄(차트번호 → 줄). today는 한국 오늘(마지막 접수는 내일 0시 전까지).</summary>
    public static Dictionary<string, RevisitPerson> ReadCharts(IBitDb db, IReadOnlyList<string> charts, DateTime today, string hospital)
    {
        if (charts == null) throw new ArgumentNullException(nameof(charts));
        if (charts.Count > ChartSlots) throw new ArgumentException("차트는 100개까지", nameof(charts));
        var args = new Dictionary<string, object?>(StringComparer.Ordinal);
        for (var i = 0; i < ChartSlots; i++) args[Slot(i)] = i < charts.Count ? charts[i] : "";
        args["@until"] = ClaimText.Stamp(today.Date.AddDays(1));
        args["@hospital"] = hospital;

        var people = new Dictionary<string, RevisitPerson>(StringComparer.Ordinal);
        foreach (var row in Query(db, ChartsSql, args, 8))
        {
            var chart = ClaimText.Cell(row, 0);
            if (chart.Length == 0 || people.ContainsKey(chart)) continue;
            people[chart] = new RevisitPerson
            {
                Chart = chart,
                Name = ClaimText.Cell(row, 1),
                Rrn7 = ClaimText.Cell(row, 2),
                Sex = ClaimText.Cell(row, 3),
                Birth = ClaimText.Cell(row, 4),
                Mobile = ClaimText.Cell(row, 5),
                LastVisit = ClaimText.Cell(row, 6),
                Insurance = ClaimText.Cell(row, 7),
            };
        }
        return people;
    }
}
