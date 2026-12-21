using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using ErpAuto.Core.Contracts;
using ErpAuto.Fstat;
using ErpAuto.Uis;

namespace ErpAuto.Agent;

/// <summary>
/// 같이 있으면 세지 않을 처방(REQ-17024): 기간별처방통계를 받은 바로 뒤, 규칙에 넣은 코드의 줄만 한 번씩 눌러 아래 오른쪽 표(환자 줄)를 받아 뺄 수를 센다.
/// 자리는 아래 왼쪽 표(날짜별 합, 환자 정보 없음)의 [처방] 이름과 총투여량으로 확인한 뒤에만 믿는다. 차트번호는 이 클래스 밖으로 나가지 않는다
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
    /// <summary>아래 표가 늦게 바뀔 때 한 번 더 받기 전 기다림</summary>
    private static readonly TimeSpan Late = TimeSpan.FromSeconds(1);

    private readonly IFstatDriver _driver;
    private readonly RunFolder _run;
    private readonly string _date;
    private readonly IReadOnlyList<RxRow> _lines;
    private readonly HashSet<int> _need;
    private readonly CancellationToken _cancel;
    private readonly Action<TimeSpan> _pause;
    private readonly DateTime _until = DateTime.UtcNow + Limit;

    /// <summary>온전히 보이는 줄 수(0 = 아직 안 물음)</summary>
    private int _visible;
    /// <summary>맨 위에 보이는 줄(자리 확인됨). 모르면 null</summary>
    private int? _top;
    /// <summary>맨 위 줄일 수 있는 것(누를 자리를 고를 때만). 이름 · 총투여량이 같은 줄이 나왔으면 둘 이상</summary>
    private int[] _tops = { 0 };
    /// <summary>지금 골라진 줄(표로 확인됨). 모르면 -1</summary>
    private int _selected = -1;
    /// <summary>아래 표에서 마지막으로 본 줄(처음에는 검색 바로 뒤의 첫 줄). 아래 표가 아직 이 줄과 이름 · 총투여량이 같으면 안 바뀐 것으로 보고, 자리 확인에도 쓰지 않는다</summary>
    private int _last;
    /// <summary>눌렀지만 아래 표가 바뀐 것을 아직 못 본 자리. 다음 확인은 이 자리를 다시 누른다 — 표가 한 박자씩 늦으면 다른 자리를 눌렀을 때 앞 자리 줄이 나와 자리를 잘못 알게 된다</summary>
    private int? _unseen;
    private int _fails;
    private bool _dead;

    private RxPatients(IFstatDriver driver, RunFolder run, string date, IReadOnlyList<RxRow> lines, IEnumerable<int> need, CancellationToken cancel, Action<TimeSpan> pause)
    {
        _driver = driver;
        _run = run;
        _date = date;
        _lines = lines;
        _need = new HashSet<int>(need);
        _cancel = cancel;
        _pause = pause;
    }

    /// <summary>줄 · 코드마다 뺄 수(못 알아냈으면 Qty 없음). 회차를 멈출 번호만 AgentException으로 던진다(AC-17024.10)</summary>
    public static IReadOnlyList<RxExcluded> Run(IFstatDriver driver, RunFolder run, string date, IReadOnlyList<RxRow> lines, IReadOnlyList<RxRule> rules, CancellationToken cancel, Action<TimeSpan>? pause = null)
    {
        var slips = new Dictionary<int, IReadOnlyDictionary<long, double>?>();
        var need = RxRules.Needed(lines, rules);
        var walk = new RxPatients(driver, run, date, lines, need, cancel, pause ?? Thread.Sleep);
        foreach (var i in need) slips[i] = walk.Read(i);
        return RxRules.Count(lines, rules, slips);
    }

    // ---- 줄 하나 ----

    private IReadOnlyDictionary<long, double>? Read(int i)
    {
        if (_dead || _lines[i].Qty == null) return null;
        try
        {
            if (_visible == 0) _visible = _driver.RxVisible(_cancel);
            if (_visible <= 0) return Give();
            // 자리가 어긋났으면 자리 확인부터 한 번 더
            for (var n = 0; n < 2 && !_dead; n++)
            {
                if (!Show(i)) return Give();
                if ((Only(i) ? Alone(i) : Twin(i)) is IReadOnlyDictionary<long, double> charts) return charts;
                Forget();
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
        var near = Enumerable.Range(top, Math.Max(0, Math.Min(_visible, _lines.Count - top))).Where(k => k != _last && Only(k))
            .OrderBy(k => Math.Abs(k - i)).DefaultIfEmpty(-1).First();
        return near >= 0 && Prove(near - top) && _top == top;
    }

    /// <summary>그 줄을 누른다. 앞에 골라진 줄이 규칙에 넣은 코드가 아니면 왼쪽 표로 바뀐 것을 본 뒤에만 true(다른 코드의 환자 줄을 읽지 않게)</summary>
    private bool Press(int i)
    {
        if (_selected == i) return true;
        var mine = _selected >= 0 && _need.Contains(_selected);
        _selected = -1;
        if (!Click(i - _top!.Value)) return false;
        if (mine) return true;
        if (Twice(false, i) == null) return false;
        _unseen = null;
        return true;
    }

    private IReadOnlyDictionary<long, double>? Charts(int i)
    {
        var slip = Twice(true, i);
        if (slip == null) return null;
        _selected = _last = i;
        _unseen = null;
        return slip.Charts;
    }

    /// <summary>아래 표 하나를 받아 그 줄 것이면 그것. 아니면 1초 뒤 한 번 더(늦게 바뀜), 그래도 아니면 null</summary>
    private RxSlip? Twice(bool patients, int i)
    {
        for (var n = 0; n < 2; n++)
        {
            if (n > 0) _pause(Late);
            var slip = Take(patients);
            if (Fits(slip, i)) return slip;
        }
        return null;
    }

    private bool Click(int slot)
    {
        _unseen = slot;
        if (_driver.RxClick(slot, _cancel)) return true;
        _dead = true; // 누를 조건이 한도 안에 안 맞음: 코드마다 또 기다리지 않는다
        return false;
    }

    /// <summary>남은 코드는 더 보지 않는다</summary>
    private IReadOnlyDictionary<long, double>? Give()
    {
        _dead = true;
        return null;
    }

    private IReadOnlyDictionary<long, double>? Failed(string code)
    {
        if (ExportRun.Fatal(code)) throw new AgentException(code);
        _run.Sweep();
        Forget();
        if (++_fails >= MaxFails) _dead = true;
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
            if (DateTime.UtcNow >= _until) return false;
            var top = _top!.Value;
            if (i >= top && i < top + _visible) return true;
            var down = i > top;
            if (n == Scrolls || !_driver.RxScroll(down ? RxMove.PageDown : RxMove.LineUp, _cancel)) return false;
            Forget();
            _tops = new[] { down ? Math.Min(top + _visible, MaxTop) : Math.Max(0, top - 1) };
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
        for (var n = 0; n < Presses && !_dead; n++)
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
        return Enumerable.Range(0, _visible).Where(s => !tried.Contains(s) && _tops.All(t => t + s < _lines.Count && !Alike(t + s, _last)))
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
            var hits = Enumerable.Range(0, _lines.Count).Where(k => Fits(slip, k)).ToList();
            // 앞에 골라졌던 줄 그대로(또는 모르는 표)면 아직 안 바뀐 것이다
            if (hits.Count == 0 || hits.Contains(_last)) continue;
            _unseen = null;
            _last = hits[0];
            var tops = hits.Select(k => k - slot).Where(t => t >= 0 && t <= MaxTop).ToArray();
            if (tops.Length > 0) _tops = tops;
            if (hits.Count != 1 || tops.Length != 1) return false;
            _top = tops[0];
            _selected = hits[0];
            return true;
        }
        return false;
    }

    // ---- 견주기 ----

    private bool Alike(int a, int b) => _lines[a].Qty == _lines[b].Qty && _lines[a].NameKey == _lines[b].NameKey;

    /// <summary>이름 + 총투여량이 그날 표에서 하나뿐인 줄</summary>
    private bool Only(int i) => _lines[i].Qty != null && Enumerable.Range(0, _lines.Count).Count(k => Alike(k, i)) == 1;

    private bool Fits(RxSlip? slip, int i) => slip != null && slip.Clean(_date) && slip.Sum == _lines[i].Qty && slip.Name == _lines[i].NameKey;

    private RxSlip? Take(bool patients) => RxSlip.Read(ExportRun.Bytes(_run, _driver.RxExport(patients, _run.Path, _cancel)), patients);
}
