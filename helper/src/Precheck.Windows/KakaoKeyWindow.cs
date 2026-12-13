using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Precheck.Core.Kakao;

namespace Precheck.Windows;

/// <summary>
/// 솔라피 열쇠 넣기 창(spec kakao-alimtalk AC-11313.1, design.md 3-6). RevisitKeyWindow와 같은 꼴: STA 스레드(Sta.Run) · 맨 위 · 가운데 ·
/// 고정 테두리 · 너비 600 · 맑은 고딕, 기본 단추는 [취소](처음 초점·Esc). 칸 논리(시험 전 [저장] 막힘·칸을 바꾸면 다시 막힘)는 Core KakaoKeyForm,
/// 글은 Core KakaoPrompt에서 온다. [저장]이면 시험이 된 칸 값, [취소]·창 닫기·Esc·10분 동안 아무것도 안 함이면 Cancelled.
/// 열쇠·번호는 결과로만 넘기고 어디에도 적지 않는다. 창이 이미 떠 있으면(다른 도우미 프로세스 포함, 이름 붙은 잠금) 그 창을 앞으로 가져오고
/// 두 번째 부르기는 Cancelled다.
/// </summary>
public sealed class KakaoKeyWindow : IKakaoKeyWindow
{
    /// <summary>열쇠 창이 떠 있는 동안 쥐는 이름 붙은 잠금(윈도 사용자 세션 안).</summary>
    public const string OpenLockName = @"Local\SeoseungkwanPrecheckHelper.Kakao.keyWindow";

    public KakaoWindowResult Show(Func<SolapiCredentials, KakaoTestResult> test, TimeSpan timeout)
    {
        if (test == null) throw new ArgumentNullException(nameof(test));
        if (timeout <= TimeSpan.Zero) return KakaoWindowResult.Cancelled;
        using (var open = TakeOpenLock())
        {
            if (open == null)
            {
                BringOpenWindowForward();
                return KakaoWindowResult.Cancelled;
            }
            return Sta.Run(() => ShowHere(test, timeout));
        }
    }

    /// <summary>창을 만든다(띄우지 않음). 시험은 스레드 풀에서 돈다.</summary>
    public static KakaoKeyDialog CreateForm(Func<SolapiCredentials, KakaoTestResult> test, TimeSpan timeout) =>
        new KakaoKeyDialog(test, timeout, work => ThreadPool.QueueUserWorkItem(_ => work()));

    private static KakaoWindowResult ShowHere(Func<SolapiCredentials, KakaoTestResult> test, TimeSpan timeout)
    {
        using var dialog = CreateForm(test, timeout);
        return dialog.ShowDialog() == DialogResult.OK && dialog.Result.Saved ? dialog.Result : KakaoWindowResult.Cancelled;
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
            var window = NativeMethods.FindWindow(null, KakaoPrompt.Title);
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
/// 열쇠 넣기 창의 폼: 안내 · API 열쇠 칸 · 비밀 열쇠 칸(가림) + [보기]/[숨기기] · 보내는 번호 칸 · 시험 번호 칸 · [시험] + 결과 줄 · 알림 · [저장] [취소].
/// 시험이 컨트롤을 보려고 공개한다(누름은 의원 비트 PC 시험). [시험]은 background로 넘겨 창이 굳지 않게 하고, 끝나면 창 스레드로 돌아와
/// 결과를 그린다. 시험 중에는 칸·단추를 잠그고 10분 시계를 멈춘다([취소]는 늘 눌린다).
/// </summary>
public sealed class KakaoKeyDialog : Form
{
    public const string ShowText = "보기";
    public const string HideText = "숨기기";

    private const int TextWidth = 540;

    private static readonly Color Muted = Color.FromArgb(90, 90, 90);
    private static readonly Color Good = Color.FromArgb(0, 122, 61);
    private static readonly Color Bad = Color.FromArgb(178, 34, 34);

    private readonly KakaoKeyForm form = new KakaoKeyForm();
    private readonly Func<SolapiCredentials, KakaoTestResult> test;
    private readonly Action<Action> background;
    private bool armed;

    public KakaoKeyDialog(Func<SolapiCredentials, KakaoTestResult> test, TimeSpan idle, Action<Action> background)
    {
        this.test = test ?? throw new ArgumentNullException(nameof(test));
        this.background = background ?? throw new ArgumentNullException(nameof(background));
        if (idle <= TimeSpan.Zero) throw new ArgumentOutOfRangeException(nameof(idle));

        Text = KakaoPrompt.Title;
        TopMost = true;
        ShowInTaskbar = true;
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        MinimizeBox = false;
        AutoSize = true;
        AutoSizeMode = AutoSizeMode.GrowAndShrink;
        // 너비 600: 안의 칸은 모두 600 안에 들게 정한 너비라 가장 작은 너비로 600을 둔다(Form의 MaximumSize 높이 0은 창을 납작하게 만든다)
        MinimumSize = new Size(KakaoPrompt.Width, 0);
        Width = KakaoPrompt.Width;
        Font = WindowFont();
        Padding = new Padding(16);

        var layout = new TableLayoutPanel { ColumnCount = 1, AutoSize = true, Dock = DockStyle.Fill };
        layout.Controls.Add(Line(KakaoPrompt.Intro, new Padding(0, 0, 0, 12)));

        layout.Controls.Add(Line(KakaoPrompt.ApiKeyLabel, new Padding(0, 0, 0, 4)));
        ApiKeyBox = new TextBox { Width = TextWidth, MaxLength = KakaoKeyForm.MaxKey, Margin = new Padding(0, 0, 0, 12) };
        layout.Controls.Add(ApiKeyBox);

        layout.Controls.Add(Line(KakaoPrompt.SecretLabel, new Padding(0, 0, 0, 4)));
        SecretBox = new TextBox { Width = TextWidth - 108, MaxLength = KakaoKeyForm.MaxKey, UseSystemPasswordChar = true, Margin = new Padding(0, 0, 8, 0) };
        Reveal = new Button { Text = ShowText, AutoSize = true, MinimumSize = new Size(96, 28), Margin = new Padding(0) };
        layout.Controls.Add(Row(new Padding(0, 0, 0, 12), SecretBox, Reveal));

        layout.Controls.Add(Line(KakaoPrompt.SenderLabel, new Padding(0, 0, 0, 4)));
        SenderBox = new TextBox { Width = 200, MaxLength = 20, Margin = new Padding(0, 0, 0, 12) };
        layout.Controls.Add(SenderBox);

        layout.Controls.Add(Line(KakaoPrompt.TestLabel, new Padding(0, 0, 0, 4)));
        NumberBox = new TextBox { Width = 200, MaxLength = 20, Margin = new Padding(0, 0, 0, 8) };
        layout.Controls.Add(NumberBox);

        layout.Controls.Add(new Label { BorderStyle = BorderStyle.Fixed3D, Height = 2, Width = TextWidth, Margin = new Padding(0, 4, 0, 12) });

        Test = new Button { Text = KakaoPrompt.TestButton, AutoSize = true, MinimumSize = new Size(96, 30), Margin = new Padding(0, 0, 10, 0) };
        Status = new Label { AutoSize = true, MaximumSize = new Size(TextWidth - 110, 0), UseMnemonic = false, Margin = new Padding(0, 6, 0, 0) };
        layout.Controls.Add(Row(new Padding(0, 0, 0, 12), Test, Status));

        var note = Line(KakaoPrompt.Note, new Padding(0, 0, 0, 16));
        note.ForeColor = Muted;
        layout.Controls.Add(note);

        Save = new Button { Text = KakaoPrompt.SaveButton, AutoSize = true, MinimumSize = new Size(96, 32) };
        Cancel = new Button { Text = KakaoPrompt.CancelButton, DialogResult = DialogResult.Cancel, AutoSize = true, MinimumSize = new Size(96, 32) };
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

        ApiKeyBox.TextChanged += (sender, e) => Edited(() => form.SetApiKey(ApiKeyBox.Text));
        SecretBox.TextChanged += (sender, e) => Edited(() => form.SetSecret(SecretBox.Text));
        SenderBox.TextChanged += (sender, e) => Edited(() => form.SetSender(SenderBox.Text));
        NumberBox.TextChanged += (sender, e) => Edited(() => form.SetTest(NumberBox.Text));
        Reveal.Click += (sender, e) => ToggleSecret();
        Test.Click += (sender, e) => RunTest();
        Save.Click += (sender, e) => SaveKey();
        Draw();
    }

    public TextBox ApiKeyBox { get; }

    public TextBox SecretBox { get; }

    public Button Reveal { get; }

    /// <summary>보내는 번호 칸(솔라피에 등록한 발신번호). 비우면 카톡만 보내는 열쇠다.</summary>
    public TextBox SenderBox { get; }

    /// <summary>시험 번호 칸(휴대폰). 시험 문자의 받는 번호는 이것 하나뿐이다.</summary>
    public TextBox NumberBox { get; }

    public Button Test { get; }

    /// <summary>시험 결과 줄(시험 전 · 시험 중 · ✓ · ✗). 창 안에만 보인다.</summary>
    public Label Status { get; }

    public Button Save { get; }

    public Button Cancel { get; }

    /// <summary>아무것도 안 하면 창을 닫는 시계(10분). 칸을 바꾸거나 단추를 누르면 다시 센다. 시험 중에는 멈춘다.</summary>
    public System.Windows.Forms.Timer Idle { get; }

    /// <summary>[저장]을 눌렀을 때만 Saved.</summary>
    public KakaoWindowResult Result { get; private set; } = KakaoWindowResult.Cancelled;

    public bool Testing { get; private set; }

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
        Result = KakaoWindowResult.Cancelled;
        DialogResult = DialogResult.Cancel;
    }

    /// <summary>[보기]/[숨기기].</summary>
    public void ToggleSecret()
    {
        SecretBox.UseSystemPasswordChar = !SecretBox.UseSystemPasswordChar;
        Reveal.Text = SecretBox.UseSystemPasswordChar ? ShowText : HideText;
        Touch();
    }

    /// <summary>[시험]: 칸이 틀리면 부르지 않고 채워 달라는 글, 맞으면 background에서 test를 부르고 창 스레드에서 결과를 그린다.</summary>
    public void RunTest()
    {
        if (Testing) return;
        Touch();
        if (!form.CanTest)
        {
            form.Try(test);
            Draw();
            return;
        }
        var credentials = new SolapiCredentials(form.ApiKey, form.Secret);
        Testing = true;
        Idle.Stop();
        Draw();
        background(() =>
        {
            KakaoTestResult result;
            try
            {
                result = test(credentials) ?? KakaoTestResult.Failure(KakaoErrors.Failed);
            }
            catch (Exception)
            {
                // 시험이 무엇을 던져도 창(과 도우미)이 죽지 않게 실패 글로만 보인다
                result = KakaoTestResult.Failure(KakaoErrors.Failed);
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

    private void Edited(Action set)
    {
        set();
        Touch();
        Draw();
    }

    private void FinishTest(KakaoTestResult result)
    {
        if (IsDisposed) return;
        // 시험 중에는 칸이 잠겨 값이 그대로다: 같은 값으로 Core 칸 논리에 결과를 넣는다
        form.Try(_ => result);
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
        Status.Text = Testing ? KakaoPrompt.Testing : form.StatusLine;
        Status.ForeColor = Testing || form.Result == null ? Muted : form.Result.Ok ? Good : Bad;

        ApiKeyBox.Enabled = !Testing;
        SecretBox.Enabled = !Testing;
        SenderBox.Enabled = !Testing;
        NumberBox.Enabled = !Testing;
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

    /// <summary>맑은 고딕(KakaoPrompt.Font). 한국어 이름을 모르는 윈도면 영어 이름으로.</summary>
    private static Font WindowFont()
    {
        var font = new Font(KakaoPrompt.Font, 10f);
        if (font.Name == KakaoPrompt.Font || font.Name == "Malgun Gothic") return font;
        font.Dispose();
        return new Font("Malgun Gothic", 10f);
    }

    private static int Milliseconds(TimeSpan time) => (int)Math.Max(1, Math.Min(int.MaxValue, Math.Ceiling(time.TotalMilliseconds)));
}
