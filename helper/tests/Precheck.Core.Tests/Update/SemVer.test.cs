using Precheck.Core.Update;
using Xunit;

namespace Precheck.Core.Tests.Update;

/// <summary>판 번호 X.Y.Z 읽기·비교(spec helper-direct AC-10808.2·.3). 옛 판으로 내려가지 않게 숫자로 비교한다.</summary>
public class SemVerTests
{
    [Theory(DisplayName = "AC-10808.2 판 번호는 X.Y.Z 숫자 셋(0이 아니면 0으로 시작하지 않음, 칸마다 9자리까지)만 읽는다")]
    [InlineData("0.0.0", 0, 0, 0)]
    [InlineData("0.19.0", 0, 19, 0)]
    [InlineData("0.19.1", 0, 19, 1)]
    [InlineData("10.20.30", 10, 20, 30)]
    [InlineData("999999999.0.7", 999999999, 0, 7)]
    public void ParsesGood(string text, int major, int minor, int patch)
    {
        Assert.True(SemVer.TryParse(text, out var v));
        Assert.Equal(major, v.Major);
        Assert.Equal(minor, v.Minor);
        Assert.Equal(patch, v.Patch);
        Assert.Equal(text, v.ToString());
    }

    [Theory(DisplayName = "AC-10808.2 X.Y.Z가 아닌 판 글자(앞 0·꼬리표·빈칸·v·넷째 칸·전각 숫자·10자리)는 읽지 않는다")]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("1.2")]
    [InlineData("1.2.3.4")]
    [InlineData("01.2.3")]
    [InlineData("1.02.3")]
    [InlineData("1.2.03")]
    [InlineData("1.2.3-beta")]
    [InlineData("1.2.3+abc")]
    [InlineData(" 1.2.3")]
    [InlineData("1.2.3 ")]
    [InlineData("1.2.3\n")]
    [InlineData("v1.2.3")]
    [InlineData("1..3")]
    [InlineData(".1.2")]
    [InlineData("1.2.")]
    [InlineData("-1.2.3")]
    [InlineData("+1.2.3")]
    [InlineData("１.2.3")]
    [InlineData("1.2.٣")]
    [InlineData("1000000000.0.0")]
    [InlineData("a.b.c")]
    public void RefusesBad(string? text)
    {
        Assert.False(SemVer.TryParse(text, out _));
    }

    [Theory(DisplayName = "AC-10808.3 판 비교는 칸마다 숫자로(0.10.0 > 0.9.9), 같으면 0")]
    [InlineData("0.19.1", "0.19.0", 1)]
    [InlineData("0.19.0", "0.19.1", -1)]
    [InlineData("0.19.0", "0.19.0", 0)]
    [InlineData("0.10.0", "0.9.9", 1)]
    [InlineData("1.0.0", "0.99.99", 1)]
    [InlineData("0.20.0", "0.19.9", 1)]
    [InlineData("2.0.0", "10.0.0", -1)]
    public void Compares(string a, string b, int sign)
    {
        Assert.True(SemVer.TryParse(a, out var va));
        Assert.True(SemVer.TryParse(b, out var vb));
        Assert.Equal(sign, System.Math.Sign(SemVer.Compare(va, vb)));
        Assert.Equal(sign, System.Math.Sign(va.CompareTo(vb)));
        Assert.Equal(sign > 0, va > vb);
        Assert.Equal(sign < 0, va < vb);
        Assert.Equal(sign == 0, va == vb);
        Assert.Equal(sign != 0, va != vb);
    }

    [Theory(DisplayName = "AC-10808.3 IsNewer는 둘 다 X.Y.Z이고 새 판이 지금 판보다 높을 때만 참(같음·낮음·못 읽음은 거짓)")]
    [InlineData("0.19.1", "0.19.0", true)]
    [InlineData("0.20.0", "0.19.9", true)]
    [InlineData("0.19.0", "0.19.0", false)]
    [InlineData("0.18.2", "0.19.0", false)]
    [InlineData("0.9.9", "0.10.0", false)]
    [InlineData("0.19.1", "", false)]
    [InlineData("0.19.1", null, false)]
    [InlineData("0.19.1", "0.19.0-dev", false)]
    [InlineData(null, "0.19.0", false)]
    [InlineData("0.19.1-rc", "0.19.0", false)]
    public void IsNewer(string? candidate, string? current, bool newer)
    {
        Assert.Equal(newer, SemVer.IsNewer(candidate, current));
    }
}
