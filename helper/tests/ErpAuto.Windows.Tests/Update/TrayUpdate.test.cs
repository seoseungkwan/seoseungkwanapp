using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using ErpAuto.Agent;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Run.Update;
using ErpAuto.Windows.Tests.Door;
using Precheck.Windows.Update;
using Xunit;

namespace ErpAuto.Windows.Tests.Update;

/// <summary>트레이의 새 판 알아보기 · 넘기기(spec uis-helper REQ-18116)</summary>
[Collection(DoorCollection.Name)]
public class TrayUpdateTests
{
    private sealed class Pc : IDisposable
    {
        public readonly DoorRig Rig;
        public readonly FakeSite Site = new();
        /// <summary>일꾼에게 넘긴 것: 판 · 해시 · zip 크기</summary>
        public readonly List<string> Handed = new();
        /// <summary>일꾼의 답 번호. null = 받음</summary>
        public string? Answer;
        public int Exits;
        public string Data => Path.Combine(Rig.Temp, "data");
        /// <summary>설치 폴더의 app(일꾼이 새 판을 풀어 두는 자리가 그 안에 있음)</summary>
        public string App = @"C:\없는 폴더\app";
        /// <summary>넘기는 중에 PC가 꺼진 흉내</summary>
        public bool Dies;
        private TrayUpdate? update;

        public Pc()
        {
            Rig = new DoorRig(p => p.Update = () => (UpdateKit.Installed, update?.Applying ?? false));
        }

        /// <summary>트레이를 (다시) 켠 것</summary>
        public TrayUpdate Tray() => update = new TrayUpdate(new TrayUpdateParts
        {
            Current = UpdateKit.Installed,
            DataDir = Data,
            AppDir = App,
            Transport = Site,
            Key = UpdateKit.PublicKey,
            Now = () => Rig.Rig.Clock.Now,
            Queue = Rig.Queue,
            Free = () => Rig.Door.Free(TrayUpdate.QuietWeb),
            Hand = (version, sha, sig, zip) =>
            {
                Assert.True(update!.Applying);
                Handed.Add(version + " " + sha + " " + zip.Length);
                if (Dies) throw new IOException();
                return Answer;
            },
            Exit = () => Exits++,
            StartWait = TimeSpan.FromMilliseconds(300),
        });

        public UpdateStep Later(TrayUpdate tray, double hours)
        {
            Rig.Rig.Clock.Now += TimeSpan.FromHours(hours);
            return tray.RunOnce();
        }

        /// <summary>켜진 지 10분 뒤(처음 보기는 2분 뒤부터)</summary>
        public UpdateStep Check(TrayUpdate tray) => Later(tray, 1 / 6.0);

        public void Dispose()
        {
            update?.Dispose();
            Rig.Dispose();
        }
    }

    [Fact(DisplayName = "AC-18116.1 아직 릴리스가 없으면(알림 파일 404) 아무 일도 없고, 6시간 뒤 다시 본다")]
    public void NoReleaseYet()
    {
        using var pc = new Pc();
        var tray = pc.Tray();
        Assert.Equal(UpdateStep.Failed, pc.Check(tray));
        Assert.Equal(new[] { UpdateKit.ManifestUrl }, pc.Site.Asked);
        Assert.Equal(UpdateStep.NotDue, pc.Check(tray));
        Assert.Single(pc.Site.Asked);
        Assert.Equal(UpdateStep.Failed, pc.Later(tray, 6));
        Assert.Equal(2, pc.Site.Asked.Count);
        Assert.Empty(pc.Handed);
        Assert.Equal(0, pc.Exits);
        Assert.False(tray.Applying);
    }

    [Fact(DisplayName = "AC-18116.1 새 판이면 받아 확인해 일꾼에게 넘기고 트레이는 끝난다. 그 뒤 회차는 시작하지 않는다")]
    public void HandsOver()
    {
        using var pc = new Pc();
        var zip = UpdateKit.Release();
        pc.Site.Release(zip);
        var tray = pc.Tray();
        Assert.Equal(UpdateStep.Updated, pc.Check(tray));
        Assert.Equal(new[] { UpdateKit.ManifestUrl, UpdateKit.ZipUrl(UpdateKit.Next) }, pc.Site.Asked);
        Assert.Equal(new[] { "1.2.0 " + UpdateKit.Sha(zip) + " " + zip.Length }, pc.Handed);
        Assert.Equal(1, pc.Exits);
        Assert.False(pc.Rig.Queue.TryStart(_ => { }, TimeSpan.FromMilliseconds(100)));
        using var web = pc.Rig.Paired();
        Assert.True(web.State().GetProperty("update").GetProperty("applying").GetBoolean());
        Assert.Equal(AutoErrors.Busy, web.Code("uis.pull.start"));
    }

    [Fact(DisplayName = "AC-18116.1 같은 판이면 받지 않고, 비트 도우미의 알림 파일이 와도 받지 않는다")]
    public void NotOurs()
    {
        using var pc = new Pc();
        pc.Site.Release(UpdateKit.Release("1.1.0"), "1.1.0");
        var tray = pc.Tray();
        Assert.Equal(UpdateStep.NoUpdate, pc.Check(tray));
        var bit = Encoding.UTF8.GetString(UpdateKit.Manifest(UpdateKit.Release())).Replace("download/uis-helper-v", "download/helper-v").Replace("/uis-helper-1", "/precheck-helper-1");
        pc.Site.Files[UpdateKit.ManifestUrl] = Encoding.UTF8.GetBytes(bit);
        Assert.Equal(UpdateStep.Failed, pc.Later(tray, 6));
        Assert.Equal(2, pc.Site.Asked.Count);
        Assert.Empty(pc.Handed);
    }

    [Fact(DisplayName = "AC-18116.3 회차 · 불러오기 중이면 바꾸지 않고, 끝난 뒤에 다시 받지 않고 바꾼다")]
    public void WaitsForRun()
    {
        using var pc = new Pc();
        pc.Site.Release(UpdateKit.Release());
        var tray = pc.Tray();
        using var end = new ManualResetEventSlim(false);
        Assert.True(pc.Rig.Queue.TryStart(e => e.RunPull(() => end.Wait(10_000)), TimeSpan.FromSeconds(5)));
        Assert.Equal(UpdateStep.Busy, pc.Check(tray));
        Assert.Empty(pc.Handed);
        Assert.False(tray.Applying);
        end.Set();
        Assert.True(pc.Rig.Queue.Flush(TimeSpan.FromSeconds(5)));
        Assert.Equal(UpdateStep.Updated, pc.Check(tray));
        Assert.Single(pc.Handed);
        Assert.Equal(2, pc.Site.Asked.Count);
    }

    [Fact(DisplayName = "AC-18116.6 웹앱이 붙어 있어도 5분 동안 상태 읽기뿐이면 새 판으로 바꾸고, 그 사이 다른 명령이 있으면 미룬다")]
    public void AttachedWeb()
    {
        using var pc = new Pc();
        pc.Site.Release(UpdateKit.Release());
        var tray = pc.Tray();
        using var web = pc.Rig.Paired();

        pc.Rig.Rig.Clock.Now += TimeSpan.FromMinutes(4);
        web.Data("uis.store.list");
        Assert.Equal(UpdateStep.Busy, pc.Later(tray, 4 / 60.0));
        web.Data("uis.store.list");
        Assert.Equal(UpdateStep.Busy, pc.Later(tray, 4 / 60.0));
        Assert.Empty(pc.Handed);

        web.State();
        Assert.Equal(UpdateStep.Updated, pc.Later(tray, 1.01 / 60));
        Assert.Single(pc.Handed);
    }

    [Fact(DisplayName = "AC-18116.6 웹앱이 막 붙었으면 5분은 기다리고, 붙은 것이 없으면 기다리지 않는다")]
    public void JustAttached()
    {
        using var pc = new Pc();
        Assert.True(pc.Rig.Door.Free(TrayUpdate.QuietWeb));
        using var web = pc.Rig.Paired();
        Assert.False(pc.Rig.Door.Free(TrayUpdate.QuietWeb));
        pc.Rig.Rig.Clock.Now += TimeSpan.FromMinutes(5);
        web.State();
        Assert.True(pc.Rig.Door.Free(TrayUpdate.QuietWeb));
    }

    [Fact(DisplayName = "AC-18116.4 넘긴 뒤 앞 판으로 되돌아왔으면 그 판은 다시 받지 않고, 더 새 판은 받는다")]
    public void NeverAgain()
    {
        using var before = new Pc();
        before.Site.Release(UpdateKit.Release());
        Assert.Equal(UpdateStep.Updated, before.Check(before.Tray()));

        // 일꾼이 되돌려 앞 판 트레이가 같은 자료 폴더로 다시 켜졌다
        using var pc = new Pc();
        Directory.CreateDirectory(pc.Data);
        foreach (var file in Directory.GetFiles(before.Data)) File.Copy(file, Path.Combine(pc.Data, Path.GetFileName(file)));
        TrayUpdate.SayReady(pc.Data, UpdateKit.Installed);
        pc.Site.Release(UpdateKit.Release());
        var tray = pc.Tray();
        for (var day = 0; day < 3; day++) Assert.Equal(UpdateStep.Skipped, pc.Later(tray, 25));
        Assert.DoesNotContain(UpdateKit.ZipUrl(UpdateKit.Next), pc.Site.Asked);
        Assert.Empty(pc.Handed);

        pc.Site.Release(UpdateKit.Release("1.2.1"), "1.2.1");
        Assert.Equal(UpdateStep.Updated, pc.Later(tray, 6));
    }

    /// <summary>새 판을 넘긴 PC가 꺼졌다 켜져 앞 판 트레이가 다시 켜진 것. after = 켜지기 앞에 설치 폴더에서 벌어진 일</summary>
    private static UpdateStep NextBoot(Action<FakeInstall> after, bool dies = false)
    {
        using var install = new FakeInstall();
        using var pc = new Pc { App = install.App, Dies = dies };
        pc.Site.Release(UpdateKit.Release());
        Assert.Equal(dies ? UpdateStep.Busy : UpdateStep.Updated, pc.Check(pc.Tray()));
        after(install);
        using var next = new Pc { App = install.App };
        Directory.CreateDirectory(next.Data);
        foreach (var file in Directory.GetFiles(pc.Data, "update-tried*")) File.Copy(file, Path.Combine(next.Data, Path.GetFileName(file)));
        next.Site.Release(UpdateKit.Release());
        var step = next.Later(next.Tray(), 25);
        Assert.Equal(step == UpdateStep.Updated ? 1 : 0, next.Handed.Count);
        return step;
    }

    [Fact(DisplayName = "AC-18116.4 넘긴 뒤 바꾸기 앞이나 도중에 PC가 꺼졌으면 되돌아온 판이 아니므로 다시 받고, 정말 되돌린 판은 다시 받지 않는다")]
    public void PowerCutIsNotRollback()
    {
        // 풀어만 두고 꺼짐
        Assert.Equal(UpdateStep.Updated, NextBoot(i => Assert.Null(i.Swap().Stage(UpdateKit.Request(UpdateKit.Release())))));
        // 파일 하나를 갈다가 꺼짐
        Assert.Equal(UpdateStep.Updated, NextBoot(i =>
        {
            Assert.Null(i.Swap().Stage(UpdateKit.Request(UpdateKit.Release())));
            File.Move(Path.Combine(i.App, "ErpAutoAgent.exe"), Path.Combine(i.App, "ErpAutoAgent.exe.old"));
            File.Move(Path.Combine(i.App, TrayUpdate.StagingFolder, "ErpAutoAgent.exe"), Path.Combine(i.App, "ErpAutoAgent.exe"));
        }));
        // 일꾼의 답을 듣기 앞에 꺼짐
        Assert.Equal(UpdateStep.Updated, NextBoot(_ => { }, dies: true));

        // 바꿨는데 새 트레이가 준비되지 않아 되돌림
        Assert.Equal(UpdateStep.Skipped, NextBoot(i =>
        {
            var swap = i.Swap();
            Assert.Null(swap.Stage(UpdateKit.Request(UpdateKit.Release())));
            Assert.False(swap.Apply());
        }));
        // 되돌렸는데 새 파일이 쓰는 중이라 푼 자리에 남음
        Assert.Equal(UpdateStep.Skipped, NextBoot(i => FakeInstall.Put(Path.Combine(i.App, TrayUpdate.StagingFolder), "ErpAuto.exe.bad", "new tray")));
        Assert.Equal(UpdateSwap.StagingFolder, TrayUpdate.StagingFolder);
    }

    [Theory(DisplayName = "AC-18116.4 일꾼이 받지 않으면 트레이는 끝나지 않고 그대로 돌고, 다음에 다시 넘길 수 있다")]
    [InlineData(AutoErrors.UpdateBad, UpdateStep.RolledBack)]
    [InlineData(AutoErrors.UpdateOld, UpdateStep.RolledBack)]
    [InlineData(AutoErrors.Busy, UpdateStep.Busy)]
    [InlineData(AutoErrors.Agent, UpdateStep.Busy)]
    public void Refused(string code, UpdateStep step)
    {
        using var pc = new Pc { Answer = code };
        pc.Site.Release(UpdateKit.Release());
        var tray = pc.Tray();
        Assert.Equal(step, pc.Check(tray));
        Assert.Equal(0, pc.Exits);
        Assert.False(tray.Applying);
        Assert.True(pc.Rig.Queue.TryStart(_ => { }, TimeSpan.FromSeconds(5)));
        pc.Answer = null;
        Assert.Equal(UpdateStep.Updated, pc.Later(tray, 25));
        Assert.Equal(1, pc.Exits);
    }

    [Fact(DisplayName = "AC-18116.4 켜진 트레이는 그 판의 준비 신호 하나만 남기고, 넘기기 앞에는 새 판의 낡은 신호를 지운다")]
    public void ReadyFiles()
    {
        using var pc = new Pc();
        Directory.CreateDirectory(pc.Data);
        File.WriteAllText(Path.Combine(pc.Data, "ready-1.0.9.txt"), "");
        File.WriteAllText(Path.Combine(pc.Data, "settings.json"), "{}");
        TrayUpdate.SayReady(pc.Data, UpdateKit.Installed);
        Assert.Equal(new[] { "ready-1.1.0.txt" }, Directory.GetFiles(pc.Data, "ready-*").Select(Path.GetFileName));
        Assert.True(File.Exists(Path.Combine(pc.Data, "settings.json")));

        var stale = Path.Combine(pc.Data, "ready-1.2.0.txt");
        File.WriteAllText(stale, "");
        pc.Site.Release(UpdateKit.Release());
        Assert.Equal(UpdateStep.Updated, pc.Check(pc.Tray()));
        Assert.False(File.Exists(stale));
        Assert.Equal(@"C:\L\Seoseungkwan\ErpAuto\ready-1.2.0.txt", ReadyFile.PathIn(@"C:\L\Seoseungkwan\ErpAuto", "1.2.0"));
    }

    [Fact(DisplayName = "AC-18116.5 넘기기 앞뒤로 설정 · 코드 · 시간표 · 불러온 자료 파일은 그대로다")]
    public void SettingsStay()
    {
        using var pc = new Pc();
        Directory.CreateDirectory(Path.Combine(pc.Data, "store"));
        foreach (var name in new[] { "settings.json", "state.json", "codes.json", @"store\people.dat", @"store\pair.dat" }) File.WriteAllText(Path.Combine(pc.Data, name), "mine " + name);
        pc.Site.Release(UpdateKit.Release());
        Assert.Equal(UpdateStep.Updated, pc.Check(pc.Tray()));
        TrayUpdate.SayReady(pc.Data, UpdateKit.Next);
        foreach (var name in new[] { "settings.json", "state.json", "codes.json", @"store\people.dat", @"store\pair.dat" }) Assert.Equal("mine " + name, File.ReadAllText(Path.Combine(pc.Data, name)));
    }
}
