using System;
using System.Collections.Generic;
using System.Linq;

namespace ErpAuto.Fstat;

public sealed class FstatReport
{
    public FstatReport(int no, string menu, string tree, string form, FstatGrid excel)
    {
        No = no;
        Menu = menu;
        Tree = tree;
        Form = form;
        Excel = excel;
    }

    public int No { get; }
    /// <summary>toolBar1 단추 이름</summary>
    public string Menu { get; }
    /// <summary>trView 항목(글자가 꼭 같을 때만 고름)</summary>
    public string Tree { get; }
    /// <summary>보고서 창 종류(AutomationId)</summary>
    public string Form { get; }
    /// <summary>누를 엑셀 단추(보고서 창 btnExcel* 가운데 위쪽 표 것 · 아래쪽 표 것). 운전기는 이 칸으로만 고른다(AC-17011.9)</summary>
    public FstatGrid Excel { get; }
    /// <summary>아래쪽 표(맞춰 받기, REQ-17022)</summary>
    public bool Lower => Excel == FstatGrid.Lower;
}

/// <summary>보고서 창의 엑셀 단추(btnExcel*)를 위에서부터 센 자리: 위쪽 표 = 맨 위, 아래쪽 표 = 둘째</summary>
public enum FstatGrid
{
    Upper,
    Lower,
}

/// <summary>보고서 표 하나(design.md 6절). 일일수입통계(1)는 위쪽 표 엑셀 단추뿐이다 — 아래쪽 환자 줄 표는 받지 않는다</summary>
public static class FstatReports
{
    public static readonly IReadOnlyList<FstatReport> All = new[]
    {
        new FstatReport(1, "수입통계", "일일수입통계", "frmTwoGrid", FstatGrid.Upper),
        new FstatReport(2, "진료통계", "기간별처방통계", "frmThreeGrid", FstatGrid.Upper),
        new FstatReport(3, "인원통계", "내원일별환자현황", "frmTwoGrid", FstatGrid.Upper),
        new FstatReport(4, "인원통계", "내원일별환자현황", "frmTwoGrid", FstatGrid.Lower),
        new FstatReport(5, "인원통계", "예약환자통계", "frmTwoGrid", FstatGrid.Upper),
        new FstatReport(6, "인원통계", "예약환자통계", "frmTwoGrid", FstatGrid.Lower),
    };

    public static FstatReport Of(int no) =>
        no >= 1 && no <= All.Count ? All[no - 1] : throw new ArgumentOutOfRangeException(nameof(no));

    /// <summary>
    /// 자료 불러오기의 표(spec uis-helper AC-18103.2): income · rx · visits · rsv의 위쪽 표와, rx 말고는 아래쪽 표. 일일수입통계 아래쪽은 여기에만 있고
    /// ERP 마감 회차(<see cref="All"/>)는 받지 않는다
    /// </summary>
    public static FstatReport Pull(string report, bool lower)
    {
        var top = report switch
        {
            "income" => Of(1),
            "rx" when !lower => Of(2),
            "visits" => Of(3),
            "rsv" => Of(5),
            _ => throw new ArgumentOutOfRangeException(nameof(report)),
        };
        var grid = lower ? FstatGrid.Lower : FstatGrid.Upper;
        return All.FirstOrDefault(r => r.Tree == top.Tree && r.Excel == grid) ?? new FstatReport(top.No, top.Menu, top.Tree, top.Form, grid);
    }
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
    /// <summary>사유 칸에 넣는 글은 이 둘뿐이다: ERP 마감 회차 · 자료 불러오기(spec uis-helper AC-18103.6)</summary>
    public const string PrivacyReason = "ERP 마감일지 집계(자동, 읽은 뒤 바로 지움)";
    public const string PullReason = "병원 통계 집계(자동, 엑셀은 읽은 뒤 바로 지움)";
    /// <summary>의사랑 백업 알림 창(의원 PC 13:2x): 제목 · 글 일부(읽기만, 누르지 않음) · 의사랑 폴더</summary>
    public const string BackupTitle = "정보";
    public const string BackupText = "백업이 진행 중";
    public const string UisFolder = @"C:\ysr2000";
    /// <summary>덮어쓰기 물음 창의 '아니요' 단추 이름 앞</summary>
    public const string OverwriteNo = "아니요";
    /// <summary>윈도 저장 창이 묻는 같은 이름 확인 창의 제목(의원 PC 12-19 따라 보기). 이 제목이 아니면 '아니요'가 있어도 모르는 창이다(AC-17011.6)</summary>
    public static bool IsOverwriteTitle(string title) => string.Equals(title, "다른 이름으로 저장 확인", StringComparison.Ordinal);

    /// <summary>
    /// 물음이 없는 곁 창: 풍선 도움말과 그 그림자. 창으로 치지 않는다(AC-17011.6) — 의원 PC 12-21에는 저장 창이 뜨고 1.2초쯤 뒤 마우스 자리에
    /// 풍선 도움말이 떠서 이름을 넣기 전에 멈췄다. 이 두 종류 말고는 모두 모르는 창이다
    /// </summary>
    public static bool IsDecoration(string cls) =>
        cls.IndexOf("tooltips_class32", StringComparison.Ordinal) >= 0 || string.Equals(cls, "SysShadow", StringComparison.Ordinal);

    public static readonly IReadOnlyList<string> Allowed = new[]
        {
            "toolBar", "trView", "frmTwoGrid", "frmThreeGrid", "cbxDura", "dateTimePicker", "pnlDate", "cbxOI", "cbxCli",
            // btnAgo · btnNext: 날짜 칸 키 말이 안 될 때 cbxDura '일'에서 날짜 맞추기만(AC-17011.7)
            "btnSearch", "btnAgo", "btnNext", "frmSearch", "FGridOne", "btnExcel",
        }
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

    /// <summary>목록의 이름(숫자로 된 저장 창 번호 말고)은 끝에 숫자가 붙어도 같은 이름이다(의원 PC: dateTimePicker# · btnExcel# · toolBar1)</summary>
    public static string BaseOf(string id) => id.All(char.IsDigit) ? id : id.TrimEnd('0', '1', '2', '3', '4', '5', '6', '7', '8', '9');

    /// <summary>실제 AutomationId가 목록 이름 <paramref name="name"/>과 같은 것인가(같거나 이름 + 숫자)</summary>
    public static bool Matches(string? actual, string name)
    {
        if (actual == null) return false;
        if (string.Equals(actual, name, StringComparison.Ordinal)) return true;
        var b = BaseOf(name);
        if (b == name && name.All(char.IsDigit)) return false;
        return actual.Length > b.Length && actual.StartsWith(b, StringComparison.Ordinal) && actual.Substring(b.Length).All(char.IsDigit);
    }

    public static void Check(string id)
    {
        if (!Allowed.Contains(BaseOf(id))) throw new InvalidOperationException("부르지 않는 이름");
    }

    public static void CheckMenu(string name)
    {
        if (!Menus.Contains(name)) throw new InvalidOperationException("부르지 않는 메뉴");
    }
}
