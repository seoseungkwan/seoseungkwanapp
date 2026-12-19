using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using FlaUI.Core.AutomationElements;
using FlaUI.Core.Definitions;
using FlaUI.UIA3;

namespace ErpAuto.Fstat;

/// <summary>
/// 의사랑 통계(FStat) 운전기(design.md 6절). 이름 목록(<see cref="FstatNames"/>)의 보통 단추 · 칸만 UIA 패턴으로 부르고,
/// 표 글은 읽지 않으며, 저장 창으로 부른 쪽이 준 폴더에만 받는다. 멈출 일은 <see cref="Session.CheckStop"/> 하나로 본다
/// </summary>
public sealed class FstatDriver : IFstatDriver, IDisposable
{
    private static readonly TimeSpan FindWait = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan Settle = TimeSpan.FromMilliseconds(700);
    private readonly FstatOptions _o;
    private readonly UIA3Automation _uia = new UIA3Automation();
    private long _lastInputAt;
    private long _lastClickTick;

    public FstatDriver(FstatOptions? options = null)
    {
        _o = options ?? new FstatOptions();
    }

    public long LastInputAt => Interlocked.Read(ref _lastInputAt);
    public event Action<long>? InputSent;

    public FstatCheck Check()
    {
        var f = Locate();
        if (f.Why == "process") return new FstatCheck("none", null, false, f.Why);
        var version = f.Process == null ? null : VersionOf(f.Process);
        if (f.Why == "window") return new FstatCheck("none", version, false, f.Why);
        if (f.Why == "toolbar" || f.Main == null || f.Bar == null) return new FstatCheck("login", version, false, "toolbar");
        var why = Fingerprint(f.Main, f.Bar);
        return new FstatCheck("running", version, why == null, why);
    }

    public string Export(int report, string date, string folder, CancellationToken cancel)
    {
        var r = FstatReports.Of(report);
        var day = ParseDay(date);
        var s = new Session(this, cancel);
        return Guard(s, () =>
        {
            var main = s.Attach();
            s.Step("menu");
            Press(Menu(main, r.Menu));
            Thread.Sleep(300);
            s.Step("tree");
            var before = ById(main, r.Form, TimeSpan.Zero)?.Properties.NativeWindowHandle.ValueOrDefault ?? IntPtr.Zero;
            AutomationElement? form = null;
            // 나무 항목 고르기가 화면이 막 바뀐 참이면 안 먹을 때가 있어 한 번 더 고른다(같은 항목을 다시 고르는 것뿐)
            for (var attempt = 0; attempt < 2 && form == null; attempt++)
            {
                var item = Retry(s, () => main.FindAllDescendants(cf => cf.ByControlType(ControlType.TreeItem))
                    .FirstOrDefault(e => string.Equals(Norm(e.Name), r.Tree, StringComparison.Ordinal)));
                if (item == null || !item.Patterns.SelectionItem.IsSupported) throw new FstatException(FstatCodes.Screen);
                // 같은 종류 창(frmTwoGrid)끼리 바뀔 때 앞 창을 잡지 않게: 항목이 이미 골라져 있지 않았으면 새 창(다른 손잡이)을 기다린다
                var wasSelected = item.Patterns.SelectionItem.Pattern.IsSelected.ValueOrDefault;
                Run(() => item.Patterns.SelectionItem.Pattern.Select());
                Thread.Sleep(300);
                form = Retry(s, () =>
                {
                    var f = ById(main, r.Form, TimeSpan.Zero);
                    if (f == null) return null;
                    return !wasSelected && before != IntPtr.Zero && f.Properties.NativeWindowHandle.ValueOrDefault == before ? null : f;
                });
            }
            s.Step("form");
            if (form == null) throw new FstatException(FstatCodes.Screen);
            Conditions(s, main, form, day);
            s.Step("search");
            Search(s, main);
            s.Step("excel");
            PressPosted(ExcelButton(form, r.Excel));
            return SaveAs(s, folder, r.Lower);
        });
    }

    public string? PickRow(int report, int row, string folder, CancellationToken cancel)
    {
        var r = FstatReports.Of(report);
        if (!r.Lower) throw new ArgumentOutOfRangeException(nameof(report));
        if (row < 0 || row >= RowClicker.Rows) throw new ArgumentOutOfRangeException(nameof(row));
        var s = new Session(this, cancel);
        return Guard(s, () =>
        {
            var main = s.Attach();
            var form = ById(main, r.Form, TimeSpan.Zero) ?? throw new FstatException(FstatCodes.Screen);
            var grid = ById(form, "FGridOne", TimeSpan.Zero) ?? throw new FstatException(FstatCodes.Screen);
            var gridHwnd = grid.Properties.NativeWindowHandle.ValueOrDefault;
            if (gridHwnd == IntPtr.Zero) throw new FstatException(FstatCodes.Screen);
            s.Step("click");
            if (!RowClicker.Click(s.MainHwnd, gridHwnd, row, _o, s.CheckStop, ref _lastClickTick)) return null;
            var at = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            Interlocked.Exchange(ref _lastInputAt, at);
            InputSent?.Invoke(at);
            Thread.Sleep(Settle);
            s.Step("excel");
            PressPosted(ExcelButton(form, r.Excel));
            return SaveAs(s, folder, r.Lower);
        });
    }

    /// <summary>보고서 창의 btnExcel*를 화면 위에서부터 줄 세워 위쪽 표 = 첫째, 아래쪽 표 = 둘째. 일일수입통계(1)는 위쪽만(AC-17011.9)</summary>
    private static AutomationElement ExcelButton(AutomationElement form, FstatGrid grid)
    {
        var until = DateTime.UtcNow + FindWait;
        for (;;)
        {
            var buttons = All(form, "btnExcel")
                .OrderBy(b => b.BoundingRectangle.Top)
                .ToArray();
            var index = grid == FstatGrid.Upper ? 0 : 1;
            if (buttons.Length > index) return buttons[index];
            if (DateTime.UtcNow >= until) throw new FstatException(FstatCodes.Screen);
            Thread.Sleep(100);
        }
    }

    public void Dispose() => _uia.Dispose();

    // ---- 차례 ----

    private T Guard<T>(Session s, Func<T> body)
    {
        try
        {
            return body();
        }
        catch (FstatException e)
        {
            e.Step ??= s.LastStep;
            s.Abort();
            throw;
        }
        catch (Exception e) when (e is not ArgumentException)
        {
            s.Abort();
            throw new FstatException(FstatCodes.Screen) { Step = s.LastStep };
        }
    }

    private static string ParseDay(string date)
    {
        if (!DateTime.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _))
            throw new ArgumentException("날짜 꼴", nameof(date));
        return date;
    }

    /// <summary>화면 지문: 맞으면 null, 아니면 까닭(tree · menus)</summary>
    private static string? Fingerprint(AutomationElement main, AutomationElement bar)
    {
        if (ById(main, "trView", AttachWait) == null) return "tree";
        var names = bar.FindAllChildren().Select(e => Norm(e.Name)).ToArray();
        return FstatNames.Menus.All(m => names.Contains(m)) ? null : "menus";
    }

    private static string Norm(string? name) => FstatNames.Norm(name);

    private static AutomationElement Menu(AutomationElement main, string name)
    {
        FstatNames.CheckMenu(name);
        var bar = ById(main, "toolBar1", FindWait) ?? throw new FstatException(FstatCodes.Screen);
        return bar.FindAllChildren().FirstOrDefault(e => string.Equals(Norm(e.Name), name, StringComparison.Ordinal))
            ?? throw new FstatException(FstatCodes.Screen);
    }

    /// <summary>검색 조건. 단계를 잘게(cond-dura · cond-pickers · cond-oi · cond-cli) 나눠 어디서 멈췄는지 알린다</summary>
    private void Conditions(Session s, AutomationElement main, AutomationElement form, string day)
    {
        s.Step("cond-dura");
        OptionalCombo(main, "cbxDura", "일");
        s.Step("cond-pickers");
        var pickers = DatePickers(main, form);
        foreach (var picker in pickers)
        {
            if (!picker.Patterns.Value.IsSupported) throw new FstatException(FstatCodes.Screen);
            if (string.Equals(picker.Patterns.Value.Pattern.Value.ValueOrDefault, day, StringComparison.Ordinal)) continue; // 이미 그날(FStat은 오늘로 열림)
            TypeDate(picker, day);
        }
        Thread.Sleep(100);
        foreach (var picker in pickers)
        {
            if (!string.Equals(picker.Patterns.Value.Pattern.Value.ValueOrDefault, day, StringComparison.Ordinal))
                throw new FstatException(FstatCodes.DateSet);
        }
        s.Step("cond-oi");
        OptionalCombo(main, "cbxOI", "전체");
        s.Step("cond-cli");
        OptionalCombo(main, "cbxCli", "전체");
    }

    /// <summary>조건 칸이 없거나 꺼져 있으면 건너뛴다(처음 값이 이미 맞음). 있고 켜져 있는데 못 맞추면 SCREEN</summary>
    private static void OptionalCombo(AutomationElement main, string id, string want)
    {
        var combo = ById(main, id, TimeSpan.FromSeconds(1));
        if (combo == null || !combo.IsEnabled || combo.IsOffscreen) return;
        Combo(combo, want);
    }

    /// <summary>
    /// 날짜 칸 고르기: pnlDate 안에 하나 + 밖에 하나면 밖 = 시작 · 안 = 끝. 아니면 보이고 켜진 칸을 (MDI 자식 밖 먼저) 왼쪽부터 —
    /// 둘이면 왼쪽 = 시작 · 오른쪽 = 끝, 하나면 그것만. 0개 · 3개 이상은 SCREEN
    /// </summary>
    private static AutomationElement[] DatePickers(AutomationElement main, AutomationElement form)
    {
        var usable = Pickers(main).Where(p => p.IsEnabled && !p.IsOffscreen).ToArray();
        var panel = ById(main, "pnlDate", TimeSpan.FromSeconds(1));
        if (panel != null && usable.Length == 2)
        {
            var inPanel = Pickers(panel).Where(p => usable.Any(u => u.Equals(p))).ToArray();
            if (inPanel.Length == 1)
            {
                var start = usable.First(p => !p.Equals(inPanel[0]));
                return new[] { start, inPanel[0] };
            }
        }
        var inForm = Pickers(form);
        var outside = usable.Where(p => !inForm.Any(f => f.Equals(p))).ToArray();
        var chosen = (outside.Length > 0 ? outside : usable).OrderBy(p => p.BoundingRectangle.Left).ToArray();
        if (chosen.Length == 1 || chosen.Length == 2) return chosen;
        throw new FstatException(FstatCodes.Screen);
    }

    /// <summary>
    /// 날짜 칸(SysDateTimePick32)에 그 칸에만 가는 키 말로 yyyy-MM-dd를 넣는다: 왼쪽 셋(연 칸으로) · 연 숫자 · 오른쪽 · 월 · 오른쪽 · 일.
    /// UIA Value 쓰기는 WinForms 날짜 칸이 조용히 무시한다(이 PC 12:3x). 넣은 뒤 다시 읽어 견주는 것은 부른 쪽이 한다
    /// </summary>
    private static void TypeDate(AutomationElement picker, string day)
    {
        var hwnd = picker.Properties.NativeWindowHandle.ValueOrDefault;
        if (hwnd == IntPtr.Zero || Native.ClassOf(hwnd).IndexOf("SysDateTimePick32", StringComparison.Ordinal) < 0) throw new FstatException(FstatCodes.DateSet);
        var parts = day.Split('-');
        for (var i = 0; i < 3; i++) Native.Key(hwnd, Native.VK_LEFT);
        Native.Chars(hwnd, parts[0]);
        Native.Key(hwnd, Native.VK_RIGHT);
        Native.Chars(hwnd, parts[1]);
        Native.Key(hwnd, Native.VK_RIGHT);
        Native.Chars(hwnd, parts[2]);
    }

    private static void Combo(AutomationElement? combo, string want)
    {
        if (combo == null) throw new FstatException(FstatCodes.Screen);
        if (ComboText(combo) == want) return;
        try { combo.AsComboBox().Select(want); }
        catch (Exception e) when (e is not FstatException) { throw new FstatException(FstatCodes.Screen); }
        if (ComboText(combo) != want) throw new FstatException(FstatCodes.Screen);
    }

    private static string ComboText(AutomationElement combo)
    {
        if (combo.Patterns.Value.IsSupported) return combo.Patterns.Value.Pattern.Value.ValueOrDefault ?? "";
        if (combo.Patterns.Selection.IsSupported)
        {
            var picked = combo.Patterns.Selection.Pattern.Selection.ValueOrDefault;
            if (picked != null && picked.Length > 0) return picked[0].Name ?? "";
        }
        return "";
    }

    /// <summary>btnSearch → frmSearch가 떴다 닫히고 btnSearch가 다시 켜지면 끝(U5)</summary>
    private void Search(Session s, AutomationElement main)
    {
        var button = ById(main, "btnSearch", FindWait) ?? throw new FstatException(FstatCodes.Screen);
        Press(button);
        var started = DateTime.UtcNow;
        var busySeen = false;
        for (;;)
        {
            s.CheckStop();
            var busy = !button.IsEnabled || s.SearchWindowOpen();
            busySeen |= busy;
            if (!busy && (busySeen || DateTime.UtcNow - started > TimeSpan.FromSeconds(1.5))) return;
            Thread.Sleep(50);
        }
    }

    /// <summary>우리가 연 저장 창에 전체 경로를 넣고, 다시 읽어 같고 사람 입력이 없을 때만 저장(AC-17011.10)</summary>
    private string SaveAs(Session s, string folder, bool lower)
    {
        if (!Directory.Exists(folder)) throw new FstatException(FstatCodes.Save);
        var dialog = s.WaitSaveDialog(lower);
        var name = ById(dialog, FstatNames.FileName, FindWait, ControlType.Edit) ?? throw new FstatException(FstatCodes.Window);
        var path = Path.Combine(folder, Guid.NewGuid().ToString("N").Substring(0, 12) + ".xls");
        s.Target = path;
        var baseline = unchecked((uint)Environment.TickCount);
        s.Step("save-name");
        // 저장 창은 뜬 뒤 미리 든 이름을 늦게 채운다. 가라앉은 뒤 넣고, 잠깐 뒤 다시 읽는다
        Thread.Sleep(1000);
        SetFileName(name, path);
        Thread.Sleep(300);
        if (!string.Equals(name.Patterns.Value.Pattern.Value.ValueOrDefault, path, StringComparison.Ordinal))
            throw new FstatException(FstatCodes.Save);
        var last = _o.LastInputTick();
        if (last != 0 && unchecked((int)(last - baseline)) > 0) throw new FstatException(FstatCodes.Save);
        s.Step("save-press");
        PressPosted(ById(dialog, FstatNames.SaveButton, FindWait, ControlType.Button));
        var until = DateTime.UtcNow + _o.SaveWait;
        long size = -1;
        var stableSince = DateTime.MaxValue;
        while (DateTime.UtcNow < until)
        {
            // 저장 중 백업 알림이 뜨면 기다린 만큼 저장 기다림도 늘린다(AC-17011.13)
            until += s.WaitBackup();
            s.CheckStop(afterSave: true);
            if (!Native.Alive(s.DialogHwnd) && File.Exists(path))
            {
                var now = new FileInfo(path).Length;
                if (now != size) { size = now; stableSince = DateTime.UtcNow; }
                else if (DateTime.UtcNow - stableSince >= TimeSpan.FromSeconds(1) && Readable(path))
                {
                    s.Done();
                    return path;
                }
            }
            Thread.Sleep(100);
        }
        throw new FstatException(FstatCodes.Save);
    }

    /// <summary>
    /// 파일 이름 칸(1001 Edit ⊂ ComboBox ⊂ ComboBoxEx32)에 경로를 넣는다. 글만 바꾸면 저장 창은 미리 든 이름을 그대로 쓰므로
    /// 사람이 칠 때 가는 알림(CBN_EDITCHANGE)을 콤보 → 그 부모로 함께 보낸다
    /// </summary>
    private static void SetFileName(AutomationElement name, string path)
    {
        var edit = name.Properties.NativeWindowHandle.ValueOrDefault;
        if (edit == IntPtr.Zero) throw new FstatException(FstatCodes.Save);
        name.Patterns.Value.Pattern.SetValue(path);
        var combo = Native.GetParent(edit);
        var comboEx = combo == IntPtr.Zero ? IntPtr.Zero : Native.GetParent(combo);
        if (combo != IntPtr.Zero && comboEx != IntPtr.Zero)
        {
            Native.SendMessage(comboEx, Native.WM_COMMAND, Native.MakeWParam(Native.GetDlgCtrlID(combo), Native.CBN_EDITCHANGE), combo);
            var host = Native.GetParent(comboEx);
            if (host != IntPtr.Zero)
                Native.SendMessage(host, Native.WM_COMMAND, Native.MakeWParam(Native.GetDlgCtrlID(comboEx), Native.CBN_EDITCHANGE), comboEx);
        }
    }

    private static bool Readable(string path)
    {
        try
        {
            using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read);
            return true;
        }
        catch (IOException) { return false; }
        catch (UnauthorizedAccessException) { return false; }
    }

    // ---- 찾기 · 누르기 ----

    /// <summary>날짜 칸: AutomationId dateTimePicker* 이거나 창 종류가 SysDateTimePick32인 것</summary>
    private static AutomationElement[] Pickers(AutomationElement parent) =>
        parent.FindAllDescendants().Where(e =>
        {
            var id = e.Properties.AutomationId.ValueOrDefault;
            var cls = e.Properties.ClassName.ValueOrDefault ?? "";
            return FstatNames.Matches(id, "dateTimePicker") || cls.IndexOf("SysDateTimePick32", StringComparison.Ordinal) >= 0;
        }).ToArray();

    /// <summary>이름으로 찾기. 꼭 같은 이름이 없으면 같은 이름 + 숫자도 본다(의원 PC의 dateTimePicker# · btnExcel# 꼴)</summary>
    private static AutomationElement? ById(AutomationElement parent, string id, TimeSpan wait, ControlType? type = null)
    {
        FstatNames.Check(id);
        var until = DateTime.UtcNow + wait;
        var loose = !id.All(char.IsDigit);
        for (;;)
        {
            var found = type is ControlType t
                ? parent.FindFirstDescendant(cf => cf.ByAutomationId(id).And(cf.ByControlType(t)))
                : parent.FindFirstDescendant(cf => cf.ByAutomationId(id));
            if (found == null && loose)
                found = parent.FindAllDescendants().FirstOrDefault(e =>
                    FstatNames.Matches(e.Properties.AutomationId.ValueOrDefault, id) && (type == null || e.ControlType == type));
            if (found != null || DateTime.UtcNow >= until) return found;
            Thread.Sleep(100);
        }
    }

    private static AutomationElement[] All(AutomationElement parent, string id)
    {
        FstatNames.Check(id);
        if (!id.All(char.IsDigit))
            return parent.FindAllDescendants().Where(e => FstatNames.Matches(e.Properties.AutomationId.ValueOrDefault, id)).ToArray();
        return parent.FindAllDescendants(cf => cf.ByAutomationId(id));
    }

    private static T? Retry<T>(Session s, Func<T?> find) where T : class
    {
        var until = DateTime.UtcNow + FindWait;
        for (;;)
        {
            T? found;
            try { found = find(); }
            catch (Exception e) when (e is not FstatException && e is not InvalidOperationException) { found = null; } // 바뀌는 중인 화면(사라진 요소)
            if (found != null || DateTime.UtcNow >= until) return found;
            s.CheckStop();
            Thread.Sleep(100);
        }
    }

    /// <summary>Invoke. 모달 창을 여는 단추는 Invoke가 돌아오지 않을 수 있어 따로 부르고 잠깐만 기다린다</summary>
    private static void Press(AutomationElement? element)
    {
        if (element == null || !element.Patterns.Invoke.IsSupported) throw new FstatException(FstatCodes.Screen);
        Run(() => element.Patterns.Invoke.Pattern.Invoke());
    }

    /// <summary>모달 창을 열거나 닫는 단추(엑셀 · 사유 창 확인 · 저장 · 덮어쓰기 아니요): UIA Invoke는 창이 닫힐 때까지 FStat 쪽 UIA를 막으므로, 같은 '단추 누름' 말(BM_CLICK)을 놓고 바로 돌아온다</summary>
    private static void PressPosted(AutomationElement? element)
    {
        if (element == null || !element.Patterns.Invoke.IsSupported) throw new FstatException(FstatCodes.Screen);
        var hwnd = element.Properties.NativeWindowHandle.ValueOrDefault;
        if (hwnd == IntPtr.Zero || !Native.PostMessage(hwnd, Native.BM_CLICK, IntPtr.Zero, IntPtr.Zero)) throw new FstatException(FstatCodes.Screen);
    }

    private static void Run(Action action)
    {
        var task = Task.Run(action);
        task.ContinueWith(t => _ = t.Exception, TaskContinuationOptions.OnlyOnFaulted);
        try { task.Wait(TimeSpan.FromSeconds(1)); }
        catch (AggregateException) { throw new FstatException(FstatCodes.Screen); }
    }

    private static readonly TimeSpan AttachWait = TimeSpan.FromSeconds(3);

    private sealed class Found
    {
        public Process? Process;
        public IntPtr Hwnd;
        public AutomationElement? Main;
        public AutomationElement? Bar;
        /// <summary>못 붙은 까닭: process · window · toolbar (붙었으면 null)</summary>
        public string? Why;
    }

    /// <summary>FStat 프로세스(켜진 콘솔 세션 먼저 · 내 세션 · 나머지)에서 toolBar1을 품은 맨 위 창을 찾는다.
    /// MainWindowHandle은 잠깐 뜬 창(frmSearch 등)일 수 있어 맨 위 창을 다 본다</summary>
    private Found Locate()
    {
        var console = (int)Native.WTSGetActiveConsoleSessionId();
        var own = Process.GetCurrentProcess().SessionId;
        var processes = Process.GetProcessesByName(_o.ProcessName)
            .OrderBy(p => p.SessionId == console ? 0 : p.SessionId == own ? 1 : 2)
            .ToArray();
        if (processes.Length == 0) return new Found { Why = "process" };
        var anyWindow = false;
        foreach (var wait in new[] { TimeSpan.Zero, AttachWait })
        {
            foreach (var p in processes)
            {
                p.Refresh();
                var windows = Native.TopWindows(p.Id);
                if (p.MainWindowHandle != IntPtr.Zero && !windows.Contains(p.MainWindowHandle)) windows.Add(p.MainWindowHandle);
                anyWindow |= windows.Count > 0;
                foreach (var hwnd in windows)
                {
                    try
                    {
                        var main = _uia.FromHandle(hwnd);
                        var bar = ById(main, "toolBar1", wait);
                        if (bar != null) return new Found { Process = p, Hwnd = hwnd, Main = main, Bar = bar };
                    }
                    catch (Exception e) when (e is not InvalidOperationException) { }
                }
            }
        }
        return new Found { Process = processes[0], Why = anyWindow ? "toolbar" : "window" };
    }

    private static string? VersionOf(Process process)
    {
        try
        {
            var file = process.MainModule?.FileName;
            return file == null ? null : FileVersionInfo.GetVersionInfo(file).FileVersion;
        }
        catch (Exception) { return null; }
    }

    /// <summary>회차 하나(보고서 하나)의 멈추기 규칙</summary>
    private sealed class Session
    {
        private readonly FstatDriver _d;
        private readonly CancellationToken _cancel;
        private DateTime _deadline;
        private int _pid;
        public IntPtr MainHwnd { get; private set; }
        public IntPtr DialogHwnd { get; private set; }
        private AutomationElement? _dialog;
        public string? Target { get; set; }

        public Session(FstatDriver d, CancellationToken cancel)
        {
            _d = d;
            _cancel = cancel;
            _deadline = DateTime.UtcNow + d._o.ReportLimit;
        }

        /// <summary>마지막으로 들어간 단계 이름(실패 알림용, 정해 둔 낱말)</summary>
        public string LastStep { get; private set; } = "attach";

        public AutomationElement Attach()
        {
            CheckCancel();
            var f = _d.Locate();
            if (f.Why != null || f.Process == null || f.Main == null || f.Bar == null)
                throw new FstatException(FstatCodes.Login) { Step = "attach-" + (f.Why ?? "toolbar") };
            _pid = f.Process.Id;
            MainHwnd = f.Hwnd;
            var why = Fingerprint(f.Main, f.Bar);
            if (why != null) throw new FstatException(FstatCodes.Screen) { Step = "attach-" + why };
            if (Native.IsIconic(MainHwnd))
            {
                Native.ShowWindow(MainHwnd, Native.SW_RESTORE); // 최소화돼 있으면 한 번만 되살린다
                Thread.Sleep(500);
            }
            return f.Main;
        }

        public void Step(string name)
        {
            LastStep = name;
            CheckStop();
            _d._o.Stepped?.Invoke(name);
        }

        private void CheckCancel()
        {
            if (_cancel.IsCancellationRequested) throw new FstatException(FstatCodes.Cancelled);
        }

        public void CheckStop() => CheckStop(false);

        /// <summary>멈출 일: 취소 · 한도 넘음 · 모르는 창(주 창 · frmSearch · 우리 저장 창 말고).
        /// 저장을 누른 뒤 뜬 #32770은 덮어쓰기 물음으로 보고 '아니요'만 누르고 멈춘다(늘 빈 폴더에 새 이름이라 뜨지 않아야 함)</summary>
        public void CheckStop(bool afterSave)
        {
            CheckCancel();
            WaitBackup();
            if (DateTime.UtcNow > _deadline) throw new FstatException(FstatCodes.Slow);
            foreach (var hwnd in Native.TopWindows(_pid))
            {
                if (hwnd == MainHwnd || hwnd == DialogHwnd || IsSearchWindow(hwnd)) continue;
                if (afterSave && Native.ClassOf(hwnd) == "#32770")
                {
                    AnswerNo(_d._uia.FromHandle(hwnd));
                    throw new FstatException(FstatCodes.Save);
                }
                // 잠깐 떴다 사라지는 창(검색 중 그림 창 등)은 넘긴다: 같은 창이 0.3초 뒤에도 있으면 모르는 창
                if (_suspect != hwnd) { _suspect = hwnd; _suspectAt = DateTime.UtcNow; continue; }
                if (DateTime.UtcNow - _suspectAt < TimeSpan.FromMilliseconds(300)) continue;
                if (Privacy(hwnd) is AutomationElement privacy)
                {
                    PressCancel(privacy, FstatNames.PrivacyCancel);
                }
                throw new FstatException(FstatCodes.Window);
            }
        }

        private IntPtr _suspect;
        private DateTime _suspectAt;

        private static void AnswerNo(AutomationElement confirm)
        {
            var no = confirm.FindAllDescendants(cf => cf.ByControlType(ControlType.Button))
                .FirstOrDefault(b => (b.Name ?? "").StartsWith(FstatNames.OverwriteNo, StringComparison.Ordinal));
            if (no == null) return;
            if (no.Properties.NativeWindowHandle.ValueOrDefault != IntPtr.Zero) PressPosted(no);
            else if (no.Patterns.Invoke.IsSupported) Run(() => no.Patterns.Invoke.Pattern.Invoke());
        }

        private AutomationElement? Privacy(IntPtr hwnd)
        {
            try
            {
                var e = _d._uia.FromHandle(hwnd);
                return e.Properties.AutomationId.ValueOrDefault == FstatNames.Privacy ? e : null;
            }
            catch (Exception) { return null; }
        }

        private static void PressCancel(AutomationElement window, string id)
        {
            try
            {
                var cancel = ById(window, id, TimeSpan.FromSeconds(1), ControlType.Button);
                // 사유 창은 모달이라 UIA Invoke가 먹지 않는다(확인 단추와 같음) → 그 단추에만 BM_CLICK
                if (cancel != null) PressPosted(cancel);
            }
            catch (Exception) { }
        }

        /// <summary>아래쪽 표 엑셀 단추 뒤 개인정보 다운로드 사유 창(frmPrivacyMemo): 정한 글만 넣고 확인. 못 넣으면 취소하고 멈춤</summary>
        private void AnswerPrivacy(AutomationElement privacy)
        {
            var memo = ById(privacy, FstatNames.PrivacyMemo, TimeSpan.FromSeconds(2));
            var ok = ById(privacy, FstatNames.PrivacyOk, TimeSpan.Zero, ControlType.Button);
            try
            {
                if (memo == null || ok == null || !memo.Patterns.Value.IsSupported) throw new FstatException(FstatCodes.Window);
                memo.Patterns.Value.Pattern.SetValue(FstatNames.PrivacyReason);
                Thread.Sleep(100);
                if (!string.Equals(memo.Patterns.Value.Pattern.Value.ValueOrDefault, FstatNames.PrivacyReason, StringComparison.Ordinal))
                    throw new FstatException(FstatCodes.Window);
            }
            catch (Exception)
            {
                PressCancel(privacy, FstatNames.PrivacyCancel);
                throw new FstatException(FstatCodes.Window);
            }
            PressPosted(ok); // 확인 뒤 저장 창(모달)이 그 단추 처리 안에서 열리므로 Invoke가 막힌다
        }

        /// <summary>
        /// 의사랑 백업 알림(제목 '정보' · 글에 '백업이 진행 중')이 떠 있으면 아무것도 누르지 않고 사라질 때까지 2초마다 본다.
        /// 그동안 보고서 한도는 멈춘다. 한도(처음 30분)를 넘으면 E-AUTO-UIS-BACKUP. 기다린 시간을 돌려준다
        /// </summary>
        public TimeSpan WaitBackup()
        {
            if (!BackupShowing()) return TimeSpan.Zero;
            var started = DateTime.UtcNow;
            var until = started + _d._o.BackupWait;
            while (BackupShowing())
            {
                CheckCancel();
                if (DateTime.UtcNow > until) throw new FstatException(FstatCodes.Backup);
                Thread.Sleep(_d._o.BackupPoll);
            }
            var waited = DateTime.UtcNow - started;
            _deadline += waited;
            _suspect = IntPtr.Zero;
            return waited;
        }

        private bool BackupShowing()
        {
            foreach (var hwnd in Native.TitledWindows(FstatNames.BackupTitle))
            {
                Native.GetWindowThreadProcessId(hwnd, out var pid);
                if (pid != _pid && !Native.UnderFolder(pid, FstatNames.UisFolder)) continue;
                try
                {
                    var box = _d._uia.FromHandle(hwnd);
                    if (box.FindAllDescendants(cf => cf.ByControlType(ControlType.Text))
                        .Any(t => (t.Name ?? "").IndexOf(FstatNames.BackupText, StringComparison.Ordinal) >= 0)) return true;
                }
                catch (Exception e) when (e is not FstatException) { }
            }
            return false;
        }

        public bool SearchWindowOpen() => Native.TopWindows(_pid).Any(IsSearchWindow);

        /// <summary>검색 중 그림 창(frmSearch, 288x40 — 의원 PC)</summary>
        private bool IsSearchWindow(IntPtr hwnd)
        {
            if (Native.GetWindowRect(hwnd, out var r) && r.Right - r.Left == 288 && r.Bottom - r.Top == 40) return true;
            try { return _d._uia.FromHandle(hwnd).Properties.AutomationId.ValueOrDefault == "frmSearch"; }
            catch (Exception) { return false; }
        }

        /// <summary>엑셀 단추 뒤 새 창: 파일 이름 칸(1001)이 있는 #32770이면 우리 저장 창, 아니면 누르지 않고 멈춤</summary>
        public AutomationElement WaitSaveDialog(bool lower)
        {
            var until = DateTime.UtcNow + _d._o.SaveWait;
            var privacyDone = false;
            while (DateTime.UtcNow < until)
            {
                CheckCancel();
                var waited = WaitBackup();
                until += waited;
                if (DateTime.UtcNow > _deadline) throw new FstatException(FstatCodes.Slow);
                foreach (var hwnd in Native.TopWindows(_pid))
                {
                    if (hwnd == MainHwnd || IsSearchWindow(hwnd)) continue;
                    if (Privacy(hwnd) is AutomationElement privacy)
                    {
                        if (!lower || privacyDone)
                        {
                            PressCancel(privacy, FstatNames.PrivacyCancel);
                            throw new FstatException(FstatCodes.Window);
                        }
                        AnswerPrivacy(privacy);
                        privacyDone = true;
                        var gone = DateTime.UtcNow + TimeSpan.FromSeconds(3);
                        while (Native.Alive(hwnd) && DateTime.UtcNow < gone) Thread.Sleep(50);
                        break;
                    }
                    if (Native.ClassOf(hwnd) != "#32770") throw new FstatException(FstatCodes.Window);
                    var dialog = _d._uia.FromHandle(hwnd);
                    if (ById(dialog, FstatNames.FileName, TimeSpan.FromSeconds(3), ControlType.Edit) == null
                        || ById(dialog, FstatNames.SaveButton, TimeSpan.Zero, ControlType.Button) == null)
                        throw new FstatException(FstatCodes.Window);
                    DialogHwnd = hwnd;
                    _dialog = dialog;
                    return dialog;
                }
                Thread.Sleep(100);
            }
            throw new FstatException(FstatCodes.Window);
        }

        public void Done()
        {
            _dialog = null;
            DialogHwnd = IntPtr.Zero;
        }

        /// <summary>멈추기: 우리가 연 저장 창이 떠 있으면 그 취소(id 2), 우리가 만들던 파일은 지움</summary>
        public void Abort()
        {
            try
            {
                if (_dialog != null && Native.Alive(DialogHwnd))
                {
                    var cancel = ById(_dialog, FstatNames.CancelButton, TimeSpan.FromSeconds(1), ControlType.Button);
                    // 저장 창도 모달이라 그 취소 단추에만 BM_CLICK(저장 단추와 같음)
                    if (cancel != null) PressPosted(cancel);
                    var until = DateTime.UtcNow + TimeSpan.FromSeconds(3);
                    while (Native.Alive(DialogHwnd) && DateTime.UtcNow < until) Thread.Sleep(100);
                }
            }
            catch (Exception) { }
            try { if (Target != null && File.Exists(Target)) File.Delete(Target); }
            catch (Exception) { }
            Done();
        }
    }
}
