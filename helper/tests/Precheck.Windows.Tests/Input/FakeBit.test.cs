using System;
using System.CodeDom.Compiler;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using Microsoft.CSharp;
using Precheck.Core.Input;
using Precheck.Windows;
using Xunit;

namespace Precheck.Windows.Tests.Input;

[CollectionDefinition("fake-bit", DisableParallelization = true)]
public sealed class FakeBitCollection
{
}

/// <summary>
/// 가짜 비트: 시험 때 임시 폴더 &lt;뿌리&gt;\EXE\BITDoctorOrder.exe를 C#으로 만들어 띄운다(진짜 비트 파일·자료를 쓰지 않는다).
/// 칸 이름은 비트 화면 지문과 같고, 값은 모두 가짜다. 저장 단추를 누르면 메모 칸 글을 기록 파일에 쓴다.
/// 8.3 이름이 아닌 LOCALAPPDATA 아래에 둔다(Actions의 TEMP는 RUNNER~1 꼴이라 프로세스 경로와 글자가 다르다).
/// </summary>
public sealed class FakeBit : IDisposable
{
    // C# 5(.NET Framework csc)로 컴파일한다. 한글은 인자로 받는다.
    // mode: normal · no-memo · two-memos · hidden-memo · unsaved · unsaved-no-confirm · no-workdate · view-mode · view-mode-no-confirm · code-filter · read-only-memo · disabled-memo · extras(처방 표 · 상병 표 등, FakeChart.test.cs) · dates로 시작하는 것(진짜 날짜 칸, AddDatePickers) · open으로 시작하는 것(도구 줄의 [외래환자], FakeTools.test.cs)
    // 인자 없이 켜지면(도우미가 켤 때, bit-open AC-19601.1) exe 옆의 args.txt에서 읽고, 켜진 자리(작업 폴더)를 .started에 적는다
    // 대화 상자 단추 글은 윈도우 언어를 따라 'OK'가 되므로 뜬 뒤 단추 글을 바꾼다(MessageBox의 모달 고리 안에서 타이머가 돈다)
    // unsaved 모드의 창은 진짜처럼 [확인]·[취소] 둘이고, 어느 단추로 닫혔는지 .dialog-closed에 남긴다(OK·Cancel, AC-017.12)
    private const string Code = @"
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

static class FakeBitProgram
{
    delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);

    [DllImport(""kernel32.dll"")]
    static extern uint GetCurrentThreadId();

    [DllImport(""user32.dll"")]
    static extern bool EnumThreadWindows(uint thread, EnumProc callback, IntPtr lParam);

    [DllImport(""user32.dll"")]
    static extern bool EnumChildWindows(IntPtr parent, EnumProc callback, IntPtr lParam);

    [DllImport(""user32.dll"", CharSet = CharSet.Unicode, EntryPoint = ""GetClassNameW"")]
    static extern int GetClassName(IntPtr hwnd, StringBuilder name, int max);

    [DllImport(""user32.dll"", CharSet = CharSet.Unicode, EntryPoint = ""SetWindowTextW"")]
    static extern bool SetWindowText(IntPtr hwnd, string text);

    [DllImport(""user32.dll"")]
    static extern int GetDlgCtrlID(IntPtr hwnd);

    static string ClassOf(IntPtr hwnd)
    {
        var name = new StringBuilder(64);
        GetClassName(hwnd, name, name.Capacity);
        return name.ToString();
    }

    // IDCANCEL(2) 단추만 cancelLabel이다. 단추가 하나인 창은 둘을 같은 글로 부른다
    static void RelabelDialogButtons(string label, string cancelLabel)
    {
        EnumThreadWindows(GetCurrentThreadId(), delegate(IntPtr dialog, IntPtr unused)
        {
            if (ClassOf(dialog) != ""#32770"") return true;
            EnumChildWindows(dialog, delegate(IntPtr child, IntPtr unusedChild)
            {
                if (ClassOf(child) == ""Button"") SetWindowText(child, GetDlgCtrlID(child) == 2 ? cancelLabel : label);
                return true;
            }, IntPtr.Zero);
            return true;
        }, IntPtr.Zero);
    }

    static DateTimePicker Picker(string name, string day, int left, string mode)
    {
        var picker = new DateTimePicker { Name = name, Format = DateTimePickerFormat.Custom, CustomFormat = ""yyyy-MM-dd"", Left = left, Top = 10, Width = 94 };
        if (mode == ""dates-max"") picker.MaxDate = new DateTime(2027, 1, 3);
        picker.Value = DateTime.ParseExact(day, ""yyyy-MM-dd"", null);
        return picker;
    }

    // 진짜 윈도우 날짜 칸 둘(input-period AC-19101.6). 프로그램이 알아차린 기간을 .period에 적는다: 보이는 글만 바뀐 것과 가른다
    // dates-none은 칸이 없고, dates-two는 숨은 칸이 하나 더, dates-off는 잠긴 칸([기간]도 없음), dates-lock은 처음 바뀌면 끝 칸을 잠그고, dates-busy는 바뀐 뒤 제목이 멎지 않는다. dates-alert는 날짜가 바뀌면 창을 띄우고, 닫히면 .alert-closed를 남긴다
    // [기간](chk_period)을 누르면 .period-click에, [검색]을 누르면 .search에 검색 종류 · 검색 칸 · 기간을 한 줄씩 적고 0.2초 뒤 제목의 기간을 바꾼다(2026-12-24 실제 비트)
    // dates-locked는 [기간]을 눌러야 칸이 풀리고 제목은 칸과 다른 날이다. 뒤 낱말: stuck(눌러도 안 풀림) · two([기간]이 둘) · gray([기간]이 꺼짐). dates-nosearch는 [검색]을 눌러도 제목이 그대로다
    static void AddDatePickers(Form visits, string mode, string record, string from, string to, ComboBox kind, TextBox box, Button search)
    {
        if (mode == ""dates-none"") return;
        var first = Picker(""dtpFrom"", from, 360, mode);
        var last = Picker(""dtpTo"", to, 470, mode);
        first.Enabled = last.Enabled = mode != ""dates-off"" && !mode.StartsWith(""dates-locked"");
        var word = visits.Text.Substring(0, visits.Text.IndexOf(' '));
        var people = visits.Text.Substring(visits.Text.LastIndexOf('-'));
        if (mode.StartsWith(""dates-locked"")) visits.Text = ""2026-12-15     "" + word + "" "" + people;
        for (var i = 0; mode != ""dates-off"" && i < (mode == ""dates-locked-two"" ? 2 : 1); i++)
        {
            var period = new CheckBox { Name = ""chk_period"", Appearance = Appearance.Button, Text = "" period "", Left = 520, Top = 40 + 30 * i, Width = 80, Enabled = mode != ""dates-locked-gray"" };
            period.Click += delegate
            {
                File.AppendAllText(record + "".period-click"", ""1"");
                if (mode != ""dates-locked-stuck"") first.Enabled = last.Enabled = true;
            };
            visits.Controls.Add(period);
        }
        search.Click += delegate
        {
            var days = first.Value.ToString(""yyyy-MM-dd"") + "" ~ "" + last.Value.ToString(""yyyy-MM-dd"");
            File.AppendAllText(record + "".search"", kind.SelectedIndex + ""|"" + box.Text + ""|"" + days + ""\n"");
            if (mode == ""dates-nosearch"") return;
            var later = new Timer { Interval = 200 };
            later.Tick += delegate { later.Stop(); visits.Text = days + ""     "" + word + "" "" + people; };
            later.Start();
        };
        if (mode == ""dates-two"")
        {
            var hidden = Picker(""dtpFrom"", from, 360, mode);
            hidden.Visible = false;
            visits.Controls.Add(hidden);
            // 안 보이는 칸은 핸들을 물어야 창이 생긴다
            hidden.Handle.ToInt64();
        }
        var busy = new Timer { Interval = 100 };
        busy.Tick += delegate { visits.Text += "" .""; };
        EventHandler changed = delegate
        {
            File.WriteAllText(record + "".period"", first.Value.ToString(""yyyy-MM-dd"") + ""~"" + last.Value.ToString(""yyyy-MM-dd""));
            if (first.Value.Date > last.Value.Date) File.WriteAllText(record + "".crossed"", ""1"");
            if (mode == ""dates-lock"") last.Enabled = false;
            if (mode == ""dates-busy"") busy.Start();
            if (mode != ""dates-alert"") return;
            File.WriteAllText(record + "".alert"", ""1"");
            MessageBox.Show(visits, ""range"", ""BIT"");
            File.WriteAllText(record + "".alert-closed"", ""1"");
        };
        first.ValueChanged += changed;
        last.ValueChanged += changed;
        visits.Controls.Add(first);
        visits.Controls.Add(last);
    }

    [STAThread]
    static void Main(string[] a)
    {
        var bare = a.Length == 0;
        if (bare) a = File.ReadAllLines(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, ""args.txt""), Encoding.UTF8);
        string outpatientTitle = a[0], visitsTitle = a[1], chart = a[2], name = a[3], memo = a[4], work = a[5], from = a[6], to = a[7], mode = a[8], record = a[9], unsaved = a[10], notice = a[12], confirmLabel = a[13], otherLabel = a[14], codeFilter = a[15], cancelLabel = a[16];
        if (bare) File.AppendAllText(record + "".started"", Environment.CurrentDirectory + ""\n"");
        var open = mode.StartsWith(""open"");
        if (FakeTools.Has(mode, ""slow"")) FakeTools.Login();

        var outpatient = new Form { Text = outpatientTitle, Width = 640, Height = 420, StartPosition = FormStartPosition.Manual, Left = 20, Top = 20 };
        var chartBox = new TextBox { Name = ""txtChtNum"", Text = chart, Left = 10, Top = 10, Width = 200 };
        var nameLabel = new Label { Name = ""lbPatName"", Text = name, Left = 10, Top = 40, Width = 200 };
        var memoBox = new TextBox { Name = ""txtBilCmt"", Text = memo, Multiline = true, Left = 10, Top = 70, Width = 400, Height = 100 };
        var save = new Button { Name = ""btnBilCmtModify"", Text = ""save"", Left = 10, Top = 180, Width = 100 };
        var workBox = new TextBox { Name = ""dtpWorkDate"", Text = work, Left = 10, Top = 210, Width = 200 };
        save.Click += delegate { File.WriteAllText(record, memoBox.Text, new UTF8Encoding(false)); };
        outpatient.Controls.Add(chartBox);
        outpatient.Controls.Add(nameLabel);
        outpatient.Controls.Add(save);
        if (mode != ""no-memo"") outpatient.Controls.Add(memoBox);
        if (mode != ""no-workdate"") outpatient.Controls.Add(workBox);
        if (mode == ""two-memos"") outpatient.Controls.Add(new TextBox { Name = ""txtBilCmt"", Left = 220, Top = 10, Width = 100 });
        if (mode == ""hidden-memo"") outpatient.Controls.Add(new TextBox { Name = ""txtBilCmt"", Left = 220, Top = 10, Width = 100, Visible = false });
        if (mode == ""read-only-memo"") memoBox.ReadOnly = true;
        if (mode == ""disabled-memo"") memoBox.Enabled = false;
        if (mode.StartsWith(""extras""))
        {
            var words = new string[a.Length - 17];
            Array.Copy(a, 17, words, 0, words.Length);
            FakeChartParts.Add(outpatient, mode, record, words, memoBox);
        }

        var visits = new Form { Text = visitsTitle, Width = 640, Height = 420, StartPosition = FormStartPosition.Manual, Left = 680, Top = 20, ShowInTaskbar = false };
        var combo = new ComboBox { Name = ""cbSch"", DropDownStyle = ComboBoxStyle.DropDownList, Left = 10, Top = 10, Width = 120 };
        combo.Items.Add(""name"");
        combo.Items.Add(a[11]);
        combo.SelectedIndex = mode == ""dates-search"" ? 0 : 1;
        visits.Controls.Add(combo);
        var searchBox = new TextBox { Name = ""txtSch"", Text = mode == ""dates-search"" ? chart : """", Left = 140, Top = 10, Width = 120 };
        visits.Controls.Add(searchBox);
        var search = new Button { Name = ""btnSch"", Text = ""search"", Left = 270, Top = 10, Width = 80 };
        visits.Controls.Add(search);
        visits.Controls.Add(new Panel { Name = ""ctgMain"", Left = 10, Top = 40, Width = 500, Height = 300 });
        if (mode.StartsWith(""dates"")) AddDatePickers(visits, mode, record, from, to, combo, searchBox, search);
        else
        {
            visits.Controls.Add(new TextBox { Name = ""dtpFrom"", Text = from, Left = 360, Top = 10, Width = 100 });
            visits.Controls.Add(new TextBox { Name = ""dtpTo"", Text = to, Left = 470, Top = 10, Width = 100 });
        }
        if (mode == ""code-filter"")
        {
            visits.Controls.Add(new TextBox { Name = ""txtOdrCod"", Text = codeFilter, Left = 520, Top = 40, Width = 80 });
            visits.Controls.Add(new CheckBox { Name = ""chkOdrExcept"", Checked = true, Left = 520, Top = 70, Width = 80 });
        }

        if (open) FakeTools.Add(outpatient, visits, mode, record, a);
        outpatient.Shown += delegate
        {
            if (open) return;
            visits.Show();
            var unsavedMode = mode == ""unsaved"" || mode == ""unsaved-no-confirm"";
            if (unsavedMode || mode == ""view-mode"" || mode == ""view-mode-no-confirm"")
            {
                var label = mode == ""view-mode-no-confirm"" || mode == ""unsaved-no-confirm"" ? otherLabel : confirmLabel;
                var timer = new Timer { Interval = 200 };
                timer.Tick += delegate
                {
                    timer.Stop();
                    var relabel = new Timer { Interval = 50 };
                    relabel.Tick += delegate { RelabelDialogButtons(label, unsavedMode ? cancelLabel : label); };
                    relabel.Start();
                    var answer = unsavedMode ? MessageBox.Show(unsaved, ""BIT"", MessageBoxButtons.OKCancel).ToString() : MessageBox.Show(notice, ""BIT"").ToString();
                    relabel.Stop();
                    File.WriteAllText(record + "".dialog-closed"", answer);
                };
                timer.Start();
            }
        };
        Application.Run(outpatient);
    }
}
";

    private readonly Process? process;

    private FakeBit(string root, Process? process, string record)
    {
        Root = root;
        this.process = process;
        Record = record;
    }

    public const string Chart = "900001";
    public const string Name = "가상환자01";
    public const string Date = "2026-10-27";

    /// <summary>code-filter 모드의 처방코드 칸 글.</summary>
    public const string CodeFilter = "LA358";

    public string Root { get; }

    /// <summary>저장 단추를 누르면 메모 칸 글이 쓰이는 파일.</summary>
    public string Record { get; }

    public static string NewRoot() =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PrecheckTests", Guid.NewGuid().ToString("N"));

    public static FakeBit Start(string mode = "normal", string memo = "", string from = "2026-10-27", string to = "2026-10-27", string workDate = Date)
    {
        var (root, exe, record, arguments) = Make(mode, memo, from, to, workDate);
        var process = Process.Start(new ProcessStartInfo(exe, string.Join(" ", arguments.Select(Quote))) { UseShellExecute = false })
            ?? throw new InvalidOperationException("가짜 비트를 띄우지 못했다");
        return new FakeBit(root, process, record);
    }

    /// <summary>exe만 만들어 두고 켜지 않는다(도우미가 켠다, bit-open AC-19601.1). 버릴 때 그 폴더에서 켜진 것만 끈다.</summary>
    public static FakeBit Prepare(string mode)
    {
        var (root, exe, record, arguments) = Make(mode, "", Date, Date, Date);
        File.WriteAllLines(Path.Combine(Path.GetDirectoryName(exe)!, "args.txt"), arguments);
        return new FakeBit(root, null, record);
    }

    private static (string Root, string Exe, string Record, string[] Arguments) Make(string mode, string memo, string from, string to, string workDate)
    {
        var root = NewRoot();
        var exeFolder = Path.Combine(root, "EXE");
        Directory.CreateDirectory(exeFolder);
        var exe = Path.Combine(exeFolder, "BITDoctorOrder.exe");
        Compile(exe);

        var record = Path.Combine(root, "saved.txt");
        var arguments = new[]
        {
            "외래진료실 ( " + Name + " 환자정보 )",
            "내원내역 " + from + " ~ " + to + " - 1명",
            Chart, Name, memo, workDate, from, to, mode, record, "저장되지 않은 처방이 있습니다. 계속 진행하시겠습니까?", "차트번호",
            "[IP:0.0.0.0]FAKE '" + Name + "' 환자는 '접수' 사용자가 'BITDoctorOrder' 에서 현재 사용중입니다. 조회모드로 전환합니다",
            "확인", "아니요", CodeFilter, "취소",
        }.Concat(mode.StartsWith("open", StringComparison.Ordinal) ? FakeTools.Words : FakeChart.Words).ToArray();
        return (root, exe, record, arguments);
    }

    private static string Quote(string value) => "\"" + value + "\"";

    private static void Compile(string exe)
    {
        using var provider = new CSharpCodeProvider();
        var parameters = new CompilerParameters(new[] { "System.dll", "System.Windows.Forms.dll", "System.Drawing.dll", "Accessibility.dll" }, exe)
        {
            GenerateExecutable = true,
            GenerateInMemory = false,
            IncludeDebugInformation = false,
            CompilerOptions = "/target:winexe /platform:x86",
        };
        var result = provider.CompileAssemblyFromSource(parameters, Code, FakeChart.Code, FakeTools.Code);
        if (result.Errors.HasErrors) throw new InvalidOperationException("가짜 비트 컴파일 실패: " + result.Errors[0]);
    }

    /// <summary>창과 칸이 뜰 때까지 기다린다. 뜨지 않으면 마지막 지문을 돌려준다.</summary>
    public FingerprintResult WaitForWindows(UChartAutomation ui, TimeSpan? wait = null)
    {
        // 막 만든 exe를 처음 띄울 때 GitHub 컴퓨터에서 30초를 넘기도 한다(AC-036.2가 늘 30초에서 포기했다)
        var deadline = DateTime.UtcNow + (wait ?? TimeSpan.FromSeconds(120));
        var last = ui.CheckFingerprint();
        while (!last.Counts.TryGetValue(UiFingerprint.VisitsWindow, out var count) || count != 1 || last.Problems.Contains(UiFingerprint.Process))
        {
            if (DateTime.UtcNow > deadline) return last;
            Thread.Sleep(200);
            last = ui.CheckFingerprint();
        }
        return ui.CheckFingerprint();
    }

    /// <summary>창이 안 떴을 때 남길 글: 가짜 비트가 죽었는지, 떠 있는데 창이 없는지 가른다.</summary>
    public string State => process == null || process.HasExited ? "가짜 비트가 끝남, 코드 " + process?.ExitCode : "가짜 비트는 떠 있음";

    /// <summary>도우미가 켠 가짜 비트: 자리가 이 시험의 임시 폴더인 것만 고른다(진짜 비트는 건드리지 않는다).</summary>
    public List<Process> StartedHere()
    {
        var exe = Path.Combine(Root, "EXE", "BITDoctorOrder.exe");
        return Process.GetProcessesByName("BITDoctorOrder").Where(one =>
        {
            try
            {
                return string.Equals(one.MainModule?.FileName, exe, StringComparison.OrdinalIgnoreCase);
            }
            catch (Exception e) when (e is System.ComponentModel.Win32Exception || e is InvalidOperationException)
            {
                return false;
            }
        }).ToList();
    }

    private static void End(Process process)
    {
        try
        {
            if (!process.HasExited)
            {
                process.Kill();
                process.WaitForExit(10000);
            }
        }
        catch (InvalidOperationException)
        {
        }
        process.Dispose();
    }

    public void Dispose()
    {
        if (process != null) End(process);
        else StartedHere().ForEach(End);
        for (var attempt = 0; attempt < 10; attempt++)
        {
            try
            {
                if (Directory.Exists(Root)) Directory.Delete(Root, true);
                return;
            }
            catch (IOException)
            {
                Thread.Sleep(200);
            }
            catch (UnauthorizedAccessException)
            {
                Thread.Sleep(200);
            }
        }
    }
}

internal sealed class YesConfirm : IInputConfirm
{
    public int Asked;

    public bool Ask(string text, bool noAskOn, TimeSpan timeout, Func<bool> closeRequested, out bool noAskTicked)
    {
        Asked++;
        noAskTicked = false;
        return true;
    }
}

internal sealed class NoProgress : IInputProgress
{
    public void Opening(int total)
    {
    }

    public void Report(int done, int total)
    {
    }
}

internal sealed class ListJournal : IInputJournal
{
    public List<(string VisitKey, JournalState State)> Marks { get; } = new List<(string VisitKey, JournalState State)>();

    public void Mark(InputItem item, JournalState state) => Marks.Add((item.VisitKey, state));

    public JournalState? LastState(InputItem item)
    {
        JournalState? last = null;
        foreach (var mark in Marks)
        {
            if (mark.VisitKey == item.VisitKey) last = mark.State;
        }
        return last;
    }

    public void SaveOriginal(InputItem item, string text)
    {
    }

    public void SaveNoteOriginal(InputItem item, string code, string text)
    {
    }

    public string? LastOriginal(InputItem item) => null;

    public void SaveResults(InputOutcome outcome)
    {
    }
}

/// <summary>진짜 MemoCompare(TASK-16)가 오기 전의 시험용 짝(AC-016.2 규칙).</summary>
internal sealed class ExactMatcher : IMemoMatcher
{
    public MemoMatch Compare(string ours, string? inBit)
    {
        if (inBit == null) return MemoMatch.Unknown;
        if (inBit.Trim().Length == 0) return MemoMatch.Absent;
        return MemoApproval.Matches(inBit, ours) ? MemoMatch.Same : MemoMatch.Different;
    }
}
