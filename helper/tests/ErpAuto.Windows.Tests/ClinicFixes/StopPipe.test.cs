using System;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Text;
using System.Threading;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Run;
using ErpAuto.Windows.Tests.TrayRun;
using Xunit;

namespace ErpAuto.Windows.Tests.ClinicFixes;

// spec erp-auto TASK-13 AC-17016.2: [멈추기]가 화면 줄을 1초 넘게 막지 않는다. 관은 비동기로 열고, cancel은 화면 줄이 아닌 곳에서 보내며,
// 2분(시험은 짧게) 안에 일꾼 답이 없으면 관을 끊고 멈춘다. 가짜 관 · 같은 프로세스 안 진짜 관만 쓴다(실제 일꾼 · 의사랑 없음)
public class StopPipeTests
{
    private const string Today = "2026-12-19";
    private const string Install = @"C:\Program Files\Seoseungkwan\ErpAuto";
    private static readonly string AgentExe = Path.Combine(Install, "ErpAutoAgent.exe");
    private static readonly TimeSpan Second = TimeSpan.FromSeconds(1);
    private static readonly TimeSpan Wait = TimeSpan.FromSeconds(5);

    /// <summary>
    /// 동기 관 손잡이 흉내: 같은 손잡이의 I/O는 하나씩이라, 읽기가 걸려 있는 동안 쓰기는 그 읽기가 끝날 때까지 기다린다.
    /// 끊으면(Dispose) 걸린 읽기가 끝난다(시험 뒤 정리)
    /// </summary>
    private sealed class SyncPipe : Stream
    {
        private readonly object io = new();
        private readonly MemoryStream input;
        private readonly ManualResetEventSlim cut = new(false);
        public readonly ManualResetEventSlim ReadWaiting = new(false);
        public readonly MemoryStream Written = new();

        public SyncPipe(string replies) => input = new MemoryStream(Encoding.UTF8.GetBytes(replies));
        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => true;
        public override long Length => 0;
        public override long Position { get => 0; set { } }
        public override void Flush() { }
        public override long Seek(long offset, SeekOrigin origin) => 0;
        public override void SetLength(long value) { }

        public override int Read(byte[] buffer, int offset, int count)
        {
            lock (io)
            {
                var n = input.Read(buffer, offset, count);
                if (n > 0) return n;
                ReadWaiting.Set();
                cut.Wait(TimeSpan.FromSeconds(30));
                return 0;
            }
        }

        public override void Write(byte[] buffer, int offset, int count)
        {
            lock (io)
            {
                if (cut.IsSet) throw new IOException("끊김");
                lock (Written) Written.Write(buffer, offset, count);
            }
        }

        protected override void Dispose(bool disposing)
        {
            cut.Set();
            base.Dispose(disposing);
        }
    }

    /// <summary>
    /// 같은 프로세스 안 진짜 관. 서버는 일꾼처럼 비동기로 열고 줄을 늘 읽는다. export를 받으면 progress 하나(고르면)만 보내고
    /// 그 뒤로는 cancel을 받아도 답하지 않는다(FStat이 응답 없거나 백업을 기다리는 일꾼처럼)
    /// </summary>
    private sealed class SilentAgent : IDisposable
    {
        private readonly NamedPipeServerStream server;
        private readonly Thread loop;
        public readonly string Name = "erpauto-test-" + Guid.NewGuid().ToString("N");
        public readonly ManualResetEventSlim Export = new(false);
        public readonly ManualResetEventSlim GotCancel = new(false);
        public readonly ManualResetEventSlim Ended = new(false);

        public SilentAgent(bool progress)
        {
            server = new NamedPipeServerStream(Name, PipeDirection.InOut, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous);
            loop = new Thread(() =>
            {
                try
                {
                    server.WaitForConnection();
                    for (;;)
                    {
                        var line = PipeLine.Read(server, PipeLine.RequestMax);
                        if (line == null) break;
                        var request = AgentMessages.ParseRequest(line).Request;
                        if (request?.Command == AgentCommand.Export)
                        {
                            if (progress) PipeLine.Write(server, AgentMessages.Progress(request.Id, 1, 6, 1, 0));
                            Export.Set();
                        }
                        else if (request?.Command == AgentCommand.Cancel) GotCancel.Set();
                    }
                }
                catch (Exception)
                {
                    // 관이 끊겼다(시험 스레드가 죽지 않게 모두 받음)
                }
                finally
                {
                    Ended.Set();
                }
            })
            { IsBackground = true, Name = "StopPipe.SilentAgent" };
            loop.Start();
        }

        public void Dispose()
        {
            try { server.Dispose(); } catch (IOException) { }
            loop.Join(Wait);
        }
    }

    /// <summary>진짜 관을 설치 폴더 일꾼 · Administrators 주인으로 보이게(관 상대 확인은 다른 시험이 본다)</summary>
    private static AgentPipe? AsInstalledAgent(AgentPipe? real) => real == null ? null : new AgentPipe(real.Stream, AgentExe, PeerRule.Administrators);

    /// <summary>다른 스레드에서 돌려 그 시간 안에 끝났는지(시험 스레드는 막히지 않음)</summary>
    private static bool Within(TimeSpan limit, Action action)
    {
        var thread = new Thread(() => action()) { IsBackground = true, Name = "StopPipe.Within" };
        thread.Start();
        return thread.Join(limit);
    }

    private static Thread Background(Action action)
    {
        var thread = new Thread(() => action()) { IsBackground = true, Name = "StopPipe.Call" };
        thread.Start();
        return thread;
    }

    [Fact]
    public void AC_17016_2_stop_returns_at_once_even_when_the_pipe_write_waits_behind_the_pending_read()
    {
        var stream = new SyncPipe(AgentMessages.Progress(1, 1, 6, 1, 0) + "\n");
        var client = new AgentClient(() => new AgentPipe(stream, AgentExe, PeerRule.Administrators), () => { }, Install, TimeSpan.FromSeconds(30));
        var progressed = new ManualResetEventSlim(false);
        var call = Background(() => client.Call(AgentCommand.Export, Today, _ => progressed.Set()));
        try
        {
            Assert.True(progressed.Wait(Wait));
            // 읽는 스레드가 다음 줄을 기다리는 중(일꾼이 아무것도 보내지 않음)
            Assert.True(stream.ReadWaiting.Wait(Wait));
            Assert.True(Within(Second, client.Cancel), "[멈추기]가 1초 넘게 막혔어요");
        }
        finally
        {
            stream.Dispose();
            call.Join(TimeSpan.FromSeconds(10));
        }
    }

    [Fact]
    public void AC_17016_2_grace_starts_before_the_cancel_write_so_a_stuck_write_still_ends_the_export()
    {
        var stream = new SyncPipe(AgentMessages.Progress(1, 1, 6, 1, 0) + "\n");
        var client = new AgentClient(() => new AgentPipe(stream, AgentExe, PeerRule.Administrators), () => { }, Install,
            TimeSpan.FromSeconds(60), TimeSpan.FromMilliseconds(300));
        var progressed = new ManualResetEventSlim(false);
        AgentReply? got = null;
        var call = Background(() => got = client.Call(AgentCommand.Export, Today, _ => progressed.Set()));
        try
        {
            Assert.True(progressed.Wait(Wait));
            Assert.True(stream.ReadWaiting.Wait(Wait));
            Assert.True(Within(Second, client.Cancel), "[멈추기]가 1초 넘게 막혔어요");
            // cancel 쓰기가 끝내 안 나가도 그 때가 지나면 관을 끊는다
            Assert.True(call.Join(Wait), "쓰기가 막힌 관을 끊지 않았어요");
            Assert.False(got!.Ok);
            Assert.Equal(AutoErrors.Cancelled, got.Code);
        }
        finally
        {
            stream.Dispose();
            call.Join(TimeSpan.FromSeconds(10));
        }
    }

    [Fact]
    public void AC_17016_2_stop_on_a_silent_agent_pipe_returns_at_once_and_the_cancel_reaches_the_agent()
    {
        using var agent = new SilentAgent(progress: true);
        var client = new AgentClient(() => AsInstalledAgent(AgentPipes.Connect(agent.Name)), () => { }, Install, TimeSpan.FromSeconds(60));
        var progressed = new ManualResetEventSlim(false);
        Background(() => client.Call(AgentCommand.Export, Today, _ => progressed.Set()));
        Assert.True(progressed.Wait(Wait));
        // 읽는 스레드가 다음 줄을 기다리는 중
        Thread.Sleep(300);
        Assert.True(Within(Second, client.Cancel), "[멈추기]가 1초 넘게 막혔어요");
        // 읽기가 걸린 채로도 cancel이 일꾼에 닿는다(관을 비동기로 열었으니 쓰기가 읽기 뒤에 줄 서지 않음)
        Assert.True(agent.GotCancel.Wait(Wait), "cancel이 일꾼에 닿지 않았어요");
    }

    [Fact]
    public void AC_17016_2_silent_agent_pipe_is_cut_after_the_grace_and_the_export_ends_as_cancelled()
    {
        using var agent = new SilentAgent(progress: true);
        var client = new AgentClient(() => AsInstalledAgent(AgentPipes.Connect(agent.Name)), () => { }, Install,
            TimeSpan.FromSeconds(60), TimeSpan.FromMilliseconds(500));
        var progressed = new ManualResetEventSlim(false);
        AgentReply? got = null;
        var call = Background(() => got = client.Call(AgentCommand.Export, Today, _ => progressed.Set()));
        Assert.True(progressed.Wait(Wait));
        Thread.Sleep(300);
        var watch = Stopwatch.StartNew();
        Assert.True(Within(Second, client.Cancel), "[멈추기]가 1초 넘게 막혔어요");
        // 일꾼이 끝내 답하지 않아도 그 때가 지나면 관을 끊고 export가 끝난다(2시간 기다리지 않음)
        Assert.True(call.Join(TimeSpan.FromSeconds(10)), "답 없는 일꾼의 관을 끊지 않았어요");
        Assert.True(watch.Elapsed >= TimeSpan.FromMilliseconds(400), "답을 기다리지 않고 바로 끊었어요");
        Assert.False(got!.Ok);
        Assert.Equal(AutoErrors.Cancelled, got.Code);
        // 일꾼 쪽도 끊김을 본다(끊김 = cancel, 회차 폴더를 지움)
        Assert.True(agent.Ended.Wait(Wait));
    }

    [Fact]
    public void AC_17016_2_stop_in_the_excel_step_with_a_silent_agent_frees_the_caller_and_the_day_is_stopped_without_retry()
    {
        using var agent = new SilentAgent(progress: true);
        var connects = 0;
        var client = new AgentClient(() => Interlocked.Increment(ref connects) == 1 ? AsInstalledAgent(AgentPipes.Connect(agent.Name)) : null,
            () => { }, Install, TimeSpan.FromSeconds(60), TimeSpan.FromMilliseconds(500));
        var rig = new Rig(agent: client);
        var exporting = new ManualResetEventSlim(false);
        rig.Engine.Changed += st => { if (st.Run != null && st.Run.ReportsDone >= 1) exporting.Set(); };
        var tick = Background(rig.Engine.Tick);
        Assert.True(exporting.Wait(Wait));
        Thread.Sleep(300);
        Assert.True(Within(Second, rig.Engine.AskStop), "[멈추기]가 1초 넘게 막혔어요");
        Assert.True(tick.Join(TimeSpan.FromSeconds(10)), "답 없는 일꾼의 관을 끊지 않았어요");
        var day = rig.Day(Today)!;
        Assert.Equal(DayStatus.Stopped, day.S);
        Assert.Null(day.Code);
        Assert.False(rig.Engine.RetryAt.ContainsKey(Today));
        Assert.Empty(rig.Erp.Opens);

        // 10분 뒤에도 다시 하지 않는다
        rig.Later(TimeSpan.FromMinutes(10));
        rig.Engine.Tick();
        Assert.Equal(1, connects);
    }
}
