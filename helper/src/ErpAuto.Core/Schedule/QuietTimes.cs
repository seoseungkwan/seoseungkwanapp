using System;
using System.Linq;
using ErpAuto.Core.Contracts;

namespace ErpAuto.Core.Schedule;

/// <summary>저절로 불러오는 때(spec uis-helper AC-18118.1): 점심 한 번, 저녁은 그날 ERP 회차 뒤 또는 19:30부터 3번까지. 시각은 한국 시각이고 순수하다</summary>
public static class QuietTimes
{
    /// <summary>점심. 끝 시각은 들지 않는다</summary>
    private static readonly TimeSpan NoonFrom = new(12, 30, 0), NoonTo = new(14, 30, 0);

    /// <summary>그날 저녁에 ERP 회차가 없을 때의 저녁 시작</summary>
    private static readonly TimeSpan Evening = new(19, 30, 0);

    /// <summary>이보다 이른 ERP 시각(아침에 전날 것을 채우는 곳)은 저녁 회차로 치지 않는다: 그날 진료가 아직 안 끝났다</summary>
    private static readonly TimeSpan ErpEvening = new(17, 0, 0);

    /// <summary>지금 든 때의 이름표(점심 · 저녁마다 하나)와 그때 여는 수 한도. 아무 때도 아니면 null. ERP 회차가 끝났는지는 부르는 쪽이 본다</summary>
    public static (DateTime At, int Tries)? Slot(ErpAutoSettings s, ErpAutoState st, DateTimeOffset now)
    {
        var kst = Ymd.ToKst(now).DateTime;
        if (kst.TimeOfDay >= NoonFrom && kst.TimeOfDay < NoonTo) return (kst.Date + NoonFrom, 1);
        return kst.TimeOfDay >= EveningFrom(s, st, Ymd.Today(now)) ? (kst.Date + Evening, RetryRule.MaxTries) : null;
    }

    private static TimeSpan EveningFrom(ErpAutoSettings s, ErpAutoState st, string today)
    {
        var erp = new TimeSpan(s.Auto.Hour, s.Auto.Minute, 0);
        var tonight = AutoSwitch.IsOn(s, st) && erp >= ErpEvening && s.Auto.Days.Contains(Ymd.Weekday(ScheduleRules.TargetDay(s.Auto, today)));
        return tonight ? erp : Evening;
    }
}
