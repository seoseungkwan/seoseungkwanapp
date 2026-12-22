using System;
using System.Collections.Generic;
using System.Threading;
using Precheck.Core.Bit;
using Precheck.Core.Tests.Bit;
using Xunit;

namespace Precheck.Core.Tests.Quiet;

/// <summary>AC-18206.8(spec quiet-upload) 조용한 연결의 비트 읽기 멈추기: 문장 사이에서 멈추고 도는 문장은 끊는다. 비트는 가짜다.</summary>
public class StoppableConnectorTests
{
    private static readonly IReadOnlyDictionary<string, object?> NoArgs = new Dictionary<string, object?>();

    private static void Read(IBitDb db) => ReadOnlyGuard.Query(db, Sql.ScopesSql, NoArgs, Sql.MetaTimeout);

    [Fact(DisplayName = "AC-18206.8 멈춤이 서기 전에는 그대로 읽고 닫는다")]
    public void PassesThrough()
    {
        using var stop = new CancellationTokenSource();
        var inner = new FakeConnector();
        using (var session = new StoppableConnector(inner, stop.Token).Open(Synthetic.Root))
        {
            Assert.Equal(new[] { Synthetic.Root }, inner.Opened);
            Assert.Same(inner.Session.Target, session.Target);
            Read(session);
            Read(session);
        }
        Assert.Equal((1, 0), (inner.Session.Disposed, inner.Session.Cancelled));
        // 끝난 문장은 나중에 멈춤이 서도 끊지 않는다
        stop.Cancel();
        Assert.Equal(0, inner.Session.Cancelled);
    }

    [Fact(DisplayName = "AC-18206.8 멈춤이 서면 도는 문장을 끊고, 다음 문장도 새 연결도 시작하지 않는다(번호로 끝남)")]
    public void StopsBetweenStatements()
    {
        using var stop = new CancellationTokenSource();
        var running = new RunningSession(stop);
        var connector = new StoppableConnector(new One(running), stop.Token);
        using var session = connector.Open(Synthetic.Root);
        // 도는 중에 멈춤이 선다: 진짜 비트처럼 끊긴 문장은 읽기 실패로 끝난다
        Assert.Equal(BitErrors.ReadFailed, Assert.Throws<BitException>(() => Read(session)).Code);
        Assert.Equal((1, 1), (running.Started, running.Cancelled));
        Assert.Equal(BitErrors.ReadFailed, Assert.Throws<BitException>(() => Read(session)).Code);
        Assert.Equal(1, running.Started);
        Assert.Equal(BitErrors.ReadFailed, Assert.Throws<BitException>(() => connector.Open(Synthetic.Root)).Code);
    }

    private sealed class One : IBitConnector
    {
        private readonly IBitSession session;

        public One(IBitSession session) => this.session = session;

        public IBitSession Open(string installPath) => session;
    }

    /// <summary>문장이 도는 동안 멈춤을 세우고, 끊어 달라는 말이 와야만 끝나는 세션.</summary>
    private sealed class RunningSession : IBitSession
    {
        private readonly CancellationTokenSource stop;

        public RunningSession(CancellationTokenSource stop) => this.stop = stop;

        public int Started { get; private set; }

        public int Cancelled { get; private set; }

        public BitTarget Target => Synthetic.Target();

        public IReadOnlyList<IReadOnlyList<object?>> Query(string sql, IReadOnlyDictionary<string, object?> args, TimeSpan timeout)
        {
            Started++;
            stop.Cancel();
            return Cancelled > 0 ? throw new BitException(BitErrors.ReadFailed) : new List<IReadOnlyList<object?>>();
        }

        public void CancelQuery() => Cancelled++;

        public void Dispose()
        {
        }
    }
}
