using Precheck.Core.Erp;
using Xunit;

namespace Precheck.Core.Tests.Erp;

/// <summary>erp-fill auto가 보내는 report: 한 줄(spec erp-auto AC-17013.2 · 17013.3, design.md 8절)을 다시 본다.</summary>
public class ErpReportTests
{
    private static string Json(string s = "done", string why = "none", string extra = "", int days = 2) =>
        "{\"s\":\"" + s + "\",\"days\":" + days + ",\"cells\":46,\"skipped\":1,\"failed\":0,\"missed\":3,\"why\":\"" + why + "\"" + extra + "}";

    [Theory(DisplayName = "AC-17013.2 상태 일곱 · 까닭 열셋이면 그대로 읽는다")]
    [InlineData("done", "none")]
    [InlineData("failed", "w1")]
    [InlineData("failed", "w2")]
    [InlineData("failed", "load")]
    [InlineData("blocked", "dialog")]
    [InlineData("blocked", "todayOnly")]
    [InlineData("blocked", "noSaveBar")]
    [InlineData("blocked", "readOnly")]
    [InlineData("blocked", "noSaveButton")]
    [InlineData("blocked", "dateChanged")]
    [InlineData("blocked", "cellsMissing")]
    [InlineData("blocked", "unexpected")]
    [InlineData("blocked", "draft")]
    [InlineData("stopped", "none")]
    [InlineData("login", "none")]
    [InlineData("hospital", "none")]
    [InlineData("elsewhere", "none")]
    public void Reads(string s, string why)
    {
        var report = ErpReport.Parse(Json(s, why));
        Assert.NotNull(report);
        Assert.Equal(s, report!.Status);
        Assert.Equal(why, report.Why);
        Assert.Equal(2, report.Days);
        Assert.Equal(46, report.Cells);
        Assert.Equal(1, report.Skipped);
        Assert.Equal(0, report.Failed);
        Assert.Equal(3, report.Missed);
    }

    [Theory(DisplayName = "AC-17013.3 모양이 아니면 버린다(모르는 상태 · 까닭 · 칸 더함 · 음수 · 글자 수 · JSON 아님)")]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("done")]
    [InlineData("[]")]
    [InlineData("{}")]
    public void RejectsRaw(string? raw) => Assert.Null(ErpReport.Parse(raw));

    [Fact(DisplayName = "AC-17013.3 모르는 상태 · 까닭 · 더한 칸 · 음수 · 소수 · 글자 숫자는 버린다")]
    public void Rejects()
    {
        Assert.Null(ErpReport.Parse(Json(s: "ok")));
        Assert.Null(ErpReport.Parse(Json(why: "샘플정형외과의원")));
        Assert.Null(ErpReport.Parse(Json(extra: ",\"hospital\":\"x\"")));
        Assert.Null(ErpReport.Parse(Json(days: -1)));
        Assert.Null(ErpReport.Parse(Json().Replace("\"days\":2", "\"days\":2.5")));
        Assert.Null(ErpReport.Parse(Json().Replace("\"days\":2", "\"days\":\"2\"")));
        Assert.Null(ErpReport.Parse(Json().Replace(",\"why\":\"none\"", "")));
        Assert.Null(ErpReport.Parse(Json() + "x"));
    }
}
