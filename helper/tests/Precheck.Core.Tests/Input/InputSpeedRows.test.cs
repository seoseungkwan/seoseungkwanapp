using System;
using System.Collections.Generic;
using System.Linq;
using Precheck.Core.Bit;
using Precheck.Core.Input;
using Precheck.Core.Tests.Bit;
using Xunit;

namespace Precheck.Core.Tests.Input;

/// <summary>
/// 번호가 짧은 환자의 줄 셈하기(memo-input-speed REQ-18307). 비트 검색은 그 숫자가 든 번호를 모두 보이므로, 기간의 접수 줄로 목록을 셈해 찾는 줄부터 연다.
/// 셈이 틀려도 열린 환자와 진료일이 맞아야 연 것으로 보는 것은 그대로다. 환자는 모두 지어낸 값이다.
/// </summary>
public class InputSpeedRowsTests
{
    private sealed class Clock : IWaitClock
    {
        public long NowMs { get; private set; }

        public void Sleep(int ms) => NowMs += ms;
    }

    /// <summary>접수 하나. At은 yyyyMMddHHmm.</summary>
    private sealed class Visit
    {
        public Visit(string chart, string at)
        {
            Chart = chart;
            At = at;
        }

        public string Chart { get; }
        public string At { get; }
        public string Day => At.Substring(0, 8);
        public string DateText => At.Substring(0, 4) + "-" + At.Substring(4, 2) + "-" + At.Substring(6, 2);
    }

    /// <summary>줄마다 열리는 접수를 정해 둔 내원내역 목록.</summary>
    private sealed class Screen : IVisitRowScreen
    {
        private readonly Clock clock;
        private readonly IReadOnlyList<Visit> rows;
        private Visit shown = new Visit("900099", "202609010900");
        private Visit? next;
        private long changeAt;

        public Screen(Clock clock, IReadOnlyList<Visit> rows)
        {
            this.clock = clock;
            this.rows = rows;
        }

        public List<int> Opened { get; } = new List<int>();

        /// <summary>눌러도 화면이 바뀌지 않는 줄.</summary>
        public HashSet<int> Dead { get; } = new HashSet<int>();

        public DialogState ReadDialog() => DialogState.None;

        public bool PressUnsavedRxOk() => false;

        public ChartIdentity ReadIdentity()
        {
            Apply();
            return new ChartIdentity(shown.Chart, NameOf(shown.Chart), null);
        }

        public string? ReadWorkDate()
        {
            Apply();
            return shown.DateText;
        }

        public void Relocate()
        {
        }

        public bool ListPointVisible() => true;

        public string? OpenListRow(int row, int up)
        {
            Opened.Add(row);
            if (Dead.Contains(row)) return null;
            next = rows[row];
            changeAt = clock.NowMs + 300;
            return null;
        }

        private void Apply()
        {
            if (next == null || clock.NowMs < changeAt) return;
            shown = next;
            next = null;
        }
    }

    private static string NameOf(string chart) => "가상환자" + chart;

    /// <summary>열흘 동안 날마다: 37번은 이틀, 41번은 이틀, 나머지는 37이나 41이 든 번호들.</summary>
    private static List<Visit> Period()
    {
        var all = new List<Visit>();
        string[] others = { "137", "2376", "379", "3712", "10371", "1418", "4102", "541" };
        for (var day = 1; day <= 10; day++)
        {
            for (var n = 0; n < others.Length; n++)
            {
                if ((day + n) % 3 == 0) continue;
                all.Add(new Visit(others[n], $"202610{day:00}{9 + (n * 5 + day) % 8:00}{(n * 7 + day) % 60:00}"));
            }
        }
        all.Add(new Visit("37", "202610031415"));
        all.Add(new Visit("37", "202610081105"));
        all.Add(new Visit("41", "202610051530"));
        all.Add(new Visit("41", "202610091002"));
        all.Add(new Visit("900001", "202610041000"));
        return all;
    }

    private static InputPace Pace(IEnumerable<Visit> visits, bool times = true) =>
        new InputPace(visits.GroupBy(visit => visit.Chart).ToDictionary(
            patient => patient.Key,
            patient => (IReadOnlyList<string>)patient.Select(visit => times ? visit.At : visit.Day).OrderBy(at => at, StringComparer.Ordinal).ToArray()));

    private static long Number(Visit visit) => long.Parse(visit.Chart);

    private static List<Visit> Listed(IEnumerable<Visit> visits, string chart, string order)
    {
        var found = visits.Where(visit => visit.Chart.IndexOf(chart, StringComparison.Ordinal) >= 0);
        return (order switch
        {
            "시각 최근" => found.OrderByDescending(visit => visit.At, StringComparer.Ordinal),
            "시각 옛날" => found.OrderBy(visit => visit.At, StringComparer.Ordinal),
            "날짜 최근 시각 옛날" => found.OrderByDescending(visit => visit.Day, StringComparer.Ordinal).ThenBy(visit => visit.At, StringComparer.Ordinal),
            "날짜 옛날 시각 최근" => found.OrderBy(visit => visit.Day, StringComparer.Ordinal).ThenByDescending(visit => visit.At, StringComparer.Ordinal),
            "날짜 최근 번호순" => found.OrderByDescending(visit => visit.Day, StringComparer.Ordinal).ThenBy(Number),
            "날짜 옛날 번호순" => found.OrderBy(visit => visit.Day, StringComparer.Ordinal).ThenBy(Number),
            "번호 작은 것부터" => found.OrderBy(Number).ThenByDescending(visit => visit.At, StringComparer.Ordinal),
            "번호 큰 것부터" => found.OrderByDescending(Number).ThenBy(visit => visit.At, StringComparer.Ordinal),
            _ => throw new ArgumentOutOfRangeException(nameof(order)),
        }).ToList();
    }

    private static ChartOpenResult Open(Screen screen, Clock clock, PatientRows rows, string chart, string date) =>
        VisitOpener.OpenRows(screen, clock, clock.NowMs, rows, 20, chart, NameOf(chart), date, true);

    [Theory(DisplayName = "AC-18307.1 목록이 어떤 차례여도 몇 줄 안에 배우고, 다음 사람은 셈한 줄을 바로 연다")]
    [InlineData("시각 최근", 1, 1)]
    [InlineData("시각 옛날", 2, 1)]
    [InlineData("날짜 최근 시각 옛날", 3, 1)]
    [InlineData("날짜 옛날 시각 최근", 4, 1)]
    [InlineData("날짜 최근 번호순", 6, 4)]
    [InlineData("날짜 옛날 번호순", 6, 4)]
    [InlineData("번호 작은 것부터", 8, 2)]
    [InlineData("번호 큰 것부터", 8, 2)]
    public void FindsShortNumber(string order, int first, int second)
    {
        var clock = new Clock();
        var visits = Period();
        var pace = Pace(visits);

        var list = Listed(visits, "37", order);
        Assert.True(list.Count > 30);
        var screen = new Screen(clock, list);
        Assert.Equal(ChartOpenKind.Opened, Open(screen, clock, new PatientRows(list.Count, pace, "37"), "37", "2026-10-03").Kind);
        Assert.InRange(screen.Opened.Count, 1, first);
        Assert.Equal(screen.Opened.Count, screen.Opened.Distinct().Count());

        var other = Listed(visits, "41", order);
        var again = new Screen(clock, other);
        Assert.Equal(ChartOpenKind.Opened, Open(again, clock, new PatientRows(other.Count, pace, "41"), "41", "2026-10-09").Kind);
        Assert.InRange(again.Opened.Count, 1, second);
        Assert.True(pace.TakeUsed());
    }

    [Fact(DisplayName = "AC-18307.1 접수 시각을 모르면 그날 줄들 안에서 찾는다")]
    public void FindsWithoutTimes()
    {
        var clock = new Clock();
        var visits = Period();
        var list = Listed(visits, "37", "시각 최근");
        var screen = new Screen(clock, list);
        Assert.Equal(ChartOpenKind.Opened, Open(screen, clock, new PatientRows(list.Count, Pace(visits, times: false), "37"), "37", "2026-10-03").Kind);
        Assert.All(screen.Opened, row => Assert.Equal("20261003", list[row].Day));
    }

    [Fact(DisplayName = "AC-18307.1 앞사람에게서 옛날 먼저를 배웠으면 최근 먼저로 열어 보지 않는다")]
    public void UsesLearnedDirection()
    {
        var clock = new Clock();
        var visits = Period();
        var pace = Pace(visits);
        pace.Learn(VisitOrder.OldestFirst);
        var list = Listed(visits, "37", "시각 옛날");
        var screen = new Screen(clock, list);
        Assert.Equal(ChartOpenKind.Opened, Open(screen, clock, new PatientRows(list.Count, pace, "37"), "37", "2026-10-08").Kind);
        Assert.Single(screen.Opened);
    }

    [Theory(DisplayName = "AC-18307.2 묶음을 시작한 뒤 접수가 셋까지 늘거나 목록에 없는 줄이 있어도 가까운 줄부터 연다")]
    [InlineData(3)]
    [InlineData(-3)]
    public void AllowsSmallDifference(int change)
    {
        var clock = new Clock();
        var visits = Period();
        var pace = Pace(visits);
        var listed = change > 0
            ? visits.Concat(Enumerable.Range(0, change).Select(n => new Visit("37" + (50 + n), "20261010180" + n))).ToList()
            : visits.Except(visits.Where(visit => visit.Chart == "379").Take(-change)).ToList();
        var list = Listed(listed, "37", "시각 최근");
        Assert.Equal(change, list.Count - Listed(visits, "37", "시각 최근").Count);
        var screen = new Screen(clock, list);
        Assert.Equal(ChartOpenKind.Opened, Open(screen, clock, new PatientRows(list.Count, pace, "37"), "37", "2026-10-03").Kind);
        Assert.InRange(screen.Opened.Count, 1, 4);
    }

    [Fact(DisplayName = "AC-18307.2 줄 수가 많이 다르면 지금처럼 맨 위부터 연다")]
    public void OpensFromTopWhenCountsDiffer()
    {
        var clock = new Clock();
        var visits = Period();
        // 처방코드 칸으로 거른 목록: 셈한 수보다 훨씬 적다
        var list = Listed(visits, "37", "시각 최근").Where(visit => visit.Chart == "37" || visit.Chart == "379").ToList();
        var screen = new Screen(clock, list);
        var pace = Pace(visits);
        Assert.Equal(ChartOpenKind.Opened, Open(screen, clock, new PatientRows(list.Count, pace, "37"), "37", "2026-10-08").Kind);
        Assert.Equal(Enumerable.Range(0, screen.Opened.Count), screen.Opened);
        Assert.False(pace.TakeUsed());
    }

    [Fact(DisplayName = "AC-18307.2 맞는 차례가 하나도 없으면 안 연 줄을 맨 위부터 한 번씩만 열고, 다음 사람도 맨 위부터 연다")]
    public void FallsBackToTop()
    {
        var clock = new Clock();
        var visits = Period();
        var pace = Pace(visits);
        // 이름순처럼 도우미가 모르는 차례: 끝자리로 섞는다
        List<Visit> Mixed(string chart) => Listed(visits, chart, "시각 최근").Select((visit, n) => (visit, Key: n * 17 % 41)).OrderBy(row => row.Key).Select(row => row.visit).ToList();
        var list = Mixed("37");
        var screen = new Screen(clock, list);
        Assert.Equal(ChartOpenKind.Opened, Open(screen, clock, new PatientRows(list.Count, pace, "37"), "37", "2026-10-08").Kind);
        Assert.Equal(screen.Opened.Count, screen.Opened.Distinct().Count());

        var next = Mixed("41");
        var again = new Screen(clock, next);
        Assert.Equal(ChartOpenKind.Opened, Open(again, clock, new PatientRows(next.Count, pace, "41"), "41", "2026-10-09").Kind);
        Assert.Equal(Enumerable.Range(0, again.Opened.Count), again.Opened);
    }

    [Fact(DisplayName = "AC-18307.3 같은 목록에서 다른 환자로 확인된 줄은 다른 날을 찾을 때 다시 열지 않는다")]
    public void SkipsRowsOfOthers()
    {
        var clock = new Clock();
        var visits = Period();
        var list = Listed(visits, "37", "날짜 최근 번호순");
        var rows = new PatientRows(list.Count, Pace(visits), "37");
        var screen = new Screen(clock, list);
        Assert.Equal(ChartOpenKind.Opened, Open(screen, clock, rows, "37", "2026-10-03").Kind);
        Assert.Equal(ChartOpenKind.Opened, Open(screen, clock, rows, "37", "2026-10-08").Kind);
        Assert.Equal(screen.Opened.Count, screen.Opened.Distinct().Count());
    }

    [Fact(DisplayName = "AC-18307.3 화면이 그대로인 줄로는 차례를 지우지 않는다")]
    public void DoesNotLearnFromDeadRow()
    {
        var clock = new Clock();
        var visits = Period();
        var pace = Pace(visits);
        var list = Listed(visits, "37", "시각 최근");
        var target = list.FindIndex(visit => visit.Chart == "37" && visit.Day == "20261003");
        var screen = new Screen(clock, list);
        screen.Dead.Add(target);
        Open(screen, clock, new PatientRows(list.Count, pace, "37"), "37", "2026-10-03");
        Assert.Equal(target, screen.Opened[0]);

        var other = Listed(visits, "41", "시각 최근");
        var again = new Screen(clock, other);
        Assert.Equal(ChartOpenKind.Opened, Open(again, clock, new PatientRows(other.Count, pace, "41"), "41", "2026-10-09").Kind);
        Assert.Single(again.Opened);
    }

    [Fact(DisplayName = "AC-18307.3 셈한 줄에서 이름이 다른 같은 번호가 열리면 연 것으로 보지 않는다")]
    public void StillChecksPatient()
    {
        var clock = new Clock();
        var visits = Period();
        var list = Listed(visits, "37", "시각 최근");
        var screen = new Screen(clock, list);
        var result = VisitOpener.OpenRows(screen, clock, clock.NowMs, new PatientRows(list.Count, Pace(visits), "37"), 20, "37", "다른이름", "2026-10-03", true);
        Assert.Equal(ChartOpenKind.Failed, result.Kind);
    }

    [Fact(DisplayName = "AC-18307.4 검색에서 기다리는 줄 수는 그 숫자가 든 번호의 접수를 모두 센 것이고, 진료일 셈은 그 환자 것만이다")]
    public void CountsEveryoneFound()
    {
        var visits = Period();
        var pace = Pace(visits);
        Assert.Equal(visits.Count(visit => visit.Chart.IndexOf("37", StringComparison.Ordinal) >= 0), pace.RowsOf("37"));
        Assert.Equal(1, pace.RowsOf("900001"));
        Assert.Null(pace.RowsOf("555"));
        Assert.Equal(new[] { "20261003", "20261008" }, pace.DaysOf("37"));
        Assert.Equal(1, pace.VisitsOn("37", "2026-10-03"));
        pace.TurnOff();
        Assert.Null(pace.RowsOf("37"));
    }

    [Fact(DisplayName = "AC-18307.4 같은 숫자가 든 다른 환자가 없으면 지금 방식(배운 날짜 차례)만 쓴다")]
    public void AloneKeepsOldWay()
    {
        var clock = new Clock();
        var visits = new[] { new Visit("900001", "202610051000"), new Visit("900001", "202610121000"), new Visit("900001", "202610191000") };
        var list = Listed(visits, "900001", "시각 최근");
        var screen = new Screen(clock, list);
        Open(screen, clock, new PatientRows(3, Pace(visits), "900001"), "900001", "2026-10-05");
        Assert.Equal(new[] { 0, 2 }, screen.Opened);
    }

    [Fact(DisplayName = "AC-18307.5 접수 줄 문장은 그날 첫 접수 시각 한 칸만 더하고, 진료일 재료에 그 시각을 함께 담는다")]
    public void ReadsFirstArrival()
    {
        Assert.Contains("MIN(c.OcmAcpDtm) FirstAt", Sql.InputVisitCountSql, StringComparison.Ordinal);
        Assert.True(Sql.IsAllowed(Sql.InputVisitCountSql));

        using var rig = new Rig().Registered();
        rig.Session.Answer(Sql.InputVisitCountSql, _ => new[]
        {
            new object?[] { "37", "20261019", 1L, "202610191402" },
            new object?[] { "37", "20261005", 2L, "202610050911" },
            // 시각이 없거나 그날 것이 아니면 날짜만
            new object?[] { "137", "20261005", 1L, null },
            new object?[] { "2376", "20261005", 1L, "202610060911" },
        });
        var days = new BitInputReads(rig.Services).Days("2026-10-01", "2026-10-31")!;
        Assert.Equal(new[] { "202610050911", "202610050911", "202610191402" }, days["37"]);
        Assert.Equal(new[] { "20261005" }, days["137"]);
        Assert.Equal(new[] { "20261005" }, days["2376"]);
        Assert.Equal(new[] { "20261005", "20261005", "20261019" }, new InputPace(days).DaysOf("37"));
    }
}
