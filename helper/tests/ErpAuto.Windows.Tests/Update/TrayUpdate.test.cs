using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using ErpAuto.Agent;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Run.Update;
using ErpAuto.Tray.Ui;
using ErpAuto.Windows.Tests.Door;
using ErpAuto.Windows.Tests.TrayRun;
using ErpAuto.Windows.Tests.TrayUi;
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
        /// <summary>로그인해 둔 ERP 창이 열려 있음</summary>
        public bool ErpOpen;
        private TrayUpdate? update;

        public Pc(DateTimeOffset? now = null)
        {
            Rig = new DoorRig(p => p.Update = () => (UpdateKit.Installed, update?.Applying ?? false), now: now);
        }

        /// <summary>트레이를 (다시) 켠 것</summary>
        public TrayUpdate Tray(string current = UpdateKit.Installed) => update = new TrayUpdate(new TrayUpdateParts
        {
            Current = current,
            ErpOpen = () => ErpOpen,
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

    [Fact(DisplayName = "AC-18116.1 아직 릴리스가 없으면(알림 파일 404) 아무 일도 없고, 비트 도우미처럼 5분 뒤 다시 본다")]
    public void NoReleaseYet()
    {
        using var pc = new Pc();
        var tray = pc.Tray();
        Assert.Equal(UpdateStep.Failed, pc.Check(tray));
        Assert.Equal(new[] { UpdateKit.ManifestUrl }, pc.Site.Asked);
        Assert.Equal(UpdateStep.NotDue, pc.Later(tray, 4 / 60.0));
        Assert.Single(pc.Site.Asked);
        Assert.Equal(UpdateStep.Failed, pc.Later(tray, 1 / 60.0));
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
        Assert.Equal(new[] { UpdateKit.Next + " " + UpdateKit.Sha(zip) + " " + zip.Length }, pc.Handed);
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
        pc.Site.Release(UpdateKit.Release(UpdateKit.Installed), UpdateKit.Installed);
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
        Assert.Equal(UpdateStep.Updated, pc.Later(tray, 1 / 60.0));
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

        pc.Site.Release(UpdateKit.Release("1.3.1"), "1.3.1");
        Assert.Equal(UpdateStep.Updated, pc.Later(tray, 6));
    }

    [Fact(DisplayName = "AC-18116.4 새 판 트레이가 준비 신호를 쓰기 앞에 죽어도 되돌아온 판으로 안다. 신호를 쓴 뒤에는 기록을 지운다")]
    public void DiesBeforeReady()
    {
        using var pc = new Pc();
        pc.Site.Release(UpdateKit.Release());
        Assert.Equal(UpdateStep.Updated, pc.Check(pc.Tray()));
        pc.Tray(UpdateKit.Next).Dispose();

        using var back = new Pc();
        Directory.CreateDirectory(back.Data);
        foreach (var file in Directory.GetFiles(pc.Data)) File.Copy(file, Path.Combine(back.Data, Path.GetFileName(file)));
        back.Site.Release(UpdateKit.Release());
        Assert.Equal(UpdateStep.Skipped, back.Later(back.Tray(), 25));
        Assert.Empty(back.Handed);

        pc.Tray(UpdateKit.Next).Dispose();
        TrayUpdate.SayReady(pc.Data, UpdateKit.Next);
        Assert.Empty(Directory.GetFiles(pc.Data, "update-tried*"));
    }

    [Fact(DisplayName = "AC-18116.4 일꾼이 안 켜지는 PC에서 1분마다 끝없이 넘기지 않는다: 10분을 두고 세 번이면 하루 쉰다")]
    public void AgentNeverStarts()
    {
        using var pc = new Pc { Answer = AutoErrors.Agent };
        pc.Site.Release(UpdateKit.Release());
        var tray = pc.Tray();
        Assert.Equal(UpdateStep.Busy, pc.Check(tray));
        // 시계는 1분마다 깨지만 PC를 막 켠 때라면 일꾼도 늦을 수 있어 10분을 둔다
        for (var i = 0; i < 9; i++) Assert.Equal(UpdateStep.Busy, pc.Later(tray, 1 / 60.0));
        Assert.Single(pc.Handed);
        Assert.Equal(UpdateStep.Busy, pc.Later(tray, 1 / 60.0));
        Assert.Equal(2, pc.Handed.Count);
        Assert.Equal(UpdateStep.RolledBack, pc.Check(tray));
        for (var i = 0; i < 6; i++) Assert.NotEqual(UpdateStep.Busy, pc.Check(tray));
        Assert.Equal(3, pc.Handed.Count);
        Assert.Equal(UpdateStep.Busy, pc.Later(tray, 25));
        Assert.Equal(4, pc.Handed.Count);
        // 일하는 중(BUSY)은 세지 않는다
        pc.Answer = AutoErrors.Busy;
        for (var i = 0; i < 5; i++) Assert.Equal(UpdateStep.Busy, pc.Check(tray));
    }

    // ---- 로그인해 둔 ERP 창 ----

    [Fact(DisplayName = "AC-18116.3 로그인해 둔 ERP 창이 열려 있으면 그날 ERP 저절로 회차가 끝난 뒤에 바꾼다. 창이 없으면 기다리지 않는다")]
    public void ErpWindowWaitsForTheRun()
    {
        foreach (var open in new[] { true, false })
        {
            using var pc = new Pc(new DateTimeOffset(2026, 12, 19, 10, 0, 0, TimeSpan.FromHours(9))) { ErpOpen = open };
            pc.Site.Release(UpdateKit.Release());
            var tray = pc.Tray();
            Assert.Equal(open ? UpdateStep.Busy : UpdateStep.Updated, pc.Check(tray));
            if (!open) continue;
            Assert.Equal(UpdateStep.Busy, pc.Later(tray, 9));
            Assert.Equal(UpdateStep.Busy, pc.Later(tray, 0.5)); // 19:40: 채울 때가 됐는데 아직 안 돎
            pc.Rig.Rig.Store.State.Days["2026-12-19"] = new DayState { S = DayStatus.Done, How = RunHow.Auto };
            Assert.Empty(pc.Handed);
            Assert.Equal(UpdateStep.Updated, pc.Check(tray));
        }
    }

    [Theory(DisplayName = "AC-18116.3 저절로 채우기가 꺼졌거나 회차가 없는 날이면 PC를 2분 넘게 안 쓸 때 바꾼다(끝없이 밀리지 않음)")]
    [InlineData(false, 19)] // 꺼짐
    [InlineData(true, 20)] // 일요일
    public void ErpWindowWithoutRun(bool on, int day)
    {
        using var pc = new Pc(new DateTimeOffset(2026, 12, day, 10, 0, 0, TimeSpan.FromHours(9))) { ErpOpen = true };
        pc.Rig.Rig.Store.Settings.Auto.On = on;
        pc.Site.Release(UpdateKit.Release());
        var tray = pc.Tray();
        pc.Rig.Rig.Idle.LastInput = pc.Rig.Rig.Clock.Now.AddMinutes(9);
        Assert.Equal(UpdateStep.Busy, pc.Check(tray));
        Assert.Equal(UpdateStep.Updated, pc.Check(tray));
    }

    [Fact(DisplayName = "AC-18116.3 ERP 창이 열려 있던 채로 넘겼으면 다시 켜진 트레이가 한 번만 그것을 안다. 못 넘겼거나 창이 없었거나 오래된 표시면 아니다")]
    public void ErpMark()
    {
        bool Marked(Pc pc, double later = 1) => TrayUpdate.TakeErpMark(pc.Data, pc.Rig.Rig.Clock.Now.AddMinutes(later));
        Pc Handed(bool open, string? answer = null)
        {
            var pc = new Pc { ErpOpen = open, Answer = answer };
            pc.Rig.Rig.Store.Settings.Auto.On = false;
            pc.Site.Release(UpdateKit.Release());
            pc.Check(pc.Tray());
            Assert.Single(pc.Handed);
            return pc;
        }

        using (var pc = Handed(open: true))
        {
            Assert.True(Marked(pc));
            Assert.False(Marked(pc));
        }
        using (var pc = Handed(open: false)) Assert.False(Marked(pc));
        using (var pc = Handed(open: true, answer: AutoErrors.Busy)) Assert.False(Marked(pc));
        using (var pc = Handed(open: true)) Assert.False(Marked(pc, later: 11));
    }

    private static readonly TimeSpan Limit = TimeSpan.FromMilliseconds(600), Hold = TimeSpan.FromMilliseconds(100), Beat = TimeSpan.FromMilliseconds(10);

    [Fact(DisplayName = "AC-18116.3 새 판으로 바뀐 뒤 ERP 창을 다시 열어 보고, 로그인이 풀렸으면 '로그인 필요' 알림을 바로 띄운다([ERP 열기] 하나)")]
    public void ErpLoginLost()
    {
        var rig = new Rig();
        rig.Erp.Tab = false;
        var looks = 0;
        // 처음에는 탭이 아직 없고, 마감일지 주소로 잠깐 보였다가 로그인 화면으로 넘어간다
        rig.Erp.Look = () => ++looks switch { 1 => null, < 5 => true, _ => false };
        rig.Engine.ReopenErp(Limit, Hold, Beat);
        Assert.Equal(new[] { "on", "minimize" }, rig.Erp.Order);
        Assert.Equal(ErpLink.LoginNeeded, rig.Last!.Erp);
        Assert.Equal(TrayPhase.Failed, rig.Last.Phase);
        TrayUiTests.Sta(() =>
        {
            using var toast = new ToastForm();
            Assert.True(toast.Render(rig.Last!));
            Assert.Equal(Texts.Title, toast.Head);
            Assert.Equal("ERP 로그인이 풀렸어요. ERP 창에서 한 번 로그인해 주세요.", toast.Body);
            Assert.Equal(new[] { Texts.OpenErpShort }, toast.Buttons);
        });
        // 날이 없는 알림이라 [다시]는 오늘 채울 날이다
        rig.Engine.Handle(UiCommand.Of(UiCommandKind.RetryNow));
        Assert.Equal("2026-12-19", rig.Agent.Calls.Single().date);
    }

    [Fact(DisplayName = "AC-18116.3 로그인이 살아 있거나 ERP를 못 보면 알림을 띄우지 않는다")]
    public void ErpLoginKept()
    {
        var kept = new Rig();
        kept.Erp.Tab = false;
        kept.Erp.Look = () => true;
        kept.Engine.ReopenErp(Limit, Hold, Beat);
        Assert.Equal((ErpLink.LoggedIn, TrayPhase.Idle), (kept.Last!.Erp, kept.Last.Phase));
        Assert.NotNull(kept.Last.ErpCheckedAt);

        // 창을 못 엶 · 열었는데 탭을 못 봄
        foreach (var tab in new bool?[] { null, false })
        {
            var blind = new Rig();
            blind.Erp.Tab = tab;
            blind.Engine.ReopenErp(TimeSpan.FromMilliseconds(100), Hold, Beat);
            Assert.Equal(TrayPhase.Idle, blind.Last?.Phase ?? TrayPhase.Idle);
            Assert.Equal(ErpLink.Unknown, blind.Last?.Erp ?? ErpLink.Unknown);
        }
    }

    // ---- 반쯤 바뀐 채 켜진 트레이 ----

    [Fact(DisplayName = "AC-18116.4 반쯤 바뀐 채 켜진 트레이는 일꾼을 켜 앞 판으로 되돌린 뒤에 시작하고, 그 판을 되돌아온 판으로 세지 않는다")]
    public void MendsHalfSwap()
    {
        using var pc = new FakeInstall();
        var before = pc.Photo(pc.App);
        var tried = Path.Combine(pc.Data, "update-tried.txt");
        var starts = 0;
        void Agent()
        {
            starts++;
            UpdateSwap.CleanUp(pc.App);
        }

        // 멀쩡하면 일꾼을 켜지 않고, 정말 되돌아온 판의 기록은 둔다
        File.WriteAllText(tried, UpdateKit.Next);
        Assert.True(HalfSwap.Mend(pc.App, pc.Data, Agent, TimeSpan.FromSeconds(5)));
        FakeInstall.Put(Path.Combine(pc.App, TrayUpdate.StagingFolder), "ErpAuto.exe.bad", "new tray");
        Assert.True(HalfSwap.Mend(pc.App, pc.Data, Agent, TimeSpan.FromSeconds(5)));
        Assert.Equal(0, starts);
        Assert.True(File.Exists(tried));

        Assert.Null(pc.Swap().Stage(UpdateKit.Request(UpdateKit.Release())));
        Assert.True(HalfSwap.Mend(pc.App, pc.Data, Agent, TimeSpan.FromSeconds(5)));
        Assert.Equal(1, starts);
        Assert.False(File.Exists(tried));
        Assert.Equal(before, pc.Photo(pc.App));

        // 일꾼이 끝내 안 켜져도 트레이는 켜진다
        Assert.Null(pc.Swap().Stage(UpdateKit.Request(UpdateKit.Release())));
        Assert.False(HalfSwap.Mend(pc.App, pc.Data, () => { }, TimeSpan.FromMilliseconds(300)));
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
        Assert.Equal(new[] { "ready-" + UpdateKit.Installed + ".txt" }, Directory.GetFiles(pc.Data, "ready-*").Select(Path.GetFileName));
        Assert.True(File.Exists(Path.Combine(pc.Data, "settings.json")));

        var stale = Path.Combine(pc.Data, "ready-" + UpdateKit.Next + ".txt");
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
