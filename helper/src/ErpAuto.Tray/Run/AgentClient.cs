using System;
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
/// [멈추기](AC-17016.2)는 부른 스레드(화면 줄)를 막지 않는다: cancel은 다른 스레드가 쓰고, 2분 안에 일꾼 답이 없으면 관을 끊는다
/// </summary>
public sealed class AgentClient : IAgentLink
{
    public static readonly TimeSpan ExportTimeout = TimeSpan.FromHours(2);
    public static readonly TimeSpan ShortTimeout = TimeSpan.FromMinutes(1);
    public static readonly TimeSpan StartWait = TimeSpan.FromSeconds(30);
    /// <summary>[멈추기] 뒤 일꾼 답을 기다리는 때(AC-17016.2). 지나면 관을 끊는다</summary>
    public static readonly TimeSpan CancelGrace = TimeSpan.FromMinutes(2);
    /// <summary>cancel 한 줄 쓰기가 이 안에 안 끝나면(관이 막힘) 더 기다리지 않고 끊는다</summary>
    public static readonly TimeSpan CancelWriteWait = TimeSpan.FromSeconds(5);

    private readonly Func<AgentPipe?> connect;
    private readonly Action startTask;
    private readonly string installDir;
    private readonly TimeSpan exportTimeout;
    private readonly TimeSpan cancelGrace;
    private int lastId;
    private volatile AgentPipe? current;
    private volatile int cancelId;

    public AgentClient(Func<AgentPipe?> connect, Action startTask, string installDir, TimeSpan? exportTimeout = null, TimeSpan? cancelGrace = null)
    {
        this.connect = connect;
        this.startTask = startTask;
        this.installDir = installDir;
        this.exportTimeout = exportTimeout ?? ExportTimeout;
        this.cancelGrace = cancelGrace ?? CancelGrace;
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

    /// <summary>아무 스레드에서(화면 줄 포함) 바로 돌아온다. 도는 일이 없으면 아무것도 하지 않는다</summary>
    public void Cancel()
    {
        var pipe = current;
        if (pipe == null) return;
        var id = NextId();
        cancelId = id;
        var sent = new ManualResetEventSlim(false);
        var grace = cancelGrace;
        // 재기를 쓰기보다 먼저 건다: 쓰기가 막혀도, 일꾼이 답하지 않아도(FStat 응답 없음 · 백업 기다림) 그 때가 지나면 관을 끊는다(끊김 = cancel)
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
        // cancel 한 줄은 화면 줄이 아닌 곳에서 쓴다(관이 바쁘면 쓰기가 기다릴 수 있다)
        pipe.Sender = Spawn("ErpAuto.CancelWrite", () =>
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
        });
    }

    private AgentPipe? Connect()
    {
        var pipe = connect();
        if (pipe != null) return pipe;
        startTask();
        var until = DateTime.UtcNow + StartWait;
        for (;;)
        {
            pipe = connect();
            if (pipe != null || DateTime.UtcNow > until) return pipe;
            Thread.Sleep(250);
        }
    }

    public AgentReply Call(AgentCommand command, string? date, Action<AgentReply>? progress)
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
                lock (pipe.WriteLock) PipeLine.Write(pipe.Stream, AgentMessages.Request(id, command, date));
            }
            catch (Exception e) when (e is IOException || e is InvalidDataException || e is ObjectDisposedException || e is OperationCanceledException)
            {
                return Fail(AutoErrors.Agent);
            }
            AgentReply? final = null;
            string? code = null;
            var reader = new Thread(() =>
            {
                try
                {
                    for (;;)
                    {
                        var line = PipeLine.Read(pipe.Stream, PipeLine.ReplyMax);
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
            current = pipe;
            reader.Start();
            var timeout = command == AgentCommand.Export || command == AgentCommand.Codes ? exportTimeout : ShortTimeout;
            // 멈춘 일꾼: 관을 놓으면 일꾼은 cancel과 같이 하고 회차 폴더를 지운다(design.md 4절)
            try
            {
                if (!reader.Join(timeout)) return Fail(AutoErrors.UisSlow);
                // [멈추기] 뒤 답이 없어 이 쪽이 끊었으면 cancel로 끝난 것
                if (final == null && pipe.WasCut) return Fail(AutoErrors.Cancelled);
                return final ?? Fail(code ?? AutoErrors.Agent);
            }
            finally
            {
                current = null;
                // 막 보낸 cancel 한 줄은 관을 닫기 전에 잠깐 기다려 내보낸다
                pipe.Sender?.Join(CancelWriteWait);
            }
        }
    }
}
