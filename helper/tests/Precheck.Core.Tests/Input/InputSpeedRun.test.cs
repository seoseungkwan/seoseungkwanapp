using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.Json;
using Precheck.Core.Bit;
using Precheck.Core.Input;
using Precheck.Core.Protocol;
using Precheck.Core.Tests.Bit;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Input;

/// <summary>
/// 넣기 빠르게(memo-input-speed REQ-18303·18304·18305): 같은 환자 이어 넣기, 저장됐는지 DB로 보기, 잰 숫자 남기기.
/// 비트 화면과 DB는 가짜이고 환자는 모두 지어낸 값이다.
/// </summary>
public class InputSpeedRunTests
{
    private const string Memo = "가짜 메모 1";
    private const string TwoVisits = "같은 날 내원이 여러 건이라 직접 입력해 주세요";

    private sealed class Clock : IWaitClock
    {
        public long NowMs { get; set; }

        public void Sleep(int ms) => NowMs += ms;
    }

    private sealed class FakeReads : IInputBit
    {
        public Func<InputItem, string, bool> IsSaved { get; set; } = (_, _) => false;
        public IReadOnlyDictionary<string, IReadOnlyList<string>>? Visits { get; set; }
        public List<(string From, string To)> Periods { get; } = new List<(string From, string To)>();

        public IReadOnlyDictionary<string, IReadOnlyList<string>>? Days(string from, string to)
        {
            Periods.Add((from, to));
            return Visits;
        }

        public bool Saved(InputItem item, string text) => IsSaved(item, text);

        public StoredMemo? Stored(InputItem item) => null;
    }

    private static InputItem At(int n, int day, string key) => Sample.Item(n, date: "2026-10-" + day.ToString("00"), visitKey: key);

    // ── 차례 ────────────────────────────────────────────────

    [Fact(DisplayName = "AC-18303.1 처음 나온 차례대로 같은 차트번호끼리 잇고, 같은 사람 안의 차례는 받은 그대로다")]
    public void GroupsSamePatient()
    {
        var rig = new RunnerRig();
        var outcome = rig.Run(new[] { At(1, 1, "a1"), At(2, 1, "b1"), At(1, 8, "a8"), At(3, 8, "c8"), At(2, 9, "b9"), At(1, 15, "a15") });
        Assert.Equal(InputStatus.Finished, outcome.Status);
        Assert.Equal(new[] { "a1", "a8", "a15", "b1", "b9", "c8" }, outcome.Results.Select(result => result.VisitKey));
    }

    [Fact(DisplayName = "AC-18303.1 쓰다 멈춘 사람이 먼저이고 그 뒤에 나머지를 잇는다")]
    public void StuckPersonStaysFirst()
    {
        var rig = new RunnerRig();
        rig.Journal.Marks.Add(("c8", JournalState.Writing));
        rig.Ui.Bit[Sample.Item(3).Chart] = Sample.Item(3).Memo;
        var outcome = rig.Run(new[] { At(1, 1, "a1"), At(2, 1, "b1"), At(3, 8, "c8"), At(1, 8, "a8") });
        Assert.Equal(new[] { "c8", "a1", "a8", "b1" }, outcome.Results.Select(result => result.VisitKey));
    }

    [Fact(DisplayName = "AC-18303.3 같은 차트번호가 잇달아 실패하면 한 번만 센다: 세 날이 실패해도 다음 환자로 간다")]
    public void SamePatientFailureCountsOnce()
    {
        var rig = new RunnerRig();
        rig.Ui.OpenOverride = (chart, _, _) => chart == Sample.Item(1).Chart ? ChartOpenResult.Failed("가짜 실패") : null;
        var outcome = rig.Run(new[] { At(1, 1, "a1"), At(1, 8, "a8"), At(1, 15, "a15"), At(1, 22, "a22"), At(2, 1, "b1") });
        Assert.Equal(InputStatus.Finished, outcome.Status);
        Assert.Equal(InputResults.Done, RunnerRig.ResultOf(outcome, "b1").Result);
    }

    [Fact(DisplayName = "AC-18303.3 서로 다른 환자 셋이 잇달아 실패하면 지금처럼 멈춘다")]
    public void DifferentPatientsStillStop()
    {
        var rig = new RunnerRig();
        rig.Ui.OpenOverride = (_, _, _) => ChartOpenResult.Failed("가짜 실패");
        var outcome = rig.Run(new[] { At(1, 1, "a1"), At(1, 8, "a8"), At(2, 1, "b1"), At(3, 1, "c1"), At(4, 1, "d1") });
        Assert.Equal(InputStatus.Stopped, outcome.Status);
        Assert.StartsWith("연속 3명 실패", outcome.Reason, StringComparison.Ordinal);
        Assert.Equal(4, rig.Ui.Opens);
    }

    // ── 확인 창이 떠 있는 동안 늘어난 접수 ──────────────────

    private static FakeReads Visits(params (int Person, string[] Days)[] people) => new FakeReads
    {
        Visits = people.ToDictionary(person => Sample.Item(person.Person).Chart, person => (IReadOnlyList<string>)person.Days),
    };

    [Fact(DisplayName = "AC-18302.4 [확인] 뒤 읽은 줄 수에서 그날 내원이 둘이면 열지 않고 건너뛰고, 다음 사람은 넣는다")]
    public void SkipsDayThatBecameTwo()
    {
        var rig = new RunnerRig { Reads = Visits((1, new[] { "20261001", "20261008", "20261008" }), (2, new[] { "20261008" })) };
        var outcome = rig.Run(new[] { At(1, 8, "a8"), At(1, 1, "a1"), At(2, 8, "b8") });
        Assert.Equal((InputResults.Skipped, TwoVisits), (RunnerRig.ResultOf(outcome, "a8").Result, RunnerRig.ResultOf(outcome, "a8").Reason));
        Assert.Equal(InputResults.Done, RunnerRig.ResultOf(outcome, "a1").Result);
        Assert.Equal(InputResults.Done, RunnerRig.ResultOf(outcome, "b8").Result);
        Assert.Equal(2, rig.Ui.Opens);
    }

    [Fact(DisplayName = "AC-18302.4 그렇게 건너뛴 사람은 '연속 3명 실패'에 세지 않는다")]
    public void TwoVisitsAreNotSetupFailures()
    {
        var twice = new[] { "20261001", "20261001" };
        var rig = new RunnerRig { Reads = Visits((1, twice), (2, twice), (3, twice), (4, new[] { "20261001" })) };
        var outcome = rig.Run(new[] { At(1, 1, "a1"), At(2, 1, "b1"), At(3, 1, "c1"), At(4, 1, "d1") });
        Assert.Equal(InputStatus.Finished, outcome.Status);
        Assert.Equal(InputResults.Done, RunnerRig.ResultOf(outcome, "d1").Result);
    }

    [Fact(DisplayName = "AC-18302.4 '이미 다른 메모' 셋 뒤에 그날 내원이 둘인 사람이 와도 그 사람 때문에 '연속 3명 실패'로 멈추지 않는다")]
    public void TwoVisitsAfterThreeReviewsGoesOn()
    {
        var rig = new RunnerRig { Reads = Visits((4, new[] { "20261001", "20261001" })) };
        for (var n = 1; n <= 3; n++) rig.Ui.Bit[Sample.Item(n).Chart] = "다른 메모";
        var outcome = rig.Run(new[] { At(1, 1, "a1"), At(2, 1, "b1"), At(3, 1, "c1"), At(4, 1, "d1"), At(5, 1, "e1") });
        Assert.Equal(InputStatus.Finished, outcome.Status);
        Assert.Equal(TwoVisits, RunnerRig.ResultOf(outcome, "d1").Reason);
        Assert.Equal(InputResults.Done, RunnerRig.ResultOf(outcome, "e1").Result);
    }

    [Fact(DisplayName = "AC-18302.4 쓰다 멈춘 사람이면 열지 않고 묶음을 멈춘다")]
    public void StuckPersonWithTwoVisitsStops()
    {
        var rig = new RunnerRig { Reads = Visits((1, new[] { "20261001", "20261001" })) };
        rig.Journal.Marks.Add(("a1", JournalState.Writing));
        var outcome = rig.Run(new[] { At(1, 1, "a1"), At(2, 1, "b1") });
        Assert.Equal((InputStatus.Stopped, TwoVisits), (outcome.Status, outcome.Reason));
        Assert.Equal(0, rig.Ui.Opens);
    }

    [Fact(DisplayName = "AC-18302.4 건너뛸 사람이면 떠 있는 저장 안 한 처방 창도 누르지 않는다. 쓰다 멈춘 사람이면 기록을 그대로 두고 멈춘다")]
    public void DoesNotPressRxForSkipped()
    {
        var twice = new[] { "20261001", "20261001" };
        var rig = new RunnerRig { Reads = Visits((1, twice)) };
        rig.Ui.Unsaved = true;
        Assert.Equal(TwoVisits, Assert.Single(rig.Run(new[] { At(1, 1, "a1") }).Results).Reason);
        Assert.Equal((0, 0), (rig.Ui.RxPresses, rig.Ui.Opens));

        var stuck = new RunnerRig { Reads = Visits((1, twice)) };
        stuck.Ui.Unsaved = true;
        stuck.Journal.Marks.Add(("a1", JournalState.Writing));
        var stopped = stuck.Run(new[] { At(1, 1, "a1") });
        Assert.Equal((InputStatus.Stopped, TwoVisits), (stopped.Status, stopped.Reason));
        Assert.Equal((0, 0), (stuck.Ui.RxPresses, stuck.Ui.Opens));
        Assert.Contains(stuck.Journal.Last("a1"), new JournalState?[] { JournalState.Writing, JournalState.WriteUnconfirmed });
    }

    [Fact(DisplayName = "AC-18302.4 빠른 길을 끈 뒤에도 그날이 몇 번인지는 답한다. 모르면 0이다")]
    public void VisitsOnSurvivesTurnOff()
    {
        var pace = new InputPace(new Dictionary<string, IReadOnlyList<string>> { ["900001"] = new[] { "20261001", "20261001", "20261008" } });
        pace.TurnOff();
        Assert.Null(pace.DaysOf("900001"));
        Assert.Equal(2, pace.VisitsOn("900001", "2026-10-01"));
        Assert.Equal(1, pace.VisitsOn("900001", "2026-10-08"));
        Assert.Equal(0, pace.VisitsOn("900002", "2026-10-01"));
        Assert.Equal(0, new InputPace(null).VisitsOn("900001", "2026-10-01"));
    }

    // ── 저장 기다림 ─────────────────────────────────────────

    [Theory(DisplayName = "AC-18304.1 저장된 것이 보이면 바로, 적어도 0.15초 뒤에 넘어가고 끝내 안 보이면 0.7초다")]
    [InlineData(0, 150, true)]
    [InlineData(300, 350, true)]
    [InlineData(5000, 700, false)]
    public void SaveWaitEnds(long savedAt, long endsAt, bool seen)
    {
        var clock = new Clock();
        Assert.Equal(seen, SaveWait.Wait(clock, () => clock.NowMs >= savedAt));
        Assert.Equal(endsAt, clock.NowMs);
    }

    [Fact(DisplayName = "AC-18304.1 0.7초가 되면 DB를 더 읽지 않는다: 읽는 시간이 더해져도 새로 시작하지 않는다")]
    public void NoReadAfterDeadline()
    {
        var clock = new Clock();
        var starts = new List<long>();
        Assert.False(SaveWait.Wait(clock, () =>
        {
            starts.Add(clock.NowMs);
            clock.NowMs += 80;
            return false;
        }));
        Assert.All(starts, at => Assert.InRange(at, 150, 699));
        Assert.InRange(clock.NowMs, 700, 780);

        var plain = new Clock();
        var last = 0L;
        SaveWait.Wait(plain, () => { last = plain.NowMs; return false; });
        Assert.Equal((650L, 700L), (last, plain.NowMs));
    }

    [Fact(DisplayName = "AC-18304.4 남은 시간 채우기는 저장을 누른 때부터 0.7초까지만 쉰다")]
    public void RestFillsUp()
    {
        var clock = new Clock { NowMs = 1200 };
        SaveWait.Rest(clock, 1000);
        Assert.Equal(1700, clock.NowMs);
        SaveWait.Rest(clock, 1000);
        Assert.Equal(1700, clock.NowMs);
    }

    [Fact(DisplayName = "AC-18304.1 DB와 화면 칸이 모두 넣은 글과 같을 때만 저장된 것으로 본다. 다시 읽기는 그대로 한다")]
    public void SavedNeedsDbAndBox()
    {
        var rig = new RunnerRig { Reads = new FakeReads { IsSaved = (item, text) => item.VisitKey == "v1" && text == Memo } };
        rig.Ui.AsksSaved = 1;
        var outcome = rig.Run(new[] { Sample.Item(1) });
        Assert.Equal(InputResults.Done, Assert.Single(outcome.Results).Result);
        Assert.Equal(new[] { true }, rig.Ui.SavedAnswers);
        Assert.Equal(1, rig.Ui.Pace!.SavedSeen);
        Assert.Equal("read", rig.Ui.Calls.Last());
        Assert.DoesNotContain("rest", rig.Ui.Calls);

        var busy = new RunnerRig { Reads = new FakeReads { IsSaved = (_, _) => true } };
        busy.Ui.AsksSaved = 1;
        // 저장 직후 비트 화면이 바빠 칸을 못 읽는 동안은 저장된 것으로 보지 않는다
        busy.Ui.OnCall = (call, _) => { if (call == "save") busy.Ui.ReadFails = true; };
        busy.Ui.AfterSave = () => busy.Ui.ReadFails = false;
        Assert.Equal(InputResults.Done, Assert.Single(busy.Run(new[] { Sample.Item(1) }).Results).Result);
        Assert.Equal(new[] { false }, busy.Ui.SavedAnswers);
    }

    [Fact(DisplayName = "AC-18304.4 일찍 넘어갔는데 칸 글이 달라 보이면 0.7초를 채우고 한 번 더 읽어 정한다")]
    public void RereadsAfterEarlySave()
    {
        var rig = new RunnerRig { Reads = new FakeReads { IsSaved = (_, _) => true } };
        rig.Ui.AsksSaved = 1;
        rig.Ui.AfterSave = () => rig.Ui.Editor = "";
        rig.Ui.OnCall = (call, _) => { if (call == "rest") rig.Ui.Editor = Memo; };
        Assert.Equal(InputStatus.Finished, rig.Run(new[] { Sample.Item(1) }).Status);
        Assert.Equal(1, rig.Ui.Calls.Count(call => call == "rest"));

        var wrong = new RunnerRig { Reads = new FakeReads { IsSaved = (_, _) => true } };
        wrong.Ui.AsksSaved = 1;
        wrong.Ui.AfterSave = () => wrong.Ui.Editor = "다른 글";
        var outcome = wrong.Run(new[] { Sample.Item(1), Sample.Item(2) });
        Assert.Equal(InputStatus.Stopped, outcome.Status);
        Assert.Equal(1, wrong.Ui.Opens);
        Assert.Equal(JournalState.WriteUnconfirmed, wrong.Journal.Last("v1"));
    }

    [Fact(DisplayName = "AC-18304.2 DB로 못 봤으면 지금처럼 한 번만 읽고, 다르면 바로 멈춘다")]
    public void NoRereadWithoutEarlySave()
    {
        var rig = new RunnerRig { Reads = new FakeReads() };
        rig.Ui.AsksSaved = 3;
        rig.Ui.AfterSave = () => rig.Ui.Editor = "다른 글";
        Assert.Equal(InputStatus.Stopped, rig.Run(new[] { Sample.Item(1) }).Status);
        Assert.DoesNotContain("rest", rig.Ui.Calls);
    }

    // ── 비트 DB 읽기 ────────────────────────────────────────

    private static Rig SavedRig(Func<IEnumerable<object?[]>> rows)
    {
        var rig = new Rig().Registered();
        rig.Session.Answer(Sql.SavedMemoSql, _ => rows());
        return rig;
    }

    private static object?[] Row(string chart = "900001", string day = "20261027", string? memo = Memo, long visits = 1) => new object?[] { chart, day, memo, visits };

    [Fact(DisplayName = "AC-18304.1 차트번호 · 내원일 · 글이 모두 같은 내원 하나일 때만 저장된 것으로 본다(줄바꿈 모양은 상관없음)")]
    public void SavedMatchesAll()
    {
        var item = Sample.Item(1, visitKey: "270001");
        bool Saved(string text, params object?[][] rows)
        {
            using var rig = SavedRig(() => rows);
            return new BitInputReads(rig.Services).Saved(item, text);
        }

        Assert.True(Saved(Memo, Row()));
        Assert.True(Saved("첫 줄\r\n둘째 줄", Row(memo: "첫 줄\n둘째 줄")));
        Assert.False(Saved(Memo));
        Assert.False(Saved(Memo, Row(chart: "900002")));
        Assert.False(Saved(Memo, Row(day: "20261028")));
        Assert.False(Saved(Memo, Row(memo: "다른 글")));
        Assert.False(Saved(Memo, Row(memo: null)));
        Assert.False(Saved(Memo, Row(), Row()));
    }

    [Theory(DisplayName = "AC-18304.1 띄어쓰기나 끝 줄바꿈만 다른 옛 글은 저장된 것으로 보지 않는다")]
    [InlineData(Memo + " ")]
    [InlineData(" " + Memo)]
    [InlineData(Memo + "\r\n")]
    public void OldMemoWithSpacesIsNotSaved(string inBit)
    {
        using var rig = SavedRig(() => new[] { Row(memo: inBit) });
        Assert.False(new BitInputReads(rig.Services).Saved(Sample.Item(1, visitKey: "270001"), Memo));
    }

    [Fact(DisplayName = "AC-18304.3 저장 확인은 내원번호 하나로 등록한 병원 범위 안에서만 찾는 SELECT 하나이고 허용 목록에 있으며, 볼 때마다 등록 병원을 확인하고 닫는다")]
    public void SavedReadIsNarrow()
    {
        Assert.Equal(
            "SELECT RTRIM(c.OcmChtNum) PatientId,LEFT(c.OcmAcpDtm,8) VisitDay,c.OcmBilCmt Memo, "
            + "(SELECT COUNT_BIG(*) FROM dbo.OcmInf o WHERE o.OcmChtNum=c.OcmChtNum AND LEFT(o.OcmAcpDtm,8)=LEFT(c.OcmAcpDtm,8)) Visits FROM dbo.OcmInf c WHERE c.OcmNum=@visit"
            + " AND EXISTS(SELECT 1 FROM dbo.DepMst d WHERE d.DepCod=c.OcmDepCod AND d.DepHspNum=@hospital AND LEFT(c.OcmAcpDtm,8) BETWEEN d.DepAdpDte AND d.DepExpDte)",
            ReadOnlyGuardTests.Squash(Sql.SavedMemoSql));
        Assert.True(Sql.IsAllowed(Sql.SavedMemoSql));
        Assert.Equal(new[] { "@visit:Char:10", "@hospital:VarChar:32" }, Sql.ParametersOf(Sql.SavedMemoSql).Select(p => p.Name + ":" + p.Kind + ":" + p.Size));

        using var rig = SavedRig(() => new[] { Row() });
        var reads = new BitInputReads(rig.Services);
        reads.Saved(Sample.Item(1, visitKey: "270001"), Memo);
        reads.Saved(Sample.Item(1, visitKey: "270001"), Memo);
        Assert.Equal(2, rig.Connector.Opened.Count);
        Assert.Equal(2, rig.Session.Disposed);
        var calls = rig.Session.Calls.Where(call => call.Sql == Sql.SavedMemoSql).ToList();
        // 비트 내원번호는 열 글자 칸에 앞을 빈칸으로 채운 숫자다(웹은 빈칸을 뗀 숫자를 보낸다). 칸을 다듬는 셈(LTRIM)을 쓰면 기본 열쇠로 찾지 못한다
        Assert.All(calls, call => Assert.Equal("    270001", call.Args["@visit"]));
        Assert.All(calls, call => Assert.Equal(rig.Services.Store.Load()!.Scope, call.Args["@hospital"]));
        Assert.All(calls, call => Assert.Equal(TimeSpan.FromSeconds(1), call.Timeout));
        Assert.Contains(Sql.InstitutionSql, rig.Session.Sqls);
    }

    [Fact(DisplayName = "AC-18304.2 읽기가 실패하면 그 묶음에서는 DB를 더 보지 않는다")]
    public void FailureTurnsOff()
    {
        using var rig = new Rig().Registered();
        rig.Session.Fail(Sql.SavedMemoSql, BitErrors.ReadFailed);
        var reads = new BitInputReads(rig.Services);
        Assert.False(reads.Saved(Sample.Item(1, visitKey: "270001"), Memo));
        rig.Session.Answer(Sql.SavedMemoSql, _ => new[] { Row() });
        Assert.False(reads.Saved(Sample.Item(1, visitKey: "270001"), Memo));
        Assert.Single(rig.Connector.Opened);
    }

    [Theory(DisplayName = "AC-18304.2 0.3초를 두 번 잇달아 넘으면 다음부터는 보지 않는다. 가끔 한 번 넘는 것은 넘어간다")]
    [InlineData(new long[] { 300, 300, 300, 300 }, 4)]
    [InlineData(new long[] { 301, 301, 80, 80 }, 2)]
    [InlineData(new long[] { 1200, 80, 1200, 80 }, 4)]
    [InlineData(new long[] { 80, 301, 301, 80 }, 3)]
    public void SlowReadsTurnOff(long[] took, int reads)
    {
        var clock = new Clock();
        var turn = 0;
        using var rig = SavedRig(() =>
        {
            clock.NowMs += took[turn++];
            return new[] { Row() };
        });
        var bit = new BitInputReads(rig.Services, clock);
        var item = Sample.Item(1, visitKey: "270001");
        var answers = took.Select(_ => bit.Saved(item, Memo)).ToList();
        // 늦은 답도 답이다: 끈 뒤에만 모르는 것으로 둔다
        Assert.Equal(Enumerable.Range(0, took.Length).Select(i => i < reads), answers);
        Assert.Equal(reads, rig.Connector.Opened.Count);
    }

    [Fact(DisplayName = "AC-18306.5 저장된 메모는 차트번호 · 내원일이 같은 내원 하나일 때만 준다. 비었으면 빈 글이고, 모르면 null이다")]
    public void StoredMemo()
    {
        string? Stored(params object?[][] rows)
        {
            using var rig = SavedRig(() => rows);
            return new BitInputReads(rig.Services).Stored(Sample.Item(1, visitKey: "270001"))?.Text;
        }

        Assert.Equal("가짜 메모", Stored(Row(memo: "가짜 메모")));
        Assert.Equal("", Stored(Row(memo: null)));
        Assert.Equal("", Stored(Row(memo: "")));
        Assert.Null(Stored());
        Assert.Null(Stored(Row(chart: "900002")));
        Assert.Null(Stored(Row(day: "20261028")));
        Assert.Null(Stored(Row(), Row()));

        using var twice = SavedRig(() => new[] { Row(visits: 2) });
        Assert.Equal(2, new BitInputReads(twice.Services).Stored(Sample.Item(1, visitKey: "270001"))!.SameDayVisits);
    }

    [Fact(DisplayName = "AC-18304.2 내원번호 모양이 아니면(열 글자 넘음 · 숫자 아님) DB를 보지 않는다")]
    public void OddVisitKeyIsNotRead()
    {
        using var rig = SavedRig(() => new[] { Row() });
        var reads = new BitInputReads(rig.Services);
        Assert.False(reads.Saved(Sample.Item(1, visitKey: "26102700011"), Memo));
        Assert.False(reads.Saved(Sample.Item(1, visitKey: "v1"), Memo));
        Assert.Empty(rig.Connector.Opened);
        Assert.True(reads.Saved(Sample.Item(1, visitKey: "270001"), Memo));
    }

    [Fact(DisplayName = "AC-18301.1 내원내역 기간의 환자마다 진료일을 옛날부터 늘어놓고, 같은 날 둘이면 두 번 넣는다")]
    public void ReadsDaysPerPatient()
    {
        using var rig = new Rig().Registered();
        rig.Session.Answer(Sql.InputVisitCountSql, _ => new[]
        {
            new object?[] { "900001 ", "20261019", 1L }, new object?[] { "900001", "20261005", 2L }, new object?[] { "900002", "20261005", 1L },
        });
        var days = new BitInputReads(rig.Services).Days("2026-10-01", "2026-10-31")!;
        Assert.Equal(new[] { "20261005", "20261005", "20261019" }, days["900001"]);
        Assert.Equal(new[] { "20261005" }, days["900002"]);
        var call = Assert.Single(rig.Session.Calls, entry => entry.Sql == Sql.InputVisitCountSql);
        Assert.Equal("202610010000", call.Args["@from"]);
        Assert.Equal("202611010000", call.Args["@to"]);
        // AC-18301.5: 진행 창이 뜨기 전이라 5초만 기다린다
        Assert.InRange(call.Timeout.TotalSeconds, 1, 5);
        Assert.Equal(1, rig.Session.Disposed);
    }

    [Fact(DisplayName = "AC-18301.2 기간이 92일을 넘거나 날짜가 틀리거나 읽기가 실패하면 줄 수를 모르는 것으로 둔다")]
    public void DaysUnknown()
    {
        using var rig = new Rig().Registered();
        rig.Session.Answer(Sql.InputVisitCountSql, _ => new[] { new object?[] { "900001", "20261005", 1L } });
        var reads = new BitInputReads(rig.Services);
        Assert.Null(reads.Days("2026-07-01", "2026-10-01"));
        Assert.Null(reads.Days("", "2026-10-01"));
        Assert.Empty(rig.Connector.Opened);
        Assert.NotNull(reads.Days("2026-07-01", "2026-09-30"));

        rig.Session.Fail(Sql.InputVisitCountSql, BitErrors.ReadFailed);
        Assert.Null(reads.Days("2026-10-01", "2026-10-31"));
    }

    [Fact(DisplayName = "AC-18301.1 내원내역 기간을 확인한 뒤 그 기간으로 읽은 재료를 첫 사람 앞에서 화면에 준다")]
    public void GivesPaceBeforeFirstPerson()
    {
        var reads = new FakeReads { Visits = new Dictionary<string, IReadOnlyList<string>> { ["900001"] = new[] { "20261027" } } };
        var rig = new RunnerRig { Reads = reads };
        rig.Ui.Filter = new ListFilter("2026-10-01", "2026-10-31", "", false, null);
        InputPace? atOpen = null;
        rig.Ui.OnCall = (call, _) => { if (call == "open") atOpen = rig.Ui.Pace; };
        rig.Run(new[] { Sample.Item(1) });
        // 넓은 기간은 묶음 기간으로 맞춘 뒤 읽는다(bit-open AC-19602.3)
        Assert.Equal(new[] { ("2026-10-27", "2026-10-27") }, reads.Periods);
        Assert.Equal(new[] { "20261027" }, atOpen!.DaysOf("900001"));
        Assert.True(atOpen.Covers("2026-10-27", "2026-10-27"));

        // 기간이 틀려 멈추는 묶음은 읽지 않는다
        var wrong = new FakeReads();
        var stopped = new RunnerRig { Reads = wrong };
        stopped.Ui.Filter = new ListFilter("2026-11-01", "2026-11-30", "", false, null);
        Assert.Equal(InputStatus.Stopped, stopped.Run(new[] { Sample.Item(1) }).Status);
        Assert.Empty(wrong.Periods);
    }

    [Theory(DisplayName = "AC-18301.5 줄 수 읽기는 비트 DB를 여는 시간까지 합쳐 5초다: 남은 시간만 쓰고, 다 썼으면 읽지 않는다")]
    [InlineData(1500, 3500)]
    [InlineData(4500, null)]
    [InlineData(6000, null)]
    public void DaysShareFiveSeconds(int openTook, int? leftMs)
    {
        var clock = new Clock();
        using var rig = new Rig().Registered();
        rig.Session.Answer(Sql.ScopesSql, _ =>
        {
            clock.NowMs += openTook;
            return new[] { new object?[] { rig.Store.Load()!.Scope } };
        });
        rig.Session.Answer(Sql.InputVisitCountSql, _ => new[] { new object?[] { "900001", "20261005", 1L } });
        var days = new BitInputReads(rig.Services, clock).Days("2026-10-01", "2026-10-31");
        Assert.Equal(leftMs != null, days != null);
        var asked = rig.Session.Calls.Where(call => call.Sql == Sql.InputVisitCountSql).Select(call => (int)call.Timeout.TotalMilliseconds);
        Assert.Equal(leftMs == null ? Array.Empty<int>() : new[] { leftMs.Value }, asked);
        Assert.Equal(1, rig.Session.Disposed);
    }

    [Fact(DisplayName = "AC-18301.5 줄 수를 못 읽어도 묶음은 지금 방식으로 간다")]
    public void RunsWithoutDays()
    {
        var rig = new RunnerRig { Reads = new FakeReads() };
        Assert.Equal(InputStatus.Finished, rig.Run(Sample.Items(2)).Status);
        Assert.Equal(2, rig.Ui.Opens);
    }

    // ── 잰 숫자 ─────────────────────────────────────────────

    private static readonly DateTimeOffset Now = new DateTimeOffset(2026, 10, 30, 9, 5, 7, 123, TimeSpan.FromHours(9));

    [Fact(DisplayName = "AC-18305.1 기록 한 줄에는 정해 둔 여덟 이름의 숫자만 있다. 다른 이름은 버리고 없는 것은 0이다")]
    public void CountsLine()
    {
        var line = LogLine.FormatCounts(Now, "bit.input", new Dictionary<string, long> { ["people"] = 12, ["ms"] = 34567, ["rows"] = 15, ["early"] = -3, ["가상환자01"] = 900001 });
        Assert.Equal("2026-10-30T09:05:07.123+09:00 bit.input - people=12 ms=34567 searches=0 early=0 reused=0 redone=0 rows=15 saved=0", line);
        Assert.StartsWith("2026-10-30T09:05:07.123+09:00 unknown - people=0", LogLine.FormatCounts(Now, "가상환자01", new Dictionary<string, long>()), StringComparison.Ordinal);
    }

    private static List<IReadOnlyDictionary<string, long>> CountsOf(FakeChartUi ui, bool answer)
    {
        using var rig = new Rig().Registered();
        rig.Session.Answer(Sql.InputVisitCountSql, _ => Sample.VisitRows(5));
        var logged = new List<IReadOnlyDictionary<string, long>>();
        var dispatcher = new Dispatcher(CommandTable.LoadEmbedded());
        InputCommands.Register(dispatcher, new InputServices(
            rig.Services, new HostSignal(), _ => ui, new FakeInputConfirm { Answer = answer }, _ => new QuietWindow(), _ => new FakeJournal(), new FakeMatcher(),
            () => new QuietWindow(),
            logCounts: (cmd, counts) =>
            {
                Assert.Equal("bit.input", cmd);
                logged.Add(counts);
            }));
        var inner = JsonSerializer.Serialize(new
        {
            items = Sample.Items(2).Select(item => new { visitKey = item.VisitKey, chart = item.Chart, name = item.Name, date = item.Date, memo = item.Memo }),
        });
        dispatcher.Handle(Encoding.UTF8.GetBytes(Requests.Envelope("bit.input", JsonSerializer.Serialize(new { payload = inner }), "req-1")), new ListSink());
        return logged;
    }

    private sealed class QuietWindow : IProgressWindow
    {
        public bool StopPressed => false;

        public void Update(int done, int total)
        {
        }

        public void Dispose()
        {
        }
    }

    [Fact(DisplayName = "AC-18305.1 사람을 연 묶음이 끝나면 숫자를 한 번 남기고, [취소]한 묶음은 남기지 않는다")]
    public void LogsCountsOnce()
    {
        var counts = Assert.Single(CountsOf(new FakeChartUi(), answer: true));
        Assert.Equal(2, counts["people"]);
        Assert.InRange(counts["ms"], 0, 60000);
        Assert.Equal(new[] { "early", "ms", "people", "redone", "reused", "rows", "saved", "searches" }, counts.Keys.OrderBy(name => name, StringComparer.Ordinal));
        Assert.Empty(CountsOf(new FakeChartUi(), answer: false));
        // 한 사람도 열지 못한 묶음은 남기지 않는다
        Assert.Empty(CountsOf(new FakeChartUi { OpenOverride = (_, _, _) => ChartOpenResult.Failed("가짜 실패") }, answer: true));
    }
}
