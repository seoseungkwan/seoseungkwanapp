using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using ErpAuto.Core.Contracts;
using ErpAuto.Core.Schedule;
using ErpAuto.Fstat;
using ErpAuto.Uis;

namespace ErpAuto.Agent;

/// <summary>
/// 자료 불러오기 부탁 하나(spec uis-helper REQ-18103 · 18104): `sheet` = 표 하나, `rx` = 기간별처방통계와 처방마다의 환자 줄.
/// 엑셀은 읽고 바로 지운 바이트(<see cref="ExportRun.Bytes"/>)만 관 조각으로 넘긴다. 환자 줄은 여기서 읽지 않고 파일 · 기록에 남기지 않는다.
/// 실패는 던지고 끝 답은 부른 쪽이 보낸다
/// </summary>
internal sealed class PullRun
{
    /// <summary>표 하나의 한도: 하루 · 기간</summary>
    private static readonly TimeSpan DayLimit = TimeSpan.FromMinutes(2), SpanLimit = TimeSpan.FromMinutes(3);

    private readonly IFstatDriver _driver;
    private readonly RunFolder _run;
    private readonly AgentRequest _ask;
    private readonly string _from, _to, _today;
    private readonly CancellationToken _cancel;
    private readonly ProgressSink _progress;
    private readonly Action<string> _send;
    private readonly Action<TimeSpan> _pause;
    private readonly Func<long> _lastInput;
    /// <summary>누르기 바로 앞에 사람이 쓰는 것을 봄</summary>
    private bool _person;
    /// <summary>진행: 답한 표(file · miss) 수 / 모두</summary>
    private int _done, _total = 1;
    /// <summary>넘긴 엑셀 수(관 말 file 번호)</summary>
    private int _files;

    public PullRun(IFstatDriver driver, RunFolder run, AgentRequest ask, string today, CancellationToken cancel, ProgressSink progress, Action<string> send, Action<TimeSpan> pause, Func<long> lastInput)
    {
        _driver = driver;
        _run = run;
        _ask = ask;
        _from = ask.From!;
        _to = ask.To!;
        _today = today;
        _cancel = cancel;
        _progress = progress;
        _send = send;
        _pause = pause;
        _lastInput = lastInput;
    }

    public void Run()
    {
        var rx = _ask.Command == AgentCommand.Rx;
        var report = rx ? "rx" : _ask.Report!;
        var lower = !rx && _ask.Grid == "lower";
        var no = FstatReports.Pull(report, lower).No;
        void Tell(long at) => _progress(_done, _total, no, at);
        _driver.InputSent += Tell;
        // 저절로 부탁만: 트레이는 진행이 올 때만 보므로, 검색이 도는 사이 돌아온 사람은 누르기 바로 앞에 여기서 본다(AC-18118.3)
        if (_ask.Since is long since) _driver.Interrupted = () => _person = _person || ScheduleRules.PauseForInput(false, RunStep.Export, _lastInput(), since, _driver.LastInputAt);
        try
        {
            if (rx) Rx(Tell);
            else Sheet(report, lower);
            Tell(_driver.LastInputAt);
        }
        catch (Exception e) when (_person && !_cancel.IsCancellationRequested && Stopped(e))
        {
            throw new AgentException(AutoErrors.NotIdle);
        }
        finally
        {
            _driver.InputSent -= Tell;
            _driver.Interrupted = null;
        }
        if (_cancel.IsCancellationRequested) throw new AgentException(AutoErrors.Cancelled);
    }

    private static bool Stopped(Exception e) => e is FstatException { Code: FstatCodes.Cancelled } || e is AgentException { Code: AutoErrors.Cancelled };

    private void Sheet(string report, bool lower)
    {
        var path = _ask.Pick is int row ? _driver.SheetRow(report, row, _from, _to, _run.Path, _cancel) : Search(report, lower);
        if (path == null)
        {
            Miss(AutoErrors.PullRow, null, null);
            return;
        }
        var bytes = ExportRun.Bytes(_run, path);
        if (!UisErpRead.AskedSpan(bytes, _from, _to, lower)) throw new AgentException(AutoErrors.UisWrongDay);
        Give(bytes);
    }

    private string Search(string report, bool lower) =>
        _driver.Sheet(report, lower, _from, _to, _run.Path, _from == _to ? DayLimit : SpanLimit, _cancel);

    private void Rx(Action<long> tell)
    {
        var bytes = ExportRun.Bytes(_run, Search("rx", false));
        var top = UisErpRead.ReadCodes(bytes, _today, new YmdSpan(_from, _to));
        if (top.Read is not RxRead read) throw new AgentException(ExportRun.Map(top.Code));
        Give(bytes);
        var lines = read.Lines;
        var asked = new HashSet<string>(_ask.Codes.Select(UisSettings.CodeKey), StringComparer.Ordinal);
        // 합계 줄 · 코드가 없는 줄은 누르지 않는다
        var need = Enumerable.Range(0, lines.Count).Where(i => UisRxText.Is(lines[i].Code) && (asked.Count == 0 || asked.Contains(UisSettings.CodeKey(lines[i].Code)))).ToList();
        _total = 1 + need.Count;
        tell(_driver.LastInputAt);
        RxPatients.Pull(_driver, _run, _from, _to, lines, need, _cancel, _pause, (i, patients, why) =>
        {
            var name = lines[i].Name is string text && UisRxText.Is(text) ? text : null;
            if (patients != null) Give(patients, lines[i].Code, name, lines[i].Qty);
            else Miss(why!, lines[i].Code, name);
            tell(_driver.LastInputAt);
        });
    }

    private void Give(byte[] bytes, string? code = null, string? name = null, double? qty = null)
    {
        foreach (var line in PullMessages.File(_ask.Id, _files, bytes, code, name, qty))
        {
            if (_cancel.IsCancellationRequested) throw new AgentException(AutoErrors.Cancelled);
            _send(line);
        }
        _files++;
        _done++;
    }

    private void Miss(string why, string? code, string? name)
    {
        _send(PullMessages.Miss(_ask.Id, why, code, name));
        _done++;
    }
}
