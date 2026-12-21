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

    [Theory]
    [InlineData("E-AUTO-ERP-DIALOG", "ERP에 안내 창이 떠 있어 채우지 못했어요", true)]
    [InlineData("E-AUTO-ERP-READ-ONLY", "저장할 수 없는 ERP 아이디라 채우지 못했어요", false)]
    [InlineData("E-AUTO-ERP-CELLS", "ERP 화면에서 넣을 칸을 찾지 못해 채우지 않았어요", true)]
    [InlineData("E-AUTO-ERP-BUTTON", "ERP 화면에서 저장 단추를 찾지 못해 채우지 않았어요", true)]
    [InlineData("E-AUTO-ERP-DATE", "채우는 동안 ERP 날짜가 바뀌어 멈췄어요", true)]
    [InlineData("E-AUTO-ERP-DRAFT", "ERP에 저장 안 한 입력이 남아 있어 채우지 못했어요", true)]
    public void AC_17013_11_erp_block_reasons_are_told_apart(string code, string past, bool retry)
    {
        Assert.True(AutoErrors.IsKnown(code));
        Assert.Equal(past, AutoErrors.Past(code));
        Assert.Equal(retry, AutoErrors.Retryable(code));
        // 엑셀을 다시 받지 않고 ERP 채우기만 다시
        Assert.Equal(ErpAuto.Core.Schedule.RetryFrom.Fill, ErpAuto.Core.Schedule.RetryRule.From(code, true));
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
