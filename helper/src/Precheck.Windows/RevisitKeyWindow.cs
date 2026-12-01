using System;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Precheck.Core.Revisit;

namespace Precheck.Windows;

/// <summary>
/// 리비짓 열쇠 넣기 창(spec revisit-sync AC-9713.1~9713.3, design.md 3-10·9절, 승인 시안 docs/mockups/revisit-sync ?s=helper).
/// SheetConfirmWindow와 같은 꼴: STA 스레드(Sta.Run) · 맨 위 · 가운데 · 고정 테두리 · 너비 600 · 맑은 고딕, 기본 단추는 [취소](처음 초점·Esc).
/// 칸 논리(병원 번호 읽기·시험 전 [저장] 막힘·칸을 바꾸면 다시 막힘)는 Core RevisitKeyForm, 글은 Core RevisitPrompt에서 온다.
/// [저장]이면 시험이 된 칸 값, [취소]·창 닫기·Esc·10분 동안 아무것도 안 함이면 Cancelled. 열쇠는 결과로만 넘기고 어디에도 적지 않는다.
/// 창이 이미 떠 있으면(다른 도우미 프로세스 포함, 이름 붙은 잠금) 그 창을 앞으로 가져오고 두 번째 부르기는 Cancelled(design.md 9절).
/// </summary>
public sealed class RevisitKeyWindow : IRevisitKeyWindow
{
    /// <summary>열쇠 창이 떠 있는 동안 쥐는 이름 붙은 잠금(윈도 사용자 세션 안).</summary>
    public const string OpenLockName = @"Local\SeoseungkwanPrecheckHelper.Revisit.keyWindow";

    public RevisitWindowResult Show(Func<RevisitCredentials, RevisitTestResult> test, TimeSpan timeout)
    {
        if (test == null) throw new ArgumentNullException(nameof(test));
        if (timeout <= TimeSpan.Zero) return RevisitWindowResult.Cancelled;
        using (var open = TakeOpenLock())
        {
            if (open == null)
            {
                BringOpenWindowForward();
                return RevisitWindowResult.Cancelled;
            }
            return Sta.Run(() => ShowHere(test, timeout));
        }
    }

    /// <summary>창을 만든다(띄우지 않음). 연결 시험은 스레드 풀에서 돈다.</summary>
    public static RevisitKeyDialog CreateForm(Func<RevisitCredentials, RevisitTestResult> test, TimeSpan timeout) =>
        new RevisitKeyDialog(test, timeout, work => ThreadPool.QueueUserWorkItem(_ => work()));

    private static RevisitWindowResult ShowHere(Func<RevisitCredentials, RevisitTestResult> test, TimeSpan timeout)
    {
        using var dialog = CreateForm(test, timeout);
        return dialog.ShowDialog() == DialogResult.OK && dialog.Result.Saved ? dialog.Result : RevisitWindowResult.Cancelled;
    }

    private static IDisposable? TakeOpenLock()
    {
        Mutex mutex;
        try
        {
            mutex = new Mutex(false, OpenLockName);
        }
        catch (Exception e) when (e is UnauthorizedAccessException || e is IOException || e is WaitHandleCannotBeOpenedException)
        {
            return null;
        }
        bool taken;
        try
        {
            taken = mutex.WaitOne(0);
        }
        catch (AbandonedMutexException)
        {
            taken = true;
        }
        if (taken) return new Held(mutex);
        mutex.Dispose();
        return null;
    }

    /// <summary>떠 있는 열쇠 창(제목이 같은 창)을 앞으로. 못 찾으면 아무것도 하지 않는다.</summary>
    private static void BringOpenWindowForward()
    {
        try
        {
            var window = NativeMethods.FindWindow(null, RevisitPrompt.Title);
            if (window == IntPtr.Zero) return;
            if (NativeMethods.IsIconic(window)) NativeMethods.ShowWindow(window, NativeMethods.Restore);
            NativeMethods.SetForegroundWindow(window);
        }
        catch (Exception e) when (e is DllNotFoundException || e is EntryPointNotFoundException)
        {
            // 앞으로 가져오지 못해도 두 번째 부르기는 Cancelled
        }
    }

    private sealed class Held : IDisposable
    {
        private Mutex? mutex;

        public Held(Mutex mutex) { this.mutex = mutex; }

        public void Dispose()
        {
            var held = Interlocked.Exchange(ref mutex, null);
            if (held == null) return;
            try
            {
                held.ReleaseMutex();
            }
            catch (ApplicationException)
            {
                // 다른 스레드가 잡은 잠금은 놓을 수 없다 — 닫기만 한다
            }
            held.Dispose();
        }
    }

    private static class NativeMethods
    {
        public const int Restore = 9;

        [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "FindWindowW")]
        public static extern IntPtr FindWindow(string? className, string windowName);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool IsIconic(IntPtr window);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool ShowWindow(IntPtr window, int command);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool SetForegroundWindow(IntPtr window);
    }
}

/// <summary>
/// 열쇠 넣기 창의 폼(시안 helper 창 차례): 안내 · Client ID 칸 · Client Secret 칸(가림) + [보기]/[숨기기] · 병원 번호 줄 + [고치기] · 숫자 칸 ·
/// [연결 시험] + 결과 줄 · 알림 · [저장] [취소]. 시험이 컨트롤을 보려고 공개한다(누름은 의원 비트 PC 시험).
/// [연결 시험]은 background로 넘겨 창이 굳지 않게 하고, 끝나면 창 스레드로 돌아와 결과를 그린다. 시험 중에는 칸·단추를 잠그고 10분 시계를 멈춘다.
/// </summary>
public sealed class RevisitKeyDialog : Form
{
    public const string ShowText = "보기";
    public const string HideText = "숨기기";
    public const string TestText = "연결 시험";
    public const string SaveText = "저장";
    public const string CancelText = "취소";
    public const string FixText = "고치기";

    private const int TextWidth = 540;

    private static readonly Color Muted = Color.FromArgb(90, 90, 90);
    private static readonly Color Good = Color.FromArgb(0, 122, 61);
    private static readonly Color Bad = Color.FromArgb(178, 34, 34);

    private readonly RevisitKeyForm form = new RevisitKeyForm();
    private readonly Func<RevisitCredentials, RevisitTestResult> test;
    private readonly Action<Action> background;
    private readonly Control numberRow;
    private bool armed;
    private bool fixing;
    private bool syncing;

    public RevisitKeyDialog(Func<RevisitCredentials, RevisitTestResult> test, TimeSpan idle, Action<Action> background)
    {
        this.test = test ?? throw new ArgumentNullException(nameof(test));
        this.background = background ?? throw new ArgumentNullException(nameof(background));
        if (idle <= TimeSpan.Zero) throw new ArgumentOutOfRangeException(nameof(idle));

        Text = RevisitPrompt.Title;
        TopMost = true;
        ShowInTaskbar = true;
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        MinimizeBox = false;
        AutoSize = true;
        AutoSizeMode = AutoSizeMode.GrowAndShrink;
        // 너비 600: 안의 칸은 모두 600 안에 들게 정한 너비라 가장 작은 너비로 600을 둔다(Form의 MaximumSize 높이 0은 창을 납작하게 만든다)
        MinimumSize = new Size(RevisitPrompt.Width, 0);
        Width = RevisitPrompt.Width;
        Font = WindowFont();
        Padding = new Padding(16);

        var layout = new TableLayoutPanel { ColumnCount = 1, AutoSize = true, Dock = DockStyle.Fill };
        layout.Controls.Add(Line(RevisitPrompt.Intro, new Padding(0, 0, 0, 12)));

        layout.Controls.Add(Line(RevisitPrompt.ClientIdLabel, new Padding(0, 0, 0, 4)));
        ClientIdBox = new TextBox { Width = TextWidth, MaxLength = RevisitKeyForm.MaxClientId, Margin = new Padding(0, 0, 0, 12) };
        layout.Controls.Add(ClientIdBox);

        layout.Controls.Add(Line(RevisitPrompt.SecretLabel, new Padding(0, 0, 0, 4)));
        SecretBox = new TextBox { Width = TextWidth - 108, MaxLength = RevisitKeyForm.MaxSecret, UseSystemPasswordChar = true, Margin = new Padding(0, 0, 8, 0) };
        Reveal = new Button { Text = ShowText, AutoSize = true, MinimumSize = new Size(96, 28), Margin = new Padding(0) };
        layout.Controls.Add(Row(new Padding(0, 0, 0, 12), SecretBox, Reveal));

        HospitalLine = new Label { AutoSize = true, MaximumSize = new Size(TextWidth - 108, 0), UseMnemonic = false, Margin = new Padding(0, 6, 8, 0) };
        FixNumber = new Button { Text = FixText, AutoSize = true, MinimumSize = new Size(80, 28), Margin = new Padding(0) };
        layout.Controls.Add(Row(new Padding(0, 0, 0, 4), HospitalLine, FixNumber));

        HospitalBox = new TextBox { Width = 140, MaxLength = 10, Margin = new Padding(0) };
        numberRow = Row(new Padding(0, 0, 0, 8), Line(RevisitPrompt.HospitalLabel, new Padding(0, 6, 8, 0)), HospitalBox);
        layout.Controls.Add(numberRow);

        layout.Controls.Add(new Label { BorderStyle = BorderStyle.Fixed3D, Height = 2, Width = TextWidth, Margin = new Padding(0, 4, 0, 12) });

        Test = new Button { Text = TestText, AutoSize = true, MinimumSize = new Size(96, 30), Margin = new Padding(0, 0, 10, 0) };
        Status = new Label { AutoSize = true, MaximumSize = new Size(TextWidth - 110, 0), UseMnemonic = false, Margin = new Padding(0, 6, 0, 0) };
        layout.Controls.Add(Row(new Padding(0, 0, 0, 12), Test, Status));

        var note = Line(RevisitPrompt.Note, new Padding(0, 0, 0, 16));
        note.ForeColor = Muted;
        layout.Controls.Add(note);

        Save = new Button { Text = SaveText, AutoSize = true, MinimumSize = new Size(96, 32) };
        Cancel = new Button { Text = CancelText, DialogResult = DialogResult.Cancel, AutoSize = true, MinimumSize = new Size(96, 32) };
        var buttons = new FlowLayoutPanel
        {
            FlowDirection = FlowDirection.RightToLeft,
            Dock = DockStyle.Fill,
            AutoSize = true,
            WrapContents = false,
        };
        buttons.Controls.Add(Cancel);
        buttons.Controls.Add(Save);
        layout.Controls.Add(buttons);
        Controls.Add(layout);

        // 기본 단추는 [취소]: 처음 초점과 Esc. [저장]은 시험이 된 뒤에만 열리고 Enter로 눌리지 않는다
        CancelButton = Cancel;
        ActiveControl = Cancel;

        Idle = new System.Windows.Forms.Timer { Interval = Milliseconds(idle) };
        Idle.Tick += (sender, e) => TimeUp();
        Shown += (sender, e) =>
        {
            Arm();
            Activate();
        };

        ClientIdBox.TextChanged += (sender, e) => ClientIdChanged();
        SecretBox.TextChanged += (sender, e) =>
        {
            form.SetSecret(SecretBox.Text);
            Touch();
            Draw();
        };
        HospitalBox.TextChanged += (sender, e) =>
        {
            if (syncing) return;
            form.SetHospitalText(HospitalBox.Text);
            Touch();
            Draw();
        };
        Reveal.Click += (sender, e) => ToggleSecret();
        FixNumber.Click += (sender, e) => StartFix();
        Test.Click += (sender, e) => RunTest();
        Save.Click += (sender, e) => SaveKey();
        Draw();
    }

    public TextBox ClientIdBox { get; }

    public TextBox SecretBox { get; }

    public Button Reveal { get; }

    public Label HospitalLine { get; }

    public Button FixNumber { get; }

    /// <summary>[고치기]·번호를 못 읽었을 때 여는 숫자 칸(리비짓 병원 번호).</summary>
    public TextBox HospitalBox { get; }

    public Button Test { get; }

    /// <summary>시험 결과 줄(시험 전 · 시험 중 · ✓ · ✗). 창 안에만 보인다.</summary>
    public Label Status { get; }

    public Button Save { get; }

    public Button Cancel { get; }

    /// <summary>아무것도 안 하면 창을 닫는 시계(10분). 칸을 바꾸거나 단추를 누르면 다시 센다. 시험 중에는 멈춘다.</summary>
    public System.Windows.Forms.Timer Idle { get; }

    /// <summary>[저장]을 눌렀을 때만 Saved.</summary>
    public RevisitWindowResult Result { get; private set; } = RevisitWindowResult.Cancelled;

    public bool Testing { get; private set; }

    /// <summary>숫자 칸 줄을 보이는가(창을 띄우지 않아도 정한 값).</summary>
    public bool NumberShown { get; private set; }

    /// <summary>[고치기]를 보이는가.</summary>
    public bool FixShown { get; private set; }

    /// <summary>창이 뜰 때 10분 시계를 켠다.</summary>
    public void Arm()
    {
        armed = true;
        if (!Testing) Restart();
    }

    /// <summary>10분이 다 됨: [취소]와 같다.</summary>
    public void TimeUp()
    {
        Idle.Stop();
        Result = RevisitWindowResult.Cancelled;
        DialogResult = DialogResult.Cancel;
    }

    /// <summary>[보기]/[숨기기].</summary>
    public void ToggleSecret()
    {
        SecretBox.UseSystemPasswordChar = !SecretBox.UseSystemPasswordChar;
        Reveal.Text = SecretBox.UseSystemPasswordChar ? ShowText : HideText;
        Touch();
    }

    /// <summary>[고치기]: 지금 번호가 든 숫자 칸을 연다(번호는 그대로라 시험 결과도 그대로).</summary>
    public void StartFix()
    {
        if (Testing) return;
        fixing = true;
        syncing = true;
        try
        {
            HospitalBox.Text = form.Hospital.HasValue ? form.Hospital.Value.ToString(CultureInfo.InvariantCulture) : "";
        }
        finally
        {
            syncing = false;
        }
        Touch();
        Draw();
        if (HospitalBox.CanFocus) HospitalBox.Focus();
    }

    /// <summary>[연결 시험]: 칸이 틀리면 부르지 않고 열쇠 실패 글, 맞으면 background에서 test를 부르고 창 스레드에서 결과를 그린다.</summary>
    public void RunTest()
    {
        if (Testing) return;
        Touch();
        if (!form.CanTest)
        {
            form.Test(test);
            Draw();
            return;
        }
        var credentials = new RevisitCredentials(form.ClientId, form.Secret, form.Hospital!.Value);
        Testing = true;
        Idle.Stop();
        Draw();
        background(() =>
        {
            RevisitTestResult result;
            try
            {
                result = test(credentials) ?? RevisitTestResult.Failure(RevisitErrors.Failed);
            }
            catch (Exception)
            {
                // 시험이 무엇을 던져도 창(과 도우미)이 죽지 않게 실패 글로만 보인다
                result = RevisitTestResult.Failure(RevisitErrors.Failed);
            }
            Post(() => FinishTest(result));
        });
    }

    /// <summary>[저장]: 시험이 된 값만. 아니면 아무것도 하지 않는다(단추가 막혀 있어야 함).</summary>
    public void SaveKey()
    {
        if (Testing || !form.CanSave) return;
        Result = form.Save();
        DialogResult = DialogResult.OK;
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) Idle.Dispose();
        base.Dispose(disposing);
    }

    private void ClientIdChanged()
    {
        form.SetClientId(ClientIdBox.Text);
        if (form.HospitalFromClientId) fixing = false;
        else if (HospitalBox.Text.Trim().Length > 0 && !form.Hospital.HasValue) form.SetHospitalText(HospitalBox.Text);
        Touch();
        Draw();
    }

    private void FinishTest(RevisitTestResult result)
    {
        if (IsDisposed) return;
        // 시험 중에는 칸이 잠겨 값이 그대로다: 같은 값으로 Core 칸 논리에 결과를 넣는다
        form.Test(_ => result);
        Testing = false;
        if (armed) Restart();
        Draw();
    }

    private void Post(Action action)
    {
        if (IsDisposed) return;
        if (!InvokeRequired)
        {
            action();
            return;
        }
        try
        {
            BeginInvoke(action);
        }
        catch (Exception e) when (e is InvalidOperationException || e is ObjectDisposedException)
        {
            // 창이 그새 닫혔다 — 결과는 버린다
        }
    }

    private void Touch()
    {
        if (armed && !Testing) Restart();
    }

    private void Restart()
    {
        Idle.Stop();
        Idle.Start();
    }

    private void Draw()
    {
        HospitalLine.Text = form.HospitalLine;
        NumberShown = !form.HospitalFromClientId || fixing;
        FixShown = !NumberShown;
        numberRow.Visible = NumberShown;
        FixNumber.Visible = FixShown;

        Status.Text = Testing ? RevisitPrompt.Testing : form.StatusLine;
        Status.ForeColor = Testing || form.Result == null ? Muted : form.Result.Ok ? Good : Bad;

        ClientIdBox.Enabled = !Testing;
        SecretBox.Enabled = !Testing;
        HospitalBox.Enabled = !Testing;
        FixNumber.Enabled = !Testing;
        Test.Enabled = !Testing;
        Save.Enabled = !Testing && form.CanSave;
    }

    private static Label Line(string text, Padding margin) => new Label
    {
        Text = text,
        AutoSize = true,
        MaximumSize = new Size(TextWidth, 0),
        Margin = margin,
        UseMnemonic = false,
    };

    private static FlowLayoutPanel Row(Padding margin, params Control[] controls)
    {
        var row = new FlowLayoutPanel { FlowDirection = FlowDirection.LeftToRight, AutoSize = true, WrapContents = false, Margin = margin };
        row.Controls.AddRange(controls);
        return row;
    }

    /// <summary>맑은 고딕(RevisitPrompt.Font). 한국어 이름을 모르는 윈도면 영어 이름으로.</summary>
    private static Font WindowFont()
    {
        var font = new Font(RevisitPrompt.Font, 10f);
        if (font.Name == RevisitPrompt.Font || font.Name == "Malgun Gothic") return font;
        font.Dispose();
        return new Font("Malgun Gothic", 10f);
    }

    private static int Milliseconds(TimeSpan time) => (int)Math.Max(1, Math.Min(int.MaxValue, Math.Ceiling(time.TotalMilliseconds)));
}
