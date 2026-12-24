using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Run.Door;
using ErpAuto.Windows.Tests.TrayRun;
using Precheck.Core.Erp;
using Precheck.Windows.Tests.Serve;
using Xunit;

namespace ErpAuto.Windows.Tests.Door;

// spec phone-erp-uis TASK-2의 받기 · 쪽지(REQ-20004 · 20005). 시계 2026-12-19(토) 19:31
[Collection(DoorCollection.Name)]
public class PhoneErpTests
{
    private const string Day1 = "2026-12-16", Day2 = "2026-12-17", Day3 = "2026-12-18";

    private static JsonObject Span(string from, string to) => new() { ["from"] = from, ["to"] = to };

    private static bool None(JsonElement state, string name) => state.GetProperty(name).ValueKind == JsonValueKind.Null;

    private static string? Fail(DoorClient phone)
    {
        var fail = PhoneRig.State(phone).GetProperty("fail");
        return fail.ValueKind == JsonValueKind.Null ? null : fail.GetProperty("code").GetString();
    }

    private static string? Step(DoorClient phone)
    {
        var pull = PhoneRig.State(phone).GetProperty("pull");
        return pull.ValueKind == JsonValueKind.Null ? null : pull.GetProperty("i").GetInt32() + " " + pull.GetProperty("day").GetString() + " " + pull.GetProperty("step").GetString();
    }

    private static string[] Keys(JsonElement x) => x.EnumerateObject().Select(p => p.Name).ToArray();

    private static IEnumerable<string?> Days(PhoneRig rig) => rig.Run.Agent.Calls.Where(c => c.cmd == AgentCommand.Export).Select(c => c.date);

    /// <summary>보고서 여섯을 차례로 받는 하루</summary>
    private static void SixSteps(PhoneRig rig) => rig.Run.Agent.Steps = Enumerable.Range(0, 7).Select(done => FakeAgent.Step(done)).ToList();

    /// <summary>답을 받은 뒤에야 받기를 시작한다: 가짜 일꾼이 같은 연결로 상태를 물어도 답이 섞이지 않는다</summary>
    private static void Start(PhoneRig rig, DoorClient phone, string from, string to)
    {
        rig.Touch();
        PhoneRig.Nums(phone, from, to);
        var before = rig.Run.Agent.Exports;
        rig.Rest();
        rig.Look();
        // 받기를 시키면 시계도 바로 한 번 본다. 그쪽이 먼저 시작시켰어도 넘어간 뒤에 돌아간다
        Assert.True(Wait.For(() => rig.Run.Agent.Exports > before));
    }

    [Fact(DisplayName = "AC-20004.1 PC를 쓰는 중이면 의사랑을 누르지 않고 기다리다가, 2분 넘게 안 쓰면 저절로 받는다")]
    public void WaitsForRest()
    {
        using var rig = new PhoneRig();
        using var phone = rig.Seat();
        rig.Touch();
        var id = PhoneRig.Nums(phone, Day1, Day2);
        Assert.Matches("^[0-9a-f]{32}$", id);
        var state = PhoneRig.State(phone);
        Assert.Equal(new[] { "v", "institution", "setup", "pull", "sheet", "fail", "fill" }, Keys(state));
        var pull = state.GetProperty("pull");
        Assert.Equal(new[] { "id", "from", "to", "i", "of", "day", "step" }, Keys(pull));
        Assert.Equal((id, Day1, Day2, 2), (pull.GetProperty("id").GetString(), pull.GetProperty("from").GetString(), pull.GetProperty("to").GetString(), pull.GetProperty("of").GetInt32()));
        Assert.Equal("1 " + Day1 + " wait", Step(phone));
        rig.Look();
        rig.Settle();
        Assert.Equal(0, rig.Run.Agent.Exports);

        rig.Run.Clock.Now += TimeSpan.FromSeconds(110);
        rig.Look();
        rig.Settle();
        Assert.Equal(0, rig.Run.Agent.Exports);
        rig.Run.Clock.Now += TimeSpan.FromSeconds(11);
        rig.Look();
        rig.Settle();
        Assert.Equal(new[] { Day1, Day2 }, Days(rig));
        state = PhoneRig.State(phone);
        Assert.True(None(state, "pull"));
        Assert.True(None(state, "fail"));
        var sheet = state.GetProperty("sheet");
        Assert.Equal(new[] { "id", "from", "to", "at" }, Keys(sheet));
        Assert.Equal(id, sheet.GetProperty("id").GetString());
        Assert.Equal(rig.Run.Clock.Now.ToUnixTimeMilliseconds(), sheet.GetProperty("at").GetInt64());
        Assert.Empty(rig.Run.Erp.Opens);
    }

    [Fact(DisplayName = "AC-20004.1 30분을 기다려도 못 시작하면 E-AUTO-NOT-IDLE로 끝나고, 그 뒤 쉬어도 저절로 받지 않는다")]
    public void GivesUp()
    {
        using var rig = new PhoneRig();
        using var phone = rig.Seat();
        rig.Touch();
        PhoneRig.Nums(phone, Day1, Day1);
        rig.Run.Clock.Now += TimeSpan.FromMinutes(29);
        rig.Touch();
        rig.Look();
        Assert.Equal("1 " + Day1 + " wait", Step(phone));
        rig.Run.Clock.Now += TimeSpan.FromMinutes(1);
        rig.Look();
        Assert.Null(Step(phone));
        var fail = PhoneRig.State(phone).GetProperty("fail");
        Assert.Equal(new[] { "id", "from", "to", "at", "code" }, Keys(fail));
        Assert.Equal(AutoErrors.NotIdle, fail.GetProperty("code").GetString());
        rig.Rest();
        rig.Look();
        rig.Settle();
        Assert.Equal(0, rig.Run.Agent.Exports);

        // 다음 받기를 시작하면 앞의 까닭은 사라진다
        rig.Touch();
        PhoneRig.Nums(phone, Day1, Day1);
        Assert.Null(Fail(phone));
    }

    [Fact(DisplayName = "AC-20004.1 화면이 잠겨 있으면 기다리지 않고 E-AUTO-LOCKED다. 기다리는 사이에 잠겨도 같다")]
    public void Locked()
    {
        using var rig = new PhoneRig();
        using var phone = rig.Seat();
        rig.Run.Idle.Locked = true;
        Assert.Equal(AutoErrors.Locked, phone.Code("uis.phone.nums", PhoneRig.Span(Day1, Day1)));
        Assert.Null(Step(phone));
        rig.Run.Idle.Locked = false;
        rig.Touch();
        PhoneRig.Nums(phone, Day1, Day1);
        Assert.NotNull(Step(phone));
        rig.Run.Idle.Locked = true;
        rig.Look();
        Assert.Null(Step(phone));
        Assert.Equal(AutoErrors.Locked, Fail(phone));
        Assert.Equal(0, rig.Run.Agent.Exports);
    }

    [Fact(DisplayName = "AC-20004.2 받는 걸음은 실제로 받는 차례(매출 · 처방 · 환자 수 · 예약)이고, 사람 화면에는 자료 불러오기 중으로 보인다")]
    public void Steps()
    {
        using var rig = new PhoneRig();
        using var phone = rig.Seat();
        using var person = rig.Door.Paired();
        SixSteps(rig);
        var seen = new List<string?>();
        var busy = new List<string?>();
        rig.Run.Agent.Before = _ =>
        {
            seen.Add(Step(phone));
            var state = person.State();
            Assert.Equal(new[] { "v", "busy", "fstat", "erp", "update", "quiet" }, Keys(state));
            Assert.Equal(JsonValueKind.Null, state.GetProperty("erp").GetProperty("run").ValueKind);
            busy.Add(state.GetProperty("busy").GetString());
        };
        Start(rig, phone, Day1, Day2);
        rig.Settle();
        string[] Of(int i, string day) => new[] { "income", "income", "rx", "visits", "visits", "rsv", "rsv" }.Select(step => i + " " + day + " " + step).ToArray();
        Assert.Equal(Of(1, Day1).Concat(Of(2, Day2)), seen);
        Assert.All(busy, b => Assert.Equal("pull", b));
        Assert.Equal(JsonValueKind.Null, person.State().GetProperty("busy").ValueKind);
    }

    [Fact(DisplayName = "AC-20004.3 받는 중에 사람이 PC를 만지면 보고서가 끝난 자리에서 멈추고, 다시 쉬면 그날부터 이어 받는다")]
    public void Resumes()
    {
        using var rig = new PhoneRig();
        using var phone = rig.Seat();
        SixSteps(rig);
        var days = 0;
        rig.Run.Agent.Before = i =>
        {
            if (i != 0 || ++days != 2) return;
            rig.Run.Clock.Now += TimeSpan.FromSeconds(1);
            rig.Touch();
        };
        rig.Rest();
        var id = PhoneRig.Nums(phone, Day1, Day3);
        Assert.True(Wait.For(() => rig.Run.Agent.Cancels == 1));
        rig.Settle();
        Assert.Equal("2 " + Day2 + " wait", Step(phone));
        Assert.Equal(new[] { Day1, Day2 }, Days(rig));
        rig.Look();
        rig.Settle();
        Assert.Equal(2, rig.Run.Agent.Exports);

        rig.Run.Clock.Now += TimeSpan.FromMinutes(3);
        rig.Look();
        rig.Settle();
        Assert.Equal(new[] { Day1, Day2, Day2, Day3 }, Days(rig));
        var job = phone.Data("uis.phone.sheet", PhoneRig.Id(id)).GetProperty("job").GetString()!;
        Assert.Equal(new[] { Day1, Day2, Day3 }, JsonNode.Parse(job)!["days"]!.AsArray().Select(d => d!["date"]!.GetValue<string>()));
    }

    [Theory(DisplayName = "AC-20004.3 하루를 다 받은 뒤 다음 날로 넘어가는 사이에 만진 것도 비킨다. 잠겼으면 그만둔다")]
    [InlineData(false)]
    [InlineData(true)]
    public void YieldsBetweenDays(bool locked)
    {
        using var rig = new PhoneRig();
        using var phone = rig.Seat();
        SixSteps(rig);
        rig.Run.Agent.Answer = (_, day) =>
        {
            rig.Run.Clock.Now += TimeSpan.FromSeconds(1);
            if (day == Day1 && locked) rig.Run.Idle.Locked = true;
            else if (day == Day1) rig.Touch();
            return Reads.Day(day!);
        };
        rig.Rest();
        PhoneRig.Nums(phone, Day1, Day2);
        Assert.True(Wait.For(() => rig.Run.Agent.Exports > 0));
        rig.Settle();
        Assert.Equal(new[] { Day1 }, Days(rig));
        Assert.Equal("2 " + Day2 + " wait", Step(phone));
        rig.Look();
        rig.Settle();
        Assert.Equal(1, rig.Run.Agent.Exports);
        if (locked)
        {
            Assert.Equal(AutoErrors.Locked, Fail(phone));
            return;
        }
        rig.Run.Clock.Now += TimeSpan.FromMinutes(3);
        rig.Look();
        rig.Settle();
        Assert.Equal(new[] { Day1, Day2 }, Days(rig));
        Assert.False(None(PhoneRig.State(phone), "sheet"));
    }

    [Fact(DisplayName = "AC-20004.3 일꾼이 누른 것은 사람이 만진 것으로 보지 않고 다음 날을 이어 받는다")]
    public void OwnInputGoesOn()
    {
        using var rig = new PhoneRig();
        using var phone = rig.Seat();
        SixSteps(rig);
        rig.Run.Agent.Before = i =>
        {
            rig.Run.Clock.Now += TimeSpan.FromSeconds(1);
            rig.Touch();
            rig.Run.Agent.Steps[i].InputAt = rig.Run.Clock.Now.ToUnixTimeMilliseconds();
        };
        Start(rig, phone, Day1, Day3);
        rig.Settle();
        Assert.Equal(new[] { Day1, Day2, Day3 }, Days(rig));
        Assert.Equal(0, rig.Run.Agent.Cancels);
    }

    [Fact(DisplayName = "AC-20004.6 사람이 [의사랑에서 다시 받기]를 누른 동안 부르면 E-AUTO-BUSY다")]
    public void BusyWithCodes()
    {
        using var rig = new PhoneRig();
        using var phone = rig.Seat();
        string? code = null;
        rig.Run.Agent.Answer = (cmd, day) =>
        {
            if (cmd == AgentCommand.Codes) code = phone.Code("uis.phone.nums", PhoneRig.Span(Day1, Day1));
            return cmd == AgentCommand.Export ? Reads.Day(day!) : new AgentReply { Ok = false, Code = AutoErrors.UisLogin };
        };
        rig.Door.Queue.Handle(UiCommand.Of(UiCommandKind.RefreshCodes));
        rig.Settle();
        Assert.Equal(AutoErrors.Busy, code);
        Assert.Null(Step(phone));
    }

    [Fact(DisplayName = "AC-20001.5 받기를 시키는 바로 그때 [병원 연결 지우기]를 하면 그 받기는 시작하지 않는다")]
    public void ForgetBeatsNums()
    {
        using var rig = new PhoneRig();
        using var phone = rig.Seat();
        rig.Rest();
        rig.Door.OnNow = () => Assert.True(rig.Server.Forget());
        Assert.Equal("E-UIS-NOT-PAIRED", phone.Code("uis.phone.nums", PhoneRig.Span(Day1, Day1)));
        Assert.Null(rig.Door.OnNow);
        rig.Server.Phone.Look();
        rig.Settle();
        Assert.Equal(0, rig.Run.Agent.Exports);
        Assert.False(rig.Server.Phone.Active);
    }

    [Fact(DisplayName = "AC-20004.3 다시 쉬기를 기다리는 때도 30분까지다")]
    public void WaitsAgainThirtyMinutes()
    {
        using var rig = new PhoneRig();
        using var phone = rig.Seat();
        SixSteps(rig);
        rig.Run.Agent.Before = i =>
        {
            if (i != 0) return;
            rig.Run.Clock.Now += TimeSpan.FromMinutes(20);
            rig.Touch();
        };
        rig.Rest();
        PhoneRig.Nums(phone, Day1, Day1);
        Assert.True(Wait.For(() => rig.Run.Agent.Cancels == 1));
        rig.Settle();
        rig.Run.Clock.Now += TimeSpan.FromMinutes(29);
        rig.Touch();
        rig.Look();
        Assert.NotNull(Step(phone));
        rig.Run.Clock.Now += TimeSpan.FromMinutes(1);
        rig.Look();
        Assert.Equal(AutoErrors.NotIdle, Fail(phone));
    }

    [Fact(DisplayName = "AC-20004.4 그만두기 · 멈추기는 그 받기만 멈추고 ERP에는 아무것도 하지 않는다")]
    public void Stops()
    {
        using var rig = new PhoneRig();
        using var phone = rig.Seat();
        rig.Touch();
        var id = PhoneRig.Nums(phone, Day1, Day1);
        phone.Data("uis.phone.stop", PhoneRig.Id(new string('0', 32)));
        Assert.NotNull(Step(phone));
        phone.Data("uis.phone.stop", PhoneRig.Id(id));
        var state = PhoneRig.State(phone);
        Assert.True(None(state, "pull") && None(state, "fail") && None(state, "sheet"));

        SixSteps(rig);
        rig.Run.Agent.Before = i =>
        {
            if (i == 2) phone.Data("uis.phone.stop", PhoneRig.Id(PhoneRig.State(phone).GetProperty("pull").GetProperty("id").GetString()!));
        };
        Start(rig, phone, Day1, Day2);
        rig.Settle();
        Assert.Equal(1, rig.Run.Agent.Cancels);
        Assert.Equal(new[] { Day1 }, Days(rig));
        state = PhoneRig.State(phone);
        Assert.True(None(state, "pull") && None(state, "fail") && None(state, "sheet"));
        Assert.Empty(rig.Run.Erp.Order);
        Assert.False(rig.Run.Engine.Busy);
    }

    [Fact(DisplayName = "AC-20004.5 받은 숫자는 3시간 동안 이어 보이고, 치우거나 3시간이 지나면 없다. 셋까지만 쥔다")]
    public void Keeps()
    {
        using var rig = new PhoneRig();
        using var phone = rig.Seat();
        var (id, _) = rig.Sheet(phone, Day1, Day1);
        rig.Run.Clock.Now += TimeSpan.FromMinutes(179);
        Assert.Equal(id, PhoneRig.State(phone).GetProperty("sheet").GetProperty("id").GetString());
        rig.Run.Clock.Now += TimeSpan.FromMinutes(1);
        Assert.True(None(PhoneRig.State(phone), "sheet"));
        Assert.Equal("E-PHONE-ERP-CHANGED", phone.Code("uis.phone.sheet", PhoneRig.Id(id)));

        (id, _) = rig.Sheet(phone, Day1, Day1);
        phone.Data("uis.phone.drop", PhoneRig.Id(new string('0', 32)));
        Assert.False(None(PhoneRig.State(phone), "sheet"));
        phone.Data("uis.phone.drop", PhoneRig.Id(id));
        Assert.True(None(PhoneRig.State(phone), "sheet"));
        Assert.Equal("E-PHONE-ERP-CHANGED", phone.Code("uis.phone.sheet", PhoneRig.Id(id)));

        var ids = Enumerable.Range(0, 4).Select(_ => rig.Sheet(phone, Day1, Day1).Id).ToList();
        Assert.Equal("E-PHONE-ERP-CHANGED", phone.Code("uis.phone.sheet", PhoneRig.Id(ids[0])));
        Assert.All(ids.Skip(1), one => Assert.Null(phone.Code("uis.phone.sheet", PhoneRig.Id(one))));
        Assert.Equal(ids[3], PhoneRig.State(phone).GetProperty("sheet").GetProperty("id").GetString());
    }

    [Fact(DisplayName = "AC-20004.6 다른 일이 도는 중이면 E-AUTO-BUSY이고 하던 일은 그대로다")]
    public void Busy()
    {
        using var rig = new PhoneRig();
        using var phone = rig.Seat();
        using var person = rig.Door.Paired();
        rig.Touch();
        var id = PhoneRig.Nums(phone, Day1, Day1);
        Assert.Equal(AutoErrors.Busy, phone.Code("uis.phone.nums", PhoneRig.Span(Day2, Day2)));
        Assert.Equal(id, PhoneRig.State(phone).GetProperty("pull").GetProperty("id").GetString());
        phone.Data("uis.phone.stop", PhoneRig.Id(id));

        using var seen = new ManualResetEventSlim(false);
        using var go = new ManualResetEventSlim(false);
        rig.Run.Agent.Before = _ => { seen.Set(); go.Wait(10_000); };
        rig.Run.Erp.Reports.Enqueue(Reads.Report("done"));
        person.Data("uis.erp.fill", Span(Day1, Day1));
        Assert.True(seen.Wait(10_000));
        Assert.Equal(AutoErrors.Busy, phone.Code("uis.phone.nums", PhoneRig.Span(Day2, Day2)));
        Assert.Equal("erp", person.State().GetProperty("busy").GetString());
        go.Set();
        rig.Settle();
        Assert.Equal("done", rig.Run.Store.Lines.Last().Status);

        // 폰이 시킨 받기가 도는 중에는 웹앱의 불러오기 · 채우기가 시작하지 않는다
        seen.Reset();
        go.Reset();
        rig.Rest();
        PhoneRig.Nums(phone, Day2, Day2);
        Assert.True(seen.Wait(10_000));
        Assert.Equal(AutoErrors.Busy, person.Code("uis.pull.start"));
        Assert.Equal(AutoErrors.Busy, person.Code("uis.erp.fill", Span(Day1, Day1)));
        go.Set();
        rig.Settle();
        Assert.False(None(PhoneRig.State(phone), "sheet"));
    }

    [Fact(DisplayName = "AC-20004.7 의사랑 통계 로그인이 풀렸으면 그 번호로 끝나고 ERP는 열지 않는다. 그 밖의 번호도 그대로다")]
    public void LoginNeeded()
    {
        using var rig = new PhoneRig();
        using var phone = rig.Seat();
        foreach (var code in new[] { AutoErrors.UisLogin, AutoErrors.UisLeft })
        {
            rig.Run.Agent.Answer = (_, _) => new AgentReply { Ok = false, Code = code };
            rig.Rest();
            PhoneRig.Nums(phone, Day1, Day3);
            Assert.True(Wait.For(() => Step(phone) == null));
            Assert.Equal(code, Fail(phone));
            rig.Settle();
        }
        Assert.Equal(new[] { Day1, Day1 }, Days(rig));
        Assert.Empty(rig.Run.Erp.Order);

        // 환자 엑셀이 남았을 수 있다: 저절로 회차가 쉰다(지금 채우기와 같은 규칙)
        var before = rig.Run.Agent.Exports;
        rig.Run.Store.Settings.Auto.Hour = 19;
        rig.Run.Store.Settings.Auto.Minute = 0;
        rig.Run.Store.Settings.Auto.Days = new[] { 1, 2, 3, 4, 5, 6, 7 };
        rig.Door.Queue.Tick();
        rig.Settle();
        Assert.Equal(before, rig.Run.Agent.Exports);
    }

    [Fact(DisplayName = "AC-20004.8 받은 숫자는 메모리에만 있다: 파일 · 기록에 남지 않는다")]
    public void NothingLeft()
    {
        using var rig = new PhoneRig();
        using var phone = rig.Seat();
        var (_, job) = rig.Sheet(phone, Day1, Day2);
        Assert.Contains("7340917", job);
        Assert.False(rig.Left("7340917"));
        Assert.False(rig.Left(PhoneRig.Hospital));
        Assert.Empty(rig.Run.Store.Lines);
        Assert.Empty(rig.Run.Store.State.Days);
        Assert.All(rig.Run.Store.Texts, text => Assert.DoesNotContain("7340917", text.Value));
        // 보고서 2의 코드 줄은 지금 회차와 똑같이 코드 목록에 둔다
        Assert.Contains("MM001", string.Concat(rig.Run.Store.Texts.Values));
    }

    [Fact(DisplayName = "AC-20004.9 기다리는 동안 회차 스레드를 쥐지 않아 사람이 시킨 것 · 시간표가 그대로 돈다")]
    public void LeavesThreadFree()
    {
        using var rig = new PhoneRig();
        using var phone = rig.Seat();
        using var person = rig.Door.Paired();
        rig.Touch();
        PhoneRig.Nums(phone, Day1, Day1);
        rig.Look();
        Assert.False(rig.Run.Engine.Busy);
        Assert.Equal(JsonValueKind.Null, person.State().GetProperty("busy").ValueKind);
        rig.Run.Erp.Reports.Enqueue(Reads.Report("done"));
        Assert.True(person.Data("uis.erp.fill", Span(Day3, Day3)).GetProperty("started").GetBoolean());
        rig.Settle();
        Assert.Equal(new[] { Day3 }, Days(rig));
        Assert.Equal("1 " + Day1 + " wait", Step(phone));
        rig.Rest();
        rig.Look();
        rig.Settle();
        Assert.Equal(new[] { Day3, Day1 }, Days(rig));
        Assert.False(None(PhoneRig.State(phone), "sheet"));
    }

    [Fact(DisplayName = "AC-20005.2 폰이 볼 쪽지는 지금 ERP 채우기와 같은 칸 · 같은 값이고, 병원 이름 · 비운 까닭 · 확인할 것이 함께 온다")]
    public void SameNumbers()
    {
        using var rig = new PhoneRig();
        using var phone = rig.Seat();
        using var person = rig.Door.Paired();
        rig.Run.Erp.Reports.Enqueue(Reads.Report("done"));
        person.Data("uis.erp.fill", Span(Day1, Day1));
        rig.Settle();
        var filled = JsonNode.Parse(rig.Run.Erp.Opens.Single().job)!;

        rig.Rest();
        var id = PhoneRig.Nums(phone, Day1, Day1);
        Assert.True(Wait.For(() => Step(phone) == null));
        var sheet = phone.Data("uis.phone.sheet", PhoneRig.Id(id));
        Assert.Equal(new[] { "id", "from", "to", "at", "job", "whys", "warns" }, Keys(sheet));
        var text = sheet.GetProperty("job").GetString()!;
        // 도우미가 다시 써도 같은 글이다: 폰이 서명한 글이 곧 채울 글이다
        Assert.Equal(text, FillJobCheck.Read(text));
        var job = JsonNode.Parse(text)!;
        Assert.Equal(filled["cells"]!.ToJsonString(), job["cells"]!.ToJsonString());
        Assert.Equal(filled["days"]!.ToJsonString(), job["days"]!.ToJsonString());
        Assert.Equal((id, PhoneRig.Hospital, "uisarang"), (job["id"]!.GetValue<string>(), job["hospital"]!.GetValue<string>(), job["source"]!.GetValue<string>()));
        Assert.Equal(sheet.GetProperty("at").GetInt64(), job["madeAt"]!.GetValue<long>());

        var values = job["days"]![0]!["values"]!.AsArray();
        var whys = Assert.Single(sheet.GetProperty("whys").EnumerateArray()).EnumerateArray().Select(w => w.GetString()).ToList();
        Assert.Equal(values.Count, whys.Count);
        for (var i = 0; i < whys.Count; i++)
        {
            if (values[i] != null) Assert.Null(whys[i]);
            else Assert.Contains(whys[i], new[] { null, "unpicked", "unknown", "missing", "none", "direct" });
        }
        Assert.Contains("unpicked", whys);
        Assert.Contains("none", whys);
        Assert.Contains("missing", whys);
        Assert.NotEqual(0, sheet.GetProperty("warns").GetArrayLength());
        Assert.All(sheet.GetProperty("warns").EnumerateArray(), warn =>
        {
            Assert.Equal(new[] { "date", "text" }, Keys(warn));
            Assert.Equal(Day1, warn.GetProperty("date").GetString());
            Assert.InRange(warn.GetProperty("text").GetString()!.Length, 1, 500);
        });
    }

    [Fact(DisplayName = "AC-20005.2 기다리는 사이에 코드 설정이 바뀌면 앞 설정으로 받은 날은 다시 받는다")]
    public void CodesChanged()
    {
        using var rig = new PhoneRig();
        using var phone = rig.Seat();
        SixSteps(rig);
        var days = 0;
        rig.Run.Agent.Before = i =>
        {
            if (i != 0 || ++days != 2) return;
            rig.Run.Clock.Now += TimeSpan.FromSeconds(1);
            rig.Touch();
        };
        rig.Rest();
        PhoneRig.Nums(phone, Day1, Day2);
        Assert.True(Wait.For(() => rig.Run.Agent.Cancels == 1));
        rig.Settle();
        rig.Run.Store.Settings.CodesJson = "{\"v\":1,\"counts\":{\"manual\":[\"MM001\"]},\"sales\":{\"manual\":[\"MM001\"]},\"etcNames\":{\"etc1\":\"\"},"
            + "\"excludes\":{\"manual\":[{\"code\":\"MM001\",\"with\":[\"LA274\"],\"all\":false}]}}";
        rig.Run.Clock.Now += TimeSpan.FromMinutes(3);
        rig.Look();
        rig.Settle();
        Assert.Equal(new[] { Day1, Day2, Day1, Day2 }, Days(rig));
        Assert.False(None(PhoneRig.State(phone), "sheet"));
    }

    [Fact(DisplayName = "AC-20005.2 넣을 숫자가 하나도 없으면 E-AUTO-NO-VALUES다. 부를 수 없는 기간은 E-AUTO-DATE-RANGE다")]
    public void NothingToFill()
    {
        using var rig = new PhoneRig();
        using var phone = rig.Seat();
        rig.Run.Agent.Answer = (_, _) => Reads.Export();
        rig.Rest();
        PhoneRig.Nums(phone, Day1, Day1);
        Assert.True(Wait.For(() => Step(phone) == null));
        Assert.Equal(AutoErrors.NoValues, Fail(phone));
        Assert.Equal(AutoErrors.DateRange, phone.Code("uis.phone.nums", PhoneRig.Span("2026-12-20", "2026-12-20")));
        Assert.Equal(AutoErrors.DateRange, phone.Code("uis.phone.nums", PhoneRig.Span("2026-08-01", "2026-08-01")));
    }

    [Fact(DisplayName = "AC-20005.3 코드 설정을 한 번도 안 한 PC면 받지 않고 E-PHONE-ERP-SETUP이다")]
    public void NeedsSetup()
    {
        using var rig = new PhoneRig();
        using var phone = rig.Seat();
        rig.Run.Store.Settings.CodesJson = null;
        Assert.False(PhoneRig.State(phone).GetProperty("setup").GetBoolean());
        Assert.Equal("E-PHONE-ERP-SETUP", phone.Code("uis.phone.nums", PhoneRig.Span(Day1, Day1)));
        Assert.True(None(PhoneRig.State(phone), "pull"));
        Assert.Equal(0, rig.Run.Agent.Exports);
    }
}
