using System;
using System.Linq;
using ErpAuto.Core.Contracts;
using ErpAuto.Core.Schedule;
using ErpAuto.Tray.Run;
using ErpAuto.Windows.Tests.TrayRun;
using Xunit;

namespace ErpAuto.Windows.Tests.Quiet;

/// <summary>저절로 불러오는 때(spec uis-helper AC-18118.1): 점심 한 번, 저녁은 ERP 회차 뒤 또는 19:30부터 3번까지. 시계는 모두 가짜</summary>
public class QuietTimesTests
{
    private static readonly DateTime Noon = new(2026, 12, 19, 12, 30, 0);
    private static readonly DateTime Evening = new(2026, 12, 19, 19, 30, 0);

    /// <summary>2026-12-19(토)의 그 시각(한국)</summary>
    private static DateTimeOffset At(int hour, int minute) => new(2026, 12, 19, hour, minute, 0, TimeSpan.FromHours(9));

    private static (DateTime At, int Tries)? Slot(DateTimeOffset now, Action<AutoSettings>? auto = null, bool first = true)
    {
        var s = ErpAutoSettings.Defaults();
        s.Auto.On = auto != null;
        auto?.Invoke(s.Auto);
        return QuietTimes.Slot(s, new ErpAutoState { FirstNowDone = first }, now);
    }

    [Fact(DisplayName = "AC-18118.1 ERP 저절로가 꺼져 있으면 점심 12:30~14:30에 한 번, 저녁 19:30부터 자정 전에 3번까지다")]
    public void WhenErpIsOff()
    {
        foreach (var (hour, minute) in new[] { (0, 0), (8, 0), (12, 29), (14, 30), (18, 0), (19, 29) }) Assert.Null(Slot(At(hour, minute)));
        Assert.Equal((Noon, 1), Slot(At(12, 30)));
        Assert.Equal((Noon, 1), Slot(At(14, 29)));
        Assert.Equal((Evening, 3), Slot(At(19, 30)));
        Assert.Equal((Evening, 3), Slot(At(23, 59)));
        // 다른 시간대로 적힌 같은 때
        Assert.Equal((Evening, 3), Slot(At(19, 30).ToUniversalTime()));
    }

    [Fact(DisplayName = "AC-18118.1 ERP 저절로가 켜져 있으면 저녁은 그 시각부터다. 아침에 전날 것을 채우거나, 그날 회차가 없거나, 켤 수 없으면 19:30이다")]
    public void WhenErpIsOn()
    {
        static Action<AutoSettings> Time(int hour, int minute) => a => (a.Hour, a.Minute) = (hour, minute);
        Assert.Null(Slot(At(18, 9), Time(18, 10)));
        Assert.Equal((Evening, 3), Slot(At(18, 10), Time(18, 10)));
        Assert.Null(Slot(At(20, 59), Time(21, 0)));
        Assert.Equal((Evening, 3), Slot(At(21, 0), Time(21, 0)));

        Action<AutoSettings> morning = a => (a.Hour, a.Minute, a.Which) = (8, 0, FillWhich.PrevDay);
        Assert.Null(Slot(At(19, 29), morning));
        Assert.Equal((Evening, 3), Slot(At(19, 30), morning));
        Action<AutoSettings> notToday = a => (a.Hour, a.Minute, a.Days) = (18, 10, a.Days.Where(d => d != Ymd.Weekday("2026-12-19")).ToArray());
        Assert.Null(Slot(At(19, 29), notToday));
        Assert.Equal((Evening, 3), Slot(At(19, 30), notToday));
        Assert.Null(Slot(At(19, 0), Time(18, 10), first: false));
    }

    [Fact(DisplayName = "AC-18118.1 그날 ERP 회차가 끝나야 때가 된다: 아직 안 돌았거나 10분 뒤 다시 할 것이 남으면 기다린다")]
    public void AfterTheErpRun()
    {
        var rig = new Rig();
        Assert.Null(rig.Engine.QuietSlot());
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Tick();
        Assert.Equal(DayStatus.Done, rig.Day("2026-12-19")!.S);
        Assert.Equal((Evening, 3), rig.Engine.QuietSlot());

        // 세 번 다 못 하면 그날 ERP는 끝난 것이다
        rig = new Rig();
        rig.Agent.Answer = (_, _) => new AgentReply { Ok = false, Code = AutoErrors.UisLogin };
        for (var tries = 1; tries <= 3; tries++)
        {
            rig.Engine.Tick();
            Assert.Equal(tries, rig.Agent.Exports);
            Assert.Equal(tries == 3, rig.Engine.QuietSlot() != null);
            rig.Later(TimeSpan.FromMinutes(10));
        }
    }

    [Fact(DisplayName = "AC-18118.1 다른 쪽이 시간표를 맡았으면 저절로 불러오지 않는다")]
    public void NotOurSchedule()
    {
        var rig = new Rig();
        rig.Store.Settings.Auto.On = false;
        Assert.NotNull(rig.Engine.QuietSlot());
        rig.OwnSchedule = false;
        Assert.Null(rig.Engine.QuietSlot());
    }
}
