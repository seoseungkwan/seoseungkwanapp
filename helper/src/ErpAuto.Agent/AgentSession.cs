using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using ErpAuto.Core.Contracts;
using ErpAuto.Fstat;
using ErpAuto.Uis;

namespace ErpAuto.Agent;

/// <summary>FStat 누르기 뮤텍스(AC-17010.3). 이미 잡혀 있으면 `E-AUTO-BUSY`</summary>
public static class FstatLock
{
    public const string Name = @"Global\Seoseungkwan.ErpAuto.Fstat";

    private sealed class Held : IDisposable
    {
        private readonly Mutex _mutex;
        public Held(Mutex mutex) => _mutex = mutex;

        public void Dispose()
        {
            _mutex.ReleaseMutex();
            _mutex.Dispose();
        }
    }

    public static IDisposable? TryTake()
    {
        var mutex = new Mutex(false, Name);
        bool got;
        try
        {
            got = mutex.WaitOne(0);
        }
        catch (AbandonedMutexException)
        {
            got = true;
        }
        if (got) return new Held(mutex);
        mutex.Dispose();
        return null;
    }
}

/// <summary>한 회차의 바꿔 넣을 것(같은 프로세스 시험). exe는 늘 처음 값이다(명령 줄 깃발 없음, AC-17021.5)</summary>
public sealed class AgentOptions
{
    public AgentOptions(IFstatDriver driver, RunFolders folders)
    {
        Driver = driver;
        Folders = folders;
    }

    public IFstatDriver Driver { get; }
    public RunFolders Folders { get; }
    public UisReader? Reader { get; set; }
    public SpanReader? SpanReader { get; set; }
    /// <summary>의사랑 통계 잠금(한 번에 한 회차). 못 쥐면 null</summary>
    public Func<IDisposable?> TakeLock { get; set; } = FstatLock.TryTake;
    public Func<string> Today { get; set; } = () => Ymd.Today(DateTimeOffset.UtcNow);
    /// <summary>아래 표가 늦게 바뀔 때의 기다림(자료 불러오기)</summary>
    public Action<TimeSpan> Pause { get; set; } = Thread.Sleep;
    /// <summary>이 PC의 마지막 입력(유닉스 ms). 저절로 불러올 때 누르기 바로 앞마다 본다(AC-18118.3)</summary>
    public Func<long> LastInput { get; set; } = () => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - (long)new FstatOptions().IdleTime().TotalMilliseconds;
    /// <summary>새 판 받기(spec uis-helper REQ-18116). 없으면 `update`를 거절한다</summary>
    public UpdateSwap? Update { get; set; }
}

/// <summary>
/// 관 손님 하나와 말하기(design.md 4절): `check` · `export` · `codes` · `codes-year` · `cancel`, `update`는 새 판을 확인하고 말하기를 끝낸다(바꾸기는 Program). 표 밖은 `E-AUTO-PIPE-BAD`.
/// 답은 숫자 · 번호뿐(AC-17003.3). 자료 불러오기 `sheet` · `rx`(spec uis-helper)만 엑셀 바이트를 조각으로 넘긴다. 관이 끊기면 `cancel`과 같이 멈추고 회차 폴더를 지운다(AC-17003.8)
/// </summary>
public sealed class AgentSession
{
    private readonly Stream _pipe;
    private readonly AgentOptions _o;
    private readonly object _write = new();

    public AgentSession(Stream pipe, AgentOptions options)
    {
        _pipe = pipe;
        _o = options;
    }

    private UisReader Reader => _o.Reader ?? ((bytes, day) => UisErpRead.ReadFor(bytes, _o.Today(), day));

    private SpanReader Spans => _o.SpanReader ?? ((bytes, from, to) => UisErpRead.ReadCodes(bytes, _o.Today(), new YmdSpan(from, to)));

    private void Send(string line)
    {
        if (Encoding.UTF8.GetByteCount(line) + 1 > PipeLine.ReplyMax) line = AgentMessages.Fail(1, AutoErrors.Agent);
        lock (_write)
        {
            try
            {
                PipeLine.Write(_pipe, line);
            }
            catch (IOException) { }
            catch (ObjectDisposedException) { }
            catch (InvalidOperationException) { }
        }
    }

    /// <summary>엑셀을 받는 일이 도는 중인가. 마지막 답을 보내기 바로 앞에 끈다 — 답을 받자마자 온 다음 부탁이 BUSY가 되지 않게(AC-17003.3)</summary>
    private volatile bool _working;

    private void Finish(string reply)
    {
        _working = false;
        Send(reply);
    }

    public void Run()
    {
        CancellationTokenSource? work = null;
        Task? running = null;
        // 새 판 zip 한 줄이 수십 MB라 읽기만 버퍼를 거친다(쓰기는 관에 바로)
        var input = _o.Update == null ? _pipe : new BufferedStream(_pipe, 64 * 1024);
        var max = _o.Update == null ? PipeLine.RequestMax : PipeLine.UpdateMax;
        try
        {
            for (;;)
            {
                string? line;
                try
                {
                    line = PipeLine.Read(input, max);
                }
                catch (Exception e) when (e is IOException || e is ObjectDisposedException || e is InvalidOperationException)
                {
                    break;
                }
                if (line == null) break;
                var parsed = AgentMessages.ParseRequest(line, _o.Update != null);
                var request = parsed.Request;
                // 긴 줄은 새 판뿐이다. 그 밖은 지금처럼 끊는다(AC-17003.7)
                if (request?.Command != AgentCommand.Update && Encoding.UTF8.GetByteCount(line) > PipeLine.RequestMax) break;
                if (request == null)
                {
                    if (parsed.Id == 0) break;
                    Send(AgentMessages.Fail(parsed.Id, parsed.Code ?? AutoErrors.PipeBad));
                    continue;
                }
                switch (request.Command)
                {
                    case AgentCommand.Check:
                        Send(Check(request.Id));
                        break;
                    case AgentCommand.Cancel:
                        work?.Cancel();
                        Send(AgentMessages.Ok(request.Id));
                        break;
                    case AgentCommand.Export:
                    case AgentCommand.Codes:
                    case AgentCommand.CodesYear:
                    case AgentCommand.Sheet:
                    case AgentCommand.Rx:
                        if (_working)
                        {
                            Send(AgentMessages.Fail(request.Id, AutoErrors.Busy));
                            break;
                        }
                        if (request.Command == AgentCommand.Export)
                        {
                            var bad = request.Rules.All(r => RxRules.Valid(r.Key, r.Code, r.With)) && RxTreats.Valid(Groups(request)) ? AgentMessages.CheckExportDate(request.Date!, _o.Today()) : AutoErrors.PipeBad;
                            if (bad != null)
                            {
                                Send(AgentMessages.Fail(request.Id, bad));
                                break;
                            }
                        }
                        if (Pulls(request) && PullMessages.CheckSpan(request.Report ?? "rx", request.From!, request.To!, _o.Today()) is string span)
                        {
                            Send(AgentMessages.Fail(request.Id, span));
                            break;
                        }
                        work?.Dispose();
                        work = new CancellationTokenSource();
                        var token = work.Token;
                        _working = true;
                        running = Task.Run(() =>
                        {
                            try { Work(request, token); }
                            catch (Exception)
                            {
                                _working = false; // 답을 보낸 뒤에는 건드리지 않는다(그새 다음 일이 켰을 수 있음)
                                throw;
                            }
                        });
                        break;
                    case AgentCommand.Update when _o.Update != null:
                        var refused = _working ? AutoErrors.Busy : _o.Update.Stage(request);
                        Send(refused == null ? AgentMessages.Ok(request.Id) : AgentMessages.Fail(request.Id, refused));
                        if (refused == null) return;
                        break;
                    default:
                        Send(AgentMessages.Fail(request.Id, AutoErrors.PipeBad));
                        break;
                }
            }
        }
        finally
        {
            // 관 끊김 = cancel: 도는 일을 멈추고 회차 폴더가 지워질 때까지 기다린다
            work?.Cancel();
            try
            {
                running?.Wait(TimeSpan.FromMinutes(3));
            }
            catch (AggregateException) { }
            work?.Dispose();
        }
    }

    private static readonly string[] States = { "running", "login", "none" };

    private string Check(int id)
    {
        try
        {
            var c = _o.Driver.Check();
            var i = Array.IndexOf(States, c.Fstat);
            return AgentMessages.CheckReply(id, i < 0 ? FstatState.None : (FstatState)i, c.Version, c.Screen);
        }
        catch (FstatException e)
        {
            return AgentMessages.Fail(id, ExportRun.Map(e.Code));
        }
        catch (Exception)
        {
            return AgentMessages.Fail(id, AutoErrors.Agent);
        }
    }

    private void Work(AgentRequest request, CancellationToken cancel)
    {
        string reply;
        // export가 보고서 2를 읽었으면 그 코드 줄: 회차가 실패 · 멈춤으로 끝나도 실패 답에 싣는다(코드 · 이름 · 총투여량만, AC-17015.2 · 17003.3)
        IReadOnlyList<CodeRow>? rows = null;
        IDisposable? held;
        try
        {
            held = _o.TakeLock();
        }
        catch (Exception)
        {
            // 잠금을 열 수도 없음(다른 권한이 만듦 등): 답 없이 끝나면 트레이가 끝없이 기다린다
            Finish(AgentMessages.Fail(request.Id, AutoErrors.Agent));
            return;
        }
        using (held)
        {
            if (held == null)
            {
                Finish(AgentMessages.Fail(request.Id, AutoErrors.Busy));
                return;
            }
            try
            {
                // 지난 회차가 남긴 것(그때 한셀이 잡고 있던 것)을 먼저 지우고, 속이 남아 있으면 새로 받지 않는다(AC-17012.6)
                _o.Folders.CleanLeftovers();
                if (_o.Folders.HasRows()) throw new AgentException(AutoErrors.UisLeft);
                using var run = _o.Folders.Create();
                ProgressSink progress = (done, total, report, inputAt) => Send(AgentMessages.Progress(request.Id, done, total, report, inputAt));
                if (request.Command == AgentCommand.Export)
                {
                    reply = AgentMessages.ExportReply(request.Id, ExportRun.Run(_o.Driver, run, Reader, request.Date!, cancel, progress, r => rows = r,
                        request.Rules.Select(r => new RxRule(r.Key, r.Code, r.With, r.All)).ToList(), Groups(request),
                        rx => Send(AgentMessages.Progress(request.Id, 1, ExportRun.Total, 2, _o.Driver.LastInputAt, rx))));
                }
                else if (Pulls(request))
                {
                    new PullRun(_o.Driver, run, request, _o.Today(), cancel, progress, Send, _o.Pause, _o.LastInput).Run();
                    reply = AgentMessages.Ok(request.Id);
                }
                else if (request.Command == AgentCommand.CodesYear)
                {
                    var year = ExportRun.Year(_o.Driver, run, Spans, _o.Today(), request.Days, cancel, progress);
                    reply = AgentMessages.YearReply(request.Id, year.From, year.To, year.Rows, year.Missing, year.Code, year.Cut);
                }
                else
                {
                    var codes = ExportRun.Codes(_o.Driver, run, Reader, _o.Today(), cancel, progress);
                    reply = AgentMessages.CodesReply(request.Id, codes.Rows, codes.Date);
                }
            }
            catch (AgentException e)
            {
                reply = AgentMessages.Fail(request.Id, e.Code, rows);
            }
            catch (FstatException e)
            {
                reply = AgentMessages.Fail(request.Id, AutoErrors.StepAt(ExportRun.Map(e.Code), e.Step), rows);
            }
            catch (Exception)
            {
                reply = AgentMessages.Fail(request.Id, cancel.IsCancellationRequested ? AutoErrors.Cancelled : AutoErrors.Agent, rows);
            }
            // 회차 폴더를 지운 뒤(성공 · 실패 · 멈추기 모두) 환자 줄이 남았으면 답은 LEFT(AC-17012.6)
            if (_o.Folders.HasRows()) reply = AgentMessages.Fail(request.Id, AutoErrors.UisLeft, rows);
        }
        Finish(reply);
    }

    private static bool Pulls(AgentRequest request) => request.Command == AgentCommand.Sheet || request.Command == AgentCommand.Rx;

    private static List<RxGroup> Groups(AgentRequest request) => request.Treats.Select(t => new RxGroup(t.Key, t.Codes)).ToList();
}
