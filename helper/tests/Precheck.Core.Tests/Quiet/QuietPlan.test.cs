using System;
using System.IO;
using System.Linq;
using Precheck.Core.Quiet;
using Precheck.Core.Tests.Bit;
using Xunit;

namespace Precheck.Core.Tests.Quiet;

/// <summary>REQ-18206(spec quiet-upload) 조용한 올리기를 여는 때 셈. 시계 · 켜진 뒤 시간은 모두 넣은 값이다.</summary>
public class QuietPlanTests
{
    private static readonly TimeSpan LongUp = TimeSpan.FromHours(5);

    private static DateTime At(string text) => DateTime.Parse(text, System.Globalization.CultureInfo.InvariantCulture);

    private static DateTime? Due(string now, QuietState state, TimeSpan? up = null) => QuietPlan.Due(At(now), up ?? LongUp, state);

    [Fact(DisplayName = "AC-18206.1 하루 네 때(06:00 · 13:20 · 17:40 · 19:40)에 PC마다의 늦춤 분을 더한 때부터 연다")]
    public void FourTimes()
    {
        var state = new QuietState(7);
        Assert.Equal(At("2026-12-21T19:40"), Due("2026-12-22T06:06:59", state));
        Assert.Equal(At("2026-12-22T06:00"), Due("2026-12-22T06:07", state));
        Assert.Equal(At("2026-12-22T06:00"), Due("2026-12-22T13:26:59", state));
        Assert.Equal(At("2026-12-22T13:20"), Due("2026-12-22T13:27", state));
        Assert.Equal(At("2026-12-22T17:40"), Due("2026-12-22T17:47", state));
        Assert.Equal(At("2026-12-22T19:40"), Due("2026-12-22T23:59", state));
    }

    [Fact(DisplayName = "AC-18206.1 도우미가 켜진 뒤 10분 전에는 열지 않는다")]
    public void NotRightAfterStart()
    {
        var state = new QuietState(0);
        Assert.Null(Due("2026-12-22T09:00", state, TimeSpan.FromSeconds(599)));
        Assert.Equal(At("2026-12-22T06:00"), Due("2026-12-22T09:00", state, TimeSpan.FromMinutes(10)));
    }

    [Fact(DisplayName = "AC-18206.1 놓친 때가 여럿이면 가장 늦은 때 한 번으로 묶는다")]
    public void MissedTimesAreOne()
    {
        var state = new QuietState(0).Opened(At("2026-12-20T13:20"), At("2026-12-20T13:20")).Finished();
        var due = Due("2026-12-22T18:00", state);
        Assert.Equal(At("2026-12-22T17:40"), due);
        state = state.Opened(due!.Value, At("2026-12-22T18:00")).Finished();
        Assert.Null(Due("2026-12-22T19:39", state));
        Assert.Equal(At("2026-12-22T19:40"), Due("2026-12-22T19:40", state));
    }

    [Fact(DisplayName = "AC-18206.2 끝까지 돈 때는 다시 열지 않고, 못 끝낸 때는 10분 뒤부터 다시 열되 3번까지다")]
    public void ThreeTries()
    {
        var slot = At("2026-12-22T13:20");
        var state = new QuietState(0).Opened(slot, At("2026-12-22T13:20"));
        Assert.Null(Due("2026-12-22T13:29:59", state));
        Assert.Equal(slot, Due("2026-12-22T13:30", state));
        Assert.Null(Due("2026-12-22T13:30", state.Finished()));

        state = state.Opened(slot, At("2026-12-22T13:30")).Opened(slot, At("2026-12-22T13:41"));
        Assert.Equal(3, state.Tries);
        Assert.Null(Due("2026-12-22T14:30", state));
        // 다음 때는 다시 셈한다
        Assert.Equal(At("2026-12-22T17:40"), Due("2026-12-22T17:40", state));
        Assert.Equal(1, state.Opened(At("2026-12-22T17:40"), At("2026-12-22T17:40")).Tries);
    }

    [Fact(DisplayName = "AC-18206.2 10분은 연 때가 아니라 비켰거나 실패해 멈춘 때부터 잰다")]
    public void WaitsFromTheEnd()
    {
        var slot = At("2026-12-22T13:20");
        var state = new QuietState(0).Opened(slot, At("2026-12-22T13:20")).Stopped(At("2026-12-22T13:36"));
        Assert.Equal((slot, 1, false), (state.Slot!.Value, state.Tries, state.Done));
        Assert.Null(Due("2026-12-22T13:37", state));
        Assert.Null(Due("2026-12-22T13:45:59", state));
        Assert.Equal(slot, Due("2026-12-22T13:46", state));
    }

    [Fact(DisplayName = "AC-18207.7 새 판이 된 날은 켜진 지 10분이 첫 때다(적어 둔 때가 없으면 그날 지난 때를 바로 연다)")]
    public void FirstRunSoonAfterUpdate()
    {
        var state = new QuietState(14);
        Assert.Null(Due("2026-12-22T10:30", state, TimeSpan.FromMinutes(9)));
        Assert.Equal(At("2026-12-22T06:00"), Due("2026-12-22T10:31", state, TimeSpan.FromMinutes(10)));
    }

    [Fact(DisplayName = "AC-18208.1 오늘만 올리기는 08:00~21:00에, 켜진 지 10분이 지나고 마지막 조용한 일이 끝난 지 10분이 지났을 때다")]
    public void TodayEveryTenMinutes()
    {
        static bool Today(string now, double? sinceMinutes, int fails = 0, double up = 300) =>
            QuietPlan.IsTodayDue(At(now), TimeSpan.FromMinutes(up), sinceMinutes is double m ? TimeSpan.FromMinutes(m) : (TimeSpan?)null, fails);

        Assert.False(Today("2026-12-22T07:59:59", null));
        Assert.True(Today("2026-12-22T08:00", null));
        Assert.True(Today("2026-12-22T20:59:59", null));
        Assert.False(Today("2026-12-22T21:00", null));
        Assert.False(Today("2026-12-22T10:00", null, up: 9.9));
        Assert.False(Today("2026-12-22T10:00", 9.9));
        Assert.True(Today("2026-12-22T10:00", 10));
    }

    [Fact(DisplayName = "AC-18208.1 잇달아 못 끝내면 간격이 20분 · 40분 · 한 시간으로 늘고 그 뒤로는 한 시간이다")]
    public void TodayBacksOff()
    {
        Assert.Equal(new[] { 10d, 20, 40, 60, 60, 60 }, new[] { 0, 1, 2, 3, 4, 1000 }.Select(fails => QuietPlan.TodayWait(fails).TotalMinutes));
    }

    [Fact(DisplayName = "AC-18206.2 PC 시계가 뒤로 가도 멈추지 않는다(앞날에 연 것으로 적혀 있으면 기다리지 않음)")]
    public void ClockMovedBack()
    {
        var state = new QuietState(0).Opened(At("2027-01-05T13:20"), At("2027-01-05T13:21"));
        Assert.Equal(At("2026-12-22T13:20"), Due("2026-12-22T13:25", state));
    }

    [Fact(DisplayName = "AC-18206.2 도우미가 꺼졌다 켜져도 늦춤 분 · 때 · 센 수 · 끝남이 남는다. 적는 것은 그것뿐이다")]
    public void StateSurvives()
    {
        using var rig = new Rig();
        var store = new QuietStateStore(rig.Folder, rig.Protector);
        var slot = At("2026-12-22T13:20");
        store.Save(new QuietState(9).Opened(slot, At("2026-12-22T13:31:05")).Opened(slot, At("2026-12-22T13:42:07")));

        var loaded = new QuietStateStore(rig.Folder, rig.Protector).Load();
        Assert.Equal(9, loaded.LateMinutes);
        Assert.Equal(slot, loaded.Slot);
        Assert.Equal(2, loaded.Tries);
        Assert.False(loaded.Done);
        Assert.Equal(At("2026-12-22T13:42:07"), loaded.LastAt);

        store.Save(loaded.Stopped(At("2026-12-22T13:50:09")));
        Assert.Equal((2, At("2026-12-22T13:50:09")), (store.Load().Tries, store.Load().LastAt));

        store.Save(loaded.Finished());
        Assert.True(store.Load().Done);
    }

    [Fact(DisplayName = "AC-18206.2 상태 파일이 없거나 깨졌으면 새로 시작하고, 늦춤 분은 0~14 가운데 무작위다")]
    public void FreshState()
    {
        using var rig = new Rig();
        var store = new QuietStateStore(rig.Folder, rig.Protector);
        var late = Enumerable.Range(0, 300).Select(_ => store.Load().LateMinutes).ToList();
        Assert.All(late, minutes => Assert.InRange(minutes, 0, 14));
        Assert.True(late.Distinct().Count() > 5);

        Directory.CreateDirectory(rig.Folder);
        File.WriteAllText(Path.Combine(rig.Folder, QuietStateStore.FileName), "깨진 파일");
        var state = store.Load();
        Assert.Null(state.Slot);
        Assert.Equal(0, state.Tries);
    }
}
