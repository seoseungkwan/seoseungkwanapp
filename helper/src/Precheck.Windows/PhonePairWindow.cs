using System;
using System.Drawing;
using System.Windows.Forms;
using Precheck.Core.Phone;

namespace Precheck.Windows;

/// <summary>
/// 폰 연결 창(spec phone-memo AC-19105.1, 시안 PC ②): 맨 위에 뜨는 윈도 창. 짝 숫자를 크게 보이고 [연결]을 눌러야만 참이다.
/// [취소] · 창 닫기 · Esc · 시간 지남 · 도우미 연결이 끝남(closeRequested)이면 거짓. 기본 단추는 [연결]이다(시안 그대로: 폰 숫자와 맞춰 본 뒤 누르는 창).
/// 글은 PhonePrompt 한 곳에서 오고, 넘겨받은 짝 숫자 · 폰 이름만 보인다. ConfirmWindow와 같은 STA 창 꼴(Sta.Run)이다.
/// 의사랑 도우미는 창 이름 · 아래 설명만 제 글로 바꾼다(spec phone-erp-uis AC-20001.3).
/// </summary>
public sealed class PhonePairWindow : IPhonePairWindow
{
    private const int CloseCheckMs = 250;
    private const int TextWidth = 480;

    private readonly string title;
    private readonly string note;

    public PhonePairWindow(string title = PhonePrompt.PairTitle, string note = PhonePrompt.PairNote)
    {
        this.title = title ?? throw new ArgumentNullException(nameof(title));
        this.note = note ?? throw new ArgumentNullException(nameof(note));
    }

    public bool Ask(string code, string label, TimeSpan timeout, Func<bool> closeRequested)
    {
        if (code == null) throw new ArgumentNullException(nameof(code));
        if (label == null) throw new ArgumentNullException(nameof(label));
        if (closeRequested == null) throw new ArgumentNullException(nameof(closeRequested));
        if (timeout <= TimeSpan.Zero || closeRequested()) return false;
        return Sta.Run(() => ShowHere(code, label, timeout, closeRequested));
    }

    private bool ShowHere(string code, string label, TimeSpan timeout, Func<bool> closeRequested)
    {
        using var form = new PairForm(title, note, code, label);
        using var closeCheck = new Timer { Interval = CloseCheckMs };
        closeCheck.Tick += (sender, e) =>
        {
            if (!closeRequested()) return;
            closeCheck.Stop();
            form.DialogResult = DialogResult.Cancel;
        };
        using var timer = new Timer { Interval = (int)Math.Max(1, Math.Min(int.MaxValue, timeout.TotalMilliseconds)) };
        timer.Tick += (sender, e) =>
        {
            timer.Stop();
            form.DialogResult = DialogResult.Cancel;
        };
        form.Shown += (sender, e) =>
        {
            timer.Start();
            closeCheck.Start();
            form.Activate();
        };
        return form.ShowDialog() == DialogResult.OK;
    }

    private sealed class PairForm : Form
    {
        public PairForm(string title, string note, string code, string label)
        {
            Text = title;
            TopMost = true;
            ShowInTaskbar = true;
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = false;
            AutoSize = true;
            AutoSizeMode = AutoSizeMode.GrowAndShrink;
            Font = new Font("Malgun Gothic", 10f);
            Padding = new Padding(16);

            var layout = new TableLayoutPanel { ColumnCount = 1, AutoSize = true, Dock = DockStyle.Fill };
            layout.Controls.Add(new Label
            {
                Text = PhonePrompt.PairAsk,
                AutoSize = true,
                MaximumSize = new Size(TextWidth, 0),
                Margin = new Padding(0, 0, 0, 8),
                UseMnemonic = false,
            });
            layout.Controls.Add(new Label
            {
                Text = code,
                AutoSize = true,
                Font = new Font("Malgun Gothic", 28f, FontStyle.Bold),
                Margin = new Padding(0, 4, 0, 4),
                UseMnemonic = false,
            });
            layout.Controls.Add(new Label
            {
                Text = label,
                AutoSize = true,
                MaximumSize = new Size(TextWidth, 0),
                ForeColor = SystemColors.GrayText,
                Margin = new Padding(0, 0, 0, 12),
                UseMnemonic = false,
            });
            layout.Controls.Add(new Label
            {
                Text = note,
                AutoSize = true,
                MaximumSize = new Size(TextWidth, 0),
                Margin = new Padding(0, 0, 0, 16),
                UseMnemonic = false,
            });

            var connect = new Button { Text = PhonePrompt.Connect, DialogResult = DialogResult.OK, AutoSize = true, MinimumSize = new Size(96, 32) };
            var cancel = new Button { Text = PhonePrompt.Cancel, DialogResult = DialogResult.Cancel, AutoSize = true, MinimumSize = new Size(96, 32) };
            var buttons = new FlowLayoutPanel
            {
                FlowDirection = FlowDirection.RightToLeft,
                Dock = DockStyle.Fill,
                AutoSize = true,
                WrapContents = false,
            };
            buttons.Controls.Add(connect);
            buttons.Controls.Add(cancel);
            layout.Controls.Add(buttons);
            Controls.Add(layout);

            AcceptButton = connect;
            CancelButton = cancel;
            ActiveControl = connect;
        }
    }
}
