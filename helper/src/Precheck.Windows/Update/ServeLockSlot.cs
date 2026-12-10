using System;
using System.Threading;

namespace Precheck.Windows.Update;

/// <summary>
/// 창구 모드 하나만 잠금(<c>Local\SeoseungkwanPrecheckHelper.Serve</c>)을 놓았다가 다시 잡을 수 있게 담는 칸(design.md 7.3 6~7).
/// ServeRun은 <see cref="Acquire"/>가 돌려준 이 칸을 쥐었다가 끝날 때 놓는다. 새 판 바꾸기는 새 도우미를 켜기 전에 <see cref="Release"/>로 놓고
/// (새 도우미가 '하나 더'로 바로 끝나지 않게), 되돌릴 때 <see cref="Reacquire"/>로 다시 잡는다. 어느 스레드에서 불러도 된다(SingleInstance가 맡음).
/// </summary>
public sealed class ServeLockSlot : IDisposable
{
    private static readonly TimeSpan Pause = TimeSpan.FromMilliseconds(100);

    private readonly Func<IDisposable?> acquire;
    private readonly object gate = new object();
    private IDisposable? held;
    private bool disposed;

    /// <param name="acquire">잠금을 기다리지 않고 잡아 본다(SingleInstance.TryAcquire). 못 잡으면 null.</param>
    public ServeLockSlot(Func<IDisposable?> acquire)
    {
        this.acquire = acquire ?? throw new ArgumentNullException(nameof(acquire));
    }

    public bool IsHeld
    {
        get
        {
            lock (gate) return held != null;
        }
    }

    /// <summary>처음 잡기(ServeRunParts.AcquireLock 자리). 잡았으면 이 칸(Dispose하면 놓음), 못 잡았으면 null.</summary>
    public IDisposable? Acquire()
    {
        lock (gate)
        {
            if (disposed) return null;
            held ??= acquire();
            return held == null ? null : this;
        }
    }

    /// <summary>쥔 잠금을 놓는다(칸은 그대로 둬 다시 잡을 수 있다).</summary>
    public void Release()
    {
        lock (gate)
        {
            held?.Dispose();
            held = null;
        }
    }

    /// <summary>wait 동안 다시 잡아 본다. 잡았으면(이미 쥐고 있었어도) true.</summary>
    public bool Reacquire(TimeSpan wait)
    {
        var until = DateTime.UtcNow + wait;
        while (true)
        {
            lock (gate)
            {
                if (disposed) return false;
                held ??= acquire();
                if (held != null) return true;
            }
            if (DateTime.UtcNow >= until) return false;
            Thread.Sleep(Pause);
        }
    }

    /// <summary>창구 모드가 끝날 때: 쥔 잠금을 놓고 더는 잡지 않는다.</summary>
    public void Dispose()
    {
        lock (gate)
        {
            disposed = true;
            held?.Dispose();
            held = null;
        }
    }
}
