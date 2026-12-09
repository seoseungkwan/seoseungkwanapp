using System;
using System.Threading;

namespace Precheck.Windows.Serve;

/// <summary>
/// 창구 모드 도우미는 이 윈도 로그인에 하나만(AC-10802.2): 이름 있는 뮤텍스를 기다리지 않고 잡아 본다. 못 잡으면 null.
/// 뮤텍스는 잡은 스레드만 놓을 수 있어 잡기·놓기를 맡는 스레드를 따로 둔다. 그래서 Dispose는 어느 스레드에서 불러도 된다
/// (죽은 뒤 다시 켜기·새 판 바꾸기는 다른 스레드에서 놓는다). 프로세스가 놓지 않고 죽으면 윈도가 버려진 뮤텍스로 풀어 다음 쪽이 잡는다.
/// </summary>
public sealed class SingleInstance : IDisposable
{
    /// <summary>창구 모드 잠금 이름(design.md 4.2). 이 윈도 세션(Local) 안에서만 하나다.</summary>
    public const string ServeName = @"Local\SeoseungkwanPrecheckHelper.Serve";

    private readonly ManualResetEventSlim release;
    private readonly Thread holder;
    private int disposed;

    private SingleInstance(ManualResetEventSlim release, Thread holder)
    {
        this.release = release;
        this.holder = holder;
    }

    public static SingleInstance? TryAcquire(string name)
    {
        if (string.IsNullOrEmpty(name)) throw new ArgumentException("잠금 이름이 비었다", nameof(name));
        var release = new ManualResetEventSlim(false);
        using var answered = new ManualResetEventSlim(false);
        var owned = false;
        Exception? failure = null;
        var holder = new Thread(() =>
        {
            Mutex? mutex = null;
            try
            {
                mutex = new Mutex(false, name);
                try
                {
                    owned = mutex.WaitOne(0);
                }
                catch (AbandonedMutexException)
                {
                    // 앞 주인이 놓지 않고 끝났다: 이제 이 스레드가 주인이다
                    owned = true;
                }
            }
            catch (Exception e)
            {
                failure = e;
            }
            answered.Set();
            if (!owned)
            {
                mutex?.Dispose();
                return;
            }
            release.Wait();
            mutex!.ReleaseMutex();
            mutex.Dispose();
        })
        {
            IsBackground = true,
            Name = "precheck-serve-lock",
        };
        holder.Start();
        answered.Wait();
        if (failure != null) throw failure;
        if (!owned)
        {
            holder.Join();
            release.Dispose();
            return null;
        }
        return new SingleInstance(release, holder);
    }

    /// <summary>잠금을 놓는다. 어느 스레드에서 불러도 되고 두 번 불러도 된다.</summary>
    public void Dispose()
    {
        if (Interlocked.Exchange(ref disposed, 1) != 0) return;
        release.Set();
        holder.Join();
        release.Dispose();
    }
}
