using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Accessibility;
using Precheck.Core.Claim;
using Precheck.Core.Input;

namespace Precheck.Windows;

/// <summary>
/// 외래진료실에 특정내역 · 상병을 넣는 화면 부분(dx-input REQ-18507 · REQ-18508). 사람이 하는 차례 그대로다(사용자 2026-12-22):
/// 특정내역 = 처방 줄 우클릭 → 특정내역(분만/기타) → 글 → [추가] → [종료]. 상병 = 상병 표 마지막 줄 다음 빈 상병코드 칸에 코드 → [저장] → 묻는 창에 [아니요].
/// 무엇을 넣을지는 Core ExtrasRunner가 정하고, 넣은 뒤 비트 DB로 다시 확인한다. 여기의 Done은 '차례대로 눌렀다'는 뜻일 뿐이다.
/// 비트 화면이 그대로면 Skip, 무엇이 남았을 수 있거나 모르는 창이 뜨면 Stop이다. 모르는 창의 단추는 누르지 않는다.
/// 화면 글은 견주기만 하고 기록 · 파일 · 까닭 글에 남기지 않는다. 화면 그림을 뜨지 않는다(AC-18509.4). 비트 프로그램 파일을 들여다보지 않는다.
/// </summary>
internal sealed class ChartExtras : IChartExtras
{
    private const string SaveWarned = "저장할 때 비트 경고가 떴어요. 처방을 한 번 확인해 주세요.";
    private const string OrderGrid = "cfgOrder";
    private const string OrderCaption = "처방코드";
    private const string DxGrid = "cfgMain";
    private const string DxPanel = "BitByungList";
    private const string DxCaption = "상병코드";
    private const string DxNameCaption = "상병명칭";
    private const string SaveButton = "btnSave";
    private const string ButtonPanel = "pnlButton";

    private const string NoteWindow = "fLPrtInf";
    private const string NoteTitle = "특정내역입력";
    private const string NoteTab = "tabpLin";
    private const string NoteText = "txtLinCmt";
    private const string AddButton = "btnAdd";
    private const string CloseButton = "btnClose";
    private const string NoteList = "ctgPrtInf";
    private const string NoteListCaption = "특정내역";

    private const string DialogClass = "#32770";
    private const string AutoCompleteMark = "AutoComplete";

    /// <summary>새 창으로 보지 않는 것: 풍선 도움말 · 입력기 · 그림자.</summary>
    private static readonly string[] NotWindows = { "tooltips_class32", "IME", "MSCTFIME UI", "SysShadow" };

    private const string Unknown = "모르는 비트 창이 떠서 멈췄습니다. 비트 화면을 확인해 주세요.";
    private const string NoteBroken = "특정내역을 넣다가 멈췄습니다. 비트 화면을 확인해 주세요.";
    private const string DxBroken = "상병을 넣다가 멈췄습니다. 저장하지 않았습니다. 비트 화면을 확인해 주세요.";
    private const string SaveBroken = "상병을 넣은 뒤 비트의 [저장]을 끝내지 못했습니다. 비트 화면을 확인해 주세요.";

    private const string Covered = "외래진료실이 다른 창에 가려 있어 넣지 않았습니다. 처방 표가 보이게 띄워 주세요.";
    private const string Typing = "비트 칸에 쓰던 글이 있어 넣지 않았습니다";
    private const string KeyHeld = "키보드가 눌려 있어 넣지 않았습니다";
    private const string NoOrderRow = "비트 처방 표에서 그 처방 줄을 하나로 찾지 못해 넣지 않았습니다";
    private const string NoMenuItem = "처방 우클릭 메뉴에서 특정내역을 찾지 못해 넣지 않았습니다";
    private const string OtherNoteWindow = "그 처방의 특정내역 창이 아니라 넣지 않았습니다";
    private const string OtherNoteKind = "특정내역 창에서 JX999(기타내역)를 고르지 못해 넣지 않았습니다";
    private const string NoteBoxFull = "특정내역 창에 이미 글이 있어 넣지 않았습니다";
    private const string OldNoteLost = "특정내역 창에서 비트에 있던 글을 하나로 찾지 못해 바꾸지 않았습니다. 비트에서 고쳐 주세요.";
    private const string PatientChanged = "넣는 사이 비트의 환자가 바뀌어 넣지 않았습니다";
    private const string DxOther = "비트 상병 표가 저장된 상병과 달라 넣지 않았습니다. 고치던 상병이 있으면 먼저 저장해 주세요.";
    private const string NoteRefused = "특정내역 칸이 글을 받지 않아 넣지 않았습니다";
    private const string NoDxGrid = "비트 상병 표를 찾지 못해 넣지 않았습니다";
    private const string NoDxRow = "비트 상병 표에 빈 줄이 없어 넣지 않았습니다";
    private const string DxOnScreen = "비트 화면에 이미 그 상병이 있어 넣지 않았습니다";

    private const int MenuWaitMs = 3000;
    private const int NoteOpenWaitMs = 8000;
    private const int NoteReadyWaitMs = 3000;
    private const int KindWaitMs = 1000;
    private const int AddedWaitMs = 1500;
    private const int CloseWaitMs = 5000;
    private const int DxRowWaitMs = 3000;
    private const int DxGridWaitMs = 3000;
    private const int SaveOnWaitMs = 2000;
    private const int SaveReadyWaitMs = 5000;

    /// <summary>저장하느라 비트가 답이 없으면 다음 창을 이만큼까지 더 기다린다.</summary>
    private const int BusyDialogWaitMs = 30000;
    private const int NextDialogWaitMs = 20000;
    private const int NextPollMs = 200;

    /// <summary>차트가 비고 이만큼 새 창이 없으면 저장이 다 끝난 것이다.</summary>
    private const int ChartEmptyMs = 3000;
    private const int DialogGoneWaitMs = 3000;

    /// <summary>창이 막 떴을 때는 글과 단추가 아직 없을 수 있다.</summary>
    private const int DialogReadyWaitMs = 3000;
    private const int MaxDialogs = 8;
    private const int PollMs = 50;

    /// <summary>메뉴를 위에서 아래로 훑는 간격(항목 하나가 24쯤이다).</summary>
    private const int MenuStepPx = 6;

    /// <summary>비트가 바쁘면 메뉴가 늦게 닫힌다. Esc를 다시 누르지 않고 기다린다.</summary>
    private const int MenuGoneWaitMs = 3000;
    private const int RoleMenuPopup = 0x0B;
    private const int RoleMenuItem = 0x0C;

    private const uint GaRoot = 2;
    private const uint WmCommand = 0x0111;
    private const uint BmClick = 0x00F5;
    private const uint EmSetSel = 0x00B1;
    private const uint EmReplaceSel = 0x00C2;
    private const uint CbGetCount = 0x0146;
    private const uint CbGetLbText = 0x0148;
    private const uint CbGetLbTextLen = 0x0149;
    private const uint CbSetCurSel = 0x014E;
    private const int GwlStyle = -16;
    private const int WsCaption = 0x00C00000;
    private const uint LbSetCurSel = 0x0186;
    private const uint LbGetText = 0x0189;
    private const uint LbGetTextLen = 0x018A;
    private const uint LbGetCount = 0x018B;

    /// <summary>펼침 칸(CBN_SELCHANGE)과 목록(LBN_SELCHANGE)의 '골랐음'은 번호가 같다.</summary>
    private const int SelChange = 1;
    private const int MaxKinds = 200;
    private const uint SmtoAbortIfHung = 0x0002;

    private delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);

    private readonly NativeTarget target;
    private readonly Func<IntPtr> outpatient;
    private readonly Func<IntPtr, string[], Dictionary<string, List<nint>>> find;
    private readonly Func<IntPtr, string?> nameOf;
    private IntPtr knownAutoComplete;

    /// <param name="outpatient">지금 찾아 둔 외래진료실 본창. 없으면 Zero.</param>
    /// <param name="find">창 아래에서 이름으로 칸 찾기(묶음 동안 이름을 기억한다).</param>
    /// <param name="nameOf">칸이나 창의 이름을 바로 묻는다.</param>
    public ChartExtras(NativeTarget target, Func<IntPtr> outpatient, Func<IntPtr, string[], Dictionary<string, List<nint>>> find, Func<IntPtr, string?> nameOf)
    {
        this.target = target;
        this.outpatient = outpatient;
        this.find = find;
        this.nameOf = nameOf;
    }

    public bool NoteWindowOpen() => Windows().Any(IsNoteWindow);

    // ── 특정내역 ───────────────────────────────────────────

    public ExtraStep EnterNote(string code, string text, string? existing, Func<bool> samePatient)
    {
        var cursor = ScreenInput.Cursor();
        try
        {
            return Note(code, text, existing, samePatient);
        }
        finally
        {
            ScreenInput.MoveCursor(cursor);
        }
    }

    private ExtraStep Note(string code, string text, string? existing, Func<bool> samePatient)
    {
        var main = outpatient();
        if (!Ready(main)) return ExtraStep.Stop(Unknown);
        if (NoteWindowOpen()) return ExtraStep.Stop(ExtrasRunner.StrayWindow);

        // 1. 그 처방 줄 하나. 고르면 가려진 줄이면 표가 그 줄로 옮겨 간다
        var order = OnlyVisible(find(main, new[] { OrderGrid })[OrderGrid]);
        if (order == IntPtr.Zero || !IsWindowEnabled(order)) return ExtraStep.Skip(NoOrderRow);
        if (!ScreenInput.BringToFront(main)) return ExtraStep.Skip(Covered);
        if (!ScreenInput.EditorClean(order)) return ExtraStep.Skip(Typing);
        var column = GridColumn.Read(order, OrderCaption);
        var row = column == null ? null : GridPick.RowOf(column.Texts, code);
        if (column == null || row == null || !column.Select(row.Value)) return ExtraStep.Skip(NoOrderRow);
        var place = column.Place(row.Value);
        if (place.IsEmpty || !ScreenInput.ClientOnScreen(order).HasCenterOf(place)) return ExtraStep.Skip(NoOrderRow);

        // 2. 우클릭 → 메뉴에서 이름으로 고른다
        var before = Windows();
        if (!ScreenInput.RightClick(order, place.CenterX, place.CenterY)) return ExtraStep.Skip(Covered);
        var menu = WaitMenu(main, before);
        if (menu == IntPtr.Zero) return ExtraStep.Stop(Unknown);
        var items = ReadMenu(menu);
        var picked = MenuPick.NoteItem(items.Select(item => item.Name).ToList());
        if (picked == null) return CloseMenu(main, menu, before) ? ExtraStep.Skip(NoMenuItem) : ExtraStep.Stop(Unknown);

        // 3. 마우스로 누른다: 접근성 동작으로 부르면 특정내역 창이 닫힐 때까지 돌아오지 않는다
        if (!ScreenInput.LeftClick(menu, items[picked.Value].X, items[picked.Value].Y)) return CloseMenu(main, menu, before) ? ExtraStep.Skip(Covered) : ExtraStep.Stop(Unknown);
        var window = WaitNoteWindow(before);
        return window == IntPtr.Zero ? ExtraStep.Stop(Unknown) : FillNote(window, main, code, text, existing, samePatient);
    }

    /// <summary>
    /// 특정내역 창에 글을 넣고 [추가] · [종료]를 누른다. 비트에 다른 글(existing)이 있으면 그 글을 올려 [수정]으로 바꾼다.
    /// 창 모양은 비트 판마다 둘이고(NoteLayout) 넣는 차례와 확인은 같다.
    /// 단추를 누르기 전이면 창을 닫고 Skip, 누른 뒤면 Stop이다.
    /// </summary>
    private ExtraStep FillNote(IntPtr window, IntPtr main, string code, string text, string? existing, Func<bool> samePatient)
    {
        var (layout, parts) = WaitNoteParts(window, existing != null);
        if (layout == null || parts == null) return ExtraStep.Stop(Unknown);
        var box = parts[NoteText];
        var enter = parts[existing == null ? AddButton : layout.Modify];

        // 목록 · 구분을 만지는 사이 새로 뜬 창. 말풍선처럼 제목 줄이 없는 것은 묻는 창이 아니다(창을 막는 것이면 ClickPart가 누르지 않는다)
        var opened = Windows();
        bool Popped() => Windows().Any(other => !opened.Contains(other) && OnScreen(other) && HasCaption(other));
        // 그런 창이 떠 있으면 [닫기]도 누르지 않고 멈춘다
        ExtraStep Leave(string reason) => Popped() ? ExtraStep.Stop(Unknown) : CloseNote(window, main, parts) ? ExtraStep.Skip(reason) : ExtraStep.Stop(NoteBroken);

        // 이 창이 떠 있는 동안 비트는 환자를 바꿀 수 없다(본창이 잠김): 여기서 본 환자가 [추가]할 때의 환자다
        if (IsWindowEnabled(main)) return ExtraStep.Stop(Unknown);
        if (!samePatient()) return Leave(PatientChanged);

        // 이 처방의 줄번호단위 JX999 창이고 칸이 비었나. 창이 채워지는 중일 수 있어 잠깐 기다린다
        bool ForThis() => NoteWindowRules.IsFor(ScreenInput.TextOf(parts[NoteTab]), code);
        bool Plain() => NoteWindowRules.IsPlainNote(ScreenInput.TextOf(parts[layout.Kind]));
        bool Empty() => ScreenInput.TextOf(box) == "";
        // 글을 쓰기 전 칸의 모습: 새로 넣으면 빈칸, 바꾸면 DB에서 읽은 그 글
        bool Before() => existing == null ? Empty() : SameNote(ScreenInput.TextOf(box), existing);
        // 새 판은 단추 하나가 [추가] · [수정]을 겸한다: 넣을 때 [수정]이면 다른 글을 덮고, 바꿀 때 [추가]면 한 줄 더 생긴다
        bool Pressable() => layout.CanPress(ScreenInput.TextOf(enter), existing != null);
        if (!Wait(NoteReadyWaitMs, ForThis)) return Leave(OtherNoteWindow);
        // 바꾸는 때는 고칠 글이 [수정]을 누를 때까지 그대로여야 한다: 전 판 비트는 골라진 줄을, 새 판은 글 칸에 올라온 것을 고친다
        var picked = existing == null ? () => true : PickOldNote(parts[NoteList], code, existing, layout.OneButton ? () => ForThis() && Plain() && Before() : null);
        if (picked == null) return Leave(OldNoteLost);
        if (!Wait(KindWaitMs, Plain) && (existing != null || !PickPlainKind(parts[layout.Kinds], layout) || !Wait(KindWaitMs, () => Plain() && ForThis() && IsWindowVisible(box)))) return Leave(OtherNoteKind);
        if (!Wait(KindWaitMs, () => Before() && Pressable())) return Leave(existing == null ? NoteBoxFull : OldNoteLost);
        if (Popped()) return ExtraStep.Stop(Unknown);

        ReplaceText(box, ChartRules.ToWin(text));
        if (!MemoCompare.Matches(ScreenInput.TextOf(box), text))
        {
            ReplaceText(box, existing == null ? "" : ChartRules.ToWin(existing));
            return Before() ? Leave(NoteRefused) : ExtraStep.Stop(NoteBroken);
        }
        var before = Windows();
        if (Popped()) return ExtraStep.Stop(Unknown);
        if (!samePatient() || !ForThis() || !Plain() || !picked() || !Pressable()) return ExtraStep.Stop(NoteBroken);
        if (!ClickPart(window, enter)) return ExtraStep.Stop(NoteBroken);
        // 들어가면 칸이 비워질 수 있다. 안 비워져도 넣은 뒤 DB로 확인하므로 [종료]까지 간다. 그사이 묻는 창이 뜨면 누르지 않고 멈춘다
        Wait(AddedWaitMs, () => ScreenInput.TextOf(box) == "" || Stranger(before) != IntPtr.Zero);
        ScreenInput.Settle(window);
        if (Stranger(before) != IntPtr.Zero) return ExtraStep.Stop(Unknown);
        return CloseNote(window, main, parts) ? ExtraStep.Done : ExtraStep.Stop(NoteBroken);
    }

    /// <summary>비트에 있던 글과 화면 글이 같은가. 표 · 칸 · DB는 글 끝의 빈칸과 줄바꿈을 다르게 둘 수 있다.</summary>
    private static bool SameNote(string? shown, string existing) => shown != null && MemoCompare.Matches(shown.Trim(), existing.Trim());

    /// <summary>
    /// 창 아래 목록에서 그 처방코드이고 글이 existing과 같은 줄 하나를 눌러 고른다(2026-12-22 실제 비트: 목록에는 그날 특정내역이 처방 구분 없이 다 있고,
    /// 이 처방의 글은 열 때 글 칸에 올라와 있다). 돌려주는 것은 '그 줄이 아직 골라져 있나'. 같은 줄이 없거나 둘이거나 골라지지 않으면 null: 다른 처방의 글을 고칠 수 있다.
    /// </summary>
    /// <param name="loaded">새 판에서 그 글이 글 칸에 올라와 있나. 전 판이면 null. 새 판은 열 때 이미 올라와 있으면 줄이 아니라 이것만 보고, 두 번 눌러 올렸으면 그 줄도 본다.</param>
    private static Func<bool>? PickOldNote(IntPtr list, string code, string existing, Func<bool>? loaded)
    {
        GridColumn? notes = null;
        var rows = new List<int>();
        Wait(NoteReadyWaitMs, () =>
        {
            notes = GridColumn.Read(list, NoteListCaption, OrderCaption);
            if (notes == null) return false;
            rows = Enumerable.Range(0, notes.Texts.Count).Where(row => GridPick.SameCode(notes.Others[row], code) && SameNote(notes.Texts[row], existing)).ToList();
            return rows.Count > 0;
        });
        if (notes == null || rows.Count != 1) return null;
        if (loaded != null && Wait(KindWaitMs, loaded)) return () => true;
        var place = notes.Place(rows[0]);
        bool Picked() => notes.IsSelected(rows[0]);
        if (loaded != null)
        {
            // 새 판: 목록 줄을 두 번 눌러야 글 칸에 올라온다('수정은 아래 목록 더블클릭')
            var there = !place.IsEmpty && ScreenInput.ClientOnScreen(list).HasCenterOf(place) && ScreenInput.DoubleClick(list, place.CenterX, place.CenterY);
            return there && Wait(NoteReadyWaitMs, () => loaded() && Picked()) ? Picked : null;
        }
        if (place.IsEmpty || !ScreenInput.ClientOnScreen(list).HasCenterOf(place) || !ScreenInput.LeftClick(list, place.CenterX, place.CenterY)) return null;
        return Wait(KindWaitMs, Picked) ? Picked : null;
    }

    /// <summary>구분을 고르는 칸(전 판 펼침 칸, 새 판 목록)에서 JX999를 고르고 비트에 '골랐음'을 알린다. 어느 줄인지는 Core가 정하고, 없으면 false.</summary>
    private static bool PickPlainKind(IntPtr kinds, NoteLayout layout)
    {
        var (getCount, getLength, getText, setCurrent) = layout.OneButton ? (LbGetCount, LbGetTextLen, LbGetText, LbSetCurSel) : (CbGetCount, CbGetLbTextLen, CbGetLbText, CbSetCurSel);
        if (SendMessageTimeout(kinds, getCount, IntPtr.Zero, IntPtr.Zero, SmtoAbortIfHung, 1000, out var count) == IntPtr.Zero) return false;
        var names = new List<string>();
        for (var index = 0; index < Math.Min(count.ToInt64(), MaxKinds); index++)
        {
            if (SendMessageTimeout(kinds, getLength, new IntPtr(index), IntPtr.Zero, SmtoAbortIfHung, 500, out var length) == IntPtr.Zero || length.ToInt64() < 0 || length.ToInt64() > 1000) return false;
            var name = new StringBuilder((int)length.ToInt64() + 1);
            if (SendMessageTimeout(kinds, getText, new IntPtr(index), name, SmtoAbortIfHung, 500, out _) == IntPtr.Zero) return false;
            names.Add(name.ToString());
        }
        var plain = layout.PlainRow(names);
        if (plain == null) return false;
        SendMessageTimeout(kinds, setCurrent, new IntPtr(plain.Value), IntPtr.Zero, SmtoAbortIfHung, 1000, out _);
        SendMessageTimeout(GetParent(kinds), WmCommand, new IntPtr((SelChange << 16) | (GetDlgCtrlID(kinds) & 0xFFFF)), kinds, SmtoAbortIfHung, 2000, out _);
        return ScreenInput.Settle(kinds);
    }

    /// <summary>[종료]를 누르고 창이 닫혀 외래진료실로 돌아왔나.</summary>
    private bool CloseNote(IntPtr window, IntPtr main, Dictionary<string, IntPtr> parts)
    {
        if (!ClickPart(window, parts[CloseButton])) return false;
        return Wait(CloseWaitMs, () => (!IsWindow(window) || !IsWindowVisible(window)) && IsWindowEnabled(main));
    }

    /// <summary>특정내역 창의 모양과 칸. 창마다 새로 생기므로 이름 기억을 쓰지 않고 바로 묻는다. 모양을 못 가르거나 칸을 하나라도 못 찾으면 null.</summary>
    private (NoteLayout? Layout, Dictionary<string, IntPtr>? Parts) WaitNoteParts(IntPtr window, bool replacing)
    {
        NoteLayout? layout = null;
        Dictionary<string, IntPtr>? parts = null;
        Wait(NoteReadyWaitMs, () =>
        {
            var named = ScreenInput.ChildrenOf(window).Where(IsWindowVisible).Select(child => (Child: child, Name: nameOf(child) ?? "")).ToList();
            layout = NoteLayout.Of(named.Select(part => part.Name).ToList(), replacing);
            if (layout == null) return false;
            parts = layout.Parts(replacing).ToDictionary(id => id, id => named.Single(part => part.Name == id).Child, StringComparer.Ordinal);
            return true;
        });
        return (layout, parts);
    }

    private static bool ClickPart(IntPtr window, IntPtr part)
    {
        if (!IsWindow(part) || !IsWindowVisible(part) || !IsWindowEnabled(part) || !IsWindowEnabled(window)) return false;
        var place = ScreenInput.WindowOnScreen(part);
        return !place.IsEmpty && ScreenInput.LeftClick(part, place.CenterX, place.CenterY);
    }

    /// <summary>메모 칸처럼 전부 고르고 바꿔 넣는다(EM_REPLACESEL): 비트가 '글이 바뀜'을 안다.</summary>
    private static void ReplaceText(IntPtr box, string text)
    {
        SendMessageTimeout(box, EmSetSel, IntPtr.Zero, new IntPtr(-1), SmtoAbortIfHung, 1000, out _);
        SendMessageTimeout(box, EmReplaceSel, new IntPtr(1), text, SmtoAbortIfHung, 2000, out _);
        ScreenInput.Settle(box);
    }

    // ── 우클릭 메뉴 ────────────────────────────────────────

    private sealed class MenuItem
    {
        public MenuItem(string name, int x, int y)
        {
            Name = name;
            X = x;
            Y = y;
        }

        public string Name { get; }
        public int X { get; }
        public int Y { get; set; }
    }

    /// <summary>새로 뜬 비트 창 안의 메뉴(접근성 역할이 팝업 메뉴인 칸). 대화 상자가 뜨거나 3초 안에 없으면 Zero.</summary>
    private IntPtr WaitMenu(IntPtr main, HashSet<IntPtr> before)
    {
        var menu = IntPtr.Zero;
        Wait(MenuWaitMs, () =>
        {
            foreach (var window in Windows())
            {
                if (before.Contains(window) || window == main) continue;
                if (IsDialog(window)) return true;
                foreach (var part in new[] { window }.Concat(ScreenInput.ChildrenOf(window)))
                {
                    if (!IsWindowVisible(part) || !ScreenInput.IsForms(part) || RoleOf(part) != RoleMenuPopup) continue;
                    menu = part;
                    return true;
                }
            }
            return false;
        });
        // 펼쳐지는 중에 훑지 않게 크기가 그대로인지 본다
        if (menu == IntPtr.Zero) return menu;
        var size = default(ScreenRect);
        Wait(1000, () =>
        {
            var last = size;
            size = ScreenInput.WindowOnScreen(menu);
            return !size.IsEmpty && last.Width == size.Width && last.Height == size.Height;
        });
        return menu;
    }

    private static int RoleOf(IntPtr window)
    {
        try
        {
            var found = GridColumn.AccessibleOf(window);
            return found == null ? 0 : GridColumn.RoleOf(found);
        }
        catch (Exception e) when (GridColumn.IsAccessError(e))
        {
            return 0;
        }
    }

    /// <summary>메뉴를 위에서 아래로 훑어 항목 이름과 누를 점을 모은다. 이 메뉴는 자식 목록을 내주지 않고 점으로 물을 때만 답한다(2026-12-22 실제 비트).</summary>
    private static List<MenuItem> ReadMenu(IntPtr menu)
    {
        var items = new List<MenuItem>();
        try
        {
            var popup = GridColumn.AccessibleOf(menu);
            if (popup == null) return items;
            var screen = ScreenInput.WindowOnScreen(menu);
            var place = GridColumn.LocationOf(popup);
            if (screen.IsEmpty || place.IsEmpty) return items;
            // 메뉴가 화면 밖으로 나가 뜰 수 있다(왼쪽으로 펼치는 윈도우 설정, 2026-12-22 실제 비트): 보이는 부분의 가운데를 누른다
            var seen = screen.Overlap(ScreenInput.MonitorOf(menu));
            if (seen.IsEmpty) return items;
            var x = seen.CenterX;
            var first = 0;
            var gap = true;
            for (var y = screen.Top + MenuStepPx; y < screen.Top + screen.Height; y += MenuStepPx)
            {
                // 물을 때는 비트 쪽 좌표로, 누를 때는 화면 좌표로
                var asked = ScreenRect.ToScreen(new ScreenRect(x, y, 1, 1), screen, place);
                var name = ItemAt(popup, asked.Left, asked.Top);
                if (name == null)
                {
                    gap = true;
                    continue;
                }
                var last = gap ? null : items[items.Count - 1];
                gap = false;
                if (last != null && string.Equals(last.Name, name, StringComparison.Ordinal))
                {
                    last.Y = (first + y) / 2;
                    continue;
                }
                first = y;
                items.Add(new MenuItem(name, x, y));
            }
        }
        catch (Exception e) when (GridColumn.IsAccessError(e))
        {
            items.Clear();
        }
        return items;
    }

    private static string? ItemAt(IAccessible popup, int x, int y)
    {
        var hit = popup.accHitTest(x, y);
        if (hit is IAccessible item) return GridColumn.RoleOf(item) == RoleMenuItem ? item.get_accName(0) : null;
        return hit is int id && id != 0 && GridColumn.RoleOf(popup, id) == RoleMenuItem ? popup.get_accName(id) : null;
    }

    /// <summary>
    /// 메뉴를 Esc로 닫는다. 새로 뜬 창이 모두 없어졌으면 true. 대화 상자가 떠 있거나 맨 앞이 본창 · 메뉴가 아니면 누르지 않는다.
    /// Esc는 메뉴가 보일 때 한 번만 누른다: 닫힌 뒤 본창에 들어가면 비트가 '취소 하시겠습니까?'를 띄운다(2026-12-22 실제 비트).
    /// </summary>
    private bool CloseMenu(IntPtr main, IntPtr menu, HashSet<IntPtr> before)
    {
        bool Gone() => Windows().All(window => window == main || before.Contains(window) || !OnScreen(window));
        if (Gone()) return true;
        if (Windows().Any(window => !before.Contains(window) && IsDialog(window)) || !IsWindowEnabled(main)) return false;
        // 비트가 답이 없으면 누르지 않는다: 밀린 클릭이 메뉴를 먼저 닫고 Esc가 본창에 들어갈 수 있다
        if (!ScreenInput.Settle(menu) || !IsWindowVisible(menu)) return Wait(MenuGoneWaitMs, Gone);
        return ScreenInput.PressEscape(main, GetAncestor(menu, GaRoot)) && Wait(MenuGoneWaitMs, Gone);
    }

    /// <summary>특정내역 창. 대화 상자가 뜨거나 8초 안에 없으면 Zero.</summary>
    private IntPtr WaitNoteWindow(HashSet<IntPtr> before)
    {
        var note = IntPtr.Zero;
        Wait(NoteOpenWaitMs, () =>
        {
            foreach (var window in Windows())
            {
                if (before.Contains(window)) continue;
                if (IsDialog(window)) return true;
                if (!IsNoteWindow(window)) continue;
                note = window;
                return true;
            }
            return false;
        });
        return note;
    }

    private bool IsNoteWindow(IntPtr window) =>
        ScreenInput.IsForms(window)
        && (string.Equals(Squash(ScreenInput.TextOf(window)), NoteTitle, StringComparison.Ordinal) || string.Equals(nameOf(window), NoteWindow, StringComparison.Ordinal));

    // ── 상병 ──────────────────────────────────────────────

    public ExtraStep TypeDx(IReadOnlyList<string> codes, IReadOnlyList<string> stored, Func<bool> samePatient)
    {
        var main = outpatient();
        if (!Ready(main) || NoteWindowOpen()) return ExtraStep.Stop(Unknown);
        var grid = OnlyVisible(find(main, new[] { DxGrid })[DxGrid].Where(candidate => Under(candidate, main, DxPanel)));
        if (grid == IntPtr.Zero || !IsWindowEnabled(grid)) return ExtraStep.Skip(NoDxGrid);
        if (!ScreenInput.BringToFront(main)) return ExtraStep.Skip(Covered);

        // [저장]은 차트 전체를 굳힌다: 쓰던 처방 칸이 열려 있거나 표의 상병이 저장된 것과 다르면(덜 뜸 · 고치던 중) 치지 않는다
        var order = OnlyVisible(find(main, new[] { OrderGrid })[OrderGrid]);
        if (order != IntPtr.Zero && !ScreenInput.EditorClean(order)) return ExtraStep.Skip(Typing);
        if (!Wait(DxGridWaitMs, () => GridColumn.Read(grid, DxCaption) is { } shown && GridPick.SameDx(shown.Texts, stored))) return ExtraStep.Skip(DxOther);
        for (var i = 0; i < codes.Count; i++)
        {
            var step = samePatient() ? TypeOne(main, grid, codes[i]) : ExtraStep.Skip(PatientChanged);
            if (step.Kind == ExtraStepKind.Done) continue;
            // 앞의 상병이 저장 안 된 채 표에 있으면 넘어갈 수 없다
            return i == 0 ? step : ExtraStep.Stop(DxBroken);
        }
        return ExtraStep.Done;
    }

    private ExtraStep TypeOne(IntPtr main, IntPtr grid, string code)
    {
        if (!ScreenInput.WaitModifiersUp()) return ExtraStep.Skip(KeyHeld);
        if (!ScreenInput.EditorClean(grid)) return ExtraStep.Skip(Typing);
        var column = GridColumn.Read(grid, DxCaption);
        if (column == null) return ExtraStep.Skip(NoDxGrid);
        var texts = column.Texts.Select(GridPick.DxCode).ToList();
        if (texts.Any(text => GridPick.SameCode(text, code))) return ExtraStep.Skip(DxOnScreen);
        var row = GridPick.NextEmpty(texts);
        if (row == null || !column.Select(row.Value)) return ExtraStep.Skip(NoDxRow);

        var before = Windows();
        if (!ScreenInput.HoldFocus(grid) || !column.IsSelected(row.Value)) return ExtraStep.Skip(NoDxRow);
        var typed = ScreenInput.TypeChars(code, grid, main, IsAutoComplete);
        if (typed == TypeResult.Nothing) return ExtraStep.Skip(Covered);
        if (typed == TypeResult.Broken) return ExtraStep.Stop(DxBroken);
        if (!StillOn(grid, column, row.Value)) return Traced("친 칸이 다름", DxBroken);
        if (!ScreenInput.PressEnter(grid, main, IsAutoComplete)) return ExtraStep.Stop(DxBroken);

        // 그 코드가 한 줄로 보이고 상병명칭이 채워지고 앞의 상병이 그대로면 들어간 것이다. 상병을 고르라는 창 같은 것이 뜨면(곧 사라져도) 멈춘다
        var stranger = false;
        var shown = Wait(DxRowWaitMs, () =>
        {
            stranger |= Stranger(before) != IntPtr.Zero;
            if (stranger) return true;
            if (!ScreenInput.EditorClean(grid)) return false;
            var now = GridColumn.Read(grid, DxCaption, DxNameCaption);
            return now != null && GridPick.DxTaken(column.Texts, now.Texts, now.Others, code);
        });
        if (stranger || Stranger(before) != IntPtr.Zero) return Traced("새 창", Unknown);
        return shown ? ExtraStep.Done : Traced("줄이 안 참", DxBroken);
    }

    private static ExtraStep Traced(string where, string reason)
    {
        ScreenInput.Trace = where;
        return ExtraStep.Stop(reason);
    }

    /// <summary>친 글이 고른 상병코드 칸 위에 있나. 편집 칸이 안 보이면 그 칸이 아직 골라져 있어야 한다.</summary>
    private static bool StillOn(IntPtr grid, GridColumn column, int row)
    {
        var editor = ScreenInput.EditorOf(grid);
        return editor == IntPtr.Zero ? column.IsSelected(row) : column.Place(row).HasCenterOf(ScreenInput.WindowOnScreen(editor));
    }

    // ── [저장] ─────────────────────────────────────────────

    public ExtraStep SaveChart(Func<bool> samePatient)
    {
        var main = outpatient();
        if (!Ready(main)) return ExtraStep.Stop(SaveBroken);
        var save = OnlyVisible(find(main, new[] { SaveButton })[SaveButton].Where(candidate => Under(candidate, main, ButtonPanel)));
        if (save == IntPtr.Zero || !Wait(SaveOnWaitMs, () => IsWindowEnabled(save))) return ExtraStep.Stop(SaveBroken);

        // 비트가 바쁘면 안내 창을 띄우려는 중일 수 있다: 답할 때까지 기다린 뒤 새 창이 없을 때만 누른다
        if (!Wait(SaveReadyWaitMs, () => ScreenInput.Responsive(main)) || !ScreenInput.Settle(main)) return ExtraStep.Stop(SaveBroken);
        if (!Wait(TypingFocus.AutoCompleteWaitMs, () => !Windows().Any(IsAutoComplete))) return ExtraStep.Stop(SaveBroken);
        if (!Ready(main) || Windows().Any(IsDialog)) return ExtraStep.Stop(Unknown);
        var before = Windows();
        if (!samePatient()) return ExtraStep.Stop(SaveBroken);
        if (!PostMessage(save, BmClick, IntPtr.Zero, IntPtr.Zero)) return ExtraStep.Stop(SaveBroken);

        var warned = false;
        for (var i = 0; i < MaxDialogs; i++)
        {
            var window = WaitNextWindow(main, before, samePatient);
            if (window == IntPtr.Zero) return Saved(main, warned);
            if (!Answer(window, before, ref warned)) return Broken(Unknown, warned);
            bool Gone() => !IsWindow(window) || !IsWindowVisible(window);
            if (!Wait(DialogGoneWaitMs, Gone) && (ScreenInput.Responsive(window) || !Wait(BusyDialogWaitMs, Gone))) return Broken(SaveBroken, warned);
        }
        return WaitNextWindow(main, before, samePatient) == IntPtr.Zero ? Saved(main, warned) : Broken(Unknown, warned);
    }

    /// <summary>새 창이 더 없을 때의 결과. 비트가 아직 답이 없으면 저장이 끝난 것이 아니다.</summary>
    private static ExtraStep Saved(IntPtr main, bool warned) =>
        !Wait(SaveReadyWaitMs, () => ScreenInput.Responsive(main)) ? Broken(SaveBroken, warned) : warned ? ExtraStep.DoneWith(SaveWarned) : ExtraStep.Done;

    /// <summary>멈춘 까닭. 비트 경고를 지나왔으면 그 말도 함께.</summary>
    private static ExtraStep Broken(string reason, bool warned) => ExtraStep.Stop(warned ? reason + " " + SaveWarned : reason);

    /// <summary>
    /// [저장] 뒤 뜬 창에 정해 둔 답을 한다: 처방전 창은 [닫기], DUR 점검 에러 창은 [저장], 묻는 창은 Core SaveDialogRules가 고른 단추.
    /// 단추를 모르는 창이면 누르지 않고 false. 창이 아직 만들어지는 중이라 답이 없으면 더 기다린다.
    /// </summary>
    private bool Answer(IntPtr window, HashSet<IntPtr> before, ref bool warned)
    {
        var asked = false;
        var pressed = Wait(DialogReadyWaitMs, () => Press(window, before, out asked)) ||
            (!ScreenInput.Responsive(window) && Wait(BusyDialogWaitMs, () => Press(window, before, out asked)));
        warned |= pressed && asked;
        return pressed;
    }

    private bool Press(IntPtr window, HashSet<IntPtr> before, out bool asked)
    {
        var form = FormButtonOf(window, out asked);
        if (form != IntPtr.Zero) return PostMessage(form, BmClick, IntPtr.Zero, IntPtr.Zero);
        var button = DialogButtonOf(window, out var count, out asked);
        if (button == IntPtr.Zero) return false;
        // 다른 새 창(경고일 수 있다)이 함께 떠 있으면 사람이 나중에 보게 알린다
        asked |= Windows().Any(other => other != window && !before.Contains(other) && OnScreen(other) && !IsAutoComplete(other));
        // 창에 '그 단추가 눌렸다'를 보낸다: 단추에 직접 보내면 창이 아직 앞에 안 왔을 때 안 눌릴 수 있다. 단추 글과 번호가 짝이 맞을 때만
        var id = GetDlgCtrlID(button);
        return SaveDialogRules.IsPair(ScreenInput.TextOf(button), id, count) && PostMessage(window, WmCommand, new IntPtr(id), button);
    }

    /// <summary>원외처방전 창의 [닫기]나 DUR 점검 에러 창의 [저장]. 그 창이 아니면 Zero. DUR는 약 점검을 못 한 것이라 사람이 보게 알린다.</summary>
    private IntPtr FormButtonOf(IntPtr window, out bool warned)
    {
        warned = false;
        if (!ScreenInput.IsForms(window)) return IntPtr.Zero;
        var name = nameOf(window);
        var title = ScreenInput.TextOf(window);
        var dur = SaveDialogRules.IsDurError(name, title);
        if (!dur && !SaveDialogRules.IsSlip(name, title)) return IntPtr.Zero;
        warned = dur;
        return OnlyVisible(ScreenInput.ChildrenOf(window).Where(child => IsWindowEnabled(child) &&
            (dur ? SaveDialogRules.IsDurSave(nameOf(child), ScreenInput.TextOf(child)) : SaveDialogRules.IsSlipClose(nameOf(child), ScreenInput.TextOf(child)))));
    }

    /// <summary>묻는 창이면 누를 단추, 아니면 Zero(판단은 Core SaveDialogRules).</summary>
    private static IntPtr DialogButtonOf(IntPtr dialog, out int count, out bool warned)
    {
        warned = false;
        count = 0;
        if (!IsDialog(dialog)) return IntPtr.Zero;
        var texts = new List<string>();
        var buttons = new List<IntPtr>();
        var others = false;
        foreach (var child in ScreenInput.ChildrenOf(dialog))
        {
            var kind = ScreenInput.ClassOf(child);
            if (string.Equals(kind, "Static", StringComparison.OrdinalIgnoreCase))
            {
                // 글을 못 읽었으면 무엇을 묻는지 모른다: 누르지 않고 다시 읽는다
                if (ScreenInput.TextOf(child) is not { } text) return IntPtr.Zero;
                texts.Add(text);
            }
            else if (!IsWindowVisible(child)) continue;
            else if (string.Equals(kind, "Button", StringComparison.OrdinalIgnoreCase)) buttons.Add(child);
            else others = true;
        }
        count = buttons.Count;
        var picked = SaveDialogRules.Button(texts, buttons.Select(button => ScreenInput.TextOf(button) ?? "").ToList());
        warned = picked != null && (others || SaveDialogRules.IsWarning(texts));
        return picked == null ? IntPtr.Zero : buttons[picked.Value];
    }

    /// <summary>
    /// [저장]이나 창 하나에 답한 뒤 다음 창. 수납대기 창 뒤 10초쯤 비트가 바쁘다가 처방전 창이 뜬다(2026-12-22 실제 비트): 바쁘면 더 기다리고,
    /// 비트가 차트를 비웠으면(다 끝남) 조금만 더 보고 끝낸다. 없으면 Zero.
    /// </summary>
    private IntPtr WaitNextWindow(IntPtr main, HashSet<IntPtr> before, Func<bool> samePatient)
    {
        var clock = Stopwatch.StartNew();
        long? emptySince = null;
        for (;;)
        {
            var window = Stranger(before);
            if (window != IntPtr.Zero) return window;
            var waited = clock.ElapsedMilliseconds;
            var answers = ScreenInput.Responsive(main);
            if (waited >= NextDialogWaitMs && (waited >= BusyDialogWaitMs || answers)) return IntPtr.Zero;
            if (!answers || !Ready(main) || samePatient()) emptySince = null;
            else if (emptySince == null) emptySince = waited;
            else if (waited - emptySince.Value >= ChartEmptyMs) return IntPtr.Zero;
            Thread.Sleep(NextPollMs);
        }
    }

    // ── 비트 창들 ──────────────────────────────────────────

    /// <summary>외래진료실이 보이고, 다른 창이 막고 있지 않고, 등록한 비트의 창인가.</summary>
    private bool Ready(IntPtr main) => main != IntPtr.Zero && IsWindowVisible(main) && !IsIconic(main) && IsWindowEnabled(main) && target.OwnsControls(main);

    /// <summary>등록한 비트 프로세스의 보이는 최상위 창. 풍선 도움말 · 입력기는 뺀다.</summary>
    private HashSet<IntPtr> Windows()
    {
        var pids = target.ProcessIds();
        var found = new HashSet<IntPtr>();
        if (pids.Count == 0) return found;
        EnumWindows((window, _) =>
        {
            if (GetWindowThreadProcessId(window, out var pid) != 0 && pids.Contains(pid) && IsWindowVisible(window) && Array.IndexOf(NotWindows, ScreenInput.ClassOf(window)) < 0) found.Add(window);
            return true;
        }, IntPtr.Zero);
        return found;
    }

    /// <summary>그 뒤 새로 뜬, 화면 안에 보이는 창(자동 완성 목록 빼고). 없으면 Zero.</summary>
    private IntPtr Stranger(HashSet<IntPtr> before) =>
        Windows().FirstOrDefault(window => !before.Contains(window) && OnScreen(window) && !IsAutoComplete(window));

    private IntPtr WaitStranger(HashSet<IntPtr> before, int waitMs)
    {
        var found = IntPtr.Zero;
        Wait(waitMs, () => (found = Stranger(before)) != IntPtr.Zero);
        return found;
    }

    /// <summary>비트가 화면 밖에 숨겨 두는 도움 창은 사람이 볼 수 없다.</summary>
    private static bool OnScreen(IntPtr window) => MonitorFromWindow(window, 0) != IntPtr.Zero;

    private static bool HasCaption(IntPtr window) => (GetWindowLong(window, GwlStyle) & WsCaption) == WsCaption;

    private static bool IsDialog(IntPtr window) => string.Equals(ScreenInput.ClassOf(window), DialogClass, StringComparison.Ordinal);

    private bool IsAutoComplete(IntPtr window)
    {
        if (window == IntPtr.Zero || !IsWindow(window)) return false;
        if (window == knownAutoComplete) return true;
        if (GetWindowThreadProcessId(window, out var pid) == 0 || !target.ProcessIds().Contains(pid) || !ScreenInput.IsForms(window)) return false;
        if ((nameOf(window) ?? "").IndexOf(AutoCompleteMark, StringComparison.OrdinalIgnoreCase) < 0) return false;
        knownAutoComplete = window;
        return true;
    }

    /// <summary>보이는 칸이 정확히 하나일 때만 그 칸.</summary>
    private static IntPtr OnlyVisible(IEnumerable<nint> candidates)
    {
        var visible = candidates.Where(candidate => IsWindowVisible(candidate)).ToList();
        return visible.Count == 1 ? visible[0] : IntPtr.Zero;
    }

    private bool Under(IntPtr window, IntPtr main, string ancestor)
    {
        for (var parent = GetParent(window); parent != IntPtr.Zero && parent != main; parent = GetParent(parent))
        {
            if (string.Equals(nameOf(parent), ancestor, StringComparison.Ordinal)) return true;
        }
        return false;
    }

    private static string Squash(string? text) => string.Concat((text ?? "").Where(c => !char.IsWhiteSpace(c)));

    private static bool Wait(int waitMs, Func<bool> done)
    {
        var clock = Stopwatch.StartNew();
        for (;;)
        {
            if (done()) return true;
            if (clock.ElapsedMilliseconds >= waitMs) return false;
            Thread.Sleep(PollMs);
        }
    }

    // ── Win32 ──────────────────────────────────────────────

    [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
    private static extern int GetWindowLong(IntPtr window, int index);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumProc callback, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);

    [DllImport("user32.dll")]
    private static extern bool IsWindow(IntPtr window);

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr window);

    [DllImport("user32.dll")]
    private static extern bool IsWindowEnabled(IntPtr window);

    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr window);

    [DllImport("user32.dll")]
    private static extern IntPtr GetParent(IntPtr window);

    [DllImport("user32.dll")]
    private static extern IntPtr GetAncestor(IntPtr window, uint flags);

    [DllImport("user32.dll")]
    private static extern int GetDlgCtrlID(IntPtr window);

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromWindow(IntPtr window, uint flags);

    [DllImport("user32.dll", EntryPoint = "PostMessageW")]
    private static extern bool PostMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll", EntryPoint = "SendMessageTimeoutW")]
    private static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr wParam, IntPtr lParam, uint flags, uint timeout, out IntPtr result);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "SendMessageTimeoutW")]
    private static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr wParam, StringBuilder lParam, uint flags, uint timeout, out IntPtr result);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "SendMessageTimeoutW")]
    private static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr wParam, string lParam, uint flags, uint timeout, out IntPtr result);
}
