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
/// 인자: --log=파일 · --login · --screen=old · --after-excel=save|window|nofile|confirm|confirm-stray · --search-ms=n · --date-max=yyyy-MM-dd ·
///       --upper=가|나|다(두 표 보고서 위 표 줄) · --files=폴더(있으면 "보고서-표-줄.xls" 바이트를 그대로 씀) ·
///       --combos-off · --dialog-delay-ms=n · --odd-dialog · --strays=n · --open-ms=n · --excel-off · --hang-ms=n (TASK-13 마지막 검토) ·
///       --search-ignored[=n] · --dtp-keys-dead · --date-buttons=both|split (명세 고침 5) ·
///       --dtp-no-value · --minimized · --hold-file-ms=n · --after-excel=nothing (TASK-15, 의원 PC 12-21)
/// --search-ms가 100 미만이면 btnSearch만 꼭 그 ms 동안 꺼지는 짧은 검색(0건 날 흉내, frmSearch 없음, 명세 고침 8).
/// 시험 말(FakeFstatProcess.Hold): 주 창에 <see cref="MainForm.HoldMessage"/> — 단추 하나를 정한 ms 동안 꺼 둠(hold: · release:)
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
    /// <summary>검색 조건 칸을 다른 값으로 두고 시작: cbxDura '월' · cbxOI '외래' · cbxCli '가'</summary>
    public bool CombosOff;
    /// <summary>엑셀 단추 뒤 사유 창 · 저장 창을 이 ms 늦게 띄움(그동안 화면 줄은 살아 있음)</summary>
    public int DialogDelayMs;
    /// <summary>다른 꼴 저장 창(#32770): 파일 이름 칸 Edit 1001 ⊂ ComboBox ⊂ 저장 창 바로(진짜 창의 FloatNotifySink 없음)</summary>
    public bool OddDialog;
    /// <summary>검색이 끝날 때 모르는 창을 이 수만큼 띄움</summary>
    public int Strays;
    /// <summary>보고서 창이 이미 떠 있으면 앞 창을 그대로 두고 새 창을 이 ms 늦게 엶</summary>
    public int OpenMs;
    /// <summary>두 표 보고서의 아래쪽 표 엑셀 단추를 꺼 둠</summary>
    public bool ExcelOff;
    /// <summary>날짜 칸이 첫 키 말을 받으면 화면 줄이 이 ms 동안 답하지 않음</summary>
    public int HangMs;
    /// <summary>btnSearch 누름을 이 수만큼 못 들은 척함(값 없이 주면 모두)</summary>
    public int SearchIgnored;
    /// <summary>날짜 칸이 키 말(WM_KEYDOWN · WM_KEYUP · WM_CHAR)을 받지 않음</summary>
    public bool DtpKeysDead;
    /// <summary>btnAgo · btnNext가 두 칸을 함께(both) 또는 끝 칸만(split) 하루 옮김</summary>
    public string DateButtons = "both";
    /// <summary>날짜 칸이 UIA Value 패턴을 주지 않음(창 글로는 읽힘 — 의원 PC 12-21)</summary>
    public bool DtpNoValue;
    /// <summary>주 창이 작게 내려간 채 시작</summary>
    public bool Minimized;
    /// <summary>저장한 파일을 다른 프로그램처럼 이 ms 동안 쓰기로 잡고 있음(함께 읽기 · 쓰기만 허락 — 저장 뒤 한셀이 연 흉내)</summary>
    public int HoldFileMs;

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
                case "--combos-off": o.CombosOff = true; break;
                case "--dialog-delay-ms": o.DialogDelayMs = int.Parse(value); break;
                case "--odd-dialog": o.OddDialog = true; break;
                case "--strays": o.Strays = int.Parse(value); break;
                case "--open-ms": o.OpenMs = int.Parse(value); break;
                case "--excel-off": o.ExcelOff = true; break;
                case "--hang-ms": o.HangMs = int.Parse(value); break;
                case "--search-ignored": o.SearchIgnored = value.Length == 0 ? int.MaxValue : int.Parse(value); break;
                case "--dtp-keys-dead": o.DtpKeysDead = true; break;
                case "--date-buttons": o.DateButtons = value; break;
                case "--dtp-no-value": o.DtpNoValue = true; break;
                case "--minimized": o.Minimized = true; break;
                case "--hold-file-ms": o.HoldFileMs = int.Parse(value); break;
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
        if (Options.Minimized) main.WindowState = FormWindowState.Minimized;
        Application.Run(main);
    }
}

internal sealed class MainForm : Form
{
    /// <summary>시험 말(WM_APP + 0x31): wParam = 단추(1 btnSearch · 2 위쪽 표 엑셀 단추), lParam = 꺼 둘 ms. 껐으면 1</summary>
    public const int HoldMessage = 0x8000 + 0x31;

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

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == HoldMessage)
        {
            var report = ActiveMdiChild as ReportForm ?? MdiChildren.OfType<ReportForm>().LastOrDefault();
            m.Result = new IntPtr(report != null && report.Hold(m.WParam.ToInt32(), m.LParam.ToInt32()) ? 1 : 0);
            return;
        }
        base.WndProc(ref m);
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
        if (Program.Options.OpenMs > 0 && MdiChildren.Length > 0)
        {
            // 앞 보고서 창을 그대로 두고 새 창을 늦게 연다(운전기가 남은 같은 종류 창을 받지 않는지)
            var wait = new Timer { Interval = Program.Options.OpenMs };
            wait.Tick += (_, _) => { wait.Stop(); wait.Dispose(); OpenNow(name); };
            wait.Start();
            return;
        }
        OpenNow(name);
    }

    private void OpenNow(string name)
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
    private readonly DateTimePicker _from = new FakePicker { Name = "dateTimePicker1", Format = DateTimePickerFormat.Custom, CustomFormat = "yyyy-MM-dd", Left = 220, Top = 8, Width = 110 };
    private readonly DateTimePicker _to = new FakePicker { Name = "dateTimePicker2", Format = DateTimePickerFormat.Custom, CustomFormat = "yyyy-MM-dd", Left = 20, Top = 0, Width = 110 };
    /// <summary>검색이 한 번이라도 끝났나(아니면 표가 비어 있다 — 그대로 내보내면 export:unsearched)</summary>
    private bool _searched;
    private readonly Button _search = new FakeButton { Name = "btnSearch", Text = "검색(&S)", Left = 820, Top = 6, Width = 80 };
    private readonly List<GridBox> _grids = new List<GridBox>();
    /// <summary>표마다 엑셀 단추(위에서부터)</summary>
    private readonly List<Button> _excel = new List<Button>();
    private Form? _busy;
    private string _searchedFrom = "";
    private string _searchedTo = "";
    private readonly ComboBox _dura;
    private readonly ComboBox _oi;
    private readonly ComboBox _cli;
    private string _searchedDura = "";
    private string _searchedOi = "";
    private string _searchedCli = "";

    public ReportForm(string report, int kind)
    {
        _report = report;
        _kind = kind;
        Name = kind switch { 1 => "frmOneGrid", 3 => "frmThreeGrid", _ => "frmTwoGrid" };
        Text = report;
        StartPosition = FormStartPosition.Manual;
        Location = new Point(0, 0);
        Size = new Size(1150, 780);

        var off = Program.Options.CombosOff;
        var bar = new Panel { Name = "pnlSearch", Dock = DockStyle.Top, Height = 40 };
        var dura = _dura = Combo("cbxDura", 10, new[] { "일", "주", "월", "분기", "반기", "년" }, off ? 2 : 0);
        if (Program.Options.DateMax is DateTime max)
        {
            foreach (var p in new[] { _from, _to }) { p.MaxDate = max; p.Value = max; }
        }
        foreach (var p in new[] { _from, _to })
        {
            // 응답 없는 FStat 흉내: 날짜 칸이 첫 키 말을 받으면 화면 줄이 잠깐 멈춘다
            p.KeyDown += (_, _) =>
            {
                var ms = Program.Options.HangMs;
                if (ms <= 0) return;
                Program.Options.HangMs = 0;
                Program.Log("hang");
                System.Threading.Thread.Sleep(ms);
            };
        }
        var pnlDate = new Panel { Name = "pnlDate", Left = 340, Top = 8, Width = 140, Height = 24 };
        pnlDate.Controls.Add(new Label { Text = "~", Left = 2, Top = 4, Width = 14 });
        pnlDate.Controls.Add(_to);
        var oi = _oi = Combo("cbxOI", 490, new[] { "전체", "외래", "입원" }, off ? 1 : 0);
        var cli = _cli = Combo("cbxCli", 600, new[] { "전체", "가", "나", "다" }, off ? 1 : 0);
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
        DayButton(bar, "btnAgo", 910, -1);
        DayButton(bar, "btnNext", 940, 1);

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
                var button = new FakeButton { Name = b + suffix, Text = "", Left = x, Top = 1, Width = 23, Height = 23 };
                x += 25;
                if (b == "btnExcel") _excel.Add(button);
                if (b == "btnExcel" && kind == 2 && no == 2 && Program.Options.ExcelOff) button.Enabled = false;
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

    /// <summary>검색 조건 칸. 처음 값을 둔 뒤에 바뀌면 combo:이름:글, 목록이 펼쳐지면 dropdown:이름을 적는다</summary>
    private static ComboBox Combo(string name, int left, string[] items, int start)
    {
        var c = new ComboBox { Name = name, DropDownStyle = ComboBoxStyle.DropDownList, Left = left, Top = 8, Width = 100 };
        c.Items.AddRange(items);
        c.SelectedIndex = start;
        c.SelectedIndexChanged += (_, _) => Program.Log("combo:" + c.Name + ":" + c.SelectedItem);
        c.DropDown += (_, _) => Program.Log("dropdown:" + c.Name);
        return c;
    }

    /// <summary>검색 줄의 하루 앞(btnAgo) · 하루 뒤(btnNext): cbxDura '일'이면 두 날짜 칸을 함께 하루 옮긴다(--date-buttons=split이면 끝 칸만)</summary>
    private void DayButton(Control parent, string name, int left, int days)
    {
        var b = new Button { Name = name, Text = "", Left = left, Top = 6, Width = 26, Height = 25 };
        b.Click += (_, _) =>
        {
            Program.Log("press:" + name);
            if (!string.Equals(Convert.ToString(_dura.SelectedItem), "일", StringComparison.Ordinal)) return;
            var pickers = Program.Options.DateButtons == "split" ? new[] { _to } : new[] { _from, _to };
            foreach (var p in pickers)
            {
                var next = p.Value.Date.AddDays(days);
                if (next >= p.MinDate && next <= p.MaxDate) p.Value = next;
            }
        };
        parent.Controls.Add(b);
    }

    private void Search()
    {
        if (Program.Options.SearchIgnored > 0)
        {
            // 눌렸지만 검색이 돌지 않음(의원 PC 12-19 "검색도 안 하고 끝났어" 흉내)
            Program.Options.SearchIgnored--;
            Program.Log("search-ignored");
            return;
        }
        Program.Log("press:btnSearch");
        var ms = Program.Options.SearchMs;
        if (ms < 100)
        {
            // 0건 날처럼 아주 짧은 검색: btnSearch가 꼭 그 ms 동안만 꺼진다(그림 창 frmSearch는 뜨기 전에 끝남).
            // 창 타이머는 15ms보다 짧게 못 재므로 표는 먼저 채우고 화면 줄에서 그 ms만 돈다(진짜 FStat도 검색 중 화면 줄이 바쁘다 —
            // 창 꺼짐은 창 모양 글자라 그동안에도 읽힌다)
            Searched();
            _search.Enabled = false;
            var clock = System.Diagnostics.Stopwatch.StartNew();
            while (clock.Elapsed.TotalMilliseconds < ms) System.Threading.Thread.SpinWait(20);
            _search.Enabled = true;
            Program.Log("search-done");
            ShowStrays();
            return;
        }
        _search.Enabled = false;
        _busy = new Form { Name = "frmSearch", FormBorderStyle = FormBorderStyle.None, Size = new Size(288, 40), StartPosition = FormStartPosition.CenterScreen, ShowInTaskbar = false, Text = "" };
        _busy.Show(TopLevelControl as Form);
        var timer = new Timer { Interval = ms };
        timer.Tick += (_, _) =>
        {
            timer.Stop();
            timer.Dispose();
            SearchDone();
        };
        timer.Start();
    }

    private void SearchDone()
    {
        _busy?.Close();
        _busy = null;
        Searched();
        _search.Enabled = true;
        Program.Log("search-done");
        ShowStrays();
    }

    /// <summary>검색한 조건을 적고 위 표를 채운다</summary>
    private void Searched()
    {
        _searchedFrom = DateText(_from);
        _searchedTo = DateText(_to);
        _searchedDura = Convert.ToString(_dura.SelectedItem) ?? "";
        _searchedOi = Convert.ToString(_oi.SelectedItem) ?? "";
        _searchedCli = Convert.ToString(_cli.SelectedItem) ?? "";
        _searched = true;
        var upper = _report switch
        {
            "일일수입통계" => new[] { "직장조합", "국민공단", "의료급여1종", "의료급여2종", "자보", "합계" },
            "기간별처방통계" => new[] { "가짜코드A", "가짜코드B" },
            _ => Program.Options.Upper ?? new[] { _searchedFrom },
        };
        _grids[0].SetRows(upper);
        _grids[0].Pick(0);
    }

    /// <summary>
    /// 시험 말: 단추 하나(1 = btnSearch, 2 = 위쪽 표 엑셀 단추)를 ms 동안 꺼 둔다 — 누르기 전부터 바쁜 FStat · 빈 표 단추 흉내.
    /// 꺼짐 = hold:이름, 다시 켜짐 = release:이름
    /// </summary>
    public bool Hold(int which, int ms)
    {
        Button? found = which switch { 1 => _search, 2 => _excel.FirstOrDefault(), _ => null };
        if (found == null || ms <= 0) return false;
        Button target = found;
        target.Enabled = false;
        Program.Log("hold:" + target.Name);
        var timer = new Timer { Interval = ms };
        timer.Tick += (_, _) =>
        {
            timer.Stop();
            timer.Dispose();
            target.Enabled = true;
            Program.Log("release:" + target.Name);
        };
        timer.Start();
        return true;
    }

    /// <summary>모르는 창(--strays=n): 검색이 끝날 때 한 번 띄우고 그대로 둔다(운전기가 누르거나 닫으면 안 됨)</summary>
    private void ShowStrays()
    {
        for (var i = 0; i < Program.Options.Strays; i++)
        {
            var no = i + 1;
            var stray = new Form
            {
                Name = "frmStray" + no,
                Text = "가짜 모르는 창 " + no,
                Size = new Size(240, 120),
                StartPosition = FormStartPosition.Manual,
                Location = new Point(900 + 40 * i, 300 + 40 * i),
                ShowInTaskbar = false,
                FormBorderStyle = FormBorderStyle.FixedDialog,
            };
            stray.FormClosed += (_, _) => Program.Log("stray-closed:" + no);
            stray.Show(TopLevelControl as Form);
            Program.Log("stray-shown:" + no);
        }
        Program.Options.Strays = 0;
    }

    private void Excel(Button button, int grid)
    {
        Program.Log("press:" + button.Name);
        if (!_searched) Program.Log("export:unsearched");
        button.Enabled = false;
        if (Program.Options.DialogDelayMs > 0)
        {
            // 늦게 뜨는 사유 창 · 저장 창: 화면 줄은 살려 둔 채 잠깐 뒤에 띄운다
            var wait = new Timer { Interval = Program.Options.DialogDelayMs };
            wait.Tick += (_, _) => { wait.Stop(); wait.Dispose(); ExcelNow(button, grid); };
            wait.Start();
            return;
        }
        ExcelNow(button, grid);
    }

    private void ExcelNow(Button button, int grid)
    {
        try
        {
            var owner = TopLevelControl as Form;
            if (Program.Options.AfterExcel == "nothing")
            {
                Program.Log("excel-nothing");
                return;
            }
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
            if (Program.Options.OddDialog)
            {
                // 다른 꼴 저장 창: 운전기는 이름을 넣지 않고 취소해야 한다
                Program.Log(OddSaveDialog.Show(owner) ? "save:odd" : "dialog-cancel");
                return;
            }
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
            if (Program.Options.AfterExcel == "confirm-stray")
            {
                // 저장 뒤 뜬 #32770이지만 주인이 FStat 주 창 · 저장 창이 아닌 숨은 창
                var stranger = new NativeWindow();
                stranger.CreateHandle(new CreateParams { Caption = "가짜 남의 창" });
                try
                {
                    var answer = MessageBox.Show(stranger, "가짜 남의 물음", "다른 이름으로 저장 확인", MessageBoxButtons.YesNo);
                    Program.Log("confirm:" + answer);
                }
                finally
                {
                    stranger.DestroyHandle();
                }
                return;
            }
            if (Program.Options.AfterExcel != "nofile") File.WriteAllBytes(dialog.FileName, Content(grid, row));
            if (Program.Options.HoldFileMs > 0)
            {
                var held = new FileStream(dialog.FileName, FileMode.Open, FileAccess.ReadWrite, FileShare.ReadWrite);
                Program.Log("file-held");
                var release = new Timer { Interval = Program.Options.HoldFileMs };
                release.Tick += (_, _) => { release.Stop(); release.Dispose(); held.Dispose(); Program.Log("file-released"); };
                release.Start();
            }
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
        var text = $"FAKE-FSTAT\nreport={_report}\ngrid={grid}\nrow={(grid == 1 ? "" : row)}\nfrom={_searchedFrom}\nto={_searchedTo}\n" +
                   $"dura={_searchedDura}\noi={_searchedOi}\ncli={_searchedCli}\n";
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
/// <summary>
/// 다른 꼴 저장 창(--odd-dialog): 진짜 #32770 대화 상자를 틀(DLGTEMPLATE)로 띄운다. 파일 이름 칸은 ComboBox(CBS_DROPDOWN)의 Edit(id 1001)이고
/// 그 ComboBox가 저장 창 바로 아래다(진짜 저장 창은 ComboBox ⊂ FloatNotifySink). 저장(id 1) · 취소(id 2)
/// </summary>
internal static class OddSaveDialog
{
    private delegate IntPtr DialogProc(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);
    private static readonly DialogProc Proc = Handle;
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr DialogBoxIndirectParam(IntPtr instance, IntPtr template, IntPtr owner, DialogProc proc, IntPtr init);
    [DllImport("user32.dll")] private static extern bool EndDialog(IntPtr hwnd, IntPtr result);

    public static bool Show(IWin32Window? owner)
    {
        using var ms = new MemoryStream();
        using var w = new BinaryWriter(ms, Encoding.Unicode);
        const uint child = 0x40000000 | 0x10000000 | 0x00010000; // WS_CHILD | WS_VISIBLE | WS_TABSTOP
        w.Write(0x80000000u | 0x00C00000u | 0x00080000u | 0x80u | 0x0800u); // WS_POPUP | WS_CAPTION | WS_SYSMENU | DS_MODALFRAME | DS_CENTER
        w.Write(0u);
        w.Write((ushort)3);
        foreach (var v in new short[] { 0, 0, 220, 70 }) w.Write(v);
        w.Write((ushort)0); // 메뉴 없음
        w.Write((ushort)0); // 기본 창 종류(#32770)
        Text(w, "다른 이름으로 저장");
        Item(w, child | 0x0002u | 0x0040u | 0x00200000u, 10, 10, 200, 60, 1148, 0x0085, ""); // COMBOBOX: CBS_DROPDOWN | CBS_AUTOHSCROLL | WS_VSCROLL
        Item(w, child | 0x0001u, 100, 45, 50, 14, 1, 0x0080, "저장(&S)"); // BUTTON: BS_DEFPUSHBUTTON
        Item(w, child, 160, 45, 50, 14, 2, 0x0080, "취소");
        w.Flush();
        var bytes = ms.ToArray();
        var template = Marshal.AllocHGlobal(bytes.Length);
        try
        {
            Marshal.Copy(bytes, 0, template, bytes.Length);
            return DialogBoxIndirectParam(IntPtr.Zero, template, owner?.Handle ?? IntPtr.Zero, Proc, IntPtr.Zero) == new IntPtr(1);
        }
        finally
        {
            Marshal.FreeHGlobal(template);
        }
    }

    private static void Text(BinaryWriter w, string text)
    {
        foreach (var c in text) w.Write((ushort)c);
        w.Write((ushort)0);
    }

    private static void Item(BinaryWriter w, uint style, short x, short y, short cx, short cy, ushort id, ushort atom, string text)
    {
        while (w.BaseStream.Position % 4 != 0) w.Write((byte)0);
        w.Write(style);
        w.Write(0u);
        foreach (var v in new[] { x, y, cx, cy }) w.Write(v);
        w.Write(id);
        w.Write((ushort)0xFFFF);
        w.Write(atom);
        Text(w, text);
        w.Write((ushort)0); // 만들 때 자료 없음
    }

    private static IntPtr Handle(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam)
    {
        if (msg == 0x0110) return new IntPtr(1); // WM_INITDIALOG
        if (msg == 0x0111) // WM_COMMAND
        {
            var id = wParam.ToInt64() & 0xFFFF;
            if (id == 1 || id == 2)
            {
                EndDialog(hwnd, new IntPtr(id));
                return new IntPtr(1);
            }
        }
        return IntPtr.Zero;
    }
}

/// <summary>
/// 단추. 꺼진 채 BM_CLICK을 받으면 dropped:이름을 적는다 — 꺼진 WinForms 단추는 그 누름을 버린다(검색이 돌지 않음).
/// 누르기 전부터 바쁜 btnSearch를 운전기가 눌렀는지 시험이 본다
/// </summary>
internal sealed class FakeButton : Button
{
    protected override void WndProc(ref Message m)
    {
        if (m.Msg == 0x00F5 /* BM_CLICK */ && !Enabled) Program.Log("dropped:" + Name);
        base.WndProc(ref m);
    }
}

/// <summary>날짜 칸. --dtp-keys-dead이면 그 칸에 온 키 말을 버린다(의원 FStat에서 키 말이 안 먹는 날 흉내).
/// --dtp-no-value이면 접근성 물음(WM_GETOBJECT)에 답하지 않아 UIA에 Value 패턴이 없다(의원 PC 12-21)</summary>
internal sealed class FakePicker : DateTimePicker
{
    protected override void WndProc(ref Message m)
    {
        if (Program.Options.DtpNoValue && m.Msg == 0x003D /* WM_GETOBJECT */)
        {
            m.Result = IntPtr.Zero;
            return;
        }
        if (Program.Options.DtpKeysDead && (m.Msg == 0x0100 || m.Msg == 0x0101 || m.Msg == 0x0102))
        {
            m.Result = IntPtr.Zero;
            return;
        }
        base.WndProc(ref m);
    }
}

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
