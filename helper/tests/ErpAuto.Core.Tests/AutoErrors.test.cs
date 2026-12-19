using System.Linq;
using ErpAuto.Core.Contracts;
using Xunit;

namespace ErpAuto.Core.Tests;

public class AutoErrorsTests
{
    [Fact]
    public void AC_17009_2_error_texts_from_design_table()
    {
        Assert.Equal("의사랑 통계에 로그인이 안 돼 있어요", AutoErrors.Now("E-AUTO-UIS-LOGIN"));
        Assert.Equal("의사랑 통계에 로그인이 안 돼 있었어요", AutoErrors.Past("E-AUTO-UIS-LOGIN"));
        Assert.Equal("의사랑 통계 로그인 안 됨", AutoErrors.Short("E-AUTO-UIS-LOGIN"));
        Assert.Equal("의사랑 통계 화면이 달라 누르지 않았어요", AutoErrors.Past("E-AUTO-UIS-SCREEN"));
        Assert.Equal("의사랑을 누르는 도우미를 켜지 못했어요. 프로그램을 다시 깔아 주세요", AutoErrors.Now("E-AUTO-FOLDER"));
        Assert.Equal(AutoErrors.Now("E-AUTO-AGENT"), AutoErrors.Now("E-AUTO-PIPE-PEER"));
        Assert.Equal(AutoErrors.Now("E-AUTO-AGENT"), AutoErrors.Now("E-AUTO-UPDATE-BAD"));
        Assert.All(AutoErrors.All, code => Assert.StartsWith("E-AUTO-", code));
        Assert.Equal(AutoErrors.All.Count, AutoErrors.All.Distinct().Count());
    }

    [Fact]
    public void AC_17009_1_retryable_codes()
    {
        Assert.True(AutoErrors.Retryable("E-AUTO-UIS-LOGIN"));
        Assert.True(AutoErrors.Retryable("E-AUTO-ERP-LOGIN"));
        Assert.True(AutoErrors.Retryable("E-AUTO-NO-VALUES"));
        Assert.False(AutoErrors.Retryable("E-AUTO-UIS-SCREEN"));
        Assert.False(AutoErrors.Retryable("E-AUTO-ERP-TODAY-ONLY"));
        Assert.False(AutoErrors.Retryable("E-AUTO-ERP-HOSPITAL"));
        Assert.True(AutoErrors.IsKnown("E-AUTO-UPDATE-OLD"));
        Assert.False(AutoErrors.IsKnown("E-AUTO-WHATEVER"));
    }
}
