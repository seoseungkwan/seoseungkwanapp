using System;
using System.Collections.Concurrent;
using System.Threading;
using ErpAuto.Core.Contracts;

namespace ErpAuto.Tray.Run;

/// <summary>
/// 돌리기 줄(spec erp-auto TASK-7): 회차 · 시간표는 한 일꾼 스레드에서만 돈다(SetThreadExecutionState · 시간표 뮤텍스가 스레드에 붙으므로).
/// 기간 채우기는 2시간 넘게 일꾼 스레드를 쥘 수 있으므로(AC-17023.3): [멈추기]와 설정 명령(켜기 · 끄기 · [저장])은 줄 서지 않고 바로,
/// 도는 중에 누른 채우기 · 코드 받기는 줄 세우지 않고, 시간표 보기(Tick)는 줄에 하나까지만 둔다(기간 뒤 새 설정으로 한 번)
/// </summary>
public sealed class RunQueue : IDisposable
{
    private readonly RunEngine engine;
    private readonly BlockingCollection<Action<RunEngine>> work = new();
    private readonly Thread worker;
    /// <summary>줄에 Tick이 하나 들어 있음</summary>
    private int tickQueued;
    private int disposed;
    /// <summary>새 판을 넘겨 곧 끝난다: 줄에 남은 것도 돌리지 않는다</summary>
    private volatile bool closed;

    public RunQueue(RunEngine engine)
    {
        this.engine = engine ?? throw new ArgumentNullException(nameof(engine));
        worker = new Thread(Loop) { IsBackground = true, Name = "ErpAuto.Run" };
        worker.Start();
    }

    public void Post(Action<RunEngine> action)
    {
        if (Volatile.Read(ref disposed) != 0 || work.IsAddingCompleted) return;
        try
        {
            work.Add(action);
        }
        catch (InvalidOperationException) { }
    }

    /// <summary>1분마다 · 깸 · 시계 바뀜. 줄에 이미 Tick이 있으면 더 넣지 않는다(그 Tick이 돌 때 그때 설정을 읽는다)</summary>
    public void Tick()
    {
        if (Interlocked.Exchange(ref tickQueued, 1) != 0) return;
        Post(e =>
        {
            // 돌기 시작하면 다음 Tick은 다시 줄에 들어갈 수 있다
            Volatile.Write(ref tickQueued, 0);
            e.Tick();
        });
    }

    /// <summary>화면 명령(아무 스레드에서)</summary>
    public void Handle(UiCommand command)
    {
        if (command == null) return;
        if (command.Kind == UiCommandKind.Stop)
        {
            engine.AskStop();
            return;
        }
        if (RunEngine.IsSettings(command.Kind))
        {
            try
            {
                engine.ApplySettings(command);
            }
            catch (Exception)
            {
                // 한 번 못 함(파일 쓰기 등): 화면 줄을 죽이지 않는다. 글 · 경로는 남기지 않음
            }
            return;
        }
        // 도는 중(기간 채우기 등)에 누른 채우기 · 코드 받기는 줄 세우지 않는다(끝난 뒤 저절로 돌지 않게)
        if (engine.Busy && RunEngine.StartsRun(command.Kind)) return;
        Post(e => e.Handle(command));
    }

    /// <summary>
    /// 창구(spec uis-helper REQ-18105 · 18114)가 회차를 시작한다: 일꾼 스레드가 wait 안에 이 일을 집었을 때만 참.
    /// 다른 회차가 먼저면 버리고 거짓이라, 나중에 저절로 돌지 않는다
    /// </summary>
    public bool TryStart(Action<RunEngine> action, TimeSpan wait)
    {
        if (engine.Busy) return false;
        const int waiting = 0, taken = 1, dropped = 2;
        var state = waiting;
        var picked = new ManualResetEventSlim(false);
        Post(e =>
        {
            if (Interlocked.CompareExchange(ref state, taken, waiting) != waiting) return;
            picked.Set();
            action(e);
        });
        return picked.Wait(wait) || Interlocked.CompareExchange(ref state, dropped, waiting) != waiting;
    }

    /// <summary>새 판을 일꾼에게 넘긴 바로 뒤(spec uis-helper REQ-18116): 끝날 때까지 새 회차를 시작하지 않는다</summary>
    public void Close()
    {
        closed = true;
        work.CompleteAdding();
    }

    /// <summary>지금 줄에 든 것이 다 돌 때까지 기다린다(시험 · 끝낼 때)</summary>
    public bool Flush(TimeSpan timeout)
    {
        using var done = new ManualResetEventSlim(false);
        Post(_ => done.Set());
        return done.Wait(timeout);
    }

    private void Loop()
    {
        foreach (var action in work.GetConsumingEnumerable())
        {
            if (closed) continue;
            try
            {
                action(engine);
            }
            catch (Exception)
            {
                // 한 번 못 함: 다음 Tick에 다시 본다(글 · 경로는 남기지 않음). 어떤 예외든 여기서 받아 트레이가 조용히 죽어 저절로 채우기가 멈추지 않게 한다
            }
        }
    }

    public void Dispose()
    {
        if (Interlocked.Exchange(ref disposed, 1) != 0) return;
        work.CompleteAdding();
        worker.Join(TimeSpan.FromSeconds(5));
    }
}
