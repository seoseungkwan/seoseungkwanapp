namespace Precheck.Windows.Tests.Input;

/// <summary>
/// 가짜 비트의 처방 표 · 상병 표 · 우클릭 메뉴 · 특정내역 창 · [저장] 뒤 묻는 창(dx-input 시험용). FakeBit의 mode가 'extras'로 시작할 때만 붙는다.
/// 표는 진짜(C1 FlexGrid)처럼 접근성으로 줄 · 칸을 내주고, 상병 첫 글자 뒤 자동 완성 창이 0.3초 초점을 가져갔다 돌려준다.
/// 한 일은 record.extras 파일에 한 줄씩 적는다. mode 뒤 낱말: no-item(메뉴에 특정내역 없음) · other-code(다른 처방의 창) · old-note(글이 이미 있음) ·
/// covered(처방 표를 다른 창이 가림) · off-left(메뉴가 화면 왼쪽 밖으로 나감) · slow-menu(메뉴가 늦게 닫힘) · dur(저장 뒤 모르는 창) · other-kind(구분이 다른 것으로 열림) · add-asks([추가] 뒤 모르는 창) · no-name(상병명칭이 안 채워짐) · steal(치는 사이 초점을 메모 칸이 가져감).
/// new-bit(2026-12-23 비트 새 판의 특정내역 창) · not-loaded(새 판: 있던 글이 안 올라온 채 열림) · row-elsewhere(새 판: 올라온 글과 고른 줄이 다름) · odd-label(새 판: 단추 글이 추가 · 수정이 아님) · list-pops(목록을 누르는 사이 모르는 창이 옆에 뜸) · kind-pops(구분을 고를 때 뜸) · mixed(전 판과 새 판의 칸이 섞임).
/// </summary>
internal static class FakeChart
{
    // C# 5(.NET Framework csc). FakeBit의 Code와 함께 컴파일한다
    public const string Code = @"
using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

static class FakeChartLog
{
    public static string Path;
    public static void Write(string line) { File.AppendAllText(Path, line + ""\r\n"", new UTF8Encoding(false)); }
}

static class FakeChartParts
{
    public static bool Has(string mode, string word) { return Array.IndexOf(mode.Split('+'), word) >= 0; }

    public static void Add(Form main, string mode, string record, string[] words, Control memo)
    {
        FakeChartLog.Path = record + "".extras"";
        FakeChartLog.Write(""ready"");
        main.Height = 660;
        // 진짜 비트는 본창에 Esc가 들어오면 '취소 하시겠습니까?'를 띄운다(2026-12-22)
        main.KeyPreview = true;
        main.KeyDown += delegate(object sender, KeyEventArgs e) { if (e.KeyCode == Keys.Escape) FakeChartLog.Write(""esc""); };
        var dockable = new Panel { Name = ""BitByungList"", Left = 10, Top = 240, Width = 380, Height = 130 };
        var inner = new Panel { Name = ""Panel1"", Dock = DockStyle.Fill };
        var dx = new FakeGrid(""cfgMain"", new[] { ""M"", words[0], words[1] }, mode) { Dock = DockStyle.Fill, Memo = memo };
        dx.Cells[0, 1] = ""S335"";
        dx.Cells[1, 1] = ""M54.5"";
        dx.Cells[0, 2] = ""name"";
        dx.Cells[1, 2] = ""name"";
        inner.Controls.Add(dx);
        dockable.Controls.Add(inner);

        // 이름이 같은 다른 표(비트의 달력 · 바이탈 표)
        var other = new Panel { Name = ""BitOcmCalender1"", Left = 400, Top = 240, Width = 200, Height = 130 };
        other.Controls.Add(new FakeGrid(""cfgMain"", new[] { ""M"", ""x"", ""y"" }, mode) { Dock = DockStyle.Fill });

        var orders = new Panel { Name = ""pnlOrder"", Left = 10, Top = 380, Width = 380, Height = 170 };
        var order = new FakeGrid(""cfgOrder"", new[] { """", words[2], words[3] }, mode) { Dock = DockStyle.Fill };
        order.Cells[0, 1] = ""AA154"";
        order.Cells[1, 1] = ""EB422"";
        order.Cells[2, 1] = ""MM010"";
        order.Menu2 = Menu(main, mode, words, order);
        orders.Controls.Add(order);

        var buttons = new Panel { Name = ""pnlButton"", Left = 10, Top = 560, Width = 380, Height = 40 };
        var save = new Button { Name = ""btnSave"", Text = ""save"", Left = 0, Top = 0, Width = 90, Height = 30, Enabled = false };
        dx.Changed = delegate { save.Enabled = true; };
        save.Click += delegate
        {
            FakeChartLog.Write(""save"");
            var later = new Timer { Interval = 700 };
            later.Tick += delegate
            {
                later.Stop();
                if (Has(mode, ""dur"")) { Ask(main, words[9], words); return; }
                if (Has(mode, ""ok-box""))
                {
                    var relabel = new Timer { Interval = 40 };
                    relabel.Tick += delegate { OkLabel(words[23]); };
                    relabel.Start();
                    var told = MessageBox.Show(main, words[22], ""DUR"", MessageBoxButtons.OK);
                    relabel.Stop();
                    FakeChartLog.Write(""told "" + told);
                    Ask(main, words[16], words);
                    return;
                }
                if (Has(mode, ""dur-error""))
                {
                    var error = new Form { Name = ""fErrorMessage"", Text = words[20], Width = 420, Height = 200, StartPosition = FormStartPosition.Manual, Left = 160, Top = 100 };
                    var help = new Button { Name = ""btnHelp"", Text = ""help"", Left = 10, Top = 10, Width = 75 };
                    var quit = new Button { Name = ""btnCancel"", Text = ""cancel"", Left = 95, Top = 10, Width = 75 };
                    var keep = new Button { Name = ""btnOK"", Text = words[21], Left = 180, Top = 10, Width = 75 };
                    help.Click += delegate { FakeChartLog.Write(""dur help""); };
                    quit.Click += delegate { FakeChartLog.Write(""dur cancel""); error.Close(); };
                    keep.Click += delegate { FakeChartLog.Write(""dur save""); error.Close(); };
                    error.Controls.AddRange(new Control[] { help, quit, keep });
                    error.ShowDialog(main);
                    Ask(main, words[8], words);
                    return;
                }
                if (Has(mode, ""odd-window""))
                {
                    var odd = new Form { Name = ""fOdd"", Text = ""odd"", Width = 300, Height = 160 };
                    var go = new Button { Name = ""btnGo"", Text = ""go"", Left = 10, Top = 10 };
                    go.Click += delegate { FakeChartLog.Write(""odd go""); };
                    odd.Controls.Add(go);
                    odd.ShowDialog(main);
                    return;
                }
                if (Has(mode, ""slip""))
                {
                    Ask(main, words[16], words);
                    Ask(main, words[17], words);
                    Ask(main, words[7], words);
                    var slow = new Timer { Interval = 8000 };
                    slow.Tick += delegate
                    {
                        slow.Stop();
                        ShowSlip(main, words);
                        Ask(main, words[8], words);
                        FakeChartLog.Write(""cleared"");
                    };
                    slow.Start();
                    return;
                }
                Ask(main, words[7], words);
                Ask(main, words[8], words);
            };
            later.Start();
        };
        buttons.Controls.Add(save);
        main.Controls.AddRange(new Control[] { dockable, other, orders, buttons });

        if (Has(mode, ""covered""))
        {
            main.Shown += delegate
            {
                new Form { Text = ""cover"", TopMost = true, ShowInTaskbar = false, StartPosition = FormStartPosition.Manual, Left = main.Left, Top = main.Top + 380, Width = 480, Height = 230 }.Show();
            };
        }
    }

    // 원외처방전 창: [닫기] 말고 다른 단추를 누르면 그 이름이 적힌다
    static void ShowSlip(Form main, string[] words)
    {
        var form = new Form { Name = ""fOOutSlip"", Text = words[18], Width = 420, Height = 300, StartPosition = FormStartPosition.Manual, Left = 160, Top = 100 };
        var print = new Button { Name = ""btnPrint"", Text = ""print"", Left = 10, Top = 10, Width = 75 };
        var cancel = new Button { Name = ""btnCancel"", Text = ""cancel"", Left = 95, Top = 10, Width = 75 };
        var close = new Button { Name = ""btnClose"", Text = words[19], Left = 180, Top = 10, Width = 75 };
        print.Click += delegate { FakeChartLog.Write(""slip print""); };
        cancel.Click += delegate { FakeChartLog.Write(""slip cancel""); form.Close(); };
        close.Click += delegate { FakeChartLog.Write(""slip close""); form.Close(); };
        form.Controls.AddRange(new Control[] { print, cancel, close });
        form.ShowDialog(main);
    }

    static void Ask(Form main, string text, string[] words)
    {
        var relabel = new Timer { Interval = 40 };
        relabel.Tick += delegate { Labels(words[10], words[11]); };
        relabel.Start();
        var answer = MessageBox.Show(main, text, words[12], MessageBoxButtons.YesNo);
        relabel.Stop();
        FakeChartLog.Write(""answer "" + answer);
    }

    static ContextMenuStrip Menu(Form main, string mode, string[] words, FakeGrid order)
    {
        var menu = new ContextMenuStrip { ShowImageMargin = true };
        menu.Items.Add(words[4]);
        menu.Items.Add(new ToolStripMenuItem(""DrugInfo"", null, new ToolStripItem[] { new ToolStripMenuItem(""more"") }));
        if (!Has(mode, ""no-item"")) menu.Items.Add(words[5], null, delegate { ShowNote(main, mode, words, order); });
        menu.Items.Add(words[6]);
        // WinForms는 메뉴를 화면 안에 붙잡아 둔다: 뜬 뒤 윈도우 함수로 옮기고 정말 나갔는지 적는다
        if (Has(mode, ""off-left"")) menu.Opened += delegate
        {
            menu.BeginInvoke((MethodInvoker)delegate
            {
                RECT at;
                GetWindowRect(menu.Handle, out at);
                SetWindowPos(menu.Handle, IntPtr.Zero, -(at.Right - at.Left) * 3 / 4, at.Top, 0, 0, 0x0001 | 0x0004 | 0x0010);
                GetWindowRect(menu.Handle, out at);
                FakeChartLog.Write(""left "" + at.Left);
            });
        };
        if (Has(mode, ""slow-menu"")) menu.Closing += delegate { System.Threading.Thread.Sleep(900); };
        foreach (ToolStripItem item in menu.Items) { var text = item.Text; item.Click += delegate { FakeChartLog.Write(""menu "" + Array.IndexOf(words, text)); }; }
        return menu;
    }

    static void ShowNote(Form main, string mode, string[] words, FakeGrid order)
    {
        if (Has(mode, ""new-bit"")) { ShowNewNote(main, mode, words, order); return; }
        var code = Has(mode, ""other-code"") ? ""MM010"" : order.Cells[order.Row, 1];
        var form = new Form { Name = ""fLPrtInf"", Text = words[13], Width = 620, Height = 480, StartPosition = FormStartPosition.Manual, Left = 120, Top = 80 };
        var kind = new ComboBox { Name = ""cbxRefCod"", DropDownStyle = ComboBoxStyle.DropDownList, Left = 10, Top = 10, Width = 280 };
        kind.Items.Add(""[JT001]x"");
        kind.Items.Add(words[15]);
        kind.SelectedIndex = Has(mode, ""other-kind"") ? 0 : 1;
        kind.SelectedIndexChanged += delegate { FakeChartLog.Write(""kind "" + kind.SelectedIndex); };
        var tabs = new TabControl { Name = ""TabControl"", Left = 300, Top = 10, Width = 290, Height = 250 };
        var visit = new TabPage { Name = ""tabpPrt"", Text = ""visit"" };
        visit.Controls.Add(new TextBox { Name = ""txtPrtCmt"", Multiline = true, Dock = DockStyle.Fill });
        var line = new TabPage { Name = ""tabpLin"", Text = words[14] + ""("" + code + "")"" };
        var box = new TextBox { Name = ""txtLinCmt"", Multiline = true, Dock = DockStyle.Fill, Text = Has(mode, ""old-note"") ? ""old"" : """" };
        line.Controls.Add(box);
        tabs.TabPages.Add(visit);
        tabs.TabPages.Add(line);
        tabs.SelectedTab = line;
        var add = new Button { Name = ""btnAdd"", Text = ""add"", Left = 10, Top = 280, Width = 75 };
        var remove = new Button { Name = ""btnDelete"", Text = ""delete"", Left = 95, Top = 280, Width = 75 };
        var close = new Button { Name = ""btnClose"", Text = ""close"", Left = 400, Top = 280, Width = 75 };
        var modify = new Button { Name = ""btnModify"", Text = ""modify"", Left = 180, Top = 280, Width = 75 };
        // 아래 목록(2026-12-22 실제 비트): 그날 특정내역이 처방 구분 없이 다 있고, 이 처방에 글이 있으면 열 때 글 칸에 올라와 있다. 줄을 누르면 그 글이 올라온다
        var list = new FakeGrid(""ctgPrtInf"", new[] { """", words[24], words[2] }, mode) { Left = 10, Top = 320, Width = 560, Height = 110 };
        if (Has(mode, ""listed""))
        {
            box.Text = ""old"";
            list.Cells[0, 1] = ""old""; list.Cells[0, 2] = ""MM010"";
            list.Cells[1, 1] = ""old""; list.Cells[1, 2] = code;
            if (Has(mode, ""twice"")) { list.Cells[2, 1] = ""old""; list.Cells[2, 2] = code; }
        }
        list.MouseUp += delegate(object sender, MouseEventArgs e)
        {
            var at = (e.Y - FakeGrid.Head) / FakeGrid.High;
            FakeChartLog.Write(""list "" + at);
            if (Has(mode, ""no-pick"")) return;
            list.Pick(at, 1);
            box.Text = list.Cells[at, 1] ?? """";
            if (Has(mode, ""list-pops"")) Pop(form);
        };
        modify.Click += delegate { FakeChartLog.Write(""modify "" + list.Row + "" "" + box.Text.Replace(""\r\n"", ""|"")); };
        add.Click += delegate { if (Has(mode, ""add-asks"")) { FakeChartLog.Write(""asked""); MessageBox.Show(form, ""?"", ""?""); return; } FakeChartLog.Write(""note "" + code + "" "" + box.Text.Replace(""\r\n"", ""|"")); box.Text = """"; };
        remove.Click += delegate { FakeChartLog.Write(""delete""); };
        close.Click += delegate { FakeChartLog.Write(""close""); form.Close(); };
        form.Controls.AddRange(new Control[] { kind, tabs, add, modify, remove, close, list });
        form.Shown += delegate { box.Focus(); };
        form.ShowDialog(main);
    }

    // 막지 않고 옆에 뜨는 모르는 창
    static void Pop(Form owner)
    {
        FakeChartLog.Write(""popped"");
        new Form { Name = ""fNotice"", Text = ""?"", Width = 200, Height = 150, StartPosition = FormStartPosition.Manual, Left = 790, Top = 60 }.Show(owner);
    }

    // 2026-12-24 비트 새 판의 특정내역 창: 구분은 목록(머리글 줄이 섞임)과 읽기 칸, 단추 하나의 글이 추가 · 수정으로 바뀌고, 아래 목록은 두 번 눌러야 올라온다
    static void ShowNewNote(Form main, string mode, string[] words, FakeGrid order)
    {
        var code = Has(mode, ""other-code"") ? ""MM010"" : order.Cells[order.Row, 1];
        var form = new Form { Name = ""fLPrtInf"", Text = words[13], Width = 640, Height = 500, StartPosition = FormStartPosition.Manual, Left = 120, Top = 60 };
        var codes = new Panel { Name = ""pnlCodeCard"", Left = 5, Top = 5, Width = 280, Height = 260 };
        var kinds = new ListBox { Name = ""lstRefCod"", Dock = DockStyle.Fill, DrawMode = DrawMode.OwnerDrawFixed, ItemHeight = 21 };
        kinds.Items.AddRange(new object[] { ""#HDR"", words[15] + ""\t1\tJX999"", ""#SEP"", ""[JB002]x\t1\tJB002"" });
        codes.Controls.Add(kinds);
        var card = new Panel { Name = ""pnlInputCard"", Left = 290, Top = 5, Width = 330, Height = 260 };
        var help = new TextBox { Name = ""txtHelp"", ReadOnly = true, Left = 5, Top = 5, Width = 300 };
        var state = new Label { Name = ""lblEditMode"", Left = 5, Top = 30, Width = 300, Height = 18 };
        var tabs = new TabControl { Name = ""TabControl"", Left = 5, Top = 50, Width = 315, Height = 200 };
        var visit = new TabPage { Name = ""tabpPrt"", Text = ""visit"" };
        visit.Controls.Add(new TextBox { Name = ""txtPrtCmt"", Multiline = true, Dock = DockStyle.Fill });
        var line = new TabPage { Name = ""tabpLin"", Text = words[14] + ""("" + code + "")"" };
        var box = new TextBox { Name = ""txtLinCmt"", Multiline = true, Dock = DockStyle.Fill };
        line.Controls.Add(box);
        tabs.TabPages.Add(visit);
        tabs.TabPages.Add(line);
        tabs.SelectedTab = line;
        card.Controls.AddRange(new Control[] { help, state, tabs });
        var clear = new Button { Name = ""btnClear"", Text = ""clear"", Left = 95, Top = 270, Width = 80 };
        var remove = new Button { Name = ""btnDelCur"", Text = ""delete"", Left = 330, Top = 270, Width = 80 };
        var add = new Button { Name = ""btnAdd"", Left = 415, Top = 270, Width = 100 };
        var close = new Button { Name = ""btnClose"", Text = ""close"", Left = 520, Top = 270, Width = 100 };
        var list = new FakeGrid(""ctgPrtInf"", new[] { """", words[24], words[2] }, mode) { Left = 5, Top = 320, Width = 600, Height = 120 };
        var editing = -1;
        MethodInvoker show = delegate { add.Text = Has(mode, ""odd-label"") ? ""?"" : editing >= 0 ? words[26] : words[25]; state.Text = editing >= 0 ? ""edit"" : ""new""; };
        Action<int> load = delegate(int at)
        {
            if (string.IsNullOrEmpty(list.Cells[at, 2])) return;
            editing = at;
            box.Text = list.Cells[at, 1];
            line.Text = words[14] + ""("" + list.Cells[at, 2] + "")"";
            show();
        };
        kinds.SelectedIndex = Has(mode, ""other-kind"") ? 3 : 1;
        help.Text = kinds.SelectedIndex == 1 ? ""JX999  "" + words[27] : ""JB002  x"";
        kinds.SelectedIndexChanged += delegate { FakeChartLog.Write(""kind "" + kinds.SelectedIndex); if (Has(mode, ""kind-pops"")) Pop(form); help.Text = kinds.SelectedIndex == 1 ? ""JX999  "" + words[27] : ""JB002  x""; };
        if (Has(mode, ""old-note"")) box.Text = ""old"";
        if (Has(mode, ""listed""))
        {
            list.Cells[0, 1] = ""old""; list.Cells[0, 2] = ""MM010"";
            list.Cells[1, 1] = ""old""; list.Cells[1, 2] = code;
            if (Has(mode, ""twice"")) { list.Cells[2, 1] = ""old""; list.Cells[2, 2] = code; }
            // 진짜는 이 처방의 글이 열릴 때 이미 올라와 있다. not-loaded는 안 올라온 때
            if (!Has(mode, ""not-loaded"")) { load(1); list.Pick(Has(mode, ""row-elsewhere"") ? 0 : 1, 1); }
        }
        show();
        list.MouseClick += delegate(object sender, MouseEventArgs e) { var at = (e.Y - FakeGrid.Head) / FakeGrid.High; FakeChartLog.Write(""list "" + at); if (!Has(mode, ""no-pick"")) list.Pick(at, 1); };
        list.MouseDoubleClick += delegate(object sender, MouseEventArgs e) { var at = (e.Y - FakeGrid.Head) / FakeGrid.High; FakeChartLog.Write(""open "" + at); if (!Has(mode, ""no-pick"")) load(at); if (Has(mode, ""list-pops"")) Pop(form); };
        add.Click += delegate
        {
            if (Has(mode, ""add-asks"")) { FakeChartLog.Write(""asked""); MessageBox.Show(form, ""?"", ""?""); return; }
            var text = box.Text.Replace(""\r\n"", ""|"");
            if (editing >= 0) { FakeChartLog.Write(""modify "" + editing + "" "" + text); list.Cells[editing, 1] = box.Text; return; }
            FakeChartLog.Write(""note "" + code + "" "" + text);
            list.Cells[5, 1] = box.Text; list.Cells[5, 2] = code;
            box.Text = """";
        };
        clear.Click += delegate { FakeChartLog.Write(""clear""); };
        remove.Click += delegate { FakeChartLog.Write(""delete""); };
        close.Click += delegate { FakeChartLog.Write(""close""); form.Close(); };
        form.Controls.AddRange(new Control[] { codes, card, clear, remove, add, close, list });
        if (Has(mode, ""mixed"")) form.Controls.Add(new Button { Name = ""btnModify"", Text = ""modify"", Left = 180, Top = 270, Width = 80 });
        form.Shown += delegate { box.Focus(); };
        form.ShowDialog(main);
    }

    [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
    [DllImport(""user32.dll"")] static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
    [DllImport(""user32.dll"")] static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int width, int height, uint flags);

    delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);
    [DllImport(""kernel32.dll"")] static extern uint GetCurrentThreadId();
    [DllImport(""user32.dll"")] static extern bool EnumThreadWindows(uint thread, EnumProc callback, IntPtr lParam);
    [DllImport(""user32.dll"")] static extern IntPtr GetDlgItem(IntPtr dialog, int id);
    [DllImport(""user32.dll"", CharSet = CharSet.Unicode, EntryPoint = ""SetWindowTextW"")] static extern bool SetWindowText(IntPtr hwnd, string text);

    [DllImport(""user32.dll"", CharSet = CharSet.Unicode, EntryPoint = ""GetClassNameW"")] static extern int GetClassName(IntPtr hwnd, System.Text.StringBuilder text, int max);

    // [확인]만 있는 윈도우 안내 창: 단추 번호는 윈도우가 정한 그대로 두고 글만 바꾼다
    static void OkLabel(string ok)
    {
        EnumThreadWindows(GetCurrentThreadId(), delegate(IntPtr hwnd, IntPtr unused)
        {
            var kind = new System.Text.StringBuilder(32);
            GetClassName(hwnd, kind, kind.Capacity);
            if (kind.ToString() != ""#32770"" || GetDlgItem(hwnd, 6) != IntPtr.Zero) return true;
            var only = GetDlgItem(hwnd, 2);
            if (only == IntPtr.Zero) only = GetDlgItem(hwnd, 1);
            if (only != IntPtr.Zero) SetWindowText(only, ok);
            return true;
        }, IntPtr.Zero);
    }

    // 윈도우 언어와 상관없이 한국어 단추 글로(6 = 예, 7 = 아니요)
    static void Labels(string yes, string no)
    {
        EnumThreadWindows(GetCurrentThreadId(), delegate(IntPtr hwnd, IntPtr unused)
        {
            var y = GetDlgItem(hwnd, 6);
            var n = GetDlgItem(hwnd, 7);
            if (y != IntPtr.Zero && n != IntPtr.Zero) { SetWindowText(y, yes); SetWindowText(n, no); }
            return true;
        }, IntPtr.Zero);
    }
}

class FakeAutoComplete : Form
{
    public FakeAutoComplete()
    {
        Name = ""fAutoComplete""; FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual; Size = new Size(160, 60);
    }
}

class FakeGrid : Control
{
    public const int Head = 20, High = 20, Count = 40;
    public readonly string[] Caps;
    public readonly int[] Wide = { 20, 90, 200 };
    public readonly string[,] Cells = new string[Count, 3];
    public readonly TextBox Editor = new TextBox { Visible = false, BorderStyle = BorderStyle.FixedSingle };
    public ContextMenuStrip Menu2;
    public Control Memo;
    public MethodInvoker Changed;
    public int Row, Col = 1;
    readonly string mode;
    readonly FakeAutoComplete popup = new FakeAutoComplete();

    public FakeGrid(string name, string[] caps, string mode)
    {
        Name = name; Caps = caps; this.mode = mode; TabStop = true;
        SetStyle(ControlStyles.Selectable | ControlStyles.UserPaint, true);
        Editor.KeyDown += delegate(object sender, KeyEventArgs e)
        {
            if (e.KeyCode != Keys.Enter) return;
            e.SuppressKeyPress = true;
            popup.Hide();
            FakeChartLog.Write(""dx "" + Row + "" "" + Editor.Text);
            Cells[Row, Col] = Editor.Text;
            if (Array.IndexOf(mode.Split('+'), ""no-name"") < 0) Cells[Row, 2] = ""name"";
            Editor.Visible = false;
            Editor.Text = """";
            Row++;
            Focus();
            Invalidate();
            if (Changed != null) Changed();
        };
        // 자동 완성 창이 먹은 글자(2026-12-22 Actions 60번에 한 번): 둘째 글자를 정해 둔 횟수만큼 버린다
        var eat = Array.IndexOf(mode.Split('+'), ""eat-one"") >= 0 ? 1 : Array.IndexOf(mode.Split('+'), ""eat-all"") >= 0 ? 99 : 0;
        Editor.KeyPress += delegate(object sender, KeyPressEventArgs e)
        {
            if (eat == 0 || e.KeyChar < ' ' || Editor.Text.Length != 1) return;
            eat--;
            e.Handled = true;
        };
        Controls.Add(Editor);
    }

    public int LeftOf(int c) { var x = 0; for (var i = 0; i < c; i++) x += Wide[i]; return x; }
    public Rectangle Cell(int r, int c) { return new Rectangle(LeftOf(c), Head + r * High, Wide[c], High); }
    public void Pick(int r, int c) { Row = r; Col = c; Invalidate(); }
    protected override bool IsInputKey(Keys k) { return true; }

    protected override void OnKeyPress(KeyPressEventArgs e)
    {
        if (e.KeyChar < ' ') return;
        var rect = Cell(Row, Col);
        Editor.Bounds = new Rectangle(rect.Left + 1, rect.Top + 1, rect.Width - 1, rect.Height - 1);
        Editor.Text = e.KeyChar.ToString();
        Editor.Visible = true;
        Editor.Focus();
        Editor.SelectionStart = 1;
        e.Handled = true;
        var main = FindForm();
        popup.Location = PointToScreen(new Point(rect.Left, rect.Bottom));
        if (!popup.Visible) popup.Show(main);
        popup.Activate();
        var back = new Timer { Interval = 300 };
        back.Tick += delegate
        {
            back.Stop();
            main.Activate();
            if (Array.IndexOf(mode.Split('+'), ""steal"") >= 0 && Memo != null) Memo.Focus();
            else Editor.Focus();
        };
        back.Start();
    }

    protected override void OnMouseUp(MouseEventArgs e)
    {
        Focus();
        if (e.Button == MouseButtons.Right && Menu2 != null) Menu2.Show(this, e.Location);
        base.OnMouseUp(e);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        e.Graphics.Clear(Color.White);
        for (var c = 0; c < 3; c++) e.Graphics.DrawString(Caps[c], Font, Brushes.Black, LeftOf(c), 2);
        for (var r = 0; r < Count; r++)
            for (var c = 0; c < 3; c++)
                if (Cells[r, c] != null) e.Graphics.DrawString(Cells[r, c], Font, r == Row ? Brushes.Red : Brushes.Black, Cell(r, c).Location);
    }

    protected override AccessibleObject CreateAccessibilityInstance() { return new FakeGridAcc(this); }
}

class FakeGridAcc : Control.ControlAccessibleObject
{
    readonly FakeGrid grid;
    public FakeGridAcc(FakeGrid g) : base(g) { grid = g; }
    public override AccessibleRole Role { get { return AccessibleRole.Table; } }
    public override int GetChildCount() { return 3 + 1 + FakeGrid.Count; }
    public override AccessibleObject GetChild(int i) { return i < 3 ? (AccessibleObject)new FakeColumnAcc(this) : new FakeRowAcc(grid, i - 3, this); }
}

class FakeColumnAcc : AccessibleObject
{
    readonly AccessibleObject parent;
    public FakeColumnAcc(AccessibleObject p) { parent = p; }
    public override AccessibleRole Role { get { return AccessibleRole.Column; } }
    public override AccessibleObject Parent { get { return parent; } }
}

class FakeRowAcc : AccessibleObject
{
    readonly FakeGrid grid; readonly int row; readonly AccessibleObject parent;
    public FakeRowAcc(FakeGrid g, int r, AccessibleObject p) { grid = g; row = r; parent = p; }
    public override AccessibleRole Role { get { return AccessibleRole.Row; } }
    public override AccessibleObject Parent { get { return parent; } }
    public override int GetChildCount() { return 3; }
    public override AccessibleObject GetChild(int i) { return new FakeCellAcc(grid, row, i, this); }
}

class FakeCellAcc : AccessibleObject
{
    readonly FakeGrid grid; readonly int row, col; readonly AccessibleObject parent;
    public FakeCellAcc(FakeGrid g, int r, int c, AccessibleObject p) { grid = g; row = r; col = c; parent = p; }
    public override AccessibleRole Role { get { return AccessibleRole.Cell; } }
    public override AccessibleObject Parent { get { return parent; } }
    public override string Value { get { return row == 0 ? grid.Caps[col] : grid.Cells[row - 1, col] ?? """"; } set { } }
    public override AccessibleStates State
    {
        get
        {
            if (row == 0) return AccessibleStates.Default;
            return AccessibleStates.Focusable | AccessibleStates.Selectable | (row - 1 == grid.Row && col == grid.Col ? AccessibleStates.Selected : 0);
        }
    }
    public override Rectangle Bounds { get { return grid.RectangleToScreen(row == 0 ? new Rectangle(grid.LeftOf(col), 0, grid.Wide[col], FakeGrid.Head) : grid.Cell(row - 1, col)); } }
    public override void Select(AccessibleSelection flags)
    {
        if (row == 0) return;
        if ((flags & AccessibleSelection.TakeFocus) != 0) grid.Focus();
        grid.Pick(row - 1, col);
    }
}
";

    /// <summary>한글은 인자로 준다(C# 5 컴파일러의 글자판과 상관없게). 자리는 Code의 words 번호와 같다.</summary>
    public static readonly string[] Words =
    {
        "상병코드", "상병명칭", "처방코드", "처방명칭", "코드조회", "특정내역(분만/기타)", "특정처방이력 조회",
        "수납완료된 환자입니다.\n변경된 금액으로 수납대기에 표시 하시겠습니까?", "출력하시겠습니까?", "함께 쓰면 안 되는 약이 있습니다. 저장하시겠습니까?",
        "예(&Y)", "아니요(&N)", "비트U차트", "특정내역 입력", "줄번호단위", "[JX999]기타내역",
        "저장하시겠습니까?", "산정특례 대상 상병이 있습니다.\n상병을 수정하시겠습니까?", "원외처방전", "닫  기", "DUR 점검 에러", "저장", "함께 쓰면 안 되는 약이 있습니다.", "확인", "특정내역",
        "추가(Ctrl+S)", "수정(Ctrl+S)", "기타내역",
    };
}
