using System;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Run.Door;
using ErpAuto.Tray.Run.Update;
using ErpAuto.Windows.Tests.Door;
using Precheck.Core.Quiet;
using Precheck.Windows.Erp;
using Precheck.Windows.Quiet;
using Precheck.Windows.Tests.Serve;
using Xunit;

namespace ErpAuto.Windows.Tests.Quiet;

/// <summary>웹앱을 안 열어도 올라가기의 도우미 쪽(spec uis-helper REQ-18118): 여는 때 · 붙은 웹앱에 맡기기 · 비킴 · 올리기 열쇠</summary>
[Collection(DoorCollection.Name)]
public class QuietDoorTests
{
    private static JsonObject Args(string name, string value) => new() { [name] = value };

    private static string Key(DoorClient web, string ask) => web.Data("uis.key", Args("key", ask)).GetProperty("key").GetString()!;

    private static (bool On, bool Due) Quiet(DoorClient web)
    {
        var quiet = web.State().GetProperty("quiet");
        return (quiet.GetProperty("on").GetBoolean(), quiet.GetProperty("due").GetBoolean());
    }

    private static void Done(DoorClient web, bool ok) => web.Data("uis.quiet.done", new JsonObject { ["ok"] = ok });

    private static readonly DateTimeOffset Noon = QuietRig.At(19, 12, 40);

    // ---- 도우미가 연다 ----

    [Fact(DisplayName = "AC-18118.1 때가 되면 조용한 브라우저를 하나 열고, 쪽이 끝을 알리면 끄고 그 저녁에는 다시 열지 않는다. 다음 날 저녁에 또 연다")]
    public void OncePerEvening()
    {
        using var rig = new QuietRig().Used();
        Assert.Equal(QuietStep.Finished, rig.Once(ok: true));
        Assert.False(rig.Quiet.Running);
        foreach (var (hour, minute) in new[] { (19, 45), (21, 0), (23, 59) })
        {
            rig.Set(QuietRig.At(19, hour, minute));
            Assert.Equal(QuietStep.NotDue, rig.Quiet.RunOnce());
        }
        rig.Set(QuietRig.At(20, 19, 29));
        Assert.Equal(QuietStep.NotDue, rig.Quiet.RunOnce());
        rig.Set(QuietRig.At(20, 19, 30));
        Assert.Equal(QuietStep.Finished, rig.Once(ok: true));
        Assert.Equal(2, rig.Browsers.Count);
    }

    [Fact(DisplayName = "AC-18118.1 저녁에 못 끝내면 10분 뒤 다시, 모두 3번까지다")]
    public void ThreeTimesInTheEvening()
    {
        using var rig = new QuietRig().Used();
        for (var tries = 1; tries <= 3; tries++)
        {
            Assert.Equal(QuietStep.Failed, rig.Once(ok: false));
            rig.Set(rig.Rig.Rig.Clock.Now.AddMinutes(9));
            Assert.Equal(QuietStep.NotDue, rig.Quiet.RunOnce());
            rig.Set(rig.Rig.Rig.Clock.Now.AddMinutes(1));
        }
        Assert.Equal(QuietStep.NotDue, rig.Quiet.RunOnce());
        Assert.Equal(3, rig.Browsers.Count);
    }

    [Theory(DisplayName = "AC-18118.1 점심에는 한 번만 연다. 못 해도 점심에는 다시 열지 않고 저녁에 한다")]
    [InlineData(true)]
    [InlineData(false)]
    public void OnceAtNoon(bool ok)
    {
        using var rig = new QuietRig(Noon).Used();
        Assert.Equal(ok ? QuietStep.Finished : QuietStep.Failed, rig.Once(ok));
        rig.Set(Noon.AddMinutes(30));
        Assert.Equal(QuietStep.NotDue, rig.Quiet.RunOnce());
        rig.Set(QuietRig.At(19, 19, 30));
        Assert.Equal(QuietStep.Finished, rig.Once(ok: true));
    }

    [Fact(DisplayName = "AC-18118.1 PC를 쓴 지 2분이 안 됐거나 · 잠겼거나 · 다른 회차가 도는 중이면 열지 않고 세지도 않으며, 풀리면 연다")]
    public void WaitsForPeople()
    {
        using var rig = new QuietRig().Used();
        var idle = rig.Rig.Rig.Idle;
        var now = rig.Rig.Rig.Clock.Now;
        idle.LastInput = now.AddSeconds(-119);
        Assert.Equal(QuietStep.Busy, rig.Quiet.RunOnce());
        idle.LastInput = now.AddMinutes(-5);
        idle.Locked = true;
        Assert.Equal(QuietStep.Busy, rig.Quiet.RunOnce());
        idle.Locked = false;
        using (var go = new ManualResetEventSlim(false))
        {
            Assert.True(rig.Rig.Queue.TryStart(e => e.RunPull(() => go.Wait(10_000)), TimeSpan.FromSeconds(5)));
            Assert.NotEqual(QuietStep.Finished, rig.Quiet.RunOnce());
            go.Set();
        }
        Assert.True(Wait.For(() => !rig.Rig.Rig.Engine.Busy));
        Assert.Empty(rig.Browsers);
        idle.LastInput = now.AddMinutes(-2);
        Assert.Equal(QuietStep.Finished, rig.Once(ok: true));
    }

    [Fact(DisplayName = "AC-18118.1 도우미가 꺼졌다 켜져도 그 저녁에 한 것은 다시 하지 않고, 크롬 · 엣지가 없으면 못 한 것으로 센다")]
    public void Remembers()
    {
        using var rig = new QuietRig().Used();
        Assert.Equal(QuietStep.Finished, rig.Once(ok: true));
        using (var again = new QuietRig())
        {
            Directory.CreateDirectory(Path.Combine(again.Rig.Temp, "store"));
            foreach (var file in Directory.GetFiles(Path.Combine(rig.Rig.Temp, "store"))) File.Copy(file, Path.Combine(again.Rig.Temp, "store", Path.GetFileName(file)));
            again.Set(QuietRig.At(19, 20, 30));
            Assert.Equal(QuietStep.NotDue, again.Quiet.RunOnce());
            again.NoBrowser = true;
            again.Set(QuietRig.At(20, 19, 30));
            Assert.Equal(QuietStep.Failed, again.Quiet.RunOnce());
            Assert.Equal(QuietStep.NotDue, again.Quiet.RunOnce());
        }
    }

    [Fact(DisplayName = "AC-18118.1 여는 주소는 웹앱의 /uis-pull 하나뿐이고, 창 없는 전용 프로필은 이 도우미 자료 폴더 안이다. 비트 도우미의 주소는 그대로다")]
    public void OnePage()
    {
        var profile = QuietBrowser.ProfileFolder(@"C:\L\Seoseungkwan\ErpAuto", BrowserFinder.Chrome);
        Assert.Equal(@"C:\L\Seoseungkwan\ErpAuto\quiet-browser\chrome", profile);
        var arguments = QuietBrowser.Arguments(DoorRig.Table, profile, page: QuietBrowser.UisPagePath);
        Assert.EndsWith(" https://n-medi.vercel.app/uis-pull", arguments);
        Assert.Contains(" --headless=new ", arguments);
        Assert.Single(arguments.Split(' '), part => part.StartsWith("http", StringComparison.Ordinal));
        Assert.EndsWith(" " + DoorRig.Table.Origin + "/quiet", QuietBrowser.Arguments(DoorRig.Table, profile));
    }

    [Fact(DisplayName = "AC-18118.1 켠 쪽이 3분 안에 열쇠를 받아 가지 않으면 끄고, 끝나지 않으면 2시간에 끈다")]
    public void Limits()
    {
        using var rig = new QuietRig().Used();
        var step = rig.Tick();
        var browser = rig.Opened();
        rig.Pass(TimeSpan.FromSeconds(179));
        Thread.Sleep(200);
        Assert.False(browser.Killed);
        rig.Pass(TimeSpan.FromSeconds(1));
        Assert.Equal(QuietStep.Failed, QuietRig.End(step));
        Assert.True(browser.Killed);

        rig.Set(rig.Rig.Rig.Clock.Now.AddMinutes(10));
        step = rig.Tick();
        browser = rig.Opened(2);
        using var page = rig.Page();
        Assert.Equal(QuietRig.Key, Key(page, "read"));
        rig.Pass(TimeSpan.FromMinutes(119));
        Thread.Sleep(200);
        Assert.False(browser.Killed);
        rig.Pass(TimeSpan.FromMinutes(1));
        Assert.Equal(QuietStep.Failed, QuietRig.End(step));
        Assert.True(browser.Killed);
    }

    // ---- 버튼으로 끝낸 적 없는 PC ----

    [Fact(DisplayName = "AC-18118.5 버튼으로 한 번도 끝낸 적 없는 PC는 때가 돼도 열지 않고 붙은 웹앱에 맡기지도 않는다")]
    public void NeverBeforeTheButton()
    {
        using var rig = new QuietRig();
        Assert.Equal(QuietStep.NotDue, rig.Quiet.RunOnce());
        using var web = rig.Rig.Paired();
        Key(web, QuietRig.Key);
        Assert.Equal(QuietStep.NotDue, rig.Quiet.RunOnce());
        Assert.Equal((false, false), Quiet(web));
        // 못 끝냈다는 알림 · 저절로 하던 불러오기의 끝은 켜지 않는다
        Done(web, ok: false);
        Assert.False(Quiet(web).On);
        web.Data("uis.pull.close", Args("pull", web.Start(quiet: true)));
        Done(web, ok: true);
        Assert.False(Quiet(web).On);
        Assert.True(Wait.For(() => !rig.Rig.Rig.Engine.Busy));
        web.Data("uis.pull.close", Args("pull", web.Start()));
        Done(web, ok: true);
        Assert.True(Quiet(web).On);
        Assert.Empty(rig.Browsers);
    }

    [Fact(DisplayName = "AC-18118.5 붙은 웹앱도 맡은 열쇠도 없으면 열어도 올릴 수 없으므로 열지 않고 세지도 않는다")]
    public void NothingWithoutKey()
    {
        using var rig = new QuietRig().Used(key: false);
        Assert.Equal(QuietStep.Busy, rig.Quiet.RunOnce());
        Assert.Empty(rig.Browsers);
        using var web = rig.Rig.Paired();
        Key(web, QuietRig.Key);
        web.Dispose();
        rig.Gone();
        Assert.Equal(QuietStep.Finished, rig.Once(ok: true));
    }

    // ---- 붙어 있는 웹앱이 한다 ----

    [Fact(DisplayName = "AC-18118.4 웹앱이 붙어 있으면 새 창을 열지 않고 quiet.due를 켜고, 그 웹앱이 불러오기를 끝내면 그 저녁은 끝이다")]
    public void AttachedWebDoesIt()
    {
        using var rig = new QuietRig().Used();
        using var web = rig.Rig.Paired();
        Assert.Equal((true, false), Quiet(web));
        var step = rig.Tick();
        QuietRig.Offered(web);
        var pull = web.Start(quiet: true);
        Assert.False(Quiet(web).Due);
        rig.Pass(TimeSpan.FromMinutes(30));
        Thread.Sleep(1200);
        Assert.False(step.IsCompleted);
        web.Data("uis.pull.close", Args("pull", pull));
        Done(web, ok: true);
        Assert.Equal(QuietStep.Finished, QuietRig.End(step));
        Assert.Equal((true, false), Quiet(web));
        rig.Set(rig.Rig.Rig.Clock.Now.AddMinutes(20));
        Assert.Equal(QuietStep.NotDue, rig.Quiet.RunOnce());
        Assert.Empty(rig.Browsers);
        Assert.Null(web.Code("uis.store.list"));
    }

    [Fact(DisplayName = "AC-18118.4 붙은 웹앱이 3분 안에 시작하지 않거나 못 했다고 알리면 due를 끄고 10분 뒤 다시 켠다")]
    public void AttachedWebDoesNot()
    {
        using var rig = new QuietRig().Used();
        using var web = rig.Rig.Paired();
        var step = rig.Tick();
        QuietRig.Offered(web);
        rig.Pass(TimeSpan.FromMinutes(3));
        Assert.Equal(QuietStep.Failed, QuietRig.End(step));
        Assert.False(Quiet(web).Due);
        Assert.Equal(QuietStep.NotDue, rig.Quiet.RunOnce());

        rig.Set(rig.Rig.Rig.Clock.Now.AddMinutes(10));
        step = rig.Tick();
        QuietRig.Offered(web);
        Done(web, ok: false);
        Assert.Equal(QuietStep.Failed, QuietRig.End(step));
        Assert.False(Quiet(web).Due);
        Assert.Empty(rig.Browsers);
    }

    [Fact(DisplayName = "AC-18118.4 저절로 하던 웹이 못 했다고 알리면 닫지 않은 불러오기도 닫아 자리를 비운다. 사람이 버튼으로 연 불러오기는 그대로다")]
    public void FailedQuietClosesPull()
    {
        using var rig = new QuietRig().Used();
        using var web = rig.Rig.Paired();
        var button = web.Start();
        Done(web, ok: false);
        Thread.Sleep(300);
        Assert.Equal("pull", web.State().GetProperty("busy").GetString());
        web.Data("uis.pull.close", Args("pull", button));
        Assert.True(Wait.For(() => !rig.Rig.Rig.Engine.Busy));

        web.Start(quiet: true);
        Done(web, ok: false);
        Assert.True(Wait.For(() => !rig.Rig.Rig.Engine.Busy));
    }

    [Fact(DisplayName = "AC-18118.4 붙은 웹앱에 맡긴 일이 2시간에 끝나지 않으면 하던 불러오기도 닫는다")]
    public void OfferedPullEndsWithTheLimit()
    {
        using var rig = new QuietRig().Used();
        using var web = rig.Rig.Paired();
        var step = rig.Tick();
        QuietRig.Offered(web);
        var pull = web.Start(quiet: true);
        for (var i = 0; i < 2; i++)
        {
            rig.Pass(TimeSpan.FromMinutes(40));
            web.Events(pull, web.Sheet(pull));
        }
        Thread.Sleep(200);
        Assert.False(step.IsCompleted);
        Assert.True(rig.Rig.Rig.Engine.Busy);
        rig.Pass(TimeSpan.FromMinutes(40));
        Assert.Equal(QuietStep.Failed, QuietRig.End(step));
        Assert.True(Wait.For(() => !rig.Rig.Rig.Engine.Busy));
        Assert.Equal("closed", web.Next(pull).GetProperty("state").GetString());
    }

    [Fact(DisplayName = "AC-18118.4 맡긴 사이 사람이 PC를 쓰기 시작하면 due를 바로 끈다")]
    public void PersonBeforeStart()
    {
        using var rig = new QuietRig().Used();
        using var web = rig.Rig.Paired();
        var step = rig.Tick();
        QuietRig.Offered(web);
        rig.Rig.Rig.Idle.LastInput = rig.Rig.Rig.Clock.Now;
        Assert.False(Quiet(web).Due);
        Assert.Equal(QuietStep.Failed, QuietRig.End(step));
    }

    // ---- 비킴 ----

    [Fact(DisplayName = "AC-18118.3 저절로 불러오기는 사람이 PC를 쓰는 중이면 시작하지 않고(E-AUTO-NOT-IDLE), 버튼 불러오기는 지금처럼 시작한다")]
    public void QuietStartNeedsIdle()
    {
        using var rig = new QuietRig().Used();
        using var web = rig.Rig.Paired();
        rig.Rig.Rig.Idle.LastInput = rig.Rig.Rig.Clock.Now.AddSeconds(-30);
        Assert.Equal("E-AUTO-NOT-IDLE", web.Code("uis.pull.start", new JsonObject { ["quiet"] = true }));
        Assert.Equal(0, rig.Rig.Pipes);
        web.Start();
    }

    [Fact(DisplayName = "AC-18118.3 조용한 브라우저의 불러오기는 부탁에 표시가 없어도 저절로 불러오기다")]
    public void QuietLinkIsAlwaysQuiet()
    {
        using var rig = new QuietRig().Used();
        var step = rig.Tick();
        var browser = rig.Opened();
        using var page = rig.Page();
        Key(page, "read");
        page.Data("uis.pair", Args("clinic", DoorRig.Clinic));
        rig.Rig.Rig.Idle.LastInput = rig.Rig.Rig.Clock.Now;
        Assert.Equal("E-AUTO-NOT-IDLE", page.Code("uis.pull.start"));
        browser.Left.Set();
        Assert.Equal(QuietStep.Failed, QuietRig.End(step));
    }

    [Fact(DisplayName = "AC-18118.4 도우미가 연 쪽이 도는 중에 사람이 웹앱을 열면 조용한 연결을 끊고 불러오기를 닫아 자리를 내준다")]
    public void GivesWay()
    {
        using var rig = new QuietRig().Used();
        var step = rig.Tick();
        var browser = rig.Opened();
        using var page = rig.Page();
        Key(page, "read");
        page.Data("uis.pair", Args("clinic", DoorRig.Clinic));
        page.Start(quiet: true);
        Assert.True(rig.Rig.Rig.Engine.Busy);
        using (var refused = rig.Rig.Open()) Assert.Contains("E-BRIDGE-BUSY", refused.RawText());
        Assert.True(page.ServerClosed());
        Assert.Equal(QuietStep.Yielded, QuietRig.End(step));
        Assert.True(browser.Killed);
        rig.Gone();
        Assert.True(Wait.For(() => !rig.Rig.Rig.Engine.Busy));
        using var web = rig.Rig.Paired();
        web.Start();
    }

    [Fact(DisplayName = "AC-18118.4 일꾼을 켜는 중에 비켜도 자리는 바로 빈다")]
    public void GivesWayWhileOpening()
    {
        using var slow = new ManualResetEventSlim(false);
        using var rig = new QuietRig().Used();
        rig.Rig.BeforePipe = () => slow.Wait(20_000);
        var step = rig.Tick();
        rig.Opened();
        using var page = rig.Page();
        Key(page, "read");
        page.Data("uis.pair", Args("clinic", DoorRig.Clinic));
        page.Send("uis.pull.start", new JsonObject { ["quiet"] = true });
        Assert.True(Wait.For(() => rig.Rig.Rig.Engine.Busy));
        using (rig.Rig.Open()) Assert.True(Wait.For(() => !rig.Rig.Door.Attached, 3000));
        Assert.Equal(QuietStep.Yielded, QuietRig.End(step));
        slow.Set();
    }

    [Fact(DisplayName = "AC-18118.1 조용한 일이 도는 동안은 새 판으로 바꾸지 않는다")]
    public void HoldsUpdate()
    {
        using var rig = new QuietRig().Used();
        Assert.True(rig.Rig.Door.Free(TrayUpdate.QuietWeb));
        var step = rig.Tick();
        var browser = rig.Opened();
        Assert.False(rig.Rig.Door.Free(TrayUpdate.QuietWeb));
        browser.Left.Set();
        QuietRig.End(step);
        Assert.True(rig.Rig.Door.Free(TrayUpdate.QuietWeb));
    }

    // ---- 올리기 열쇠 ----

    [Fact(DisplayName = "AC-18118.7 열쇠는 짝을 맺은 뒤에만 맡고 SHA-256만 답한다. 사람 연결의 read는 빈 글자이고, 파일에는 원문이 없다")]
    public void KeepsKey()
    {
        using var rig = new QuietRig();
        using var web = rig.Rig.Open();
        Assert.Equal("E-UIS-NOT-PAIRED", web.Code("uis.key", Args("key", "state")));
        Assert.Equal("E-UIS-NOT-PAIRED", web.Code("uis.key", Args("key", QuietRig.Key)));
        Assert.Equal("", Key(web, "read"));
        web.Data("uis.pair", Args("clinic", DoorRig.Clinic));
        Assert.Equal("", Key(web, "state"));
        var sha = QuietRig.Sha(QuietRig.Key);
        Assert.Equal(sha, Key(web, QuietRig.Key));
        Assert.Equal(sha, Key(web, "state"));
        Assert.Equal("", Key(web, "read"));
        Assert.DoesNotContain(QuietRig.Key, rig.Rig.AllText());
        Assert.Empty(web.Data("uis.store.list").GetProperty("items").EnumerateArray());
        foreach (var bad in new[] { "done", "none", QuietRig.Key.ToUpperInvariant(), QuietRig.Key + "0" }) Assert.Equal("E-HELPER-BAD-MESSAGE", web.Code("uis.key", Args("key", bad)));

        // 붙은 웹앱에 맡긴 동안에도 원문은 주지 않는다
        Done(web, ok: true);
        var step = rig.Tick();
        QuietRig.Offered(web);
        Assert.Equal("", Key(web, "read"));
        Done(web, ok: false);
        QuietRig.End(step);
    }

    [Fact(DisplayName = "AC-18118.7 도우미가 연 조용한 브라우저만 짝을 맺기 앞에 원문을 받는다. 그 연결도 짝 앞에는 state · 맡기기를 못 한다")]
    public void GivesKeyToOurBrowser()
    {
        using var rig = new QuietRig().Used();
        var step = rig.Tick();
        var browser = rig.Opened();
        using (var page = rig.Page())
        {
            Assert.Null(page.Code("hello"));
            Assert.Equal("E-UIS-NOT-PAIRED", page.Code("uis.key", Args("key", "state")));
            Assert.Equal(QuietRig.Key, Key(page, "read"));
        }
        browser.Left.Set();
        Assert.Equal(QuietStep.Failed, QuietRig.End(step));
    }

    [Fact(DisplayName = "AC-18118.7 [병원 연결 지우기]는 열쇠도 지우고 도는 조용한 연결을 끊는다. 다시 맺어도 옛 열쇠는 없다")]
    public void ForgetsKey()
    {
        using var rig = new QuietRig().Used();
        var step = rig.Tick();
        rig.Opened();
        using (var page = rig.Page())
        {
            Key(page, "read");
            Assert.True(rig.Rig.Door.Forget());
            Assert.True(page.ServerClosed());
        }
        rig.Browsers[0].Left.Set();
        QuietRig.End(step);
        Assert.DoesNotContain(Directory.GetFiles(Path.Combine(rig.Rig.Temp, "store")), f => Path.GetFileName(f).StartsWith(UploadKeyStore.FileName, StringComparison.Ordinal));
        rig.Gone();
        using var web = rig.Rig.Paired(DoorRig.Other);
        Assert.Equal("", Key(web, "state"));
        Assert.Equal((false, false), Quiet(web));
    }

    [Fact(DisplayName = "AC-18118.7 열쇠는 맡길 때의 병원 짝에 묶인다: 짝이 다르면 없는 열쇠다")]
    public void KeyBelongsToClinic()
    {
        using var rig = new QuietRig().Used();
        rig.Rig.Store.Pair(DoorRig.Other);
        using var web = rig.Rig.Paired(DoorRig.Other);
        Assert.Equal("", Key(web, "state"));
    }
}
