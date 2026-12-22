using System;
using System.Collections.Generic;
using System.Threading;

namespace Precheck.Core.Bit;

/// <summary>
/// 멈출 수 있는 비트 읽기(spec quiet-upload AC-18206.8). 도우미가 스스로 켠 조용한 연결의 비트 부품만 이것으로 감싼다: 사람이 오면(stop) 다음 문장도 새 연결도
/// 시작하지 않고 도는 문장은 끊어, 하던 명령이 번호(E-BIT-READ-FAILED)로 바로 끝난다. 읽기만이라 도중에 끊어도 비트에 남는 것이 없다. 사람 연결은 감싸지 않는다.
/// </summary>
public sealed class StoppableConnector : IBitConnector
{
    private readonly IBitConnector inner;
    private readonly CancellationToken stop;

    public StoppableConnector(IBitConnector inner, CancellationToken stop)
    {
        this.inner = inner ?? throw new ArgumentNullException(nameof(inner));
        this.stop = stop;
    }

    public IBitSession Open(string installPath)
    {
        ThrowIfStopped(stop);
        return new Session(inner.Open(installPath), stop);
    }

    private static void ThrowIfStopped(CancellationToken stop)
    {
        if (stop.IsCancellationRequested) throw new BitException(BitErrors.ReadFailed);
    }

    private sealed class Session : IBitSession
    {
        private readonly IBitSession inner;
        private readonly CancellationToken stop;

        public Session(IBitSession inner, CancellationToken stop)
        {
            this.inner = inner;
            this.stop = stop;
        }

        public BitTarget Target => inner.Target;

        public IReadOnlyList<IReadOnlyList<object?>> Query(string sql, IReadOnlyDictionary<string, object?> args, TimeSpan timeout)
        {
            // 끊기를 먼저 걸고 본다: 그 사이에 선 멈춤도 놓치지 않는다
            using (stop.Register(inner.CancelQuery))
            {
                ThrowIfStopped(stop);
                return inner.Query(sql, args, timeout);
            }
        }

        public void CancelQuery() => inner.CancelQuery();

        public void Dispose() => inner.Dispose();
    }
}
