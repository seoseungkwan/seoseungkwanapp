using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using ErpAuto.Agent;
using ErpAuto.Core.Contracts;
using ErpAuto.Fstat;
using ErpAuto.Uis;
using Xunit;

namespace ErpAuto.Windows.Tests.Agent;

/// <summary>기간별처방통계 화면 흉내(REQ-17024): 줄 · 밀림 · 골라진 줄 · 늦게 바뀌는 아래 표. 값은 모두 지어낸 것</summary>
internal sealed class FakeTable : IFstatDriver
{
    public sealed class Row
    {
        public string Code = "", Name = "";
        public (long Chart, double Qty)[] Patients = Array.Empty<(long, double)>();
        /// <summary>환자 줄 없이 위 표에만 보이는 총투여량</summary>
        public double Qty => Patients.Sum(p => p.Qty);
    }

    public readonly List<Row> Rows;
    public int Visible = 35, Page = 37, Arrow = 3, Top;
    /// <summary>골라진 줄(검색 바로 뒤에는 첫 줄)</summary>
    public int Selected;
    /// <summary>누른 뒤 이만큼의 받기는 앞 줄 표가 나온다</summary>
    public int Lag;
    /// <summary>아래 표가 늘 한 번 전에 누른 줄 것이다</summary>
    public bool Behind;
    /// <summary>환자 줄 표의 글을 바꿔 망가뜨린다(앞에서부터 SpoilTimes번)</summary>
    public Func<string, string>? Spoil;
    public int SpoilTimes = int.MaxValue;
    /// <summary>위 표 엑셀에서 총투여량이 글자라 못 읽는 줄(아래 표에는 제대로 나옴)</summary>
    public readonly HashSet<int> Unread = new();
    private int _stale, _shown;
    public bool ClickWorks = true, BarWorks = true;
    /// <summary>누르지 못하는 줄</summary>
    public Func<int, bool> Stuck = _ => false;
    /// <summary>n번째 받기(0부터)에서 낼 번호</summary>
    public Func<int, string?> FailExport = _ => null;
    /// <summary>n번째 누르기 뒤 표가 저절로 이만큼 밀림(자리 어긋남)</summary>
    public Func<int, int> Drift = _ => 0;
    public readonly List<int> Clicks = new();
    public readonly List<(bool Patients, int Line)> Exports = new();
    public readonly List<string> Written = new();
    public int Scrolls;
    /// <summary>위 표를 검색한 뒤 그 줄에 더 생긴 총투여량(진료 중인 날). 위 표에는 없고 아래 두 표에만 있다</summary>
    public Func<int, int> Since = _ => 0;
    /// <summary>아래 표의 [처방] 이름이 위 표와 다른 줄</summary>
    public Func<int, bool> Renamed = _ => false;

    // ---- 자료 불러오기(spec uis-helper REQ-18104): 기간으로 검색한 표 ----
    /// <summary>검색한 기간. 하루가 아니면 아래 표가 첫날 · 끝날 두 줄로 나뉜다</summary>
    public string From = AgentKit.Day, To = AgentKit.Day;
    /// <summary>환자 줄 표만 이만큼 더 늦게 바뀐다(왼쪽 표는 이미 바뀜)</summary>
    public int RightLag;
    /// <summary>왼쪽 표에 기간 밖 날이 든 줄</summary>
    public Func<int, bool> Outside = _ => false;
    /// <summary>아래 표를 도무지 못 받는 줄(엑셀 단추가 안 켜짐 등)</summary>
    public Func<int, bool> Broken = _ => false;
    /// <summary>불러오기로 받은 수(사유 글이 불러오기 것인 길)와 검색한 표</summary>
    public int Slips;
    public readonly List<string> Sheets = new();
    private int _rightStale;

    public string Sheet(string report, bool lower, string from, string to, string folder, TimeSpan limit, CancellationToken cancel)
    {
        Sheets.Add($"{report} {(lower ? "lower" : "upper")} {from}~{to}");
        if (report != "rx") return Others.Sheet(report, lower, from, to, folder, limit, cancel);
        (From, To) = (from, to);
        return Put(TopFile(), folder);
    }

    public string? SheetRow(string report, int row, string from, string to, string folder, CancellationToken cancel) =>
        Others.SheetRow(report, row, from, to, folder, cancel);

    public string SheetSlip(bool patients, string folder, CancellationToken cancel)
    {
        Slips++;
        return RxExport(patients, folder, cancel);
    }

    /// <summary>기간 표의 아래 두 표: 첫 환자는 첫날, 나머지는 끝날</summary>
    private byte[] SpanBook(bool patients, Row row, int line)
    {
        if (patients)
            return Book(new[] { "[처방] " + row.Name }, "차트번호|수진자명|내원일|투여량|투여일수|총투여량",
                row.Patients.Select((p, i) => $"{p.Chart}|{AgentKit.FakeTexts[0]}|{(i == 0 ? From : To)}|1|1|{p.Qty}"));
        var first = row.Patients.Take(1).Sum(p => p.Qty);
        return Book(new[] { "[외/입 구분] 전체", "[처방] " + row.Name }, "내원일|투여량|투여일수|총투여량|처방횟수",
            new[] { $"합계|1|1|{row.Qty}|1", $"{(Outside(line) ? "2026-01-01" : From)}|1|1|{first}|1", $"{To}|1|1|{row.Qty - first}|1" });
    }

    public FakeTable(IEnumerable<Row> rows) => Rows = rows.ToList();

    private int MaxTop => Math.Max(0, Rows.Count + 1 - Visible); // 맨 아래 합계 줄 하나

    public int RxVisible(CancellationToken cancel) => Visible;

    public bool RxClick(int slot, CancellationToken cancel)
    {
        Assert.InRange(slot, 0, Visible - 1);
        Clicking?.Invoke();
        if (Interrupted?.Invoke() == true) throw new FstatException(FstatCodes.Cancelled);
        Clicks.Add(slot);
        var line = Top + slot;
        if (!ClickWorks || Stuck(line)) return false;
        if (Behind) _shown = Selected;
        if (line < Rows.Count && line != Selected)
        {
            _shown = Selected;
            Selected = line;
            _stale = Lag;
            _rightStale = RightLag;
        }
        Top = Math.Min(MaxTop, Top + Drift(Clicks.Count));
        InputSent?.Invoke(1_700_000_000_000 + Clicks.Count);
        return true;
    }

    public bool RxScroll(RxMove move, CancellationToken cancel)
    {
        Scrolls++;
        if (!BarWorks) return false;
        Top = move == RxMove.PageDown ? Math.Min(MaxTop, Top + Page) : Math.Max(0, Top - Arrow);
        return true;
    }

    public string RxExport(bool patients, string folder, CancellationToken cancel)
    {
        if (cancel.IsCancellationRequested) throw new FstatException(FstatCodes.Cancelled);
        var line = Behind || _stale > 0 ? _shown : Selected;
        if (_stale > 0) _stale--;
        else if (patients && _rightStale-- > 0) line = _shown;
        var n = Exports.Count;
        Exports.Add((patients, line));
        var path = Path.Combine(folder, Guid.NewGuid().ToString("N") + ".xls");
        if ((Broken(line) ? FstatCodes.Screen : FailExport(n)) is string code)
        {
            File.WriteAllText(path, "<html>" + AgentKit.FakeTexts[0]);
            throw new FstatException(code);
        }
        var row = Rows[line];
        if (Since(line) is var more && more > 0) row = new Row { Code = row.Code, Name = row.Name, Patients = row.Patients.Concat(new[] { (99999L, (double)more) }).ToArray() };
        if (Renamed(line)) row = new Row { Code = row.Code, Name = row.Name + " 고침", Patients = row.Patients };
        File.WriteAllBytes(path, From != To ? SpanBook(patients, row, line) : patients
            ? Book(new[] { "[처방] " + row.Name }, "차트번호|수진자명|내원일|투여량|투여일수|총투여량", row.Patients.Select(p => $"{p.Chart}|{AgentKit.FakeTexts[0]}|{AgentKit.Day}|1|1|{p.Qty}"))
            : Book(new[] { "[외/입 구분] 전체", "[처방] " + row.Name }, "내원일|투여량|투여일수|총투여량|처방횟수", new[] { $"합계|1|1|{row.Qty}|1", $"{AgentKit.Day}|1|1|{row.Qty}|1" }));
        if (patients && Spoil != null && SpoilTimes-- > 0) File.WriteAllText(path, Spoil(File.ReadAllText(path)));
        Written.Add(path);
        return path;
    }

    public static byte[] Book(IEnumerable<string> labels, string header, IEnumerable<string> rows) =>
        Encoding.UTF8.GetBytes("<html><meta charset=\"utf-8\"><table>"
            + string.Concat(labels.Concat(new[] { header }).Concat(rows).Select(r => "<tr><td>" + string.Join("</td><td>", r.Split('|')) + "</td></tr>")) + "</table></html>");

    /// <summary>위쪽 표 엑셀(진짜 읽기로 읽음)</summary>
    public byte[] TopFile() => Book(new[] { $"[조회일] {From} ~ {To}" }, "코드|청구코드|처방명칭|총투여량|총액",
        Rows.Select((r, i) => $"{r.Code}|X|{r.Name}|{(Unread.Contains(i) ? "-" : r.Qty.ToString())}|{r.Qty * 1000}").Concat(new[] { $"합계|||{Rows.Sum(r => r.Qty)}|{Rows.Sum(r => r.Qty) * 1000}" }));

    public IReadOnlyList<RxRow> Lines() => ((RxRead)UisErpRead.ReadFor(TopFile(), AgentKit.Today, AgentKit.Day).Read!).Lines;

    public FstatCheck Check() => new FstatCheck("running", "6.0.0.9", true);
    public FakeDriver Others = new();
    /// <summary>보고서 4(내원일별환자현황 아래쪽 표) 엑셀. null이면 Others 것</summary>
    public byte[]? VisitPatients;
    /// <summary>줄을 다시 눌렀을 때 나올 보고서 4 엑셀</summary>
    public byte[]? VisitPatientsPicked;
    public string Export(int report, string date, string folder, CancellationToken cancel)
    {
        var bytes = report == 2 ? TopFile() : report == 4 ? VisitPatients : null;
        return bytes == null ? Others.Export(report, date, folder, cancel) : Put(bytes, folder);
    }
    private static string Put(byte[] bytes, string folder)
    {
        var path = Path.Combine(folder, Guid.NewGuid().ToString("N") + ".xls");
        File.WriteAllBytes(path, bytes);
        return path;
    }
    public string ExportSpan(string from, string to, string folder, TimeSpan limit, TimeSpan settle, CancellationToken cancel) => throw new NotSupportedException();
    public string Again(int report, string folder, CancellationToken cancel) => Others.Again(report, folder, cancel);
    public string? PickRow(int report, int row, string folder, CancellationToken cancel) =>
        report == 4 && VisitPatientsPicked != null ? Put(VisitPatientsPicked, folder) : Others.PickRow(report, row, folder, cancel);
    public Func<bool>? Interrupted { get; set; }
    /// <summary>줄을 누르기 바로 앞(시험이 사람 입력을 넣는 자리)</summary>
    public Action? Clicking;
    public long LastInputAt => 0;
    public event Action<long>? InputSent;
}

// spec erp-auto TASK-19 REQ-17024: 규칙에 넣은 코드의 줄만 눌러 환자 줄 표를 받고 뺄 수만 돌려준다
public class RxPatientsTests
{
    private static FakeTable.Row R(string code, string name, params (long, double)[] patients) => new() { Code = code, Name = name, Patients = patients };

    /// <summary>93줄: 줄마다 이름 · 총투여량이 다르다. 볼 줄(own · with)만 바꿔 넣는다</summary>
    private static FakeTable Table(params (int At, FakeTable.Row Row)[] put)
    {
        var rows = Enumerable.Range(0, 93).Select(i => R("C" + i, "처방" + i, (1000 + i, 1), (2000 + i, i + 1))).ToList();
        foreach (var (at, row) in put) rows[at] = row;
        return new FakeTable(rows);
    }

    private static RxRule Rule(string code, bool all, params string[] with) => new("carm", code, with, all);

    private static List<RxExcluded> Run(FakeTable table, params RxRule[] rules) => Run(table, CancellationToken.None, rules);

    private static List<RxExcluded> Run(FakeTable table, CancellationToken cancel, params RxRule[] rules)
    {
        var temp = AgentKit.NewTemp();
        try
        {
            using var run = AgentKit.Folders(temp).Create();
            var got = RxPatients.Run(table, run, AgentKit.Day, table.Lines(), rules, cancel, _ => { }).ToList();
            Assert.Empty(Directory.GetFiles(run.Path)); // 받은 파일은 읽은 바로 뒤 없다(AC-17024.12)
            // 환자 줄 표는 규칙에 넣은 코드의 줄일 때만 받는다(AC-17024.7)
            var need = new HashSet<string>(rules.SelectMany(r => new[] { r.Code }.Concat(r.With)));
            Assert.All(table.Exports.Where(e => e.Patients), e => Assert.Contains(table.Rows[e.Line].Code, need));
            return got;
        }
        finally { AgentKit.Wipe(temp); }
    }

    private static readonly FakeTable.Row Own = R("OWN", "씨암 주사", (1, 1), (2, 1), (3, 2));
    private static readonly FakeTable.Row With = R("WITH", "조영제", (2, 1), (3, 1), (9, 5));

    [Theory(DisplayName = "AC-17024.6 화면 밖 줄도 밀림 막대로 보이게 한 뒤 한 번씩 눌러 뺄 수를 센다")]
    [InlineData(3, 7)]
    [InlineData(0, 1)]      // 검색 바로 뒤 골라져 있는 첫 줄
    [InlineData(5, 40)]
    [InlineData(36, 36 + 35)] // 한 쪽이 37줄이라 지나친 줄: 위 화살표로 돌아감
    [InlineData(35, 92)]
    [InlineData(91, 2)]
    public void AC_17024_6_counts_wherever_the_line_is(int own, int with)
    {
        foreach (var lag in new[] { 0, 1 })
        {
            var table = Table((own, Own), (with, With));
            table.Lag = lag;
            Assert.Equal(3, Assert.Single(Run(table, Rule("OWN", false, "WITH"))).Qty);
            Assert.Equal(2, table.Exports.Where(e => e.Patients).Select(e => e.Line).Distinct().Count());
        }
    }

    [Theory(DisplayName = "AC-17024.12 환자 줄 표가 하나라도 안 맞으면 한 번 더 받아 보고, 그래도 아니면 못 알아냄")]
    [InlineData("[처방] 씨암 주사", "[처방] 다른 주사")]
    [InlineData("<td>1</td><td>1</td><td>2</td>", "<td>1</td><td>1</td><td>3</td>")] // 총투여량 합이 위 표와 다름
    [InlineData("<td>" + AgentKit.Day + "</td>", "<td>2026-01-02</td>")]
    [InlineData("<tr><td>3</td>", "<tr><td>가</td>")] // 차트번호
    [InlineData("<td>2</td></tr>", "<td>둘</td></tr>")] // 총투여량
    public void AC_17024_12_a_slip_that_does_not_match_is_never_counted(string from, string to)
    {
        foreach (var times in new[] { 1, int.MaxValue })
        {
            var hits = 0;
            var table = Table((3, Own), (7, With));
            table.SpoilTimes = times;
            table.Spoil = text =>
            {
                if (text.Contains(from)) hits++;
                return text.Replace(from, to);
            };
            Assert.Equal(times == 1 ? 3 : (double?)null, Assert.Single(Run(table, Rule("OWN", false, "WITH"))).Qty);
            Assert.True(hits > 0);
        }
    }

    [Fact(DisplayName = "AC-17024.12 두 번 받아도 안 맞으면 그 코드는 못 알아냄이고 더 받지 않는다")]
    public void AC_17024_12_patients_are_read_twice_at_most()
    {
        var table = Table((3, Own), (7, With));
        table.SpoilTimes = 2;
        table.Spoil = text => text.Replace("<td>2</td></tr>", "<td>둘</td></tr>");
        Assert.Null(Assert.Single(Run(table, Rule("OWN", false, "WITH"))).Qty);
        Assert.Equal(2, table.Exports.Count(e => e.Patients && e.Line == 3));
    }

    /// <summary>볼 줄 열둘 가운데 앞의 몇은 검색 뒤 처방이 하나 더 들어갔다</summary>
    [Theory(DisplayName = "AC-17024.14 검색 뒤 수가 바뀐 줄은 다시 누르지 않고 그 줄만 못 읽은 것으로 둔다")]
    [InlineData(0)]
    [InlineData(3)]
    [InlineData(6)]
    [InlineData(12)]
    public void AC_17024_14_a_moved_line_is_left_at_once(int moved)
    {
        foreach (var renamed in new[] { false, true })
        {
            var table = Table();
            var want = Enumerable.Range(1, 12).Select(i => i * 7).ToList();
            bool Moved(int line) => want.IndexOf(line) is var k && k >= 0 && k < moved;
            if (renamed) table.Renamed = Moved;
            else table.Since = line => Moved(line) ? 1 : 0;
            var steps = new List<RxStep>();
            var temp = AgentKit.NewTemp();
            try
            {
                using var run = AgentKit.Folders(temp).Create();
                var got = RxPatients.Slips(table, run, AgentKit.Day, table.Lines(), Array.Empty<int>(), want, CancellationToken.None, _ => { }, steps.Add);
                Assert.Equal(want.Where(i => !Moved(i)), got.Where(p => p.Value != null).Select(p => p.Key));
                Assert.Empty(Directory.GetFiles(run.Path));
            }
            finally { AgentKit.Wipe(temp); }
            Assert.InRange(table.Exports.Count, 12, 36);
            Assert.Equal(12 - moved, table.Exports.Count(e => e.Patients));
            // 줄마다 몇째인지, 끝나면 못 읽은 수와 그 가운데 수가 바뀐 수(이름이 다른 줄은 바뀐 수에 안 셈)
            Assert.Equal(Enumerable.Range(1, 12).Concat(new[] { 12 }), steps.Select(s => s.At));
            Assert.All(steps, s => Assert.Equal(12, s.Of));
            Assert.Equal((moved, renamed ? 0 : moved), (steps.Last().Unread, steps.Last().Moved));
        }
    }

    private static IReadOnlyDictionary<int, IReadOnlyDictionary<long, double>?> Slips(FakeTable table, params int[] want)
    {
        var temp = AgentKit.NewTemp();
        try
        {
            using var run = AgentKit.Folders(temp).Create();
            return RxPatients.Slips(table, run, AgentKit.Day, table.Lines(), Array.Empty<int>(), want, CancellationToken.None, _ => { });
        }
        finally { AgentKit.Wipe(temp); }
    }

    [Theory(DisplayName = "AC-17024.14 이름이 같은 줄의 수가 바뀌어 옆줄과 같아져도 그 환자를 옆줄 것으로 세지 않는다")]
    [InlineData(10, 11, 9)]
    [InlineData(11, 10, 9)]
    [InlineData(50, 51, 49)]
    [InlineData(50, 49, 51)]
    public void AC_17024_14_a_moved_line_never_becomes_its_neighbour(int a, int b, int near)
    {
        foreach (var page in new[] { 35, 36, 37 })
        {
            var table = Table((a, R("A", "같은 이름", (1, 5))), (b, R("B", "같은 이름", (2, 6))));
            table.Page = page;
            table.Since = line => line == a || line == near ? 1 : 0;
            var got = Slips(table, a, b);
            Assert.Null(got[a]);
            if (got[b] != null) Assert.Equal(new[] { 2L }, got[b]!.Keys);
        }
    }

    [Fact(DisplayName = "AC-17024.14 볼 줄 말고 모두 바뀐 날에도 볼 줄은 읽는다")]
    public void AC_17024_14_moved_neighbours_do_not_stop_the_walk()
    {
        foreach (var page in new[] { 35, 36, 37 })
        {
            var want = new[] { 3, 20, 45, 47, 80, 91 };
            var table = Table();
            table.Page = page;
            table.Since = line => want.Contains(line) ? 0 : 1;
            Assert.Equal(want, Slips(table, want).Where(p => p.Value != null).Select(p => p.Key));
            Assert.InRange(table.Exports.Count, 12, 40);
        }
        // 검색 바로 뒤 골라져 있는 첫 줄: 이웃 셋이 바뀌면 그 줄만 못 읽고 나머지는 읽는다
        var first = Table();
        first.Since = line => line is 1 or 2 or 3 ? 1 : 0;
        Assert.Equal(new[] { 20, 60 }, Slips(first, 0, 20, 60).Where(p => p.Value != null).Select(p => p.Key).Where(k => k > 0));
    }

    [Fact(DisplayName = "AC-17024.12 환자 줄이 하나도 없는 표는 환자가 없다고 보지 않는다")]
    public void AC_17024_12_an_empty_patient_table_is_unknown()
    {
        // 같이 있을 처방: 위 표에는 총투여량 0인 줄이 있는데 환자 줄 표가 비어 나옴
        var table = Table((3, Own), (7, R("WITH", "조영제", (2, 0))));
        Assert.Equal(1, Assert.Single(Run(table, Rule("OWN", false, "WITH"))).Qty);
        var empty = Table((3, Own), (7, R("WITH", "조영제")));
        Assert.Null(Assert.Single(Run(empty, Rule("OWN", false, "WITH"))).Qty);
    }

    [Theory(DisplayName = "AC-17024.13 이름이 같고 총투여량을 못 읽은 줄이 있으면 그 줄의 환자로 세지 않는다")]
    [InlineData(0, 1)]
    [InlineData(3, 4)]
    [InlineData(4, 3)]
    public void AC_17024_13_an_unread_line_of_the_same_name(int unread, int own)
    {
        foreach (var lag in new[] { 0, 1, 2, 3 })
        {
            // 화면의 실제 합은 볼 줄과 같은 4인데 위 표 엑셀에서는 총투여량을 못 읽음
            var table = Table((unread, R("DARK", "씨암 주사", (2, 4))), (own, Own), (20, With));
            table.Unread.Add(unread);
            table.Lag = lag;
            Assert.Contains(RunOnly(table, Rule("OWN", false, "WITH")), new double?[] { 3, null });
            Assert.DoesNotContain(table.Exports, e => e.Patients && e.Line == unread);
            if (lag == 0) Assert.Equal(3, Assert.Single(Run(Again(table), Rule("OWN", false, "WITH"))).Qty);
        }

        static FakeTable Again(FakeTable t)
        {
            var one = new FakeTable(t.Rows);
            foreach (var i in t.Unread) one.Unread.Add(i);
            return one;
        }
    }

    [Fact(DisplayName = "AC-17024.7 총투여량을 못 읽은 줄을 눌렀으면 다른 자리로 확인하고 남은 코드도 센다")]
    public void AC_17024_7_an_unread_line_does_not_end_the_walk()
    {
        // 한 쪽이 짐작(35줄)보다 1 · 2줄 더 밀려 못 읽은 줄 위에 떨어져도
        foreach (var page in new[] { 35, 36, 37 })
            foreach (var dark in new[] { 59, 60, 61, 62, 63 })
            {
                var table = Table((3, Own), (60, With), (dark, R("DARK", "안 읽힘", (2, 4))));
                if (dark == 60) table.Rows[61] = With;
                table.Page = page;
                table.Unread.Add(dark);
                Assert.Equal(3, Assert.Single(Run(table, Rule("OWN", false, "WITH"))).Qty);
            }
    }

    [Fact(DisplayName = "AC-17024.7 규칙 밖 줄에서 옮겨 오면 왼쪽 표로 바뀐 것을 본 뒤에만 환자 줄을 받는다")]
    public void AC_17024_7_never_reads_other_patients()
    {
        var table = Table((3, Own), (7, With));
        table.Lag = 1; // 늦게 바뀜: 바로 받으면 앞 줄(규칙 밖)의 환자 줄이 나온다
        Assert.Equal(3, Assert.Single(Run(table, Rule("OWN", false, "WITH"))).Qty);
        Assert.False(table.Exports[0].Patients);
        // 끝내 안 바뀌면 받지 않고 못 알아냄
        var stuck = Table((3, Own), (7, With));
        stuck.Lag = 99;
        Assert.Null(Assert.Single(Run(stuck, Rule("OWN", false, "WITH"))).Qty);
        Assert.DoesNotContain(stuck.Exports, e => e.Patients);
        Assert.True(stuck.Clicks.Count <= RxPatients.Presses);
    }

    [Fact(DisplayName = "AC-17024.7 아래 표가 한 박자씩 늦어도 자리를 잘못 알지 않는다")]
    public void AC_17024_7_one_click_behind()
    {
        foreach (var (own, with, twin) in new[] { (3, 7, 60), (3, 7, 4), (5, 40, 6), (0, 1, 2) })
        {
            var table = Table((own, Own), (with, With), (twin, R("TWIN", "씨암 주사", (2, 4))));
            table.Behind = true;
            Assert.Contains(Assert.Single(Run(table, Rule("OWN", false, "WITH"))).Qty, new double?[] { 3, null });
        }
    }

    [Fact(DisplayName = "AC-17024.7 이름만 같은 줄은 총투여량까지 봐서 가른다")]
    public void AC_17024_7_same_name_different_qty()
    {
        var table = Table((3, Own), (4, R("OTHER", "씨암 주사", (2, 9))), (7, With));
        Assert.Equal(3, Assert.Single(Run(table, Rule("OWN", false, "WITH"))).Qty);
    }

    [Theory(DisplayName = "AC-17024.13 이름 · 총투여량이 같은 두 줄은 앞뒤로 하나뿐인 줄을 눌러 자리를 확인한다")]
    [InlineData(3, 4)]
    [InlineData(4, 3)]
    [InlineData(0, 1)]
    [InlineData(50, 51)]
    public void AC_17024_13_twin_lines(int own, int twin)
    {
        foreach (var lag in new[] { 0, 1 })
        {
            var table = Table((own, Own), (twin, R("TWIN", "씨암 주사", (2, 4))), (20, With));
            table.Lag = lag;
            Assert.Equal(3, Assert.Single(Run(table, Rule("OWN", false, "WITH"))).Qty);
        }
        // 누르는 사이 표가 밀리면(자리 번호가 달라짐) 쓰지 않는다: 쌍둥이 환자로 세지 않는다
        var moved = Table((own, Own), (twin, R("TWIN", "씨암 주사", (2, 4))), (20, With));
        moved.Drift = n => n == 1 ? 1 : 0;
        Assert.NotEqual(4, RunOnly(moved, Rule("OWN", false, "WITH")));
    }

    /// <summary>받은 표가 어느 줄 것인지는 안 보고 뺄 수만</summary>
    private static double? RunOnly(FakeTable table, RxRule rule)
    {
        var temp = AgentKit.NewTemp();
        try
        {
            using var run = AgentKit.Folders(temp).Create();
            return Assert.Single(RxPatients.Run(table, run, AgentKit.Day, table.Lines(), new[] { rule }, CancellationToken.None, _ => { })).Qty;
        }
        finally { AgentKit.Wipe(temp); }
    }

    [Theory(DisplayName = "AC-17024.13 같은 이름이 많고 늦게 바뀌는 표를 마구 섞어도 틀린 수는 한 번도 나오지 않는다")]
    [InlineData(20261221, false, 250)]
    [InlineData(20261222, true, 250)] // 총투여량을 못 읽은 줄도 섞임
    public void AC_17024_13_never_a_wrong_number(int seed, bool dark, int least)
    {
        var random = new Random(seed);
        var known = 0;
        for (var round = 0; round < 400; round++)
        {
            var count = random.Next(3, 110);
            // 이름 · 총투여량이 겹치는 줄이 섞임
            var rows = Enumerable.Range(0, count).Select(i => random.Next(4) == 0
                ? R("C" + i, "겹침" + random.Next(3), (random.Next(1, 6), 1), (random.Next(6, 9), random.Next(1, 3)))
                : R("C" + i, "처방" + i, (random.Next(1, 6), 1), (random.Next(6, 9), 2))).ToList();
            var table = new FakeTable(rows) { Page = random.Next(30, 38), Arrow = random.Next(1, 4), Lag = random.Next(0, 3), Behind = random.Next(4) == 0 };
            if (dark) foreach (var i in Enumerable.Range(0, count).Where(_ => random.Next(20) == 0)) table.Unread.Add(i);
            string Any() => rows[random.Next(count)].Code;
            var own = Any();
            var with = new[] { Any(), Any() }.Where(c => c != own).Distinct().ToArray();
            if (with.Length == 0) continue;
            var rule = Rule(own, random.Next(2) == 0, with);
            var mine = rows.Single(r => r.Code == own);
            var hit = mine.Patients.Where(p => rule.All ? with.All(c => Has(c, p.Chart)) : with.Any(c => Has(c, p.Chart))).Sum(p => p.Qty);
            // Behind이면 규칙 밖 환자 줄을 안 읽는지까지는 못 지킨다(표가 끝내 안 맞는 화면) — 수만 본다
            var got = table.Behind ? RunOnly(table, rule) : Assert.Single(Run(table, rule)).Qty;
            Assert.True(got == null || got == hit, $"{round}: {got} ≠ {hit}");
            if (got != null) known++;

            bool Has(string code, long chart) => rows.Single(r => r.Code == code).Patients.Any(p => p.Chart == chart);
        }
        Assert.True(known > least, $"알아낸 수 {known}");
    }

    [Fact(DisplayName = "AC-17024.13 하나뿐인 줄이 보이지 않으면 어림하지 않는다")]
    public void AC_17024_13_no_single_line_to_check()
    {
        var table = new FakeTable(new[] { R("OWN", "같은 이름", (1, 2)), R("TWIN", "같은 이름", (2, 2)), R("WITH", "같은 이름", (1, 2)) });
        Assert.Null(Assert.Single(Run(table, Rule("OWN", false, "WITH"))).Qty);
        Assert.DoesNotContain(table.Exports, e => e.Patients);
    }

    [Fact(DisplayName = "AC-17024.5 걸릴 수 없는 규칙이면 아무것도 누르지 않는다")]
    public void AC_17024_5_nothing_to_press()
    {
        var table = Table((3, Own));
        Assert.Equal(0, Assert.Single(Run(table, Rule("OWN", false, "WITH"))).Qty);
        Assert.Empty(table.Clicks);
        Assert.Empty(table.Exports);
    }

    [Fact(DisplayName = "AC-17024.6 누를 조건이 안 맞거나 막대가 없으면 남은 코드도 보지 않는다")]
    public void AC_17024_6_gives_up_together()
    {
        var rules = new[] { Rule("OWN", false, "WITH"), Rule("C50", false, "C51") };
        var busy = Table((3, Own), (7, With));
        busy.ClickWorks = false;
        Assert.All(Run(busy, rules), x => Assert.Null(x.Qty));
        Assert.Single(busy.Clicks);

        var noBar = Table((3, Own), (7, With));
        noBar.BarWorks = false;
        Assert.Equal(new double?[] { 3, null }, Run(noBar, rules).Select(x => x.Qty)); // 보이는 줄은 셌다
        Assert.Equal(1, noBar.Scrolls);

        var none = Table((3, Own), (7, With));
        none.Visible = 0;
        Assert.All(Run(none, rules), x => Assert.Null(x.Qty));
        Assert.Empty(none.Clicks);
    }

    [Fact(DisplayName = "AC-17024.6 받기를 두 번 못 하면 그만하고, 남은 파일도 지운다")]
    public void AC_17024_6_two_failed_exports()
    {
        var once = Table((3, Own), (7, With));
        once.FailExport = n => n == 0 ? FstatCodes.Save : null;
        Assert.Null(Assert.Single(Run(once, Rule("OWN", false, "WITH"))).Qty);

        var table = Table((3, Own), (7, With));
        table.FailExport = _ => FstatCodes.Window;
        Assert.All(Run(table, Rule("OWN", false, "WITH"), Rule("C50", false, "C51")), x => Assert.Null(x.Qty));
        Assert.Equal(2, table.Exports.Count);
    }

    [Theory(DisplayName = "AC-17024.10 회차를 멈추는 번호는 못 알아냄으로 바꾸지 않는다")]
    [InlineData(FstatCodes.Login, "E-AUTO-UIS-LOGIN")]
    [InlineData(FstatCodes.Backup, "E-AUTO-UIS-BACKUP")]
    [InlineData(FstatCodes.Cancelled, "E-AUTO-CANCELLED")]
    public void AC_17024_10_run_stopping_codes(string code, string want)
    {
        var table = Table((3, Own), (7, With));
        table.FailExport = _ => code;
        Assert.Equal(want, Assert.Throws<AgentException>(() => Run(table, Rule("OWN", false, "WITH"))).Code);
        Assert.Single(table.Exports);
    }

    // ---- 회차 전체 ----

    private static ErpUisFile Reader(byte[] bytes, string day) =>
        bytes.Length > 0 && bytes[0] == (byte)'<' ? UisErpRead.ReadFor(bytes, AgentKit.Today, day) : AgentKit.FakeReader(bytes, day);

    private static List<ExportFile> Export(FakeTable table, IReadOnlyList<RxRule> rules, List<CodeRow>? rows = null)
    {
        var temp = AgentKit.NewTemp();
        try
        {
            using var run = AgentKit.Folders(temp).Create();
            return ExportRun.Run(table, run, Reader, AgentKit.Day, CancellationToken.None, (_, _, _, _) => { }, r => rows?.AddRange(r), rules).ToList();
        }
        finally { AgentKit.Wipe(temp); }
    }

    [Fact(DisplayName = "AC-17024.4 규칙이 없으면 아래쪽 표를 누르지 않고 답도 앞 판과 같다")]
    public void AC_17024_4_no_rules_is_the_same_run()
    {
        var table = Table((3, Own), (7, With));
        var two = Export(table, Array.Empty<RxRule>()).Single(f => f.Report == 2);
        Assert.Empty(table.Clicks);
        Assert.Empty(table.Exports);
        Assert.DoesNotContain("excluded", two.ReadJson);
    }

    [Fact(DisplayName = "AC-17024.4 뺄 수만 보고서 2에 붙고 환자 글 · 차트번호는 답에 없다(AC-17024.11)")]
    public void AC_17024_4_only_numbers_come_back()
    {
        var own = R("OWN", "씨암 주사", (10000001, 1), (10000002, 1));
        var table = Table((3, own), (7, R("WITH", "조영제", (10000002, 3))));
        var files = Export(table, new[] { Rule("OWN", false, "WITH") });
        Assert.Equal(new[] { 1, 2, 3, 4, 5, 6 }, files.Select(f => f.Report));
        Assert.Contains("\"excluded\":[{\"key\":\"carm\",\"code\":\"OWN\",\"qty\":1}]", files[1].ReadJson);
        Assert.All(files, f => Assert.All(AgentKit.FakeTexts.Concat(new[] { "1000000" }), t => Assert.DoesNotContain(t, f.ReadJson ?? "")));
    }

    [Fact(DisplayName = "AC-17024.4 뺄 수를 못 알아내도 위쪽 표에서 읽은 것은 버리지 않는다")]
    public void AC_17024_4_upper_table_is_kept()
    {
        var table = Table((3, Own), (7, With));
        table.ClickWorks = false;
        var files = Export(table, new[] { Rule("OWN", false, "WITH") });
        Assert.Contains("\"excluded\":[{\"key\":\"carm\",\"code\":\"OWN\"}]", files[1].ReadJson);
        Assert.Contains("\"code\":\"OWN\"", files[1].ReadJson);
        Assert.Null(files[1].Code);
        Assert.All(files, f => Assert.NotNull(f.ReadJson));
        // 회차가 멈춰도 코드 줄은 먼저 알렸다(AC-17015.2)
        var rows = new List<CodeRow>();
        var stop = Table((3, Own), (7, With));
        stop.FailExport = _ => FstatCodes.Backup;
        Assert.Throws<AgentException>(() => Export(stop, new[] { Rule("OWN", false, "WITH") }, rows));
        Assert.Equal(93, rows.Count);
    }

    // ---- 누를 자리 ----

    [Fact(DisplayName = "AC-17024.6 줄 자리: 표 왼쪽 + 60, 표 위 + 27부터 18씩, 온전히 보이는 줄만(의원 PC 658px = 35줄)")]
    public void AC_17024_6_row_points()
    {
        Assert.Equal(35, RowClicker.RxVisible(658));
        Assert.Equal("160,227", At(0));
        Assert.Equal("160,245", At(1));
        Assert.Equal("160,839", At(34));
        Assert.Throws<ArgumentOutOfRangeException>(() => RowClicker.RxPoint(100, 200, 658, 35));
        Assert.Throws<ArgumentOutOfRangeException>(() => RowClicker.RxPoint(100, 200, 658, -1));
        Assert.Equal(0, RowClicker.RxVisible(10));

        static string At(int slot)
        {
            var p = RowClicker.RxPoint(100, 200, 658, slot);
            return $"{p.X},{p.Y}";
        }
    }
}
