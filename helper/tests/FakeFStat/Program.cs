using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

namespace FakeFStat;

/// <summary>
/// 가짜 의사랑 통계(FStat). design.md 6절 · 따라 보기 1.1의 이름 · 창 차례를 흉내 낸다. 환자 값은 없다(가짜 낱말뿐).
/// 인자: --log=파일 · --login · --screen=old · --after-excel=save|window|nofile · --search-ms=n · --date-max=yyyy-MM-dd ·
///       --upper=가|나|다(두 표 보고서 위 표 줄) · --files=폴더(있으면 "보고서-표-줄.xls" 바이트를 그대로 씀)
/// </summary>
public sealed class FakeOptions
{
    public string Log = "";
    public bool Login;
    public string Screen = "ok";
    public string AfterExcel = "save";
    public int SearchMs = 300;
    public DateTime? DateMax;
    public string[]? Upper;
    public string? Files;
    /// <summary>위쪽 표 엑셀 단추에도 개인정보 사유 창을 띄움(진짜에는 없음 — 멈춤 시험용)</summary>
    public bool PrivacyUpper;
    /// <summary>메뉴 단추 글 끝에 단축키(예 '인원통계(&amp;P)')</summary>
    public bool MenuKeys;
    /// <summary>보고서 창이 열린 뒤 의사랑 백업 알림('정보')을 이 ms 동안 띄움</summary>
    public int BackupMs;
    /// <summary>예약환자통계 창을 다른 꼴로: cbxOI · cbxCli · pnlDate 없이 날짜 칸 둘을 나란히</summary>
    public bool RsvBare;

    public static FakeOptions Parse(string[] args)
    {
        var o = new FakeOptions();
        foreach (var a in args)
        {
            var eq = a.IndexOf('=');
            var key = eq < 0 ? a : a.Substring(0, eq);
            var value = eq < 0 ? "" : a.Substring(eq + 1);
            switch (key)
            {
                case "--log": o.Log = value; break;
                case "--login": o.Login = true; break;
                case "--screen": o.Screen = value; break;
                case "--after-excel": o.AfterExcel = value; break;
                case "--search-ms": o.SearchMs = int.Parse(value); break;
                case "--date-max": o.DateMax = DateTime.ParseExact(value, "yyyy-MM-dd", null); break;
                case "--upper": o.Upper = value.Split('|'); break;
                case "--files": o.Files = value; break;
                case "--privacy-upper": o.PrivacyUpper = true; break;
                case "--menu-keys": o.MenuKeys = true; break;
                case "--backup-ms": o.BackupMs = int.Parse(value); break;
                case "--rsv-bare": o.RsvBare = true; break;
            }
        }
        return o;
    }
}

internal static class Program
{
    public static FakeOptions Options = new FakeOptions();

    public static void Log(string line)
    {
        if (Options.Log.Length == 0) return;
        using var stream = new FileStream(Options.Log, FileMode.Append, FileAccess.Write, FileShare.ReadWrite | FileShare.Delete);
        var bytes = Encoding.UTF8.GetBytes(line + "\n");
        stream.Write(bytes, 0, bytes.Length);
    }

    [STAThread]
    private static void Main(string[] args)
    {
        Options = FakeOptions.Parse(args);
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.ThreadException += (_, e) =>
        {
            Log("error:" + e.Exception.GetType().Name);
            var dump = Environment.GetEnvironmentVariable("FAKE_FSTAT_ERRORS");
            if (!string.IsNullOrEmpty(dump)) File.AppendAllText(dump, e.Exception + "\n");
        };
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        var main = new MainForm();
        main.Shown += (_, _) => Log("ready");
        Application.Run(main);
    }
}

internal sealed class MainForm : Form
{
    private static readonly Dictionary<string, string[]> Trees = new Dictionary<string, string[]>
    {
        ["인원통계"] = new[] { "내원일별환자현황", "예약환자통계", "가짜인원통계" },
        ["진료통계"] = new[] { "기간별처방통계", "제약사별처방통계" },
        ["수입통계"] = new[] { "환자별매출통계", "일일수입통계", "월수입통계", "일별수입통계" },
    };

    private readonly TreeView _tree = new TreeView { Name = Program.Options.Screen == "old" ? "treeView1" : "trView", Dock = DockStyle.Left, Width = 200, HideSelection = false };

    public MainForm()
    {
        Text = "통계-[가짜의원]-doctor";
        Name = "FrmMain";
        IsMdiContainer = true;
        StartPosition = FormStartPosition.Manual;
        Location = new Point(0, 0);
        Size = new Size(1400, 900);
        if (Program.Options.Login)
        {
            var panel = new Panel { Name = "pnlLogin", Dock = DockStyle.Top, Height = 60 };
            var id = new TextBox { Name = "txtId", Left = 10, Top = 10, Width = 120 };
            id.TextChanged += (_, _) => Program.Log("text:txtId");
            panel.Controls.Add(id);
            Controls.Add(panel);
            return;
        }
        var bar = new ToolBar { Name = "toolBar1", Appearance = ToolBarAppearance.Flat, ShowToolTips = false };
        foreach (var t in new[] { "인원통계", "진료통계", "수입통계", "청구통계", "경영통계", "적정성평가", "사용자", "환경설정", "종료" })
            bar.Buttons.Add(new ToolBarButton(Program.Options.MenuKeys ? t + "(&P)" : t));
        bar.ButtonClick += (_, e) =>
        {
            var text = e.Button.Text.Replace("(&P)", "");
            Program.Log("press:toolBar1:" + text);
            if (Trees.TryGetValue(text, out var items)) FillTree(text, items);
        };
        _tree.AfterSelect += (_, e) =>
        {
            if (e.Node.Parent == null) return;
            Program.Log("tree:" + e.Node.Text);
            OpenReport(e.Node.Text);
        };
        Controls.Add(_tree);
        Controls.Add(bar);
        FillTree("인원통계", Trees["인원통계"]);
    }

    private void FillTree(string category, string[] items)
    {
        _tree.BeginUpdate();
        _tree.Nodes.Clear();
        var root = _tree.Nodes.Add(category);
        foreach (var i in items) root.Nodes.Add(i);
        _tree.ExpandAll();
        _tree.EndUpdate();
    }

    private void OpenReport(string name)
    {
        foreach (var child in MdiChildren) child.Close();
        var kind = name switch
        {
            "기간별처방통계" => 3,
            "일별수입통계" => 1,
            _ => 2,
        };
        var form = new ReportForm(name, kind) { MdiParent = this };
        form.Show();
        if (Program.Options.BackupMs > 0)
        {
            var box = new Form { Text = "정보", Size = new Size(400, 120), FormBorderStyle = FormBorderStyle.FixedDialog, ShowInTaskbar = false, StartPosition = FormStartPosition.CenterScreen, ControlBox = false };
            box.Controls.Add(new Label { Text = "백업이 진행 중입니다. 잠시만 기다려 주세요. 데이터양에 따라 수분에서 수십 분 정도 소요됩니다.", Left = 10, Top = 10, Width = 370, Height = 60 });
            box.Show(this);
            Program.Log("backup-shown");
            var timer = new Timer { Interval = Program.Options.BackupMs };
            timer.Tick += (_, _) => { timer.Stop(); timer.Dispose(); box.Close(); Program.Log("backup-gone"); };
            timer.Start();
            Program.Options.BackupMs = 0;
        }
    }
}

/// <summary>보고서 창: frmOneGrid · frmTwoGrid · frmThreeGrid</summary>
internal sealed class ReportForm : Form
{
    private readonly string _report;
    private readonly int _kind;
    private readonly DateTimePicker _from = new DateTimePicker { Name = "dateTimePicker1", Format = DateTimePickerFormat.Custom, CustomFormat = "yyyy-MM-dd", Left = 220, Top = 8, Width = 110 };
    private readonly DateTimePicker _to = new DateTimePicker { Name = "dateTimePicker2", Format = DateTimePickerFormat.Custom, CustomFormat = "yyyy-MM-dd", Left = 20, Top = 0, Width = 110 };
    private readonly Button _search = new Button { Name = "btnSearch", Text = "검색(&S)", Left = 820, Top = 6, Width = 80 };
    private readonly List<GridBox> _grids = new List<GridBox>();
    private Form? _busy;
    private string _searchedFrom = "";
    private string _searchedTo = "";

    public ReportForm(string report, int kind)
    {
        _report = report;
        _kind = kind;
        Name = kind switch { 1 => "frmOneGrid", 3 => "frmThreeGrid", _ => "frmTwoGrid" };
        Text = report;
        StartPosition = FormStartPosition.Manual;
        Location = new Point(0, 0);
        Size = new Size(1150, 780);

        var bar = new Panel { Name = "pnlSearch", Dock = DockStyle.Top, Height = 40 };
        var dura = Combo("cbxDura", 10, new[] { "일", "주", "월", "분기", "반기", "년" });
        if (Program.Options.DateMax is DateTime max)
        {
            foreach (var p in new[] { _from, _to }) { p.MaxDate = max; p.Value = max; }
        }
        var pnlDate = new Panel { Name = "pnlDate", Left = 340, Top = 8, Width = 140, Height = 24 };
        pnlDate.Controls.Add(new Label { Text = "~", Left = 2, Top = 4, Width = 14 });
        pnlDate.Controls.Add(_to);
        var oi = Combo("cbxOI", 490, new[] { "전체", "외래", "입원" });
        var cli = Combo("cbxCli", 600, new[] { "전체", "가", "나", "다" });
        var add = new CheckBox { Name = "ckbAdd", Text = "과세포함", Left = 720, Top = 8, Width = 90 };
        add.CheckedChanged += (_, _) => Program.Log("press:ckbAdd");
        _search.Click += (_, _) => Search();
        if (Program.Options.RsvBare && report == "예약환자통계")
        {
            pnlDate.Controls.Remove(_to);
            _to.Left = 350;
            _to.Top = 8;
            bar.Controls.AddRange(new Control[] { dura, _from, _to, add, _search });
        }
        else
        {
            bar.Controls.AddRange(new Control[] { dura, _from, pnlDate, oi, cli, add, _search });
        }
        Decoy(bar, "btnAgo", 910);
        Decoy(bar, "btnNext", 940);

        var body = new Panel { Dock = DockStyle.Fill };
        var names = new[] { "FGridOne", "FGridTwo", "FGridThree" };
        var heights = new[] { 190, 300, 150 };
        var top = 0;
        for (var g = 0; g < kind; g++)
        {
            var suffix = kind == 1 ? "" : (g + 1).ToString();
            var tools = new Panel { Left = 0, Top = top, Width = 1100, Height = 26 };
            var no = g + 1;
            var x = 960;
            foreach (var b in new[] { "btnExcel", "btnOut", "btnGraph", "btnLarge", "btnPrint" })
            {
                var button = new Button { Name = b + suffix, Text = "", Left = x, Top = 1, Width = 23, Height = 23 };
                x += 25;
                if (b == "btnExcel") button.Click += (_, _) => Excel(button, no);
                else button.Click += (_, _) => Program.Log("press:" + button.Name);
                tools.Controls.Add(button);
            }
            var grid = new GridBox(names[g], no) { Left = 0, Top = top + 26, Width = 1100, Height = heights[g] };
            if (g == 0) grid.RowPicked += _ => { foreach (var other in _grids.Skip(1)) other.Header = _report + "-[" + grid.SelectedName + "]"; };
            _grids.Add(grid);
            body.Controls.Add(tools);
            body.Controls.Add(grid);
            top += 26 + heights[g] + 4;
        }
        Controls.Add(body);
        Controls.Add(bar);
    }

    private static ComboBox Combo(string name, int left, string[] items)
    {
        var c = new ComboBox { Name = name, DropDownStyle = ComboBoxStyle.DropDownList, Left = left, Top = 8, Width = 100 };
        c.Items.AddRange(items);
        c.SelectedIndex = 0;
        return c;
    }

    private static void Decoy(Control parent, string name, int left)
    {
        var b = new Button { Name = name, Text = "", Left = left, Top = 6, Width = 26, Height = 25 };
        b.Click += (_, _) => Program.Log("press:" + name);
        parent.Controls.Add(b);
    }

    private void Search()
    {
        Program.Log("press:btnSearch");
        _search.Enabled = false;
        _busy = new Form { Name = "frmSearch", FormBorderStyle = FormBorderStyle.None, Size = new Size(288, 40), StartPosition = FormStartPosition.CenterScreen, ShowInTaskbar = false, Text = "" };
        _busy.Show(TopLevelControl as Form);
        var timer = new Timer { Interval = Math.Max(50, Program.Options.SearchMs) };
        timer.Tick += (_, _) =>
        {
            timer.Stop();
            timer.Dispose();
            _busy?.Close();
            _busy = null;
            _searchedFrom = DateText(_from);
            _searchedTo = DateText(_to);
            var upper = _report switch
            {
                "일일수입통계" => new[] { "직장조합", "국민공단", "의료급여1종", "의료급여2종", "자보", "합계" },
                "기간별처방통계" => new[] { "가짜코드A", "가짜코드B" },
                _ => Program.Options.Upper ?? new[] { _searchedFrom },
            };
            _grids[0].SetRows(upper);
            _grids[0].Pick(0);
            _search.Enabled = true;
        };
        timer.Start();
    }

    private void Excel(Button button, int grid)
    {
        Program.Log("press:" + button.Name);
        button.Enabled = false;
        try
        {
            var owner = TopLevelControl as Form;
            if (Program.Options.AfterExcel == "window")
            {
                MessageBox.Show(owner, "가짜 물음 창", "가짜");
                Program.Log("window-closed");
                return;
            }
            if (grid == 2 || Program.Options.PrivacyUpper)
            {
                using var privacy = new PrivacyForm();
                if (privacy.ShowDialog(owner) != DialogResult.OK)
                {
                    Program.Log("privacy-cancel");
                    return;
                }
                Program.Log("privacy:" + privacy.Memo);
            }
            var row = _grids[0].SelectedName;
            using var dialog = new SaveFileDialog
            {
                FileName = _report.Length > 6 ? _report.Substring(0, 6) : _report,
                Filter = "Excel 파일 (*.xls)|*.xls",
                InitialDirectory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads"),
                OverwritePrompt = true,
            };
            if (dialog.ShowDialog(owner) != DialogResult.OK)
            {
                Program.Log("dialog-cancel");
                return;
            }
            if (Program.Options.AfterExcel == "confirm")
            {
                var answer = MessageBox.Show(owner, "가짜 덮어쓰기 물음", "다른 이름으로 저장 확인", MessageBoxButtons.YesNo);
                Program.Log("confirm:" + answer);
                return;
            }
            if (Program.Options.AfterExcel != "nofile") File.WriteAllBytes(dialog.FileName, Content(grid, row));
            Program.Log("save:" + grid + "|" + dialog.FileName);
        }
        finally
        {
            button.Enabled = true;
        }
    }

    private byte[] Content(int grid, string row)
    {
        if (Program.Options.Files is string dir)
        {
            foreach (var name in new[] { $"{_report}-{grid}-{row}.xls", $"{_report}-{grid}.xls" })
            {
                var file = Path.Combine(dir, name);
                if (File.Exists(file)) return File.ReadAllBytes(file);
            }
        }
        var text = $"FAKE-FSTAT\nreport={_report}\ngrid={grid}\nrow={(grid == 1 ? "" : row)}\nfrom={_searchedFrom}\nto={_searchedTo}\n";
        return Encoding.UTF8.GetBytes(text);
    }

    /// <summary>칸에 실제로 든 날짜(UIA로 바뀐 값은 .Value에 안 들 수 있어 칸에 직접 묻는다)</summary>
    private static string DateText(DateTimePicker picker)
    {
        var st = new SYSTEMTIME();
        var r = SendMessage(picker.Handle, 0x1001 /* DTM_GETSYSTEMTIME */, IntPtr.Zero, ref st);
        if (r.ToInt32() != 0) return "";
        return $"{st.wYear:0000}-{st.wMonth:00}-{st.wDay:00}";
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct SYSTEMTIME { public short wYear, wMonth, wDayOfWeek, wDay, wHour, wMinute, wSecond, wMilliseconds; }

    [DllImport("user32.dll")]
    private static extern IntPtr SendMessage(IntPtr hwnd, int msg, IntPtr wParam, ref SYSTEMTIME lParam);
}

/// <summary>다른 회사 표처럼 UIA로는 Pane만 보이는 표. 머리 줄 18px · 줄 19px(첫 줄 가운데 y 27). 한 번 클릭으로 줄을 고른다</summary>
internal sealed class GridBox : Control
{
    private readonly int _no;
    private string[] _rows = new string[0];
    private int _selected = -1;
    public string Header = "";
    public event Action<int>? RowPicked;

    public GridBox(string name, int no)
    {
        Name = name;
        _no = no;
        SetStyle(ControlStyles.StandardClick | ControlStyles.StandardDoubleClick | ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
        BackColor = Color.White;
    }

    public string SelectedName => _selected >= 0 && _selected < _rows.Length ? _rows[_selected] : "";

    public void SetRows(string[] rows)
    {
        _rows = rows;
        _selected = -1;
        Invalidate();
    }

    public void Pick(int row)
    {
        _selected = row;
        RowPicked?.Invoke(row);
        Invalidate();
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        if (e.Clicks > 1) { Program.Log("double:" + Name); return; }
        var row = (e.Y - 18) / 19;
        if (e.Y < 18 || row >= _rows.Length) return;
        Program.Log("click:" + Name + ":" + row);
        Pick(row);
    }

    protected override void OnMouseDoubleClick(MouseEventArgs e)
    {
        base.OnMouseDoubleClick(e);
        Program.Log("double:" + Name);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.FillRectangle(Brushes.LightGray, 0, 0, Width, 18);
        g.DrawString(_no == 1 ? "가짜 위 표" : Header, Font, Brushes.Black, 4, 2);
        for (var i = 0; i < _rows.Length; i++)
        {
            var y = 18 + i * 19;
            if (i == _selected) g.FillRectangle(Brushes.LightBlue, 0, y, Width, 19);
            g.DrawString(_rows[i], Font, Brushes.Black, 4, y + 2);
        }
    }
}

/// <summary>개인정보 다운로드 사유 창(의원 PC 12:19: frmPrivacyMemo 548x221, 안내 글 둘 · tBPrivacyMemo · 확인(O) · 취소(C))</summary>
internal sealed class PrivacyForm : Form
{
    private readonly TextBox _memo = new TextBox { Name = "tBPrivacyMemo", Left = 12, Top = 100, Width = 510 };
    public string Memo => _memo.Text;

    public PrivacyForm()
    {
        Name = "frmPrivacyMemo";
        Text = "개인정보 다운로드";
        Size = new Size(548, 221);
        StartPosition = FormStartPosition.CenterParent;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        ShowInTaskbar = false;
        Controls.Add(new Label { Text = "가짜 안내 글 하나", Left = 12, Top = 12, Width = 510 });
        Controls.Add(new Label { Text = "가짜 안내 글 둘", Left = 12, Top = 40, Width = 510 });
        Controls.Add(_memo);
        var ok = new Button { Name = "btnOK", Text = "확인(&O)", Left = 330, Top = 140, Width = 90 };
        var cancel = new Button { Name = "btnCancel", Text = "취소(&C)", Left = 430, Top = 140, Width = 90 };
        ok.Click += (_, _) => { Program.Log("press:btnOK"); DialogResult = DialogResult.OK; };
        cancel.Click += (_, _) => { Program.Log("press:btnCancel"); DialogResult = DialogResult.Cancel; };
        Controls.Add(ok);
        Controls.Add(cancel);
    }
}
