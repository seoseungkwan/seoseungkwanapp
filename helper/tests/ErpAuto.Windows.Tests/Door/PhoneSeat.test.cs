using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Run.Door;
using ErpAuto.Tray.Run.Update;
using ErpAuto.Windows.Tests.TrayRun;
using ErpAuto.Windows.Tests.Update;
using Precheck.Core.Phone;
using Precheck.Core.Protocol;
using Precheck.Windows.PhoneHost;
using Precheck.Windows.Tests.Serve;
using Xunit;

namespace ErpAuto.Windows.Tests.Door;

// spec phone-erp-uis TASK-2의 자리 · 짝 · 늘 연결(REQ-20001 · 20002)
[Collection(DoorCollection.Name)]
public class PhoneSeatTests
{
    private const string Day = "2026-12-18";

    private static readonly string[] SeatOnly =
    {
        "uis.phone.nums", "uis.phone.state", "uis.phone.sheet", "uis.phone.drop", "uis.phone.stop", "uis.phone.fill", "phone.pair", "phone.off", "phone.links", "phone.hostSay",
    };

    private static JsonObject Clinic(string clinic) => new() { ["clinic"] = clinic };

    private static JsonObject Do(string what) => new() { ["do"] = what };

    /// <summary>명령마다 모양이 맞는 부탁(자리만 보려고 모두 불러 본다)</summary>
    private static JsonObject ArgsOf(string cmd, FakePhone phone) => cmd switch
    {
        "uis.pair" => Clinic(DoorRig.Clinic),
        "uis.key" => new JsonObject { ["key"] = "state" },
        "uis.pull.sheet" => new JsonObject { ["pull"] = new string('0', 32), ["report"] = "income", ["grid"] = "upper", ["from"] = Day, ["to"] = Day },
        "uis.pull.rx" => new JsonObject { ["pull"] = new string('0', 32), ["from"] = Day, ["to"] = Day },
        "uis.pull.next" or "uis.pull.stop" or "uis.pull.close" => new JsonObject { ["pull"] = new string('0', 32) },
        "uis.store.load" => new JsonObject { ["name"] = "people" },
        "uis.store.save" => new JsonObject { ["name"] = "people", ["part"] = 0, ["parts"] = 1, ["data"] = "e30=" },
        "uis.quiet.done" => new JsonObject { ["ok"] = true },
        "uis.erp.fill" => new JsonObject { ["from"] = Day, ["to"] = Day },
        "uis.erp.auto" => new JsonObject { ["on"] = false, ["hour"] = 20, ["minute"] = 0, ["days"] = new JsonArray(1), ["which"] = "today", ["missed"] = false },
        "uis.erp.codes.save" => new JsonObject { ["codes"] = JsonNode.Parse(PhoneRig.Codes) },
        "uis.phone.nums" => PhoneRig.Span(Day, Day),
        "uis.phone.sheet" or "uis.phone.drop" or "uis.phone.stop" => PhoneRig.Id(new string('0', 32)),
        "uis.phone.fill" => phone.Approve("{}", DateTimeOffset.UtcNow),
        "phone.pair" => phone.PairArgs(),
        "phone.off" => new JsonObject { ["link"] = phone.Link },
        "phone.host" => Do("state"),
        "phone.hostSay" => PhoneRig.Say(),
        _ => new JsonObject(),
    };

    [Fact(DisplayName = "AC-20002.1 폰 자리는 사람 자리와 함께 앉고, 붙어도 사람이 하던 저장을 버리지 않으며 '쓰는 중'으로 치지 않는다")]
    public void Together()
    {
        using var rig = new PhoneRig();
        using var person = rig.Door.Paired();
        JsonObject Part(int n, string data) => new() { ["name"] = "people", ["part"] = n, ["parts"] = 2, ["data"] = data };
        Assert.Null(person.Post("uis.store.save", Part(0, "QUJD")).Code);
        rig.Run.Clock.Now += TimeSpan.FromMinutes(6);
        Assert.True(rig.Server.Free(TrayUpdate.QuietWeb));
        using var phone = rig.Seat();
        Assert.Equal(PhoneRig.Institution, PhoneRig.State(phone).GetProperty("institution").GetString());
        Assert.True(rig.Server.Free(TrayUpdate.QuietWeb));
        Assert.Null(person.Post("uis.store.save", Part(1, "REVG")).Code);
        Assert.Equal("ABCDEF", Encoding.ASCII.GetString(rig.Door.Store.Load("people")!));
        Assert.Equal(JsonValueKind.Null, person.State().GetProperty("busy").ValueKind);
        Assert.Equal(1, PhoneRig.State(phone).GetProperty("v").GetInt32());
    }

    [Fact(DisplayName = "AC-20002.1 폰 자리는 정한 명령만, 사람 자리는 폰 명령을 못 쓴다")]
    public void Seats()
    {
        using var rig = new PhoneRig();
        using var key = new FakePhone();
        using var phone = rig.Seat();
        using var person = rig.Door.Paired();
        foreach (var cmd in DoorRig.Table.Names)
        {
            var mine = SeatOnly.Contains(cmd) || cmd == "hello" || cmd == "uis.pair";
            var sends = cmd == "uis.store.save" || cmd == "uis.erp.codes.save";
            if (!mine) Assert.Equal(cmd + " " + ErrorCodes.Rejected, cmd + " " + (sends ? phone.Post(cmd, ArgsOf(cmd, key)).Code : phone.Code(cmd, ArgsOf(cmd, key))));
            if (SeatOnly.Contains(cmd)) Assert.Equal(cmd + " " + ErrorCodes.Rejected, cmd + " " + person.Code(cmd, ArgsOf(cmd, key)));
        }
        Assert.Empty(rig.Window.Asked);
        Assert.True(PhoneRig.State(phone).GetProperty("setup").GetBoolean());
        Assert.Null(person.Code("phone.host", Do("state")));
    }

    [Fact(DisplayName = "AC-20001.5 폰 자리의 uis.pair는 이미 있는 짝과 견주기만 한다: 없거나 다르면 E-UIS-OTHER-CLINIC이고 새로 짓지 않는다")]
    public void SameClinicOnly()
    {
        using var rig = new PhoneRig();
        Assert.True(rig.Door.Store.Clear());
        using var phone = rig.Seat(paired: false);
        Assert.Equal(DoorErrors.NotPaired, phone.Code("uis.phone.state"));
        Assert.Equal(DoorErrors.OtherClinic, phone.Code("uis.pair", Clinic(DoorRig.Clinic)));
        Assert.False(rig.Door.Store.HasPair);
        Assert.Equal(DoorErrors.OtherClinic, phone.Code("uis.phone.state"));
        rig.Door.Store.Pair(DoorRig.Clinic);
        Assert.Equal(DoorErrors.OtherClinic, phone.Code("uis.pair", Clinic(DoorRig.Other)));
        Assert.Null(phone.Code("uis.pair", Clinic(DoorRig.Clinic)));
        Assert.Equal(PhoneRig.Institution, PhoneRig.State(phone).GetProperty("institution").GetString());
    }

    private static IEnumerable<string?> Orders(DoorClient seat) =>
        seat.Data("phone.hostSay", PhoneRig.Say()).GetProperty("do").EnumerateArray().Select(o => o.GetProperty("k").GetString()).ToList();

    [Fact(DisplayName = "AC-20001.2 폰 연결하기: 짝을 맺은 사람만 켜고, 창에서 로그인하면 창이 닫히고 화면 없는 쪽이 켜진다")]
    public void TurnOn()
    {
        using var rig = new PhoneRig();
        using var person = rig.Door.Open();
        Assert.Equal(DoorErrors.NotPaired, person.Code("phone.host", Do("on")));
        Assert.Empty(rig.Browsers);
        person.Data("uis.pair", Clinic(DoorRig.Clinic));
        Assert.Equal("login", person.Data("phone.host", Do("on")).GetProperty("phase").GetString());
        Assert.True(Assert.Single(rig.Browsers).Window);

        // 로그인 소식은 짝을 맺기 앞에 온다
        using (var login = rig.Join())
        {
            Assert.True(login.Data("phone.hostSay", PhoneRig.Say("needed")).GetProperty("window").GetBoolean());
            Assert.Contains("close", Orders(login));
        }
        rig.End();
        Assert.Equal(2, rig.Browsers.Count);
        Assert.False(rig.Browsers[1].Window);
        using var hidden = rig.Join();
        hidden.Data("phone.hostSay", PhoneRig.Say());
        var view = person.Data("phone.host", Do("state"));
        Assert.True(view.GetProperty("on").GetBoolean());
        Assert.Equal("up", view.GetProperty("phase").GetString());
        // 도우미가 다시 켜져도 저절로 켜지게 적어 둔다: 의사랑 도우미 자료 폴더에
        Assert.True(File.Exists(Path.Combine(rig.Door.Temp, PhoneHostStateStore.FileName)));
        person.Data("phone.host", Do("pair"));
        Assert.Contains("pair", Orders(hidden));
    }

    [Fact(DisplayName = "AC-20001.2 의사랑 도우미의 브라우저는 /uis-phone만 열고, 비트 도우미는 그대로 /phone-host다")]
    public void Page()
    {
        var folder = PhoneHostBrowser.ProfileFolder(@"C:\없는 폴더\ErpAuto", "chrome");
        Assert.Equal(@"C:\없는 폴더\ErpAuto\phone-browser\chrome", folder);
        foreach (var window in new[] { true, false })
        {
            var uis = PhoneHostBrowser.Arguments(DoorRig.Table, folder, window, PhoneHostBrowser.UisPagePath);
            Assert.Contains(DoorRig.Table.Origin + "/uis-phone", uis);
            Assert.DoesNotContain("/phone-host", uis);
            Assert.DoesNotContain("remote-debugging", uis);
            Assert.Contains(DoorRig.Table.Origin + "/phone-host", PhoneHostBrowser.Arguments(DoorRig.Table, folder, window));
        }
    }

    [Fact(DisplayName = "AC-20001.3 짝 숫자는 도우미 창에 뜨고 거기서 [연결]을 눌러야만 짝이 남는다")]
    public void PairInWindow()
    {
        using var rig = new PhoneRig();
        using var seat = rig.Seat();
        using var phone = new FakePhone();
        rig.Window.Answer = _ => false;
        var args = phone.PairArgs();
        string Arg(string name) => args[name]!.GetValue<string>();
        var code = PairCode.Format(PairCode.Compute(Arg("link"), Arg("pcKey"), Arg("phoneKey"), Arg("signKey"), Arg("pcNonce")));
        Assert.False(seat.Data("phone.pair", args).GetProperty("paired").GetBoolean());
        Assert.Equal((code, "원장님 폰"), Assert.Single(rig.Window.Asked));
        Assert.Equal(0, seat.Data("phone.links").GetProperty("links").GetArrayLength());

        rig.Window.Answer = _ => true;
        Assert.True(seat.Data("phone.pair", phone.PairArgs()).GetProperty("paired").GetBoolean());
        var link = Assert.Single(seat.Data("phone.links").GetProperty("links").EnumerateArray());
        Assert.Equal(phone.Link, link.GetProperty("link").GetString());
        Assert.Equal("원장님 폰", link.GetProperty("label").GetString());
        seat.Data("phone.off", new JsonObject { ["link"] = phone.Link });
        Assert.Equal(0, seat.Data("phone.links").GetProperty("links").GetArrayLength());
    }

    [Fact(DisplayName = "AC-20001.3 짝 창이 떠 있는데 [병원 연결 지우기]를 하면 창이 닫히고, [연결]을 눌렀어도 짝을 짓지 않는다")]
    public void ForgetWhileAsking()
    {
        using var rig = new PhoneRig();
        using var seat = rig.Seat();
        using var phone = new FakePhone();
        var told = false;
        rig.Window.Answer = close =>
        {
            Assert.False(close());
            rig.Server.Forget();
            told = close();
            return true;
        };
        Assert.False(seat.Data("phone.pair", phone.PairArgs()).GetProperty("paired").GetBoolean());
        Assert.True(told);
        Assert.Empty(new PhoneLinkStore(rig.Door.Temp, rig.Door.Lock).Load());
    }

    [Fact(DisplayName = "AC-20001.5 짝은 의사랑 도우미 자료 폴더에 잠가 두고, [병원 연결 지우기]를 하면 늘 연결이 꺼지고 짝 · 받은 숫자가 사라진다")]
    public void Forget()
    {
        using var rig = new PhoneRig();
        using var seat = rig.Seat();
        using var phone = rig.Pair(seat);
        var file = Path.Combine(rig.Door.Temp, PhoneLinkStore.FileName);
        Assert.DoesNotContain(phone.Link, Encoding.UTF8.GetString(File.ReadAllBytes(file)));
        Assert.True(rig.Left(PhoneRig.Institution));
        var (_, job) = rig.Sheet(seat, Day, Day);

        Assert.True(rig.Server.Forget());
        Assert.False(rig.Server.Paired);
        Assert.Equal("off", rig.Server.Host.Do("state", null).Phase);
        Assert.Empty(new PhoneLinkStore(rig.Door.Temp, rig.Door.Lock).Load());
        Assert.Equal(DoorErrors.NotPaired, seat.Code("uis.phone.state"));
        Assert.Equal(DoorErrors.NotPaired, seat.Code("uis.phone.fill", phone.Approve(job, rig.Run.Clock.Now)));

        // 다른 병원으로 다시 맺어도 앞 병원의 짝 · 숫자로는 아무것도 못 한다
        rig.Door.Store.Pair(DoorRig.Other);
        rig.End();
        seat.Dispose();
        using var next = rig.Seat(paired: false);
        next.Data("uis.pair", Clinic(DoorRig.Other));
        var state = PhoneRig.State(next);
        Assert.Equal(DoorRig.Other.Substring(0, 20), state.GetProperty("institution").GetString());
        Assert.Equal(JsonValueKind.Null, state.GetProperty("sheet").ValueKind);
        Assert.Equal("E-PHONE-ERP-CHANGED", next.Code("uis.phone.fill", phone.Approve(job, rig.Run.Clock.Now)));
        Assert.Empty(rig.Run.Erp.Opens);
    }

    [Fact(DisplayName = "AC-20001.4 [늘 연결 끄기]를 하면 기다리던 받기도 그만두고 짝을 지운다")]
    public void TurnOff()
    {
        using var rig = new PhoneRig();
        using var person = rig.Door.Paired();
        using var seat = rig.Seat();
        using var phone = rig.Pair(seat);
        rig.Touch();
        PhoneRig.Nums(seat, Day, Day);
        Assert.Equal("off", person.Data("phone.host", Do("close")).GetProperty("phase").GetString());
        Assert.Equal(JsonValueKind.Null, PhoneRig.State(seat).GetProperty("pull").ValueKind);
        Assert.Equal(0, seat.Data("phone.links").GetProperty("links").GetArrayLength());
        rig.Rest();
        rig.Look();
        rig.Settle();
        Assert.Equal(0, rig.Run.Agent.Exports);
    }

    [Fact(DisplayName = "AC-20002.6 폰이 시킨 받기가 기다리거나 짝 창이 떠 있으면 새 판을 미루고, 카드가 상태만 묻는 것은 미루지 않는다")]
    public void HoldsUpdate()
    {
        using var rig = new PhoneRig();
        using var person = rig.Door.Paired();
        using var seat = rig.Seat();
        rig.Run.Clock.Now += TimeSpan.FromMinutes(6);
        Assert.Null(person.Code("phone.host", Do("state")));
        Assert.True(rig.Server.Free(TrayUpdate.QuietWeb));

        rig.Touch();
        var id = PhoneRig.Nums(seat, Day, Day);
        Assert.False(rig.Server.Free(TrayUpdate.QuietWeb));
        seat.Data("uis.phone.stop", PhoneRig.Id(id));
        Assert.True(Wait.For(() => rig.Server.Free(TrayUpdate.QuietWeb)));

        using var asked = new ManualResetEventSlim(false);
        using var go = new ManualResetEventSlim(false);
        rig.Window.Answer = _ => { asked.Set(); return go.Wait(10_000); };
        using var phone = new FakePhone();
        var paired = false;
        var pairing = new Thread(() => paired = seat.Data("phone.pair", phone.PairArgs()).GetProperty("paired").GetBoolean()) { IsBackground = true };
        pairing.Start();
        Assert.True(asked.Wait(10_000));
        Assert.False(rig.Server.Free(TrayUpdate.QuietWeb));
        Assert.False(rig.Server.Host.TryPause());
        go.Set();
        Assert.True(pairing.Join(10_000) && paired);
        Assert.True(Wait.For(() => rig.Server.Free(TrayUpdate.QuietWeb)));
    }

    [Theory(DisplayName = "AC-20002.6 새 판을 넘기기 바로 앞에 폰을 잇는 브라우저를 곱게 닫고, 못 넘기면 다시 켠다")]
    [InlineData(null, true, "pause hand")]
    [InlineData("E-AUTO-AGENT", true, "pause hand resume")]
    [InlineData(null, false, "pause")]
    public void PauseForUpdate(string? answer, bool pauses, string expected)
    {
        using var rig = new DoorRig();
        var site = new FakeSite();
        site.Release(UpdateKit.Release());
        var did = new List<string>();
        var exits = 0;
        using var tray = new TrayUpdate(new TrayUpdateParts
        {
            Current = UpdateKit.Installed,
            DataDir = Path.Combine(rig.Temp, "data"),
            AppDir = @"C:\없는 폴더\app",
            Transport = site,
            Key = UpdateKit.PublicKey,
            Now = () => rig.Rig.Clock.Now,
            Queue = rig.Queue,
            Hand = (_, _, _, _) => { did.Add("hand"); return answer; },
            Pause = () => { did.Add("pause"); return pauses; },
            Resume = () => did.Add("resume"),
            Exit = () => exits++,
        });
        rig.Rig.Clock.Now += TimeSpan.FromMinutes(10);
        tray.RunOnce();
        Assert.Equal(expected, string.Join(" ", did));
        Assert.Equal(expected == "pause hand" ? 1 : 0, exits);
        Assert.Equal(expected == "pause hand", tray.Applying);
    }

    [Fact(DisplayName = "AC-20002.6 로그인해 둔 ERP 창을 못 닫을 때면 폰을 잇는 브라우저도 닫지 않는다")]
    public void KeepWhileErpWaits()
    {
        using var rig = new DoorRig();
        rig.Rig.Store.Settings.Auto.Hour = 23;
        rig.Rig.Store.Settings.Auto.Days = new[] { 1, 2, 3, 4, 5, 6, 7 };
        var site = new FakeSite();
        site.Release(UpdateKit.Release());
        var did = new List<string>();
        using var tray = new TrayUpdate(new TrayUpdateParts
        {
            Current = UpdateKit.Installed,
            DataDir = Path.Combine(rig.Temp, "data"),
            AppDir = @"C:\없는 폴더\app",
            Transport = site,
            Key = UpdateKit.PublicKey,
            Now = () => rig.Rig.Clock.Now,
            Queue = rig.Queue,
            ErpOpen = () => true,
            Hand = (_, _, _, _) => { did.Add("hand"); return null; },
            Pause = () => { did.Add("pause"); return true; },
            Resume = () => did.Add("resume"),
        });
        rig.Rig.Clock.Now += TimeSpan.FromMinutes(10);
        tray.RunOnce();
        Assert.Empty(did);
    }
}
