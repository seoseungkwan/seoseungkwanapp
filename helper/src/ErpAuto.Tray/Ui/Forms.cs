using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Windows.Forms;
using ErpAuto.Core.Contracts;
using ErpAuto.Uis;
using ErpAuto.Core.Schedule;

namespace ErpAuto.Tray.Ui;

/// <summary>비었을 때 흐린 글이 보이는 글자 칸. 윈도우 기능(EM_SETCUEBANNER)은 새 모양 설정(comctl32 6)이 있어야만 보여서 직접 그린다</summary>
internal sealed class HintBox : TextBox
{
    private const int WmPaint = 0x000F;
    private const int WmPrintClient = 0x0318;

    public string Hint { get; set; } = "";

    protected override void WndProc(ref Message m)
    {
        base.WndProc(ref m);
        if ((m.Msg != WmPaint && m.Msg != WmPrintClient) || TextLength > 0) return;
        using var g = m.Msg == WmPaint ? Graphics.FromHwnd(Handle) : Graphics.FromHdc(m.WParam);
        TextRenderer.DrawText(g, Hint, Font, ClientRectangle, Look.Muted, TextFormatFlags.Left | TextFormatFlags.Top | TextFormatFlags.NoPadding);
    }
}

/// <summary>시안 색(docs/mockups/erp-auto/index.html :root)</summary>
internal static class Look
{
    public static readonly Color Canvas = ColorTranslator.FromHtml("#F7F8FA");
    public static readonly Color Line = ColorTranslator.FromHtml("#E5E7EB");
    public static readonly Color Muted = ColorTranslator.FromHtml("#6B7280");
    public static readonly Color Ink = ColorTranslator.FromHtml("#111827");
    public static readonly Color Accent = ColorTranslator.FromHtml("#2563EB");
    public static readonly Color AccentSoft = ColorTranslator.FromHtml("#EAF1FE");
    public static readonly Color AccentStrong = ColorTranslator.FromHtml("#1D4ED8");
    public static readonly Color Positive = ColorTranslator.FromHtml("#15803D");
    public static readonly Color Negative = ColorTranslator.FromHtml("#C2410C");
    public static readonly Color Warning = ColorTranslator.FromHtml("#B45309");
    public static readonly Font Font = new("맑은 고딕", 9.75f);
    public static readonly Font Bold = new("맑은 고딕", 9.75f, FontStyle.Bold);
    public static readonly Font Small = new("맑은 고딕", 9f);
    public static readonly Font SmallBold = new("맑은 고딕", 9f, FontStyle.Bold);

    public static Color Of(Tone t) => t switch
    {
        Tone.Ok => Positive,
        Tone.Bad => Negative,
        Tone.Warn => Warning,
        _ => Accent,
    };

    /// <summary>알림 줄 바탕</summary>
    public static Color SoftOf(Tone t) => t switch
    {
        Tone.Ok => ColorTranslator.FromHtml("#ECF7EF"),
        Tone.Bad => ColorTranslator.FromHtml("#FDF0EA"),
        Tone.Warn => ColorTranslator.FromHtml("#FDF4E3"),
        _ => AccentSoft,
    };

    public static Label Text(string text, Color? color = null, Font? font = null) =>
        new() { Text = text, AutoSize = true, ForeColor = color ?? Ink, Font = font ?? Font, Margin = new Padding(0, 6, 10, 0) };

    public static Button Button(string text, bool primary = false)
    {
        var b = new Button { Text = text, AutoSize = true, Height = 30, Font = primary ? Bold : Font, FlatStyle = FlatStyle.Flat, Margin = new Padding(0, 0, 8, 0) };
        b.FlatAppearance.BorderColor = primary ? Accent : ColorTranslator.FromHtml("#D1D5DB");
        b.BackColor = primary ? Accent : Color.White;
        b.ForeColor = primary ? Color.White : Ink;
        // 꺼진 파란 단추: 윈도는 글자만 어둡게 바꿔 안 읽힌다 → 바탕도 옅게
        if (primary) b.EnabledChanged += (_, _) =>
        {
            b.BackColor = b.Enabled ? Accent : AccentSoft;
            b.FlatAppearance.BorderColor = b.Enabled ? Accent : AccentSoft;
        };
        return b;
    }

    public static FlowLayoutPanel Row(params Control[] items)
    {
        var p = new FlowLayoutPanel { AutoSize = true, WrapContents = false, FlowDirection = FlowDirection.LeftToRight, Margin = new Padding(0, 4, 0, 4) };
        p.Controls.AddRange(items);
        return p;
    }

    public static Label Lab(string text) => new() { Text = text, Width = 110, Font = Font, ForeColor = ColorTranslator.FromHtml("#374151"), Margin = new Padding(0, 6, 10, 0) };

    public static GroupBox Group(string title, params Control[] rows)
    {
        var g = new GroupBox { Text = title, Font = Bold, Width = 850, AutoSize = true, Padding = new Padding(12, 8, 12, 8), Margin = new Padding(0, 0, 0, 12) };
        var col = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoSize = true, Font = Font };
        col.Controls.AddRange(rows);
        g.Controls.Add(col);
        return g;
    }

    public static IEnumerable<string> Walk(Control c)
    {
        if (!string.IsNullOrEmpty(c.Text)) yield return c.Text;
        if (c is ListView lv)
        {
            foreach (ColumnHeader h in lv.Columns) yield return h.Text;
            foreach (ListViewItem it in lv.Items)
                foreach (ListViewItem.ListViewSubItem s in it.SubItems) yield return s.Text;
        }
        if (c is TabControl tc) foreach (TabPage p in tc.TabPages) yield return p.Text;
        foreach (Control child in c.Controls)
            foreach (var t in Walk(child)) yield return t;
    }
}

/// <summary>설정 창(AC-17014.*, 시안 ① ② ④ ⑤). TrayState만 그리고 UiCommand만 낸다</summary>
public sealed class SettingsForm : Form
{
    public event Action<UiCommand>? Command;

    private readonly TabControl tabs = new() { Dock = DockStyle.Fill, Font = Look.Font };
    private readonly Label uisDot = new() { Text = "●", AutoSize = true, Margin = new Padding(0, 6, 2, 0) };
    private readonly Label uisText = Look.Text("", Look.Muted);
    private readonly Label erpDot = new() { Text = "●", AutoSize = true, Margin = new Padding(0, 6, 2, 0) };
    private readonly Label erpText = Look.Text("", Look.Muted);
    private readonly Label next = new() { AutoSize = true, BackColor = Look.AccentSoft, ForeColor = Look.AccentStrong, Font = Look.Bold, Padding = new Padding(8, 3, 8, 3), Margin = new Padding(40, 2, 0, 0) };
    private readonly Label version = Look.Text("", Look.Muted, Look.Small);

    private readonly CheckBox on = new() { Appearance = Appearance.Button, AutoSize = true, Font = Look.Bold, FlatStyle = FlatStyle.Flat };
    private readonly Label needFirst = Look.Text("", Look.Muted, Look.Small);
    private readonly NumericUpDown hour = new() { Minimum = 0, Maximum = 23, Width = 56 };
    private readonly NumericUpDown minute = new() { Minimum = 0, Maximum = 55, Increment = 5, Width = 56 };
    private readonly CheckBox[] days = Texts.Weekdays.Select(d => new CheckBox { Text = d, Appearance = Appearance.Button, Width = 34, Height = 28, TextAlign = ContentAlignment.MiddleCenter, FlatStyle = FlatStyle.Flat }).ToArray();
    private readonly RadioButton same = new() { Text = Texts.SameDay, AutoSize = true };
    private readonly RadioButton prev = new() { Text = Texts.PrevDay, AutoSize = true, Margin = new Padding(14, 3, 0, 0) };
    private readonly CheckBox missed = new() { Text = Texts.MissedText, AutoSize = true };
    private readonly ComboBox nowDay = new() { DropDownStyle = ComboBoxStyle.DropDownList, Width = 150 };
    private readonly Button fillNow = Look.Button(Texts.FillNow, true);
    // 기간 채우기(AC-17023.1 · 17023.2): 고른 것은 설정에 두지 않는다
    private readonly RadioButton oneDay = new() { Text = Texts.OneDay, AutoSize = true, Checked = true };
    private readonly RadioButton manyDays = new() { Text = Texts.RangeWord, AutoSize = true, Margin = new Padding(14, 3, 0, 0) };
    private readonly ComboBox rangeFrom = new() { DropDownStyle = ComboBoxStyle.DropDownList, Width = 150 };
    private readonly ComboBox rangeTo = new() { DropDownStyle = ComboBoxStyle.DropDownList, Width = 150 };
    private readonly Label rangeInfo = Look.Text("", Look.Muted);
    private readonly Button rangeGo = Look.Button(Texts.RangeGo, true);
    private readonly FlowLayoutPanel dayPanel = new() { FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoSize = true, Margin = Padding.Empty };
    private readonly FlowLayoutPanel rangePanel = new() { FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoSize = true, Margin = Padding.Empty };
    private readonly Button refresh = Look.Button(Texts.RefreshCodes);
    private readonly ComboBox codeSpan = new() { DropDownStyle = ComboBoxStyle.DropDownList, Width = 100, Margin = new Padding(0, 3, 8, 0) };
    private readonly Button allCodes = Look.Button(Texts.AllCodes, true);
    private readonly Button loadCodes = Look.Button(Texts.LoadCodes);
    private readonly Label codesHelp = Look.Text(Texts.CodesHelp, Look.Muted, Look.Small);
    // 알림 줄(AC-17015.12 · 13): 도움 글 자리에 받는 중 · 끝 글
    private readonly Panel notePanel = new() { Width = 836, Height = 40, Margin = new Padding(0, 2, 0, 8), Visible = false };
    private readonly Label note = new() { AutoSize = false, Font = Look.Bold, TextAlign = ContentAlignment.MiddleLeft };
    private readonly Button codesStop = Look.Button(Texts.Stop);
    private readonly Timer noteTimer = new() { Interval = 5000 };

    private readonly Label codesTop = Look.Text("", null, Look.Bold);
    private readonly Label codesAt = Look.Text("", Look.Muted);
    private readonly FlowLayoutPanel codesBody = new() { FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoScroll = true, Width = 836, Height = 330, BorderStyle = BorderStyle.FixedSingle };

    private readonly Label erpPill = Look.Text("", null, Look.Bold);
    private readonly Label erpAt = Look.Text("", Look.Muted);
    private readonly Label uisPill = Look.Text("", null, Look.Bold);
    private readonly Label clinicPill = Look.Text("", null, Look.Bold);
    private readonly Button forget = Look.Button(Texts.ForgetClinic);

    private readonly ListView log = new() { View = View.Details, FullRowSelect = true, Width = 856, Height = 400, HeaderStyle = ColumnHeaderStyle.Nonclickable, BorderStyle = BorderStyle.None };
    private readonly Button retryDay = Look.Button(Texts.RetryDay);

    private TrayState state = new();
    private ErpAutoSettings edit = ErpAutoSettings.Defaults();
    /// <summary>고치기 시작할 때의 설정. [저장]은 이것과 달라진 칸만 바꾼다(그 사이 웹에서 바꾼 것을 덮지 않게)</summary>
    private ErpAutoSettings seen = ErpAutoSettings.Defaults();
    private bool quiet;

    public bool Dirty { get; private set; }
    public IReadOnlyList<string> TabNames => tabs.TabPages.Cast<TabPage>().Select(p => p.Text).ToArray();
    public bool FillNowEnabled => fillNow.Enabled;
    /// <summary>오늘(시험이 바꿔 넣음)</summary>
    public Func<DateTimeOffset> Clock { get; set; } = () => DateTimeOffset.UtcNow;
    public bool RangeOn => manyDays.Checked;
    public string? RangeStart => Picked(rangeFrom);
    public string? RangeEnd => Picked(rangeTo);
    public string RangeInfo => rangeInfo.Text;
    public Color RangeInfoColor => rangeInfo.ForeColor;
    public bool RangeStartEnabled => rangeGo.Enabled;
    public bool RefreshEnabled => refresh.Enabled;
    public bool AllCodesEnabled => allCodes.Enabled;
    public bool CodeSpanEnabled => codeSpan.Enabled;
    /// <summary>전부 가져오기의 기간 고르기(AC-17015.15)</summary>
    public IReadOnlyList<string> CodeSpans => codeSpan.Items.Cast<string>().ToList();
    public string CodeSpan => (string)codeSpan.SelectedItem;
    public void PickCodeSpan(string name) => codeSpan.SelectedItem = name;
    public bool LoadCodesEnabled => loadCodes.Enabled;
    /// <summary>알림 줄 글(없으면 null) · 도움 글(알림 줄이 있으면 null) · 알림 줄의 [멈추기]</summary>
    public string? CodesNoteText => HasNote ? note.Text : null;
    public string? CodesHelpText => HasNote ? null : codesHelp.Text;
    public bool CodesStopVisible => state.CodesRun != null;
    private bool HasNote => state.CodesRun != null || state.CodesNote != null;

    public SettingsForm()
    {
        Text = Texts.Title;
        Font = Look.Font;
        BackColor = Color.White;
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(900, 640);
        ShowInTaskbar = true;

        var status = new FlowLayoutPanel { Dock = DockStyle.Top, Height = 40, BackColor = Look.Canvas, Padding = new Padding(16, 6, 16, 0), WrapContents = false };
        status.Controls.AddRange(new Control[] { uisDot, Look.Text("의사랑", null, Look.Bold), uisText, erpDot, Look.Text("ERP", null, Look.Bold), erpText, next });

        tabs.TabPages.Add(Page(Texts.Tabs[0], AutoTab()));
        tabs.TabPages.Add(Page(Texts.Tabs[1], CodesTab()));
        tabs.TabPages.Add(Page(Texts.Tabs[2], ErpTab()));
        tabs.TabPages.Add(Page(Texts.Tabs[3], LogTab()));

        var export = Look.Button(Texts.Export);
        var import = Look.Button(Texts.Import);
        var save = Look.Button(Texts.Save, true);
        export.Click += (_, _) => DoExport();
        import.Click += (_, _) => DoImport();
        save.Click += (_, _) => ClickSave();
        var foot = new TableLayoutPanel { Dock = DockStyle.Bottom, Height = 54, BackColor = Look.Canvas, ColumnCount = 5, Padding = new Padding(16, 12, 16, 8) };
        foot.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        foot.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        foot.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        foot.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        foot.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        foot.Controls.Add(export, 0, 0);
        foot.Controls.Add(import, 1, 0);
        foot.Controls.Add(version, 3, 0);
        foot.Controls.Add(save, 4, 0);

        Controls.Add(tabs);
        Controls.Add(status);
        Controls.Add(foot);

        hour.ValueChanged += (_, _) => Changed(() => edit.Auto.Hour = (int)hour.Value);
        minute.ValueChanged += (_, _) => Changed(() => edit.Auto.Minute = (int)minute.Value / 5 * 5);
        foreach (var d in days)
        {
            // 평평한 단추 꼴 체크는 켜졌을 때 CheckedBackColor로 칠한다 — BackColor만 바꾸면 켜진 요일이 안 보인다
            d.FlatAppearance.CheckedBackColor = Look.Accent;
            d.FlatAppearance.BorderColor = ColorTranslator.FromHtml("#D1D5DB");
            d.CheckedChanged += (_, _) => { DayLook(d); Changed(() => edit.Auto.Days = days.Select((c, i) => (c, i)).Where(x => x.c.Checked).Select(x => x.i + 1).ToArray()); };
        }
        same.CheckedChanged += (_, _) => Changed(() => edit.Auto.Which = same.Checked ? FillWhich.SameDay : FillWhich.PrevDay);
        missed.CheckedChanged += (_, _) => Changed(() => edit.Auto.Missed = missed.Checked);
        on.Click += (_, _) => ToggleOn();
        forget.Click += (_, _) => ClickForget();
        Ask = text => MessageBox.Show(this, text, Texts.Title, MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) == DialogResult.Yes;
        fillNow.Click += (_, _) => ClickFillNow();
        manyDays.CheckedChanged += (_, _) => ShowMode();
        rangeFrom.SelectedIndexChanged += (_, _) => UpdateRange();
        rangeTo.SelectedIndexChanged += (_, _) => UpdateRange();
        rangeGo.Click += (_, _) => ClickRangeStart();
        refresh.Click += (_, _) => Emit(UiCommand.Of(UiCommandKind.RefreshCodes));
        foreach (var span in Texts.CodeSpans) codeSpan.Items.Add(span.Name);
        codeSpan.SelectedIndex = codeSpan.Items.Count - 1;
        allCodes.Click += (_, _) => ClickAllCodes();
        loadCodes.Click += (_, _) => PickCodesFile();
        codesStop.Click += (_, _) => ClickCodesStop();
        noteTimer.Tick += (_, _) => ShowNote(); // 'n분째'
        retryDay.Click += (_, _) =>
        {
            if (log.SelectedItems.Count == 1 && log.SelectedItems[0].Tag is string day) Emit(new UiCommand { Kind = UiCommandKind.RetryDay, Day = day });
        };
    }

    private static TabPage Page(string title, Control body)
    {
        var p = new TabPage(title) { BackColor = Color.White, Padding = new Padding(18, 14, 18, 10) };
        body.Dock = DockStyle.Fill;
        p.Controls.Add(body);
        return p;
    }

    private static FlowLayoutPanel Column(params Control[] items)
    {
        var c = new FlowLayoutPanel { FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoScroll = true };
        c.Controls.AddRange(items);
        return c;
    }

    private Control AutoTab()
    {
        var dayRow = Look.Row(Look.Lab(Texts.DaysLabel));
        dayRow.Controls.AddRange(days);
        var help = Look.Text(Texts.AutoHelp1 + "\n" + Texts.AutoHelp2, Look.Muted, Look.Small);
        help.MaximumSize = new Size(820, 0);
        return Column(
            Look.Group(Texts.AutoGroup,
                Look.Row(Look.Lab(Texts.OnLabel), on, needFirst),
                Look.Row(Look.Lab(Texts.TimeLabel), hour, Look.Text(Texts.HourUnit), minute, Look.Text(Texts.MinuteUnit)),
                dayRow,
                Look.Row(Look.Lab(Texts.WhichLabel), same, prev),
                Look.Row(Look.Lab(Texts.MissedLabel), missed),
                help),
            Look.Group(Texts.NowGroup, NowRows()));
    }

    /// <summary>'지금 채우기' 묶음: 맨 위 `채울 날`(하루 · 기간), 하루면 날짜 · [지금 채우기], 기간이면 시작 ~ 끝 · [기간 채우기 시작](시안 range.html)</summary>
    private Control[] NowRows()
    {
        dayPanel.Controls.Add(Look.Row(Look.Lab(Texts.DateLabel), nowDay, fillNow));
        dayPanel.Controls.Add(Look.Text(Texts.NowHelp, Look.Muted, Look.Small));
        var help = Look.Text(Texts.RangeHelp1 + "\n" + Texts.RangeHelp2 + "\n" + Texts.RangeHelp3, Look.Muted, Look.Small);
        // 위 '저절로 채우기' 묶음 너비 안에서 줄을 바꾼다(창 900 너비에 가로 막대가 생기지 않게)
        help.MaximumSize = new Size(700, 0);
        rangePanel.Controls.Add(Look.Row(Look.Lab(Texts.RangeWord), rangeFrom, Look.Text(Texts.RangeTilde), rangeTo, rangeInfo));
        rangePanel.Controls.Add(Look.Row(Look.Lab(""), rangeGo));
        rangePanel.Controls.Add(help);
        rangePanel.Visible = false;
        return new Control[] { Look.Row(Look.Lab(Texts.WhichLabel), oneDay, manyDays), dayPanel, rangePanel };
    }

    private Control CodesTab()
    {
        codesHelp.Margin = new Padding(0, 2, 0, 8);
        codesStop.Location = new Point(notePanel.Width - 84, 5);
        codesStop.AutoSize = false;
        codesStop.Size = new Size(76, 30);
        notePanel.Controls.Add(note);
        notePanel.Controls.Add(codesStop);
        return Column(Look.Row(codesTop, codesAt), Look.Row(codeSpan, allCodes, loadCodes, refresh), codesHelp, notePanel, codesBody);
    }

    /// <summary>도움 글 자리의 알림 줄(AC-17015.12 · 13, 시안 ② ~ ⑥)</summary>
    private void ShowNote()
    {
        var run = state.CodesRun;
        var line = state.CodesNote == null ? null : Texts.CodesNoteLine(state.CodesNote);
        note.Text = run != null ? Texts.CodesRunning(run, Clock()) : line?.Text ?? "";
        note.ForeColor = run != null ? Look.AccentStrong : Look.Of(line?.Tone ?? Tone.Accent);
        notePanel.BackColor = run != null ? Look.AccentSoft : Look.SoftOf(line?.Tone ?? Tone.Accent);
        var width = notePanel.Width - 24 - (run != null ? 84 : 0);
        var lines = TextRenderer.MeasureText(note.Text, note.Font, new Size(width, 0), TextFormatFlags.WordBreak).Height;
        notePanel.Height = Math.Max(40, lines + 18);
        note.Bounds = new Rectangle(12, 0, width, notePanel.Height);
        codesStop.Visible = run != null;
        notePanel.Visible = HasNote;
        codesHelp.Visible = !HasNote;
        noteTimer.Enabled = run != null;
    }

    public void ClickAllCodes()
    {
        if (allCodes.Enabled) Emit(new UiCommand { Kind = UiCommandKind.AllCodes, Span = Texts.CodeSpans[codeSpan.SelectedIndex].Days });
    }

    public void ClickCodesStop() => Emit(UiCommand.Of(UiCommandKind.Stop));

    private void PickCodesFile()
    {
        using var dlg = new OpenFileDialog { Filter = Texts.CodesFilter, Title = Texts.LoadCodes };
        if (dlg.ShowDialog(this) == DialogResult.OK) LoadCodes(dlg.FileName);
    }

    /// <summary>사람이 고른 기간별처방통계 엑셀(읽기만, AC-17015.11)</summary>
    public void LoadCodes(string file)
    {
        if (loadCodes.Enabled) Emit(new UiCommand { Kind = UiCommandKind.LoadCodes, File = file });
    }

    private Control ErpTab()
    {
        var open = Look.Button(Texts.OpenErp);
        open.Click += (_, _) => Emit(UiCommand.Of(UiCommandKind.OpenErpWindow));
        return Column(
            Look.Group(Texts.ErpGroup,
                Look.Row(Look.Lab(Texts.StateLabel), erpPill, erpAt),
                Look.Row(Look.Lab(""), open),
                Look.Text(Texts.ErpHelp1 + "\n" + Texts.ErpHelp2, Look.Muted, Look.Small)),
            Look.Group(Texts.UisGroup,
                Look.Row(Look.Lab(Texts.StatLabel), uisPill),
                Look.Text(Texts.UisHelp1 + "\n" + Texts.UisHelp2, Look.Muted, Look.Small)),
            Look.Group(Texts.ClinicGroup,
                Look.Row(Look.Lab(Texts.ClinicLabel), clinicPill, forget),
                Look.Text(Texts.ClinicHelp, Look.Muted, Look.Small)));
    }

    /// <summary>[병원 연결 지우기]: 묻고 나서만(spec uis-helper AC-18102.4)</summary>
    public void ClickForget()
    {
        if (Ask(Texts.ForgetAsk)) Emit(UiCommand.Of(UiCommandKind.ForgetClinic));
    }

    /// <summary>예 · 아니요를 묻는 창. 시험만 바꿔 넣는다</summary>
    public Func<string, bool> Ask { get; set; }

    private Control LogTab()
    {
        var widths = new[] { 110, 120, 140, 160, 320 };
        for (var i = 0; i < Texts.LogHeads.Count; i++) log.Columns.Add(Texts.LogHeads[i], widths[i]);
        retryDay.Visible = false;
        log.SelectedIndexChanged += (_, _) => retryDay.Visible = log.SelectedItems.Count == 1 && log.SelectedItems[0].Tag is string;
        return Column(log, Look.Row(retryDay), Look.Text(Texts.LogNote, Look.Muted, Look.Small));
    }

    private void Changed(Action apply)
    {
        if (quiet) return;
        apply();
        Dirty = true;
    }

    private void Emit(UiCommand c) => Command?.Invoke(c);

    public void SelectTab(int i) => tabs.SelectedIndex = i;
    public int TabIndexNow => tabs.SelectedIndex;
    /// <summary>기타 줄의 ERP 줄 이름 칸 · 그 아래 알림 글(AC-17015.4)</summary>
    public TextBox? EtcBox(string key) => etc.TryGetValue(key, out var row) ? row.Box : null;
    public string EtcNote(string key) => etc[key].Note.Text;

    public void Render(TrayState s)
    {
        state = s;
        quiet = true;
        try
        {
            var u = Texts.UisStatus(s.Uis);
            uisDot.ForeColor = Look.Of(u.Tone);
            uisText.Text = u.Text;
            var e = Texts.ErpStatus(s.Erp);
            erpDot.ForeColor = Look.Of(e.Tone);
            erpText.Text = e.Text;
            next.Text = s.NextLine;
            version.Text = Texts.VersionLine(s.Version);

            if (!Dirty)
            {
                edit = Copy(s.Settings);
                seen = Copy(s.Settings);
            }
            on.Checked = s.Settings.Auto.On && s.CanTurnOn;
            on.Text = on.Checked ? Texts.On : Texts.Off;
            on.BackColor = on.Checked ? Look.Accent : Color.White;
            on.ForeColor = on.Checked ? Color.White : Look.Ink;
            needFirst.Text = s.CanTurnOn ? "" : Texts.NeedFirstNow;
            ShowSettings(edit);

            var today = Ymd.Today(Clock());
            if (nowDay.Items.Count == 0 || (string)nowDay.Items[0] != DayItem(today))
            {
                nowDay.Items.Clear();
                for (var i = 0; i <= Texts.NowMaxBack; i++) nowDay.Items.Add(DayItem(Ymd.AddDays(today, -i)));
                nowDay.SelectedIndex = 0;
            }
            // 창을 다시 열면(숨긴 창에 그림) 하루 · 처음 기간으로(AC-17023.1)
            if (!Visible || rangeFrom.Items.Count == 0 || (string)rangeFrom.Items[0] != DayItem(today)) ResetRange(today);
            if (!Visible) oneDay.Checked = true;
            fillNow.Enabled = !Busy;
            refresh.Enabled = !Busy;
            allCodes.Enabled = !Busy;
            codeSpan.Enabled = !Busy;
            loadCodes.Enabled = !Busy;
            UpdateRange();
            ShowMode();

            codesTop.Text = Texts.CodesTop(s.Codes.Count);
            codesAt.Text = s.CodesFail == null ? Texts.CodesAt(s.CodesAt, s.CodesDays) : Texts.CodesFailed(s.CodesFail);
            codesAt.ForeColor = s.CodesFail == null ? Look.Muted : Look.Negative;
            ShowNote();
            RenderCodes();

            var ep = Texts.ErpPill(s.Erp);
            erpPill.Text = ep.Text;
            erpPill.ForeColor = Look.Of(ep.Tone);
            erpAt.Text = s.ErpCheckedAt == null ? "" : Texts.CheckedAt(s.ErpCheckedAt.Value);
            var up = Texts.UisPill(s.Uis);
            uisPill.Text = up.Text;
            uisPill.ForeColor = Look.Of(up.Tone);
            var cp = Texts.ClinicPill(s.Paired);
            clinicPill.Text = cp.Text;
            clinicPill.ForeColor = Look.Of(cp.Tone);
            forget.Enabled = s.Paired;

            log.BeginUpdate();
            log.Items.Clear();
            foreach (var r in Texts.LogRows(s.Log))
            {
                var it = new ListViewItem(new[] { r.Day, r.When, r.How, r.Result.Text, r.Detail }) { UseItemStyleForSubItems = false, Tag = r.CanRetry ? r.RetryDay : null };
                it.SubItems[3].ForeColor = Look.Of(r.Result.Tone);
                log.Items.Add(it);
            }
            log.EndUpdate();
        }
        finally { quiet = false; }
    }

    private static void DayLook(CheckBox d)
    {
        d.BackColor = Color.White;
        d.ForeColor = d.Checked ? Color.White : Look.Ink;
        d.Font = d.Checked ? Look.Bold : Look.Font;
    }

    private static string DayItem(string ymd) => $"{ymd} ({Texts.Weekdays[Ymd.Weekday(ymd) - 1]})";

    private static string? Picked(ComboBox box) => box.SelectedItem is string item && item.Length >= 10 ? item.Substring(0, 10) : null;

    private static void Pick(ComboBox box, string ymd)
    {
        var i = box.Items.IndexOf(DayItem(ymd));
        if (i < 0)
        {
            box.Items.Add(DayItem(ymd));
            i = box.Items.Count - 1;
        }
        box.SelectedIndex = i;
    }

    /// <summary>오늘부터 62일 전까지, 처음 값은 이달(어제가 든 달) 1일 ~ 어제(AC-17023.2)</summary>
    private void ResetRange(string today)
    {
        foreach (var box in new[] { rangeFrom, rangeTo })
        {
            box.Items.Clear();
            for (var i = 0; i <= RangeRule.BackDays; i++) box.Items.Add(DayItem(Ymd.AddDays(today, -i)));
        }
        var end = RangeRule.DefaultEnd(today);
        Pick(rangeTo, end);
        Pick(rangeFrom, RangeRule.DefaultStart(end));
    }

    private void UpdateRange()
    {
        var today = Ymd.Today(Clock());
        var a = Picked(rangeFrom);
        var b = Picked(rangeTo);
        var ok = RangeRule.IsValid(a, b, today);
        rangeInfo.Text = ok ? Texts.RangeInfo(RangeRule.Count(a!, b!), RxTreats.LineCodes(Texts.CodeSettings(state.Settings.CodesJson))) : Texts.RangeBad;
        rangeInfo.ForeColor = ok ? Look.Muted : Look.Negative;
        rangeGo.Enabled = ok && !Busy;
    }

    /// <summary>채우는 중이거나 코드 전부 가져오기가 도는 중(AC-17015.12 · 17023.3)</summary>
    private bool Busy => state.Phase == TrayPhase.Running || state.CodesRun != null;

    private void ShowMode()
    {
        dayPanel.Visible = !manyDays.Checked;
        rangePanel.Visible = manyDays.Checked;
    }

    /// <summary>`채울 날` 하루(false) · 기간(true)</summary>
    public void PickRange(bool on)
    {
        if (on) manyDays.Checked = true;
        else oneDay.Checked = true;
        ShowMode();
    }

    /// <summary>기간의 시작 · 끝을 고른다(목록에 없으면 더해서)</summary>
    public void PickRange(string start, string end)
    {
        Pick(rangeFrom, start);
        Pick(rangeTo, end);
        UpdateRange();
    }

    public void ClickRangeStart()
    {
        if (!rangeGo.Enabled || RangeStart is not string start || RangeEnd is not string end) return;
        Emit(new UiCommand { Kind = UiCommandKind.FillRange, Day = start, End = end });
    }

    private static ErpAutoSettings Copy(ErpAutoSettings s) => SettingsFile.Parse(SettingsFile.ToJson(s)) ?? ErpAutoSettings.Defaults();

    private void ShowSettings(ErpAutoSettings s)
    {
        var q = quiet;
        quiet = true;
        hour.Value = s.Auto.Hour;
        minute.Value = Math.Min(55, s.Auto.Minute);
        for (var i = 0; i < 7; i++)
        {
            days[i].Checked = s.Auto.Days.Contains(i + 1);
            DayLook(days[i]);
        }
        same.Checked = s.Auto.Which == FillWhich.SameDay;
        prev.Checked = s.Auto.Which == FillWhich.PrevDay;
        missed.Checked = s.Auto.Missed;
        quiet = q;
    }

    /// <summary>지금 그려진 코드 설정(null = 아직 안 그림)</summary>
    private string? codesDrawn;
    private readonly Dictionary<string, (TextBox Box, Label Note)> etc = new();

    /// <summary>코드 칸 하나의 폭. 줄 이름 150 + 두 칸 + 사이 여백이 세로 밀림 막대를 뺀 표 안쪽(817)에 들어가야 가로 밀림 막대가 안 생긴다</summary>
    private const int CodesCol = 312;

    /// <summary>코드 표에 가로 밀림이 생겼나(시험)</summary>
    public bool CodesSpill => codesBody.HorizontalScroll.Visible;

    private void RenderCodes()
    {
        // 상태가 바뀔 때마다 불리므로 코드 설정이 그대로면 다시 그리지 않는다(밀어 둔 자리도 그대로)
        var json = edit.CodesJson ?? "";
        if (codesDrawn == json) return;
        codesDrawn = json;
        var settings = Texts.CodeSettings(json);
        var at = codesBody.AutoScrollPosition;
        codesBody.SuspendLayout();
        codesBody.Controls.Clear();
        etc.Clear();
        var first = true;
        foreach (var sec in Texts.Sections)
        {
            var title = Look.Text(sec.Title, null, Look.Bold);
            title.Margin = new Padding(0, first ? 0 : 14, 0, 2);
            first = false;
            var about = Look.Text(sec.About, Look.Muted, Look.Small);
            about.MaximumSize = new Size(800, 0);
            codesBody.Controls.Add(title);
            codesBody.Controls.Add(about);
            if (sec == Texts.Sections[0]) codesBody.Controls.Add(Look.Text(Texts.RuleAbout, Look.Muted, Look.Small));
            if (sec == Texts.Sections[0])
                codesBody.Controls.Add(Look.Row(Cell(Texts.RowHead, 150), Cell(Texts.CountHead, CodesCol), Cell(Texts.SalesHead, CodesCol)));
            foreach (var r in sec.Rows)
            {
                var row = r.Etc ? Look.Row(EtcCell(r)) : Look.Row(Cell(r.Name, 150));
                if (sec == Texts.Sections[0]) row.Controls.Add(r.Count ? Codes(r, true) : Cell(Texts.NoLine, CodesCol));
                if (r.Sales || sec != Texts.Sections[0]) row.Controls.Add(r.Sales ? Codes(r, false) : Codes(r, true));
                codesBody.Controls.Add(row);
                if (r.Etc) codesBody.Controls.Add(etc[r.Key].Note);
                if (UisSettings.RuleKeys.Contains(r.Key) && UisSettings.Picked(settings, r.Key).Count > 0) codesBody.Controls.Add(RuleRow(r, settings));
            }
        }
        ShowEtcNotes();
        codesBody.ResumeLayout();
        codesBody.AutoScrollPosition = new Point(-at.X, -at.Y);
    }

    /// <summary>`기타1` + ERP 줄 이름 칸(AC-17015.4). 폭은 다른 줄 이름 칸과 같다</summary>
    private Control EtcCell(CodeLine r)
    {
        var name = Cell(r.Name, 42);
        name.Margin = new Padding(0, 4, 2, 0);
        var box = new HintBox { Hint = Texts.EtcHint, Text = Texts.EtcName(edit.CodesJson, r.Key), Width = 106, MaxLength = UisSettings.MaxEtcName, Font = Look.Font, Margin = new Padding(0, 1, 0, 0) };
        box.TextChanged += (_, _) =>
        {
            // 다시 그리지 않는다(커서 · 한글 조합이 끊기지 않게)
            edit.CodesJson = codesDrawn = Texts.WithEtcName(edit.CodesJson, r.Key, box.Text);
            Dirty = true;
            ShowEtcNotes();
        };
        var note = Look.Text("", Look.Warning, Look.Small);
        note.MaximumSize = new Size(800, 0);
        note.Margin = new Padding(0, 0, 0, 6);
        etc[r.Key] = (box, note);
        var cell = Look.Row(name, box);
        cell.Margin = new Padding(0, 0, 10, 0);
        return cell;
    }

    private IReadOnlyList<SettingProblem> ShowEtcNotes()
    {
        var problems = UisSettings.Problems(Texts.CodeSettings(edit.CodesJson));
        foreach (var p in etc)
        {
            p.Value.Note.Text = problems.FirstOrDefault(x => x.Row == p.Key)?.Text ?? "";
            p.Value.Note.Visible = p.Value.Note.Text.Length > 0;
        }
        return problems;
    }

    /// <summary>코드 줄 밑 `같이 있으면 세지 않을 처방`(AC-17024.1, 시안 ②)</summary>
    private Control RuleRow(CodeLine r, UisErpSettings settings)
    {
        const int width = CodesCol * 2 + 10;
        var p = new FlowLayoutPanel { AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, MaximumSize = new Size(width, 0), WrapContents = true, Margin = new Padding(160, 0, 0, 8) };
        p.Controls.Add(RuleText(Texts.RuleHead, Look.Muted));
        var rules = settings.Rules.Where(x => x.Key == r.Key).ToList();
        if (rules.Count == 0) p.Controls.Add(RuleText(Texts.NoRules, Look.Muted));
        foreach (var rule in rules)
        {
            var one = new FlowLayoutPanel { AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, WrapContents = false, Margin = Padding.Empty };
            var code = RuleText(rule.Code, Look.Ink);
            code.Font = Look.SmallBold;
            code.Margin = new Padding(0, 4, 2, 0);
            var line = RuleText(Texts.RuleLine(rule), Look.Muted);
            line.MaximumSize = new Size(400, 0);
            one.Controls.Add(code);
            one.Controls.Add(line);
            var remove = Look.Button(Texts.RemoveRule);
            remove.Font = Look.Small;
            remove.AutoSizeMode = AutoSizeMode.GrowAndShrink;
            remove.Height = 24;
            remove.Margin = new Padding(0, 0, 8, 2);
            remove.Click += (_, _) => RemoveRule(rule);
            one.Controls.Add(remove);
            p.Controls.Add(one);
        }
        p.Controls.Add(rules.Count < UisSettings.MaxRules ? RuleLink(Texts.AddRule, () => OpenRule(r)) : RuleText(Texts.RulesFull, Look.Muted));
        return p;
    }

    private static Label RuleText(string text, Color color)
    {
        var l = Look.Text(text, color, Look.Small);
        l.Margin = new Padding(0, 4, 8, 0);
        return l;
    }

    private static LinkLabel RuleLink(string text, Action click)
    {
        var l = new LinkLabel { Text = text, AutoSize = true, Font = Look.Small, LinkColor = Look.AccentStrong, ActiveLinkColor = Look.AccentStrong, LinkBehavior = LinkBehavior.HoverUnderline, Margin = new Padding(0, 4, 12, 0) };
        l.LinkClicked += (_, _) => click();
        return l;
    }

    private void OpenRule(CodeLine r)
    {
        using var dlg = new RuleForm(r, UisSettings.Picked(Texts.CodeSettings(edit.CodesJson), r.Key), state.Codes);
        if (dlg.ShowDialog(this) == DialogResult.OK && dlg.Rule is RxRule rule) AddRule(rule);
    }

    /// <summary>화면에 보이는 규칙([저장]을 눌러야 파일에 남음)</summary>
    public IReadOnlyList<RxRule> Rules => Texts.CodeSettings(edit.CodesJson).Rules;

    public void AddRule(RxRule rule) => ChangeRules(rules => rules.Concat(new[] { rule }));

    public void RemoveRule(RxRule rule) => ChangeRules(rules => rules.Where(r => r.Id != rule.Id));

    private void ChangeRules(Func<IReadOnlyList<RxRule>, IEnumerable<RxRule>> change)
    {
        // 다듬은 뒤 글자로 둔다(똑같은 규칙 · 21개째는 여기서 빠진다)
        edit.CodesJson = Texts.TidyRules(Texts.WithRules(edit.CodesJson, change));
        Dirty = true;
        RenderCodes();
    }

    private static Label Cell(string text, int width) =>
        new() { Text = text, Width = width, Height = 26, ForeColor = text == Texts.NoLine ? Look.Muted : Look.Ink, Margin = new Padding(0, 4, 10, 0), Font = Look.Font };

    private Control Codes(CodeLine r, bool count)
    {
        var list = Texts.CodesOf(edit.CodesJson, r.Key, count);
        var p = new FlowLayoutPanel { Width = CodesCol, Height = 30, WrapContents = false, Margin = new Padding(0, 0, 10, 0) };
        if (list.Count == 0) p.Controls.Add(Look.Text(Texts.NoCodes, Look.Muted));
        foreach (var chip in Texts.Chips(list))
            p.Controls.Add(new Label { Text = chip, AutoSize = true, BackColor = Look.Canvas, BorderStyle = BorderStyle.FixedSingle, Font = Look.Small, Margin = new Padding(0, 4, 4, 0) });
        var pick = Look.Button(Texts.PickButton);
        pick.Height = 26;
        pick.Click += (_, _) => OpenPicker(r, count);
        p.Controls.Add(pick);
        return p;
    }

    private void OpenPicker(CodeLine r, bool count)
    {
        using var dlg = new CodePickerForm(r.Name, count, state.Codes, Texts.CodesOf(edit.CodesJson, r.Key, count));
        if (dlg.ShowDialog(this) != DialogResult.OK) return;
        PickCodes(r.Key, count, dlg.Picked);
    }

    /// <summary>고르기 창에서 고른 코드를 화면에 넣는다([저장]을 눌러야 파일에 남음)</summary>
    public void PickCodes(string key, bool count, IReadOnlyList<string> codes)
    {
        edit.CodesJson = Texts.WithCodes(edit.CodesJson, key, count, codes);
        Dirty = true;
        RenderCodes();
    }

    private void ToggleOn()
    {
        var want = !(state.Settings.Auto.On && state.CanTurnOn);
        if (want && !state.CanTurnOn)
        {
            needFirst.Text = Texts.NeedFirstNow;
            Render(state);
            return;
        }
        Emit(UiCommand.Of(want ? UiCommandKind.TurnOn : UiCommandKind.TurnOff));
    }

    public void SetHour(int h) => hour.Value = h;

    public void PickNowDay(string ymd)
    {
        var i = nowDay.Items.IndexOf(DayItem(ymd));
        if (i >= 0) nowDay.SelectedIndex = i;
        else
        {
            nowDay.Items.Add(DayItem(ymd));
            nowDay.SelectedIndex = nowDay.Items.Count - 1;
        }
    }

    public void ClickFillNow()
    {
        if (!fillNow.Enabled || nowDay.SelectedItem is not string item) return;
        Emit(new UiCommand { Kind = UiCommandKind.FillNow, Day = item.Substring(0, 10) });
    }

    /// <summary>[저장]. 기타 줄 이름이 틀리면 저장하지 않고 그 줄을 보인다(AC-17015.4)</summary>
    public bool ClickSave()
    {
        if (ShowEtcNotes().FirstOrDefault() is SettingProblem bad)
        {
            SelectTab(1);
            codesBody.ScrollControlIntoView(etc[bad.Row].Note);
            etc[bad.Row].Box.Focus();
            return false;
        }
        var s = Copy(edit);
        s.Auto.On = state.Settings.Auto.On;
        s.ScheduleOwner = state.Settings.ScheduleOwner;
        s.CodesJson = Texts.TidyRules(s.CodesJson);
        seen.CodesJson = Texts.TidyRules(seen.CodesJson);
        Emit(new UiCommand { Kind = UiCommandKind.SaveSettings, Settings = s, Base = seen });
        Dirty = false;
        return true;
    }

    /// <summary>[설정 가져오기]: 맞으면 화면에만 넣는다([저장]을 눌러야 저장). 아니면 false · 아무것도 안 바꿈</summary>
    public bool ApplyImport(byte[] bytes)
    {
        var got = Texts.ImportSettings(bytes, edit);
        if (got == null) return false;
        edit = got;
        ShowSettings(edit);
        RenderCodes();
        Dirty = true;
        return true;
    }

    private void DoImport()
    {
        using var dlg = new OpenFileDialog { Filter = "설정 파일 (*.json)|*.json", FileName = Texts.ExportFileName };
        if (dlg.ShowDialog(this) != DialogResult.OK) return;
        var bytes = Texts.ReadImport(dlg.FileName);
        if (bytes == null || !ApplyImport(bytes)) MessageBox.Show(this, Texts.ImportBad, Texts.Title, MessageBoxButtons.OK, MessageBoxIcon.Warning);
    }

    private void DoExport()
    {
        using var dlg = new SaveFileDialog { Filter = "설정 파일 (*.json)|*.json", FileName = Texts.ExportFileName };
        if (dlg.ShowDialog(this) != DialogResult.OK) return;
        var s = Copy(edit);
        s.CodesJson = Texts.TidyRules(s.CodesJson);
        Emit(new UiCommand { Kind = UiCommandKind.ExportSettings, File = dlg.FileName, Settings = s });
    }

    public IReadOnlyList<string> AllTexts() => Look.Walk(this).ToList();

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (e.CloseReason == CloseReason.UserClosing)
        {
            if (Dirty)
            {
                var a = MessageBox.Show(this, Texts.CloseAsk, Texts.Title, MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question);
                if (a == DialogResult.Cancel)
                {
                    e.Cancel = true;
                    return;
                }
                if (a == DialogResult.Yes)
                {
                    if (!ClickSave())
                    {
                        e.Cancel = true;
                        return;
                    }
                }
                else
                {
                    Dirty = false;
                    Render(state);
                }
            }
            // 닫아도 트레이는 남는다
            e.Cancel = true;
            Hide();
            return;
        }
        base.OnFormClosing(e);
    }
}

/// <summary>코드 고르기 작은 창(AC-17015.3 · 17015.6, 시안 ③)</summary>
public sealed class CodePickerForm : Form
{
    private readonly IReadOnlyList<CodeRow> codes;
    private readonly List<string> picked;
    private readonly int max;
    private readonly string? ban;
    private readonly TextBox search = new() { Width = 360 };
    private readonly Label found = Look.Text("", Look.Muted);
    private readonly ListView list = new() { View = View.Details, CheckBoxes = true, FullRowSelect = true, Width = 488, Height = 230, HeaderStyle = ColumnHeaderStyle.Nonclickable };
    private readonly Button ok = Look.Button("", true);
    private IReadOnlyList<PickRow> rows = Array.Empty<PickRow>();
    private bool quiet;

    public CodePickerForm(string row, bool count, IReadOnlyList<CodeRow> codes, IReadOnlyList<string> picked)
        : this(Texts.PickTitle(row, count), row, codes, picked, Texts.PickMax, null)
    {
    }

    /// <summary>query = 처음 찾을 글, max = 고를 수 있는 수, ban = 목록에 안 보일 코드(규칙의 '이 처방')</summary>
    public CodePickerForm(string title, string query, IReadOnlyList<CodeRow> codes, IReadOnlyList<string> picked, int max, string? ban)
    {
        this.codes = codes;
        this.picked = picked.ToList();
        this.max = max;
        this.ban = ban;
        Text = title;
        Font = Look.Font;
        BackColor = Color.White;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        MinimizeBox = false;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.CenterParent;
        ClientSize = new Size(520, 340);
        var widths = new[] { 30, 110, 200, 140 };
        for (var i = 0; i < Texts.PickHeads.Count; i++) list.Columns.Add(Texts.PickHeads[i], widths[i]);
        var close = Look.Button(Texts.Close);
        close.Click += (_, _) => { DialogResult = DialogResult.Cancel; };
        ok.Click += (_, _) => { DialogResult = DialogResult.OK; };
        search.TextChanged += (_, _) => Search(search.Text);
        list.ItemChecked += (_, e) =>
        {
            if (quiet) return;
            Toggle(e.Item.Index, e.Item.Checked);
        };
        var buttons = new FlowLayoutPanel { FlowDirection = FlowDirection.RightToLeft, Width = 488, Height = 40 };
        buttons.Controls.Add(ok);
        buttons.Controls.Add(close);
        var col = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown, WrapContents = false, Padding = new Padding(14) };
        col.Controls.Add(Look.Row(search, found));
        col.Controls.Add(list);
        col.Controls.Add(buttons);
        Controls.Add(col);
        Search(query);
        search.Text = query;
    }

    public IReadOnlyList<string> Picked => picked;
    public string FoundText => found.Text;
    public string OkText => ok.Text;
    public bool HasRows => rows.Count > 0;
    public bool IsChecked(int index) => list.Items[index].Checked;
    public IReadOnlyList<string> Heads => list.Columns.Cast<ColumnHeader>().Select(c => c.Text).ToArray();

    public void Search(string q)
    {
        rows = Texts.PickRows(codes, q).Where(r => ban == null || !Texts.SameCode(r.Code, ban)).ToList();
        quiet = true;
        list.BeginUpdate();
        list.Items.Clear();
        foreach (var r in rows)
            list.Items.Add(new ListViewItem(new[] { "", r.Manual ? "" : r.Code, r.Name, r.Qty }) { Checked = Has(r.Code) });
        list.EndUpdate();
        quiet = false;
        found.Text = Texts.Found(rows.Count(r => !r.Manual));
        ok.Text = Texts.PickOk(picked.Count);
    }

    private bool Has(string code) => picked.Any(p => Texts.SameCode(p, code));

    public void Toggle(int index) => Toggle(index, !Has(rows[index].Code));

    private void Toggle(int index, bool want)
    {
        var code = rows[index].Code;
        if (want && !Has(code) && picked.Count < max) picked.Add(code);
        if (!want) picked.RemoveAll(p => Texts.SameCode(p, code));
        quiet = true;
        list.Items[index].Checked = Has(code);
        quiet = false;
        ok.Text = Texts.PickOk(picked.Count);
    }

    public IReadOnlyList<string> AllTexts() => Look.Walk(this).ToList();
}

/// <summary>`+ 규칙 넣기` 작은 창(AC-17024.2, 시안 codes-rules.html ③)</summary>
public sealed class RuleForm : Form
{
    private readonly CodeLine row;
    private readonly IReadOnlyList<string> owns;
    private readonly IReadOnlyList<CodeRow> codes;
    private readonly ComboBox own = new() { DropDownStyle = ComboBoxStyle.DropDownList, Width = 340, Margin = new Padding(0, 2, 0, 0) };
    private readonly FlowLayoutPanel chips = new() { AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, MaximumSize = new Size(360, 0), WrapContents = true, Margin = Padding.Empty };
    private readonly CheckBox all = new() { Text = Texts.RuleAll, AutoSize = true, Font = Look.Font, Margin = new Padding(0, 2, 0, 0) };
    private readonly Label help = Look.Text("", Look.Muted, Look.Small);
    private readonly Button ok = Look.Button(Texts.RuleOk, true);
    private List<string> with = new();

    public RuleForm(CodeLine row, IReadOnlyList<string> owns, IReadOnlyList<CodeRow> codes)
    {
        this.row = row;
        this.owns = owns;
        this.codes = codes;
        Text = Texts.RuleTitle(row.Name);
        Font = Look.Font;
        BackColor = Color.White;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        MinimizeBox = false;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.CenterParent;
        AutoSize = true;
        AutoSizeMode = AutoSizeMode.GrowAndShrink;
        foreach (var code in owns)
        {
            var name = codes.FirstOrDefault(c => Texts.SameCode(c.Code, code))?.Name;
            own.Items.Add(string.IsNullOrEmpty(name) ? code : $"{code} ({name})");
        }
        own.SelectedIndexChanged += (_, _) =>
        {
            with.RemoveAll(c => Own != null && Texts.SameCode(c, Own));
            Draw();
        };
        var close = Look.Button(Texts.Close);
        close.Click += (_, _) => { DialogResult = DialogResult.Cancel; };
        ok.Click += (_, _) => { DialogResult = DialogResult.OK; };
        help.MaximumSize = new Size(480, 0);
        var buttons = new FlowLayoutPanel { FlowDirection = FlowDirection.RightToLeft, Width = 484, Height = 38, Margin = new Padding(0, 12, 0, 0) };
        buttons.Controls.Add(ok);
        buttons.Controls.Add(close);
        var col = new FlowLayoutPanel { AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, FlowDirection = FlowDirection.TopDown, WrapContents = false, Padding = new Padding(18, 14, 18, 8) };
        col.Controls.Add(Look.Row(Look.Lab(Texts.RuleOwn), own));
        col.Controls.Add(Look.Row(Look.Lab(Texts.RuleWith), chips));
        col.Controls.Add(Look.Row(Look.Lab(""), all));
        col.Controls.Add(help);
        col.Controls.Add(buttons);
        Controls.Add(col);
        if (owns.Count == 1) own.SelectedIndex = 0;
        Draw();
    }

    private string? Own => own.SelectedIndex < 0 ? null : owns[own.SelectedIndex];

    public IReadOnlyList<string> Owns => own.Items.Cast<string>().ToArray();
    public string HelpText => help.Text;
    public bool CanAdd => ok.Enabled;
    public bool AllEnabled => all.Enabled;

    /// <summary>[넣기]로 넣을 규칙. 두 칸을 다 고르기 전에는 null</summary>
    public RxRule? Rule => Own is string code && with.Count > 0 ? new RxRule(row.Key, code, with.ToArray(), all.Enabled && all.Checked) : null;

    public void PickOwn(int index) => own.SelectedIndex = index;

    public void CheckAll() => all.Checked = true;

    public void PickWith(IReadOnlyList<string> picked)
    {
        with = picked.Where(c => Own == null || !Texts.SameCode(c, Own)).Take(UisSettings.MaxWith).ToList();
        Draw();
    }

    private void Draw()
    {
        chips.SuspendLayout();
        chips.Controls.Clear();
        foreach (var code in with)
            chips.Controls.Add(new Label { Text = code, AutoSize = true, BackColor = Look.Canvas, BorderStyle = BorderStyle.FixedSingle, Font = Look.Small, Margin = new Padding(0, 6, 4, 0) });
        var pick = Look.Button(Texts.PickButton);
        pick.Height = 26;
        pick.Click += (_, _) => OpenPicker();
        chips.Controls.Add(pick);
        chips.ResumeLayout();
        all.Enabled = with.Count > 1;
        if (!all.Enabled) all.Checked = false;
        help.Text = Texts.RuleHelp(row, Own);
        ok.Enabled = Rule != null;
    }

    private void OpenPicker()
    {
        using var dlg = new CodePickerForm(Texts.WithTitle(row.Name), "", codes, with, UisSettings.MaxWith, Own);
        if (dlg.ShowDialog(this) == DialogResult.OK) PickWith(dlg.Picked);
    }

    public IReadOnlyList<string> AllTexts() => Look.Walk(this).ToList();
}

/// <summary>오른쪽 아래 알림(AC-17016.*, 시안 tWait · tRun · tDone · tFail). 초점을 빼앗지 않는다</summary>
public sealed class ToastForm : Form
{
    public event Action<UiCommand>? Command;

    private readonly Label dot = new() { Text = "●", AutoSize = true, Margin = new Padding(0, 2, 4, 0) };
    private readonly Label head = new() { AutoSize = true, Font = Look.Bold, Margin = new Padding(0, 2, 0, 0) };
    private readonly FlowLayoutPanel body = new() { FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoSize = true, Width = 372 };
    private readonly FlowLayoutPanel buttons = new() { FlowDirection = FlowDirection.RightToLeft, Width = 372, Height = 36 };
    private readonly Timer closeTimer = new() { Interval = Texts.DoneCloseMs };
    private readonly List<string> buttonTexts = new();

    public string Head => head.Text;
    public string Body { get; private set; } = "";
    public IReadOnlyList<string> Buttons => buttonTexts;
    public bool AutoClose => closeTimer.Enabled;
    public bool NoActivate => ShowWithoutActivation;
    public Color DotColor => dot.ForeColor;

    public ToastForm()
    {
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        TopMost = true;
        StartPosition = FormStartPosition.Manual;
        BackColor = Color.White;
        Font = Look.Font;
        Width = 400;
        AutoSize = true;
        AutoSizeMode = AutoSizeMode.GrowAndShrink;
        var top = new FlowLayoutPanel { AutoSize = true, Width = 400, Padding = new Padding(14, 10, 14, 8), WrapContents = false };
        top.Controls.Add(dot);
        top.Controls.Add(head);
        var col = new FlowLayoutPanel { FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoSize = true, Padding = new Padding(14, 4, 14, 10) };
        col.Controls.Add(body);
        col.Controls.Add(buttons);
        var all = new FlowLayoutPanel { FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoSize = true, BorderStyle = BorderStyle.FixedSingle };
        all.Controls.Add(top);
        all.Controls.Add(col);
        Controls.Add(all);
        closeTimer.Tick += (_, _) =>
        {
            closeTimer.Stop();
            Hide();
        };
    }

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            const int WS_EX_NOACTIVATE = 0x08000000;
            const int WS_EX_TOOLWINDOW = 0x00000080;
            var cp = base.CreateParams;
            cp.ExStyle |= WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW;
            return cp;
        }
    }

    private void Line(string text, Color? color = null, Font? font = null)
    {
        var l = Look.Text(text, color, font);
        l.MaximumSize = new Size(372, 0);
        body.Controls.Add(l);
    }

    private void AddButton(string text, UiCommandKind kind, bool primary) => AddButton(text, UiCommand.Of(kind), primary);

    private void AddButton(string text, UiCommand command, bool primary)
    {
        var b = Look.Button(text, primary);
        b.Tag = command;
        b.Height = 26;
        b.Click += (_, _) => Command?.Invoke(command);
        buttons.Controls.Add(b);
        buttonTexts.Insert(0, text);
    }

    /// <summary>단추를 누른 것처럼(시험 · 키보드 없는 길)</summary>
    public void Press(string text)
    {
        foreach (var b in buttons.Controls.OfType<Button>().Where(b => b.Text == text))
        {
            if (b.Tag is UiCommand c) Command?.Invoke(c);
        }
    }

    public IReadOnlyList<string> AllTexts() => Look.Walk(this).ToList();

    /// <summary>상태를 그린다. 보일 것이 없으면 false(숨김)</summary>
    public bool Render(TrayState s)
    {
        SuspendLayout();
        body.Controls.Clear();
        buttons.Controls.Clear();
        buttonTexts.Clear();
        closeTimer.Stop();
        Body = "";
        var shown = true;
        switch (s.Phase)
        {
            case TrayPhase.Waiting when s.Wait != null:
                dot.ForeColor = Look.Warning;
                head.Text = Texts.WaitHead(s.Wait.Day);
                Body = Texts.WaitBody;
                Line(Body);
                AddButton(Texts.StartNow, UiCommandKind.StartNow, true);
                AddButton(Texts.SkipToday, UiCommandKind.SkipToday, false);
                break;
            case TrayPhase.Running when s.Run != null && s.Run.How == RunHow.Range && s.Range != null:
                RangeRun(s.Run, s.Range);
                break;
            case TrayPhase.RangeDone when s.Range != null:
                RangeDone(s.Range);
                break;
            case TrayPhase.Running when s.Run != null:
                dot.ForeColor = Look.Accent;
                head.Text = Texts.RunHead(s.Run.Day);
                Steps(s.Run);
                body.Controls.Add(new ProgressBar { Width = 372, Height = 6, Value = Math.Max(0, Math.Min(100, Texts.Progress(s.Run))), Margin = new Padding(0, 8, 0, 4) });
                Body = Texts.RunHelp(s.Run);
                Line(Body, Look.Muted, Look.Small);
                AddButton(Texts.Stop, UiCommandKind.Stop, false);
                break;
            case TrayPhase.Done when s.Done != null:
                dot.ForeColor = Look.Positive;
                head.Text = Texts.DoneHead(s.Done.Day);
                Body = Texts.DoneBody(s.Done);
                Line(Body);
                if (s.Done.ManualCells > 0)
                {
                    body.Controls.Add(Look.Row(Look.Text(Texts.ManualHead(s.Done.ManualCells), Look.Warning), Look.Text(Texts.ManualLine(s.Done.ManualNames))));
                }
                if (s.Done.BlankCells > 0) Line(Texts.BlankLine(s.Done.BlankCells), Look.Warning);
                AddButton(Texts.OpenErpShort, UiCommandKind.OpenErpWindow, true);
                AddButton(Texts.ShowLog, UiCommandKind.Exit, false);
                closeTimer.Start();
                break;
            case TrayPhase.Failed when s.Fail is { Day: "" }:
                // 어느 날을 못 채운 것이 아니라 지금 로그인이 풀려 있다(새 판으로 바뀐 뒤 ERP 창을 다시 열어 봄)
                dot.ForeColor = Look.Negative;
                head.Text = Texts.Title;
                Body = AutoErrors.Now(s.Fail.Code) + ".";
                Line(Body);
                AddButton(Texts.OpenErpShort, UiCommandKind.OpenErpWindow, true);
                break;
            case TrayPhase.Failed when s.Fail != null:
                dot.ForeColor = Look.Negative;
                head.Text = Texts.FailHead(s.Fail.Day);
                Body = Texts.FailBody(s.Fail);
                Line(Body);
                var final = Texts.FailButtons(s.Fail)[0] == Texts.ShowLog;
                AddButton(Texts.RetryNow, UiCommandKind.RetryNow, true);
                if (final) AddButton(Texts.ShowLog, UiCommandKind.Exit, false);
                else AddButton(Texts.SkipToday, UiCommandKind.SkipToday, false);
                break;
            default:
                shown = false;
                break;
        }
        ResumeLayout(true);
        var area = Screen.PrimaryScreen?.WorkingArea ?? new Rectangle(0, 0, 1440, 900);
        Location = new Point(area.Right - Width - 28, area.Bottom - Height - 28);
        return shown;
    }

    private void Steps(RunView run)
    {
        Step(1, run.Step == RunStep.Export, run.Step > RunStep.Export, Texts.ExportStep(run), run.Step == RunStep.Export ? Texts.ExportName(run) : "");
        Step(2, run.Step == RunStep.Plan, run.Step > RunStep.Plan, Texts.PlanStep, "");
        Step(3, run.Step == RunStep.Fill, false, Texts.FillStep, "");
    }

    /// <summary>기간 채우는 중(AC-17023.4, 시안 rangerun): 채우는 중 꼴 + 첫 줄 `날 k/n · 날짜` · `채움 a · 못 함 b`</summary>
    private void RangeRun(RunView run, RangeView r)
    {
        dot.ForeColor = Look.Accent;
        head.Text = Texts.RangeRunHead(r);
        body.Controls.Add(Look.Row(Look.Text(Texts.RangeDayLine(r, run.Day), null, Look.Bold), Look.Text(Texts.RangeCounts(r), Look.Muted)));
        Steps(run);
        body.Controls.Add(new ProgressBar { Width = 372, Height = 6, Value = Texts.RangeProgress(run, r), Margin = new Padding(0, 8, 0, 4) });
        Body = Texts.RangeRunHelp(run, r);
        Line(Body, Look.Muted, Look.Small);
        AddButton(Texts.Stop, UiCommandKind.Stop, false);
    }

    /// <summary>기간 끝(AC-17023.5, 시안 rangedone). 저절로 닫히지 않는다</summary>
    private void RangeDone(RangeView r)
    {
        var bad = r.Failed.Count > 0 || r.NotRun.Count > 0;
        dot.ForeColor = bad ? Look.Warning : Look.Positive;
        head.Text = Texts.RangeDoneHead(r);
        var counts = Look.Row(Look.Text(Texts.RangeFilled(r.Filled), null, Look.Bold));
        if (r.Skipped > 0) counts.Controls.AddRange(new Control[] { Look.Text("·", Look.Muted), Look.Text(Texts.RangeSkipped(r.Skipped)) });
        if (r.Failed.Count > 0) counts.Controls.AddRange(new Control[] { Look.Text("·", Look.Muted), Look.Text(Texts.RangeFailed(r.Failed.Count), Look.Negative) });
        body.Controls.Add(counts);
        foreach (var f in r.Failed.Take(Texts.RangeFailLines))
        {
            var why = Look.Text(AutoErrors.Past(f.Code));
            why.MaximumSize = new Size(280, 0);
            body.Controls.Add(Look.Row(Look.Text(Texts.DayText(f.Day), Look.Negative), why));
        }
        if (r.Failed.Count > Texts.RangeFailLines) Line(Texts.RangeMore(r.Failed.Count - Texts.RangeFailLines), Look.Negative);
        if (r.NotRun.Count > 0) Line(Texts.RangeNotRun(r.NotRun.Count));
        Body = Texts.RangeEnd(r);
        Line(Body);
        AddButton(Texts.OpenErpShort, UiCommandKind.OpenErpWindow, true);
        if (bad) AddButton(Texts.RetryRange, new UiCommand { Kind = UiCommandKind.RetryRange, Days = r.RetryDays }, false);
        AddButton(Texts.ShowLog, UiCommandKind.Exit, false);
    }

    private void Step(int n, bool now, bool done, string text, string sub)
    {
        var mark = new Label { Text = done ? "✓" : n.ToString(), AutoSize = true, Font = Look.Bold, ForeColor = Color.White, BackColor = done ? Look.Positive : now ? Look.Accent : Look.Line, Padding = new Padding(4, 1, 4, 1), Margin = new Padding(0, 4, 8, 0) };
        var row = Look.Row(mark, Look.Text(text, null, now ? Look.Bold : Look.Font));
        if (sub.Length > 0) row.Controls.Add(Look.Text(sub, Look.Muted));
        body.Controls.Add(row);
    }

    /// <summary>[기록 보기]를 누르면(트레이가 설정 창 기록 탭을 연다)</summary>
    public event Action? ShowLogAsked;

    internal void WireShowLog()
    {
        foreach (var b in buttons.Controls.OfType<Button>().Where(b => b.Text == Texts.ShowLog))
            b.Click += (_, _) => ShowLogAsked?.Invoke();
    }
}

/// <summary>
/// ITrayView 구현(spec erp-auto TASK-6): 트레이 아이콘 · 설정 창 · 알림. TrayState만 받아 그리고 UiCommand만 낸다.
/// Show는 아무 스레드에서 불려도 화면 스레드로 옮긴다
/// </summary>
public sealed class TrayView : ITrayView
{
    public event Action<UiCommand>? Command;

    private readonly Control pump = new();
    private readonly NotifyIcon icon = new() { Text = Texts.Title, Icon = SystemIcons.Application };
    private readonly SettingsForm settings = new();
    private readonly ToastForm toast = new();
    private TrayState last = new();
    private TrayPhase shownPhase = TrayPhase.Idle;
    /// <summary>첫 상태(저장한 설정)를 받았나 · 그 전에 창을 열어 달라고 했나</summary>
    private bool ready;
    private bool openAsked;

    public TrayView()
    {
        pump.CreateControl();
        var menu = new ContextMenuStrip();
        menu.Items.Add("설정 열기", null, (_, _) => OpenSettings(0));
        menu.Items.Add("끝내기", null, (_, _) => Command?.Invoke(UiCommand.Of(UiCommandKind.Exit)));
        icon.ContextMenuStrip = menu;
        icon.DoubleClick += (_, _) => OpenSettings(0);
        settings.Command += c => Command?.Invoke(c);
        toast.Command += c =>
        {
            if (c.Kind == UiCommandKind.Exit) return; // [기록 보기] 자리 — 설정 창을 연다
            if (c.Kind == UiCommandKind.SkipToday || c.Kind == UiCommandKind.RetryNow || c.Kind == UiCommandKind.RetryRange) toast.Hide();
            // 기간 끝 · 로그인 필요 알림은 저절로 닫히지 않으니 [ERP 열기]를 누르면 닫는다
            if (c.Kind == UiCommandKind.OpenErpWindow && (shownPhase == TrayPhase.RangeDone || shownPhase == TrayPhase.Failed)) toast.Hide();
            Command?.Invoke(c);
        };
        toast.ShowLogAsked += () =>
        {
            toast.Hide();
            OpenSettings(3);
        };
    }

    private void OpenSettings(int tab)
    {
        settings.Render(last);
        settings.SelectTab(tab);
        settings.Show();
        if (settings.WindowState == FormWindowState.Minimized) settings.WindowState = FormWindowState.Normal;
        settings.Activate();
    }

    public void Open()
    {
        if (pump.InvokeRequired)
        {
            pump.BeginInvoke(new Action(Open));
            return;
        }
        // 저장한 설정을 받기 전에 열면 처음 값이 보이고, 그때 [저장]하면 설정을 덮는다 → 받은 뒤 연다
        if (!ready)
        {
            openAsked = true;
            return;
        }
        // 이미 열려 있으면 보던 탭 · 고치던 것을 그대로 두고 앞으로만 부른다
        if (!settings.Visible) OpenSettings(0);
        else if (settings.WindowState == FormWindowState.Minimized) settings.WindowState = FormWindowState.Normal;
        settings.TopMost = true;
        settings.TopMost = false;
        settings.Activate();
    }

    public void Show(TrayState state)
    {
        if (pump.InvokeRequired)
        {
            pump.BeginInvoke(new Action(() => Show(state)));
            return;
        }
        last = state;
        ready = true;
        if (settings.Visible) settings.Render(state);
        if (openAsked)
        {
            openAsked = false;
            Open();
        }
        if (state.Phase != shownPhase || state.Phase == TrayPhase.Running)
        {
            if (toast.Render(state))
            {
                toast.WireShowLog();
                if (!toast.Visible) toast.Show();
            }
            else toast.Hide();
            shownPhase = state.Phase;
        }
    }

    public void Run()
    {
        // 둘째 트레이는 여기까지 오지 않고 끝난다 → 시계 옆에 죽은 아이콘을 남기지 않게 이제 보인다
        icon.Visible = true;
        Application.Run();
    }

    public void Dispose()
    {
        icon.Visible = false;
        icon.Dispose();
        toast.Dispose();
        settings.Dispose();
        pump.Dispose();
    }
}
