using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace ErpAuto.Uis;

// 웹 src/lib/erp/uisDay.ts · uisCells.ts · uisText.ts 그대로: 의사랑 하루치 + 코드 설정 → ERP 마감일지 131칸과 '확인할 것' (spec erp-auto AC-17005.1 · AC-17005.4).
// 칸 자리 글자 · 차례는 ERP 화면 글자라 바꾸지 않는다. 숫자만 다룬다

/** ERP 칸 자리: 업무일지 1 box/row · 업무일지 2 card/row/col · 업무일지 2 낱칸 field */
public sealed class Where
{
    private Where(int j, string? box, string? card, string? row, string? col, string? field)
    {
        J = j; Box = box; Card = card; Row = row; Col = col; Field = field;
    }

    public int J { get; }
    public string? Box { get; }
    public string? Card { get; }
    public string? Row { get; }
    public string? Col { get; }
    public string? Field { get; }

    public static Where One(string box, string row) => new Where(1, box, null, row, null, null);
    public static Where Two(string card, string row, string col) => new Where(2, null, card, row, col, null);
    public static Where Of(string field) => new Where(2, null, null, null, null, field);

    /** 웹 whereKey와 같은 짝 */
    public string Key => J == 1 ? "1\u0001" + Box + "\u0001" + Row : Field != null ? "2\u0001" + Field : "2\u0001" + Card + "\u0001" + Row + "\u0001" + Col;

    public JsonObject ToJson() =>
        J == 1 ? new JsonObject { ["j"] = 1, ["box"] = Box, ["row"] = Row }
        : Field != null ? new JsonObject { ["j"] = 2, ["field"] = Field }
        : new JsonObject { ["j"] = 2, ["card"] = Card, ["row"] = Row, ["col"] = Col };
}

/** 칸 하나: 값(쉼표 없는 정수 글자) 또는 비운 까닭(none · unpicked · missing) */
public sealed class PlannedCell
{
    public PlannedCell(Where where, string? value, string? why)
    {
        Where = where; Value = value; Why = why;
    }

    public Where Where { get; }
    public string? Value { get; }
    public string? Why { get; }

    public JsonObject ToJson()
    {
        var o = new JsonObject { ["where"] = Where.ToJson(), ["value"] = Value };
        if (Value == null) o["why"] = Why;
        return o;
    }
}

/** 의사랑 하루: 그날 읽은 엑셀을 종류마다 하나씩 */
public sealed class UisDay
{
    public UisDay(string date, IReadOnlyDictionary<string, ErpUisRead> reads)
    {
        Date = date;
        Reads = reads;
    }

    public string Date { get; }
    public IReadOnlyDictionary<string, ErpUisRead> Reads { get; }

    public IncomeRead? Income => Get<IncomeRead>("income");
    public RxRead? Rx => Get<RxRead>("rx");
    public VisitsRead? Visits => Get<VisitsRead>("visits");
    public VisitPatientsRead? VisitPatients => Get<VisitPatientsRead>("visitPatients");
    public RsvRead? Rsv => Get<RsvRead>("rsv");
    public RsvPatientsRead? RsvPatients => Get<RsvPatientsRead>("rsvPatients");

    private T? Get<T>(string kind) where T : ErpUisRead => Reads.TryGetValue(kind, out var read) ? read as T : null;

    /** 웹 uisDays: 엑셀이 있는 날(날짜 차례). 같은 날 같은 종류가 둘이면 뒤엣것 */
    public static List<UisDay> Of(IEnumerable<ErpUisRead> reads)
    {
        var days = new Dictionary<string, Dictionary<string, ErpUisRead>>(StringComparer.Ordinal);
        var order = new List<string>();
        foreach (var read in reads)
        {
            if (!days.TryGetValue(read.Date, out var day))
            {
                day = new Dictionary<string, ErpUisRead>(StringComparer.Ordinal);
                days[read.Date] = day;
                order.Add(read.Date);
            }
            day[read.Kind] = read;
        }
        return order.OrderBy(d => d, StringComparer.Ordinal).Select(d => new UisDay(d, days[d])).ToList();
    }

    public static UisDay FromJson(JsonElement e)
    {
        var reads = new Dictionary<string, ErpUisRead>(StringComparer.Ordinal);
        foreach (var p in e.GetProperty("reads").EnumerateObject()) reads[p.Name] = ErpUisRead.FromJson(p.Value);
        return new UisDay(e.GetProperty("date").GetString() ?? "", reads);
    }
}

/** 설정 화면 코드 목록 한 줄 */
public sealed class UisCodeRow
{
    public UisCodeRow(string code, string? name, double qty, long amount)
    {
        Code = code; Name = name; Qty = qty; Amount = amount;
    }

    public string Code { get; }
    public string? Name { get; }
    public double Qty { get; }
    public long Amount { get; }

    public JsonObject ToJson() => new JsonObject { ["code"] = Code, ["name"] = Name, ["qty"] = Json.Num(Qty), ["amount"] = Amount };
}

public static class UisCodes
{
    public const int Limit = 2000;

    /** 웹 uisCodes: 코드마다 이름(처음 나온 것) · 총투여량 합 · 총액 합. 총액 큰 차례(같으면 코드 글자 차례). joined = 끊긴 코드를 맞춘 글자 한 줄로(AC-17004.7, 웹에 없음) */
    public static List<UisCodeRow> Of(IEnumerable<ErpUisRead> reads, int limit = Limit, bool joined = false)
    {
        var byCode = new Dictionary<string, UisCodeRow>(StringComparer.Ordinal);
        var order = new List<string>();
        foreach (var rx in reads.OfType<RxRead>())
        {
            foreach (var row in rx.Rows)
            {
                var code = joined ? UisSettings.CodeKey(row.Code) : row.Code;
                if (!byCode.TryGetValue(code, out var before))
                {
                    order.Add(code);
                    byCode[code] = new UisCodeRow(code, row.Name, row.Qty, row.Amount);
                }
                else byCode[code] = new UisCodeRow(code, before.Name ?? row.Name, Calc.AddQty(before.Qty, row.Qty), before.Amount + row.Amount);
            }
        }
        return order.Select(c => byCode[c]).OrderByDescending(r => r.Amount).ThenBy(r => r.Code, StringComparer.Ordinal).Take(limit).ToList();
    }

    /** 전부 가져오기 · 엑셀 불러오기 한 번의 한도(관 답 1MiB 안, AC-17015.10) */
    public const int AllLimit = 5000;
    public const int NameMax = 40;

    /** 받은 표를 모두 합친 코드(총액 큰 차례 5,000개, 이름 40자). cut = 넘어서 뺀 수 */
    public static List<UisCodeRow> All(IEnumerable<ErpUisRead> reads, out int cut)
    {
        var rows = Of(reads, int.MaxValue, joined: true);
        cut = Math.Max(0, rows.Count - AllLimit);
        return rows.Take(AllLimit).Select(r => r.Name != null && r.Name.Length > NameMax ? new UisCodeRow(r.Code, r.Name.Substring(0, NameMax), r.Qty, r.Amount) : r).ToList();
    }
}

internal static class Calc
{
    private const double Micro = 1_000_000;
    private const double MaxSafe = 9007199254740991;

    /** 웹 Math.round(반 올림은 +쪽) */
    public static double Round(double x) => Math.Floor(x + 0.5);

    /** 웹 addQty: 소수 여섯 자리까지 오차 없이 */
    public static double AddQty(double a, double b)
    {
        double micro = Round(a * Micro) + Round(b * Micro);
        return IsSafeInteger(micro) ? micro / Micro + 0 : a + b;
    }

    public static bool IsSafeInteger(double n) => !double.IsNaN(n) && !double.IsInfinity(n) && n == Math.Floor(n) && Math.Abs(n) <= MaxSafe;

    /** 웹 usable: 0 이상 안전한 정수만 */
    public static double? Usable(double? n) => n.HasValue && IsSafeInteger(n.Value) && n.Value >= 0 ? n : null;

    public static string Text(double n) => ((long)n).ToString(CultureInfo.InvariantCulture);

    /** 웹 toLocaleString('ko-KR') — 정수 천 단위 쉼표 */
    public static string Count(double n) => ((long)n).ToString("#,0", CultureInfo.InvariantCulture);

    private static readonly Regex Spaces = new Regex(@"\s+", RegexOptions.CultureInvariant);

    /** 웹 rxCodeOf */
    public static string RxCode(string? text) => text == null ? "" : Spaces.Replace(text, " ").Trim().ToUpperInvariant();

    public static string Squeeze(string text) => Spaces.Replace(text, " ").Trim();
}

public static class UisCells
{
    private static readonly (string Row, string Key)[] CareRows =
    {
        ("씨암", "carm"), ("SONO", "sono"), ("도수상담", "manualConsult"), ("도수치료", "manual"), ("충격파(체충)", "eswt"),
        ("관절조영술", "arthro"), ("리푸스", "lipus"), ("손발톱케어", "nail"), ("CT", "ct"), ("수술", "surgery"),
    };
    private static readonly (string Row, string? Key)[] MoneyRows =
    {
        ("외래 총매출", "total"), ("청구액(-)", "insurer"), ("미수입금(+)", null), ("미수발생(-)", null), ("비급여", "noncovered"), ("감액", null),
        ("장애인기금(-)", null), ("진료수납액", "received"), ("카드수납액(-)", "card"), ("현금수납액(-)", "cash"), ("계좌이체액(-)", null), ("현불/환불(-)", null),
    };
    private static readonly string[] InpatientRows = { "청구", "비급여", "본인부담금", "수납액" };
    private static readonly string[] RsvRows = { "주사", "경과", "도수", "충격파", "진료예약", "기타(수액,드레싱등)" };
    private static readonly string[] RsvCols = { "총갯수", "내원", "변경", "취소" };
    private static readonly string[] CountRows = { "씨암(주사)", "SONO(주사)", "관절조영", "도수", "충격파" };
    private static readonly string[] AgeRows = { "10대미만", "10대", "20대", "30대", "40대", "50대", "60대", "70대", "80대", "90대" };
    private static readonly (string Row, string Key)[] SalesRows = { ("씨암", "carm"), ("SONO", "sono"), ("관절조영", "arthro"), ("도수", "manual"), ("충격파", "eswt"), ("물리치료", "pt") };
    private const string TreatCard = "치료별 신환/90일초진/재진 건수";

    internal static readonly string[] Kinds = { "income", "rx", "visits", "visitPatients", "rsv", "rsvPatients" };
    private static readonly IReadOnlyDictionary<string, string> ReportNames = new Dictionary<string, string>
    {
        ["income"] = "일일수입통계", ["rx"] = "기간별처방통계", ["visits"] = "내원일별환자현황 위쪽 표",
        ["visitPatients"] = "내원일별환자현황 아래쪽 표", ["rsv"] = "예약환자통계 위쪽 표", ["rsvPatients"] = "예약환자통계 아래쪽 표",
    };

    private sealed class Cell
    {
        public Cell(Where where, string? value, string? why, string? absent = null, string? unread = null, string? because = null)
        {
            Where = where; Value = value; Why = why; Absent = absent; Unread = unread; Because = because;
        }

        public Where Where { get; }
        public string? Value { get; }
        public string? Why { get; }
        public string? Absent { get; }
        public string? Unread { get; }
        /** 고른 코드 때문에 비운 칸의 이름과 까닭(직접 넣을 칸 글, AC-17005.6 · 17024.10) */
        public string? Because { get; }
    }

    private sealed class PlanState
    {
        public List<Cell> Cells { get; } = new List<Cell>();
        public List<string> Fractions { get; } = new List<string>();
        public bool NegativeAgain { get; set; }
        public bool NegativeNoFee { get; set; }
    }

    private static bool Found(ErpUisRead? read, params string[] names) => read != null && !names.Any(n => read.Columns.Contains(n));

    private static (double? People, double? Fresh) VisitsOf(UisDay day)
    {
        if (day.Visits != null) return (day.Visits.People, day.Visits.Fresh);
        var vp = day.VisitPatients;
        return (vp != null && Found(vp, "차트번호") ? vp.Rows : (double?)null, vp != null && Found(vp, "차트번호", "신규환자") ? vp.Fresh : (double?)null);
    }

    /** 웹 uisPeople: 그날 내원 환자 합계. 0이면 진료 0건인 날, 모르면 null */
    public static double? People(UisDay day) => Calc.Usable(VisitsOf(day).People);

    /** treats: 치료별 신환 · 신환주사 칸도 계획한다(REQ-17025, 트레이만). 아니면 웹과 같은 계획 */
    private static PlanState PlanOf(UisDay day, UisErpSettings s, bool treats = false)
    {
        var plan = new PlanState();
        var income = day.Income;
        var rx = day.Rx;
        var visits = day.Visits;
        var visitPatients = day.VisitPatients;
        var rsvPatients = day.RsvPatients;
        var fractions = new HashSet<string>(StringComparer.Ordinal);

        void None(Where where) => plan.Cells.Add(new Cell(where, null, "none"));
        void Put(Where where, double? value, string? absent, string report, bool picked = true, string? because = null)
        {
            if (!picked) plan.Cells.Add(new Cell(where, null, "unpicked"));
            else if (absent != null) plan.Cells.Add(new Cell(where, null, null, absent: absent));
            else if (Calc.Usable(value) == null) plan.Cells.Add(new Cell(where, null, null, unread: report, because: because));
            else plan.Cells.Add(new Cell(where, Calc.Text(value!.Value), null));
        }
        string? Need(string kind) => day.Reads.ContainsKey(kind) ? null : kind;

        var lines = new Dictionary<string, RxLine>(StringComparer.Ordinal);
        // 의사랑이 끊어 적은 코드(CRYO*ESWT10 00)도 같은 코드로 더한다(AC-17004.7, 웹과 다른 한 가지)
        foreach (var row in rx?.Rows ?? (IReadOnlyList<RxLine>)Array.Empty<RxLine>())
        {
            var code = UisSettings.CodeKey(row.Code);
            lines[code] = lines.TryGetValue(code, out var same)
                ? new RxLine(code, same.Name ?? row.Name, Calc.AddQty(same.Qty, row.Qty), same.Amount + row.Amount, same.Unread || row.Unread, same.UnreadQty || row.UnreadQty, same.Zero || row.Zero || same.Amount == 0 || row.Amount == 0)
                : row;
        }
        List<string> CodesOf(IReadOnlyDictionary<string, List<string>> groups, string key) =>
            groups.TryGetValue(key, out var codes) ? codes.Select(UisSettings.CodeKey).Distinct(StringComparer.Ordinal).ToList() : new List<string>();
        // 규칙이 있는 줄 · 코드의 뺄 수: 규칙이 없으면 0, 못 알아냈거나 총투여량 안에 없는 수면 null(AC-17024.9 · 17024.10)
        var ruled = new HashSet<string>(s.Rules.Select(r => r.Key + "|" + UisSettings.CodeKey(r.Code)), StringComparer.Ordinal);
        double? OutOf(string key, string code, RxLine line)
        {
            if (!ruled.Contains(key + "|" + code)) return 0;
            var found = rx!.Excluded?.Where(x => x.Key == key && UisSettings.CodeKey(x.Code) == code).ToList();
            var qty = found != null && found.Count == 1 ? found[0].Qty : null;
            return qty >= 0 && qty <= line.Qty ? qty : null;
        }
        bool Counted(string key) => CodesOf(s.Counts, key).Count > 0;
        bool Sold(string key) => CodesOf(s.Sales, key).Count > 0;
        double? CountOf(string key, out string? why)
        {
            why = null;
            if (!Found(rx, "코드", "총투여량")) return null;
            double sum = 0;
            foreach (var code in CodesOf(s.Counts, key))
            {
                if (!lines.TryGetValue(code, out var line)) continue;
                var minus = OutOf(key, code, line);
                if (line.UnreadQty) why = NoQty;
                else if (minus == null) why ??= NoRule;
                else sum = Calc.AddQty(sum, Calc.AddQty(line.Qty, -minus.Value));
            }
            if (why != null) return null;
            if (sum != Math.Floor(sum) || double.IsInfinity(sum)) fractions.Add(key);
            return Calc.Usable(sum);
        }
        // 표에 있는데 0원이거나 못 읽은 줄이 섞인 코드(AC-17005.5, 웹과 다른 한 가지 — 여기는 사람이 안 보고 넣는다):
        // 코드 줄 총액 합이 0보다 크고, 합계 줄이 있으면 그 합과 같고 없으면 0이라고 적힌 줄일 때만 믿는다
        bool Trusted(RxLine line)
        {
            var all = rx!.Rows.Sum(r => (double)r.Amount);
            return all > 0 && (rx.Sum != null ? all == rx.Sum : !line.Unread);
        }
        double? SalesOf(string key, out string? why)
        {
            why = null;
            if (!Found(rx, "코드", "총액")) return null;
            double total = 0;
            foreach (var code in CodesOf(s.Sales, key))
            {
                if (!lines.TryGetValue(code, out var line)) continue;
                if ((line.Amount == 0 || line.Zero || line.Unread) && !Trusted(line)) why = NoAmount;
                else if (LeftAmount(line, OutOf(key, code, line)) is long won) total += won;
                else why ??= NoRule;
            }
            return why == null ? total : (double?)null;
        }

        // 업무일지 1 환자현황
        const string box = "환자현황";
        var (people, fresh) = VisitsOf(day);
        string? visitAbsent = visits == null ? Need("visitPatients") : null;
        string visitReport = visits == null ? "visitPatients" : "visits";
        bool ptPicked = Counted("ptVisit");
        string? ptWhy = null;
        double? ptVisit = ptPicked ? CountOf("ptVisit", out ptWhy) : 0;
        double? again = income?.Again;
        double? rest = again == null || ptVisit == null ? null : again - ptVisit;
        double? first = income?.First;
        double? noFee = people == null || first == null || again == null ? null : people - (first + again);
        Put(Where.One(box, "신환"), fresh, visitAbsent, visitReport);
        None(Where.One(box, "90일초진"));
        Put(Where.One(box, "재진"), rest, Need("income") ?? (ptPicked ? Need("rx") : null), "income", because: again == null || ptWhy == null ? null : "재진" + ptWhy);
        Put(Where.One(box, "물리치료내원"), ptVisit, Need("rx"), "rx", ptPicked, ptWhy == null ? null : "물리치료내원" + ptWhy);
        Put(Where.One(box, "진찰료 산정안함"), noFee, Need("income") ?? visitAbsent, "income");
        Put(Where.One(box, "합계"), people, visitAbsent, visitReport);

        // 업무일지 1 진료 · 치료현황 · 외래 수입 · 입원수입
        void CountCell(Where where, string key)
        {
            string? why = null;
            var count = Counted(key) ? CountOf(key, out why) : null;
            Put(where, count, Need("rx"), "rx", Counted(key), why == null ? null : UisSettings.GroupNames[key] + why);
        }
        foreach (var (row, key) in CareRows) CountCell(Where.One("진료 · 치료현황", row), key);
        foreach (var (row, key) in MoneyRows)
        {
            var where = Where.One("외래 수입", row);
            if (key == null) None(where);
            else Put(where, MoneyOf(income, key), Need("income"), "income");
        }
        foreach (var row in InpatientRows) None(Where.One("입원수입", row));

        // 업무일지 2 예약: 종류별 줄은 의사랑에 없고 실예약환자수만
        foreach (var row in RsvRows) foreach (var col in RsvCols) None(Where.Two("예약", row, col));
        Put(Where.Two("예약", "실예약환자수", "총갯수"), Found(rsvPatients, "차트번호") ? rsvPatients!.People : (double?)null, Need("rsvPatients"), "rsvPatients");

        // 업무일지 2 치료별 건수
        string Named(string key) => Calc.Squeeze(s.EtcNames[key]);
        string EtcRow(string key) => Named(key).Length > 0 ? Named(key) : UisSettings.GroupNames[key];
        var counted = Found(rx, "코드", "총투여량");
        foreach (var (row, key) in CountRows.Zip(RxTreats.CountKeys, (row, key) => (row, key)).Concat(UisSettings.EtcKeys.Select(key => (EtcRow(key), key))))
        {
            var treat = rx?.Treats?.FirstOrDefault(t => t.Key == key);
            void Treat(string col, long? n)
            {
                var where = Where.Two(TreatCard, row, col);
                if (treats) Put(where, counted ? n : null, Need("rx"), "rx", RxTreats.Picked(s, key), row + " 신환 · 재진" + NoPatient);
                else None(where);
            }
            Treat("신환", treat?.Fresh);
            None(Where.Two(TreatCard, row, "90일초진"));
            Treat("재진", treat?.Rest);
        }

        // 업무일지 2 연령별
        var bands = Found(visitPatients, "차트번호", "주민등록번호", "신규환자") ? visitPatients!.Bands : null;
        for (int i = 0; i < AgeRows.Length; i++)
        {
            const string card = "연령별 신환/90일초진/재진";
            Put(Where.Two(card, AgeRows[i], "신환"), bands?[i].Fresh, Need("visitPatients"), "visitPatients");
            None(Where.Two(card, AgeRows[i], "90일초진"));
            Put(Where.Two(card, AgeRows[i], "재진"), bands?[i].Rest, Need("visitPatients"), "visitPatients");
        }

        // 업무일지 2 운영 지표 · 치료별 매출
        void SalesCell(Where where, string key, bool picked)
        {
            var sales = SalesOf(key, out var why);
            Put(where, sales, Need("rx"), "rx", picked, why == null ? null : (where.Field ?? where.Row + " 매출") + why);
        }
        SalesCell(Where.Of("도수 총금액"), "manual", Sold("manual"));
        SalesCell(Where.Of("충격파 총금액"), "eswt", Sold("eswt"));
        CountCell(Where.Of("ESWT Standard"), "eswtStd");
        CountCell(Where.Of("ESWT Radial"), "eswtRadial");
        None(Where.Of("주사1회환자"));
        void Shots(string field, double? n)
        {
            if (treats) Put(Where.Of(field), counted ? n : null, Need("rx"), "rx", RxTreats.ShotKeys.Any(k => RxTreats.Picked(s, k)), n == null || !counted ? "신환주사" + NoPatient : field + "(총투여량이 소수)");
            else None(Where.Of(field));
        }
        Shots("신환주사환자", rx?.Injection?.Fresh);
        Shots("신환주사건수", rx?.Injection?.Qty);
        foreach (var (row, key) in SalesRows) SalesCell(Where.Two("치료별 매출", row, "금액(원)"), key, Sold(key));
        foreach (var key in UisSettings.EtcKeys) SalesCell(Where.Two("치료별 매출", EtcRow(key), "금액(원)"), key, Sold(key) && Named(key).Length > 0);

        plan.Fractions.AddRange(UisSettings.CountKeys.Where(fractions.Contains));
        plan.NegativeAgain = rest != null && rest < 0;
        plan.NegativeNoFee = noFee != null && noFee < 0;
        return plan;
    }

    private const string NoQty = "(총투여량 못 읽음)";
    private const string NoAmount = "(총액 못 읽음)";
    private const string NoRule = "(같이 있는 처방 못 읽음)";
    private const string NoPatient = "(환자 줄 못 읽음)";

    /** 뺄 수를 뺀 총액(AC-17024.9): 하나 값(총액 ÷ 총투여량)과 뺄 금액이 원 단위일 때만. 못 셈하면 null */
    private static long? LeftAmount(RxLine line, double? minus)
    {
        if (minus == null) return null;
        if (minus == 0) return line.Amount;
        if (line.UnreadQty) return null;
        if (minus == line.Qty) return 0;
        var qty = (decimal)line.Qty;
        if (line.Amount % qty != 0) return null;
        var off = line.Amount / qty * (decimal)minus.Value;
        return off == Math.Floor(off) ? line.Amount - (long)off : (long?)null;
    }

    private static double? MoneyOf(IncomeRead? income, string key)
    {
        if (income == null) return null;
        switch (key)
        {
            case "total": return income.Total;
            case "insurer": return income.Insurer;
            case "noncovered": return income.Noncovered;
            case "received": return income.Received;
            case "card": return income.Card;
            default: return income.Cash;
        }
    }

    /** 웹 uisCells: 131칸(차례 = 비트 칸 계획) */
    public static IReadOnlyList<PlannedCell> Plan(UisDay day, UisErpSettings s, bool treats = false) =>
        PlanOf(day, s, treats).Cells.Select(c => new PlannedCell(c.Where, c.Value, c.Value != null ? null : c.Why ?? "missing")).ToList();

    /** 그날 사람이 직접 넣을 칸(웹에 없음, AC-17016.3): 받지 않은 보고서 · 못 읽은 칸 · 못 믿은 총액. 의사랑에 없는 칸(none)과 고르지 않은 칸은 빼고, 총액 칸 이름 · 고른 코드 때문에 빈 칸 이름을 앞에 둔다 */
    public static (int Count, IReadOnlyList<string> Names) Left(UisDay day, UisErpSettings s, bool treats = false)
    {
        var left = PlanOf(day, s, treats).Cells.Where(c => c.Value == null && c.Why == null).ToList();
        var sales = left.Where(c => c.Absent == null && IsSales(c.Where)).ToList();
        var names = sales.Select(c => c.Because ?? (c.Where.Field ?? c.Where.Row + " 매출") + NoAmount)
            .Concat(left.Except(sales).OrderBy(c => c.Because == null ? 1 : 0).Select(c => c.Because ?? BlankName(c.Where))).Distinct(StringComparer.Ordinal).ToList();
        return (left.Count, names);
    }

    private static bool IsSales(Where w) => w.Card == "치료별 매출" || w.Field == "도수 총금액" || w.Field == "충격파 총금액";

    private static string BlankName(Where w)
    {
        if (w.J == 1) return w.Box == "환자현황" ? w.Row! : w.Box == "진료 · 치료현황" ? "치료현황" : w.Box!;
        if (w.Field != null) return "운영 지표";
        if (w.Card == "예약") return w.Row!;
        return w.Card == "연령별 신환/90일초진/재진" ? "연령별 표" : w.Card == TreatCard ? "치료별 신환" : w.Card!;
    }

    /** 웹 uisWarnings: 빠진 엑셀 → 못 읽은 칸 → 서로 맞지 않는 합계 · 나이 못 셈 */
    public static IReadOnlyList<string> Warnings(UisDay day, UisErpSettings s)
    {
        var plan = PlanOf(day, s);
        var lines = new List<string>();
        foreach (var kind in Kinds)
        {
            var blanks = plan.Cells.Where(c => c.Absent == kind).Select(c => BlankName(c.Where)).Distinct(StringComparer.Ordinal).ToList();
            if (blanks.Count > 0) lines.Add(AbsentText(ReportNames[kind], blanks));
        }
        foreach (var kind in Kinds)
        {
            var columns = day.Reads.TryGetValue(kind, out var read) ? read.Columns : Array.Empty<string>();
            if (columns.Count > 0 && plan.Cells.Any(c => c.Unread == kind))
                lines.Add($"{ReportNames[kind]}에 {string.Join(" · ", columns.Select(c => "'" + c + "'"))} 칸이 없어요.");
        }
        foreach (var key in plan.Fractions) lines.Add($"{UisSettings.GroupNames[key]} 건수: 고른 코드의 총투여량에 소수가 있어요.");
        if (plan.NegativeAgain) lines.Add("재진: 재진수에서 물리치료내원을 빼니 0보다 작아요.");
        if (plan.NegativeNoFee) lines.Add("진찰료 산정안함: 환자 합계가 초진수 + 재진수보다 작아요.");
        lines.AddRange(CheckLines(day));
        return lines;
    }

    private static string AbsentText(string report, IReadOnlyList<string> blanks)
    {
        var names = string.Join(" · ", blanks);
        return $"{report}{Josa.Of(report, "이/가")} 없어 {names}{Josa.Of(names, "을/를")} 비워 두었어요.";
    }

    private static List<string> CheckLines(UisDay day)
    {
        var lines = new List<string>();
        void Pair(double? left, double? right, Func<double, double, string> text)
        {
            var a = Calc.Usable(left);
            var b = Calc.Usable(right);
            if (a != null && b != null && a != b) lines.Add(text(a.Value, b.Value));
        }
        static double? Sum(double? a, double? b) => a == null || b == null ? null : a + b;
        string C(double n) => Calc.Count(n);

        var income = day.Income;
        var rx = day.Rx;
        var visits = day.Visits;
        var vp = day.VisitPatients;
        var rsv = day.Rsv;
        var rp = day.RsvPatients;
        if (income != null)
        {
            Pair(income.Total, Sum(income.Covered, income.Noncovered), (fee, sum) => $"총진료비({C(fee)}원)가 급여총액 + 비급여({C(sum)}원)와 달라요.");
            Pair(income.Received, Sum(income.Cash, income.Card), (received, sum) => $"진료수납액({C(received)}원)이 현금 + 카드({C(sum)}원)와 달라요.");
            Pair(income.Heads, Sum(income.First, income.Again), (n, sum) => $"인원계({C(n)}명)가 초진 + 재진({C(sum)}명)과 달라요.");
        }
        if (rx != null && Found(rx, "코드", "총액"))
            Pair(rx.Rows.Sum(r => (double)r.Amount), rx.Sum, (codes, total) => $"기간별처방통계 코드 줄 총액 합({C(codes)}원)이 합계 줄({C(total)}원)과 달라요.");
        if (visits != null && vp != null)
        {
            if (Found(vp, "차트번호"))
                Pair(vp.Rows, visits.People, (rows, people) =>
                    $"내원일별환자현황 아래쪽 표 환자 수({C(rows)}명)가 인원수({C(people)}명)와 달라요. " +
                    $"연령별 표가 {C(Math.Abs(people - rows))}명 {(rows < people ? "모자랄" : "많을")} 수 있어요.");
            if (Found(vp, "차트번호", "신규환자"))
                Pair(vp.Fresh, visits.Fresh, (lower, upper) => $"내원일별환자현황 아래쪽 표 신규({C(lower)}명)가 위쪽 표 신규환자({C(upper)}명)와 달라요.");
        }
        if (rsv != null && rp != null)
        {
            if (Found(rp, "차트번호"))
                Pair(rp.Rows, rsv.Total, (lower, upper) => $"예약환자통계 아래쪽 표 예약({C(lower)}건)이 위쪽 표 예약건수({C(upper)}건)와 달라요.");
            if (Found(rp, "차트번호", "방문여부"))
                Pair(rp.Visited, rsv.Visited, (lower, upper) => $"예약환자통계 아래쪽 표 방문({C(lower)}건)이 위쪽 표 이행건수({C(upper)}건)와 달라요.");
        }
        if (vp != null && vp.NoAge > 0 && Found(vp, "주민등록번호"))
            lines.Add($"주민번호로 나이를 셀 수 없는 환자 {C(vp.NoAge)}명은 연령별 표에 넣지 않았어요.");
        return lines;
    }
}
