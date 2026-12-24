using System;
using System.Linq;
using System.Text.Json;
using Precheck.Core.Bit;
using Precheck.Core.Input;
using Precheck.Core.Tests.Bit;
using Precheck.Core.Tests.Claim;
using Xunit;

namespace Precheck.Core.Tests.Input;

/// <summary>화면을 보고 정하는 규칙(dx-input REQ-18507 · 18508). 순수 판단이라 창 없이 시험한다.</summary>
public class InputExtrasRuleTests
{
    [Fact(DisplayName = "AC-18507.1 처방 표에서 그 코드 줄이 하나일 때만 고르고, 상병은 마지막 글 다음 빈 줄이다")]
    public void GridRules()
    {
        Assert.Equal(6, GridPick.Column(new[] { "", "", "", "", "", "구분", "처방코드", "처방명칭" }, "처방코드"));
        Assert.Null(GridPick.Column(new[] { "처방코드", "처방코드" }, "처방코드"));
        Assert.Null(GridPick.Column(new[] { "처방명칭" }, "처방코드"));
        Assert.Equal(1, GridPick.RowOf(new[] { "AA254", " eb422 ", "", "" }, "EB422"));
        Assert.Null(GridPick.RowOf(new[] { "EB422", "eb422" }, "EB422"));
        Assert.Null(GridPick.RowOf(new[] { "AA254", "" }, "EB422"));
        Assert.Equal(2, GridPick.NextEmpty(new[] { "M5456", "S335", "", "" }));
        Assert.Equal(3, GridPick.NextEmpty(new[] { "M5456", "", "S335", "" }));
        Assert.Equal(0, GridPick.NextEmpty(new[] { "", "" }));
        Assert.Null(GridPick.NextEmpty(new[] { "M5456", "S335" }));
    }

    [Fact(DisplayName = "AC-18507.1 메뉴에서 '특정내역'으로 시작하는 항목이 하나일 때만 고른다('특정처방이력 조회'는 아니다)")]
    public void MenuRules()
    {
        Assert.Equal(1, MenuPick.NoteItem(new[] { "부분선택모드", "특정내역(분만/기타)", "특정처방이력 조회" }));
        Assert.Null(MenuPick.NoteItem(new[] { "부분선택모드", "특정처방이력 조회" }));
        Assert.Null(MenuPick.NoteItem(new[] { "특정내역(분만/기타)", "특정내역 보기" }));
    }

    [Fact(DisplayName = "AC-18508.1 상병 칸의 점은 없는 것으로 보고 견준다")]
    public void DxCellWithDot()
    {
        Assert.Equal("M4806", GridPick.DxCode(" M48.06 "));
        Assert.Equal("", GridPick.DxCode(null));
    }

    [Theory(DisplayName = "AC-18508.1 글자는 초점이 그 표 안이고 외래진료실이 맨 앞일 때만 친다. 비트 자동 완성 창이 쥐고 있거나 창이 바뀌는 틈(초점이 아무 칸에도 없음)이면 1.5초까지 기다린다")]
    [InlineData(true, true, false, false, 0, TypingStep.Go)]
    [InlineData(true, false, false, false, 0, TypingStep.Stop)]
    [InlineData(false, true, false, false, 0, TypingStep.Stop)]
    [InlineData(false, false, true, false, 0, TypingStep.Wait)]
    [InlineData(false, true, false, true, 200, TypingStep.Wait)]
    [InlineData(false, true, false, true, 1500, TypingStep.Stop)]
    [InlineData(false, false, true, false, 1500, TypingStep.Stop)]
    public void TypingFocusRule(bool inGrid, bool front, bool autoComplete, bool switching, long waited, TypingStep expected) =>
        Assert.Equal(expected, TypingFocus.Next(inGrid, front, autoComplete, switching, waited));

    [Theory(DisplayName = "AC-18508.1 친 글자가 칸에 보이나: 앞 글자까지만 보이면 사라진 것, 다른 모양이면 여기서 정하지 않는다")]
    [InlineData(0, "M", TypedChar.Shown)]
    [InlineData(1, "m4", TypedChar.Shown)]
    [InlineData(1, "M", TypedChar.Missing)]
    [InlineData(0, "", TypedChar.Missing)]
    [InlineData(4, "M4806", TypedChar.Shown)]
    [InlineData(3, "M480 척추관", TypedChar.Other)]
    [InlineData(2, "M8", TypedChar.Other)]
    [InlineData(2, null, TypedChar.Other)]
    public void TypedCharSeen(int index, string? cell, TypedChar expected) => Assert.Equal(expected, TypingFocus.Seen("M4806", index, cell));

    [Fact(DisplayName = "AC-18507.1 칸 자리는 표의 접근성 자리와 실제 화면 자리의 비율로 바꾼다(화면 배율 150%)")]
    public void CellOnScreen()
    {
        var cell = ScreenRect.ToScreen(new ScreenRect(140, 120, 80, 20), new ScreenRect(100, 100, 400, 200), new ScreenRect(150, 150, 600, 300));
        Assert.Equal((210, 180, 120, 30), (cell.Left, cell.Top, cell.Width, cell.Height));
        Assert.Equal((270, 195), (cell.CenterX, cell.CenterY));
        Assert.True(ScreenRect.ToScreen(new ScreenRect(1, 1, 1, 1), new ScreenRect(0, 0, 0, 0), new ScreenRect(0, 0, 9, 9)).IsEmpty);
        Assert.True(cell.HasCenterOf(new ScreenRect(215, 182, 100, 26)));
        Assert.False(cell.HasCenterOf(new ScreenRect(340, 182, 100, 26)));
        Assert.False(cell.HasCenterOf(new ScreenRect(0, 0, 0, 0)));
    }

    [Fact(DisplayName = "AC-18507.1 메뉴가 화면 밖으로 나가 있으면 화면에 보이는 부분만 누를 자리로 본다")]
    public void MenuVisiblePart()
    {
        var seen = new ScreenRect(-180, 620, 241, 412).Overlap(new ScreenRect(0, 0, 1920, 1080));
        Assert.Equal((0, 620, 61, 412), (seen.Left, seen.Top, seen.Width, seen.Height));
        Assert.Equal(30, seen.CenterX);
        var inside = new ScreenRect(100, 200, 241, 412);
        Assert.Equal(inside.CenterX, inside.Overlap(new ScreenRect(0, 0, 1920, 1080)).CenterX);
        Assert.True(new ScreenRect(-300, 0, 200, 100).Overlap(new ScreenRect(0, 0, 1920, 1080)).IsEmpty);
        Assert.True(default(ScreenRect).Overlap(new ScreenRect(0, 0, 1920, 1080)).IsEmpty);
    }

    [Theory(DisplayName = "AC-18507.2 특정내역 창의 탭 글 괄호 안 코드가 그 처방코드일 때만 쓴다")]
    [InlineData("줄번호단위(eb422)", "EB422", true)]
    [InlineData("줄번호단위( 도수 )", "도수", true)]
    [InlineData("줄번호단위(EB4221)", "EB422", false)]
    [InlineData("명세서단위", "EB422", false)]
    [InlineData("줄번호단위()", "", false)]
    public void NoteWindowCode(string tab, string code, bool same) => Assert.Equal(same, NoteWindowRules.IsFor(tab, code));

    [Fact(DisplayName = "AC-18508.1 화면의 상병 목록이 비트에 저장된 것과 같을 때만 친다(점 · 대소문자 · 차례는 안 가림)")]
    public void DxListSameAsStored()
    {
        Assert.True(GridPick.SameDx(new[] { "M54.56", "S335", "", "" }, new[] { "s335", "M5456" }));
        Assert.True(GridPick.SameDx(new[] { "", "" }, new string[0]));
        Assert.False(GridPick.SameDx(new[] { "M5456", "S335" }, new[] { "M5456" }));
        Assert.False(GridPick.SameDx(new[] { "", "" }, new[] { "M5456" }));
        Assert.False(GridPick.SameDx(new[] { "M5456", "M5456" }, new[] { "M5456", "S335" }));
    }

    [Fact(DisplayName = "AC-18508.1 넣은 코드가 한 줄로 보이고 상병명칭이 있고 앞의 상병이 그대로일 때만 들어간 것이다")]
    public void DxRowTaken()
    {
        string[] Cells(params string[] cells) => cells;
        var before = Cells("M5456", "S33.5", "", "");
        Assert.True(GridPick.DxTaken(before, Cells("M5456", "S33.5", "M48.06", ""), Cells("가", "나", "다", ""), "M4806"));
        Assert.False(GridPick.DxTaken(before, Cells("M5456", "S33.5", "M4806", ""), Cells("가", "나", "", ""), "M4806"));
        Assert.False(GridPick.DxTaken(before, Cells("M4806", "S33.5", "", ""), Cells("가", "나", "", ""), "M4806"));
        Assert.False(GridPick.DxTaken(before, Cells("M5456", "M4806", "", ""), Cells("가", "나", "", ""), "M4806"));
        Assert.False(GridPick.DxTaken(before, before, Cells("가", "나", "", ""), "M4806"));
        Assert.False(GridPick.DxTaken(before, Cells("M5456", "S33.5", "M4806", "M4806"), Cells("가", "나", "다", "라"), "M4806"));
    }

    [Theory(DisplayName = "AC-18507.2 구분 칸 글은 JX999이거나 '기타내역'이어야 한다")]
    [InlineData("기타내역(JX999)", true)]
    [InlineData("기타 내역", true)]
    [InlineData("MX999 기타내역", false)]
    [InlineData("AJX999", false)]
    [InlineData("JX999 기타내역", true)]
    [InlineData("[JX999] 기타내역", true)]
    [InlineData("jx999", true)]
    [InlineData("JX9991", false)]
    [InlineData("JT001 분만", false)]
    [InlineData("", false)]
    public void NoteWindowKind(string kind, bool ok) => Assert.Equal(ok, NoteWindowRules.IsPlainNote(kind));

    private static readonly string[] SplitWindow = { "btnModify", "btnClose", "btnAdd", "ctgPrtInf", "tabpLin", "txtLinCmt", "txtHelp", "cbxRefCod" };
    private static readonly string[] SingleWindow = { "btnClose", "btnClear", "btnDelCur", "btnAdd", "ctgPrtInf", "tabpLin", "txtLinCmt", "txtHelp", "lstRefCod", "txtRefSearch" };

    [Fact(DisplayName = "AC-18507.5 특정내역 창에 보이는 칸 이름으로 전 판과 새 판을 가르고, 섞였거나 빠지거나 겹치면 모르는 창이다")]
    public void NoteLayouts()
    {
        foreach (var replacing in new[] { false, true })
        {
            Assert.Same(NoteLayout.Split, NoteLayout.Of(SplitWindow, replacing));
            Assert.Same(NoteLayout.Single, NoteLayout.Of(SingleWindow, replacing));
            Assert.Null(NoteLayout.Of(SplitWindow.Concat(new[] { "lstRefCod" }).ToList(), replacing));
            Assert.Null(NoteLayout.Of(SingleWindow.Concat(new[] { "btnModify" }).ToList(), replacing));
            Assert.Null(NoteLayout.Of(SingleWindow.Concat(new[] { "txtLinCmt" }).ToList(), replacing));
            Assert.Null(NoteLayout.Of(new string[0], replacing));
            foreach (var part in NoteLayout.Split.Parts(replacing)) Assert.Null(NoteLayout.Of(SplitWindow.Where(name => name != part).ToList(), replacing));
            foreach (var part in NoteLayout.Single.Parts(replacing)) Assert.Null(NoteLayout.Of(SingleWindow.Where(name => name != part).ToList(), replacing));
        }
        // 전 판은 전처럼 바꿀 때 [추가]가, 새로 넣을 때 [수정]과 목록이 없어도 된다
        Assert.Same(NoteLayout.Split, NoteLayout.Of(SplitWindow.Where(name => name != "btnAdd").ToList(), true));
        Assert.Equal(new[] { "btnClose", "btnModify", "cbxRefCod", "ctgPrtInf", "tabpLin", "txtLinCmt" }, NoteLayout.Split.Parts(true).OrderBy(name => name, StringComparer.Ordinal));
        Assert.Equal(new[] { "btnAdd", "btnClose", "cbxRefCod", "tabpLin", "txtLinCmt" }, NoteLayout.Split.Parts(false).OrderBy(name => name, StringComparer.Ordinal));
        Assert.Equal(new[] { "btnAdd", "btnClose", "ctgPrtInf", "lstRefCod", "tabpLin", "txtHelp", "txtLinCmt" }, NoteLayout.Single.Parts(true).OrderBy(name => name, StringComparer.Ordinal));
        Assert.Equal(new[] { "btnAdd", "btnClose", "lstRefCod", "tabpLin", "txtHelp", "txtLinCmt" }, NoteLayout.Single.Parts(false).OrderBy(name => name, StringComparer.Ordinal));
        Assert.Same(NoteLayout.Split, NoteLayout.Of(SplitWindow.Where(name => name != "btnModify" && name != "ctgPrtInf").ToList(), false));
        Assert.Equal(("cbxRefCod", "cbxRefCod", "btnModify"), (NoteLayout.Split.Kind, NoteLayout.Split.Kinds, NoteLayout.Split.Modify));
        Assert.Equal(("txtHelp", "lstRefCod", "btnAdd"), (NoteLayout.Single.Kind, NoteLayout.Single.Kinds, NoteLayout.Single.Modify));
    }

    [Theory(DisplayName = "AC-18507.6 새 판은 단추 글이 새로 넣을 때 '추가', 바꿀 때 '수정'으로 시작할 때만 누르고, 전 판은 단추가 따로라 글을 보지 않는다")]
    [InlineData("추가(Ctrl+S)", true, false)]
    [InlineData("수정(Ctrl+S)", false, true)]
    [InlineData(" 추 가 ", true, false)]
    [InlineData("저장(Ctrl+S)", false, false)]
    [InlineData("", false, false)]
    [InlineData(null, false, false)]
    public void NoteButtonLabels(string? label, bool adds, bool modifies)
    {
        Assert.Equal((adds, modifies), (NoteLayout.Single.CanPress(label, false), NoteLayout.Single.CanPress(label, true)));
        Assert.True(NoteLayout.Split.CanPress(label, false) && NoteLayout.Split.CanPress(label, true));
    }

    [Fact(DisplayName = "AC-18507.5 새 판 목록에서 JX999는 머리글 줄을 건너뛰고 맨 앞 것을 고른다. 전 판 펼침 칸은 하나뿐일 때만 고른다")]
    public void PlainKindRow()
    {
        var list = new[] { "#FRQ", "[JX999]기타내역\t1\tJX999", "#SEP", "[JB002]이송료\t1\tJB002", "[JX999]기타내역\t1\tJX999" };
        Assert.Equal(1, NoteLayout.Single.PlainRow(list));
        Assert.Null(NoteLayout.Split.PlainRow(list));
        Assert.Equal(1, NoteLayout.Split.PlainRow(new[] { "[JT001]분만", "[JX999]기타내역" }));
        Assert.Null(NoteLayout.Single.PlainRow(new[] { "#HDR", "[JB002]이송료" }));
    }

    [Fact(DisplayName = "AC-18507.7 원외처방 약의 특정내역(PrtRefTyp 3)도 처방 줄의 JX999로 읽는다")]
    public void OutsideRxNotes()
    {
        foreach (var sql in new[] { Sql.ExtraNotesSql, Sql.MonthLineNotesSql })
        {
            Assert.Contains("p.PrtRefTyp IN('2','3') AND p.PrtRefCod='JX999'", sql, StringComparison.Ordinal);
        }
    }

    [Fact(DisplayName = "AC-18508.2 [아니요]는 정해 둔 글의 창에서만 고른다")]
    public void DialogRules()
    {
        const string pay = "수납완료된 환자입니다.\r\n변경된 금액으로 수납대기에 표시하시겠습니까?";
        var yesNo = new[] { "예(&Y)", "아니요(&N)" };
        Assert.Equal(1, SaveDialogRules.Button(new[] { pay }, yesNo));
        Assert.Equal(1, SaveDialogRules.Button(new[] { "출력하시겠습니까?" }, yesNo));
        Assert.Equal(0, SaveDialogRules.Button(new[] { "출력하시겠습니까?" }, new[] { "아니오(&N)", "예(&Y)" }));
        Assert.Equal(1, SaveDialogRules.Button(new[] { "저장하지 않은 자료를 지우시겠습니까?" }, yesNo));
        Assert.Null(SaveDialogRules.Button(new[] { "출력하시겠습니까?" }, new[] { "인쇄", "닫기" }));
        Assert.Null(SaveDialogRules.Button(new[] { "출력하시겠습니까?" }, new[] { "예(&Y)", "예(&Y)" }));
        Assert.Null(SaveDialogRules.Button(new string[0], yesNo));
        Assert.Null(SaveDialogRules.Button(new[] { "출력하시겠습니까?" }, new string[0]));
    }

    [Theory(DisplayName = "AC-18508.2 저장을 묻는 창만(약 경고가 섞여도) [예], 처음 보는 물음도 나머지는 [아니요]다(사용자 2026-12-22 '멈추지마')")]
    [InlineData("저장하시겠습니까?", 0)]
    [InlineData("저장 하시겠습니까 ?", 0)]
    [InlineData("산정특례 대상 상병이 있습니다.\r\n상병을 수정하시겠습니까?", 1)]
    [InlineData("함께 쓰면 안 되는 약이 있습니다. 저장하시겠습니까?", 0)]
    [InlineData("취소 하시겠습니까?", 1)]
    [InlineData("산정특례 등록 기간이 지났습니다.", 1)]
    [InlineData("저장하지 않고 닫으시겠습니까?", 1)]
    [InlineData("변경된 금액으로 수납대기에 저장하시겠습니까?", 1)]
    public void SaveQuestions(string text, int? button) => Assert.Equal(button, SaveDialogRules.Button(new[] { "", text }, new[] { "예(&Y)", "아니요(&N)" }));

    [Theory(DisplayName = "AC-18508.2 [취소]가 함께 있으면 [취소]는 누르지 않고, [확인] · [취소]뿐이면 저장만 [확인], [확인]뿐이면 [확인]이다")]
    [InlineData("저장하시겠습니까?", "예(&Y)|아니요(&N)|취소", 0)]
    [InlineData("출력하시겠습니까?", "예(&Y)|아니오(&N)|취소", 1)]
    [InlineData("저장하시겠습니까?", "확인|취소", 0)]
    [InlineData("상병을 다시 고르십시오.", "확인|취소", 1)]
    [InlineData("저장되었습니다.", "확인", 0)]
    [InlineData("저장되었습니다.", "취소", null)]
    public void OtherButtons(string text, string buttons, int? picked) => Assert.Equal(picked, SaveDialogRules.Button(new[] { text }, buttons.Split('|')));

    [Theory(DisplayName = "AC-18508.2 단추 글과 윈도우 단추 번호가 짝이 맞아야 누른다: 확인 1 · 취소 2 · 예 6 · 아니요 7. [확인]만 있는 창의 [확인]은 윈도우가 2로 매긴다")]
    [InlineData("확인", 1, 2, true)]
    [InlineData("확인", 2, 2, false)]
    [InlineData("확인", 2, 1, true)]
    [InlineData("확인", 1, 1, true)]
    [InlineData("취소", 2, 2, true)]
    [InlineData("예(&Y)", 6, 2, true)]
    [InlineData("예(&Y)", 7, 2, false)]
    [InlineData("아니요(&N)", 7, 3, true)]
    [InlineData("아니오", 6, 2, false)]
    [InlineData("인쇄", 1, 1, false)]
    public void ButtonIds(string label, int id, int buttons, bool ok) => Assert.Equal(ok, SaveDialogRules.IsPair(label, id, buttons));

    [Theory(DisplayName = "AC-18508.2 늘 뜨는 창(저장 · 수납대기 · 출력 · 산정특례 · 저장되었습니다) 말고 다른 말이 있으면 사람이 볼 수 있게 알린다")]
    [InlineData("저장하시겠습니까?", false)]
    [InlineData("저장되었습니다.", false)]
    [InlineData("산정특례 상병을 수정하시겠습니까?", false)]
    [InlineData("수납완료된 환자입니다.\r\n변경된 금액으로 수납대기에 표시하시겠습니까?", false)]
    [InlineData("함께 쓰면 안 되는 약이 있습니다.", true)]
    [InlineData("중복 처방입니다. 처방을 수정하시겠습니까?", true)]
    [InlineData("함께 쓰면 안 되는 약이 있습니다. 저장하시겠습니까?", true)]
    [InlineData("출력하시겠습니까?", false)]
    public void Warnings(string text, bool warned) => Assert.Equal(warned, SaveDialogRules.IsWarning(new[] { "", text }));

    [Theory(DisplayName = "AC-18508.2 DUR 점검 에러 창은 이름 · 제목이 맞을 때 [저장]만 고른다([취소] · [도움말]은 아님, 사용자 2026-12-22)")]
    [InlineData("fErrorMessage", "DUR 점검 에러", "btnOK", "저장", true)]
    [InlineData("fErrorMessage", "DUR 점검 에러", "btnCancel", "취소", false)]
    [InlineData("fErrorMessage", "DUR 점검 에러", "btnHelp", "도움말", false)]
    [InlineData("fErrorMessage", "DUR 점검 에러", "btnOK", "확인", false)]
    [InlineData("fErrorMessage", "다른 에러", "btnOK", "저장", false)]
    [InlineData("fOther", "DUR 점검 에러", "btnOK", "저장", false)]
    public void DurSave(string window, string title, string button, string label, bool ok)
    {
        Assert.Equal(ok, SaveDialogRules.IsDurError(window, title) && SaveDialogRules.IsDurSave(button, label));
    }

    [Theory(DisplayName = "AC-18508.2 원외처방전 창은 이름 · 제목이 맞을 때 [닫기]만 고른다([인쇄] · [취소]는 아님)")]
    [InlineData("fOOutSlip", "원외처방전", "btnClose", "닫  기", true)]
    [InlineData("fOOutSlip", "원외처방전", "btnPrint", "인  쇄", false)]
    [InlineData("fOOutSlip", "원외처방전", "btnCancel", "취  소", false)]
    [InlineData("fOOutSlip", "원외처방전", "btnClose", "인  쇄", false)]
    [InlineData("fOOutSlip", "다른 제목", "btnClose", "닫  기", false)]
    [InlineData("fOther", "원외처방전", "btnClose", "닫  기", false)]
    public void SlipClose(string window, string title, string button, string label, bool ok)
    {
        Assert.Equal(ok, SaveDialogRules.IsSlip(window, title) && SaveDialogRules.IsSlipClose(button, label));
    }
}

/// <summary>넣기 전 · 넣은 뒤 비트 DB 읽기(dx-input AC-18506.5)와 달 자료에 더한 두 칸(AC-18504.3). DB는 가짜다.</summary>
public class InputExtrasReadTests
{
    private static Rig DbRig(string insurance = "10", string chart = "900001", string day = "20261027")
    {
        var rig = new Rig().Registered();
        rig.Session.Answer(Sql.ExtraVisitSql, _ => new[] { new object?[] { chart, day, insurance } });
        rig.Session.Answer(Sql.ExtraOrdersSql, _ => new[] { new object?[] { 3, "도수  " }, new object?[] { 4, "EB422" } });
        rig.Session.Answer(Sql.ExtraNotesSql, _ => new[] { new object?[] { 3, "가짜 글" } });
        rig.Session.Answer(Sql.ExtraDxSql, _ => new[] { new object?[] { "M5456 ", "1" }, new object?[] { "S335", "3" } });
        rig.Session.Answer(Sql.ExtraKnownDxSql, args => (string?)args["@code"] == "M4806" ? new[] { new object?[] { "M4806" } } : Array.Empty<object?[]>());
        return rig;
    }

    private static InputItem Stored(string key = "270001") =>
        new InputItem(key, "900001", "가상환자01", Sample.Date, "", notes: new[] { new NoteItem("도수", "글") }, dx: new[] { "M4806", "Z999" }, extraOnly: true);

    [Fact(DisplayName = "AC-18506.5 내원 하나의 보험 · 처방 줄 · 특정내역 · 상병 · 쓰는 상병코드를 읽는다. 차트번호 · 내원일이 다르거나 못 읽으면 모르는 것이다")]
    public void ReadsOneVisit()
    {
        using var rig = DbRig("51");
        var visit = new BitExtrasReads(rig.Services).Read(Stored())!;
        Assert.Equal("51", visit.Insurance);
        Assert.Equal(new[] { "3|도수", "4|EB422" }, visit.Orders.Select(line => line.Seq + "|" + line.Code));
        Assert.Equal(new[] { "3|가짜 글" }, visit.Notes.Select(note => note.OrderSeq + "|" + note.Text));
        Assert.Equal(new[] { "M5456|1", "S335|3" }, visit.Dx.Select(dx => dx.Code + "|" + dx.Role));
        Assert.Equal(new[] { "M4806" }, visit.KnownDx);

        using var other = DbRig(chart: "900002");
        Assert.Null(new BitExtrasReads(other.Services).Read(Stored()));
        using var day = DbRig(day: "20261028");
        Assert.Null(new BitExtrasReads(day.Services).Read(Stored()));
        using var broken = DbRig();
        broken.Session.Fail(Sql.ExtraNotesSql, BitErrors.ReadFailed);
        Assert.Null(new BitExtrasReads(broken.Services).Read(Stored()));
        using var shape = DbRig();
        Assert.Null(new BitExtrasReads(shape.Services).Read(Stored("v1")));
    }

    [Fact(DisplayName = "AC-18506.5 읽는 문장은 모두 허용 목록의 SELECT이고 내원번호 하나와 등록한 병원 범위로만 찾는다")]
    public void SqlIsScoped()
    {
        foreach (var sql in new[] { Sql.ExtraVisitSql, Sql.ExtraOrdersSql, Sql.ExtraNotesSql, Sql.ExtraDxSql })
        {
            Assert.True(Sql.IsAllowed(sql));
            Assert.Contains(sql, ReadOnlyGuardTests.Derived);
            Assert.Equal(new[] { "@visit:Char:10", "@hospital:VarChar:32" }, Sql.ParametersOf(sql).Select(p => p.Name + ":" + p.Kind + ":" + p.Size));
            Assert.Contains("OcmNum=@visit", ReadOnlyGuardTests.Squash(sql), StringComparison.Ordinal);
            Assert.Contains("d.DepHspNum=@hospital", ReadOnlyGuardTests.Squash(sql), StringComparison.Ordinal);
        }
        using var rig = DbRig();
        new BitExtrasReads(rig.Services).Read(Stored());
        Assert.All(rig.Session.Calls.Where(call => call.Args.ContainsKey("@visit")), call => Assert.Equal("    270001", call.Args["@visit"]));
    }

    private static ClaimRig MonthRig()
    {
        var rig = new ClaimRig();
        rig.Db.Answer(Precheck.Core.Stats.StatsSql.VisitLinesSql, _ => new[] { new object?[] { "900001", "20261001", "0930", "가상보험", "D01" } });
        rig.Db.Answer(Precheck.Core.Stats.StatsSql.DoctorNamesSql, _ => new[] { new object?[] { "D01", "가상원장(가짜)", "99991231" } });
        return rig;
    }

    private static JsonElement Month(ClaimRig rig) =>
        Dispatch.Join(Dispatch.Run(rig.Rig.Services, "claim.month", "2026-10-01", "2026-10-31"));

    [Fact(DisplayName = "AC-18504.3 의료급여 내원번호와 JX999 특정내역 [내원번호, 처방코드, 글]을 더한다")]
    public void AddsMedicaidAndNotes()
    {
        using var rig = MonthRig();
        rig.Db.Answer(Sql.MonthMedicaidSql, _ => new[] { new object?[] { "     27001" }, new object?[] { "27002" } });
        rig.Db.Answer(Sql.MonthLineNotesSql, _ => new[] { new object?[] { "     27003", "도수  ", "가짜\r\n글" } });
        var month = Month(rig);
        Assert.Equal(new[] { "27001", "27002" }, month.GetProperty("medicaid").EnumerateArray().Select(key => key.GetString()));
        Assert.Equal(new[] { "27003", "도수", "가짜\r\n글" }, Assert.Single(month.GetProperty("lineNotes").EnumerateArray()).EnumerateArray().Select(cell => cell.GetString()));
        Assert.True(month.TryGetProperty("doctors", out _));
    }

    [Theory(DisplayName = "AC-18504.3 하나라도 못 읽으면 두 칸만 빠지고 나머지는 그대로다")]
    [InlineData(true)]
    [InlineData(false)]
    public void MissingWhenUnreadable(bool medicaidFails)
    {
        using var rig = MonthRig();
        rig.Db.Answer(Sql.MonthMedicaidSql, _ => Array.Empty<object?[]>());
        rig.Db.Answer(Sql.MonthLineNotesSql, _ => Array.Empty<object?[]>());
        rig.Db.Fail(medicaidFails ? Sql.MonthMedicaidSql : Sql.MonthLineNotesSql, BitErrors.ReadFailed);
        var month = Month(rig);
        Assert.False(month.TryGetProperty("medicaid", out _));
        Assert.False(month.TryGetProperty("lineNotes", out _));
        Assert.True(month.TryGetProperty("doctors", out _));
    }
}
