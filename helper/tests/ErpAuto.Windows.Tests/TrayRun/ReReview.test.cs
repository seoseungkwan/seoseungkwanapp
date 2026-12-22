using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Linq;
using System.Text;
using System.Threading;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Run;
using Xunit;

namespace ErpAuto.Windows.Tests.TrayRun;

// spec erp-auto 명세 고침 8(마지막 다시 검토): [멈추기]는 붙는 중에도 남김(AC-17016.2) · 예기치 않은 오류는 그날 못 함 + 화면 풀기(AC-17009.6) ·
// 기간 한 날은 done일 때만 켜기 문(AC-17002.6) · 실패 답의 보고서 2 코드 줄(AC-17015.2) · 큰 답 빨리 읽기(AC-17003.7).
// 가짜 관 · 시계 · 쉬기 · ERP 창 · 같은 프로세스 안 진짜 관만 쓴다(실제 일꾼 · 의사랑 · 브라우저 없음)
public class ReReviewTests
{
    private const string Today = "2026-12-19";
    private const string Install = @"C:\Program Files\Seoseungkwan\ErpAuto";
    private static readonly string AgentExe = Path.Combine(Install, "ErpAutoAgent.exe");
    private static readonly TimeSpan Second = TimeSpan.FromSeconds(1);
    private static readonly TimeSpan Wait = TimeSpan.FromSeconds(5);

    private static UiCommand Range(string start, string end) => new() { Kind = UiCommandKind.FillRange, Day = start, End = end };

    private static string?[] Exported(Rig rig) => rig.Agent.Calls.Where(c => c.cmd == AgentCommand.Export).Select(c => c.date).ToArray();

    private static Thread Background(Action action)
    {
        var thread = new Thread(() => action()) { IsBackground = true, Name = "ReReview.Call" };
        thread.Start();
        return thread;
    }

    private static bool Within(TimeSpan limit, Action action) => Background(action).Join(limit);

    /// <summary>
    /// 가짜 일꾼 관(바이트만): 받은 줄을 읽어 답한다. export 뒤 cancel을 받았으면 E-AUTO-CANCELLED(+ cancel의 ok),
    /// 아니면 그날 다 받은 답. 받은 명령은 차례대로 Got에
    /// </summary>
    private sealed class ScriptedAgent : Stream
    {
        private readonly object gate = new();
        private readonly StringBuilder line = new();
        private byte[] output = Array.Empty<byte>();
        private int pos;
        private int exportId;
        private string? exportDate;
        private bool cancelled;
        private bool answered;
        private bool closed;
        public readonly List<AgentCommand> Got = new();

        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => true;
        public override long Length => 0;
        public override long Position { get => 0; set { } }
        public override void Flush() { }
        public override long Seek(long offset, SeekOrigin origin) => 0;
        public override void SetLength(long value) { }

        private void Queue(string text)
        {
            var bytes = Encoding.UTF8.GetBytes(text + "\n");
            output = output.Skip(pos).Concat(bytes).ToArray();
            pos = 0;
        }

        public override void Write(byte[] buffer, int offset, int count)
        {
            lock (gate)
            {
                if (closed) throw new IOException("끊김");
                line.Append(Encoding.UTF8.GetString(buffer, offset, count));
                for (var nl = line.ToString().IndexOf('\n'); nl >= 0; nl = line.ToString().IndexOf('\n'))
                {
                    var text = line.ToString(0, nl);
                    line.Remove(0, nl + 1);
                    var request = AgentMessages.ParseRequest(text).Request;
                    if (request == null) continue;
                    Got.Add(request.Command);
                    if (request.Command == AgentCommand.Export)
                    {
                        exportId = request.Id;
                        exportDate = request.Date;
                    }
                    else if (request.Command == AgentCommand.Cancel)
                    {
                        if (exportId != 0 && !answered && !cancelled)
                        {
                            cancelled = true;
                            Queue(AgentMessages.Fail(exportId, AutoErrors.Cancelled));
                        }
                        Queue(AgentMessages.Ok(request.Id));
                    }
                }
                Monitor.PulseAll(gate);
            }
        }

        public override int Read(byte[] buffer, int offset, int count)
        {
            lock (gate)
            {
                var until = DateTime.UtcNow + TimeSpan.FromSeconds(20);
                for (;;)
                {
                    if (pos < output.Length)
                    {
                        var n = Math.Min(count, output.Length - pos);
                        Array.Copy(output, pos, buffer, offset, n);
                        pos += n;
                        return n;
                    }
                    if (exportId != 0 && !answered && !cancelled)
                    {
                        answered = true;
                        Queue(AgentMessages.ExportReply(exportId, Reads.Day(exportDate!).Files!));
                        continue;
                    }
                    if (closed || DateTime.UtcNow > until) return 0;
                    Monitor.Wait(gate, 100);
                }
            }
        }

        protected override void Dispose(bool disposing)
        {
            lock (gate)
            {
                closed = true;
                Monitor.PulseAll(gate);
            }
            base.Dispose(disposing);
        }
    }

    /// <summary>관에 붙는 것을 사람이 풀 때까지 붙잡는 가짜 붙기(예약 작업으로 일꾼을 띄우는 30초 흉내)</summary>
    private sealed class SlowConnect
    {
        public readonly ManualResetEventSlim Connecting = new(false);
        public readonly ManualResetEventSlim Release = new(false);
        public readonly List<ScriptedAgent> Pipes = new();
        public bool Hold = true;

        public AgentPipe? Connect()
        {
            if (Hold)
            {
                Connecting.Set();
                Release.Wait(TimeSpan.FromSeconds(20));
            }
            var stream = new ScriptedAgent();
            lock (Pipes) Pipes.Add(stream);
            return new AgentPipe(stream, AgentExe, PeerRule.Administrators);
        }
    }

    // ---- AC-17016.2: [멈추기]는 일꾼에 붙는 중 · 요청을 쓰는 중에 눌러도 버려지지 않는다 ----

    [Fact]
    public void AC_17016_2_stop_while_connecting_is_sent_right_after_the_pipe_connects_and_is_not_left_for_the_next_call()
    {
        var slow = new SlowConnect();
        var client = new AgentClient(slow.Connect, () => { }, Install, TimeSpan.FromSeconds(10));
        AgentReply? got = null;
        var call = Background(() => got = client.Call(AgentCommand.Export, Today, null));
        Assert.True(slow.Connecting.Wait(Wait));
        Assert.True(Within(Second, client.Cancel), "[멈추기]가 1초 넘게 막혔어요");
        slow.Release.Set();
        Assert.True(call.Join(Wait), "export가 끝나지 않았어요");
        Assert.Equal(new[] { AgentCommand.Export, AgentCommand.Cancel }, slow.Pipes[0].Got.ToArray());
        Assert.False(got!.Ok);
        Assert.Equal(AutoErrors.Cancelled, got.Code);

        // 다음 일은 멈추지 않는다(남은 멈추기 없음). 도는 일이 없을 때 누른 [멈추기]도 다음 일에 남지 않는다
        slow.Hold = false;
        client.Cancel();
        var next = client.Call(AgentCommand.Export, Today, null);
        Assert.True(next.Ok);
        Assert.Equal(new[] { AgentCommand.Export }, slow.Pipes[1].Got.ToArray());
    }

    [Fact]
    public void AC_17016_2_stop_while_the_tray_is_still_connecting_to_the_agent_reaches_the_agent_and_the_day_is_stopped()
    {
        var slow = new SlowConnect();
        var client = new AgentClient(slow.Connect, () => { }, Install, TimeSpan.FromSeconds(10));
        var rig = new Rig(agent: client);
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        var tick = Background(rig.Engine.Tick);
        Assert.True(slow.Connecting.Wait(Wait));
        Assert.True(Within(Second, rig.Engine.AskStop), "[멈추기]가 1초 넘게 막혔어요");
        slow.Release.Set();
        Assert.True(tick.Join(Wait), "회차가 끝나지 않았어요");
        Assert.Equal(new[] { AgentCommand.Export, AgentCommand.Cancel }, slow.Pipes[0].Got.ToArray());
        Assert.Equal(DayStatus.Stopped, rig.Day(Today)!.S);
        Assert.Empty(rig.Erp.Opens);
        Assert.False(rig.Engine.RetryAt.ContainsKey(Today));
    }

    [Fact]
    public void AC_17016_2_stop_pressed_as_a_range_day_starts_before_the_excel_step_never_fills_that_day()
    {
        var rig = new Rig();
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        var pressed = false;
        rig.Engine.Changed += st =>
        {
            // 둘째 날이 막 시작함(일꾼을 부르기 전)
            if (pressed || st.Run?.Day != "2026-12-02") return;
            pressed = true;
            rig.Engine.AskStop();
        };
        rig.Engine.Handle(Range("2026-12-01", "2026-12-03"));

        Assert.True(pressed);
        Assert.Equal(new[] { "2026-12-01" }, Exported(rig));
        Assert.Single(rig.Erp.Opens);
        Assert.Equal(DayStatus.Done, rig.Day("2026-12-01")!.S);
        Assert.Equal(DayStatus.Stopped, rig.Day("2026-12-02")!.S);
        Assert.Null(rig.Day("2026-12-03"));
        Assert.Equal(TrayPhase.RangeDone, rig.Last!.Phase);
        Assert.Equal(new[] { "2026-12-02", "2026-12-03" }, rig.Last.Range!.NotRun.ToArray());
    }

    [Fact]
    public void AC_17016_2_stop_pressed_as_fill_now_starts_before_the_excel_step_never_fills_the_day()
    {
        var rig = new Rig();
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        var pressed = false;
        rig.Engine.Changed += st =>
        {
            if (pressed || st.Run == null) return;
            pressed = true;
            rig.Engine.AskStop();
        };
        rig.Engine.Handle(UiCommand.Of(UiCommandKind.FillNow));
        Assert.True(pressed);
        Assert.Empty(rig.Erp.Opens);
        Assert.Equal(DayStatus.Stopped, rig.Day(Today)!.S);
        Assert.NotEqual(TrayPhase.Running, rig.Last!.Phase);
    }

    // ---- AC-17009.6: 한 날 도는 중 예기치 않은 오류 → 그날 E-AUTO-AGENT 못 함, 화면은 '채우는 중'에 남지 않음 ----

    /// <summary>FakeStore 앞에서 정한 때에 예기치 않은 예외(UnauthorizedAccessException, 경로 글이 든)를 던지는 파일</summary>
    private sealed class FlakyStore : IRunStore
    {
        public readonly FakeStore Inner;
        public Func<ErpAutoState, bool>? FailState;
        public Func<LogLine, bool>? FailLog;

        public FlakyStore(FakeStore inner) => Inner = inner;

        private static Exception Boom() => new UnauthorizedAccessException(@"C:\Users\가짜\AppData\Local\Seoseungkwan\ErpAuto\state.json");

        public ErpAutoSettings ReadSettings() => Inner.ReadSettings();
        public void WriteSettings(ErpAutoSettings s) => Inner.WriteSettings(s);
        public ErpAutoState ReadState(string today) => Inner.ReadState(today);

        public void WriteState(ErpAutoState st, string today)
        {
            if (FailState?.Invoke(st) == true) throw Boom();
            Inner.WriteState(st, today);
        }

        public void Append(LogLine line)
        {
            if (FailLog?.Invoke(line) == true) throw Boom();
            Inner.Append(line);
        }

        public IReadOnlyList<LogLine> Log => Inner.Log;
        public string? ReadText(string name) => Inner.ReadText(name);
        public void WriteText(string name, string text) => Inner.WriteText(name, text);
    }

    private static RunEngine EngineWith(Rig rig, IRunStore store, Action<TrayState> seen)
    {
        var engine = new RunEngine(new RunParts
        {
            Clock = rig.Clock,
            Idle = rig.Idle,
            Awake = rig.Awake,
            Agent = rig.Agent,
            Erp = rig.Erp,
            Store = store,
            OwnSchedule = () => true,
            Random8 = () => "k3f9x2ab",
        });
        engine.Changed += seen;
        return engine;
    }

    [Fact]
    public void AC_17009_6_unexpected_state_write_error_fails_that_range_day_with_agent_code_and_the_range_goes_on()
    {
        var rig = new Rig();
        for (var i = 0; i < 3; i++) rig.Erp.Reports.Enqueue(Reads.Report("done"));
        var thrown = false;
        var store = new FlakyStore(rig.Store)
        {
            FailState = st =>
            {
                if (thrown || !st.Days.TryGetValue("2026-12-02", out var d) || d.S != DayStatus.Done) return false;
                thrown = true;
                return true;
            },
        };
        TrayState? last = null;
        var engine = EngineWith(rig, store, s => last = s);
        engine.Handle(Range("2026-12-01", "2026-12-03"));

        Assert.True(thrown);
        Assert.Equal(new[] { "2026-12-01", "2026-12-02", "2026-12-03" }, Exported(rig));
        Assert.Equal(DayStatus.Failed, rig.Day("2026-12-02")!.S);
        Assert.Equal(AutoErrors.Agent, rig.Day("2026-12-02")!.Code);
        Assert.Equal(DayStatus.Done, rig.Day("2026-12-03")!.S);
        Assert.False(engine.Busy);
        Assert.Equal(TrayPhase.RangeDone, last!.Phase);
        var r = last.Range!;
        Assert.True(r.Finished);
        Assert.Equal(2, r.Filled);
        var failed = Assert.Single(r.Failed);
        Assert.Equal("2026-12-02", failed.Day);
        Assert.Equal(AutoErrors.Agent, failed.Code);
        Assert.Contains(rig.Store.Lines, l => l.Step == LogStep.Done && l.Day == "2026-12-02" && l.Status == AutoErrors.Agent);
        // 예외 글(경로)은 기록에 없다
        var text = string.Join("\n", rig.Store.Lines.Select(l => l.Format()));
        Assert.DoesNotContain("state.json", text);
        Assert.DoesNotContain("가짜", text);
    }

    [Fact]
    public void AC_17009_6_unexpected_log_write_error_on_fill_now_ends_as_failed_and_frees_the_buttons()
    {
        var rig = new Rig();
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        var store = new FlakyStore(rig.Store) { FailLog = line => line.Step == LogStep.Done };
        TrayState? last = null;
        var engine = EngineWith(rig, store, s => last = s);
        engine.Handle(UiCommand.Of(UiCommandKind.FillNow));

        Assert.False(engine.Busy);
        Assert.Equal(TrayPhase.Failed, last!.Phase);
        Assert.Null(last.Run);
        Assert.Equal(Today, last.Fail!.Day);
        Assert.Equal(AutoErrors.Agent, last.Fail.Code);
        Assert.Equal(DayStatus.Failed, rig.Day(Today)!.S);
        Assert.Equal(AutoErrors.Agent, rig.Day(Today)!.Code);

        // 다음 [지금 채우기]는 다시 된다(단추가 다시 켜짐 = 도는 중이 아님)
        store.FailLog = null;
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        engine.Handle(UiCommand.Of(UiCommandKind.FillNow));
        Assert.Equal(2, rig.Agent.Exports);
        Assert.Equal(DayStatus.Done, rig.Day(Today)!.S);
        Assert.Equal(TrayPhase.Done, last.Phase);
    }

    // ---- AC-17002.6: 기간 채우기의 한 날은 done으로 끝났을 때만 켜기 문을 연다 ----

    [Fact]
    public void AC_17002_6_a_range_of_only_skipped_and_zero_days_does_not_open_the_turn_on_gate()
    {
        var rig = new Rig();
        rig.Store.Settings.Auto.On = false;
        rig.Store.State.FirstNowDone = false;
        // 12/17은 ERP에서 확정된 날(건너뜀), 12/18은 진료 0건
        rig.Agent.Answer = (cmd, date) => date == "2026-12-18"
            ? Reads.Export(Reads.File(1, Reads.Income(date!, 0, 0)), Reads.File(3, Reads.Visits(date!, 0)))
            : Reads.Day(date!);
        rig.Erp.Reports.Enqueue(Reads.Report("done", cells: 0, days: 0, skipped: 1));
        rig.Engine.Handle(Range("2026-12-17", "2026-12-18"));
        Assert.Equal(DayStatus.Skipped, rig.Day("2026-12-17")!.S);
        Assert.Equal(DayStatus.Zero, rig.Day("2026-12-18")!.S);
        Assert.False(rig.Store.State.FirstNowDone);
        Assert.False(rig.Last!.CanTurnOn);
        rig.Engine.Handle(UiCommand.Of(UiCommandKind.TurnOn));
        Assert.False(rig.Store.Settings.Auto.On);
    }

    // ---- AC-17015.2: 회차가 실패 · 멈춤으로 끝나도 일꾼이 실은 보고서 2 코드 줄은 둔다 ----

    private static readonly CodeRow[] Inj = { new() { Code = "INJ9", Name = "주사", Qty = 3 } };

    [Fact]
    public void AC_17015_2_code_rows_on_a_fatal_fail_reply_are_kept()
    {
        // 의원 PC 13:25: 의사랑 백업을 30분 기다리다 멈춤(파일 없음). 보고서 2는 읽었으니 일꾼이 실패 답에 코드 줄을 싣는다
        var rig = new Rig();
        rig.Agent.Answer = (cmd, date) => new AgentReply { Ok = false, Code = AutoErrors.UisBackup, Rows = Inj };
        rig.Engine.Tick();
        Assert.Equal(AutoErrors.UisBackup, rig.Day(Today)!.Code);
        Assert.Empty(rig.Erp.Opens);
        Assert.True(rig.Store.Texts.ContainsKey(CodesFile.FileName));
        Assert.Equal("INJ9", Assert.Single(rig.Last!.Codes).Code);
        Assert.Equal(Today, rig.Last.CodesAt);
    }

    /// <summary>progress 하나 뒤 시험이 [멈추기]를 누르고, 멈췄으면 보고서 2 코드 줄을 실은 E-AUTO-CANCELLED로 끝내는 가짜 일꾼</summary>
    private sealed class StopsWithRows : IAgentLink
    {
        private volatile bool cancelled;
        public Action? During;

        public AgentReply Call(AgentCommand command, string? date, Action<AgentReply>? progress, IReadOnlyList<ExportRule>? rules = null, IReadOnlyList<ExportGroup>? treats = null)
        {
            progress?.Invoke(FakeAgent.Step(2));
            During?.Invoke();
            return cancelled ? new AgentReply { Ok = false, Code = AutoErrors.Cancelled, Rows = Inj } : Reads.Day(date!);
        }

        public void Cancel() => cancelled = true;
    }

    [Fact]
    public void AC_17015_2_code_rows_on_a_stopped_export_are_kept()
    {
        var agent = new StopsWithRows();
        var rig = new Rig(agent: agent);
        agent.During = rig.Engine.AskStop;
        rig.Engine.Tick();
        Assert.Equal(DayStatus.Stopped, rig.Day(Today)!.S);
        Assert.Empty(rig.Erp.Opens);
        Assert.Equal("INJ9", Assert.Single(rig.Last!.Codes).Code);
    }

    // ---- AC-17003.7: 큰 답(1MiB 안)도 비동기 관에서 빨리 읽고, 1MiB를 넘으면 끊는다 ----

    /// <summary>같은 프로세스 안 진짜 관(일꾼처럼 비동기): export를 받으면 그 id로 정한 크기의 답 한 줄을 쓴다</summary>
    private sealed class BigReplyAgent : IDisposable
    {
        private readonly NamedPipeServerStream server;
        private readonly Thread loop;
        public readonly string Name = "erpauto-test-" + Guid.NewGuid().ToString("N");

        public BigReplyAgent(int padBytes)
        {
            server = new NamedPipeServerStream(Name, PipeDirection.InOut, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous);
            loop = new Thread(() =>
            {
                try
                {
                    server.WaitForConnection();
                    var request = AgentMessages.ParseRequest(PipeLine.Read(server, PipeLine.RequestMax)!).Request!;
                    var read = "{\"kind\":\"income\",\"pad\":\"" + new string('x', padBytes) + "\"}";
                    var reply = AgentMessages.ExportReply(request.Id, new[] { new ExportFile { Report = 1, ReadJson = read } });
                    var bytes = Encoding.UTF8.GetBytes(reply + "\n");
                    server.Write(bytes, 0, bytes.Length);
                    server.Flush();
                    Thread.Sleep(TimeSpan.FromSeconds(30));
                }
                catch (Exception)
                {
                    // 관이 끊겼다(시험 스레드가 죽지 않게 모두 받음)
                }
            })
            { IsBackground = true, Name = "ReReview.BigReplyAgent" };
            loop.Start();
        }

        public void Dispose()
        {
            try { server.Dispose(); } catch (IOException) { }
        }
    }

    private static AgentPipe? AsInstalledAgent(AgentPipe? real) => real == null ? null : new AgentPipe(real.Stream, AgentExe, PeerRule.Administrators);

    /// <summary>export 한 번을 limit 안에 끝내나. 못 끝내면 관을 끊어 정리한다</summary>
    private static (bool inTime, AgentReply? reply, TimeSpan took) TimedExport(int padBytes, TimeSpan limit)
    {
        using var agent = new BigReplyAgent(padBytes);
        var client = new AgentClient(() => AsInstalledAgent(AgentPipes.Connect(agent.Name)), () => { }, Install, TimeSpan.FromSeconds(60));
        AgentReply? got = null;
        var watch = Stopwatch.StartNew();
        var call = Background(() => got = client.Call(AgentCommand.Export, Today, null));
        var inTime = call.Join(limit);
        var took = watch.Elapsed;
        if (!inTime)
        {
            agent.Dispose();
            call.Join(TimeSpan.FromSeconds(60));
        }
        return (inTime, got, took);
    }

    [Fact]
    public void AC_17003_7_a_900_KB_reply_on_the_async_pipe_is_read_within_2_seconds_and_over_1_MiB_is_still_cut()
    {
        var (inTime, reply, took) = TimedExport(900 * 1024, TimeSpan.FromSeconds(2));
        Assert.True(inTime, $"900KB 답을 2초 안에 읽지 못했어요({took.TotalSeconds:0.0}초 넘게)");
        Assert.True(reply!.Ok);
        Assert.Equal(900 * 1024 + "{\"kind\":\"income\",\"pad\":\"\"}".Length, Assert.Single(reply.Files!).ReadJson!.Length);

        var (overInTime, over, _) = TimedExport(PipeLine.ReplyMax + 1024, TimeSpan.FromSeconds(5));
        Assert.True(overInTime, "1MiB 넘는 답을 빨리 끊지 못했어요");
        Assert.False(over!.Ok);
        Assert.Equal(AutoErrors.PipeBad, over.Code);
    }
}
