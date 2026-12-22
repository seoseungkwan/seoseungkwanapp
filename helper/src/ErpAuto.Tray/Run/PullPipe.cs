using System;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO;
using System.Threading;
using ErpAuto.Core.Contracts;

namespace ErpAuto.Tray.Run;

/// <summary>자료 불러오기(spec uis-helper REQ-18105)가 쓰는 일꾼 관 열기. 관 하나로 부탁 여럿을 차례로 넘긴다</summary>
public interface IPullLink
{
    /// <summary>못 열면 null과 까닭 번호</summary>
    IPullPipe? OpenPull(out string? code);
}

/// <summary>연 관 하나. 한 스레드에서만 부른다</summary>
public interface IPullPipe : IDisposable
{
    /// <summary>끊겼거나 말이 어긋나 더 쓸 수 없음</summary>
    bool Broken { get; }

    /// <summary>의사랑 통계 상태. 못 물었으면 null</summary>
    FstatState? Check();

    /// <summary>
    /// 부탁 하나를 끝까지. request(번호) = 관 한 줄, line(답, 일꾼이 마지막으로 누른 때) = 끝 답 앞의 줄마다,
    /// stop이 참이 되면 일꾼을 멈춘다. 다 됐으면 null, 아니면 까닭 번호
    /// </summary>
    string? Ask(Func<int, string> request, TimeSpan limit, Action<PullReply, long> line, Func<bool> stop);
}

/// <summary>
/// 진짜 관. 읽기는 스레드 하나가 64KiB씩 모아 읽어 줄로 넘기고(비동기 관에서 한 바이트씩 읽으면 조각 하나에 1초쯤),
/// 받는 쪽이 밀리면 읽기도 기다린다(엑셀이 메모리에 끝없이 쌓이지 않게)
/// </summary>
public sealed class AgentPull : IPullPipe
{
    /// <summary>멈추라는 말 · 끊김 · 한도를 보는 간격</summary>
    private static readonly TimeSpan Beat = TimeSpan.FromMilliseconds(100);
    /// <summary>읽어 두고 기다리는 줄 수(줄 하나는 1MiB까지)</summary>
    private const int Ahead = 4;

    private readonly AgentPipe pipe;
    private readonly TimeSpan grace;
    private readonly BlockingCollection<string> lines = new(Ahead);
    private readonly CancellationTokenSource closed = new();
    private volatile bool bad;
    private int lastId;
    private int cancelId;
    private Thread? canceller;

    internal AgentPull(AgentPipe pipe, TimeSpan grace)
    {
        this.pipe = pipe;
        this.grace = grace;
        new Thread(ReadLoop) { IsBackground = true, Name = "ErpAuto.PullRead" }.Start();
    }

    public bool Broken { get; private set; }

    private void ReadLoop()
    {
        try
        {
            var input = new BufferedStream(pipe.Stream, AgentClient.ReadBuffer);
            while (PipeLine.Read(input, PipeLine.ReplyMax) is string line) lines.Add(line, closed.Token);
        }
        catch (InvalidDataException)
        {
            bad = true;
        }
        catch (Exception)
        {
            // 끊긴 관의 읽기(IOException · ObjectDisposedException · OperationCanceledException …): 줄이 끝난 것으로 본다
        }
        finally
        {
            lines.CompleteAdding();
        }
    }

    private string Cut(string code)
    {
        Broken = true;
        Dispose();
        return code;
    }

    private bool Write(string line)
    {
        try
        {
            lock (pipe.WriteLock) PipeLine.Write(pipe.Stream, line);
            return true;
        }
        catch (Exception e) when (e is IOException || e is InvalidDataException || e is ObjectDisposedException || e is OperationCanceledException || e is InvalidOperationException)
        {
            return false;
        }
    }

    /// <summary>앞 부탁의 cancel이 늦게 나가 다음 부탁을 멈추지 않게, 다 나간 뒤에만 새로 쓴다</summary>
    private bool Request(string line)
    {
        if (canceller != null && !canceller.Join(AgentClient.CancelWriteWait)) return false;
        canceller = null;
        return Write(line);
    }

    public FstatState? Check()
    {
        var id = ++lastId;
        if (!Request(AgentMessages.Request(id, AgentCommand.Check)))
        {
            Cut(AutoErrors.Agent);
            return null;
        }
        var watch = Stopwatch.StartNew();
        while (watch.Elapsed < AgentClient.ShortTimeout)
        {
            if (!lines.TryTake(out var line, Beat))
            {
                if (!lines.IsCompleted) continue;
                break;
            }
            var reply = AgentMessages.ParseReply(line);
            if (reply != null && reply.Id == cancelId) continue;
            if (reply == null || reply.Id != id) break;
            return reply.Ok ? reply.Fstat : null;
        }
        Cut(AutoErrors.Agent);
        return null;
    }

    public string? Ask(Func<int, string> request, TimeSpan limit, Action<PullReply, long> line, Func<bool> stop)
    {
        var id = ++lastId;
        if (!Request(request(id))) return Cut(AutoErrors.Agent);
        var watch = Stopwatch.StartNew();
        TimeSpan? stopped = null;
        for (;;)
        {
            if (stopped == null && stop())
            {
                stopped = watch.Elapsed;
                Cancel();
            }
            // FStat 응답 없음 · 백업 기다림이어도 그 때가 지나면 관을 끊는다(끊김 = cancel, AC-17011.8)
            if (stopped != null && watch.Elapsed - stopped > grace) return Cut(AutoErrors.Cancelled);
            if (stopped == null && watch.Elapsed > limit) return Cut(AutoErrors.UisSlow);
            if (!lines.TryTake(out var text, Beat))
            {
                if (lines.IsCompleted) return Cut(stopped != null ? AutoErrors.Cancelled : bad ? AutoErrors.PipeBad : AutoErrors.Agent);
                continue;
            }
            var reply = PullMessages.ReadReply(text);
            // cancel 요청의 답({ ok })은 건너뛴다. 하던 부탁의 답은 E-AUTO-CANCELLED로 온다(늦으면 다음 부탁의 앞에)
            if (reply != null && reply.Id == cancelId) continue;
            if (reply == null || reply.Id != id) return Cut(AutoErrors.PipeBad);
            if (reply.Kind == PullReplyKind.Done) return null;
            if (reply.Kind == PullReplyKind.Fail) return reply.Why ?? AutoErrors.Agent;
            // 받는 쪽(웹)이 밀려 기다린 때는 일꾼의 한도에서 뺀다
            var begun = watch.Elapsed;
            try
            {
                line(reply, reply.Kind == PullReplyKind.Progress ? AgentMessages.ParseReply(text)?.InputAt ?? 0 : 0);
            }
            catch (InvalidDataException)
            {
                // 조각 차례 · 크기 · 해시가 다름: 예외 글은 번호뿐이고 여기서 끝난다
                return Cut(AutoErrors.PipeBad);
            }
            limit += watch.Elapsed - begun;
        }
    }

    /// <summary>cancel 한 줄은 다른 스레드가 쓴다(관이 막혀도 멈추기 · 한도를 계속 본다)</summary>
    private void Cancel()
    {
        cancelId = ++lastId;
        var line = AgentMessages.Request(cancelId, AgentCommand.Cancel);
        canceller = new Thread(() => Write(line)) { IsBackground = true, Name = "ErpAuto.PullCancel" };
        canceller.Start();
    }

    public void Dispose()
    {
        closed.Cancel();
        pipe.Dispose();
    }
}
