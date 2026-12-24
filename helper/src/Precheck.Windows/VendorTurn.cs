using System;
using System.Threading;
using Precheck.Core.Bit;

namespace Precheck.Windows;

/// <summary>
/// 비트 DLL 화면(통계 화면 · 로그인 창)을 쓰는 차례(spec phone-always AC-19703.4). 창구에 자리가 둘이 되면서 두 명령이 처음으로 나란히 도는데,
/// 비트 DLL은 정적(static) 상태를 쓰므로 한 프로세스에서 한 번에 하나만 돌린다. 뒤에 온 것은 실패가 아니라 차례를 기다리고, 기다림 한도를 넘기면 E-BIT-READ-FAILED다.
/// 시간을 넘긴 화면은 그 스레드가 진짜 끝날 때 차례를 놓는다. 끝내 안 끝나면 stuckAfter 뒤에 차례만 넘긴다(그 뒤의 읽기가 영영 막히지 않게).
/// </summary>
public sealed class VendorTurn
{
    private static readonly TimeSpan DefaultStuckAfter = TimeSpan.FromMinutes(1);

    private readonly SemaphoreSlim free = new SemaphoreSlim(1, 1);
    private readonly TimeSpan stuckAfter;

    public VendorTurn(TimeSpan? stuckAfter = null)
    {
        this.stuckAfter = stuckAfter ?? DefaultStuckAfter;
    }

    /// <summary>이 도우미에 하나.</summary>
    public static VendorTurn Shared { get; } = new VendorTurn();

    /// <summary>차례를 받아 STA 스레드에서 읽는다(VendorGridExport.RunOnSta). 차례 기다림과 읽기가 저마다 timeout까지다.</summary>
    public T Read<T>(Func<T> work, TimeSpan timeout)
    {
        var turn = Take(timeout);
        var finished = false;
        try
        {
            var result = VendorGridExport.RunOnSta(work, timeout, turn.Release);
            finished = true;
            return result;
        }
        finally
        {
            // 끝난 화면은 이미 놓았다. 시간을 넘겼으면 아직 돌고 있다
            if (!finished) turn.ReleaseAfter(stuckAfter);
        }
    }

    /// <summary>차례를 받아 이 스레드에서 한다(사람이 닫는 로그인 창이라 일 자체에는 한도가 없다).</summary>
    public T Hold<T>(Func<T> work, TimeSpan wait)
    {
        if (work == null) throw new ArgumentNullException(nameof(work));
        var turn = Take(wait);
        try
        {
            return work();
        }
        finally
        {
            turn.Release();
        }
    }

    private Turn Take(TimeSpan wait) => free.Wait(wait) ? new Turn(free) : throw new BitException(BitErrors.ReadFailed);

    /// <summary>받은 차례 하나. 몇 번을 놓아도 한 번만 놓인다(늦게 끝난 화면이 남의 차례를 풀지 않게).</summary>
    private sealed class Turn
    {
        private readonly SemaphoreSlim free;
        private int released;
        private Timer? later;

        public Turn(SemaphoreSlim free) { this.free = free; }

        public void Release()
        {
            if (Interlocked.Exchange(ref released, 1) != 0) return;
            free.Release();
            Interlocked.Exchange(ref later, null)?.Dispose();
        }

        public void ReleaseAfter(TimeSpan time)
        {
            if (Volatile.Read(ref released) != 0) return;
            Volatile.Write(ref later, new Timer(_ => Release(), null, time, Timeout.InfiniteTimeSpan));
        }
    }
}
