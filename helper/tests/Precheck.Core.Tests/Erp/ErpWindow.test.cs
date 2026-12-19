using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Precheck.Core.Erp;
using Xunit;

namespace Precheck.Core.Tests.Erp;

/// <summary>
/// ERP 창 하나의 차례(spec erp-tab AC-11416.4~.6, design.md 6-2 ErpWindow): 첫 탭 붙기 → 신호 통로 → 프로그램 넣기 → ERP 열기 → 앞으로.
/// 가짜 크롬(메모리 관)으로 보고, 30분은 가짜 시계로 본다.
/// </summary>
public class ErpWindowTests
{
    private sealed class Rig : IDisposable
    {
        private readonly object clock = new object();
        private DateTimeOffset now = new DateTimeOffset(2026, 12, 12, 9, 0, 0, TimeSpan.FromHours(9));

        public Rig(bool firstTab = true)
        {
            Browser = new FakeBrowser(firstTab);
            Cdp = new CdpClient(Browser.ToBrowser, Browser.FromBrowser);
            Window = new ErpWindow(Cdp, new ErpWindowParts
            {
                Script = job => "쪽지:" + job,
                AutoScript = (job, options) => "auto쪽지:" + job + (options.SkipConfirmed ? "+확정 건너뜀" : ""),
                Now = () =>
                {
                    lock (clock) return now;
                },
                CallTimeout = TimeSpan.FromSeconds(10),
                NavigateTimeout = TimeSpan.FromMilliseconds(300),
                FirstTabWait = TimeSpan.FromMilliseconds(200),
            });
        }

        public FakeBrowser Browser { get; }
        public CdpClient Cdp { get; }
        public ErpWindow Window { get; }

        public void Pass(TimeSpan time)
        {
            lock (clock) now += time;
        }

        /// <summary>신호를 보내고 그 뒤 알림까지 처리됐는지 본다(답은 알림과 한 줄로 온다).</summary>
        public void Say(string word)
        {
            Browser.Say(word);
            Settle();
        }

        public void Settle() => Cdp.Call("Browser.getVersion", null, null, TimeSpan.FromSeconds(10));

        public void Dispose()
        {
            Window.Dispose();
            Browser.Dispose();
        }
    }

    [Fact(DisplayName = "AC-11416.4 첫 열기: 첫 탭(about:blank)에 붙어 신호 통로와 프로그램을 화면과 떨어진 자리에만 넣은 뒤 마감일지를 열고 앞으로 가져온다")]
    public void FirstOpen()
    {
        using var rig = new Rig();

        Assert.Null(rig.Window.Open("A"));

        Assert.Equal(new[]
        {
            "Target.getTargets", "Target.attachToTarget", "Page.enable", "Runtime.enable", "Runtime.addBinding",
            "Page.addScriptToEvaluateOnNewDocument", "Page.navigate", "Page.bringToFront",
        }, rig.Browser.Methods);
        var calls = rig.Browser.Calls;
        Assert.Equal("TAB1", calls[1].Text("targetId"));
        Assert.True(calls[1].Args.GetProperty("flatten").GetBoolean());
        Assert.Equal("sskErpFill", calls[4].Text("name"));
        Assert.Equal("ssk-erp-fill", calls[4].Text("executionContextName"));
        Assert.Equal("쪽지:A", calls[5].Text("source"));
        Assert.Equal("ssk-erp-fill", calls[5].Text("worldName"));
        Assert.Equal("https://erp.minesolution.com/h/closing", calls[6].Text("url"));
        Assert.All(calls.Skip(2), c => Assert.Equal(rig.Browser.Session, c.Session));
        Assert.True(rig.Window.HasJob);
        Assert.False(rig.Window.IsBusy);
    }

    [Fact(DisplayName = "AC-11416.4 창의 처음 값: 여는 주소는 ERP 마감일지 하나, 넣는 글은 FillScript.Build 그대로")]
    public void Defaults()
    {
        var parts = new ErpWindowParts();
        var job = FillJobCheck.Read(Jobs.Json())!;

        Assert.Equal("https://erp.minesolution.com/h/closing", parts.Url);
        Assert.Equal(FillScript.Build(job), parts.Script(job));
        Assert.Equal(TimeSpan.FromMinutes(30), ErpWindow.KeepJob);
    }

    [Fact(DisplayName = "AC-11416.4 첫 탭이 아직 없으면 잠깐 기다리고, 끝내 없으면 새 탭을 만들어 붙는다")]
    public void NoFirstTab()
    {
        using var late = new Rig(firstTab: false);
        late.Browser.Before = sent =>
        {
            if (sent.Method == "Target.getTargets" && late.Browser.Calls.Count == 2) late.Browser.AddTab("LATE", "about:blank");
        };
        Assert.Null(late.Window.Open("A"));
        Assert.Equal("LATE", late.Browser.Calls.Single(c => c.Method == "Target.attachToTarget").Text("targetId"));
        Assert.DoesNotContain("Target.createTarget", late.Browser.Methods);

        using var none = new Rig(firstTab: false);
        Assert.Null(none.Window.Open("A"));
        Assert.Equal("about:blank", none.Browser.Calls.Single(c => c.Method == "Target.createTarget").Text("url"));
        Assert.StartsWith("NEW", none.Browser.Calls.Single(c => c.Method == "Target.attachToTarget").Text("targetId"));
    }

    [Fact(DisplayName = "AC-11416.5 새 쪽지: 같은 탭에서 앞 프로그램을 빼고 새것만 남긴 뒤 마감일지를 다시 연다")]
    public void SecondJob()
    {
        using var rig = new Rig();
        Assert.Null(rig.Window.Open("A"));
        rig.Say("running");
        rig.Say("idle");
        rig.Browser.Clear();

        Assert.Null(rig.Window.Open("B"));

        Assert.Equal(new[]
        {
            "Page.addScriptToEvaluateOnNewDocument", "Page.removeScriptToEvaluateOnNewDocument", "Page.navigate", "Page.bringToFront",
        }, rig.Browser.Methods);
        Assert.Equal(new[] { "쪽지:B" }, rig.Browser.Scripts);
    }

    [Fact(DisplayName = "AC-11416.5 채우는 중(running)이면 E-ERP-BUSY: 아무것도 바꾸지 않고, idle 뒤에는 바꾼다")]
    public void Busy()
    {
        using var rig = new Rig();
        Assert.Null(rig.Window.Open("A"));
        rig.Say("running");
        Assert.True(rig.Window.IsBusy);
        rig.Browser.Clear();

        Assert.Equal("E-ERP-BUSY", rig.Window.Open("B"));
        Assert.Empty(rig.Browser.Methods);
        Assert.Equal(new[] { "쪽지:A" }, rig.Browser.Scripts);

        rig.Say("idle");
        Assert.False(rig.Window.IsBusy);
        Assert.Null(rig.Window.Open("B"));
        Assert.Equal(new[] { "쪽지:B" }, rig.Browser.Scripts);
    }

    [Fact(DisplayName = "AC-11416.5 새 쪽지를 넣는 사이에 사람이 [덮어쓰고 저장 시작]을 누르면 앞 쪽지를 그대로 두고 E-ERP-BUSY다")]
    public void BusyWhileSwapping()
    {
        using var rig = new Rig();
        Assert.Null(rig.Window.Open("A"));
        rig.Browser.Clear();
        rig.Browser.Before = sent =>
        {
            if (sent.Method == "Page.addScriptToEvaluateOnNewDocument") rig.Browser.Say("running");
        };

        Assert.Equal("E-ERP-BUSY", rig.Window.Open("B"));
        Assert.Equal(new[] { "쪽지:A" }, rig.Browser.Scripts);
        Assert.DoesNotContain("Page.navigate", rig.Browser.Methods);
        Assert.True(rig.Window.IsBusy);
        Assert.True(rig.Window.HasJob);
    }

    [Fact(DisplayName = "AC-11416.5 채우는 중에 화면이 새로 열리거나 떠나면(executionContextsCleared) 신호가 없어도 곧바로 풀린다")]
    public void ReloadReleases()
    {
        using var rig = new Rig();
        Assert.Null(rig.Window.Open("A"));
        rig.Say("running");

        rig.Browser.Reload();
        rig.Settle();

        Assert.False(rig.Window.IsBusy);
        // 새로 고친 화면에서 다시 할 수 있게 쪽지는 남아 있다
        Assert.Equal(new[] { "쪽지:A" }, rig.Browser.Scripts);
        Assert.Null(rig.Window.Open("B"));
    }

    [Theory(DisplayName = "AC-11416.5 채우던 자리 하나만 없어지거나(executionContextDestroyed) 화면이 죽어도(targetCrashed) 풀린다")]
    [InlineData(true)]
    [InlineData(false)]
    public void ContextGone(bool crashed)
    {
        using var rig = new Rig();
        Assert.Null(rig.Window.Open("A"));
        rig.Say("running");
        rig.Browser.Emit("Runtime.executionContextDestroyed", "{\"executionContextId\":777}", rig.Browser.Session);
        rig.Settle();
        Assert.True(rig.Window.IsBusy);

        if (crashed) rig.Browser.Emit("Inspector.targetCrashed", "{}", rig.Browser.Session);
        else rig.Browser.Emit("Runtime.executionContextDestroyed", "{\"executionContextId\":2}", rig.Browser.Session);
        rig.Settle();
        Assert.False(rig.Window.IsBusy);
    }

    [Fact(DisplayName = "AC-11416.5 채우는 중에 탭이 닫히면(detachedFromTarget) 곧바로 풀리고 쪽지도 없다. 다시 열면 새 탭에 넣는다")]
    public void TabClosed()
    {
        using var rig = new Rig();
        Assert.Null(rig.Window.Open("A"));
        rig.Say("running");

        rig.Browser.CloseTab();
        rig.Settle();
        Assert.False(rig.Window.IsBusy);
        Assert.False(rig.Window.HasJob);
        rig.Browser.Clear();

        Assert.Null(rig.Window.Open("B"));
        Assert.Equal(new[]
        {
            "Target.createTarget", "Target.attachToTarget", "Page.enable", "Runtime.enable", "Runtime.addBinding",
            "Page.addScriptToEvaluateOnNewDocument", "Page.navigate", "Page.bringToFront",
        }, rig.Browser.Methods);
        Assert.Equal(new[] { "쪽지:B" }, rig.Browser.Scripts);
    }

    [Fact(DisplayName = "AC-11416.5 다른 세션의 알림 · 다른 이름의 통로 · 정해 둔 세 낱말 밖의 글은 버린다")]
    public void OtherSignals()
    {
        using var rig = new Rig();
        Assert.Null(rig.Window.Open("A"));

        rig.Browser.Say("running", session: "S-OTHER");
        rig.Browser.Say("running", name: "other");
        rig.Say("RUNNING");
        rig.Say("running ");
        rig.Say("비밀번호");
        rig.Browser.Emit("Runtime.bindingCalled", "{\"name\":\"sskErpFill\",\"payload\":5}", rig.Browser.Session);
        rig.Browser.Emit("Runtime.bindingCalled", "{}", rig.Browser.Session);
        rig.Settle();
        Assert.False(rig.Window.IsBusy);

        rig.Say("running");
        rig.Browser.Emit("Runtime.executionContextsCleared", "{}", "S-OTHER");
        rig.Browser.Emit("Target.detachedFromTarget", "{\"sessionId\":\"S-OTHER\"}", null);
        rig.Settle();
        Assert.True(rig.Window.IsBusy);
        Assert.True(rig.Window.HasJob);
    }

    [Fact(DisplayName = "AC-11416.6 drop이면 프로그램을 뺀다: 그 뒤 새로 연 화면에는 나오지 않고 창은 그대로다")]
    public void Drop()
    {
        using var rig = new Rig();
        Assert.Null(rig.Window.Open("A"));

        rig.Browser.Say("drop");

        Assert.True(Soon.Is(() => rig.Browser.Scripts.Length == 0));
        Assert.False(rig.Window.HasJob);
        Assert.False(rig.Window.IsBusy);
        Assert.False(rig.Browser.LetGo);
        Assert.Null(rig.Window.Open("B"));
        Assert.Equal(new[] { "쪽지:B" }, rig.Browser.Scripts);
    }

    [Fact(DisplayName = "AC-11416.6 새 쪽지로 바꾸는 사이에 온 앞 화면의 drop은 새 쪽지를 지우지 않는다")]
    public void DropFromOldPage()
    {
        using var rig = new Rig();
        Assert.Null(rig.Window.Open("A"));
        rig.Browser.Before = sent =>
        {
            if (sent.Method == "Page.removeScriptToEvaluateOnNewDocument") rig.Browser.Say("drop");
        };

        Assert.Null(rig.Window.Open("B"));
        rig.Browser.Before = null;
        rig.Settle();
        Assert.Equal(new[] { "쪽지:B" }, rig.Browser.Scripts);

        rig.Browser.Say("drop");
        Assert.True(Soon.Is(() => rig.Browser.Scripts.Length == 0));
    }

    [Fact(DisplayName = "AC-11416.6 채우기가 돌지 않은 채 30분이 지나면 프로그램을 뺀다(넣은 때부터)")]
    public void ExpiresAfterOpen()
    {
        using var rig = new Rig();
        Assert.Null(rig.Window.Open("A"));

        rig.Pass(TimeSpan.FromMinutes(30) - TimeSpan.FromSeconds(1));
        rig.Window.Tick();
        Assert.True(rig.Window.HasJob);

        rig.Pass(TimeSpan.FromSeconds(1));
        rig.Window.Tick();
        Assert.False(rig.Window.HasJob);
        Assert.Empty(rig.Browser.Scripts);
        Assert.False(rig.Browser.LetGo);
    }

    [Fact(DisplayName = "AC-11416.6 바쁜 동안에는 몇 시간이 지나도 빼지 않고, 바쁨이 풀린 때부터 다시 30분을 센다")]
    public void BusyKeepsJob()
    {
        using var rig = new Rig();
        Assert.Null(rig.Window.Open("A"));
        rig.Pass(TimeSpan.FromMinutes(20));
        rig.Say("running");
        rig.Pass(TimeSpan.FromHours(3));
        rig.Window.Tick();
        Assert.True(rig.Window.HasJob);

        rig.Browser.Reload();
        rig.Settle();
        rig.Pass(TimeSpan.FromMinutes(29));
        rig.Window.Tick();
        Assert.Equal(new[] { "쪽지:A" }, rig.Browser.Scripts);

        // 풀린 채로 또 온 idle은 시계를 되감지 않는다
        rig.Say("idle");
        rig.Pass(TimeSpan.FromMinutes(1));
        rig.Window.Tick();
        Assert.Empty(rig.Browser.Scripts);
    }

    [Fact(DisplayName = "AC-11416.1 ERP가 느려 여는 답이 늦어도 창은 열린 것이다(앞으로 가져오고 열림으로 답한다)")]
    public void SlowPage()
    {
        using var rig = new Rig();
        rig.Browser.Override = sent => sent.Method == "Page.navigate" ? "" : null;

        Assert.Null(rig.Window.Open("A"));
        Assert.Equal("Page.bringToFront", rig.Browser.Methods.Last());
        Assert.True(rig.Window.HasJob);
    }

    [Theory(DisplayName = "AC-11416.1 프로그램을 넣지 못하면 E-ERP-OPEN이고 반쯤 넣은 것을 남기지 않는다")]
    [InlineData("Target.attachToTarget")]
    [InlineData("Runtime.addBinding")]
    [InlineData("Page.addScriptToEvaluateOnNewDocument")]
    [InlineData("Page.navigate")]
    public void Refused(string method)
    {
        using var rig = new Rig();
        rig.Browser.Override = sent => sent.Method == method ? "{\"id\":" + sent.Id + ",\"error\":{\"code\":-32000,\"message\":\"x\"}}" : null;

        Assert.Equal("E-ERP-OPEN", rig.Window.Open("A"));
        Assert.False(rig.Window.HasJob);
        Assert.Empty(rig.Browser.Scripts);

        rig.Browser.Override = null;
        Assert.Null(rig.Window.Open("B"));
        Assert.Equal(new[] { "쪽지:B" }, rig.Browser.Scripts);
    }

    [Fact(DisplayName = "AC-11416.6 창이 닫힌 뒤(관 끊김) 열기는 E-ERP-OPEN이고 쪽지 · 바쁨이 남지 않는다")]
    public void BrowserGone()
    {
        using var rig = new Rig();
        Assert.Null(rig.Window.Open("A"));
        rig.Say("running");

        rig.Browser.Exit();
        Assert.True(rig.Cdp.Closed.WaitOne(10_000));

        Assert.Equal("E-ERP-OPEN", rig.Window.Open("B"));
        Assert.False(rig.Window.IsBusy);
        Assert.False(rig.Window.HasJob);
        rig.Window.Tick();
    }

    [Fact(DisplayName = "AC-11416.6 화면을 모두 닫았는데 브라우저가 뒤에 남아 있으면(엣지 백그라운드) 관을 놓아 끝낸다. 다른 탭이 있으면 그대로 둔다")]
    public void NoPagesLeft()
    {
        using var other = new Rig();
        Assert.Null(other.Window.Open("A"));
        other.Browser.CloseTab();
        other.Settle();
        other.Window.Tick();
        Assert.False(other.Browser.LetGo);

        using var last = new Rig();
        Assert.Null(last.Window.Open("A"));
        last.Browser.CloseTab(last: true);
        last.Settle();
        last.Window.Tick();
        Assert.True(Soon.Is(() => last.Browser.LetGo));
        Assert.True(last.Cdp.Closed.WaitOne(10_000));
    }

    [Fact(DisplayName = "AC-11416.6 여는 사이의 시계 확인(Tick)은 기다리지 않고 지나간다")]
    public async Task TickDoesNotWait()
    {
        using var rig = new Rig();
        using var opening = new ManualResetEventSlim(false);
        using var go = new ManualResetEventSlim(false);
        rig.Browser.Before = sent =>
        {
            if (sent.Method != "Page.enable") return;
            opening.Set();
            go.Wait(10_000);
        };
        var open = Task.Run(() => rig.Window.Open("A"));
        Assert.True(opening.Wait(10_000));

        var tick = Task.Run(() => rig.Window.Tick());
        Assert.Same(tick, await Task.WhenAny(tick, Task.Delay(5_000)));

        go.Set();
        Assert.Null(await open);
    }
    /// <summary>신호 글을 가짜 크롬의 JSON 글자 값 안에 넣을 수 있게 싼다.</summary>
    private static string Quote(string json) => json.Replace("\"", "\\\"");

    private const string DoneReport = "report:{\"s\":\"done\",\"days\":2,\"cells\":46,\"skipped\":1,\"failed\":0,\"missed\":0,\"why\":\"none\"}";

    [Fact(DisplayName = "AC-17013.1 Open(job, options): 회차마다 그 쪽지 · 옵션으로 글을 만들어 넣고, auto면 Page.bringToFront를 부르지 않는다")]
    public void AutoOpen()
    {
        using var rig = new Rig();

        Assert.Null(rig.Window.Open("A", new FillOptions { Auto = true, SkipConfirmed = true }));

        Assert.Equal(new[]
        {
            "Target.getTargets", "Target.attachToTarget", "Page.enable", "Runtime.enable", "Runtime.addBinding",
            "Page.addScriptToEvaluateOnNewDocument", "Page.navigate",
        }, rig.Browser.Methods);
        Assert.Equal(new[] { "auto쪽지:A+확정 건너뜀" }, rig.Browser.Scripts);

        // 옵션 없는 열기(사람 길)는 그대로 앞으로 가져온다
        Assert.Null(rig.Window.Open("B"));
        Assert.Equal("Page.bringToFront", rig.Browser.Methods.Last());
        Assert.Equal(new[] { "쪽지:B" }, rig.Browser.Scripts);
        Assert.Null(rig.Window.Open("C", null));
        Assert.Equal("Page.bringToFront", rig.Browser.Methods.Last());
    }

    [Fact(DisplayName = "AC-17013.1 창의 처음 값: auto 글은 FillScript.Build(job, options) 그대로")]
    public void AutoDefaults()
    {
        var parts = new ErpWindowParts();
        var job = FillJobCheck.Read(Jobs.Json())!;
        var options = new FillOptions { Auto = true, SkipConfirmed = true };

        Assert.Equal(FillScript.Build(job, options), parts.AutoScript(job, options));
    }

    [Fact(DisplayName = "AC-17013.3 report:를 받으면 Reported로 알리고, 그때 넣은 프로그램을 지운다(30분을 기다리지 않음). 뒤의 drop은 아무것도 하지 않는다")]
    public void Reported()
    {
        using var rig = new Rig();
        var got = new System.Collections.Concurrent.ConcurrentQueue<ErpReport>();
        rig.Window.Reported += got.Enqueue;
        Assert.Null(rig.Window.Open("A", new FillOptions { Auto = true }));
        rig.Say("running");
        Assert.True(rig.Window.IsBusy);

        rig.Say(Quote(DoneReport));

        Assert.True(Soon.Is(() => got.Count == 1));
        Assert.True(Soon.Is(() => rig.Browser.Scripts.Length == 0));
        Assert.False(rig.Window.HasJob);
        Assert.False(rig.Window.IsBusy);
        Assert.True(got.TryPeek(out var report));
        Assert.Equal("done", report!.Status);
        Assert.Equal(2, report.Days);
        Assert.Equal(46, report.Cells);
        Assert.Equal(1, report.Skipped);
        Assert.Equal(0, report.Failed);
        Assert.Equal(0, report.Missed);
        Assert.Equal("none", report.Why);

        rig.Say("drop");
        rig.Settle();
        Assert.Single(got);
        Assert.False(rig.Browser.LetGo);
        Assert.Equal(1, rig.Browser.Methods.Count(m => m == "Page.removeScriptToEvaluateOnNewDocument"));
    }

    [Theory(DisplayName = "AC-17013.3 모양이 아닌 report:는 버린다: 알리지 않고 프로그램도 그대로다")]
    [InlineData("report:")]
    [InlineData("report:{}")]
    [InlineData("report:{\"s\":\"won\",\"days\":0,\"cells\":0,\"skipped\":0,\"failed\":0,\"missed\":0,\"why\":\"none\"}")]
    [InlineData("report:{\"s\":\"done\",\"days\":0,\"cells\":0,\"skipped\":0,\"failed\":0,\"missed\":0,\"why\":\"none\",\"hospital\":\"x\"}")]
    public void BadReport(string word)
    {
        using var rig = new Rig();
        var got = 0;
        rig.Window.Reported += _ => Interlocked.Increment(ref got);
        Assert.Null(rig.Window.Open("A", new FillOptions { Auto = true }));

        rig.Say(Quote(word));
        Thread.Sleep(100);

        Assert.Equal(0, got);
        Assert.Equal(new[] { "auto쪽지:A" }, rig.Browser.Scripts);
        Assert.True(rig.Window.HasJob);
    }
}
