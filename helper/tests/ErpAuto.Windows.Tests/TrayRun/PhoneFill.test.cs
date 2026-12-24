using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Run;
using ErpAuto.Tray.Run.Door;
using ErpAuto.Windows.Tests.Door;
using Precheck.Core.Erp;
using Precheck.Core.Phone;
using Precheck.Windows.Tests.Serve;
using Xunit;

namespace ErpAuto.Windows.Tests.TrayRun;

// spec phone-erp-uis TASK-2의 승인 · 채우기 · 기록(REQ-20005 · 20006). ERP 창은 가짜다(진짜 크롬 · 진짜 ERP를 열지 않음)
[Collection(DoorCollection.Name)]
public class PhoneFillTests
{
    private const string Day1 = "2026-12-16", Day2 = "2026-12-17", Day3 = "2026-12-18";

    private static JsonElement End(DoorClient phone)
    {
        JsonElement fill = default;
        Assert.True(Wait.For(() => (fill = PhoneRig.State(phone).GetProperty("fill")).GetProperty("state").GetString() == "end"));
        return fill.GetProperty("end");
    }

    private static JsonElement? SheetOf(DoorClient phone)
    {
        var sheet = PhoneRig.State(phone).GetProperty("sheet");
        return sheet.ValueKind == JsonValueKind.Null ? null : sheet;
    }

    /// <summary>erp-fill이 날마다 살펴보고 채우고 저장하는 걸음</summary>
    private static void Walk(FakeErp erp, params string[] days)
    {
        for (var i = 0; i < days.Length; i++) erp.Say(i + 1, days.Length, days[i], "scan");
        for (var i = 0; i < days.Length; i++)
        {
            erp.Say(i + 1, days.Length, days[i], "fill");
            erp.Say(i + 1, days.Length, days[i], "save");
        }
    }

    /// <summary>승인을 보내고, 시작했다는 답을 받은 뒤에 ERP 창이 움직인다(같은 연결을 두 스레드가 읽지 않게). 다 끝날 때까지 기다린다</summary>
    private static JsonElement Fill(PhoneRig rig, DoorClient seat, FakePhone phone, string job, Func<ErpReport?> erp)
    {
        using var told = new ManualResetEventSlim(false);
        rig.Run.Erp.Waiting = () =>
        {
            told.Wait(10_000);
            return erp();
        };
        Assert.True(seat.Data("uis.phone.fill", phone.Approve(job, rig.Run.Clock.Now)).GetProperty("started").GetBoolean());
        told.Set();
        rig.Settle();
        return End(seat);
    }

    [Fact(DisplayName = "AC-20005.5 쥐고 있는 쪽지 · 맞는 짝 · 맞는 서명 · 10분 안일 때만 채우고, 승인 하나는 한 번만 쓰인다")]
    public void Approvals()
    {
        using var rig = new PhoneRig();
        using var seat = rig.Seat();
        using var phone = rig.Pair(seat);
        using var stranger = new FakePhone();
        var (_, job) = rig.Sheet(seat, Day1, Day1);
        var now = rig.Run.Clock.Now;
        string? Code(JsonObject args) => seat.Code("uis.phone.fill", args);

        // 웹 화면이 준 글: 쥔 쪽지가 아니면 서명이 맞아도 채우지 않는다
        Assert.Equal("E-PHONE-ERP-CHANGED", Code(phone.Approve(job.Replace("7340917", "9340917"), now)));
        var swapped = phone.Approve(job.Replace("7340917", "9340917"), now);
        swapped["h"] = PhoneRig.Hash(job);
        Assert.Equal(PhoneErrors.Sign, Code(swapped));
        Assert.Equal(PhoneErrors.NotPaired, Code(stranger.Approve(job, now)));
        Assert.Equal(PhoneErrors.Sign, Code(stranger.Approve(job, now, link: phone.Link)));
        Assert.Equal(PhoneErrors.Sign, Code(phone.Approve(job, now, institution: DoorRig.Other.Substring(0, 20))));
        Assert.Equal(PhoneErrors.Sign, Code(phone.Approve(job, now.AddMinutes(-11))));
        Assert.Equal(PhoneErrors.Sign, Code(phone.Approve(job, now.AddMinutes(11))));
        Assert.Empty(rig.Run.Erp.Opens);
        Assert.NotNull(SheetOf(seat));

        rig.Run.Erp.Reports.Enqueue(Reads.Report("done"));
        var args = phone.Approve(job, now);
        Assert.True(seat.Data("uis.phone.fill", args).GetProperty("started").GetBoolean());
        End(seat);
        Assert.Equal(PhoneErrors.Sign, Code((JsonObject)JsonNode.Parse(args.ToJsonString())!));
        Assert.Equal(PhoneErrors.Sign, Code(phone.Approve(job, now.AddSeconds(-1))));
        Assert.Single(rig.Run.Erp.Opens);
    }

    [Fact(DisplayName = "AC-20005.5 다른 일이 도는 중이면 E-AUTO-BUSY이고 그 승인은 쓰지 않은 것으로 남는다")]
    public void BusyKeepsApproval()
    {
        using var rig = new PhoneRig();
        using var seat = rig.Seat();
        using var person = rig.Door.Paired();
        using var phone = rig.Pair(seat);
        var (_, job) = rig.Sheet(seat, Day1, Day1);
        using var seen = new ManualResetEventSlim(false);
        using var go = new ManualResetEventSlim(false);
        rig.Run.Agent.Before = _ => { seen.Set(); go.Wait(10_000); };
        rig.Run.Erp.Reports.Enqueue(Reads.Report("done"));
        person.Data("uis.erp.fill", new JsonObject { ["from"] = Day2, ["to"] = Day2 });
        Assert.True(seen.Wait(10_000));
        var args = phone.Approve(job, rig.Run.Clock.Now).ToJsonString();
        Assert.Equal(AutoErrors.Busy, seat.Code("uis.phone.fill", JsonNode.Parse(args)));
        go.Set();
        rig.Settle();
        rig.Run.Erp.Reports.Enqueue(Reads.Report("done"));
        Assert.Null(seat.Code("uis.phone.fill", JsonNode.Parse(args)));
        End(seat);
        rig.Settle();
        Assert.Equal(2, rig.Run.Erp.Opens.Count);

        // 폰이 다른 받기를 기다리는 중이어도 같다
        rig.Touch();
        PhoneRig.Nums(seat, Day3, Day3);
        Assert.Equal(AutoErrors.Busy, seat.Code("uis.phone.fill", phone.Approve(job, rig.Run.Clock.Now.AddSeconds(1))));
    }

    [Fact(DisplayName = "AC-20006.1 엑셀을 다시 받지 않고 본 그 숫자를 여러 날 한 번에 채우고 저장한다. 확정한 날은 건너뛴다")]
    public void FillsWhatWasSeen()
    {
        using var rig = new PhoneRig();
        using var seat = rig.Seat();
        using var person = rig.Door.Paired();
        using var phone = rig.Pair(seat);
        var (id, job) = rig.Sheet(seat, Day1, Day2);
        var exports = rig.Run.Agent.Exports;
        var seen = new List<string>();
        void Look()
        {
            var run = PhoneRig.State(seat).GetProperty("fill").GetProperty("run");
            seen.Add(run.GetProperty("i").GetInt32() + "/" + run.GetProperty("of").GetInt32() + " " + run.GetProperty("step").GetString());
            var state = person.State();
            Assert.Equal("erp", state.GetProperty("busy").GetString());
            var erp = state.GetProperty("erp").GetProperty("run");
            Assert.Equal((Day1, Day2), (erp.GetProperty("from").GetString(), erp.GetProperty("to").GetString()));
            Assert.InRange(erp.GetProperty("step").GetInt32(), 3, 5);
        }
        var end = Fill(rig, seat, phone, job, () =>
        {
            Look();
            rig.Run.Erp.Say(1, 2, Day1, "scan");
            rig.Run.Erp.Say(2, 2, Day2, "scan");
            Look();
            rig.Run.Erp.Say(1, 2, Day1, "fill");
            rig.Run.Erp.Say(1, 2, Day1, "save");
            Look();
            rig.Run.Erp.Say(2, 2, Day2, "fill");
            Look();
            rig.Run.Erp.Say(2, 2, Day2, "save");
            return Reads.Report("done", cells: 90, days: 2);
        });
        Assert.Equal(new[] { "0/0 open", "2/2 scan", "1/2 save", "2/2 fill" }, seen);
        var (text, options) = Assert.Single(rig.Run.Erp.Opens);
        Assert.Equal(job, text);
        Assert.True(options.Auto && options.SkipConfirmed && options.Steps);
        Assert.Equal(new[] { "open", "minimize", "wait" }, rig.Run.Erp.Order);
        Assert.Equal(exports, rig.Run.Agent.Exports);
        Assert.Equal((id, 2, 90), (end.GetProperty("id").GetString(), end.GetProperty("days").GetInt32(), end.GetProperty("report").GetProperty("cells").GetInt32()));
        // 채운 숫자는 다시 띄우지 않는다(AC-20004.5)
        Assert.Null(SheetOf(seat));
        Assert.False(rig.Run.Awake.Held);
        Assert.Equal(JsonValueKind.Null, person.State().GetProperty("busy").ValueKind);
    }

    [Fact(DisplayName = "AC-20006.3 ERP 로그인이 풀렸으면 아무 칸도 바꾸지 않고 ERP 창을 앞으로 부르며, 받아 둔 숫자로 다시 채울 수 있다")]
    public void ErpLogin()
    {
        using var rig = new PhoneRig();
        using var seat = rig.Seat();
        using var phone = rig.Pair(seat);
        var (id, job) = rig.Sheet(seat, Day1, Day1);
        var exports = rig.Run.Agent.Exports;
        rig.Run.Erp.Reports.Enqueue(Reads.Report("login", cells: 0, days: 0));
        seat.Data("uis.phone.fill", phone.Approve(job, rig.Run.Clock.Now));
        Assert.Equal("login", End(seat).GetProperty("report").GetProperty("s").GetString());
        rig.Settle();
        Assert.Equal(1, rig.Run.Erp.Fronts);
        Assert.Equal(id, SheetOf(seat)!.Value.GetProperty("id").GetString());
        Assert.Equal(AutoErrors.ErpLogin, rig.Run.Store.Lines.Last().Status);
        Assert.Equal(ErpLink.LoginNeeded, rig.Run.Last!.Erp);

        rig.Run.Erp.Reports.Enqueue(Reads.Report("done"));
        seat.Data("uis.phone.fill", phone.Approve(job, rig.Run.Clock.Now.AddSeconds(1)));
        rig.Settle();
        Assert.Equal("done", End(seat).GetProperty("report").GetProperty("s").GetString());
        Assert.Equal(exports, rig.Run.Agent.Exports);
        Assert.Null(SheetOf(seat));
    }

    [Fact(DisplayName = "AC-20006.3 ERP 창을 열지 못하면 그 번호를 주고, 받아 둔 숫자는 그대로 남는다")]
    public void CannotOpen()
    {
        using var rig = new PhoneRig();
        using var seat = rig.Seat();
        using var phone = rig.Pair(seat);
        var (id, job) = rig.Sheet(seat, Day1, Day1);
        rig.Run.Erp.OpenError = ErpErrors.Open;
        Assert.Equal(ErpErrors.Open, seat.Code("uis.phone.fill", phone.Approve(job, rig.Run.Clock.Now)));
        rig.Settle();
        var state = PhoneRig.State(seat);
        Assert.Equal("none", state.GetProperty("fill").GetProperty("state").GetString());
        Assert.Equal(id, state.GetProperty("sheet").GetProperty("id").GetString());
        Assert.Equal(AutoErrors.ErpStopped, rig.Run.Store.Lines.Single().Status);
        Assert.False(rig.Run.Engine.Busy);
    }

    [Fact(DisplayName = "AC-20006.4 멈추기는 화면에 보이던 그 채우기만, 지금 날의 저장까지 하고 멈춘다. 도우미 창의 [멈추기]도 같다")]
    public void Stops()
    {
        foreach (var byPhone in new[] { true, false })
        {
            using var rig = new PhoneRig();
            using var seat = rig.Seat();
            using var phone = rig.Pair(seat);
            var (id, job) = rig.Sheet(seat, Day1, Day3);
            var end = Fill(rig, seat, phone, job, () =>
            {
                rig.Run.Erp.Say(1, 3, Day1, "fill");
                seat.Data("uis.phone.stop", PhoneRig.Id("다른 것"));
                Thread.Sleep(50);
                Assert.Equal(0, rig.Run.Erp.Halts);
                if (byPhone) seat.Data("uis.phone.stop", PhoneRig.Id(id));
                else rig.Door.Queue.Handle(UiCommand.Of(UiCommandKind.Stop));
                Assert.True(Wait.For(() => rig.Run.Erp.Halts == 1));
                // 화면이 바뀌는 사이에 한 부탁은 사라질 수 있다: 다음 걸음에서 한 번 더
                rig.Run.Erp.Say(1, 3, Day1, "save");
                Assert.True(Wait.For(() => rig.Run.Erp.Halts == 2));
                return Reads.Report("stopped", cells: 45, days: 1);
            });
            Assert.Equal("stopped", end.GetProperty("report").GetProperty("s").GetString());
            var line = Assert.Single(rig.Run.Store.Lines);
            Assert.Equal((Day1, "done", 1, 3), (line.Day, line.Status, line.RangeK, line.RangeN));
            Assert.Equal(new[] { Day2, Day3 }, rig.Run.Last!.Range!.NotRun);
            // 이미 끝난 것에는 아무 일도 없다
            seat.Data("uis.phone.stop", PhoneRig.Id(id));
            Thread.Sleep(50);
            Assert.Equal(2, rig.Run.Erp.Halts);
        }
    }

    [Fact(DisplayName = "AC-20006.4 멈추기가 ERP 화면에 늦게 닿아도 그 채우기 안에서 끝난다(다음 채우기를 멈추지 않는다)")]
    public void LateHaltStaysInside()
    {
        using var rig = new PhoneRig();
        using var seat = rig.Seat();
        using var phone = rig.Pair(seat);
        var (id, job) = rig.Sheet(seat, Day1, Day1);
        using var halting = new ManualResetEventSlim(false);
        using var go = new ManualResetEventSlim(false);
        using var told = new ManualResetEventSlim(false);
        rig.Run.Erp.Halting = () => { halting.Set(); go.Wait(10_000); };
        rig.Run.Erp.Waiting = () =>
        {
            told.Wait(10_000);
            seat.Data("uis.phone.stop", PhoneRig.Id(id));
            Assert.True(halting.Wait(10_000));
            return Reads.Report("stopped", cells: 0, days: 0);
        };
        seat.Data("uis.phone.fill", phone.Approve(job, rig.Run.Clock.Now));
        told.Set();
        Assert.True(halting.Wait(10_000));
        Assert.False(rig.Door.Queue.Flush(TimeSpan.FromMilliseconds(300)));
        go.Set();
        rig.Settle();
        Assert.Equal(1, rig.Run.Erp.Halts);
    }

    [Fact(DisplayName = "AC-20004.8 채우기가 끝나면 그 숫자는 도우미가 다시 쥐지 않는다(결과만 남는다)")]
    public void DropsNumbers()
    {
        string job;
        using (var rig = new PhoneRig())
        {
            using var seat = rig.Seat();
            (_, job) = rig.Sheet(seat, Day1, Day1);
        }
        var run = new Rig();
        run.Store.Settings.CodesJson = PhoneRig.Codes;
        var pull = new PhonePull(Day1, Day1);
        Assert.Equal(PhonePullEnd.Done, run.Engine.RunPhonePull(pull));
        run.Erp.Reports.Enqueue(Reads.Report("done"));
        var fill = new PhoneFill(job, pull.Got.ToList(), pull.Codes, () => run.Clock.Now);
        run.Engine.RunPhoneFill(fill, () => { });
        Assert.Equal("done", run.Store.Lines.Last().Status);
        Assert.False(fill.Run.IsLive);
        Assert.Equal((0, ""), (fill.Days.Count, fill.Job));
    }

    [Fact(DisplayName = "AC-20006.5 여러 날에서 ERP가 받지 않은 칸은 어느 날인지 모르므로 칸 수를 적지 않고, 더 남았다고 알린다")]
    public void UnknownMissedCells()
    {
        using var rig = new PhoneRig();
        using var seat = rig.Seat();
        using var person = rig.Door.Paired();
        using var phone = rig.Pair(seat);
        var (_, job) = rig.Sheet(seat, Day1, Day2);
        Fill(rig, seat, phone, job, () =>
        {
            Walk(rig.Run.Erp, Day1, Day2);
            return ErpReport.Parse("{\"s\":\"done\",\"days\":2,\"cells\":86,\"skipped\":0,\"failed\":0,\"missed\":4,\"why\":\"none\"}");
        });
        var runs = person.State().GetProperty("erp").GetProperty("runs").EnumerateArray().ToList();
        Assert.Equal(new[] { "filled", "filled" }, runs.Select(r => r.GetProperty("result").GetString()));
        Assert.All(runs, r => Assert.Equal(JsonValueKind.Null, r.GetProperty("cells").ValueKind));
        Assert.True(rig.Run.Last!.Range!.MoreLeft);
        Assert.Equal(new[] { "채움", "채움" }, ErpAuto.Tray.Ui.Texts.LogRows(rig.Run.Store.Lines.ToList()).Select(r => r.Result.Text));
    }

    [Fact(DisplayName = "AC-20006.5 하루 채우기는 [지금 채우기]와 글자까지 같은 기록 · 상태로 남고, uis.state에 now로 보인다")]
    public void LogsLikeFillNow()
    {
        var hand = new Rig();
        hand.Store.Settings.CodesJson = PhoneRig.Codes;
        hand.Erp.Reports.Enqueue(Reads.Report("done", cells: 45));
        hand.Engine.Handle(new UiCommand { Kind = UiCommandKind.FillNow, Day = Day1 });

        using var rig = new PhoneRig();
        using var seat = rig.Seat();
        using var person = rig.Door.Paired();
        using var phone = rig.Pair(seat);
        var (_, job) = rig.Sheet(seat, Day1, Day1);
        Fill(rig, seat, phone, job, () =>
        {
            Walk(rig.Run.Erp, Day1);
            return Reads.Report("done", cells: 45);
        });
        Assert.Equal(hand.Store.Lines.Select(l => l.Format()), rig.Run.Store.Lines.Select(l => l.Format()));
        var (a, b) = (hand.Day(Day1)!, rig.Run.Day(Day1)!);
        Assert.Equal((a.S, a.Tries, a.Cells, a.Code, a.How), (b.S, b.Tries, b.Cells, b.Code, b.How));
        Assert.Equal(TrayPhase.Done, rig.Run.Last!.Phase);
        var run = Assert.Single(person.State().GetProperty("erp").GetProperty("runs").EnumerateArray());
        Assert.Equal(("now", "filled", 45), (run.GetProperty("by").GetString(), run.GetProperty("result").GetString(), run.GetProperty("cells").GetInt32()));
    }

    [Fact(DisplayName = "AC-20006.5 여러 날은 날마다 span 기록이 남고, 받을 때의 수 줄도 그 회차로 남는다")]
    public void LogsSpan()
    {
        using var rig = new PhoneRig();
        using var seat = rig.Seat();
        using var person = rig.Door.Paired();
        using var phone = rig.Pair(seat);
        rig.Run.Agent.Answer = (_, day) => day == Day2
            ? Reads.Export(Reads.File(1, Reads.Income(day!, 0, 0)), Reads.File(3, Reads.Visits(day!, 0)))
            : Reads.Export(Reads.File(1, Reads.Income(day!)), Reads.File(3, Reads.Visits(day!)), Reads.File(4, null, AutoErrors.UisScreen));
        var (_, job) = rig.Sheet(seat, Day1, Day3);
        Assert.Empty(rig.Run.Store.Lines);
        var cells = JsonNode.Parse(job)!["days"]!.AsArray().Select(d => d!["values"]!.AsArray().Count(v => v != null)).ToList();
        Fill(rig, seat, phone, job, () =>
        {
            Walk(rig.Run.Erp, Day1, Day3);
            return Reads.Report("done", cells: cells[0] + cells[2], days: 2, skipped: 1);
        });
        var done = rig.Run.Store.Lines.Where(l => l.Step == LogStep.Done).ToList();
        Assert.Equal(new[] { Day1 + " done 1/3", Day2 + " zero 2/3", Day3 + " done 3/3" }, done.Select(l => $"{l.Day} {l.Status} {l.RangeK}/{l.RangeN}"));
        Assert.All(done, l => Assert.Equal((RunHow.Range, 1), (l.How, l.Run)));
        Assert.Equal(new[] { 1, 0, 1 }, done.Select(l => l.Blank));
        Assert.Equal(new[] { 2, 2, 2 }, done.Select(l => l.Files));
        Assert.Equal(new[] { cells[0], 0, cells[2] }, done.Select(l => l.Cells));
        Assert.Equal(new[] { Day1, Day3 }, rig.Run.Store.Lines.Where(l => l.Step == LogStep.Export).Select(l => l.Day));
        var runs = person.State().GetProperty("erp").GetProperty("runs").EnumerateArray().ToList();
        Assert.Equal(new[] { "span filled", "span skipped", "span filled" }, runs.Select(r => r.GetProperty("by").GetString() + " " + r.GetProperty("result").GetString()));
        Assert.Equal((TrayPhase.RangeDone, true, 3), (rig.Run.Last!.Phase, rig.Run.Last.Range!.Finished, rig.Run.Last.Range.Filled));
    }

    [Fact(DisplayName = "AC-20006.5 못 채운 까닭도 남고, 폰이 시킨 것은 10분 뒤 저절로 다시 하지 않는다")]
    public void NeverRetries()
    {
        using var rig = new PhoneRig();
        using var seat = rig.Seat();
        using var phone = rig.Pair(seat);
        var (_, job) = rig.Sheet(seat, Day1, Day1);
        Fill(rig, seat, phone, job, () =>
        {
            Walk(rig.Run.Erp, Day1);
            return Reads.Report("blocked", cells: 0, days: 0, why: "dialog");
        });
        Assert.Equal(AutoErrors.ErpDialog, rig.Run.Store.Lines.Single().Status);
        Assert.Empty(rig.Run.Engine.RetryAt);
        Assert.Equal(TrayPhase.Failed, rig.Run.Last!.Phase);
        // 칸을 바꾸기 시작한 숫자는 저절로 다시 띄우지 않는다
        Assert.Null(SheetOf(seat));
    }

    [Fact(DisplayName = "AC-20006.2 채우다 창이 닫히거나 신호가 끊기면 결과 모름으로 끝나고 넣은 쪽지를 뺀다")]
    public void Unknown()
    {
        using var rig = new PhoneRig();
        using var seat = rig.Seat();
        using var phone = rig.Pair(seat);
        var (_, job) = rig.Sheet(seat, Day1, Day1);
        var end = Fill(rig, seat, phone, job, () =>
        {
            rig.Run.Erp.Say(1, 1, Day1, "fill");
            rig.Run.Erp.Cut();
            return null;
        });
        Assert.Equal(JsonValueKind.Null, end.GetProperty("report").ValueKind);
        Assert.Equal(AutoErrors.ErpStopped, rig.Run.Store.Lines.Last().Status);
        Assert.Equal(0, rig.Run.Erp.Drops);

        rig.Run.Clock.Now += TimeSpan.FromSeconds(1);
        (_, job) = rig.Sheet(seat, Day1, Day1);
        var waits = 0;
        end = Fill(rig, seat, phone, job, () =>
        {
            waits++;
            rig.Run.Clock.Now += TimeSpan.FromSeconds(50);
            return null;
        });
        Assert.Equal(JsonValueKind.Null, end.GetProperty("report").ValueKind);
        // 첫 신호는 2분까지 기다린다
        Assert.Equal((3, 1), (waits, rig.Run.Erp.Drops));
        Assert.False(rig.Run.Engine.Busy);
    }

    [Fact(DisplayName = "AC-20001.5 채우는 중에 [병원 연결 지우기]를 하면 그 채우기를 멈추게 하고 상태도 잊는다")]
    public void ForgetWhileFilling()
    {
        using var rig = new PhoneRig();
        using var seat = rig.Seat();
        using var phone = rig.Pair(seat);
        var (_, job) = rig.Sheet(seat, Day1, Day2);
        using var filling = new ManualResetEventSlim(false);
        rig.Run.Erp.Waiting = () =>
        {
            rig.Run.Erp.Say(1, 2, Day1, "fill");
            filling.Set();
            Assert.True(Wait.For(() => rig.Run.Erp.Halts > 0));
            return Reads.Report("stopped", cells: 0, days: 0);
        };
        seat.Data("uis.phone.fill", phone.Approve(job, rig.Run.Clock.Now));
        Assert.True(filling.Wait(10_000));
        Assert.True(rig.Server.Forget());
        rig.Settle();
        rig.Door.Store.Pair(DoorRig.Clinic);
        seat.Data("uis.pair", new JsonObject { ["clinic"] = DoorRig.Clinic });
        var state = PhoneRig.State(seat);
        Assert.Equal("none", state.GetProperty("fill").GetProperty("state").GetString());
        Assert.Equal(JsonValueKind.Null, state.GetProperty("sheet").ValueKind);
    }

    // ---- 여러 날의 합계 보고 → 날마다의 결과 ----

    private static PhoneFillDay Open(string day, int cells = 45) => new(day, cells, false);

    private static readonly PhoneFillDay[] Three = { Open(Day1), Open(Day2), Open(Day3) };

    private static FillStep At(int i, string day, string step) => FillStep.Parse($"step:{i}:3:{day}:{step}")!;

    private static string Of(IReadOnlyList<PhoneFillDay> days, IEnumerable<string> steps, ErpReport? report, string? open = null)
    {
        var list = steps.Select(s => At(s[0] - '0', days[s[0] - '1'].Day, s.Substring(1))).ToList();
        return string.Join(" | ", PhoneOutcome.Of(days, list, open, report).Select(o => o == null ? "-" : o.Code == null ? $"{o.Status} {o.Cells}" : $"{o.Status} {o.Cells} {o.Code}"));
    }

    private static readonly string[] Scans = { "1scan", "2scan", "3scan" };

    [Fact(DisplayName = "AC-20006.5 여러 날 보고의 합계로 날마다 결과를 정한다: 모두 저장 · 확정한 날 · 진료 없는 날 · 값 없는 날")]
    public void WholeRuns()
    {
        var all = Scans.Concat(new[] { "1fill", "1save", "2fill", "2save", "3fill", "3save" }).ToList();
        Assert.Equal("Done 45 | Done 45 | Done 45", Of(Three, all, Reads.Report("done", cells: 135, days: 3)));
        // 살펴볼 때 이미 확정한 날은 채우기 걸음이 없다
        Assert.Equal("Done 45 | Skipped 0 | Done 45", Of(Three, Scans.Concat(new[] { "1fill", "1save", "3fill", "3save" }), Reads.Report("done", cells: 90, days: 2, skipped: 1)));
        // 채우러 들어가 보니 확정한 날은 저장 걸음이 없다
        Assert.Equal("Done 45 | Skipped 0 | Done 45", Of(Three, Scans.Concat(new[] { "1fill", "1save", "2fill", "3fill", "3save" }), Reads.Report("done", cells: 90, days: 2, skipped: 1)));
        // 보고의 못 넣은 칸은 모두의 합이라 여러 날이면 어느 날인지 모른다: 칸 수 없이(0) 저장만 적는다
        var missed = ErpReport.Parse("{\"s\":\"done\",\"days\":3,\"cells\":131,\"skipped\":0,\"failed\":0,\"missed\":4,\"why\":\"none\"}");
        Assert.Equal("Done 0 | Done 0 | Done 0", Of(Three, all, missed));
        // 저장한 날이 하나면 그날 것이다
        Assert.Equal("Done 41 | Skipped 0 | Skipped 0", Of(Three, Scans.Concat(new[] { "1fill", "1save" }), ErpReport.Parse("{\"s\":\"done\",\"days\":1,\"cells\":41,\"skipped\":2,\"failed\":0,\"missed\":4,\"why\":\"none\"}")));
        var mixed = new[] { new PhoneFillDay(Day1, 0, true), new PhoneFillDay(Day2, null, false), Open(Day3) };
        Assert.Equal("Zero 0 | Failed 0 " + AutoErrors.NoValues + " | Done 45", Of(mixed, new[] { "3scan", "3fill", "3save" }, Reads.Report("done", cells: 45, days: 1, skipped: 1)));
    }

    [Fact(DisplayName = "AC-20006.5 어느 날이 저장에 실패했는지 보고로 알 수 없으면 저장했다고 하지 않는다")]
    public void Unsure()
    {
        var all = Scans.Concat(new[] { "1fill", "1save", "2fill", "2save", "3fill", "3save" }).ToList();
        var save = AutoErrors.ErpSave;
        Assert.Equal($"Partial 45 {save} | Partial 45 {save} | Partial 45 {save}", Of(Three, all, Reads.Report("done", cells: 90, days: 2, failed: 1)));
        // 저장 걸음이 있는 날은 모두 저장됐고, 화면을 못 연 날만 실패
        Assert.Equal($"Done 45 | Partial 0 {save} | Done 45", Of(Three, Scans.Concat(new[] { "1fill", "1save", "2fill", "3fill", "3save" }), Reads.Report("done", cells: 90, days: 2, failed: 1)));
        // 둘째 날에 로그인이 풀림: 앞날은 저장까지 갔는지 모른다
        Assert.Equal($"Partial 45 {save} | Failed 0 {AutoErrors.ErpLogin} | -", Of(Three, Scans.Concat(new[] { "1fill", "1save", "2fill" }), Reads.Report("login", cells: 0, days: 0)));
        Assert.Equal($"Partial 45 {save} | Failed 45 {AutoErrors.ErpStopped} | -", Of(Three, Scans.Concat(new[] { "1fill", "1save", "2fill", "2save" }), null));
    }

    [Fact(DisplayName = "AC-20006.5 멈추거나 막히면 거기까지만 남고, 손대지 않은 날은 안 한 날이다")]
    public void Halted()
    {
        Assert.Equal("Done 45 | - | -", Of(Three, Scans.Concat(new[] { "1fill", "1save" }), Reads.Report("stopped", cells: 45, days: 1)));
        Assert.Equal("Stopped 0 | - | -", Of(Three, new[] { "1scan", "2scan" }, Reads.Report("stopped", cells: 0, days: 0)));
        Assert.Equal($"Done 45 | Failed 0 {AutoErrors.ErpDialog} | -", Of(Three, Scans.Concat(new[] { "1fill", "1save", "2fill" }), Reads.Report("blocked", cells: 45, days: 1, why: "dialog")));
        Assert.Equal($"- | Failed 0 {AutoErrors.ErpCells} | -", Of(Three, new[] { "1scan", "2scan" }, Reads.Report("blocked", cells: 0, days: 0, why: "cellsMissing")));
        Assert.Equal($"Failed 0 {AutoErrors.ErpLogin} | - | -", Of(Three, Array.Empty<string>(), Reads.Report("login", cells: 0, days: 0)));
        Assert.Equal($"Failed 0 {AutoErrors.ErpStopped} | - | -", Of(Three, Array.Empty<string>(), null, ErpErrors.Open));
        Assert.Equal($"Failed 0 {AutoErrors.Busy} | - | -", Of(Three, Array.Empty<string>(), null, ErpErrors.Busy));
    }

    [Fact(DisplayName = "AC-20006.5 하루짜리는 보고를 지금 채우기와 같은 표로 읽는다")]
    public void OneDay()
    {
        var one = new[] { Open(Day1) };
        Assert.Equal("Done 44", Of(one, new[] { "1fill", "1save" }, Reads.Report("done", cells: 44)));
        Assert.Equal("Skipped 0", Of(one, new[] { "1scan" }, Reads.Report("done", cells: 0, days: 0, skipped: 1)));
        Assert.Equal("Partial 0 " + AutoErrors.ErpSave, Of(one, new[] { "1fill" }, Reads.Report("failed", cells: 0, days: 0, failed: 1)));
        Assert.Equal("Stopped 0", Of(one, new[] { "1scan" }, Reads.Report("stopped", cells: 0, days: 0)));
    }
}
