using System;
using System.IO;
using System.Threading;
using ErpAuto.Core.Contracts;

namespace ErpAuto.Tray.Run;

/// <summary>붙은 관 하나와 상대(관 서버 exe · 관 주인 SID)</summary>
public sealed class AgentPipe : IDisposable
{
    public AgentPipe(Stream stream, string? serverExe, string? ownerSid)
    {
        Stream = stream;
        ServerExe = serverExe;
        OwnerSid = ownerSid;
    }

    public Stream Stream { get; }
    public string? ServerExe { get; }
    public string? OwnerSid { get; }

    public void Dispose() => Stream.Dispose();
}

/// <summary>
/// 일꾼 부르기(AC-17019.3 · AC-17003.5): 관이 없으면 예약 작업 `ErpAuto Agent`를 부르고(UAC 없음) 다시 붙는다.
/// 상대가 설치 폴더의 ErpAutoAgent.exe이고 관 주인이 Administrators일 때만 말한다. export · codes는 트레이 쪽에서도 2시간(일꾼 작업 PT2H)까지만 기다린다
/// </summary>
public sealed class AgentClient : IAgentLink
{
    public static readonly TimeSpan ExportTimeout = TimeSpan.FromHours(2);
    public static readonly TimeSpan ShortTimeout = TimeSpan.FromMinutes(1);
    public static readonly TimeSpan StartWait = TimeSpan.FromSeconds(30);

    private readonly Func<AgentPipe?> connect;
    private readonly Action startTask;
    private readonly string installDir;
    private readonly TimeSpan exportTimeout;
    private int lastId;
    private readonly object writeLock = new();
    private volatile AgentPipe? current;
    private volatile int cancelId;

    public AgentClient(Func<AgentPipe?> connect, Action startTask, string installDir, TimeSpan? exportTimeout = null)
    {
        this.connect = connect;
        this.startTask = startTask;
        this.installDir = installDir;
        this.exportTimeout = exportTimeout ?? ExportTimeout;
    }

    private static AgentReply Fail(string code) => new() { Ok = false, Code = code };

    private int NextId()
    {
        var id = Interlocked.Increment(ref lastId);
        if (id > 0) return id;
        Interlocked.Exchange(ref lastId, 1);
        return 1;
    }

    internal static TimeSpan CancelGrace = TimeSpan.FromMinutes(2);

    public void Cancel()
    {
        var pipe = current;
        if (pipe == null) return;
        var id = NextId();
        cancelId = id;
        try
        {
            lock (writeLock) PipeLine.Write(pipe.Stream, AgentMessages.Request(id, AgentCommand.Cancel));
            // 운전기가 cancel을 못 듣고 멈춰 있으면 2시간 기다리지 않는다: 2분 뒤에도 같은 관이면 끊는다(끊김 = cancel)
            new Thread(() =>
            {
                Thread.Sleep(CancelGrace);
                if (ReferenceEquals(current, pipe)) { try { pipe.Dispose(); } catch (IOException) { } catch (ObjectDisposedException) { } }
            }) { IsBackground = true, Name = "ErpAuto.CancelGrace" }.Start();
        }
        catch (Exception e) when (e is IOException || e is InvalidDataException || e is ObjectDisposedException || e is NotSupportedException)
        {
            // 못 썼으면 관을 끊는다: 일꾼은 끊김을 cancel과 같이 하고 회차 폴더를 지운다
            try { pipe.Dispose(); } catch (IOException) { }
        }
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
                lock (writeLock) PipeLine.Write(pipe.Stream, AgentMessages.Request(id, command, date));
            }
            catch (Exception e) when (e is IOException || e is InvalidDataException || e is ObjectDisposedException)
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
                catch (Exception e) when (e is IOException || e is ObjectDisposedException || e is InvalidOperationException)
                {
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
                return final ?? Fail(code ?? AutoErrors.Agent);
            }
            finally
            {
                current = null;
            }
        }
    }
}
