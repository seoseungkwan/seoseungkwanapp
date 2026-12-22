using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using ErpAuto.Uis.Read;

namespace ErpAuto.Uis;

// 의사랑 엑셀 하나 → 하루 합계(웹 lib/parsers/uisarang/erp/read.ts readErpFile · settle.ts settleErpFiles · patients.ts · rsvDate.ts ·
// kind.ts findHeader · labels.ts · erp/sheet.ts 옮김, spec erp-auto TASK-2). 오류는 번호만. 차트번호는 '환자 줄인가'와 사람 수 세기,
// 주민등록번호는 나이 띠 하나에만 쓰고 이 파일 안에서 버린다. 이름 · 전화 · 주소 칸은 찾지도 않는다
public static class UisErpRead
{
    private const string Total = "합계";
    private const string SpanLabel = "조회일";
    private const string FirstDay = "2020-01-01";
    private const string All = "전체";
    private const int HeaderScanRows = 30;

    private sealed class Rule
    {
        public Rule(string kind, string[] need, string[] not)
        {
            Kind = kind; Need = need; Not = not;
        }

        public string Kind { get; }
        public string[] Need { get; }
        public string[] Not { get; }
    }

    private static readonly Rule[] Rules =
    {
        new Rule("income", new[] { "보험구분", "진료수납액" }, new string[0]),
        new Rule("rx", new[] { "코드", "처방명칭", "총액" }, new string[0]),
        new Rule("visits", new[] { "내원일", "인원수", "신규환자" }, new[] { "차트번호" }),
        new Rule("visitPatients", new[] { "차트번호", "신규환자" }, new[] { "예약일" }),
        new Rule("rsv", new[] { "예약일", "예약건수" }, new[] { "차트번호" }),
        new Rule("rsvPatients", new[] { "예약일", "차트번호", "방문여부" }, new string[0]),
    };

    private static readonly Dictionary<string, string[]> Columns = new Dictionary<string, string[]>
    {
        ["income"] = new[] { "보험구분", "총진료비", "급여총액", "청구액", "진료수납액", "비급여", "초진수", "재진수", "인원계", "현금수납액", "카드수납액" },
        ["rx"] = new[] { "코드", "처방명칭", "총투여량", "총액" },
        ["visits"] = new[] { "내원일", "인원수", "신규환자" },
        ["visitPatients"] = new[] { "차트번호", "주민등록번호", "신규환자" },
        ["rsv"] = new[] { "예약일", "예약건수", "이행건수" },
        ["rsvPatients"] = new[] { "예약일", "차트번호", "방문여부" },
    };

    private static readonly Dictionary<string, string> ParseCode = new Dictionary<string, string>
    {
        ["E-PARSE-TOO-BIG"] = "E-UIS-TOO-BIG",
        ["E-PARSE-UNREADABLE"] = "E-UIS-UNREADABLE",
        ["E-PARSE-EMPTY"] = "E-UIS-KIND",
    };

    /** 앞 바이트로 고른 꼴: biff8 · xlsx · html · xlml · null */
    public static string? FormatOf(byte[] bytes) => Grid.FormatOf(bytes);

    /** 웹 readErpFile과 같다. 다만 꼴 넷이 아니면 E-AUTO-UIS-FORMAT */
    public static ErpUisFile Read(byte[] bytes, string today)
    {
        var format = Grid.FormatOf(bytes);
        if (format == null) return ErpUisFile.Refused("E-AUTO-UIS-FORMAT", null, null);
        var (grid, code) = Grid.Read(bytes, format);
        if (grid == null) return ErpUisFile.Refused(code != null && ParseCode.TryGetValue(code, out var c) ? c : "E-UIS-UNREADABLE", null, null);
        var hit = FindHeader(grid);
        if (hit == null) return ErpUisFile.Refused("E-UIS-KIND", null, null);
        var kind = hit.Value.Kind;
        var sheet = new Sheet(grid, hit.Value.At, hit.Value.Header, Columns[kind]);
        var labels = ReadLabels(grid, hit.Value.At);
        var shown = SpanOf(labels);
        var span = kind == "rsvPatients"
            ? RsvSpanOf(sheet, int.Parse((shown?.From ?? today).Substring(0, 4), CultureInfo.InvariantCulture)) ?? shown
            : shown;
        if (span == null) return ErpUisFile.Refused("E-UIS-DATE", kind, null);
        if (span.From != span.To) return ErpUisFile.Refused("E-UIS-ONE-DAY", kind, span);
        if (Cells.CompareYmd(span.To, today) > 0) return ErpUisFile.Refused("E-UIS-FUTURE", kind, span);
        if (!FiltersOk(labels)) return ErpUisFile.Refused("E-UIS-FILTER", kind, span);
        var read = ReadBody(kind, sheet, span.From, out var refuse);
        return read == null ? ErpUisFile.Refused(refuse!, kind, span) : ErpUisFile.OfRead(read);
    }

    /** 요청한 날의 보고서만 받는다(AC-17004.5). 조회일이 다르면 E-AUTO-UIS-WRONG-DAY */
    public static ErpUisFile ReadFor(byte[] bytes, string today, string day)
    {
        var file = Read(bytes, today);
        if (file.Status == "read" && file.Read!.Date != day) return ErpUisFile.Refused("E-AUTO-UIS-WRONG-DAY", file.Read.Kind, new YmdSpan(file.Read.Date, file.Read.Date));
        return file;
    }

    /**
     * 기간별처방통계의 코드 줄만(전부 가져오기 · 엑셀에서 불러오기, AC-17015.9 · 11). 머리 줄로 종류를 먼저 보고 다른 엑셀이면 나머지 칸을 꺼내지 않는다.
     * want가 있으면(의사랑에서 받은 파일) 조회일이 그 기간이고 조건이 전체여야 하고, 없으면(사람이 고른 파일) 묻지 않는다
     */
    public static ErpUisFile ReadCodes(byte[] bytes, string today, YmdSpan? want)
    {
        var format = Grid.FormatOf(bytes);
        if (format == null) return ErpUisFile.Refused("E-AUTO-UIS-FORMAT", null, null);
        // 머리 줄까지만 먼저 꺼내 종류를 본다: 환자 줄 엑셀을 잘못 골랐으면 그 아래는 꺼내지 않는다
        var (head, headCode) = Grid.Read(bytes, format, row => KindsOf(row).Count > 0, HeaderScanRows);
        if (head == null) return ErpUisFile.Refused(headCode != null && ParseCode.TryGetValue(headCode, out var h) ? h : "E-UIS-UNREADABLE", null, null);
        var top = FindHeader(head);
        if (top == null || top.Value.Kind != "rx") return ErpUisFile.Refused("E-UIS-KIND", top?.Kind, null);
        // 처방 표 뒤에 환자 표가 붙은 파일은 통째로 받지 않는다(차트번호 · 이름이 코드로 읽히지 않게)
        var mixed = false;
        var (grid, code) = Grid.Read(bytes, format, row => mixed = row.Any(c => c is string s && PatientHeads.Contains(Cells.Squash(s))));
        if (grid == null) return ErpUisFile.Refused(code != null && ParseCode.TryGetValue(code, out var c) ? c : "E-UIS-UNREADABLE", null, null);
        var hit = FindHeader(grid);
        if (mixed || hit == null || hit.Value.Kind != "rx") return ErpUisFile.Refused("E-UIS-KIND", hit?.Kind, null);
        if (want != null)
        {
            var labels = ReadLabels(grid, hit.Value.At);
            var span = SpanOf(labels);
            if (span == null) return ErpUisFile.Refused("E-UIS-DATE", "rx", null);
            if (span.From != want.From || span.To != want.To) return ErpUisFile.Refused("E-AUTO-UIS-WRONG-DAY", "rx", span);
            if (!FiltersOk(labels)) return ErpUisFile.Refused("E-UIS-FILTER", "rx", span);
        }
        return ErpUisFile.OfRead(ReadRx(new Sheet(grid, hit.Value.At, hit.Value.Header, Columns["rx"]), want?.To ?? today, skipBad: true)!);
    }

    // ── 자료 불러오기(spec uis-helper): 넘기기 전에 머리 줄 위만 본다. 환자 줄은 꺼내지 않는다 ─────

    private static List<object?[]> Above(byte[] bytes)
    {
        var format = Grid.FormatOf(bytes);
        if (format == null) return new List<object?[]>();
        var (grid, _) = Grid.Read(bytes, format, row => KindsOf(row).Count > 0 || row.Any(c => c is string s && PatientHeads.Contains(Cells.Squash(s))), HeaderScanRows);
        return grid ?? new List<object?[]>();
    }

    /**
     * 받은 표의 [조회일]이 부탁한 기간인가(AC-18103.1). 위쪽 표는 똑같아야 하고, 아래쪽 표는 위 표에서 골라진 줄의 날만 적힐 수 있어 그 안이면 된다.
     * 적혀 있지 않으면 true(날짜 칸은 운전기가 본다)
     */
    public static bool AskedSpan(byte[] bytes, string from, string to, bool lower)
    {
        var top = Above(bytes);
        var shown = SpanOf(ReadLabels(top, top.Count));
        if (shown == null) return true;
        return lower ? Cells.CompareYmd(shown.From, from) >= 0 && Cells.CompareYmd(shown.To, to) <= 0 : shown.From == from && shown.To == to;
    }

    /** 기간별처방통계 아래 표에 적힌 `[처방]` 이름(빈칸 뺌). 없으면 null */
    public static string? SlipName(byte[] bytes)
    {
        var top = Above(bytes);
        var name = DrugOf(top, top.Count);
        return name == "" ? null : name;
    }

    // ── 머리 줄 ─────────────────────────────────────────────
    private static readonly HashSet<string> PatientHeads = new HashSet<string> { "차트번호", "수진자명", "주민등록번호", "환자명" };

    private static List<Rule> KindsOf(object?[] row)
    {
        var names = new HashSet<string>(row.Select(Cells.Squash));
        return Rules.Where(k => k.Need.All(names.Contains) && !k.Not.Any(names.Contains)).ToList();
    }

    private static (string Kind, int At, string[] Header)? FindHeader(List<object?[]> grid)
    {
        (string Kind, int At, string[] Header)? hit = null;
        int end = Math.Min(grid.Count, HeaderScanRows);
        for (int at = 0; at < end; at++)
        {
            var kinds = KindsOf(grid[at]);
            if (kinds.Count == 0) continue;
            var header = grid[at].Select(Cells.Squash).ToArray();
            if (kinds.Count > 1) return null;
            if (hit == null) hit = (kinds[0].Kind, at, header);
            else if (hit.Value.Kind != kinds[0].Kind) return null;
        }
        return hit;
    }

    // ── 라벨 ───────────────────────────────────────────────
    private static (string Name, string Value)? LabelOf(object? cell)
    {
        if (!(cell is string s)) return null;
        var text = s.Trim();
        int close = text.IndexOf(']');
        if (!text.StartsWith("[", StringComparison.Ordinal) || close == -1) return null;
        var name = Regex.Replace(text.Substring(1, close - 1), @"\s+", "");
        return name == "" ? ((string, string)?)null : (name, text.Substring(close + 1).Trim());
    }

    private static object? RightOf(object?[] row, int c)
    {
        for (int k = c + 1; k < row.Length; k++)
        {
            var cell = row[k];
            if (cell == null || (cell is string s && s.Trim() == "")) continue;
            if (LabelOf(cell) != null) return null;
            return cell is string t ? t.Trim() : cell;
        }
        return null;
    }

    private static List<KeyValuePair<string, object?>> ReadLabels(List<object?[]> grid, int at)
    {
        var labels = new List<KeyValuePair<string, object?>>();
        for (int r = 0; r < at && r < grid.Count; r++)
        {
            var row = grid[r];
            for (int c = 0; c < row.Length; c++)
            {
                var label = LabelOf(row[c]);
                if (label == null || labels.Any(x => x.Key == label.Value.Name)) continue;
                labels.Add(new KeyValuePair<string, object?>(label.Value.Name, label.Value.Value != "" ? label.Value.Value : RightOf(row, c)));
            }
        }
        return labels;
    }

    private static readonly Regex DateText = new Regex(@"^([0-9]{4})([-./])([0-9]{1,2})\2([0-9]{1,2})$");

    private static string? DateOf(string text)
    {
        var m = DateText.Match(text.Trim());
        if (!m.Success) return null;
        var ymd = m.Groups[1].Value + "-" + m.Groups[3].Value.PadLeft(2, '0') + "-" + m.Groups[4].Value.PadLeft(2, '0');
        return Cells.IsYmd(ymd) ? ymd : null;
    }

    private static YmdSpan? ParseSpanText(object? value)
    {
        if (value is double n)
        {
            var day = Cells.ParseDateCell(n);
            return day == null ? null : new YmdSpan(day, day);
        }
        if (!(value is string s)) return null;
        var parts = s.Split('~');
        if (parts.Length > 2) return null;
        var from = DateOf(parts[0]);
        var to = parts.Length == 2 ? DateOf(parts[1]) : from;
        if (from == null || to == null || Cells.CompareYmd(from, to) > 0) return null;
        return new YmdSpan(from, to);
    }

    private static YmdSpan? SpanOf(List<KeyValuePair<string, object?>> labels)
    {
        var found = labels.FirstOrDefault(x => x.Key == SpanLabel);
        var span = found.Key == null ? null : ParseSpanText(found.Value);
        return span != null && Cells.CompareYmd(span.From, FirstDay) >= 0 ? span : null;
    }

    private static bool FiltersOk(List<KeyValuePair<string, object?>> labels)
    {
        foreach (var pair in labels)
        {
            if (pair.Key == SpanLabel || pair.Value == null) continue;
            var text = Cells.Squash(pair.Value);
            if (text == "" || text == All) continue;
            if (ParseSpanText(pair.Value) != null || (pair.Value is string && Cells.ParseDateCell(pair.Value) != null)) continue;
            return false;
        }
        return true;
    }

    // ── 표 ─────────────────────────────────────────────────
    private sealed class Sheet
    {
        private readonly Dictionary<string, int> col = new Dictionary<string, int>();

        public Sheet(List<object?[]> grid, int at, string[] header, string[] names)
        {
            foreach (var name in names)
            {
                int found = Array.IndexOf(header, name);
                if (found == -1 || Array.IndexOf(header, name, found + 1) != -1) Missing.Add(name);
                else col[name] = found;
            }
            for (int i = at + 1; i < grid.Count; i++)
                if (!IsHeaderRepeat(grid[i], header)) Rows.Add(grid[i]);
        }

        public List<object?[]> Rows { get; } = new List<object?[]>();
        public List<string> Missing { get; } = new List<string>();

        public object? Cell(object?[] row, string name) => col.TryGetValue(name, out var c) && c < row.Length ? row[c] : null;

        private static bool IsHeaderRepeat(object?[] row, string[] header)
        {
            int length = Math.Max(row.Length, header.Length);
            for (int c = 0; c < length; c++)
                if (Cells.Squash(c < row.Length ? row[c] : null) != (c < header.Length ? header[c] : "")) return false;
            return true;
        }
    }

    private static long? WonOf(object? cell)
    {
        var n = Cells.NumberOf(cell);
        return n == null || double.IsNaN(n.Value) ? (long?)null : Cells.Won(n.Value);
    }

    private static long? CountOf(object? cell)
    {
        var n = Cells.NumberOf(cell);
        return Cells.IsCount(n) ? (long)n!.Value : (long?)null;
    }

    private static bool IsTotal(object? cell) => Cells.Squash(cell) == Total;

    private static ErpUisRead? ReadBody(string kind, Sheet sheet, string date, out string? refuse)
    {
        refuse = null;
        switch (kind)
        {
            case "income":
            {
                var read = ReadIncome(sheet, date);
                if (read == null) refuse = "E-UIS-TOTAL";
                return read;
            }
            case "rx":
            {
                var read = ReadRx(sheet, date);
                if (read == null) refuse = "E-UIS-ROW";
                return read;
            }
            case "visits":
            {
                var (first, second, columns) = ReadTop(sheet, date, "내원일", "인원수", "신규환자");
                return new VisitsRead(date, first, second, columns) { Lines = LinesOf(sheet) };
            }
            case "visitPatients":
                return ReadVisitPatients(sheet, date);
            case "rsv":
            {
                var (first, second, columns) = ReadTop(sheet, date, "예약일", "예약건수", "이행건수");
                return new RsvRead(date, first, second, columns) { Lines = LinesOf(sheet) };
            }
            default:
                return ReadRsvPatients(sheet, date);
        }
    }

    private static IncomeRead? ReadIncome(Sheet sheet, string date)
    {
        var totals = sheet.Rows.Select((row, i) => (row, i)).Where(x => IsTotal(sheet.Cell(x.row, "보험구분"))).Select(x => x.i).ToList();
        if (totals.Count != 1) return null;
        var row = sheet.Rows[totals[0]];
        var below = totals[0] + 1 < sheet.Rows.Count ? sheet.Rows[totals[0] + 1] : new object?[0];
        var fee = sheet.Cell(row, "총진료비");
        long? V(string name) => WonOf(sheet.Cell(row, name));
        return new IncomeRead(date, WonOf(Cells.TextOf(fee) == "" ? sheet.Cell(below, "총진료비") : fee),
            V("급여총액"), V("청구액"), V("진료수납액"), V("비급여"), V("초진수"), V("재진수"), V("인원계"), V("현금수납액"), V("카드수납액"), sheet.Missing.ToList());
    }

    private static RxRead? ReadRx(Sheet sheet, string date, bool skipBad = false)
    {
        var byCode = new List<RxLine>();
        var index = new Dictionary<string, RxLine>();
        var sums = new List<long?>();
        var lines = new List<RxRow>();
        var noQty = sheet.Missing.Contains("총투여량");
        foreach (var row in sheet.Rows)
        {
            if (row.All(c => Cells.Squash(c) == "")) continue; // 통째로 빈 줄은 화면에 없다
            var amount = WonOf(sheet.Cell(row, "총액"));
            if (IsTotal(sheet.Cell(row, "코드")) || IsTotal(sheet.Cell(row, "처방명칭")))
            {
                sums.Add(amount);
                lines.Add(new RxRow("", null, null));
                continue;
            }
            var qty = Cells.NumberOf(sheet.Cell(row, "총투여량"));
            // 비었거나 0인데 총액이 0원이 아니면(글자 포함) 믿지 못한다: 비었으면 못 읽은 것(AC-17005.6), 둘 다 규칙 셈은 못 알아냄(AC-17024.5)
            var odd = (qty ?? 0) == 0 && amount != 0 && Cells.Squash(sheet.Cell(row, "총액")) != "";
            var unreadQty = !noQty && (qty == null ? odd : double.IsNaN(qty.Value));
            var code = Cells.RxCodeOf(sheet.Cell(row, "코드"));
            lines.Add(new RxRow(code, Cells.TextOf(sheet.Cell(row, "처방명칭")), noQty || unreadQty || odd ? (double?)null : qty ?? 0));
            if (code == "") continue;
            if (!Cells.IsUisRxText(code))
            {
                if (skipBad) continue; // 코드 목록만 볼 때는 그 줄만 뺀다(AC-17015.9)
                return null;
            }
            if (!index.TryGetValue(code, out var line))
            {
                line = new RxLine(code, null, 0, 0);
                index[code] = line;
                byCode.Add(line);
            }
            var name = Cells.TextOf(sheet.Cell(row, "처방명칭"));
            if (line.Name == null && Cells.IsUisRxText(name)) line.Name = name;
            if (qty != null && !double.IsNaN(qty.Value)) line.Qty = Cells.AddQty(line.Qty, qty.Value);
            if (unreadQty) line.UnreadQty = true;
            line.Amount += amount ?? 0;
            if (amount == null) line.Unread = true;
            if (amount == 0) line.Zero = true;
        }
        return new RxRead(date, byCode, sums.Count == 1 ? sums[0] : null, sheet.Missing.ToList()) { Lines = lines };
    }

    /** 화면에 줄로 있는 것: 통째로 빈 줄과 되풀이 머리 줄(Sheet가 뺌)만 아니면 센다(합계 줄도, AC-17022.8) */
    private static int LinesOf(Sheet sheet) => sheet.Rows.Count(row => row.Any(c => Cells.Squash(c) != ""));

    private static (long? First, long? Second, List<string> Columns) ReadTop(Sheet sheet, string date, string dayColumn, string a, string b)
    {
        var totals = sheet.Rows.Where(row => IsTotal(sheet.Cell(row, dayColumn))).ToList();
        var found = totals.Count > 0 ? totals : sheet.Rows.Where(row => Cells.DayOf(sheet.Cell(row, dayColumn)) == date).ToList();
        if (found.Count != 1) return (null, null, sheet.Missing.Concat(new[] { Total }).ToList());
        return (CountOf(sheet.Cell(found[0], a)), CountOf(sheet.Cell(found[0], b)), sheet.Missing.ToList());
    }

    // ── 아래쪽 표 둘(patients.ts) ─────────────────────────────
    /**
     * 기간별처방통계 아래 표 하나(REQ-17024): patients = 오른쪽(환자 줄), 아니면 왼쪽(날짜별 합). 그 표 꼴이 아니면 null.
     * 이름 칸은 찾지 않는다. 차트번호는 부른 일꾼이 셈에만 쓰고 버린다
     */
    public static RxSlip? ReadSlip(byte[] bytes, bool patients)
    {
        var format = Grid.FormatOf(bytes);
        if (format == null) return null;
        var (grid, _) = Grid.Read(bytes, format);
        if (grid == null) return null;
        var names = patients ? new[] { "내원일", "총투여량", "차트번호" } : new[] { "내원일", "총투여량", "처방횟수" };
        for (int at = 0; at < Math.Min(grid.Count, HeaderScanRows); at++)
        {
            var header = grid[at].Select(Cells.Squash).ToArray();
            if (!names.All(header.Contains) || header.Contains("차트번호") != patients) continue;
            var sheet = new Sheet(grid, at, header, names);
            if (sheet.Missing.Count > 0) return null;
            return SlipOf(sheet, DrugOf(grid, at), patients);
        }
        return null;
    }

    /** `[처방]` 이름(빈칸 뺌). 옆 칸에 따로 있으면 `[비급여]…`처럼 [로 시작해도 그 글 그대로(위 표 이름과 견주므로 잘못 읽으면 안 맞을 뿐이다) */
    private static string DrugOf(List<object?[]> grid, int at)
    {
        foreach (var row in grid.Take(at))
            for (int c = 0; c < row.Length; c++)
                if (LabelOf(row[c]) is (string, string) label && label.Name == "처방")
                    return Cells.Squash(label.Value != "" ? label.Value : row.Skip(c + 1).FirstOrDefault(x => Cells.Squash(x) != ""));
        return "";
    }

    private static RxSlip SlipOf(Sheet sheet, string name, bool patients)
    {
        var charts = patients ? new Dictionary<long, double>() : null;
        var days = new HashSet<string>();
        double sum = 0;
        double? total = null;
        var ok = name != "";
        foreach (var row in sheet.Rows)
        {
            if (row.All(c => Cells.Squash(c) == "")) continue;
            var read = Cells.NumberOf(sheet.Cell(row, "총투여량"));
            var qty = read ?? 0;
            if (double.IsNaN(qty))
            {
                ok = false;
                continue;
            }
            if (row.Any(IsTotal))
            {
                if (patients || total != null) ok = false; // 오른쪽 표에는 합계 줄이 없다
                total = qty;
                continue;
            }
            sum = Cells.AddQty(sum, qty);
            days.Add(Cells.DayOf(sheet.Cell(row, "내원일")) ?? "");
            if (charts == null) continue;
            var chart = ChartOf(sheet.Cell(row, "차트번호"));
            if (chart == null) ok = false;
            else charts[chart.Value] = Cells.AddQty(charts.TryGetValue(chart.Value, out var before) ? before : 0, qty);
        }
        if (total != null && total != sum) ok = false;
        return new RxSlip(name, sum, days, ok, charts);
    }

    private static readonly Regex Chart = new Regex(@"^[0-9]{1,12}$");
    private static readonly Regex RrnHead = new Regex(@"^[0-9]{7}$");

    private static long? ChartOf(object? cell)
    {
        if (cell is double d) return Cells.IsSafeInteger(d) && d >= 0 && d < 1_000_000_000_000d ? (long)d : (long?)null;
        if (cell is string s && Chart.IsMatch(s.Trim())) return long.Parse(s.Trim(), CultureInfo.InvariantCulture);
        return null;
    }

    private static long YmdNumber(string ymd) => long.Parse(ymd.Replace("-", ""), CultureInfo.InvariantCulture);

    private static int? BandOf(object? cell, string day)
    {
        if (!(cell is string)) return null;
        var squashed = Cells.Squash(cell).Replace("-", "");
        var head = squashed.Length > 7 ? squashed.Substring(0, 7) : squashed;
        if (!RrnHead.IsMatch(head)) return null;
        int century = "1256".IndexOf(head[6]) >= 0 ? 1900 : "3478".IndexOf(head[6]) >= 0 ? 2000 : 1800;
        var birth = (century + int.Parse(head.Substring(0, 2), CultureInfo.InvariantCulture)).ToString(CultureInfo.InvariantCulture) + "-" + head.Substring(2, 2) + "-" + head.Substring(4, 2);
        if (!Cells.IsYmd(birth) || Cells.CompareYmd(birth, day) > 0) return null;
        long age = (YmdNumber(day) - YmdNumber(birth)) / 10000;
        return (int)Math.Min(age / 10, 9);
    }

    private static VisitPatientsRead ReadVisitPatients(Sheet sheet, string date)
    {
        var bands = Enumerable.Range(0, 10).Select(_ => new AgeBand(0, 0)).ToList();
        int rows = 0, fresh = 0, noAge = 0;
        var charts = new Dictionary<long, bool>();
        foreach (var row in sheet.Rows)
        {
            var chart = ChartOf(sheet.Cell(row, "차트번호"));
            if (chart == null) continue;
            bool isNew = Cells.Squash(sheet.Cell(row, "신규환자")) == "신규";
            charts[chart.Value] = isNew || (charts.TryGetValue(chart.Value, out var before) && before);
            var band = BandOf(sheet.Cell(row, "주민등록번호"), date);
            rows++;
            if (isNew) fresh++;
            if (band == null) noAge++;
            else if (isNew) bands[band.Value].Fresh++;
            else bands[band.Value].Rest++;
        }
        return new VisitPatientsRead(date, rows, fresh, bands, noAge, sheet.Missing.ToList())
        {
            // 신규인지 모르는 표로는 세지 않는다(모두 재진이 된다)
            Charts = sheet.Missing.Contains("신규환자") || sheet.Missing.Contains("차트번호") ? null : charts,
        };
    }

    private static RsvPatientsRead ReadRsvPatients(Sheet sheet, string date)
    {
        var charts = new HashSet<long>();
        int rows = 0, visited = 0, blank = 0, blankVisited = 0;
        var year = int.Parse(date.Substring(0, 4), CultureInfo.InvariantCulture);
        foreach (var row in sheet.Rows)
        {
            var chart = ChartOf(sheet.Cell(row, "차트번호"));
            var came = Cells.Squash(sheet.Cell(row, "방문여부"));
            if (chart == null)
            {
                // 차트번호 없는 예약(AC-17022.9): 따로 세어 두고 위쪽 표와 똑같아질 때만 쓴다(TwoGridMatch.RsvFit). 이 세 칸만 본다
                var when = sheet.Cell(row, "예약일");
                if ((came != "방문" && came != "미방문") || IsTotal(sheet.Cell(row, "차트번호")) || Cells.Squash(sheet.Cell(row, "차트번호")).Any(c => c >= '1' && c <= '9')) continue;
                if (Cells.Squash(when) != "" && RsvDateOf(when, year) != date) continue;
                blank++;
                if (came == "방문") blankVisited++;
                continue;
            }
            charts.Add(chart.Value);
            rows++;
            if (came == "방문") visited++;
        }
        return new RsvPatientsRead(date, rows, visited, charts.Count, sheet.Missing.ToList()) { Blank = blank, BlankVisited = blankVisited };
    }

    private static YmdSpan? RsvSpanOf(Sheet sheet, int year)
    {
        YmdSpan? span = null;
        foreach (var row in sheet.Rows)
        {
            if (ChartOf(sheet.Cell(row, "차트번호")) == null) continue;
            var day = RsvDateOf(sheet.Cell(row, "예약일"), year);
            if (day == null) continue;
            if (span == null) span = new YmdSpan(day, day);
            else if (Cells.CompareYmd(day, span.From) < 0) span.From = day;
            else if (Cells.CompareYmd(day, span.To) > 0) span.To = day;
        }
        return span;
    }

    private static readonly (Regex Pattern, Func<Match, int, string[]> Parts)[] Shapes =
    {
        (new Regex(@"(?<![0-9])([0-9]{4})\s*[-./년]\s*([0-9]{1,2})\s*[-./월]\s*([0-9]{1,2})(?![0-9])"), (m, _) => new[] { m.Groups[1].Value, m.Groups[2].Value, m.Groups[3].Value }),
        (new Regex(@"(?<![0-9])([0-9]{4})([0-9]{2})([0-9]{2})(?![0-9])"), (m, _) => new[] { m.Groups[1].Value, m.Groups[2].Value, m.Groups[3].Value }),
        (new Regex(@"(?<![0-9])([0-9]{2})\s*[-./년]\s*([0-9]{1,2})\s*[-./월]\s*([0-9]{1,2})(?![0-9])"), (m, _) => new[] { "20" + m.Groups[1].Value, m.Groups[2].Value, m.Groups[3].Value }),
        (new Regex(@"(?<![0-9])([0-9]{1,2})\s*[-./월]\s*([0-9]{1,2})(?![0-9])"), (m, year) => new[] { year.ToString(CultureInfo.InvariantCulture), m.Groups[1].Value, m.Groups[2].Value }),
    };

    private static string? RsvDateOf(object? cell, int year)
    {
        if (cell is double) return Cells.ParseDateCell(cell);
        if (!(cell is string s)) return null;
        foreach (var (pattern, parts) in Shapes)
        {
            foreach (Match match in pattern.Matches(s))
            {
                var p = parts(match, year);
                var ymd = p[0] + "-" + p[1].PadLeft(2, '0') + "-" + p[2].PadLeft(2, '0');
                if (Cells.IsYmd(ymd)) return ymd;
            }
        }
        return null;
    }

    // ── 묶기(settle.ts) ─────────────────────────────────────
    private static string SignOf(ErpUisRead read)
    {
        if (read is RxRead rx)
        {
            var rows = rx.Rows.Select(r => r.Code + "\u0001" + Cells.JsNumber(r.Qty) + "\u0001" + r.Amount.ToString(CultureInfo.InvariantCulture)).ToList();
            rows.Sort(string.CompareOrdinal);
            return string.Join("\u0002", rows) + "\u0003" + (rx.Sum?.ToString(CultureInfo.InvariantCulture) ?? "null");
        }
        var json = read.ToJson();
        json.Remove("columns");
        return json.ToJsonString();
    }

    /** 웹 settleErpFiles: 같은 날 같은 종류가 모두 같으면 첫 것만(나머지 same), 하나라도 다르면 모두 E-UIS-TWICE */
    public static List<ErpUisFile> Settle(IReadOnlyList<ErpUisFile> files)
    {
        var groups = new Dictionary<string, (int First, HashSet<string> Signs)>();
        for (int i = 0; i < files.Count; i++)
        {
            var file = files[i];
            if (file.Status != "read") continue;
            var key = file.Read!.Kind + "|" + file.Read.Date;
            if (!groups.TryGetValue(key, out var group)) groups[key] = group = (i, new HashSet<string>());
            group.Signs.Add(SignOf(file.Read));
        }
        var settled = new List<ErpUisFile>();
        for (int i = 0; i < files.Count; i++)
        {
            var file = files[i];
            if (file.Status != "read") { settled.Add(file); continue; }
            var kind = file.Read!.Kind;
            var date = file.Read.Date;
            var group = groups[kind + "|" + date];
            if (group.First == i && group.Signs.Count == 1) settled.Add(file);
            else if (group.Signs.Count > 1) settled.Add(ErpUisFile.Refused("E-UIS-TWICE", kind, new YmdSpan(date, date)));
            else settled.Add(ErpUisFile.Same(kind, date));
        }
        return settled;
    }
}

/** 관 말 `files[].read`(원 JSON)를 다시 보는 입구(트레이, TASK-1 계약) */
public static class UisRead
{
    public static ErpUisRead FromJson(System.Text.Json.JsonElement read) => ErpUisRead.FromJson(read);

    public static ErpUisRead FromJson(string json)
    {
        using var doc = System.Text.Json.JsonDocument.Parse(json);
        return ErpUisRead.FromJson(doc.RootElement);
    }
}

/** 웹 addQty(총투여량 더하기, 소수 여섯 자리까지) */
public static class Qty
{
    public static double Add(double a, double b) => Cells.AddQty(a, b);
}

/** 웹 isUisRxText(처방 코드 · 이름 글자 검사) */
public static class UisRxText
{
    public static bool Is(string text) => Cells.IsUisRxText(text);
}

/** 아래쪽 표 맞춰 보기(REQ-17022, design.md 6절): 위쪽 표에서 읽은 그날 수와 아래쪽 표 줄 수가 같고 둘 다 요청한 날일 때만 받는다 */
public static class TwoGridMatch
{
    /** 보고서 3 · 4: visitPatients.rows == visits.people · visitPatients.fresh == visits.fresh */
    public static bool Visits(ErpUisRead visits, ErpUisRead visitPatients, string day) =>
        visits is VisitsRead top && visitPatients is VisitPatientsRead bottom && top.Date == day && bottom.Date == day
        && top.People == bottom.Rows && top.Fresh == bottom.Fresh;

    /** 보고서 5 · 6: rsvPatients.rows == rsv.total · rsvPatients.visited == rsv.visited, 예약일(rsvSpanOf)이 그 하루 */
    public static bool Rsv(ErpUisRead rsv, ErpUisRead rsvPatients, string day) =>
        rsv is RsvRead top && rsvPatients is RsvPatientsRead bottom && top.Date == day && bottom.Date == day
        && top.Total == bottom.Rows && top.Visited == bottom.Visited;

    /** 받을 예약 아래쪽 표: 그대로 맞으면 그대로, 아니면 차트번호 없는 예약 줄(한 줄 = 한 사람)까지 더해 똑같을 때만(AC-17022.9). 안 맞으면 null */
    public static RsvPatientsRead? RsvFit(ErpUisRead rsv, ErpUisRead rsvPatients, string day)
    {
        if (!(rsvPatients is RsvPatientsRead bottom)) return null;
        if (Rsv(rsv, bottom, day)) return bottom;
        if (bottom.Blank == 0) return null;
        var all = new RsvPatientsRead(bottom.Date, bottom.Rows + bottom.Blank, bottom.Visited + bottom.BlankVisited, bottom.People + bottom.Blank, bottom.Columns);
        return Rsv(rsv, all, day) ? all : null;
    }
}
