using System;
using System.Collections.Generic;
using System.Linq;

namespace ErpAuto.Fstat;

public sealed class FstatReport
{
    public FstatReport(int no, string menu, string tree, string form, string excel, bool lower)
    {
        No = no;
        Menu = menu;
        Tree = tree;
        Form = form;
        Excel = excel;
        Lower = lower;
    }

    public int No { get; }
    /// <summary>toolBar1 단추 이름</summary>
    public string Menu { get; }
    /// <summary>trView 항목(글자가 꼭 같을 때만 고름)</summary>
    public string Tree { get; }
    /// <summary>보고서 창 종류(AutomationId)</summary>
    public string Form { get; }
    /// <summary>누를 엑셀 단추. 운전기는 이 칸으로만 고른다(AC-17011.9)</summary>
    public string Excel { get; }
    /// <summary>아래쪽 표(맞춰 받기, REQ-17022)</summary>
    public bool Lower { get; }
}

/// <summary>보고서 표 하나(design.md 6절). 일일수입통계(1)는 위쪽 표 엑셀 단추뿐이다 — 아래쪽 환자 줄 표는 받지 않는다</summary>
public static class FstatReports
{
    public static readonly IReadOnlyList<FstatReport> All = new[]
    {
        new FstatReport(1, "수입통계", "일일수입통계", "frmTwoGrid", "btnExcel1", false),
        new FstatReport(2, "진료통계", "기간별처방통계", "frmThreeGrid", "btnExcel1", false),
        new FstatReport(3, "인원통계", "내원일별환자현황", "frmTwoGrid", "btnExcel1", false),
        new FstatReport(4, "인원통계", "내원일별환자현황", "frmTwoGrid", "btnExcel2", true),
        new FstatReport(5, "인원통계", "예약환자통계", "frmTwoGrid", "btnExcel1", false),
        new FstatReport(6, "인원통계", "예약환자통계", "frmTwoGrid", "btnExcel2", true),
    };

    public static FstatReport Of(int no) =>
        no >= 1 && no <= All.Count ? All[no - 1] : throw new ArgumentOutOfRangeException(nameof(no));
}

/// <summary>부르는 이름 목록(이 밖은 부르지 않음, AC-17011.5)</summary>
public static class FstatNames
{
    public const string FileName = "1001";
    public const string SaveButton = "1";
    public const string CancelButton = "2";
    /// <summary>아래쪽 표 엑셀 단추 뒤 개인정보 다운로드 사유 창(의원 PC 12:19, uis-probe 1.1.2)</summary>
    public const string Privacy = "frmPrivacyMemo";
    public const string PrivacyMemo = "tBPrivacyMemo";
    public const string PrivacyOk = "btnOK";
    public const string PrivacyCancel = "btnCancel";
    /// <summary>사유 칸에 넣는 글은 이것 하나뿐이다</summary>
    public const string PrivacyReason = "ERP 마감일지 집계(자동, 읽은 뒤 바로 지움)";
    /// <summary>덮어쓰기 물음 창의 '아니요' 단추 이름 앞</summary>
    public const string OverwriteNo = "아니요";

    public static readonly IReadOnlyList<string> Allowed = new[]
        {
            "toolBar1", "trView", "frmTwoGrid", "frmThreeGrid", "cbxDura", "dateTimePicker", "pnlDate", "cbxOI", "cbxCli",
            "btnSearch", "frmSearch", "FGridOne",
        }
        .Concat(FstatReports.All.Select(r => r.Excel).Distinct())
        .Concat(new[] { FileName, SaveButton, CancelButton, Privacy, PrivacyMemo, PrivacyOk, PrivacyCancel })
        .ToArray();

    public static readonly IReadOnlyList<string> Menus = FstatReports.All.Select(r => r.Menu).Distinct().ToArray();

    /// <summary>이름 견주기 전 다듬기: '&amp;' 빼고, 끝의 단축키 '(X)' · '(&amp;X)' 빼고, 앞뒤 빈칸 뺌</summary>
    public static string Norm(string? name)
    {
        var t = (name ?? "").Replace("&", "");
        t = System.Text.RegularExpressions.Regex.Replace(t, @"\s*\([A-Za-z0-9]\)\s*$", "");
        return t.Trim();
    }

    public static void Check(string id)
    {
        if (!Allowed.Contains(id)) throw new InvalidOperationException("부르지 않는 이름");
    }

    public static void CheckMenu(string name)
    {
        if (!Menus.Contains(name)) throw new InvalidOperationException("부르지 않는 메뉴");
    }
}
