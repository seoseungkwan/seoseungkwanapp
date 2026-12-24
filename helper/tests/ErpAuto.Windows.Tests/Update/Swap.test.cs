using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Pipes;
using System.Reflection;
using System.Text;
using System.Threading.Tasks;
using ErpAuto.Agent;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Run;
using ErpAuto.Windows.Tests.Agent;
using ErpAuto.Windows.Tests.Door;
using Xunit;
using TrayPipe = ErpAuto.Tray.Run.AgentPipe;
using WorkerPipe = ErpAuto.Agent.AgentPipe;

namespace ErpAuto.Windows.Tests.Update;

/// <summary>일꾼이 받은 새 판을 스스로 다시 보고 바꾸기(spec uis-helper REQ-18116, erp-auto AC-17018.3 · .4)</summary>
public class SwapTests
{
    [Fact(DisplayName = "AC-18116.1 옛 판 · 같은 판 · 비트 도우미 zip · 판이 알림과 다른 zip · 서명이 다른 zip은 받지 않고 아무것도 바꾸지 않는다")]
    public void Refuses()
    {
        using var pc = new FakeInstall();
        var before = pc.Photo(pc.Root);
        string? Try(AgentRequest request)
        {
            var swap = pc.Swap();
            var code = swap.Stage(request);
            Assert.False(swap.Staged);
            return code;
        }

        var next = UpdateKit.Release();
        Assert.Equal(AutoErrors.UpdateOld, Try(UpdateKit.Request(UpdateKit.Release("1.0.6"), "1.0.6")));
        Assert.Equal(AutoErrors.UpdateOld, Try(UpdateKit.Request(UpdateKit.Release(UpdateKit.Installed), UpdateKit.Installed)));
        Assert.Equal(AutoErrors.UpdateProduct, Try(UpdateKit.Request(UpdateKit.Zip(("app/PrecheckHelper.exe", UpdateKit.Exe("PrecheckHelper", UpdateKit.Next))))));
        // 이름만 우리 것이고 속은 다른 프로그램
        Assert.Equal(AutoErrors.UpdateProduct, Try(UpdateKit.Request(UpdateKit.Zip(
            ("app/ErpAuto.exe", UpdateKit.Exe("PrecheckHelper", UpdateKit.Next)), ("app/ErpAutoAgent.exe", UpdateKit.Exe("ErpAutoAgent", UpdateKit.Next))))));
        // 옛 판을 새 판이라고 함 · 트레이와 일꾼의 판이 다름
        Assert.Equal(AutoErrors.UpdateBad, Try(UpdateKit.Request(UpdateKit.Release("1.0.6"), "9.9.9")));
        Assert.Equal(AutoErrors.UpdateBad, Try(UpdateKit.Request(UpdateKit.Release(UpdateKit.Next, "1.0.6"))));
        // 남의 열쇠 · 해시 다름 · base64 아님
        Assert.Equal(AutoErrors.UpdateBad, Try(UpdateKit.Request(next, sig: UpdateKit.Sign(next, stranger: true))));
        Assert.Equal(AutoErrors.UpdateBad, Try(UpdateKit.Request(next, sha: new string('0', 64))));
        var broken = UpdateKit.Request(next);
        broken.Zip = "??";
        Assert.Equal(AutoErrors.UpdateBad, Try(broken));

        Assert.Equal(before, pc.Photo(pc.Root));
        Assert.False(Directory.Exists(Path.Combine(pc.App, UpdateSwap.StagingFolder)));
        Assert.Empty(pc.Did);
    }

    [Fact(DisplayName = "AC-18116.1 트레이가 끝나기를 기다린 뒤 파일을 갈고 트레이를 켠다. 준비 신호가 오면 끝이고 옛 파일은 다음에 일꾼이 켜질 때 지운다")]
    public void Swaps()
    {
        using var pc = new FakeInstall();
        pc.Started = () => pc.Ready = true;
        var swap = pc.Swap();
        Assert.Null(swap.Stage(UpdateKit.Request(UpdateKit.Release())));
        Assert.True(swap.Staged);
        Assert.Equal("old core", File.ReadAllText(Path.Combine(pc.App, "ErpAuto.Core.dll")));

        Assert.True(swap.Apply());

        Assert.Equal(new[] { "gone:old core", "start:core " + UpdateKit.Next }, pc.Did);
        Assert.Equal("new " + UpdateKit.Next, File.ReadAllText(Path.Combine(pc.App, "New.dll")));
        Assert.Equal(UpdateKit.Next + ".0", AssemblyName.GetAssemblyName(Path.Combine(pc.App, "ErpAuto.exe")).Version!.ToString());
        Assert.False(Directory.Exists(Path.Combine(pc.App, UpdateSwap.StagingFolder)));
        Assert.Equal("old core", File.ReadAllText(Path.Combine(pc.App, "ErpAuto.Core.dll.old")));
        UpdateSwap.CleanUp(pc.App);
        Assert.Empty(Directory.GetFiles(pc.App, "*.old"));
        Assert.Equal("core " + UpdateKit.Next, File.ReadAllText(Path.Combine(pc.App, "ErpAuto.Core.dll")));
        // zip에 없는 파일은 그대로 두고, 설치 파일(app\ 밖)은 풀지 않는다
        Assert.Equal("old other", File.ReadAllText(Path.Combine(pc.App, "Other.dll")));
        Assert.False(File.Exists(Path.Combine(pc.App, "설치.cmd")));
    }

    [Theory(DisplayName = "AC-18116.5 바꿔도 되돌려도 설정 · 코드 · 시간표 · 이 PC 자료 폴더는 손대지 않는다")]
    [InlineData(true)]
    [InlineData(false)]
    public void DataStays(bool ready)
    {
        using var pc = new FakeInstall { Ready = ready };
        var before = pc.Photo(pc.Data);
        var swap = pc.Swap();
        Assert.Null(swap.Stage(UpdateKit.Request(UpdateKit.Release())));
        Assert.Equal(ready, swap.Apply());
        Assert.Equal(before, pc.Photo(pc.Data));
    }

    [Fact(DisplayName = "AC-18116.4 정한 때 안에 준비 신호가 없으면 새 트레이를 끄고 앞 판으로 되돌려 다시 켠다")]
    public void RollsBack()
    {
        using var pc = new FakeInstall();
        var before = pc.Photo(pc.Root);
        var swap = pc.Swap();
        Assert.Null(swap.Stage(UpdateKit.Request(UpdateKit.Release())));

        Assert.False(swap.Apply());

        Assert.Equal(new[] { "gone:old core", "start:core " + UpdateKit.Next, "kill", "start:old core" }, pc.Did);
        Assert.Equal(before, pc.Photo(pc.Root));
    }

    [Fact(DisplayName = "AC-18116.4 바꾸는 중에 파일이 잡혀 있으면 바꾼 것을 모두 되돌리고 앞 트레이를 켠다")]
    public void RollsBackHalfway()
    {
        using var pc = new FakeInstall();
        var before = pc.Photo(pc.Root);
        var swap = pc.Swap();
        Assert.Null(swap.Stage(UpdateKit.Request(UpdateKit.Release())));
        // zip 차례에서 뒤쪽 파일을 잡아, 앞쪽을 바꾼 뒤에 막히게 한다
        using (File.Open(Path.Combine(pc.App, "ErpAutoAgent.exe"), FileMode.Open, FileAccess.Read, FileShare.Read)) Assert.False(swap.Apply());
        Assert.Equal("start:old core", pc.Did[pc.Did.Count - 1]);
        Assert.Equal(before, pc.Photo(pc.Root));
    }

    [Fact(DisplayName = "AC-18116.4 넘긴 트레이가 끝나지 않으면 끄고 나서 바꾼다(두 판이 함께 돌지 않음)")]
    public void KillsStuckTray()
    {
        using var pc = new FakeInstall { Ready = true, TrayGone = () => false };
        var swap = pc.Swap();
        Assert.Null(swap.Stage(UpdateKit.Request(UpdateKit.Release())));
        Assert.True(swap.Apply());
        Assert.Equal(new[] { "gone:old core", "kill", "start:core " + UpdateKit.Next }, pc.Did);
    }

    private sealed class PowerCut : Exception { }

    [Fact(DisplayName = "AC-18116.4 파일을 가는 어느 순간에 PC가 꺼져도 두 exe는 늘 제자리에 있고 다음 일꾼이 모두 옛것으로 되돌린다. 일꾼은 끝에서 둘째, 트레이는 맨 끝에 간다")]
    public void PowerCutAnywhere()
    {
        for (var cut = 0; cut < 4; cut++)
        {
            using var pc = new FakeInstall();
            var before = pc.Photo(pc.App);
            var put = new List<string>();
            pc.Putting = name =>
            {
                Assert.True(File.Exists(Path.Combine(pc.App, "ErpAuto.exe")) && File.Exists(Path.Combine(pc.App, "ErpAutoAgent.exe")));
                if (put.Count == cut) throw new PowerCut();
                put.Add(name);
            };
            var swap = pc.Swap();
            Assert.Null(swap.Stage(UpdateKit.Request(UpdateKit.Release())));
            Assert.Throws<PowerCut>(() => swap.Apply());
            Assert.Equal("old tray", File.ReadAllText(Path.Combine(pc.App, "ErpAuto.exe")));
            Assert.Equal(cut == 3, put.Contains("ErpAutoAgent.exe"));
            UpdateSwap.CleanUp(pc.App);
            // 새로 생긴 dll 하나는 남아도 아무도 읽지 않는다
            File.Delete(Path.Combine(pc.App, "New.dll"));
            Assert.Equal(before, pc.Photo(pc.App));
        }
    }

    [Fact(DisplayName = "AC-18116.4 바꾸는 중에 꺼진 PC: 다음에 일꾼이 켜질 때 두 판이 섞이지 않게 모두 옛것으로 되돌린다")]
    public void CleansUpHalfway()
    {
        using var pc = new FakeInstall();
        var before = pc.Photo(pc.Root);
        // 하나는 바꿨고, 하나는 옛 이름만 바뀌었고, 나머지는 푼 자리에 남음
        File.Move(Path.Combine(pc.App, "ErpAuto.exe"), Path.Combine(pc.App, "ErpAuto.exe.old"));
        FakeInstall.Put(pc.App, "ErpAuto.exe", "new tray");
        File.Move(Path.Combine(pc.App, "ErpAuto.Core.dll"), Path.Combine(pc.App, "ErpAuto.Core.dll.old"));
        FakeInstall.Put(Path.Combine(pc.App, UpdateSwap.StagingFolder), "ErpAuto.Core.dll", "new core");
        UpdateSwap.CleanUp(pc.App);
        Assert.Equal(before, pc.Photo(pc.Root));
        Assert.False(Directory.Exists(Path.Combine(pc.App, UpdateSwap.StagingFolder)));
    }

    [Fact(DisplayName = "AC-18116.4 다 바꾼 뒤 남은 옛 파일(그때 쓰는 중이던 일꾼 자신)은 다음에 일꾼이 켜질 때 지운다")]
    public void CleansUpAfter()
    {
        using var pc = new FakeInstall();
        var before = pc.Photo(pc.Root);
        FakeInstall.Put(pc.App, "ErpAutoAgent.exe.old", "older agent");
        Directory.CreateDirectory(Path.Combine(pc.App, UpdateSwap.StagingFolder));
        UpdateSwap.CleanUp(pc.App);
        Assert.Equal(before, pc.Photo(pc.Root));
        Assert.False(Directory.Exists(Path.Combine(pc.App, UpdateSwap.StagingFolder)));
    }
}

/// <summary>관으로 새 판 넘기기: 진짜 관 + 진짜 일꾼 말하기(erp-auto AC-17018.3)</summary>
[Collection(DoorCollection.Name)]
public class HandOverTests
{
    private const string Install = @"C:\Program Files\Seoseungkwan\ErpAuto";

    private sealed class Wire : IDisposable
    {
        private readonly string temp = AgentKit.NewTemp();
        private readonly NamedPipeServerStream server;
        public readonly AgentClient Tray;
        public readonly TrayPipe Pipe;
        public readonly Task Served;

        public Wire(UpdateSwap? swap, FakeDriver? driver = null)
        {
            var name = "erpauto-update-" + Guid.NewGuid().ToString("N");
            server = WorkerPipe.Create(name, AgentKit.Me);
            var waiting = server.WaitForConnectionAsync();
            var client = new NamedPipeClientStream(".", name, PipeDirection.InOut, PipeOptions.Asynchronous);
            client.Connect(5000);
            waiting.GetAwaiter().GetResult();
            Pipe = new TrayPipe(client, Path.Combine(Install, "ErpAutoAgent.exe"), "S-1-5-32-544");
            Tray = new AgentClient(() => Pipe, () => { }, Install);
            var options = new AgentOptions(driver ?? new FakeDriver(), AgentKit.Folders(temp))
            {
                Update = swap,
                Reader = AgentKit.FakeReader,
                Today = () => AgentKit.Today,
                TakeLock = () => new MemoryStream(),
            };
            Served = Task.Factory.StartNew(() => new AgentSession(server, options).Run(), TaskCreationOptions.LongRunning);
        }

        public bool Ended() => Served.Wait(10_000);

        public void Dispose()
        {
            Pipe.Dispose();
            server.Dispose();
            Ended();
            AgentKit.Wipe(temp);
        }
    }

    private static string? Hand(AgentClient tray, byte[] zip, string version = UpdateKit.Next) =>
        tray.HandUpdate(version, UpdateKit.Sha(zip), UpdateKit.Sign(zip), zip);

    [Fact(DisplayName = "AC-18116.1 트레이가 넘긴 큰 zip(20MB 가까이)을 일꾼이 받아 확인하고 말하기를 끝낸다")]
    public void BigZip()
    {
        using var pc = new FakeInstall();
        var noise = new byte[18 * 1024 * 1024];
        new Random(1).NextBytes(noise);
        var zip = UpdateKit.Zip(("app/ErpAuto.exe", UpdateKit.Exe("ErpAuto", UpdateKit.Next)), ("app/ErpAutoAgent.exe", UpdateKit.Exe("ErpAutoAgent", UpdateKit.Next)), ("app/Big.dll", noise));
        var swap = pc.Swap();
        using var wire = new Wire(swap);
        Assert.Null(Hand(wire.Tray, zip));
        Assert.True(wire.Ended());
        Assert.True(swap.Staged);
    }

    [Fact(DisplayName = "AC-18116.1 받지 않은 까닭 번호가 트레이로 돌아온다")]
    public void RefusalComesBack()
    {
        using var pc = new FakeInstall();
        var swap = pc.Swap();
        using var wire = new Wire(swap);
        Assert.Equal(AutoErrors.UpdateOld, Hand(wire.Tray, UpdateKit.Release("1.0.6"), "1.0.6"));
        Assert.False(swap.Staged);
    }

    [Fact(DisplayName = "AC-18116.1 새 판을 받지 않는 일꾼(시험 · 옛 판)은 E-AUTO-PIPE-BAD다")]
    public void NotAllowed()
    {
        using var wire = new Wire(null);
        Assert.Equal(AutoErrors.PipeBad, Hand(wire.Tray, Encoding.ASCII.GetBytes("zip")));
    }

    [Fact(DisplayName = "AC-18116.3 일꾼이 엑셀을 받는 중이면 새 판을 E-AUTO-BUSY로 거절한다")]
    public void BusyAgent()
    {
        using var pc = new FakeInstall();
        var driver = new FakeDriver { BlockOn = 1 };
        var swap = pc.Swap();
        using var wire = new Wire(swap, driver);
        PipeLine.Write(wire.Pipe.Stream, AgentMessages.Request(500, AgentCommand.Export, AgentKit.Day));
        Assert.True(driver.Blocking.Wait(10_000));
        Assert.Equal(AutoErrors.Busy, Hand(wire.Tray, UpdateKit.Release()));
        Assert.False(swap.Staged);
    }

    [Fact(DisplayName = "AC-18116.1 새 판이 아닌 말은 지금처럼 256KiB를 넘으면 관을 끊는다(AC-17003.7)")]
    public void LongLineStillCuts()
    {
        using var pc = new FakeInstall();
        using var wire = new Wire(pc.Swap());
        PipeLine.Write(wire.Pipe.Stream, "{\"v\":1,\"id\":3,\"cmd\":\"check\",\"x\":\"" + new string('a', PipeLine.RequestMax) + "\"}");
        Assert.True(wire.Ended());
    }

    [Fact(DisplayName = "AC-18116.1 상대가 설치한 일꾼이 아니면 새 판을 보내지 않는다")]
    public void WrongPeer()
    {
        using var stream = new MemoryStream();
        var pipe = new TrayPipe(stream, @"C:\Temp\ErpAutoAgent.exe", "S-1-5-32-544");
        var tray = new AgentClient(() => pipe, () => { }, Install);
        Assert.Equal(AutoErrors.PipePeer, Hand(tray, Encoding.ASCII.GetBytes("zip")));
        Assert.False(stream.CanRead);
        Assert.Empty(stream.ToArray());
    }
}
