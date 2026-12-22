using System;
using System.Collections.Generic;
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
    /// <summary>우리가 방금 넣은 누르기의 입력 틱(보고서 2 줄 · 막대). 사람 입력과 가르려고</summary>
    private uint _ownTick;

    public FstatDriver(FstatOptions? options = null)
    {
        _o = options ?? new FstatOptions();
    }

    public Func<bool>? Interrupted { get; set; }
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
        return Guard(s, () => Receive(s, r, day, day, folder));
    }

    /// <summary>앞 검색이 안 끝났거나 모르는 창이 그대로라 시작하지 못함(AC-17015.9)</summary>
    public const string Busy = "busy";

    public string ExportSpan(string from, string to, string folder, TimeSpan limit, TimeSpan settle, CancellationToken cancel)
    {
        var start = ParseDay(from);
        var end = ParseDay(to);
        if (string.CompareOrdinal(start, end) > 0) throw new ArgumentException("기간", nameof(from));
        if (settle > TimeSpan.Zero) WaitSearchEnd(settle, cancel);
        var s = new Session(this, cancel, limit, _o.SpanSaveWait);
        return Guard(s, () => Receive(s, FstatReports.Of(2), start, end, folder));
    }

    // ---- 자료 불러오기(spec uis-helper REQ-18103 · 18104) ----

    /// <summary>앞 부탁이 검색 도중에 끝났을 때 그 검색을 기다리는 한도(codes-year의 나눠 받기와 같음)</summary>
    private static readonly TimeSpan SheetSettle = TimeSpan.FromMinutes(5);
    /// <summary>Sheet가 마지막으로 검색한 화면. 다른 검색이 시작되면 null</summary>
    private SearchedSheet? _sheet;

    private sealed class SearchedSheet
    {
        public SearchedSheet(string tree, string from, string to, IntPtr form)
        {
            Tree = tree;
            From = from;
            To = to;
            Form = form;
        }

        public string Tree { get; }
        public string From { get; }
        public string To { get; }
        public IntPtr Form { get; }
    }

    public string Sheet(string report, bool lower, string from, string to, string folder, TimeSpan limit, CancellationToken cancel)
    {
        var r = FstatReports.Pull(report, lower);
        var start = ParseDay(from);
        var end = ParseDay(to);
        if (string.CompareOrdinal(start, end) > 0) throw new ArgumentException("기간", nameof(from));
        if (_searching && Native.IsWindow(_searchButton)) WaitSearchEnd(SheetSettle, cancel);
        _searching = false;
        var s = new Session(this, cancel, limit, start == end ? _o.SaveWait : _o.SpanSaveWait, FstatNames.PullReason);
        return Guard(s, () => Receive(s, r, start, end, folder, pull: true));
    }

    public string? SheetRow(string report, int row, string from, string to, string folder, CancellationToken cancel)
    {
        var r = FstatReports.Pull(report, lower: true);
        if (row < 0 || row >= RowClicker.Rows) throw new ArgumentOutOfRangeException(nameof(row));
        // 보고서 셋이 같은 창 종류(frmTwoGrid)라 창만 보고는 어느 검색의 표인지 모른다
        if (_sheet is not SearchedSheet last || last.Tree != r.Tree || last.From != from || last.To != to) return null;
        var s = new Session(this, cancel, saveWait: from == to ? _o.SaveWait : _o.SpanSaveWait, reason: FstatNames.PullReason);
        return Guard(s, () =>
        {
            var main = s.Attach();
            var form = ById(main, r.Form, TimeSpan.Zero);
            if (form == null || form.Properties.NativeWindowHandle.ValueOrDefault != last.Form) return null;
            var pickers = DatePickers(main, form);
            if (!IsOn(pickers, from, to)) return null; // 사람이 날짜를 바꿈
            var grid = ById(form, "FGridOne", TimeSpan.Zero) ?? throw new FstatException(FstatCodes.Screen);
            var gridHwnd = grid.Properties.NativeWindowHandle.ValueOrDefault;
            if (gridHwnd == IntPtr.Zero) throw new FstatException(FstatCodes.Screen);
            s.Step("click");
            if (!RowClicker.PressRow(s.MainHwnd, gridHwnd, row, _o, s.Clear, ref _lastClickTick, out var at)) return null;
            Interlocked.Exchange(ref _lastInputAt, at);
            InputSent?.Invoke(at);
            Thread.Sleep(Settle);
            OnDay(pickers, from, to);
            s.Step("excel");
            s.PressExcel(ExcelButton(s, form, r));
            return SaveAs(s, folder, r.Lower);
        });
    }

    public string SheetSlip(bool patients, string folder, CancellationToken cancel) =>
        Slip(new Session(this, cancel, saveWait: _o.SpanSaveWait, reason: FstatNames.PullReason), patients, folder);

    /// <summary>마지막으로 [검색]을 누른 FStat: 프로세스 · 주 창 · 검색 단추(한도를 넘긴 검색이 아직 도는지 보려고)</summary>
    private int _searchPid;
    private IntPtr _searchMain;
    private IntPtr _searchButton;
    /// <summary>[검색]을 눌렀고 끝난 것을 아직 못 봤나</summary>
    private bool _searching;

    /// <summary>
    /// 앞 검색이 끝나고(검색 단추가 켜지고 창이 답함) 다른 창(검색 중 그림 · 모르는 창)이 모두 닫히기를 기다린다. 아무것도 누르지 않는다 —
    /// 1년 검색에 의사랑이 띄운 물음 창은 사람이 닫는다. 검색한 적이 없거나 그 FStat이 꺼졌으면 바로 돌아온다
    /// </summary>
    private void WaitSearchEnd(TimeSpan settle, CancellationToken cancel)
    {
        var until = DateTime.UtcNow + settle;
        while (_searchMain != IntPtr.Zero && Native.IsWindow(_searchMain))
        {
            if (cancel.IsCancellationRequested) throw new FstatException(FstatCodes.Cancelled);
            var searching = !Native.IsWindowEnabled(_searchButton) || !Native.Answers(_searchMain);
            var windows = Native.TopWindows(_searchPid).Any(h => h != _searchMain);
            if (!searching && !windows) return;
            if (DateTime.UtcNow >= until) throw new FstatException(searching ? FstatCodes.Slow : FstatCodes.Window) { Step = Busy };
            Thread.Sleep(500);
        }
    }

    /// <summary>보고서 하나의 차례(design.md 6절). 하루면 두 날짜 칸이 같은 날, 기간이면 시작 ~ 끝. pull = 자료 불러오기(검색 뒤에도 날짜 칸을 봄)</summary>
    private string Receive(Session s, FstatReport r, string from, string to, string folder, bool pull = false)
    {
        _sheet = null;
        var main = s.Attach();
        s.Step("menu");
        s.Press(Menu(main, r.Menu));
        Thread.Sleep(300);
        s.Step("tree");
        var form = OpenForm(s, main, r);
        s.Step("form");
        if (form == null) throw new FstatException(FstatCodes.Screen);
        var pickers = Conditions(s, main, form, from, to);
        s.Step("search");
        Search(s, main, pickers, from, to);
        if (pull)
        {
            // 하루씩만 되는 보고서 등에서 화면이 날짜를 되돌렸으면 그 표를 받지 않는다
            OnDay(pickers, from, to);
            _sheet = new SearchedSheet(r.Tree, from, to, form.Properties.NativeWindowHandle.ValueOrDefault);
        }
        s.Step("excel");
        s.PressExcel(ExcelButton(s, form, r));
        return SaveAs(s, folder, r.Lower);
    }

    public string Again(int report, string folder, CancellationToken cancel)
    {
        var r = FstatReports.Of(report);
        if (r.Lower) throw new ArgumentOutOfRangeException(nameof(report));
        var s = new Session(this, cancel);
        return Guard(s, () =>
        {
            var main = s.Attach();
            var form = ById(main, r.Form, TimeSpan.Zero) ?? throw new FstatException(FstatCodes.Screen);
            s.Step("excel");
            s.PressExcel(ExcelButton(s, form, r));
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
            // 모르는 창이 떠 있는 동안에는 누르지 않는다(s.Clear가 사라지기를 기다리고, 300ms 넘으면 WINDOW)
            if (!RowClicker.PressRow(s.MainHwnd, gridHwnd, row, _o, s.Clear, ref _lastClickTick, out var at)) return null;
            Interlocked.Exchange(ref _lastInputAt, at);
            InputSent?.Invoke(at);
            Thread.Sleep(Settle);
            s.Step("excel");
            s.PressExcel(ExcelButton(s, form, r));
            return SaveAs(s, folder, r.Lower);
        });
    }

    // ---- 같이 있으면 세지 않을 처방(REQ-17024, design.md 6-6절): 기간별처방통계 위쪽 표의 줄을 한 번씩 누르고 아래 두 표를 받는다.
    // 의원 PC 점검 4(2026-12-21)에서 된 차례 그대로다 ----

    public int RxVisible(CancellationToken cancel)
    {
        var s = new Session(this, cancel);
        return Guard(s, () =>
        {
            RxForm(s, out var grid);
            return Native.GetWindowRect(grid, out var r) ? RowClicker.RxVisible(r.Bottom - r.Top) : 0;
        });
    }

    public bool RxClick(int slot, CancellationToken cancel) => RxPress(cancel, grid => grid, grid =>
    {
        if (!Native.GetWindowRect(grid, out var r) || slot < 0 || slot >= RowClicker.RxVisible(r.Bottom - r.Top)) return null;
        return RowClicker.RxPoint(r.Left, r.Top, r.Bottom - r.Top, slot);
    });

    public bool RxScroll(RxMove move, CancellationToken cancel) => RxPress(cancel, RxBar, bar =>
    {
        if (!Native.GetWindowRect(bar, out var r)) return null;
        var wide = r.Right - r.Left;
        // 화살표는 막대 양 끝 정사각형, 빈 곳은 아래 화살표 바로 위
        return new System.Drawing.Point(r.Left + wide / 2, move == RxMove.PageDown ? r.Bottom - wide - 5 : r.Top + wide / 2);
    });

    public string RxExport(bool patients, string folder, CancellationToken cancel) => Slip(new Session(this, cancel), patients, folder);

    private string Slip(Session s, bool patients, string folder) => Guard(s, () =>
    {
        var form = RxForm(s, out _);
        s.Step("excel");
        // 단추 셋: 맨 위 하나 = 위쪽 표, 나머지 둘은 왼쪽부터 날짜별 합 · 환자 줄
        s.PressExcel(ExcelButton(s, form, 3, all => all.Skip(1).OrderBy(b => b.BoundingRectangle.Left).ElementAt(patients ? 1 : 0)));
        return SaveAs(s, folder, lower: patients);
    });

    /// <summary>위쪽 표 안의 창(표 자신 또는 막대) 한 자리를 한 번 누르고 0.7초 기다린다. 그 창이 없으면 바로 false</summary>
    private bool RxPress(CancellationToken cancel, Func<IntPtr, IntPtr> pick, Func<IntPtr, System.Drawing.Point?> at)
    {
        var s = new Session(this, cancel);
        return Guard(s, () =>
        {
            RxForm(s, out var grid);
            s.Step("click");
            var target = pick(grid);
            if (target == IntPtr.Zero) return false;
            if (!RowClicker.PressPoint(s.MainHwnd, target, () => at(target), _o, s.Clear, ref _lastClickTick, ref _ownTick, out var sentAt)) return false;
            Interlocked.Exchange(ref _lastInputAt, sentAt);
            InputSent?.Invoke(sentAt);
            Thread.Sleep(Settle);
            return true;
        });
    }

    private static AutomationElement RxForm(Session s, out IntPtr grid)
    {
        var main = s.Attach();
        var form = ById(main, FstatReports.Of(2).Form, TimeSpan.Zero) ?? throw new FstatException(FstatCodes.Screen);
        var top = ById(form, "FGridOne", TimeSpan.Zero) ?? throw new FstatException(FstatCodes.Screen);
        grid = top.Properties.NativeWindowHandle.ValueOrDefault;
        if (grid == IntPtr.Zero) throw new FstatException(FstatCodes.Screen);
        return form;
    }

    /// <summary>표 안의 보이는 세로 밀림 막대 창. 없거나 둘 이상이면 0(막대 상태는 묻지 않는다 — 위치만, AC-17011.12)</summary>
    private static IntPtr RxBar(IntPtr grid)
    {
        var bars = Native.VisibleChildren(grid).Where(h => Native.ClassOf(h).IndexOf("SCROLLBAR", StringComparison.OrdinalIgnoreCase) >= 0
            && Native.GetWindowRect(h, out var r) && r.Bottom - r.Top > r.Right - r.Left).ToArray();
        return bars.Length == 1 ? bars[0] : IntPtr.Zero;
    }

    /// <summary>고른 엑셀 단추가 켜지기를 기다리는 한도(AC-17011.4)</summary>
    private static readonly TimeSpan ExcelEnabledWait = TimeSpan.FromSeconds(5);

    /// <summary>
    /// 보고서 창의 btnExcel* 가운데 화면 안에 있고 보이는 것만(켜짐은 세지 않음 — 빈 표의 단추는 꺼져 있을 수 있다) 위에서부터 줄 세워
    /// 위쪽 표 = 첫째, 아래쪽 표 = 둘째. 그 수가 frmTwoGrid 2개 · frmThreeGrid 3개일 때만 고르고 아니면 SCREEN(다른 꼴 창에서 엉뚱한 표를 받지 않게).
    /// 켜짐은 고른 단추만 보고 5초 안에 켜져야 돌려준다(아니면 SCREEN → 단계 excel = E-AUTO-UIS-SCREEN-EXCEL). 일일수입통계(1)는 위쪽만(AC-17011.9)
    /// </summary>
    private static AutomationElement ExcelButton(Session s, AutomationElement form, FstatReport r) =>
        ExcelButton(s, form, string.Equals(r.Form, "frmThreeGrid", StringComparison.Ordinal) ? 3 : 2, all => all[r.Excel == FstatGrid.Upper ? 0 : 1]);

    private static AutomationElement ExcelButton(Session s, AutomationElement form, int want, Func<AutomationElement[], AutomationElement> pick)
    {
        var until = DateTime.UtcNow + FindWait;
        AutomationElement chosen;
        for (;;)
        {
            var buttons = All(form, "btnExcel")
                .Where(Visible)
                .OrderBy(b => b.BoundingRectangle.Top)
                .ToArray();
            if (buttons.Length == want)
            {
                chosen = pick(buttons);
                break;
            }
            if (DateTime.UtcNow >= until) throw new FstatException(FstatCodes.Screen);
            s.CheckStop();
            Thread.Sleep(100);
        }
        var hwnd = chosen.Properties.NativeWindowHandle.ValueOrDefault;
        var enabled = DateTime.UtcNow + ExcelEnabledWait;
        while (!(Native.IsWindowEnabled(hwnd) && chosen.IsEnabled))
        {
            if (DateTime.UtcNow >= enabled) throw new FstatException(FstatCodes.Screen);
            s.CheckStop();
            Thread.Sleep(100);
        }
        return chosen;
    }

    /// <summary>화면 안(가려진 자리 아님)이고 보이는 단추(켜짐은 안 봄)</summary>
    private static bool Visible(AutomationElement button)
    {
        if (button.IsOffscreen) return false;
        var box = button.BoundingRectangle;
        if (box.Width <= 0 || box.Height <= 0) return false;
        var hwnd = button.Properties.NativeWindowHandle.ValueOrDefault;
        return hwnd != IntPtr.Zero && Native.IsWindowVisible(hwnd);
    }

    /// <summary>보이고 켜진 단추(날짜 단추 btnAgo · btnNext)</summary>
    private static bool Shown(AutomationElement button) => button.IsEnabled && Visible(button);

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
        catch (Exception)
        {
            // UIA가 던지는 것(창이 막 닫히면 E_INVALIDARG = ArgumentException · COMException · ElementNotAvailableException ·
            // TimeoutException 등)도 같은 멈추기를 지나 화면 다름과 선 단계로 끝낸다(AC-17011.8)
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

    /// <summary>
    /// 나무 항목을 골라 그 보고서 창을 받는다. 항목이 이미 골라져 있었는지는 고르기 전에 한 번만 보고, 아니었으면
    /// 처음 고르기 뒤에 뜬 새 창(고르기 전 같은 종류 창과 다른 손잡이)만 받는다 — 어제 남은 다른 보고서 창을 받지 않음(AC-17011.4)
    /// </summary>
    private static AutomationElement? OpenForm(Session s, AutomationElement main, FstatReport r)
    {
        var before = ById(main, r.Form, TimeSpan.Zero)?.Properties.NativeWindowHandle.ValueOrDefault ?? IntPtr.Zero;
        var item = TreeItem(s, main, r);
        var wasSelected = item.Patterns.SelectionItem.Pattern.IsSelected.ValueOrDefault;
        AutomationElement? form = null;
        // 나무 항목 고르기가 화면이 막 바뀐 참이면 안 먹을 때가 있어 한 번 더 고른다(같은 항목을 다시 고르는 것뿐)
        for (var attempt = 0; attempt < 2 && form == null; attempt++)
        {
            if (attempt > 0) item = TreeItem(s, main, r);
            var pick = item;
            s.Clear();
            Run(() => pick.Patterns.SelectionItem.Pattern.Select());
            Thread.Sleep(300);
            form = Retry(s, () =>
            {
                var f = ById(main, r.Form, TimeSpan.Zero);
                if (f == null) return null;
                return !wasSelected && before != IntPtr.Zero && f.Properties.NativeWindowHandle.ValueOrDefault == before ? null : f;
            });
        }
        return form;
    }

    private static AutomationElement TreeItem(Session s, AutomationElement main, FstatReport r)
    {
        var item = Retry(s, () => main.FindAllDescendants(cf => cf.ByControlType(ControlType.TreeItem))
            .FirstOrDefault(e => string.Equals(Norm(e.Name), r.Tree, StringComparison.Ordinal)));
        if (item == null || !item.Patterns.SelectionItem.IsSupported) throw new FstatException(FstatCodes.Screen);
        return item;
    }

    /// <summary>검색 조건. 단계를 잘게(cond-dura · cond-pickers · cond-oi · cond-cli) 나눠 어디서 멈췄는지 알린다</summary>
    private AutomationElement[] Conditions(Session s, AutomationElement main, AutomationElement form, string from, string to)
    {
        s.Step("cond-dura");
        OptionalCombo(s, main, "cbxDura", "일");
        s.Step("cond-pickers");
        var pickers = DatePickers(main, form);
        if (from != to && pickers.Length != 2) throw new FstatException(FstatCodes.Screen); // 칸이 하나면 기간을 못 넣는다
        // 하루에서 하루로는 의원에서 확인된 차례(시작 → 끝) 그대로. 기간이 끼면 시작이 끝보다 뒤가 되는 순간이 없게(AC-17015.9)
        var span = pickers.Length == 2 && (from != to || PickerText(pickers[0]) != PickerText(pickers[1]));
        var order = pickers.Select((picker, i) => (picker, day: i == 0 ? from : to)).ToList();
        if (span && DateTyper.EndFirst(PickerText(pickers[1]), from)) order.Reverse();
        foreach (var (picker, day) in order)
        {
            if (string.Equals(PickerText(picker), day, StringComparison.Ordinal)) continue; // 이미 그날(FStat은 오늘로 열림)
            s.Clear();
            TypeDate(picker, day);
        }
        Thread.Sleep(100);
        if (from == to && !pickers.All(p => PickerText(p) == from)) DateButtons(s, main, pickers, from);
        OnDay(pickers, from, to);
        s.Step("cond-oi");
        OptionalCombo(s, main, "cbxOI", "전체");
        s.Step("cond-cli");
        OptionalCombo(s, main, "cbxCli", "전체");
        // 조건 칸을 고르는 동안 날짜가 바뀌었으면 검색하지 않는다(AC-17011.7). 누르기 바로 앞에는 Search가 한 번 더 본다
        s.Step("cond-pickers");
        OnDay(pickers, from, to);
        return pickers;
    }

    /// <summary>날짜 칸이 넣은 날(첫 칸 = 시작, 끝 칸 = 끝)이 아니면 DATE-SET</summary>
    private static void OnDay(AutomationElement[] pickers, string from, string to)
    {
        if (!IsOn(pickers, from, to)) throw new FstatException(FstatCodes.DateSet);
    }

    private static bool IsOn(AutomationElement[] pickers, string from, string to) =>
        PickerText(pickers[0]) == from && PickerText(pickers[pickers.Length - 1]) == to;

    /// <summary>날짜 단추로 옮기는 가장 많은 날(AC-17011.7)</summary>
    private const int MaxDateSteps = 31;

    /// <summary>
    /// 날짜 칸 키 말로 맞지 않을 때(AC-17011.7): `cbxDura`가 '일'이면 검색 줄의 btnAgo(하루 앞) · btnNext(하루 뒤)를 한 번씩 BM_CLICK으로 눌러 맞춘다.
    /// 누를 때마다 두 칸을 다시 읽어 함께 하루 옮겨졌을 때만 다음을 누르고, 아니면(갈라짐 · 안 움직임 · 31번 넘게 필요) 그 자리에서 DATE-SET
    /// </summary>
    private static void DateButtons(Session s, AutomationElement main, AutomationElement[] pickers, string day)
    {
        var dura = ById(main, "cbxDura", TimeSpan.FromSeconds(1));
        if (dura == null || ComboText(dura) != "일") throw new FstatException(FstatCodes.DateSet);
        var now = Together(pickers) ?? throw new FstatException(FstatCodes.DateSet);
        var target = DateTime.ParseExact(day, "yyyy-MM-dd", CultureInfo.InvariantCulture);
        var steps = (int)Math.Round((target - now).TotalDays);
        if (steps == 0 || Math.Abs(steps) > MaxDateSteps) throw new FstatException(FstatCodes.DateSet);
        var button = ById(main, steps < 0 ? "btnAgo" : "btnNext", TimeSpan.FromSeconds(1));
        if (button == null || !Shown(button)) throw new FstatException(FstatCodes.DateSet);
        var move = Math.Sign(steps);
        for (var i = 0; i < Math.Abs(steps); i++)
        {
            var want = now.AddDays(move);
            s.PressButton(button);
            var until = DateTime.UtcNow + TimeSpan.FromSeconds(2);
            for (;;)
            {
                var days = pickers.Select(PickerDay).ToArray();
                if (days.All(d => d != now))
                {
                    if (days.All(d => d == want)) break;
                    throw new FstatException(FstatCodes.DateSet); // 두 칸이 다른 날로 갈라짐 · 하루가 아니게 옮겨짐
                }
                if (DateTime.UtcNow >= until) throw new FstatException(FstatCodes.DateSet); // 안 움직였거나 한 칸만 움직임
                s.CheckStop();
                Thread.Sleep(50);
            }
            now = want;
        }
    }

    /// <summary>
    /// 날짜 칸에 보이는 글(yyyy-MM-dd). UIA Value가 아니라 창 글(WM_GETTEXT)로만 읽는다 — 의원 PC 12-21에는 날짜 칸에 Value 패턴이 없어
    /// 넣기도 전에 멈췄다(AC-17011.7). DTM_GETSYSTEMTIME은 다른 프로세스 메모리에 자리를 잡아야 해서 쓰지 않는다
    /// </summary>
    private static string PickerText(AutomationElement picker)
    {
        var hwnd = picker.Properties.NativeWindowHandle.ValueOrDefault;
        if (hwnd == IntPtr.Zero) throw new FstatException(FstatCodes.Screen);
        return Native.TextOf(hwnd);
    }

    private static DateTime? PickerDay(AutomationElement picker) =>
        DateTime.TryParseExact(PickerText(picker), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) ? d : (DateTime?)null;

    /// <summary>날짜 칸이 모두 같은 날이면 그날, 아니면 null</summary>
    private static DateTime? Together(AutomationElement[] pickers)
    {
        var days = pickers.Select(PickerDay).ToArray();
        return days.Length > 0 && days.All(d => d != null && d == days[0]) ? days[0] : null;
    }

    /// <summary>조건 칸이 없거나 꺼져 있으면 건너뛴다(처음 값이 이미 맞음). 있고 켜져 있는데 못 맞추면 SCREEN</summary>
    private static void OptionalCombo(Session s, AutomationElement main, string id, string want)
    {
        var combo = ById(main, id, TimeSpan.FromSeconds(1));
        if (combo == null || !combo.IsEnabled || combo.IsOffscreen) return;
        if (ComboText(combo) == want) return;
        s.Clear();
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
    /// 날짜 칸(SysDateTimePick32)에 그 칸에만 가는 키 말로 yyyy-MM-dd를 넣는다(<see cref="DateTyper"/>: 지금 자리를 알아낸 뒤 자리마다 넣고 다시 읽음).
    /// UIA Value 쓰기는 WinForms 날짜 칸이 조용히 무시한다(이 PC 12:3x). 두 칸이 그날인지는 부른 쪽이 다시 본다.
    /// 키 말마다 2초까지만 답을 기다린다(답이 없으면 E-AUTO-UIS-SLOW)
    /// </summary>
    private static void TypeDate(AutomationElement picker, string day)
    {
        var hwnd = picker.Properties.NativeWindowHandle.ValueOrDefault;
        if (hwnd == IntPtr.Zero || Native.ClassOf(hwnd).IndexOf("SysDateTimePick32", StringComparison.Ordinal) < 0) throw new FstatException(FstatCodes.DateSet);
        DateTyper.Set(new WindowBox(hwnd), day);
    }

    private sealed class WindowBox : IDateBox
    {
        private readonly IntPtr _hwnd;
        public WindowBox(IntPtr hwnd) => _hwnd = hwnd;
        public string Text() => Native.TextOf(_hwnd);
        public void Key(int vk) => Native.Key(_hwnd, vk);
        public void Chars(string digits) => Native.Chars(_hwnd, digits);
    }

    /// <summary>
    /// 검색 조건 칸(cbxDura · cbxOI · cbxCli)을 목록을 펼치지 않고 정한 글로 고른다(AC-17011.5): CB_FINDSTRINGEXACT로 그 글의 번호를 찾아
    /// CB_SETCURSEL, 사람이 고를 때처럼 그 부모에 CBN_SELCHANGE를 알린 뒤 다시 읽는다. FlaUI ComboBox.Select는 목록을 펼친 채 두고
    /// (펼친 목록은 FStat의 새 맨 위 창 → WINDOW), 접기 · 펴기 패턴은 진짜 마우스를 써서 부르지 않는다
    /// </summary>
    private static void Combo(AutomationElement combo, string want)
    {
        var hwnd = combo.Properties.NativeWindowHandle.ValueOrDefault;
        var cls = hwnd == IntPtr.Zero ? "" : Native.ClassOf(hwnd);
        // WinForms ComboBox는 UIA 요소의 창 번호가 그 칸 자체다(WindowsForms10.COMBOBOX…)
        if (cls.IndexOf("COMBOBOX", StringComparison.OrdinalIgnoreCase) < 0 || cls.IndexOf("COMBOBOXEX", StringComparison.OrdinalIgnoreCase) >= 0)
            throw new FstatException(FstatCodes.Screen);
        var index = (int)Native.SendText(hwnd, Native.CB_FINDSTRINGEXACT, new IntPtr(-1), want).ToInt64();
        if (index < 0) throw new FstatException(FstatCodes.Screen);
        if ((int)Native.Send(hwnd, Native.CB_SETCURSEL, new IntPtr(index), IntPtr.Zero).ToInt64() != index) throw new FstatException(FstatCodes.Screen);
        var parent = Native.GetParent(hwnd);
        if (parent == IntPtr.Zero) throw new FstatException(FstatCodes.Screen);
        Native.Send(parent, Native.WM_COMMAND, Native.MakeWParam(Native.GetDlgCtrlID(hwnd), Native.CBN_SELCHANGE), hwnd);
        var until = DateTime.UtcNow + TimeSpan.FromSeconds(1);
        while (ComboText(combo) != want)
        {
            if (DateTime.UtcNow >= until) throw new FstatException(FstatCodes.Screen);
            Thread.Sleep(50);
        }
    }

    private static string ComboText(AutomationElement combo)
    {
        if (combo.Patterns.Value.IsSupported) return combo.Patterns.Value.Pattern.Value.ValueOrDefault ?? "";
        if (combo.Patterns.Selection.IsSupported)
        {
            var picked = combo.Patterns.Selection.Pattern.Selection.ValueOrDefault;
            if (picked != null && picked.Length > 0) return picked[0].Name ?? "";
        }
        var hwnd = combo.Properties.NativeWindowHandle.ValueOrDefault;
        return hwnd == IntPtr.Zero ? "" : Native.TextOf(hwnd); // 두 패턴이 다 없으면 창 글(고른 글)
    }

    /// <summary>검색 누르기 전 btnSearch가 켜지기를 · 누른 뒤 검색한 표시를 기다리는 한도(AC-17011.4)</summary>
    private static readonly TimeSpan SearchSeen = TimeSpan.FromSeconds(10);
    /// <summary>누른 뒤 쉬지 않고 보는 동안(0건 날 검색은 매우 짧다)</summary>
    private static readonly TimeSpan SearchTight = TimeSpan.FromSeconds(2);
    /// <summary>쉬지 않고 보는 동안 멈출 일(창 훑기 · UIA · 백업 알림 — 수십 ms)을 보는 간격</summary>
    private static readonly TimeSpan SearchStopEvery = TimeSpan.FromMilliseconds(100);

    /// <summary>
    /// 검색(AC-17011.4, U5). 누르기 전: btnSearch가 켜져 있고 frmSearch가 없을 때까지 10초 기다린다(꺼진 단추에 간 BM_CLICK은 버려진다).
    /// 그래도 바쁘면 누르지 않고 SCREEN(단계 search → E-AUTO-UIS-SCREEN-SEARCH) — 누르기 전부터 있던 바쁨은 검색한 표시로 치지 않는다.
    /// 누른 뒤(BM_CLICK): 10초 안에 검색한 표시(btnSearch 꺼짐 · frmSearch 뜸)를 한 번이라도 보고 그 표시가 사라지면 끝. 0건 날 검색은 매우 짧아
    /// 누른 뒤 2초는 쉬지 않고(Thread.Sleep(0)) 보고 멈출 일은 100ms마다만 본다 — 그 틈에 끝난 검색을 놓치면 거짓 SCREEN-SEARCH.
    /// 못 보면 엑셀을 누르지 않고 SCREEN — 검색 안 된 표를 받지 않게(의원 PC 12-19)
    /// </summary>
    private void Search(Session s, AutomationElement main, AutomationElement[] pickers, string from, string to)
    {
        var button = ById(main, "btnSearch", FindWait) ?? throw new FstatException(FstatCodes.Screen);
        var hwnd = button.Properties.NativeWindowHandle.ValueOrDefault;
        if (hwnd == IntPtr.Zero) throw new FstatException(FstatCodes.Screen);
        var ready = DateTime.UtcNow + SearchSeen;
        for (;;)
        {
            s.Clear(); // 멈출 일을 보고, 모르는 창이 없을 때만 누른다
            if (Native.IsWindowEnabled(hwnd) && !s.SearchWindowOpen()) break;
            if (DateTime.UtcNow >= ready) throw new FstatException(FstatCodes.Screen);
            Thread.Sleep(50);
        }
        _searchPid = s.Pid;
        _searchMain = s.MainHwnd;
        _searchButton = hwnd;
        OnDay(pickers, from, to); // 10초까지 기다린 사이 날짜가 바뀌었을 수 있다(AC-17011.7)
        _searching = true;
        PressPosted(button);
        var clock = Stopwatch.StartNew();
        var seen = false;
        var stopAt = SearchStopEvery; // 누른 바로 뒤에는 멈출 일 보기(수십 ms)를 하지 않는다 — 그 틈에 끝나는 검색이 있다
        for (;;)
        {
            var now = clock.Elapsed;
            var tight = now < SearchTight;
            var full = !tight || now >= stopAt;
            // 창 꺼짐 · 창 크기는 FStat 화면 줄에 묻지 않고 읽는다(검색 중 화면 줄이 바빠도 봄). 쉬지 않고 볼 때 frmSearch는 창 크기로만(UIA 없음)
            var busy = !Native.IsWindowEnabled(hwnd) || s.SearchWindowOpen(quick: !full);
            if (busy) seen = true;
            else if (seen && (full || !s.SearchWindowOpen()))
            {
                _searching = false;
                return;
            }
            else if (!seen && now >= SearchSeen) throw new FstatException(FstatCodes.Screen);
            if (full)
            {
                s.CheckStop();
                stopAt = clock.Elapsed + SearchStopEvery;
            }
            if (tight) Thread.Sleep(0);
            else Thread.Sleep(now > SearchSeen ? 100 : 20); // 기간 검색은 몇 분 걸릴 수 있다
        }
    }

    /// <summary>우리가 연 저장 창에 전체 경로를 넣고, 다시 읽어 같고 사람 입력이 없을 때만 저장(AC-17011.10)</summary>
    private string SaveAs(Session s, string folder, bool lower)
    {
        if (!Directory.Exists(folder)) throw new FstatException(FstatCodes.Save);
        s.Mark("save-open");
        var dialog = s.WaitSaveDialog(lower);
        var name = ById(dialog, FstatNames.FileName, FindWait, ControlType.Edit) ?? throw new FstatException(FstatCodes.Window);
        var path = Path.Combine(folder, Guid.NewGuid().ToString("N").Substring(0, 12) + ".xls");
        s.Target = path;
        var baseline = unchecked((uint)Environment.TickCount);
        s.Step("save-name");
        // 저장 창은 뜬 뒤 미리 든 이름을 늦게 채운다. 가라앉은 뒤 넣고, 잠깐 뒤 다시 읽는다
        Thread.Sleep(1000);
        s.Clear();
        SetFileName(name, path);
        Thread.Sleep(300);
        var edit = name.Properties.NativeWindowHandle.ValueOrDefault;
        void Ready()
        {
            s.CheckPerson();
            var last = _o.LastInputTick();
            var typed = last != 0 && unchecked((int)(last - baseline)) > 0;
            if (!typed && string.Equals(Native.TextOf(edit), path, StringComparison.Ordinal)) return;
            s.Mark("save-name"); // 아직 누르지 않았으니 '누른 뒤 파일 없음'(SAVE-FILE)이 아니다
            throw new FstatException(FstatCodes.Save);
        }
        Ready();
        s.Step("save-press");
        s.PressSave(ById(dialog, FstatNames.SaveButton, FindWait, ControlType.Button), Ready);
        try
        {
            return WaitSaved(s, path);
        }
        catch (FstatException e) when (e.Code == FstatCodes.Cancelled && SaveCheck.Elsewhere(() => Native.Alive(s.DialogHwnd), () => File.Exists(path), Thread.Sleep))
        {
            // 누른 바로 뒤 [멈추기]: 창은 닫혔는데 우리 자리에 파일이 없으면 다른 곳에 저장됐을 수 있다 → '멈춤'으로 덮지 않는다(AC-17011.16)
            s.Mark("save-press");
            throw new FstatException(FstatCodes.Save);
        }
    }

    /// <summary>저장 창이 닫히고 그 자리에 다 쓰인 파일이 생기기를 기다린다</summary>
    private string WaitSaved(Session s, string path)
    {
        var until = DateTime.UtcNow + s.SaveWait;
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
                else if (Saved(path, DateTime.UtcNow - stableSince))
                {
                    s.Done();
                    return path;
                }
            }
            Thread.Sleep(100);
        }
        if (File.Exists(path)) s.Mark("save-read"); // 파일은 생겼는데 끝까지 열리지 않음 → E-AUTO-UIS-READ(AC-17011.16)
        throw new FstatException(FstatCodes.Save);
    }

    /// <summary>
    /// 파일 이름 칸을 품는 틀: 윈도 저장 창(.NET SaveFileDialog)은 Edit 1001 ⊂ ComboBox ⊂ FloatNotifySink ⊂ DirectUIHWND다
    /// (이 PC 윈도 11, 12-19 창 나무 확인 — ComboBoxEx32는 주소 줄 것). 옛 꼴 공용 저장 창은 ComboBox ⊂ ComboBoxEx32
    /// </summary>
    private static readonly string[] NameBoxHosts = { "FloatNotifySink", "ComboBoxEx32" };

    /// <summary>
    /// 파일 이름 칸(Edit 1001 ⊂ ComboBox ⊂ <see cref="NameBoxHosts"/>)에 경로를 넣는다. 그 꼴이 아닌 저장 창이면 넣지 않고 SAVE —
    /// 멈추기가 우리 저장 창의 취소를 누른다(AC-17011.10). 글만 바꾸면 저장 창은 미리 든 이름을 그대로 쓰므로
    /// 사람이 칠 때 가는 알림(CBN_EDITCHANGE)을 콤보 → 틀 → 그 부모로 함께 보낸다(답은 2초까지만 기다림)
    /// </summary>
    private static void SetFileName(AutomationElement name, string path)
    {
        var edit = name.Properties.NativeWindowHandle.ValueOrDefault;
        if (edit == IntPtr.Zero) throw new FstatException(FstatCodes.Save);
        var combo = Native.GetParent(edit);
        var box = combo == IntPtr.Zero ? IntPtr.Zero : Native.GetParent(combo);
        if (box == IntPtr.Zero
            || !string.Equals(Native.ClassOf(combo), "ComboBox", StringComparison.Ordinal)
            || !NameBoxHosts.Contains(Native.ClassOf(box)))
            throw new FstatException(FstatCodes.Save);
        Native.SetText(edit, path);
        Native.Send(box, Native.WM_COMMAND, Native.MakeWParam(Native.GetDlgCtrlID(combo), Native.CBN_EDITCHANGE), combo);
        var host = Native.GetParent(box);
        if (host != IntPtr.Zero)
            Native.Send(host, Native.WM_COMMAND, Native.MakeWParam(Native.GetDlgCtrlID(box), Native.CBN_EDITCHANGE), box);
    }

    /// <summary>
    /// 다 저장됐나: 쓰는 프로그램이 없으면(읽기 나눔으로 열림) 크기가 1초 그대로일 때, 다른 프로그램(의원 PC는 .xls가 한셀에 이어져 있음)이
    /// 쓰기로 잡고 있으면 3초 그대로이고 함께 읽기로 열릴 때(AC-17011.18)
    /// </summary>
    private static bool Saved(string path, TimeSpan still) =>
        (still >= TimeSpan.FromSeconds(1) && Opens(path, FileShare.Read))
        || (still >= TimeSpan.FromSeconds(3) && Opens(path, FileShare.ReadWrite | FileShare.Delete));

    private static bool Opens(string path, FileShare share)
    {
        try
        {
            using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, share);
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

    /// <summary>Invoke. 모달 창을 여는 단추는 Invoke가 돌아오지 않을 수 있어 따로 부르고 잠깐만 기다린다. 차례 단추는 <see cref="Session.Press"/>로 부른다</summary>
    private static void Tap(AutomationElement? element)
    {
        if (element == null || !element.Patterns.Invoke.IsSupported) throw new FstatException(FstatCodes.Screen);
        Run(() => element.Patterns.Invoke.Pattern.Invoke());
    }

    /// <summary>모달 창을 열거나 닫는 단추(엑셀 · 사유 창 확인 · 취소 · 저장 · 우리 저장 창 취소 · 덮어쓰기 아니요): UIA Invoke는 창이 닫힐 때까지 FStat 쪽 UIA를 막으므로, 같은 '단추 누름' 말(BM_CLICK)을 놓고 바로 돌아온다</summary>
    private static void PressPosted(AutomationElement? element)
    {
        if (element == null) throw new FstatException(FstatCodes.Screen);
        var hwnd = element.Properties.NativeWindowHandle.ValueOrDefault;
        // 누르는 것은 창 말이라 UIA Invoke가 없어도 창 종류가 단추면 된다(AC-17011.17)
        if (!element.Patterns.Invoke.IsSupported && Native.ClassOf(hwnd).IndexOf("BUTTON", StringComparison.OrdinalIgnoreCase) < 0)
            throw new FstatException(FstatCodes.Screen);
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
        /// <summary>잠깐 떴다 사라지는 창(검색 중 그림 창 등)은 넘긴다: 이보다 오래 떠 있으면 모르는 창</summary>
        private static readonly TimeSpan UnknownGrace = TimeSpan.FromMilliseconds(300);
        /// <summary>엑셀 단추를 누른 뒤 멈추면 늦게 뜨는 저장 창 · 사유 창을 더 찾는 시간(AC-17011.8)</summary>
        private static readonly TimeSpan LateWait = TimeSpan.FromSeconds(3);
        private readonly FstatDriver _d;
        private readonly CancellationToken _cancel;
        private DateTime _deadline;
        private int _pid;
        public IntPtr MainHwnd { get; private set; }
        public IntPtr DialogHwnd { get; private set; }
        private AutomationElement? _dialog;
        /// <summary>우리 저장 창의 주인(보통 FStat 주 창). 저장 뒤 같은 이름 확인 창의 주인을 견줄 때</summary>
        private IntPtr _dialogOwner;
        /// <summary>엑셀 단추를 눌렀나 · 그 뒤 우리 저장 창을 받았나(늦은 창 닫기)</summary>
        private bool _excelPressed;
        private bool _dialogSeen;
        /// <summary>저장을 누를 때 이미 떠 있던 맨 위 창(같은 이름 확인 창은 그 뒤에 뜬 것만)</summary>
        private HashSet<IntPtr>? _beforeSave;
        /// <summary>지금 떠 있는 모르는 창과 처음 본 때(몇 개든)</summary>
        private readonly Dictionary<IntPtr, DateTime> _unknown = new Dictionary<IntPtr, DateTime>();
        /// <summary>이미 취소를 누른 창(두 번 누르지 않게)</summary>
        private readonly HashSet<IntPtr> _cancelled = new HashSet<IntPtr>();
        public string? Target { get; set; }

        public int Pid => _pid;
        public TimeSpan SaveWait { get; }
        /// <summary>아래쪽 표의 개인정보 다운로드 사유 칸에 넣을 글</summary>
        private readonly string _reason;

        public Session(FstatDriver d, CancellationToken cancel, TimeSpan? limit = null, TimeSpan? saveWait = null, string reason = FstatNames.PrivacyReason)
        {
            _reason = reason;
            _d = d;
            _cancel = cancel;
            _deadline = DateTime.UtcNow + (limit ?? d._o.ReportLimit);
            SaveWait = saveWait ?? d._o.SaveWait;
        }

        /// <summary>마지막으로 들어간 단계 이름(실패 알림용, 정해 둔 낱말)</summary>
        public string LastStep { get; private set; } = "attach";

        public AutomationElement Attach()
        {
            CheckCancel();
            CheckPerson(); // 되살리기도 사람이 보는 화면을 바꾼다
            var f = _d.Locate();
            if (RestoreMinimized(f)) f = _d.Locate(); // 작게 내려간 창에서는 단추 줄(toolBar1)이 안 보인다 → 되살린 뒤 다시 찾는다(AC-17011.15)
            if (f.Why != null || f.Process == null || f.Main == null || f.Bar == null)
                throw new FstatException(FstatCodes.Login) { Step = "attach-" + (f.Why ?? "toolbar") };
            _pid = f.Process.Id;
            MainHwnd = f.Hwnd;
            var why = Fingerprint(f.Main, f.Bar);
            if (why != null) throw new FstatException(FstatCodes.Screen) { Step = "attach-" + why };
            return f.Main;
        }

        /// <summary>작게 내려간 FStat 창(찾은 주 창, 못 찾았으면 그 프로세스의 주인 없는 맨 위 창)을 한 번만 되살린다. 되살렸으면 true</summary>
        private static bool RestoreMinimized(Found f)
        {
            if (f.Process == null) return false;
            var windows = f.Hwnd != IntPtr.Zero
                ? new List<IntPtr> { f.Hwnd }
                : Native.TopWindows(f.Process.Id).Where(h => Native.GetWindow(h, Native.GW_OWNER) == IntPtr.Zero).ToList();
            var small = windows.Where(Native.IsIconic).ToList();
            foreach (var hwnd in small) Native.ShowWindow(hwnd, Native.SW_RESTORE);
            if (small.Count == 0) return false;
            Thread.Sleep(500);
            return true;
        }

        public void Step(string name)
        {
            LastStep = name;
            CheckStop();
            _d._o.Stepped?.Invoke(name);
        }

        /// <summary>단계 이름만 적는다(창을 훑지 않음 — 막 뜨는 우리 저장 창을 모르는 창으로 보지 않게)</summary>
        public void Mark(string name)
        {
            LastStep = name;
            _d._o.Stepped?.Invoke(name);
        }

        private void CheckCancel()
        {
            if (_cancel.IsCancellationRequested) throw new FstatException(FstatCodes.Cancelled);
        }

        /// <summary>저절로 불러올 때만(<see cref="IFstatDriver.Interrupted"/>): 사람이 쓰기 시작했으면 누르지 않고 멈춘다</summary>
        public void CheckPerson()
        {
            if (_d.Interrupted?.Invoke() == true) throw new FstatException(FstatCodes.Cancelled);
        }

        public void CheckStop() => CheckStop(false);

        /// <summary>멈출 일: 취소 · 한도 넘음 · 모르는 창(주 창 · frmSearch · 우리 저장 창 말고) — 몇 개든 하나라도 300ms 넘게 떠 있으면 WINDOW.
        /// 저장을 누른 뒤 새로 뜬 같은 이름 확인 창(우리 저장 창 · FStat 주 창이 주인)은 다른 모르는 창이 없을 때 '아니요'만 누르고 SAVE
        /// (늘 빈 폴더에 새 이름이라 뜨지 않아야 함)</summary>
        public void CheckStop(bool afterSave)
        {
            CheckCancel();
            WaitBackup();
            if (DateTime.UtcNow > _deadline) throw new FstatException(FstatCodes.Slow);
            var unknown = new List<IntPtr>();
            var confirm = IntPtr.Zero;
            AutomationElement? no = null;
            foreach (var hwnd in Native.TopWindows(_pid))
            {
                if (hwnd == MainHwnd || hwnd == DialogHwnd || IsSearchWindow(hwnd)) continue;
                if (afterSave && confirm == IntPtr.Zero && OverwriteNo(hwnd) is AutomationElement button)
                {
                    confirm = hwnd;
                    no = button;
                    continue;
                }
                unknown.Add(hwnd);
            }
            if (no != null)
            {
                if (unknown.Count == 0)
                {
                    PressNo(no);
                    Mark("save-confirm");
                    throw new FstatException(FstatCodes.Save);
                }
                unknown.Add(confirm); // 다른 모르는 창과 함께면 그것도 누르지 않는다
            }
            if (!Track(unknown)) return;
            foreach (var hwnd in unknown)
            {
                if (Privacy(hwnd) is AutomationElement privacy) CancelPrivacy(hwnd, privacy);
            }
            throw new FstatException(FstatCodes.Window);
        }

        /// <summary>지금 뜬 모르는 창을 처음 본 때와 함께 적는다(사라진 것은 뺀다). 하나라도 300ms 넘게 떠 있으면 true</summary>
        private bool Track(List<IntPtr> now)
        {
            var at = DateTime.UtcNow;
            foreach (var gone in _unknown.Keys.Where(h => !now.Contains(h)).ToList()) _unknown.Remove(gone);
            foreach (var hwnd in now)
            {
                if (!_unknown.ContainsKey(hwnd)) _unknown[hwnd] = at;
            }
            return _unknown.Values.Any(first => at - first > UnknownGrace);
        }

        /// <summary>단추를 누르거나 칸에 넣기 바로 전: 모르는 창이 떠 있으면 누르지 않고 사라지기를 기다린다(300ms 넘으면 CheckStop이 WINDOW). 저절로 불러오는 중이면 사람이 쓰는지도 본다</summary>
        public void Clear()
        {
            for (;;)
            {
                CheckStop();
                if (_unknown.Count == 0)
                {
                    CheckPerson();
                    return;
                }
                Thread.Sleep(50);
            }
        }

        /// <summary>차례 단추(메뉴 · 검색): 모르는 창이 없을 때만 Invoke</summary>
        public void Press(AutomationElement? element)
        {
            Clear();
            Tap(element);
        }

        /// <summary>날짜 단추(btnAgo · btnNext): 모르는 창이 없을 때만 BM_CLICK(AC-17011.5). btnSearch는 켜지기를 기다려 <see cref="Search"/>가 누른다</summary>
        public void PressButton(AutomationElement button)
        {
            Clear();
            PressPosted(button);
        }

        /// <summary>엑셀 단추: 모르는 창이 없을 때만 누르고, 누른 뒤 멈추면 늦게 뜨는 창을 닫도록 적어 둔다</summary>
        public void PressExcel(AutomationElement button)
        {
            Clear();
            PressPosted(button);
            _excelPressed = true;
        }

        /// <summary>저장 단추: 모르는 창이 없을 때만, 누르기 바로 앞에 check(이름 칸 · 사람 입력, AC-17011.10)가 맞을 때만 누르고, 그때 떠 있던 창을 적어 둔다(같은 이름 확인 창은 그 뒤에 뜬 것만)</summary>
        public void PressSave(AutomationElement? button, Action check)
        {
            Clear();
            _beforeSave = new HashSet<IntPtr>(Native.TopWindows(_pid));
            check();
            PressPosted(button);
        }

        /// <summary>
        /// 저장 뒤 같은 이름 확인 창(#32770, 제목 '다른 이름으로 저장 확인')의 '아니요': 저장을 누른 뒤에 새로 떴고, 주인이 우리 저장 창 · 그 주인 · FStat 주 창인 창만(AC-17011.10).
        /// 아니면 null(모르는 창으로 본다)
        /// </summary>
        private AutomationElement? OverwriteNo(IntPtr hwnd)
        {
            if (_beforeSave == null || _beforeSave.Contains(hwnd) || Native.ClassOf(hwnd) != "#32770" || !FstatNames.IsOverwriteTitle(Native.TextOf(hwnd))) return null;
            var owner = Native.GetWindow(hwnd, Native.GW_OWNER);
            if (owner == IntPtr.Zero || (owner != MainHwnd && owner != DialogHwnd && owner != _dialogOwner)) return null;
            try
            {
                return _d._uia.FromHandle(hwnd).FindAllDescendants(cf => cf.ByControlType(ControlType.Button))
                    .FirstOrDefault(b => (b.Name ?? "").StartsWith(FstatNames.OverwriteNo, StringComparison.Ordinal));
            }
            catch (Exception e) when (e is not FstatException) { return null; }
        }

        private static void PressNo(AutomationElement no)
        {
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

        /// <summary>사유 창의 취소(btnCancel). 한 창에 한 번만</summary>
        private void CancelPrivacy(IntPtr hwnd, AutomationElement privacy)
        {
            if (_cancelled.Add(hwnd)) PressCancel(privacy, FstatNames.PrivacyCancel);
        }

        /// <summary>우리 저장 창의 취소(id 2). 한 창에 한 번만</summary>
        private void CancelDialog(IntPtr hwnd, AutomationElement dialog)
        {
            if (_cancelled.Add(hwnd)) PressCancel(dialog, FstatNames.CancelButton);
        }

        private static void PressCancel(AutomationElement window, string id)
        {
            try
            {
                var cancel = ById(window, id, TimeSpan.FromSeconds(1), ControlType.Button);
                // 사유 창 · 저장 창은 모달이라 UIA Invoke가 먹지 않는다(확인 단추와 같음) → 그 단추에만 BM_CLICK
                if (cancel != null) PressPosted(cancel);
            }
            catch (Exception) { }
        }

        /// <summary>아래쪽 표 엑셀 단추 뒤 개인정보 다운로드 사유 창(frmPrivacyMemo): 정한 글만 넣고 확인. 못 넣으면 취소하고 멈춤</summary>
        private void AnswerPrivacy(IntPtr hwnd, AutomationElement privacy)
        {
            var memo = ById(privacy, FstatNames.PrivacyMemo, TimeSpan.FromSeconds(2));
            var ok = ById(privacy, FstatNames.PrivacyOk, TimeSpan.Zero, ControlType.Button);
            try
            {
                var box = memo == null ? IntPtr.Zero : memo.Properties.NativeWindowHandle.ValueOrDefault;
                if (box == IntPtr.Zero || ok == null) throw new FstatException(FstatCodes.Window);
                Native.SetText(box, _reason);
                Thread.Sleep(100);
                if (!string.Equals(Native.TextOf(box), _reason, StringComparison.Ordinal))
                    throw new FstatException(FstatCodes.Window);
            }
            catch (Exception)
            {
                CancelPrivacy(hwnd, privacy);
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
            _unknown.Clear();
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

        /// <summary>frmSearch가 떠 있나. <paramref name="quick"/>이면 창 크기로만 본다(UIA를 부르지 않음 — 검색 뒤 쉬지 않고 볼 때)</summary>
        public bool SearchWindowOpen(bool quick = false) => Native.TopWindows(_pid).Any(h => h != MainHwnd && IsSearchWindow(h, quick));

        /// <summary>검색 중 그림 창(frmSearch, 288x40 — 의원 PC)</summary>
        private bool IsSearchWindow(IntPtr hwnd, bool quick = false)
        {
            if (Native.GetWindowRect(hwnd, out var r) && r.Right - r.Left == 288 && r.Bottom - r.Top == 40) return true;
            if (quick) return false;
            try { return _d._uia.FromHandle(hwnd).Properties.AutomationId.ValueOrDefault == "frmSearch"; }
            catch (Exception) { return false; }
        }

        /// <summary>
        /// 엑셀 단추 뒤 새 창: 파일 이름 칸(1001)이 있는 #32770이면 우리 저장 창, 아래쪽 표면 그 앞 사유 창에 정한 글.
        /// 그 밖의 창이 떠 있는 동안에는 사유 창 확인도 저장 창 받기도 하지 않고, 300ms 넘게 떠 있으면 WINDOW
        /// </summary>
        public AutomationElement WaitSaveDialog(bool lower)
        {
            var until = DateTime.UtcNow + SaveWait;
            var privacyDone = false;
            while (DateTime.UtcNow < until)
            {
                CheckCancel();
                until += WaitBackup();
                if (DateTime.UtcNow > _deadline) throw new FstatException(FstatCodes.Slow);
                AutomationElement? privacy = null;
                var privacyHwnd = IntPtr.Zero;
                var candidate = IntPtr.Zero;
                var unknown = new List<IntPtr>();
                foreach (var hwnd in Native.TopWindows(_pid))
                {
                    if (hwnd == MainHwnd || IsSearchWindow(hwnd)) continue;
                    if (privacy == null && Privacy(hwnd) is AutomationElement p)
                    {
                        privacy = p;
                        privacyHwnd = hwnd;
                        continue;
                    }
                    if (candidate == IntPtr.Zero && Native.ClassOf(hwnd) == "#32770")
                    {
                        candidate = hwnd;
                        continue;
                    }
                    unknown.Add(hwnd);
                }
                if (Track(unknown)) throw new FstatException(FstatCodes.Window);
                if (unknown.Count > 0)
                {
                    Thread.Sleep(50);
                    continue;
                }
                if (privacy != null)
                {
                    if (!lower || privacyDone)
                    {
                        CancelPrivacy(privacyHwnd, privacy);
                        throw new FstatException(FstatCodes.Window);
                    }
                    CheckPerson();
                    AnswerPrivacy(privacyHwnd, privacy);
                    privacyDone = true;
                    var gone = DateTime.UtcNow + TimeSpan.FromSeconds(3);
                    while (Native.Alive(privacyHwnd) && DateTime.UtcNow < gone) Thread.Sleep(50);
                    continue;
                }
                if (candidate != IntPtr.Zero)
                {
                    var dialog = _d._uia.FromHandle(candidate);
                    if (ById(dialog, FstatNames.FileName, TimeSpan.FromSeconds(3), ControlType.Edit) == null
                        || ById(dialog, FstatNames.SaveButton, TimeSpan.Zero, ControlType.Button) == null)
                        throw new FstatException(FstatCodes.Window);
                    DialogHwnd = candidate;
                    _dialog = dialog;
                    _dialogSeen = true;
                    _dialogOwner = Native.GetWindow(candidate, Native.GW_OWNER);
                    return dialog;
                }
                Thread.Sleep(100);
            }
            throw new FstatException(FstatCodes.Save); // 단계 save-open → E-AUTO-UIS-SAVE-OPEN(AC-17011.16)
        }

        public void Done()
        {
            _dialog = null;
            DialogHwnd = IntPtr.Zero;
        }

        /// <summary>
        /// 멈추기: 우리가 연 저장 창이 떠 있으면 그 취소(id 2). 엑셀 단추를 누른 뒤 저장 창을 받기 전에 멈췄으면 늦게 뜨는 저장 창 · 사유 창을
        /// 3초 더 찾아 닫는다. 우리가 만들던 파일은 지움
        /// </summary>
        public void Abort()
        {
            try
            {
                if (_dialog != null && Native.Alive(DialogHwnd))
                {
                    CancelDialog(DialogHwnd, _dialog);
                    var until = DateTime.UtcNow + TimeSpan.FromSeconds(3);
                    while (Native.Alive(DialogHwnd) && DateTime.UtcNow < until) Thread.Sleep(100);
                }
                else if (_excelPressed && !_dialogSeen)
                {
                    CloseLate();
                }
            }
            catch (Exception) { }
            try { if (Target != null && File.Exists(Target)) File.Delete(Target); }
            catch (Exception) { }
            Done();
        }

        /// <summary>
        /// 엑셀 단추 뒤 늦게 뜨는 우리 저장 창(파일 이름 칸 1001 · 저장 단추가 있는 #32770)과 사유 창(frmPrivacyMemo)을 3초 동안 찾아
        /// 그 취소로 닫는다 — 열린 저장 창이 남아 사람이 [저장]을 누르면 환자 표가 다운로드 폴더에 생길 수 있어서(AC-17011.8).
        /// 그 밖의 창은 누르지 않는다
        /// </summary>
        private void CloseLate()
        {
            var until = DateTime.UtcNow + LateWait;
            while (DateTime.UtcNow < until)
            {
                foreach (var hwnd in Native.TopWindows(_pid))
                {
                    if (hwnd == MainHwnd || _cancelled.Contains(hwnd)) continue;
                    try
                    {
                        if (Privacy(hwnd) is AutomationElement privacy)
                        {
                            CancelPrivacy(hwnd, privacy);
                            continue;
                        }
                        if (Native.ClassOf(hwnd) != "#32770") continue;
                        var dialog = _d._uia.FromHandle(hwnd);
                        if (ById(dialog, FstatNames.FileName, TimeSpan.Zero, ControlType.Edit) == null
                            || ById(dialog, FstatNames.SaveButton, TimeSpan.Zero, ControlType.Button) == null) continue;
                        CancelDialog(hwnd, dialog);
                        return; // 저장 창을 닫으면 그 뒤에 뜰 것이 없다
                    }
                    catch (Exception e) when (e is not FstatException) { }
                }
                Thread.Sleep(100);
            }
        }
    }
}
