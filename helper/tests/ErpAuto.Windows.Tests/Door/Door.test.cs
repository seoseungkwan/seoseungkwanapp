using System;
using System.IO;
using System.Linq;
using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Run;
using ErpAuto.Tray.Run.Door;
using ErpAuto.Windows.Tests.Agent;
using Precheck.Core.Protocol;
using Precheck.Windows.Serve;
using Precheck.Windows.Tests.Serve;
using Xunit;

namespace ErpAuto.Windows.Tests.Door;

// spec uis-helper TASK-3 REQ-18101 · 18102: 의사랑 도우미 창구와 병원 짝짓기
[Collection(DoorCollection.Name)]
public class DoorTests
{
    [Fact(DisplayName = "AC-18101.1 창구는 127.0.0.1에서만 듣고 표의 번호는 47614다")]
    public void Loopback()
    {
        using var rig = new DoorRig();
        Assert.Equal(IPAddress.Loopback, rig.Door.Endpoint!.Address);
        Assert.Equal(47614, DoorRig.Table.DirectPort);
        Assert.Equal(47614, new DoorServer(new DoorParts { Engine = rig.Rig.Engine, Queue = rig.Queue, Store = rig.Store, Idle = rig.Rig.Idle, QuietLock = rig.Lock }).Port);
    }

    [Fact(DisplayName = "AC-18101.1 웹앱이 아닌 Origin · 다른 Host · 다른 윈도 사용자는 받지 않는다")]
    public void Guards()
    {
        using var rig = new DoorRig();
        var (evil, evilHead) = WsClient.Open(rig.Port, DoorRig.Table, origin: "https://evil.example");
        using (evil) Assert.StartsWith("HTTP/1.1 403", evilHead);
        var (host, hostHead) = WsClient.Open(rig.Port, DoorRig.Table, host: "127.0.0.1:47613");
        using (host) Assert.DoesNotContain(" 101 ", hostHead);

        using var stranger = new DoorServer(new DoorParts { Engine = rig.Rig.Engine, Queue = rig.Queue, Store = rig.Store, Idle = rig.Rig.Idle, QuietLock = rig.Lock }, port: 0, sameUser: _ => false);
        stranger.Start();
        var (other, otherHead) = WsClient.Open(stranger.Endpoint!.Port, DoorRig.Table);
        using (other) Assert.Equal("", otherHead);
    }

    [Fact(DisplayName = "AC-18101.1 명령 표에 없는 말 · 비트 도우미 명령은 거절한다")]
    public void OnlyOurCommands()
    {
        using var rig = new DoorRig();
        using var web = rig.Paired();
        Assert.Equal("E-HELPER-UNKNOWN-COMMAND", web.Code("claim.month"));
        Assert.Equal("E-HELPER-BAD-MESSAGE", web.Code("uis.state", new JsonObject { ["more"] = 1 }));
    }

    [Fact(DisplayName = "AC-18101.2 둘째 연결은 E-BRIDGE-BUSY를 받고 닫히고 첫 연결은 그대로다")]
    public void SecondIsBusy()
    {
        using var rig = new DoorRig();
        using var web = rig.Paired();
        using var second = rig.Open();
        var text = second.RawText()!;
        Assert.Contains("\"id\":\"\"", text);
        Assert.Contains("E-BRIDGE-BUSY", text);
        Assert.True(second.ServerClosed());
        Assert.Equal(1, web.State().GetProperty("v").GetInt32());
    }

    [Fact(DisplayName = "AC-18101.3 hello는 의사랑 도우미의 판을 답한다(비트 도우미 판이 아님)")]
    public void HelloVersion()
    {
        using var rig = new DoorRig();
        using var web = rig.Open();
        var hello = web.Data("hello");
        Assert.Equal(TrayState.ProductVersion, hello.GetProperty("helperVersion").GetString());
        Assert.NotEqual(HelperVersion.Value, hello.GetProperty("helperVersion").GetString());
        Assert.Equal(DoorRig.Table.Protocol, hello.GetProperty("protocol").GetInt32());
        Assert.Equal("direct", hello.GetProperty("link").GetString());
        Assert.Equal(3, hello.EnumerateObject().Count());
    }

    [Fact(DisplayName = "AC-18101.4 비트 도우미와 창구 번호 · 잠금 이름이 겹치지 않는다")]
    public void ApartFromBit()
    {
        Assert.NotEqual(CommandTable.LoadEmbedded().DirectPort, DoorRig.Table.DirectPort);
        var ours = new[] { TrayGate.TrayMutex, TrayGate.ScheduleMutex, TrayGate.ShowEvent };
        Assert.DoesNotContain(SingleInstance.ServeName, ours);
        // 두 창구가 한 PC에서 함께 열린다
        using var rig = new DoorRig();
        using var bit = new DirectServer(CommandTable.LoadEmbedded(), _ => new Dispatcher(CommandTable.LoadEmbedded()), port: 0);
        bit.Start();
        Assert.True(bit.IsListening);
        Assert.NotNull(rig.Door.Endpoint);
    }

    [Fact(DisplayName = "AC-18102.1 처음 온 병원 값을 잠가서 기억하고 paired를 답한다")]
    public void FirstPair()
    {
        using var rig = new DoorRig();
        Assert.False(rig.Door.Paired);
        using (var web = rig.Open())
        {
            var answer = web.Data("uis.pair", new JsonObject { ["clinic"] = DoorRig.Clinic });
            Assert.True(answer.GetProperty("paired").GetBoolean());
        }
        Assert.True(rig.Door.Paired);
        var file = Path.Combine(rig.Temp, "store", "pair.dat");
        Assert.True(File.Exists(file));
        Assert.DoesNotContain(DoorRig.Clinic, File.ReadAllText(file));
        Assert.True(Wait.For(() => !rig.Door.Attached));
        using var again = rig.Paired();
        Assert.Null(again.Code("uis.state"));
    }

    [Fact(DisplayName = "AC-18102.2 다른 병원 값이면 E-UIS-OTHER-CLINIC이고 그 연결에서는 hello · uis.pair 말고 모두 같은 번호다")]
    public void OtherClinic()
    {
        using var rig = new DoorRig();
        rig.Store.Pair(DoorRig.Clinic);
        rig.Store.Save("people", 0, 1, "AAAA");
        using var web = rig.Open();
        Assert.Equal("E-UIS-OTHER-CLINIC", web.Code("uis.pair", new JsonObject { ["clinic"] = DoorRig.Other }));
        foreach (var cmd in new[] { "uis.state", "uis.store.list", "uis.pull.start", "uis.erp.codes", "uis.erp.stop", "uis.erp.window" })
            Assert.Equal("E-UIS-OTHER-CLINIC", web.Code(cmd));
        Assert.Equal("E-UIS-OTHER-CLINIC", web.Code("uis.store.load", new JsonObject { ["name"] = "people" }));
        Assert.Null(web.Code("hello"));
        Assert.Equal(DoorRig.Clinic, rig.Store.Clinic);
        // 맞는 병원으로 다시 짝을 맺으면 된다
        Assert.Null(web.Code("uis.pair", new JsonObject { ["clinic"] = DoorRig.Clinic }));
        Assert.Null(web.Code("uis.state"));
        // 맺은 연결이라도 다른 값을 부르면 다시 막힌다
        web.Call("uis.pair", new JsonObject { ["clinic"] = DoorRig.Other });
        Assert.Equal("E-UIS-OTHER-CLINIC", web.Code("uis.state"));
    }

    [Fact(DisplayName = "AC-18102.3 짝을 맺지 않은 연결은 E-UIS-NOT-PAIRED다")]
    public void NotPaired()
    {
        using var rig = new DoorRig();
        rig.Store.Pair(DoorRig.Clinic);
        using var web = rig.Open();
        Assert.Null(web.Code("hello"));
        foreach (var cmd in new[] { "uis.state", "uis.store.list", "uis.pull.start", "uis.erp.codes" }) Assert.Equal("E-UIS-NOT-PAIRED", web.Code(cmd));
        Assert.Equal(0, rig.Pipes);
    }

    [Fact(DisplayName = "AC-18102.3 앞 연결이 맺은 짝은 다음 연결로 넘어가지 않는다")]
    public void PairIsPerConnection()
    {
        using var rig = new DoorRig();
        using (rig.Paired()) { }
        Assert.True(Wait.For(() => !rig.Door.Attached));
        using var web = rig.Open();
        Assert.Equal("E-UIS-NOT-PAIRED", web.Code("uis.state"));
    }

    [Fact(DisplayName = "AC-18102.4 [병원 연결 지우기]는 짝과 이 PC 자료를 함께 지우고 ERP 코드 · 시간표는 그대로 둔다")]
    public void Forget()
    {
        using var rig = new DoorRig();
        rig.Rig.Store.Settings.CodesJson = "{\"v\":1,\"counts\":{\"manual\":[\"MM1\"]}}";
        using var web = rig.Paired();
        rig.Store.Save("m-2026-12", 0, 1, "AAAA");
        web.Call("uis.quiet.done", new JsonObject { ["ok"] = true });
        Assert.True(web.State().GetProperty("quiet").GetProperty("on").GetBoolean());

        Assert.True(rig.Door.Forget());

        Assert.False(rig.Door.Paired);
        Assert.Empty(Directory.GetFileSystemEntries(Path.Combine(rig.Temp, "store")));
        // 열려 있던 연결도 짝부터 다시 맺어야 한다(앞 병원 자료를 새로 쓰지 못하게)
        Assert.Equal("E-UIS-NOT-PAIRED", web.Code("uis.state"));
        Assert.Contains("MM1", rig.Rig.Store.Settings.CodesJson);
        Assert.True(rig.Rig.Store.Settings.Auto.On);
        // 다른 병원이 새로 짝을 맺을 수 있고, 저절로 올리기 표시도 처음부터다
        Assert.Null(web.Code("uis.pair", new JsonObject { ["clinic"] = DoorRig.Other }));
        Assert.False(web.State().GetProperty("quiet").GetProperty("on").GetBoolean());
    }

    [Fact(DisplayName = "AC-18102.4 도는 불러오기가 있으면 멈추고 닫는다")]
    public void ForgetStopsPull()
    {
        using var rig = new DoorRig(driver: new FakeDriver { SheetBlocks = true });
        using var web = rig.Paired();
        web.Sheet(web.Start());
        Assert.True(rig.Driver.Blocking.Wait(10_000));
        Assert.True(rig.Door.Forget());
        Assert.True(Wait.For(() => !rig.Rig.Engine.Busy));
        Assert.True(rig.Driver.SawCancel);
    }

    [Fact(DisplayName = "AC-18101.1 명령 말고는 아무것도 기록하지 않는다(기록 파일이 생기지 않음)")]
    public void NoLog()
    {
        using var rig = new DoorRig();
        using (var web = rig.Paired()) web.State();
        Assert.Empty(rig.Rig.Store.Lines);
        Assert.Equal(new[] { "pair.dat" }, Directory.GetFiles(Path.Combine(rig.Temp, "store")).Select(Path.GetFileName));
    }
}
