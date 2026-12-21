using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using ErpAuto.Core.Contracts;
using ErpAuto.Core.Schedule;
using ErpAuto.Tray.Run;
using Precheck.Core.Erp;
using Xunit;

namespace ErpAuto.Windows.Tests.TrayRun;

// spec erp-auto TASK-7 트레이 돌리기. 가짜 관 · 시계 · 쉬기 · ERP 창만 쓴다
public class TrayRunTests
{
    private const string Today = "2026-12-19";

    // ---- AC-17019.3 · AC-17003.5: 일꾼 부르기 · 관 상대 확인 · 멈춘 일꾼 ----

    private sealed class Silent : Stream
    {
        public readonly MemoryStream Written = new();
        private readonly ManualResetEventSlim never = new(false);
        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => true;
        public override long Length => 0;
        public override long Position { get => 0; set { } }
        public override void Flush() { }
        public override int Read(byte[] buffer, int offset, int count)
        {
            never.Wait(TimeSpan.FromSeconds(30));
            return 0;
        }
        public override long Seek(long offset, SeekOrigin origin) => 0;
        public override void SetLength(long value) { }
        public override void Write(byte[] buffer, int offset, int count) => Written.Write(buffer, offset, count);
    }

    private sealed class Duplex : Stream
    {
        private readonly MemoryStream input;
        public readonly MemoryStream Written = new();
        public Duplex(string replies) => input = new MemoryStream(System.Text.Encoding.UTF8.GetBytes(replies));
        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => true;
        public override long Length => 0;
        public override long Position { get => 0; set { } }
        public override void Flush() { }
        public override int Read(byte[] buffer, int offset, int count) => input.Read(buffer, offset, count);
        public override long Seek(long offset, SeekOrigin origin) => 0;
        public override void SetLength(long value) { }
        public override void Write(byte[] buffer, int offset, int count) => Written.Write(buffer, offset, count);
    }

    private const string Install = @"C:\Program Files\Seoseungkwan\ErpAuto";
    private static readonly string AgentExe = Path.Combine(Install, "ErpAutoAgent.exe");

    [Fact]
    public void AC_17019_3_agent_is_started_through_the_scheduled_task_without_UAC()
    {
        Assert.Equal("ErpAuto Agent", AgentTask.Name);
        Assert.Equal(@"\Seoseungkwan\ErpAuto Agent", AgentTask.Path);
        var started = 0;
        var tries = 0;
        var stream = new Duplex(AgentMessages.CheckReply(1, FstatState.Running, "6.0.0.9", true) + "\n");
        var client = new AgentClient(() =>
        {
            tries++;
            return started == 0 ? null : new AgentPipe(stream, AgentExe, PeerRule.Administrators);
        }, () => started++, Install);
        var reply = client.Call(AgentCommand.Check, null, null);
        Assert.True(reply.Ok);
        Assert.Equal(1, started);
        Assert.True(tries >= 2);
        Assert.Contains("\"cmd\":\"check\"", System.Text.Encoding.UTF8.GetString(stream.Written.ToArray()));
    }

    [Fact]
    public void AC_17003_5_tray_talks_only_to_the_install_agent_whose_pipe_owner_is_Administrators()
    {
        Assert.Equal("S-1-5-32-544", PeerRule.Administrators);
        Assert.Null(PeerRule.Check(AgentExe, Install, PeerRule.Administrators));
        Assert.Equal(AutoErrors.PipePeer, PeerRule.Check(AgentExe, Install, "S-1-5-21-1-2-3-1001"));
        Assert.Equal(AutoErrors.PipePeer, PeerRule.Check(@"C:\Users\x\ErpAutoAgent.exe", Install, PeerRule.Administrators));
        Assert.Equal(AutoErrors.PipePeer, PeerRule.Check(null, Install, PeerRule.Administrators));
        Assert.Equal(AutoErrors.PipePeer, PeerRule.Check(AgentExe, Install, null));

        var stream = new Duplex(AgentMessages.Ok(1) + "\n");
        var client = new AgentClient(() => new AgentPipe(stream, AgentExe, "S-1-5-21-1-2-3-1001"), () => { }, Install);
        var reply = client.Call(AgentCommand.Check, null, null);
        Assert.False(reply.Ok);
        Assert.Equal(AutoErrors.PipePeer, reply.Code);
        Assert.Equal(0, stream.Written.Length);
    }

    [Fact]
    public void AC_17003_5_hung_agent_export_times_out_on_the_tray_side_after_two_hours()
    {
        Assert.Equal(TimeSpan.FromHours(2), AgentClient.ExportTimeout);
        var stream = new Silent();
        var client = new AgentClient(() => new AgentPipe(stream, AgentExe, PeerRule.Administrators), () => { }, Install, TimeSpan.FromMilliseconds(200));
        var reply = client.Call(AgentCommand.Export, Today, null);
        Assert.False(reply.Ok);
        Assert.Equal(AutoErrors.UisSlow, reply.Code);
    }

    [Fact]
    public void AC_17003_5_agent_progress_is_passed_on_and_files_are_read()
    {
        var lines = AgentMessages.Progress(1, 1, 6, 1, 0) + "\n" + AgentMessages.ExportReply(1, new[] { Reads.File(1, Reads.Income(Today)) }) + "\n";
        var client = new AgentClient(() => new AgentPipe(new Duplex(lines), AgentExe, PeerRule.Administrators), () => { }, Install);
        var progress = new List<AgentReply>();
        var reply = client.Call(AgentCommand.Export, Today, progress.Add);
        Assert.True(reply.Ok);
        Assert.Single(progress);
        Assert.Single(reply.Files!);
    }

    // ---- AC-17010.1 · AC-17010.2: 트레이 하나 · 시간표 주인 ----

    [Fact]
    public void AC_17010_1_second_tray_brings_the_first_forward_and_ends()
    {
        Assert.Equal(@"Local\Seoseungkwan.ErpAuto.Tray", TrayGate.TrayMutex);
        var names = new List<string>();
        var brought = 0;
        var exited = 0;
        var first = TrayGate.First(n => { names.Add(n); return new MemoryStream(); }, () => brought++, () => exited++, out var held);
        Assert.True(first);
        Assert.NotNull(held);
        var second = TrayGate.First(n => null, () => brought++, () => exited++, out var none);
        Assert.False(second);
        Assert.Null(none);
        Assert.Equal(1, brought);
        Assert.Equal(1, exited);
        Assert.Equal(new[] { TrayGate.TrayMutex }, names);
    }

    [Fact]
    public void AC_17010_2_schedule_runs_only_when_standalone_and_the_global_mutex_is_held()
    {
        Assert.Equal(@"Global\Seoseungkwan.ErpAuto.Schedule", TrayGate.ScheduleMutex);
        var helper = new Rig();
        helper.Store.Settings.ScheduleOwner = ScheduleOwner.Helper;
        helper.Engine.Tick();
        Assert.Equal(0, helper.Agent.Exports);
        Assert.Equal(ScheduleText.OtherOwner, helper.Last!.NextLine);

        var other = new Rig { OwnSchedule = false };
        other.Engine.Tick();
        Assert.Equal(0, other.Agent.Exports);
        Assert.Equal(ScheduleText.OtherOwner, other.Last!.NextLine);

        var mine = new Rig();
        mine.Erp.Reports.Enqueue(Reads.Report("done"));
        mine.Engine.Tick();
        Assert.Equal(1, mine.Agent.Exports);
    }

    // ---- AC-17013.6: 회차 · 쪽지 · 최소화 ----

    [Fact]
    public void AC_17013_6_auto_run_opens_the_job_with_auto_options_minimized_and_keeps_the_window()
    {
        var rig = new Rig();
        rig.Erp.Reports.Enqueue(Reads.Report("done", cells: 46));
        rig.Engine.Tick();

        Assert.Single(rig.Erp.Opens);
        var (job, options) = rig.Erp.Opens[0];
        Assert.True(options.Auto);
        Assert.True(options.SkipConfirmed);
        using var doc = JsonDocument.Parse(job);
        Assert.Equal("auto-2026-12-19-k3f9x2ab", doc.RootElement.GetProperty("id").GetString());
        Assert.Equal("ERP 자동 마감", doc.RootElement.GetProperty("hospital").GetString());
        Assert.Equal(new[] { "open", "minimize", "wait" }, rig.Erp.Order);
        Assert.Equal(0, rig.Erp.Drops);

        var day = rig.Day(Today)!;
        Assert.Equal(DayStatus.Done, day.S);
        Assert.Equal(46, day.Cells);
        Assert.Equal(1, day.Tries);
        Assert.Equal(RunHow.Auto, day.How);
        Assert.True(rig.Agent.HeldDuringExport);
        Assert.False(rig.Awake.Held);
        Assert.Equal(ErpLink.LoggedIn, rig.Last!.Erp);
        Assert.Equal(TrayPhase.Done, rig.Last.Phase);
        Assert.Equal(46, rig.Last.Done!.Cells);
    }

    // ---- AC-17016.3: 직접 넣을 칸 ----

    [Theory]
    [InlineData(100000, 0, 22, "")]
    [InlineData(0, 0, 24, "도수 총금액(총액 못 읽음) · 도수 매출(총액 못 읽음) · ")]
    [InlineData(100000, 2, 24, "")]
    public void AC_17016_3_done_counts_the_cells_a_person_has_to_put(long manual, int refused, int count, string first)
    {
        var rig = new Rig();
        rig.Store.Settings.CodesJson = "{\"v\":1,\"sales\":{\"manual\":[\"MM001\"]}}";
        rig.Agent.Answer = (_, day) => Reads.Export(Reads.File(1, Reads.Income(day!)), Reads.File(2, Reads.Rx(day!, ("MM001", "도수", 2, manual))), Reads.File(3, Reads.Visits(day!)));
        rig.Erp.Reports.Enqueue(ErpReport.Parse($"{{\"s\":\"done\",\"days\":1,\"cells\":46,\"skipped\":0,\"failed\":0,\"missed\":{refused},\"why\":\"none\"}}"));
        rig.Engine.Tick();
        Assert.Equal(count, rig.Last!.Done!.ManualCells);
        Assert.Equal(first + "실예약환자수 · 연령별 표", string.Join(" · ", rig.Last.Done.ManualNames));
        Assert.Equal(count, rig.Store.Lines.Last(l => l.Step == LogStep.Done).NotPut);
    }

    [Fact]
    public void AC_17016_3_zero_and_skipped_days_leave_nothing_to_put()
    {
        var skipped = new Rig();
        skipped.Erp.Reports.Enqueue(Reads.Report("done", cells: 0, days: 0, skipped: 1));
        skipped.Engine.Tick();
        Assert.Equal(0, skipped.Last!.Done!.ManualCells);
        Assert.Equal(0, skipped.Store.Lines.Last(l => l.Step == LogStep.Done).NotPut);
    }

    [Fact]
    public void AC_17013_6_job_id_and_profile_folder()
    {
        Assert.Matches(new Regex("^auto-2026-12-19-[a-z0-9]{8}$"), JobId.Make(Today, JobId.Random8));
        Assert.NotEqual(JobId.Random8(), JobId.Random8());
        Assert.Equal(@"C:\Users\a\AppData\Local\Seoseungkwan\ErpAuto\erp-browser\chrome", TrayPaths.ErpProfile(@"C:\Users\a\AppData\Local", "chrome"));
        Assert.Equal(@"C:\Users\a\AppData\Local\Seoseungkwan\ErpAuto", TrayPaths.DataDir(@"C:\Users\a\AppData\Local"));
    }

    [Fact]
    public void AC_17013_6_erp_status_is_last_report_then_target_tabs()
    {
        var rig = new Rig { OwnSchedule = false };
        rig.Engine.Tick();
        Assert.Equal(ErpLink.Unknown, rig.Last!.Erp);
        rig.Erp.Tab = true;
        rig.Engine.Handle(UiCommand.Of(UiCommandKind.OpenErpWindow));
        Assert.Equal(ErpLink.LoggedIn, rig.Last!.Erp);
        rig.Erp.Tab = false;
        rig.Engine.Handle(UiCommand.Of(UiCommandKind.OpenErpWindow));
        Assert.Equal(ErpLink.LoginNeeded, rig.Last!.Erp);
        Assert.Equal(rig.Clock.Now, rig.Last.ErpCheckedAt);
    }

    // ---- AC-17013.5: 받은 것 → 상태 표 ----

    [Theory]
    [InlineData("done", 0, "none", DayStatus.Done, null, false)]
    [InlineData("done", 1, "w2", DayStatus.Partial, AutoErrors.ErpSave, true)]
    [InlineData("failed", 1, "w1", DayStatus.Partial, AutoErrors.ErpSave, true)]
    [InlineData("blocked", 0, "todayOnly", DayStatus.Failed, AutoErrors.ErpTodayOnly, false)]
    [InlineData("blocked", 0, "readOnly", DayStatus.Failed, "E-AUTO-ERP-READ-ONLY", false)]
    [InlineData("blocked", 0, "dialog", DayStatus.Failed, "E-AUTO-ERP-DIALOG", true)]
    [InlineData("blocked", 0, "cellsMissing", DayStatus.Failed, "E-AUTO-ERP-CELLS", true)]
    [InlineData("blocked", 0, "noSaveBar", DayStatus.Failed, "E-AUTO-ERP-BUTTON", true)]
    [InlineData("blocked", 0, "noSaveButton", DayStatus.Failed, "E-AUTO-ERP-BUTTON", true)]
    [InlineData("blocked", 0, "dateChanged", DayStatus.Failed, "E-AUTO-ERP-DATE", true)]
    [InlineData("blocked", 0, "draft", DayStatus.Failed, "E-AUTO-ERP-DRAFT", true)]
    [InlineData("blocked", 0, "unexpected", DayStatus.Failed, AutoErrors.ErpBlocked, true)]
    [InlineData("stopped", 0, "none", DayStatus.Stopped, null, false)]
    [InlineData("login", 0, "none", DayStatus.Failed, AutoErrors.ErpLogin, true)]
    [InlineData("hospital", 0, "none", DayStatus.Failed, AutoErrors.ErpHospital, false)]
    [InlineData("elsewhere", 0, "none", DayStatus.Failed, AutoErrors.ErpPage, true)]
    public void AC_17013_5_AC_17013_11_received_report_maps_to_day_status(string s, int failed, string why, DayStatus status, string? code, bool retry)
    {
        var o = ReportMap.Of(Reads.Report(s, failed: failed, why: why));
        Assert.Equal(status, o.Status);
        Assert.Equal(code, o.Code);
        Assert.Equal(retry, o.Retry);
    }

    [Fact]
    public void AC_17013_5_confirmed_days_skipped_and_missing_report_is_stopped()
    {
        Assert.Equal(DayStatus.Skipped, ReportMap.Of(Reads.Report("done", cells: 0, days: 0, skipped: 1)).Status);
        var none = ReportMap.Of(null);
        Assert.Equal(DayStatus.Failed, none.Status);
        Assert.Equal(AutoErrors.ErpStopped, none.Code);
        Assert.True(none.Retry);
    }

    [Fact]
    public void AC_17013_5_login_report_fails_and_retries_fill_only_ten_minutes_later_three_tries()
    {
        var rig = new Rig();
        rig.Erp.Reports.Enqueue(Reads.Report("login"));
        rig.Engine.Tick();
        var day = rig.Day(Today)!;
        Assert.Equal(DayStatus.Failed, day.S);
        Assert.Equal(AutoErrors.ErpLogin, day.Code);
        Assert.Equal(ErpLink.LoginNeeded, rig.Last!.Erp);
        Assert.Equal(rig.Clock.Now.AddMinutes(10), rig.Engine.RetryAt[Today]);
        Assert.Equal(TrayPhase.Failed, rig.Last.Phase);
        Assert.False(rig.Last.Fail!.Final);
        Assert.Equal(2, rig.Last.Fail.Left);

        // 1분 뒤: 다시 할 때가 아니라 돌지 않는다
        rig.Later(TimeSpan.FromMinutes(1));
        rig.Engine.Tick();
        Assert.Single(rig.Erp.Opens);

        // 10분 뒤: 채우기만 다시(받기 안 함)
        rig.Later(TimeSpan.FromMinutes(9));
        rig.Erp.Reports.Enqueue(Reads.Report("login"));
        rig.Engine.Tick();
        Assert.Equal(2, rig.Erp.Opens.Count);
        Assert.Equal(1, rig.Agent.Exports);
        Assert.Equal(2, rig.Day(Today)!.Tries);
        Assert.Equal(RunHow.Retry, rig.Day(Today)!.How);

        rig.Later(TimeSpan.FromMinutes(10));
        rig.Erp.Reports.Enqueue(Reads.Report("login"));
        rig.Engine.Tick();
        Assert.Equal(3, rig.Day(Today)!.Tries);
        Assert.False(rig.Engine.RetryAt.ContainsKey(Today));
        Assert.True(rig.Last!.Fail!.Final);

        // 셋째 뒤로는 그날 다시 돌지 않는다
        rig.Later(TimeSpan.FromMinutes(10));
        rig.Engine.Tick();
        Assert.Equal(3, rig.Erp.Opens.Count);
    }

    [Fact]
    public void AC_17013_5_readOnly_blocked_day_is_not_retried_nor_filled_as_a_missed_day()
    {
        var rig = new Rig();
        rig.Store.Settings.Auto.Missed = true;
        rig.Store.State.AutoOnSince = Today;
        rig.Erp.Reports.Enqueue(Reads.Report("blocked", why: "readOnly"));
        rig.Engine.Tick();
        Assert.Equal("E-AUTO-ERP-READ-ONLY", rig.Day(Today)!.Code);
        Assert.False(rig.Engine.RetryAt.ContainsKey(Today));

        rig.Later(TimeSpan.FromMinutes(10));
        rig.Engine.Tick();
        Assert.Equal(1, rig.Agent.Exports);

        // 다음 채울 날(12/20은 일요일이라 쉼, 12/21 월): 놓친 날로도 다시 채우지 않는다(새 날만)
        rig.Later(TimeSpan.FromDays(2));
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Tick();
        Assert.Equal(new[] { Today, "2026-12-21" }, rig.Agent.Calls.Where(c => c.cmd == AgentCommand.Export).Select(c => c.date).ToArray());
    }

    [Fact]
    public void AC_17013_5_zero_day_and_no_values()
    {
        var zero = new Rig();
        zero.Agent.Answer = (cmd, date) => Reads.Export(Reads.File(1, Reads.Income(date!, 0, 0)), Reads.File(3, Reads.Visits(date!, 0)));
        zero.Engine.Tick();
        Assert.Equal(DayStatus.Zero, zero.Day(Today)!.S);
        Assert.Empty(zero.Erp.Opens);

        var none = new Rig();
        none.Agent.Answer = (cmd, date) => Reads.Export();
        none.Engine.Tick();
        Assert.Equal(AutoErrors.NoValues, none.Day(Today)!.Code);
        Assert.True(none.Engine.RetryAt.ContainsKey(Today));
    }

    [Fact]
    public void AC_17013_5_agent_failure_is_retried_from_export()
    {
        var rig = new Rig();
        rig.Agent.Answer = (cmd, date) => new AgentReply { Ok = false, Code = AutoErrors.UisLogin };
        rig.Engine.Tick();
        Assert.Equal(AutoErrors.UisLogin, rig.Day(Today)!.Code);
        Assert.Empty(rig.Erp.Opens);
        rig.Later(TimeSpan.FromMinutes(10));
        rig.Engine.Tick();
        Assert.Equal(2, rig.Agent.Exports);
    }

    // ---- AC-17013.8: 10분 안에 report: 없음 ----

    [Fact]
    public void AC_17013_8_no_report_within_ten_minutes_drops_the_script_and_retries()
    {
        var rig = new Rig();
        rig.Engine.Tick();
        Assert.Equal(TimeSpan.FromMinutes(10), rig.Erp.LastWait);
        Assert.Equal(1, rig.Erp.Drops);
        Assert.Equal(new[] { "open", "minimize", "wait", "drop" }, rig.Erp.Order);
        Assert.Equal(AutoErrors.ErpStopped, rig.Day(Today)!.Code);
        Assert.Equal(rig.Clock.Now.AddMinutes(10), rig.Engine.RetryAt[Today]);
    }

    // ---- AC-17015.2: codes.json ----

    [Fact]
    public void AC_17015_2_codes_json_keeps_each_day_and_groups_the_last_30_days()
    {
        var json = CodesFile.Put(null, "2026-11-10", new[] { new DayCode("OLD1", "옛것", 1, 999999) }, Today);
        json = CodesFile.Put(json, "2026-12-18", new[] { new DayCode("MM001", "도수", 2, 100000), new DayCode("PT1", "물리", 1, 5000) }, Today);
        json = CodesFile.Put(json, Today, new[] { new DayCode("MM001", "도수", 1.5, 50000) }, Today);
        var rows = CodesFile.Group(json, Today, out var at);
        Assert.Equal(Today, at);
        Assert.Equal(new[] { "MM001", "PT1" }, rows.Select(r => r.Code).ToArray());
        Assert.Equal(3.5, rows[0].Qty);
        using var doc = JsonDocument.Parse(json);
        Assert.Equal(1, doc.RootElement.GetProperty("v").GetInt32());
        Assert.False(doc.RootElement.GetProperty("days").TryGetProperty("2026-11-10", out _));
        Assert.True(doc.RootElement.GetProperty("rows").GetArrayLength() == 2);
    }

    [Fact]
    public void AC_17015_2_each_run_puts_that_day_codes_and_shows_them()
    {
        var rig = new Rig();
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Tick();
        Assert.True(rig.Store.Texts.ContainsKey(CodesFile.FileName));
        Assert.Equal("MM001", Assert.Single(rig.Last!.Codes).Code);
        Assert.Equal(Today, rig.Last.CodesAt);
    }

    [Fact]
    public void AC_17015_2_refresh_codes_asks_the_agent_for_yesterday()
    {
        var rig = new Rig { OwnSchedule = false };
        rig.Agent.Answer = (cmd, date) => cmd == AgentCommand.Codes
            ? new AgentReply { Ok = true, Rows = new[] { new CodeRow { Code = "INJ9", Name = "주사", Qty = 3 } } }
            : new AgentReply { Ok = false, Code = AutoErrors.Agent };
        rig.Engine.Handle(UiCommand.Of(UiCommandKind.RefreshCodes));
        Assert.Contains(rig.Agent.Calls, c => c.cmd == AgentCommand.Codes);
        Assert.Contains(rig.Last!.Codes, r => r.Code == "INJ9");
        Assert.Equal("2026-12-18", rig.Last.CodesAt);
    }

    // ---- AC-17020.2: 예약환자통계 화면 다름 ----

    [Fact]
    public void AC_17020_2_reports_5_and_6_with_screen_code_are_missing_not_a_failure()
    {
        var rig = new Rig();
        rig.Agent.Answer = (cmd, date) => Reads.Export(
            Reads.File(1, Reads.Income(date!)), Reads.File(2, Reads.Rx(date!)), Reads.File(3, Reads.Visits(date!)),
            Reads.File(5, null, AutoErrors.UisScreen), Reads.File(6, null, AutoErrors.UisScreen));
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Tick();
        Assert.Equal(DayStatus.Done, rig.Day(Today)!.S);
        Assert.Contains(rig.Store.Lines, l => l.Report == 5 && l.Status == AutoErrors.UisScreen);
        Assert.Contains(rig.Store.Lines, l => l.Report == 6 && l.Status == AutoErrors.UisScreen);
    }

    [Fact]
    public void AC_17020_2_other_file_codes_fail_the_day()
    {
        var rig = new Rig();
        rig.Agent.Answer = (cmd, date) => Reads.Export(Reads.File(1, Reads.Income(date!)), Reads.File(2, null, AutoErrors.UisSave));
        rig.Engine.Tick();
        Assert.Equal(AutoErrors.UisSave, rig.Day(Today)!.Code);
        Assert.Empty(rig.Erp.Opens);
    }

    // ---- 시간표 · 쉬기 · 놓친 날 · 기록 (TASK-1 규칙으로 돌림) ----

    [Fact]
    public void AC_17008_1_waits_until_two_minutes_idle_and_does_not_start_when_locked()
    {
        var rig = new Rig();
        rig.Idle.LastInput = rig.Clock.Now.AddSeconds(-30);
        rig.Engine.Tick();
        Assert.Equal(0, rig.Agent.Exports);
        Assert.Equal(TrayPhase.Waiting, rig.Last!.Phase);

        rig.Idle.LastInput = rig.Clock.Now.AddMinutes(-10);
        rig.Idle.Locked = true;
        rig.Engine.Tick();
        Assert.Equal(0, rig.Agent.Exports);

        rig.Idle.Locked = false;
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Tick();
        Assert.Equal(1, rig.Agent.Exports);
    }

    [Fact]
    public void AC_17008_4_waiting_past_the_day_gives_up_as_not_idle_or_locked()
    {
        var rig = new Rig(new DateTimeOffset(2026, 12, 19, 23, 58, 0, TimeSpan.FromHours(9)));
        rig.Idle.LastInput = rig.Clock.Now;
        rig.Idle.Locked = true;
        rig.Engine.Tick();
        rig.Clock.Now = rig.Clock.Now.AddMinutes(3);
        rig.Idle.LastInput = rig.Clock.Now;
        rig.Engine.Tick();
        Assert.Equal(AutoErrors.Locked, rig.Day(Today)!.Code);
        Assert.Equal(0, rig.Agent.Exports);
    }

    [Fact]
    public void AC_17009_3_missed_days_are_filled_oldest_first()
    {
        var rig = new Rig();
        rig.Store.Settings.Auto.Missed = true;
        rig.Store.State.AutoOnSince = "2026-12-17";
        for (var i = 0; i < 3; i++) rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Tick();
        Assert.Equal(new[] { "2026-12-17", "2026-12-18", Today }, rig.Agent.Calls.Select(c => c.date).ToArray());
        Assert.Equal(RunHow.Missed, rig.Day("2026-12-17")!.How);
        Assert.Equal(RunHow.Auto, rig.Day(Today)!.How);
    }

    [Fact]
    public void AC_17017_3_log_lines_hold_only_date_result_and_counts()
    {
        var rig = new Rig();
        rig.Erp.Reports.Enqueue(Reads.Report("done", cells: 46));
        rig.Engine.Tick();
        Assert.NotEmpty(rig.Store.Lines);
        var text = string.Join("\n", rig.Store.Lines.Select(l => l.Format()));
        Assert.DoesNotContain("7340917", text);
        Assert.DoesNotContain("도수", text);
        Assert.DoesNotContain("MM001", text);
        Assert.Contains(rig.Store.Lines, l => l.Step == LogStep.Done && l.Day == Today && l.Status == "done" && l.Cells == 46);
    }

    [Fact]
    public void AC_17002_6_fill_now_runs_by_person_and_opens_the_turn_on_gate()
    {
        var rig = new Rig();
        rig.Store.Settings.Auto.On = false;
        rig.Store.State.FirstNowDone = false;
        rig.Idle.LastInput = rig.Clock.Now;
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Handle(UiCommand.Of(UiCommandKind.FillNow));
        Assert.Equal(RunHow.Now, rig.Day(Today)!.How);
        Assert.True(rig.Store.State.FirstNowDone);
        Assert.True(rig.Last!.CanTurnOn);
        rig.Engine.Handle(UiCommand.Of(UiCommandKind.TurnOn));
        Assert.True(rig.Store.Settings.Auto.On);
        Assert.Equal(Today, rig.Store.State.AutoOnSince);
    }
    [Fact]
    public void AC_17002_4_export_settings_writes_the_chosen_file_from_the_command()
    {
        var rig = new Rig { OwnSchedule = false };
        var file = Path.Combine(Path.GetTempPath(), "erp-auto-t7-" + Guid.NewGuid().ToString("N") + ".json");
        try
        {
            var chosen = ErpAutoSettings.Defaults();
            chosen.Auto.Hour = 21;
            rig.Engine.Handle(new UiCommand { Kind = UiCommandKind.ExportSettings, File = file, Settings = chosen });
            var bytes = File.ReadAllBytes(file);
            Assert.NotEqual(0xEF, bytes[0]);
            using var doc = JsonDocument.Parse(bytes);
            Assert.Equal(1, doc.RootElement.GetProperty("v").GetInt32());
            Assert.Equal(21, doc.RootElement.GetProperty("auto").GetProperty("hour").GetInt32());
            Assert.False(doc.RootElement.TryGetProperty("scheduleOwner", out _));
        }
        finally
        {
            File.Delete(file);
        }
    }
    // ---- AC-17016.2 · AC-17011.8: [멈추기]는 엑셀 받기 중이면 일꾼을 지금 멈춘다 ----

    [Fact]
    public void AC_17016_2_stop_during_excel_stage_cancels_the_agent_now_and_marks_the_day_stopped()
    {
        var rig = new Rig();
        rig.Agent.Steps = new List<AgentReply> { FakeAgent.Step(1), FakeAgent.Step(2), FakeAgent.Step(3) };
        rig.Agent.Before = i => { if (i == 1) rig.Engine.AskStop(); };
        rig.Engine.Tick();
        Assert.Equal(1, rig.Agent.Cancels);
        Assert.Empty(rig.Erp.Opens);
        var day = rig.Day(Today)!;
        Assert.Equal(DayStatus.Stopped, day.S);
        Assert.Null(day.Code);
        Assert.False(rig.Engine.RetryAt.ContainsKey(Today));

        // 10분 뒤에도 다시 하지 않는다
        rig.Agent.Before = null;
        rig.Later(TimeSpan.FromMinutes(10));
        rig.Engine.Tick();
        Assert.Equal(1, rig.Agent.Exports);
    }

    [Fact]
    public void AC_17016_2_stop_during_erp_stage_does_not_cancel_and_stops_the_remaining_days()
    {
        var rig = new Rig();
        rig.Store.Settings.Auto.Missed = true;
        rig.Store.State.AutoOnSince = "2026-12-18";
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        var first = true;
        rig.Agent.Answer = (cmd, date) => Reads.Day(date!);
        rig.Engine.Changed += st =>
        {
            if (first && st.Run?.Step == RunStep.Fill) { first = false; rig.Engine.AskStop(); }
        };
        rig.Engine.Tick();
        Assert.Equal(0, rig.Agent.Cancels);
        Assert.Equal(DayStatus.Done, rig.Day("2026-12-18")!.S);
        Assert.Null(rig.Day(Today));
        Assert.Equal(1, rig.Agent.Exports);
    }

    [Fact]
    public void AC_17016_2_cancel_on_the_pipe_and_close_the_pipe_when_the_write_fails()
    {
        var reply = AgentMessages.Progress(1, 1, 6, 1, 0) + "\n";
        var stream = new Duplex(reply);
        AgentClient? client = null;
        client = new AgentClient(() => new AgentPipe(stream, AgentExe, PeerRule.Administrators), () => { }, Install, TimeSpan.FromSeconds(5));
        var got = client.Call(AgentCommand.Export, Today, _ => client.Cancel());
        Assert.False(got.Ok);
        var written = System.Text.Encoding.UTF8.GetString(stream.Written.ToArray());
        Assert.Contains("\"cmd\":\"export\"", written);
        Assert.Contains("\"cmd\":\"cancel\"", written);

        var broken = new Broken(AgentMessages.Progress(1, 1, 6, 1, 0) + "\n");
        var client2 = new AgentClient(() => new AgentPipe(broken, AgentExe, PeerRule.Administrators), () => { }, Install, TimeSpan.FromSeconds(5));
        client2.Call(AgentCommand.Export, Today, _ => client2.Cancel());
        Assert.True(broken.Disposed);
    }

    private sealed class Broken : Stream
    {
        private readonly MemoryStream input;
        private int writes;
        public bool Disposed;
        public Broken(string replies) => input = new MemoryStream(System.Text.Encoding.UTF8.GetBytes(replies));
        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => true;
        public override long Length => 0;
        public override long Position { get => 0; set { } }
        public override void Flush() { }
        public override int Read(byte[] buffer, int offset, int count) => input.Read(buffer, offset, count);
        public override long Seek(long offset, SeekOrigin origin) => 0;
        public override void SetLength(long value) { }
        public override void Write(byte[] buffer, int offset, int count)
        {
            if (++writes > 1) throw new IOException("끊김");
        }
        protected override void Dispose(bool disposing)
        {
            Disposed = true;
            base.Dispose(disposing);
        }
    }

    // ---- AC-17008.3: 저절로 회차의 엑셀 받기 중 사람 입력 → 보고서 하나 끝에서 멈추고 2분 쉬면 처음부터 다시 ----

    [Fact]
    public void AC_17008_3_person_input_cancels_at_the_next_report_boundary_and_reruns_after_two_idle_minutes()
    {
        var rig = new Rig();
        rig.Agent.Steps = new List<AgentReply> { FakeAgent.Step(1), FakeAgent.Step(1), FakeAgent.Step(2), FakeAgent.Step(3) };
        rig.Agent.Before = i =>
        {
            if (i == 1)
            {
                rig.Clock.Now = rig.Clock.Now.AddSeconds(20);
                rig.Idle.LastInput = rig.Clock.Now;
            }
        };
        rig.Engine.Tick();
        Assert.Equal(1, rig.Agent.Cancels);
        // 입력은 둘째 progress(보고서 1 안)에서 보았고, cancel은 다음 보고서 끝(셋째 progress, done 2)에서
        Assert.Equal(3, rig.Agent.Sent);
        Assert.Null(rig.Day(Today));
        Assert.Empty(rig.Erp.Opens);
        Assert.Equal(TrayPhase.Waiting, rig.Last!.Phase);

        // 아직 2분 안 쉼: 다시 시작하지 않는다
        rig.Agent.Before = null;
        rig.Clock.Now = rig.Clock.Now.AddMinutes(1);
        rig.Engine.Tick();
        Assert.Equal(1, rig.Agent.Exports);

        // 2분 넘게 쉼: 그날 받기를 처음부터 다시
        rig.Later(TimeSpan.FromMinutes(3));
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Tick();
        Assert.Equal(2, rig.Agent.Exports);
        Assert.Equal(DayStatus.Done, rig.Day(Today)!.S);
        Assert.Equal(1, rig.Day(Today)!.Tries);
    }

    [Fact]
    public void AC_17008_3_agent_input_within_one_second_and_person_runs_do_not_pause()
    {
        var rig = new Rig();
        var inputAt = rig.Clock.Now.AddSeconds(20);
        rig.Agent.Steps = new List<AgentReply> { FakeAgent.Step(1), FakeAgent.Step(2, inputAt.ToUnixTimeMilliseconds()), FakeAgent.Step(3, inputAt.ToUnixTimeMilliseconds()) };
        rig.Agent.Before = i => { if (i == 1) rig.Idle.LastInput = inputAt.AddMilliseconds(500); };
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Tick();
        Assert.Equal(0, rig.Agent.Cancels);
        Assert.Equal(DayStatus.Done, rig.Day(Today)!.S);

        var person = new Rig();
        person.Agent.Steps = new List<AgentReply> { FakeAgent.Step(1), FakeAgent.Step(2), FakeAgent.Step(3) };
        person.Agent.Before = i => { if (i == 1) person.Idle.LastInput = person.Clock.Now.AddSeconds(10); };
        person.Erp.Reports.Enqueue(Reads.Report("done"));
        person.Engine.Handle(UiCommand.Of(UiCommandKind.FillNow));
        Assert.Equal(0, person.Agent.Cancels);
        Assert.Equal(DayStatus.Done, person.Day(Today)!.S);
    }

    // ---- 명세 고침 7 ----

    [Fact]
    public void AC_17013_4_fill_now_overwrites_confirmed_days_while_auto_and_range_skip_them()
    {
        var rig = new Rig();
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Handle(UiCommand.Of(UiCommandKind.FillNow));
        Assert.False(rig.Erp.Opens[0].options.SkipConfirmed);
        rig.Engine.Handle(new UiCommand { Kind = UiCommandKind.FillRange, Day = "2026-12-17", End = "2026-12-17" });
        Assert.True(rig.Erp.Opens[1].options.SkipConfirmed);
    }

    [Fact]
    public void AC_17002_6_a_range_day_done_also_opens_the_turn_on_gate()
    {
        var rig = new Rig();
        rig.Store.Settings.Auto.On = false;
        rig.Store.State.FirstNowDone = false;
        rig.Erp.Reports.Enqueue(Reads.Report("done"));
        rig.Engine.Handle(new UiCommand { Kind = UiCommandKind.FillRange, Day = "2026-12-18", End = "2026-12-18" });
        Assert.Equal(RunHow.Range, rig.Day("2026-12-18")!.How);
        Assert.True(rig.Store.State.FirstNowDone);
        Assert.True(rig.Last!.CanTurnOn);
    }
}
