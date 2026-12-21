using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using ErpAuto.Core.Contracts;
using ErpAuto.Fstat;
using ErpAuto.Uis;

namespace ErpAuto.Agent;

/// <summary>
/// 기간별처방통계의 환자 줄(REQ-17024 · 17025): 위쪽 표를 받은 바로 뒤, 규칙이나 치료별 신환에 쓰는 코드의 줄만 한 번씩 눌러 아래 오른쪽 표(환자 줄)를 받는다.
/// 자리는 아래 왼쪽 표(날짜별 합, 환자 정보 없음)의 [처방] 이름과 총투여량으로 확인한 뒤에만 믿는다. 차트번호는 ExportRun의 셈까지만 쓰고 관으로 나가지 않는다
/// </summary>
public sealed class RxPatients
{
    /// <summary>자리 확인 한 번에 누르는 수(AC-17024.7)</summary>
    public const int Presses = 3;
    /// <summary>한 줄을 보이게 하려고 밀림 막대를 누르는 수(AC-17024.6)</summary>
    public const int Scrolls = 40;
    /// <summary>받기를 못 한 수가 이만큼이면 남은 코드는 더 보지 않는다</summary>
    private const int MaxFails = 2;
    /// <summary>이 단계 전체의 한도. 넘으면 남은 코드는 못 알아냄</summary>
    public static readonly TimeSpan Limit = TimeSpan.FromMinutes(10);
    /// <summary>규칙 줄도 있을 때 신환만 보는 줄을 보는 한도. 나머지는 규칙 줄 몫이다(AC-17025.6)</summary>
    public static readonly TimeSpan ExtraLimit = TimeSpan.FromMinutes(6);
    /// <summary>아래 표가 늦게 바뀔 때 한 번 더 받기 전 기다림</summary>
    private static readonly TimeSpan Late = TimeSpan.FromSeconds(1);

    private readonly IFstatDriver _driver;
    private readonly RunFolder _run;
    private readonly string _date;
    private readonly IReadOnlyList<RxRow> _lines;
    private readonly CancellationToken _cancel;
    private readonly Action<TimeSpan> _pause;
    private readonly DateTime _start = DateTime.UtcNow;
    private TimeSpan _extraLimit = Limit;
    /// <summary>지금 줄이 신환만 보는 줄(규칙에 안 쓰는 줄)인가. 여기서 막힌 것은 규칙 줄을 막지 않는다(AC-17025.6)</summary>
    private bool _extra;
    private bool _extraDead;
    private int _extraFails;

    /// <summary>온전히 보이는 줄 수(0 = 아직 안 물음)</summary>
    private int _visible;
    /// <summary>맨 위에 보이는 줄(자리 확인됨). 모르면 null</summary>
    private int? _top;
    /// <summary>맨 위 줄일 수 있는 것(누를 자리를 고를 때만). 이름 · 총투여량이 같은 줄이 나왔으면 둘 이상</summary>
    private int[] _tops = { 0 };
    /// <summary>지금 골라진 줄(표로 확인됨). 모르면 -1</summary>
    private int _selected = -1;
    /// <summary>아래 표에서 마지막으로 본 이름 · 총투여량 합(처음에는 검색 바로 뒤의 첫 줄, 합을 모르면 null). 아래 표가 아직 이것이면 안 바뀐 것이다</summary>
    private string _seenName = "";
    private double? _seenSum;
    /// <summary>이번에 그 줄의 환자 줄 표까지 받아 봤나</summary>
    private bool _asked;
    /// <summary>눌렀지만 아래 표가 바뀐 것을 아직 못 본 자리. 다음 확인은 이 자리를 다시 누른다 — 표가 한 박자씩 늦으면 다른 자리를 눌렀을 때 앞 자리 줄이 나와 자리를 잘못 알게 된다</summary>
    private int? _unseen;
    private int _fails;
    private bool _dead;

    private RxPatients(IFstatDriver driver, RunFolder run, string date, IReadOnlyList<RxRow> lines, CancellationToken cancel, Action<TimeSpan> pause)
    {
        _driver = driver;
        _run = run;
        _date = date;
        _lines = lines;
        _cancel = cancel;
        _pause = pause;
        if (lines.Count == 0) return;
        _seenName = lines[0].NameKey;
        _seenSum = lines[0].Qty;
    }

    /// <summary>줄 · 코드마다 뺄 수(못 알아냈으면 Qty 없음). 회차를 멈출 번호만 AgentException으로 던진다(AC-17024.10)</summary>
    public static IReadOnlyList<RxExcluded> Run(IFstatDriver driver, RunFolder run, string date, IReadOnlyList<RxRow> lines, IReadOnlyList<RxRule> rules, CancellationToken cancel, Action<TimeSpan>? pause = null) =>
        RxRules.Count(lines, rules, Slips(driver, run, date, lines, RxRules.Needed(lines, rules), Array.Empty<int>(), cancel, pause));

    /// <summary>볼 줄(ruled = 규칙에 쓰는 줄, others = 신환만 보는 줄)마다 차트번호별 총투여량을 위에서 아래로 한 번씩. 못 읽은 줄은 null. 회차를 멈출 번호만 던진다</summary>
    public static IReadOnlyDictionary<int, IReadOnlyDictionary<long, double>?> Slips(IFstatDriver driver, RunFolder run, string date, IReadOnlyList<RxRow> lines, IReadOnlyList<int> ruled,
        IReadOnlyList<int> others, CancellationToken cancel, Action<TimeSpan>? pause = null)
    {
        var slips = new Dictionary<int, IReadOnlyDictionary<long, double>?>();
        var walk = new RxPatients(driver, run, date, lines, cancel, pause ?? Thread.Sleep);
        if (ruled.Count > 0) walk._extraLimit = ExtraLimit;
        foreach (var i in ruled.Concat(others).Distinct().OrderBy(i => i))
        {
            walk._extra = !ruled.Contains(i);
            slips[i] = walk.Read(i);
        }
        return slips;
    }

    // ---- 줄 하나 ----

    private IReadOnlyDictionary<long, double>? Read(int i)
    {
        if (Stopped || _lines[i].Qty == null) return null;
        try
        {
            if (_visible == 0) _visible = _driver.RxVisible(_cancel);
            if (_visible <= 0) return Give();
            // 자리가 어긋났으면 자리 확인부터 한 번 더
            for (var n = 0; n < 2 && !Stopped; n++)
            {
                if (!Show(i)) return Give();
                _asked = false;
                if ((Only(i) ? Alone(i) : Twin(i)) is IReadOnlyDictionary<long, double> charts) return charts;
                Forget();
                if (_asked) return null; // 환자 줄 표는 두 번까지만(AC-17024.12 · 17024.13)
            }
            return null;
        }
        catch (FstatException e) { return Failed(ExportRun.CodeOf(e)); }
        catch (AgentException e) { return Failed(e.Code); }
    }

    /// <summary>이름 + 총투여량이 하나뿐인 줄: 누르고 그 줄 것이 맞을 때만</summary>
    private IReadOnlyDictionary<long, double>? Alone(int i) => Press(i) ? Charts(i) : null;

    /// <summary>이름 + 총투여량이 같은 줄이 또 있음(AC-17024.13): 앞뒤로 하나뿐인 줄을 눌러 바뀜과 자리를 확인한다</summary>
    private IReadOnlyDictionary<long, double>? Twin(int i)
    {
        var top = _top!.Value;
        // 바로 앞 확인이 하나뿐인 줄이면 그대로 쓴다
        if (!(_selected >= 0 && Only(_selected)) && !Again(i, top)) return null;
        var charts = Press(i) ? Charts(i) : null;
        return charts != null && Again(i, top) ? charts : null;
    }

    /// <summary>가까운 하나뿐인 줄을 눌러 맨 위 줄이 그대로인지 본다</summary>
    private bool Again(int i, int top)
    {
        var near = Enumerable.Range(top, Math.Max(0, Math.Min(_visible, _lines.Count - top))).Where(k => !Seen(k) && Only(k))
            .OrderBy(k => Math.Abs(k - i)).DefaultIfEmpty(-1).First();
        return near >= 0 && Prove(near - top) && _top == top;
    }

    /// <summary>그 줄을 누르고, 왼쪽 표(환자 정보 없음)로 바뀐 것을 본 뒤에만 true(다른 줄의 환자 줄을 읽지 않게)</summary>
    private bool Press(int i)
    {
        if (_selected == i) return true;
        _selected = -1;
        if (!Click(i - _top!.Value)) return false;
        if (Twice(false, i) is not RxSlip slip) return false;
        Saw(slip);
        return true;
    }

    private IReadOnlyDictionary<long, double>? Charts(int i)
    {
        _asked = true;
        var slip = Twice(true, i);
        if (slip == null) return null;
        _selected = i;
        Saw(slip);
        return slip.Charts;
    }

    /// <summary>아래 표 하나를 받아 그 줄 것이면 그것. 아니면 1초 뒤 한 번 더(늦게 바뀜), 그래도 아니면 null</summary>
    private RxSlip? Twice(bool patients, int i)
    {
        for (var n = 0; n < 2; n++)
        {
            if (n > 0) _pause(Late);
            var slip = Take(patients);
            // 환자 줄이 하나도 없는 환자 표는 환자가 없다는 뜻으로 보지 않는다
            if (Fits(slip, i) && (!patients || slip!.Charts!.Count > 0)) return slip;
        }
        return null;
    }

    private bool Click(int slot)
    {
        var before = _unseen;
        _unseen = slot;
        if (_driver.RxClick(slot, _cancel)) return true;
        _unseen = before; // 누르지 않았다
        Stop(); // 누를 조건이 한도 안에 안 맞음: 코드마다 또 기다리지 않는다
        return false;
    }

    /// <summary>남은 코드는 더 보지 않는다. 신환만 보는 줄에서 막혔으면 그런 줄만</summary>
    private void Stop()
    {
        if (_extra) _extraDead = true;
        else _dead = true;
    }

    private bool Stopped => _dead || (_extra && _extraDead);

    private IReadOnlyDictionary<long, double>? Give()
    {
        Stop();
        return null;
    }

    private IReadOnlyDictionary<long, double>? Failed(string code)
    {
        if (ExportRun.Fatal(code)) throw new AgentException(code);
        _run.Sweep();
        Forget();
        if ((_extra ? ++_extraFails : ++_fails) >= MaxFails) Stop();
        return null;
    }

    // ---- 자리 ----

    private void Forget()
    {
        _top = null;
        _selected = -1;
    }

    /// <summary>그 줄이 보이고 자리가 확인된 화면으로(AC-17024.6 · 17024.7)</summary>
    private bool Show(int i)
    {
        if (_top == null && !Locate(i)) return false;
        for (var n = 0; ; n++)
        {
            if (DateTime.UtcNow - _start >= (_extra ? _extraLimit : Limit)) return false;
            var top = _top!.Value;
            if (i >= top && i < top + _visible) return true;
            var down = i > top;
            if (n == Scrolls || !_driver.RxScroll(down ? RxMove.PageDown : RxMove.LineUp, _cancel)) return false;
            Forget();
            // 한 쪽은 보이는 줄 수보다 0 ~ 2줄 더, 화살표는 1 ~ 3줄 밀린다(의원 PC 점검 4)
            _tops = Enumerable.Range(0, 3).Select(k => down ? Math.Min(top + _visible + k, MaxTop) : Math.Max(0, top - 1 - k)).Distinct().ToArray();
            if (!Locate(i)) return false;
            if (down ? _top <= top : _top >= top) return false; // 막대가 더 안 움직임
        }
    }

    /// <summary>맨 아래까지 밀었을 때 맨 위 줄(화면에는 엑셀에 없는 줄이 하나 더 있을 수 있음)</summary>
    private int MaxTop => Math.Max(0, _lines.Count + 1 - _visible);

    /// <summary>줄 하나를 눌러 맨 위에 보이는 줄이 몇 번째인지 정한다. 세 번까지</summary>
    private bool Locate(int i)
    {
        var tried = new HashSet<int>();
        for (var n = 0; n < Presses && !Stopped; n++)
        {
            if ((_unseen ?? Pick(i, tried)) is not int slot) return false;
            tried.Add(slot);
            if (Prove(slot)) return true;
        }
        return false;
    }

    /// <summary>자리 확인에 누를 자리: 하나뿐인 줄일 자리 가운데 볼 줄에서 가장 가까운 것. 지금 골라져 있는 줄은 눌러도 바뀜을 볼 수 없어 뺀다</summary>
    private int? Pick(int i, HashSet<int> tried)
    {
        var want = Math.Max(0, Math.Min(_visible - 1, i - _tops[0]));
        return Enumerable.Range(0, _visible).Where(s => !tried.Contains(s) && _tops.All(t => t + s < _lines.Count && !Seen(t + s)))
            .OrderBy(s => _tops.Count(t => !Only(t + s))).ThenBy(s => Math.Abs(s - want)).Select(s => (int?)s).FirstOrDefault();
    }

    /// <summary>그 자리를 눌러 골라진 줄이 하나로 정해지면 자리를 적는다</summary>
    private bool Prove(int slot)
    {
        _selected = -1;
        if (!Click(slot)) return false;
        for (var n = 0; n < 2; n++)
        {
            if (n > 0) _pause(Late);
            var slip = Take(false);
            // 앞에 본 것 그대로거나 못 읽은 표면 아직 안 바뀐 것이다
            if (slip == null || !slip.Clean(_date) || Seen(slip.Name, slip.Sum)) continue;
            Saw(slip);
            var hits = Enumerable.Range(0, _lines.Count).Where(k => Fits(slip, k)).ToList();
            var tops = hits.Select(k => k - slot).Where(t => t >= 0 && t <= MaxTop).ToArray();
            if (tops.Length > 0) _tops = tops;
            if (hits.Count != 1 || tops.Length != 1 || _lines[hits[0]].Qty == null) return false; // 이름만으로는 정하지 않는다
            _top = tops[0];
            _selected = hits[0];
            return true;
        }
        return false;
    }

    // ---- 견주기 ----

    private void Saw(RxSlip slip)
    {
        _unseen = null;
        _seenName = slip.Name;
        _seenSum = slip.Sum;
    }

    /// <summary>마지막으로 본 아래 표와 같은가. 총투여량을 모르면 이름만 같아도 같을 수 있다고 본다</summary>
    private bool Seen(string name, double? sum) => name == _seenName && Same(sum, _seenSum);

    private bool Seen(int k) => Seen(_lines[k].NameKey, _lines[k].Qty);

    private static bool Same(double? a, double? b) => a == null || b == null || a == b;

    private bool Alike(int a, int b) => _lines[a].NameKey == _lines[b].NameKey && Same(_lines[a].Qty, _lines[b].Qty);

    /// <summary>이름 + 총투여량이 그날 표에서 하나뿐인 줄</summary>
    private bool Only(int i) => _lines[i].Qty != null && Enumerable.Range(0, _lines.Count).Count(k => Alike(k, i)) == 1;

    private bool Fits(RxSlip? slip, int i) => slip != null && slip.Clean(_date) && Same(slip.Sum, _lines[i].Qty) && slip.Name == _lines[i].NameKey;

    private RxSlip? Take(bool patients) => RxSlip.Read(ExportRun.Bytes(_run, _driver.RxExport(patients, _run.Path, _cancel)), patients);
}
