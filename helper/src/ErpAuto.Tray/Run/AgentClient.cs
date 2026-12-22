using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Threading;
using ErpAuto.Core.Contracts;

namespace ErpAuto.Tray.Run;

/// <summary>
/// 붙은 관 하나와 상대(관 서버 exe · 관 주인 SID). 쓰기는 이 관마다 하나씩이고, 닫기는 몇 번 불러도 한 번만 하며
/// 다른 스레드가 닫힘을 기다릴 수 있다
/// </summary>
public sealed class AgentPipe : IDisposable
{
    private readonly ManualResetEventSlim ended = new(false);
    private int disposed;
    private volatile bool cut;
    /// <summary>마지막으로 cancel 한 줄을 쓰는 스레드(관을 닫기 전에 잠깐 기다림)</summary>
    internal volatile Thread? Sender;

    public AgentPipe(Stream stream, string? serverExe, string? ownerSid)
    {
        Stream = stream;
        ServerExe = serverExe;
        OwnerSid = ownerSid;
    }

    public Stream Stream { get; }
    public string? ServerExe { get; }
    public string? OwnerSid { get; }

    /// <summary>이 관에 쓰는 것(일 요청 · cancel)은 하나씩</summary>
    internal object WriteLock { get; } = new();

    /// <summary>[멈추기] 뒤 이 쪽이 관을 끊었음(읽던 줄이 끝난 까닭 = cancel)</summary>
    internal bool WasCut => cut;

    /// <summary>[멈추기]로 끊기: 일꾼은 끊김을 cancel과 같이 하고 회차 폴더를 지운다. 관을 비동기로 열었으니 걸린 읽기도 끝난다</summary>
    internal void Cut()
    {
        cut = true;
        Dispose();
    }

    internal bool WaitEnded(TimeSpan timeout) => ended.Wait(timeout);

    public void Dispose()
    {
        if (Interlocked.Exchange(ref disposed, 1) != 0) return;
        ended.Set();
        try
        {
            Stream.Dispose();
        }
        catch (Exception e) when (e is IOException || e is ObjectDisposedException || e is InvalidOperationException) { }
    }
}

/// <summary>
/// 일꾼 부르기(AC-17019.3 · AC-17003.5): 관이 없으면 예약 작업 `ErpAuto Agent`를 부르고(UAC 없음) 다시 붙는다.
/// 상대가 설치 폴더의 ErpAutoAgent.exe이고 관 주인이 Administrators일 때만 말한다. export · codes는 트레이 쪽에서도 2시간(일꾼 작업 PT2H)까지만 기다린다.
/// [멈추기](AC-17016.2)는 부른 스레드(화면 줄)를 막지 않는다: cancel은 다른 스레드가 쓰고, 2분 안에 일꾼 답이 없으면 관을 끊는다.
/// 일꾼에 붙는 중(예약 작업으로 띄우는 30초)이거나 요청을 쓰는 중에 눌러도 남겨 두었다가 붙은 바로 뒤 보낸다
/// </summary>
public sealed class AgentClient : IAgentLink, IPullLink
{
    public static readonly TimeSpan ExportTimeout = TimeSpan.FromHours(2);
    public static readonly TimeSpan ShortTimeout = TimeSpan.FromMinutes(1);
    public static readonly TimeSpan StartWait = TimeSpan.FromSeconds(30);
    /// <summary>새 판 zip을 보내고 일꾼이 확인해 풀 때까지</summary>
    public static readonly TimeSpan UpdateTimeout = TimeSpan.FromMinutes(2);
    /// <summary>[멈추기] 뒤 일꾼 답을 기다리는 때(AC-17016.2). 지나면 관을 끊는다</summary>
    public static readonly TimeSpan CancelGrace = TimeSpan.FromMinutes(2);
    /// <summary>cancel 한 줄 쓰기가 이 안에 안 끝나면(관이 막힘) 더 기다리지 않고 끊는다</summary>
    public static readonly TimeSpan CancelWriteWait = TimeSpan.FromSeconds(5);
    /// <summary>답 읽기 버퍼: 비동기 관에서 한 바이트씩 읽으면(바이트마다 BeginRead/EndRead) 1MB 답에 수십 초가 걸린다(AC-17003.7)</summary>
    public const int ReadBuffer = 64 * 1024;
    /// <summary>앞 일꾼이 끝나는 중이면 켜 달라는 말이 버려지므로(작업은 하나만 돎) 이만큼 뒤 다시 부른다</summary>
    private static readonly TimeSpan StartAgain = TimeSpan.FromSeconds(5);

    private readonly Func<AgentPipe?> connect;
    private readonly Action startTask;
    private readonly string installDir;
    private readonly TimeSpan exportTimeout;
    private readonly TimeSpan cancelGrace;
    private readonly TimeSpan startWait;
    /// <summary>calling · stopPending · current를 함께 바꾼다</summary>
    private readonly object gate = new();
    private int lastId;
    private volatile AgentPipe? current;
    private volatile int cancelId;
    /// <summary>Call이 도는 중(붙기 · 요청 쓰기 포함)</summary>
    private bool calling;
    /// <summary>관이 붙기 전에 누른 [멈추기]: 붙은 바로 뒤 cancel을 보낸다</summary>
    private bool stopPending;

    public AgentClient(Func<AgentPipe?> connect, Action startTask, string installDir, TimeSpan? exportTimeout = null, TimeSpan? cancelGrace = null, TimeSpan? startWait = null)
    {
        this.connect = connect;
        this.startTask = startTask;
        this.installDir = installDir;
        this.exportTimeout = exportTimeout ?? ExportTimeout;
        this.cancelGrace = cancelGrace ?? CancelGrace;
        this.startWait = startWait ?? StartWait;
    }

    /// <summary>자료 불러오기(spec uis-helper REQ-18105)가 부탁 여럿에 쓸 관을 연다. 못 열면 null과 까닭 번호</summary>
    public IPullPipe? OpenPull(out string? code) => Open(out code) is AgentPipe pipe ? new AgentPull(pipe, cancelGrace) : null;

    /// <summary>
    /// 새 판 넘기기(spec uis-helper REQ-18116). 일꾼이 해시 · 서명 · 판을 스스로 다시 보고 받았으면 null, 아니면 까닭 번호.
    /// 받은 일꾼은 이 트레이가 끝나기를 기다리므로 부른 쪽은 바로 끝나야 한다
    /// </summary>
    public string? HandUpdate(string version, string sha256, string sig, byte[] zip)
    {
        using var pipe = Open(out var code);
        if (pipe == null) return code;
        var id = NextId();
        code = AutoErrors.Agent;
        var talk = Spawn("ErpAuto.Update", () =>
        {
            try
            {
                lock (pipe.WriteLock) PipeLine.Write(pipe.Stream, AgentMessages.UpdateRequest(id, version, sha256, sig, zip));
                var input = new BufferedStream(pipe.Stream, ReadBuffer);
                while (PipeLine.Read(input, PipeLine.ReplyMax) is string line)
                {
                    var reply = AgentMessages.ParseReply(line);
                    if (reply?.Id != id) continue;
                    code = reply.Ok ? null : reply.Code ?? AutoErrors.Agent;
                    return;
                }
            }
            catch (Exception)
            {
                // 끊긴 관 · 한도 넘은 줄: 못 넘긴 것(E-AUTO-AGENT). 어떤 예외든 트레이를 죽이지 않는다
            }
        });
        return talk.Join(UpdateTimeout) ? code : AutoErrors.Agent;
    }

    /// <summary>관을 열고 상대를 본다. 못 열면 null과 까닭 번호</summary>
    private AgentPipe? Open(out string? code)
    {
        code = null;
        var watch = Stopwatch.StartNew();
        var start = TimeSpan.Zero;
        var pipe = connect();
        while (pipe == null && watch.Elapsed < startWait)
        {
            if (watch.Elapsed >= start)
            {
                startTask();
                start = watch.Elapsed + StartAgain;
            }
            pipe = connect();
            if (pipe == null) Thread.Sleep(100);
        }
        if (pipe == null)
        {
            code = AutoErrors.Agent;
            return null;
        }
        code = PeerRule.Check(pipe.ServerExe, installDir, pipe.OwnerSid);
        if (code == null) return pipe;
        pipe.Dispose();
        return null;
    }

    private static AgentReply Fail(string code) => new() { Ok = false, Code = code };

    private int NextId()
    {
        var id = Interlocked.Increment(ref lastId);
        if (id > 0) return id;
        Interlocked.Exchange(ref lastId, 1);
        return 1;
    }

    private static Thread Spawn(string name, Action work)
    {
        var thread = new Thread(() => work()) { IsBackground = true, Name = name };
        thread.Start();
        return thread;
    }

    /// <summary>
    /// 아무 스레드에서(화면 줄 포함) 바로 돌아온다. 붙는 중 · 요청을 쓰는 중이면 남겨 두고(붙은 바로 뒤 보냄),
    /// 도는 일이 없으면 아무것도 하지 않는다(다음 일에 남지 않음)
    /// </summary>
    public void Cancel()
    {
        AgentPipe? pipe;
        lock (gate)
        {
            pipe = current;
            if (pipe == null)
            {
                if (calling) stopPending = true;
                return;
            }
        }
        SendCancel(pipe, inline: false);
    }

    /// <summary>cancel 한 줄을 보낸다. 재기를 쓰기보다 먼저 건다: 쓰기가 막혀도, 일꾼이 답하지 않아도 그 때가 지나면 관을 끊는다(끊김 = cancel)</summary>
    private void SendCancel(AgentPipe pipe, bool inline)
    {
        var id = NextId();
        cancelId = id;
        var sent = new ManualResetEventSlim(false);
        var grace = cancelGrace;
        // FStat 응답 없음 · 백업 기다림이어도 그 때가 지나면 관을 끊는다
        Spawn("ErpAuto.CancelGrace", () =>
        {
            var watch = Stopwatch.StartNew();
            if (sent.Wait(CancelWriteWait < grace ? CancelWriteWait : grace))
            {
                var left = grace - watch.Elapsed;
                if (left > TimeSpan.Zero && pipe.WaitEnded(left)) return;
            }
            if (ReferenceEquals(current, pipe)) pipe.Cut();
        });
        void Write()
        {
            try
            {
                lock (pipe.WriteLock) PipeLine.Write(pipe.Stream, AgentMessages.Request(id, AgentCommand.Cancel));
                sent.Set();
            }
            catch (Exception)
            {
                // 못 썼으면 관을 끊는다: 일꾼은 끊김을 cancel과 같이 하고 회차 폴더를 지운다(어떤 예외든 트레이를 죽이지 않음)
                pipe.Cut();
            }
        }
        // 화면 줄에서 누른 cancel 한 줄은 다른 스레드에서 쓴다(관이 바쁘면 쓰기가 기다릴 수 있다).
        // 붙은 바로 뒤 보내는 남은 cancel은 부른 스레드(회차 스레드)에서 읽기 전에 쓴다
        if (inline) Write();
        else pipe.Sender = Spawn("ErpAuto.CancelWrite", Write);
    }

    private AgentPipe? Connect()
    {
        var pipe = connect();
        if (pipe != null) return pipe;
        startTask();
        var watch = Stopwatch.StartNew();
        var again = StartAgain;
        for (;;)
        {
            pipe = connect();
            if (pipe != null || watch.Elapsed > startWait) return pipe;
            if (watch.Elapsed >= again)
            {
                startTask();
                again = watch.Elapsed + StartAgain;
            }
            Thread.Sleep(250);
        }
    }

    public AgentReply Call(AgentCommand command, string? date, Action<AgentReply>? progress, IReadOnlyList<ExportRule>? rules = null, IReadOnlyList<ExportGroup>? treats = null)
    {
        lock (gate)
        {
            calling = true;
            stopPending = false;
        }
        try
        {
            return CallOnce(command, date, progress, rules, treats);
        }
        finally
        {
            lock (gate)
            {
                calling = false;
                stopPending = false;
            }
        }
    }

    private AgentReply CallOnce(AgentCommand command, string? date, Action<AgentReply>? progress, IReadOnlyList<ExportRule>? rules, IReadOnlyList<ExportGroup>? treats)
    {
        var pipe = Connect();
        if (pipe == null) return Fail(AutoErrors.Agent);
        using (pipe)
        {
            var peer = PeerRule.Check(pipe.ServerExe, installDir, pipe.OwnerSid);
            if (peer != null) return Fail(peer);
            var id = NextId();
            try
            {
                lock (pipe.WriteLock) PipeLine.Write(pipe.Stream, AgentMessages.Request(id, command, date, rules, treats));
            }
            catch (Exception e) when (e is IOException || e is InvalidDataException || e is ObjectDisposedException || e is OperationCanceledException)
            {
                return Fail(AutoErrors.Agent);
            }
            AgentReply? final = null;
            string? code = null;
            // 읽기만 버퍼를 거친다(쓰기는 관에 바로, 줄마다 WriteLock). 한도 1MiB는 PipeLine.Read가 그대로 본다
            var input = new BufferedStream(pipe.Stream, ReadBuffer);
            var reader = new Thread(() =>
            {
                try
                {
                    for (;;)
                    {
                        var line = PipeLine.Read(input, PipeLine.ReplyMax);
                        if (line == null)
                        {
                            code = AutoErrors.Agent;
                            return;
                        }
                        var reply = AgentMessages.ParseReply(line);
                        // cancel 요청의 답({ ok })은 건너뛴다. 도는 일의 답은 E-AUTO-CANCELLED로 온다
                        if (reply != null && reply.Id != id && reply.Id == cancelId) continue;
                        if (reply == null || reply.Id != id)
                        {
                            code = AutoErrors.PipeBad;
                            return;
                        }
                        if (reply.IsProgress)
                        {
                            progress?.Invoke(reply);
                            continue;
                        }
                        final = reply;
                        return;
                    }
                }
                catch (InvalidDataException)
                {
                    code = AutoErrors.PipeBad;
                }
                catch (Exception)
                {
                    // IOException · ObjectDisposedException · OperationCanceledException(끊은 관의 걸린 읽기) 등: 읽는 스레드가 트레이를 죽이지 않게
                    code = AutoErrors.Agent;
                }
            })
            { IsBackground = true, Name = "ErpAuto.AgentRead" };
            bool stopNow;
            lock (gate)
            {
                current = pipe;
                stopNow = stopPending;
                stopPending = false;
            }
            var timeout = command == AgentCommand.Export || command == AgentCommand.Codes || command == AgentCommand.CodesYear ? exportTimeout : ShortTimeout;
            // 멈춘 일꾼: 관을 놓으면 일꾼은 cancel과 같이 하고 회차 폴더를 지운다(design.md 4절)
            try
            {
                // 붙는 중 · 요청을 쓰는 중에 누른 [멈추기](AC-17016.2): 읽기 전에 바로 보낸다
                if (stopNow) SendCancel(pipe, inline: true);
                reader.Start();
                if (!reader.Join(timeout)) return Fail(AutoErrors.UisSlow);
                // [멈추기] 뒤 답이 없어 이 쪽이 끊었으면 cancel로 끝난 것
                if (final == null && pipe.WasCut) return Fail(AutoErrors.Cancelled);
                return final ?? Fail(code ?? AutoErrors.Agent);
            }
            finally
            {
                lock (gate) current = null;
                // 막 보낸 cancel 한 줄은 관을 닫기 전에 잠깐 기다려 내보낸다
                pipe.Sender?.Join(CancelWriteWait);
            }
        }
    }
}
