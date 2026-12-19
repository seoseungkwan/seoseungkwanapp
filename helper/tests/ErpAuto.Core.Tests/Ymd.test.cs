using System;
using ErpAuto.Core.Contracts;
using Xunit;

namespace ErpAuto.Core.Tests;

public class YmdTests
{
    [Fact]
    public void AC_17001_4_korean_day_is_fixed_utc_plus_9()
    {
        // UTC 15:00 = 한국 다음 날 0시
        Assert.Equal("2026-12-19", Ymd.Today(new DateTimeOffset(2026, 12, 18, 15, 0, 0, TimeSpan.Zero)));
        Assert.Equal("2026-12-18", Ymd.Today(new DateTimeOffset(2026, 12, 18, 14, 59, 59, TimeSpan.Zero)));
        Assert.Equal(new DateTimeOffset(2026, 12, 19, 19, 30, 0, TimeSpan.FromHours(9)), Ymd.At("2026-12-19", 19, 30));
        Assert.Equal(TimeSpan.FromHours(9), Ymd.At("2026-12-19", 0, 0).Offset);
    }

    [Fact]
    public void AC_17001_4_ymd_helpers()
    {
        Assert.True(Ymd.IsValid("2026-02-28"));
        Assert.False(Ymd.IsValid("2026-02-30"));
        Assert.False(Ymd.IsValid("2026-2-3"));
        Assert.False(Ymd.IsValid(null));
        Assert.Equal("2027-01-01", Ymd.AddDays("2026-12-31", 1));
        Assert.Equal("2026-10-18", Ymd.AddDays("2026-12-19", -62));
        Assert.True(Ymd.Compare("2026-12-18", "2026-12-19") < 0);
        Assert.Equal(6, Ymd.Weekday("2026-12-19"));
        Assert.Equal(7, Ymd.Weekday("2026-12-20"));
        Assert.Equal(1, Ymd.Weekday("2026-12-21"));
        Assert.Equal("12/19(토)", Ymd.Short("2026-12-19"));
    }
}
