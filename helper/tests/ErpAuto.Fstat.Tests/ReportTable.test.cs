using System;
using System.Linq;
using Xunit;

namespace ErpAuto.Fstat.Tests;

public class ReportTableTests
{
    [Fact(DisplayName = "AC-17011.9 보고서 표: 일일수입통계(1)는 btnExcel1만, btnExcel2는 4 · 6뿐")]
    public void AC_17011_9_table_uses_lower_excel_only_for_4_and_6()
    {
        Assert.Equal(new[] { 1, 2, 3, 4, 5, 6 }, FstatReports.All.Select(r => r.No).ToArray());
        var income = FstatReports.Of(1);
        Assert.Equal("일일수입통계", income.Tree);
        Assert.Equal(FstatGrid.Upper, income.Excel);
        Assert.False(income.Lower);
        Assert.Equal(new[] { 4, 6 }, FstatReports.All.Where(r => r.Excel == FstatGrid.Lower).Select(r => r.No).ToArray());
        Assert.Equal(new[] { 4, 6 }, FstatReports.All.Where(r => r.Lower).Select(r => r.No).ToArray());
    }

    [Fact(DisplayName = "AC-17011.4 보고서 표: 메뉴 · 나무 항목 이름 그대로 · 창 종류")]
    public void AC_17011_4_table_matches_design()
    {
        var rows = FstatReports.All.Select(r => $"{r.No}|{r.Menu}|{r.Tree}|{r.Form}|{r.Excel}").ToArray();
        Assert.Equal(new[]
        {
            "1|수입통계|일일수입통계|frmTwoGrid|Upper",
            "2|진료통계|기간별처방통계|frmThreeGrid|Upper",
            "3|인원통계|내원일별환자현황|frmTwoGrid|Upper",
            "4|인원통계|내원일별환자현황|frmTwoGrid|Lower",
            "5|인원통계|예약환자통계|frmTwoGrid|Upper",
            "6|인원통계|예약환자통계|frmTwoGrid|Lower",
        }, rows);
        Assert.Throws<ArgumentOutOfRangeException>(() => FstatReports.Of(7));
    }

    [Fact(DisplayName = "AC-17011.5 부르는 이름 목록은 design.md 6절 그대로이고 밖의 이름은 거절")]
    public void AC_17011_5_name_list_is_fixed()
    {
        Assert.Equal(new[]
        {
            "toolBar", "trView", "frmTwoGrid", "frmThreeGrid", "cbxDura", "dateTimePicker", "pnlDate", "cbxOI", "cbxCli",
            "btnSearch", "btnAgo", "btnNext", "frmSearch", "FGridOne", "btnExcel", "1001", "1", "2",
            "frmPrivacyMemo", "tBPrivacyMemo", "btnOK", "btnCancel",
        }, FstatNames.Allowed.ToArray());
        Assert.Equal(new[] { "수입통계", "진료통계", "인원통계" }, FstatNames.Menus.ToArray());
        foreach (var bad in new[] { "btnPrint1", "btnOut1", "btnExcelX", "환경설정", "종료", "FGridTwo" })
            Assert.Throws<InvalidOperationException>(() => FstatNames.Check(bad));
        FstatNames.Check("btnSearch");
        FstatNames.Check("dateTimePicker2");
        Assert.True(FstatNames.Matches("dateTimePicker3", "dateTimePicker"));
        Assert.True(FstatNames.Matches("btnExcel2", "btnExcel"));
        Assert.True(FstatNames.Matches("toolBar1", "toolBar1"));
        Assert.False(FstatNames.Matches("btnExcelX", "btnExcel"));
        Assert.False(FstatNames.Matches("1001", "1"));
        Assert.Equal("인원통계", FstatNames.Norm("인원통계(&P)"));
        Assert.Equal("검색", FstatNames.Norm(" 검색(S) "));
        Assert.Equal("수입통계", FstatNames.Norm("&수입통계"));
        Assert.Equal("일별수입통계", FstatNames.Norm("일별수입통계"));
        Assert.Equal("ERP 마감일지 집계(자동, 읽은 뒤 바로 지움)", FstatNames.PrivacyReason);
    }

    [Fact(DisplayName = "AC-17011.12 줄 자리: 표 왼쪽 + 60, 표 위 + 27부터 19씩 다섯 칸(의원 PC 사람 클릭)")]
    public void AC_17011_12_row_points()
    {
        var points = Enumerable.Range(0, 5).Select(i => RowClicker.PointOf(100, 200, 1702, 190, i)).ToArray();
        Assert.Equal(new[] { "160,227", "160,246", "160,265", "160,284", "160,303" }, points.Select(p => $"{p.X},{p.Y}").ToArray());
        Assert.Throws<ArgumentOutOfRangeException>(() => RowClicker.PointOf(100, 200, 1702, 190, 5));
        Assert.Throws<ArgumentOutOfRangeException>(() => RowClicker.PointOf(100, 200, 1702, 40, 2)); // 표 밖
    }
}
