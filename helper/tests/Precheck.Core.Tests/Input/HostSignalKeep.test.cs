using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.Json;
using Precheck.Core.Input;
using Precheck.Core.Protocol;
using Precheck.Core.Tests.Bit;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Input;

/// <summary>
/// 창구 모드의 '닫힘' 신호(helper-direct design.md 4.2, AC-10803.1). 웹 연결이 끊겨도 bit.input을 바로 멈추지 않고,
/// 처음 끊긴 때부터 30분(확장의 INPUT_KEEP_MS)이 지나야 닫힘으로 본다. 네이티브 모드(기본 HostSignal)는 지금 그대로다(AC-017.9).
/// 시계는 가짜다. 비트 화면·기록·확인 창도 가짜이고 값은 모두 지어낸 것이다.
/// </summary>
public class HostSignalKeepTests
{
    private static readonly CommandTable Table = CommandTable.LoadEmbedded();

    private sealed class Clock
    {
        public DateTime Now = new DateTime(2026, 12, 10, 1, 0, 0, DateTimeKind.Utc);

        public DateTime Read() => Now;
    }

    [Fact(DisplayName = "AC-10803.1 창구 모드 기다림은 확장의 INPUT_KEEP_MS와 같은 30분이다")]
    public void KeepIsThirtyMinutes()
    {
        Assert.Equal(TimeSpan.FromMinutes(30), HostSignal.InputKeep);
    }

    [Fact(DisplayName = "AC-10803.1 창구 모드 신호는 연결이 끊겨도 30분 동안은 닫힘이 아니고 30분이 되면 닫힘이다")]
    public void LossClosesOnlyAfterKeep()
    {
        var clock = new Clock();
        var signal = HostSignal.KeepAfterLoss(HostSignal.InputKeep, clock.Read);
        Assert.False(signal.ConnectionLost);
        Assert.False(signal.StdinClosed);

        signal.MarkConnectionLost();
        Assert.True(signal.ConnectionLost);
        Assert.False(signal.StdinClosed);

        clock.Now = clock.Now.AddMinutes(29).AddSeconds(59);
        Assert.False(signal.StdinClosed);

        clock.Now = clock.Now.AddSeconds(1);
        Assert.True(signal.StdinClosed);
    }

    [Fact(DisplayName = "AC-10803.1 끊김을 여러 번 알려도 시계는 처음 끊긴 때부터 잰다")]
    public void FirstLossStartsTheClock()
    {
        var clock = new Clock();
        var signal = HostSignal.KeepAfterLoss(HostSignal.InputKeep, clock.Read);
        signal.MarkConnectionLost();
        clock.Now = clock.Now.AddMinutes(20);
        signal.MarkConnectionLost();
        clock.Now = clock.Now.AddMinutes(10);
        Assert.True(signal.StdinClosed);
    }

    [Fact(DisplayName = "AC-10803.1 끊기지 않았으면 시간이 아무리 지나도 닫힘이 아니다(붙어 있는 긴 입력은 멈추지 않는다)")]
    public void ConnectedNeverCloses()
    {
        var clock = new Clock();
        var signal = HostSignal.KeepAfterLoss(HostSignal.InputKeep, clock.Read);
        clock.Now = clock.Now.AddHours(5);
        Assert.False(signal.StdinClosed);
    }

    [Fact(DisplayName = "AC-10803.1 시계가 뒤로 가도(시각 맞춤) 끊긴 지 30분이 지나야 닫힘이다")]
    public void ClockGoingBackDoesNotClose()
    {
        var clock = new Clock();
        var signal = HostSignal.KeepAfterLoss(HostSignal.InputKeep, clock.Read);
        signal.MarkConnectionLost();
        clock.Now = clock.Now.AddHours(-3);
        Assert.False(signal.StdinClosed);
    }

    [Fact(DisplayName = "AC-10803.1 기다림은 0보다 길어야 한다")]
    public void KeepMustBePositive()
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => HostSignal.KeepAfterLoss(TimeSpan.Zero));
        Assert.Throws<ArgumentOutOfRangeException>(() => HostSignal.KeepAfterLoss(TimeSpan.FromSeconds(-1)));
    }

    [Fact(DisplayName = "AC-017.9 AC-10803.1 네이티브 신호(기본)는 그대로: 처음엔 열림, 표준 입력이 닫히거나 연결이 끊기면 곧바로 닫힘")]
    public void NativeClosesAtOnce()
    {
        var stdin = new HostSignal();
        Assert.False(stdin.StdinClosed);
        stdin.MarkStdinClosed();
        Assert.True(stdin.StdinClosed);

        var lost = new HostSignal();
        lost.MarkConnectionLost();
        Assert.True(lost.StdinClosed);
    }

    // ── bit.input 끝까지 ─────────────────────────────────────────

    private sealed class FakeWindow : IProgressWindow
    {
        public bool StopPressed => false;
        public void Update(int done, int total) { }
        public void Dispose() { }
    }

    /// <summary>끊긴 웹소켓의 WsSink처럼: 쓰지 못하고 ReplyGoneException을 던진다(AC-10801.8).</summary>
    private sealed class DroppingSink : IReplySink
    {
        public int Dropped;

        public void Send(byte[] utf8Json)
        {
            Dropped++;
            throw new ReplyGoneException();
        }
    }

    private sealed class Harness : IDisposable
    {
        public readonly Rig Rig = new Rig().Registered();
        public readonly FakeChartUi Ui = new FakeChartUi();
        public readonly FakeInputConfirm Confirm = new FakeInputConfirm();
        public readonly FakeJournal Journal = new FakeJournal();
        public readonly Clock Clock = new Clock();
        public readonly HostSignal Signal;
        public readonly string LockName = @"Local\PrecheckTest." + Guid.NewGuid().ToString("N");

        public Harness()
        {
            Signal = HostSignal.KeepAfterLoss(HostSignal.InputKeep, Clock.Read);
            Rig.Session.Answer(Precheck.Core.Bit.Sql.InputVisitCountSql, _ => Sample.VisitRows(5));
        }

        public Dispatcher Dispatcher()
        {
            var dispatcher = new Dispatcher(Table);
            InputCommands.Register(dispatcher, new InputServices(
                Rig.Services,
                Signal,
                _ => Ui,
                Confirm,
                _ => new FakeWindow(),
                _ => Journal,
                new FakeMatcher(),
                () => WorkLock.TryAcquire(WorkLock.InputWait, LockName)));
            return dispatcher;
        }

        public void Dispose() => Rig.Dispose();
    }

    private static byte[] Request(IEnumerable<InputItem> items)
    {
        var inner = JsonSerializer.Serialize(new
        {
            items = items.Select(item => new { visitKey = item.VisitKey, chart = item.Chart, name = item.Name, date = item.Date, memo = item.Memo }),
        });
        return Encoding.UTF8.GetBytes(Requests.Envelope("bit.input", JsonSerializer.Serialize(new { payload = inner }), "req-1"));
    }

    [Fact(DisplayName = "AC-10803.1 창구 모드 bit.input: 도는 중 웹 연결이 끊겨도(답은 버림) 남은 사람까지 끝까지 넣는다")]
    public void LossDuringInputKeepsGoing()
    {
        using var harness = new Harness();
        harness.Ui.OnCall = (call, _) =>
        {
            if (call == "replace") harness.Signal.MarkConnectionLost();
        };
        var sink = new DroppingSink();

        harness.Dispatcher().Handle(Request(Sample.Items(3)), sink);

        Assert.True(harness.Signal.ConnectionLost);
        Assert.Equal(3, harness.Ui.Saves);
        var saved = Assert.Single(harness.Journal.Saved);
        Assert.Equal(InputStatus.Finished, saved.Status);
        Assert.Equal(3, saved.Results.Count);
        Assert.True(sink.Dropped > 0);
    }

    [Fact(DisplayName = "AC-10803.1 창구 모드 bit.input: 끊긴 지 30분이 지나면 지금 사람까지 하고 남은 사람은 미처리로 멈춘다")]
    public void LossOverKeepStops()
    {
        using var harness = new Harness();
        var replaces = 0;
        harness.Ui.OnCall = (call, _) =>
        {
            if (call != "replace") return;
            replaces++;
            if (replaces == 1) harness.Signal.MarkConnectionLost();
            if (replaces == 2) harness.Clock.Now = harness.Clock.Now.Add(HostSignal.InputKeep);
        };

        harness.Dispatcher().Handle(Request(Sample.Items(3)), new DroppingSink());

        Assert.Equal(2, harness.Ui.Saves);
        var saved = Assert.Single(harness.Journal.Saved);
        Assert.Equal(InputStatus.Stopped, saved.Status);
        Assert.Equal(new[] { JournalState.Check }, harness.Journal.Of("v3"));
    }
}
