using System;
using System.Collections.Concurrent;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Threading;
using Precheck.Core.Erp;
using Xunit;

namespace Precheck.Core.Tests.Erp;

/// <summary>폰에서 시킨 채우기의 걸음 · 상태(spec phone-erp REQ-19404, design.md 5절).</summary>
public class PhoneErpRunTests
{
    private const string Done = "{\"s\":\"done\",\"days\":2,\"cells\":46,\"skipped\":1,\"failed\":0,\"missed\":0,\"why\":\"none\"}";

    private DateTimeOffset now = new DateTimeOffset(2026, 12, 23, 9, 0, 0, TimeSpan.Zero);

    /// <summary>세 날(그중 하루는 진료 0건), 빈칸 2(0건 날의 빈칸은 세지 않음).</summary>
    private const string Job = "{\"v\":1,\"id\":\"job-7\",\"hospital\":\"샘플정형외과의원\",\"source\":\"bit\",\"madeAt\":1765500000000,"
        + "\"cells\":[{\"j\":1,\"box\":\"환자현황\",\"row\":\"신환\"},{\"j\":2,\"field\":\"주사1회환자\"}],"
        + "\"days\":[{\"date\":\"2026-12-01\",\"zero\":false,\"values\":[\"98765\",null]},{\"date\":\"2026-12-02\",\"zero\":true,\"values\":[null,null]},"
        + "{\"date\":\"2026-12-04\",\"zero\":false,\"values\":[null,\"3\"]}]}";

    private FillRun Run(string job = Job) => FillRun.Of(FillJobCheck.Read(job)!, () => now);

    private static FillStep Step(string word) => FillStep.Parse(word)!;

    private static string Reply(FillStatus status) => JsonSerializer.Serialize(status.Reply());

    /// <summary>관으로 보냈다가 다시 읽은 것.</summary>
    private static FillStatus? Sent(FillStatus status)
    {
        using var json = JsonDocument.Parse(status.Frame());
        return FillStatus.Read(json.RootElement);
    }

    // ---- 걸음 글 -----------------------------------------------------------------------------------------

    [Theory(DisplayName = "AC-19404.2 걸음 신호 step:몇째:모두:날짜:scan|fill|save를 읽는다")]
    [InlineData("step:1:3:2026-12-01:scan", 1, 3, "2026-12-01", "scan")]
    [InlineData("step:31:31:2026-12-31:fill", 31, 31, "2026-12-31", "fill")]
    [InlineData("step:2:366:2024-02-29:save", 2, 366, "2024-02-29", "save")]
    public void ReadsStep(string word, int i, int of, string day, string step)
    {
        var got = FillStep.Parse(word);
        Assert.NotNull(got);
        Assert.Equal((i, of, day, step), (got!.I, got.Of, got.Day, got.Step));
    }

    [Theory(DisplayName = "AC-19404.2 모양이 다른 걸음은 버린다(0 · 앞자리 0 · 모두보다 큼 · 없는 날짜 · 모르는 걸음 · 덧붙인 글 · 너무 긺)")]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("step:")]
    [InlineData("step:0:3:2026-12-01:scan")]
    [InlineData("step:01:3:2026-12-01:scan")]
    [InlineData("step:4:3:2026-12-01:scan")]
    [InlineData("step:1:1000:2026-12-01:scan")]
    [InlineData("step:1:3:2026-13-01:scan")]
    [InlineData("step:1:3:2026-02-30:fill")]
    [InlineData("step:1:3:20261201:fill")]
    [InlineData("step:1:3:2026-12-01:open")]
    [InlineData("step:1:3:2026-12-01:SAVE")]
    [InlineData("step:1:3:2026-12-01:save\n")]
    [InlineData("step:1:3:2026-12-01:save:98765")]
    [InlineData(" step:1:3:2026-12-01:save")]
    [InlineData("step:-1:3:2026-12-01:save")]
    [InlineData("step:１:3:2026-12-01:save")]
    [InlineData("step:99999999999999999999999999999999999999999999:3:2026-12-01:save")]
    public void DropsBadStep(string? word) => Assert.Null(FillStep.Parse(word));

    // ---- 상태 --------------------------------------------------------------------------------------------

    [Fact(DisplayName = "AC-19404.2 연 뒤는 step open · i 0 · of 0 · day null, 걸음이 오면 그 날 · 몇째 · 걸음이고, 끝나면 끝난 때 · 진료 있는 날 수 · 그 날들의 빈칸 수 · 결과 셈이다")]
    public void Goes()
    {
        var run = Run();
        run.Opened();
        Assert.True(run.IsLive);
        Assert.Equal("{\"v\":1,\"state\":\"run\",\"run\":{\"id\":\"job-7\",\"from\":\"2026-12-01\",\"to\":\"2026-12-04\",\"days\":2,\"i\":0,\"of\":0,\"day\":null,\"step\":\"open\"}}",
            Reply(run.Status(false)));

        Assert.False(run.Step(Step("step:1:2:2026-12-01:scan")));
        Assert.False(run.Step(Step("step:2:2:2026-12-04:save")));
        Assert.Equal("{\"v\":1,\"state\":\"run\",\"run\":{\"id\":\"job-7\",\"from\":\"2026-12-01\",\"to\":\"2026-12-04\",\"days\":2,\"i\":2,\"of\":2,\"day\":\"2026-12-04\",\"step\":\"save\"}}",
            Reply(run.Status(true)));

        now = now.AddSeconds(90);
        Assert.True(run.End(ErpReport.Parse(Done)));
        Assert.False(run.IsLive);
        Assert.Equal("{\"v\":1,\"state\":\"end\",\"end\":{\"id\":\"job-7\",\"at\":" + now.ToUnixTimeMilliseconds()
            + ",\"from\":\"2026-12-01\",\"to\":\"2026-12-04\",\"days\":2,\"blank\":2,\"report\":" + Done.Replace("\"skipped\":1", "\"skipped\":0") + "}}", Reply(run.Status(false)));
    }

    [Fact(DisplayName = "AC-19404.2 끝은 처음 것만 남는다: 뒤늦은 결과 · 걸음 · 멈추기는 아무것도 바꾸지 않는다")]
    public void FirstEndWins()
    {
        var run = Run();
        Assert.True(run.End(null));
        var ended = Reply(run.Status(false));
        Assert.EndsWith("\"report\":null}}", ended);
        now = now.AddMinutes(1);
        Assert.False(run.End(ErpReport.Parse(Done)));
        Assert.False(run.Step(Step("step:1:2:2026-12-01:fill")));
        Assert.False(run.Stop());
        Assert.False(run.TimedOut());
        Assert.Equal(ended, Reply(run.Status(false)));
    }

    [Theory(DisplayName = "AC-19404.5 AC-19405.5 로그인 · 다른 화면 · 다른 병원 보고: 칸을 채우거나 저장한 걸음이 있었으면 결과 모름(그 전에 저장한 날이 있을 수 있다), 살펴보기까지였으면 보고 그대로다")]
    [InlineData("login", null, true)]
    [InlineData("login", "scan", true)]
    [InlineData("elsewhere", "scan", true)]
    [InlineData("login", "fill", false)]
    [InlineData("login", "save", false)]
    [InlineData("elsewhere", "fill", false)]
    [InlineData("hospital", "save", false)]
    [InlineData("stopped", "save", true)]
    [InlineData("blocked", "fill", true)]
    [InlineData("done", "save", true)]
    public void HalfWay(string status, string? step, bool kept)
    {
        var run = Run();
        if (step != null)
        {
            run.Step(Step("step:1:2:2026-12-01:scan"));
            run.Step(Step("step:1:2:2026-12-01:" + step));
        }
        var report = "{\"s\":\"" + status + "\",\"days\":0,\"cells\":0,\"skipped\":0,\"failed\":0,\"missed\":0,\"why\":\"none\"}";
        Assert.True(run.End(ErpReport.Parse(report)));
        Assert.EndsWith("\"report\":" + (kept ? report : "null") + "}}", Reply(run.Status(false)));
    }

    /// <summary>erp-fill의 skipped에는 쪽지의 진료 0건 날도 들어 있다. 이 쪽지(Job)에는 0건 날이 하루다.</summary>
    [Theory(DisplayName = "AC-19405.3 폰에 주는 건너뛴 날에서는 진료 0건 날을 뺀다: 0건 1일 + 확정 1일이면 1, 0건 날만이면 0, 시작도 못 하고 멈춰 0이면 0(음수 없음). 다른 셈은 그대로다")]
    [InlineData("done", 2, 1)]
    [InlineData("done", 1, 0)]
    [InlineData("stopped", 1, 0)]
    [InlineData("blocked", 0, 0)]
    public void SkippedWithoutZeroDays(string status, int sent, int shown)
    {
        string Report(int skipped) => "{\"s\":\"" + status + "\",\"days\":1,\"cells\":23,\"skipped\":" + skipped + ",\"failed\":1,\"missed\":2,\"why\":\"w1\"}";
        var run = Run();
        run.Step(Step("step:1:2:2026-12-01:save"));
        Assert.True(run.End(ErpReport.Parse(Report(sent))));
        Assert.EndsWith("\"report\":" + Report(shown) + "}}", Reply(run.Status(false)));
        // 관을 건너도 다시 빼지 않는다
        Assert.Equal(Reply(run.Status(false)), Reply(Sent(run.Status(false))!));
    }

    [Fact(DisplayName = "AC-19405.3 진료 0건 날이 없는 쪽지면 건너뛴 날은 보고 그대로다")]
    public void SkippedAsIs()
    {
        var run = Run(Job.Replace("\"zero\":true", "\"zero\":false"));
        run.End(ErpReport.Parse(Done));
        Assert.EndsWith("\"report\":" + Done + "}}", Reply(run.Status(false)));
    }

    [Fact(DisplayName = "AC-19404.6 열고 2분 동안 신호가 없거나 하던 중 10분 동안 신호가 없으면 넘은 것이다(연 때 · 마지막 걸음부터 센다)")]
    public void TimesOut()
    {
        Assert.Equal(TimeSpan.FromMinutes(2), FillRun.FirstSignal);
        Assert.Equal(TimeSpan.FromMinutes(10), FillRun.Silence);
        var quiet = Run();
        now = now.AddMinutes(1);
        quiet.Opened();
        now = now.AddSeconds(119);
        Assert.False(quiet.TimedOut());
        now = now.AddSeconds(1);
        Assert.True(quiet.TimedOut());

        var busy = Run();
        busy.Opened();
        now = now.AddSeconds(100);
        busy.Step(Step("step:1:2:2026-12-01:fill"));
        now = now.AddSeconds(599);
        Assert.False(busy.TimedOut());
        busy.Step(Step("step:1:2:2026-12-01:save"));
        now = now.AddSeconds(599);
        Assert.False(busy.TimedOut());
        now = now.AddSeconds(1);
        Assert.True(busy.TimedOut());
    }

    [Fact(DisplayName = "AC-19404.3 멈추기를 부탁한 뒤 온 걸음은 다시 멈추게 하라고 알린다(화면이 열리기 전에 눌러 첫 부탁이 사라진 경우)")]
    public void AsksAgain()
    {
        var run = Run();
        Assert.True(run.Stop());
        Assert.True(run.Step(Step("step:1:2:2026-12-01:scan")));
        Assert.True(run.Stop());
    }

    [Fact(DisplayName = "AC-19404.2 관으로 보낸 상태는 그대로 다시 읽히고(칸이 모자라거나 틀리면 버림), 아주 긴 이름표여도 1024바이트 안이다")]
    public void RoundTrips()
    {
        var run = Run(Job.Replace("job-7", new string('가', 64)));
        run.Step(Step("step:300:366:2026-12-04:save"));
        var running = run.Status(true);
        Assert.InRange(running.Frame().Length, 1, 1024);
        Assert.Equal(Reply(running), Reply(Sent(running)!));
        Assert.True(Sent(running)!.Busy);
        run.End(ErpReport.Parse(Done.Replace(":2,", ":2147483647,").Replace("\"none\"", "\"noSaveButton\"")));
        var ended = run.Status(false);
        Assert.InRange(ended.Frame().Length, 1, 1024);
        Assert.Equal(Reply(ended), Reply(Sent(ended)!));
        Assert.False(Sent(ended)!.Busy);
        Assert.Equal("none", Sent(FillStatus.None)!.State);
        // 사람이 [ERP 열기]로 채우는 중: 폰이 볼 상태는 없지만 바쁨은 안다
        Assert.True(Sent(FillStatus.Idle(true))!.Busy);
        Assert.Equal("none", Sent(FillStatus.Idle(true))!.State);

        foreach (var bad in new[]
        {
            "[]", "{}", "{\"state\":1}", "{\"state\":\"won\",\"busy\":false}", "{\"state\":\"none\"}", "{\"state\":\"run\",\"busy\":false}",
            Encoding.UTF8.GetString(ended.Frame()).Replace("\"blank\":2", "\"blank\":-2"),
            Encoding.UTF8.GetString(ended.Frame()).Replace("\"done\"", "\"won\""),
            Encoding.UTF8.GetString(running.Frame()).Replace("\"save\"", "\"샘플정형외과의원\""),
            Encoding.UTF8.GetString(running.Frame()).Replace("\"2026-12-04\"", "5"),
        })
        {
            using var json = JsonDocument.Parse(bad);
            Assert.Null(FillStatus.Read(json.RootElement));
        }
    }

    [Fact(DisplayName = "AC-19404.9 상태에는 칸 값 · 병원 이름이 없다")]
    public void NoValues()
    {
        var run = Run();
        run.Step(Step("step:1:2:2026-12-01:fill"));
        var text = Reply(run.Status(true)) + Encoding.UTF8.GetString(run.Status(true).Frame());
        run.End(ErpReport.Parse(Done));
        text += Reply(run.Status(false)) + Encoding.UTF8.GetString(run.Status(false).Frame());
        Assert.DoesNotContain("98765", text);
        Assert.DoesNotContain("샘플", text);
        Assert.DoesNotContain("신환", text);
    }

    // ---- 넣는 글 -----------------------------------------------------------------------------------------

    [Fact(DisplayName = "AC-19404.8 넣는 글: Steps가 참일 때만 셋째 인자 끝에 steps가 붙고, 사람이 여는 글 · ERP 자동 마감의 글은 한 글자도 다르지 않다")]
    public void Script()
    {
        const string program = "/* 프로그램 */";
        string Tail(FillOptions? options)
        {
            var text = FillScript.Build("{}", program, FillScript.Origin, options);
            return text.Substring(text.IndexOf("sskErpFillStart", StringComparison.Ordinal));
        }

        Assert.Equal("sskErpFillStart(JSON.parse(\"{}\"), globalThis.sskErpFill)\n})()\n", Tail(null));
        Assert.Equal("sskErpFillStart(JSON.parse(\"{}\"), globalThis.sskErpFill, {\"auto\":true,\"skipConfirmed\":true})\n})()\n", Tail(new FillOptions { Auto = true, SkipConfirmed = true }));
        Assert.Equal("sskErpFillStart(JSON.parse(\"{}\"), globalThis.sskErpFill, {\"auto\":true,\"skipConfirmed\":false})\n})()\n", Tail(new FillOptions { Auto = true }));
        Assert.Equal("sskErpFillStart(JSON.parse(\"{}\"), globalThis.sskErpFill, {\"auto\":true,\"skipConfirmed\":true,\"steps\":true})\n})()\n",
            Tail(new FillOptions { Auto = true, SkipConfirmed = true, Steps = true }));
    }
}

/// <summary>ERP 창 하나에서 폰 채우기의 신호 · 멈추기 · 빼기(가짜 크롬).</summary>
public class PhoneErpWindowTests
{
    private const string Report = "report:{\\\"s\\\":\\\"done\\\",\\\"days\\\":2,\\\"cells\\\":46,\\\"skipped\\\":1,\\\"failed\\\":0,\\\"missed\\\":0,\\\"why\\\":\\\"none\\\"}";
    private const string FillWord = "step:1:2:2026-11-02:fill";
    private static readonly FillOptions Phone = new FillOptions { Auto = true, SkipConfirmed = true, Steps = true };

    private sealed class Rig : IDisposable
    {
        public Rig(double callSeconds = 10)
        {
            Cdp = new CdpClient(Browser.ToBrowser, Browser.FromBrowser);
            Window = new ErpWindow(Cdp, new ErpWindowParts
            {
                Script = job => "쪽지:" + job,
                AutoScript = (job, _) => "auto쪽지:" + job,
                CallTimeout = TimeSpan.FromSeconds(callSeconds),
                NavigateTimeout = TimeSpan.FromMilliseconds(300),
                Now = () => Clock,
            });
            Window.Stepped += step => Steps.Enqueue(step.I + "/" + step.Of + " " + step.Day + " " + step.Step);
            Window.Reported += Reports.Enqueue;
            Window.Lost += () => Interlocked.Increment(ref lost);
        }

        private int lost;

        public DateTimeOffset Clock { get; set; } = new DateTimeOffset(2026, 12, 23, 9, 0, 0, TimeSpan.Zero);
        public FakeBrowser Browser { get; } = new FakeBrowser();
        public CdpClient Cdp { get; }
        public ErpWindow Window { get; }
        public ConcurrentQueue<string> Steps { get; } = new ConcurrentQueue<string>();
        public ConcurrentQueue<ErpReport> Reports { get; } = new ConcurrentQueue<ErpReport>();
        public int Lost => Volatile.Read(ref lost);

        /// <summary>신호를 보내고 그 뒤 알림까지 처리될 때까지 기다린다.</summary>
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

    [Fact(DisplayName = "AC-19404.2 채우는 동안 온 걸음은 차례대로 Stepped로 알리고, 모양이 틀린 걸음은 버린다")]
    public void Steps()
    {
        using var rig = new Rig();
        Assert.Null(rig.Window.Open("A", Phone));
        rig.Say("step:1:2:2026-11-02:scan");
        rig.Say("running");
        rig.Say(FillWord);
        rig.Say("step:1:2:2026-11-02:won");
        rig.Say("step:1:2:2026-11-02:save");
        Assert.Equal(new[] { "1/2 2026-11-02 scan", "1/2 2026-11-02 fill", "1/2 2026-11-02 save" }, rig.Steps.ToArray());
        Assert.True(rig.Window.IsBusy);
        rig.Say(Report);
        Assert.True(Soon.Is(() => rig.Reports.Count == 1));
        rig.Say(FillWord);
        Assert.Equal(3, rig.Steps.Count);
        Assert.Equal(0, rig.Lost);
    }

    [Fact(DisplayName = "AC-19404.2 살펴보기가 30분을 넘어도 걸음이 오는 동안은 쪽지를 낡은 것으로 빼지 않는다(그 뒤 걸음 · 결과도 온다)")]
    public void LongScan()
    {
        using var rig = new Rig();
        Assert.Null(rig.Window.Open("A", Phone));
        for (var minutes = 0; minutes < 40; minutes += 8)
        {
            rig.Clock += TimeSpan.FromMinutes(8);
            rig.Say("step:1:2:2026-11-02:scan");
            rig.Window.Tick();
        }
        Assert.True(rig.Window.HasJob);
        Assert.Equal(5, rig.Steps.Count);
        // 걸음이 끊기면 지금처럼 30분 뒤에 뺀다
        rig.Clock += ErpWindow.KeepJob;
        rig.Window.Tick();
        Assert.False(rig.Window.HasJob);
    }

    [Fact(DisplayName = "AC-19404.8 사람이 연 쪽지 · Steps 없는 auto(ERP 자동 마감)에서는 걸음 · 끊김을 알리지 않고 보내는 부르기도 그대로다")]
    public void OthersUntouched()
    {
        foreach (var options in new[] { null, new FillOptions { Auto = true, SkipConfirmed = true } })
        {
            using var rig = new Rig();
            Assert.Null(rig.Window.Open("A", options));
            var add = rig.Browser.Calls.Single(c => c.Method == "Page.addScriptToEvaluateOnNewDocument");
            Assert.Equal(new[] { "source", "worldName" }, add.Args.EnumerateObject().Select(p => p.Name).ToArray());
            rig.Say("running");
            rig.Say(FillWord);
            rig.Browser.Emit("Inspector.targetCrashed", "{}", rig.Browser.Session);
            rig.Settle();
            Assert.Empty(rig.Steps);
            Assert.Equal(0, rig.Lost);
            // 화면이 죽어도 쪽지는 그대로다(지금과 같음)
            Assert.True(rig.Window.HasJob);
            rig.Browser.CloseTab();
            rig.Settle();
            Assert.Equal(0, rig.Lost);
        }
    }

    [Fact(DisplayName = "AC-19404.3 멈추기는 화면과 떨어진 자리에 한 줄을 지금 바로(runImmediately) 넣고 곧 빼며, 넣은 쪽지 · 화면은 그대로다")]
    public void Halts()
    {
        using var rig = new Rig();
        Assert.False(rig.Window.Halt());
        Assert.Empty(rig.Browser.Methods);
        Assert.Null(rig.Window.Open("A", Phone));
        rig.Browser.Clear();

        Assert.True(rig.Window.Halt());

        Assert.Equal(new[] { "Page.addScriptToEvaluateOnNewDocument", "Page.removeScriptToEvaluateOnNewDocument" }, rig.Browser.Methods);
        var add = rig.Browser.Calls[0];
        Assert.Equal("globalThis.sskErpFillHalt?.()", add.Text("source"));
        Assert.Equal("ssk-erp-fill", add.Text("worldName"));
        Assert.True(add.Args.GetProperty("runImmediately").GetBoolean());
        Assert.Equal(new[] { "auto쪽지:A" }, rig.Browser.Scripts);
        Assert.True(rig.Window.HasJob);

        rig.Browser.Override = sent => sent.Method == "Page.addScriptToEvaluateOnNewDocument" ? "{\"id\":" + sent.Id + ",\"error\":{\"code\":1,\"message\":\"x\"}}" : null;
        Assert.False(rig.Window.Halt());
    }

    [Fact(DisplayName = "AC-19404.6 빼기(Drop): 넣은 프로그램을 먼저 빼고 지금 화면도 멈추게 하며, 그 화면의 늦은 신호는 버린다. 바쁨이 풀려 새 쪽지를 받는다")]
    public void Drops()
    {
        using var rig = new Rig();
        Assert.Null(rig.Window.Open("A", Phone));
        rig.Say("running");
        rig.Browser.Clear();

        rig.Window.Drop();

        Assert.Equal(new[] { "Page.removeScriptToEvaluateOnNewDocument", "Page.addScriptToEvaluateOnNewDocument", "Page.removeScriptToEvaluateOnNewDocument" }, rig.Browser.Methods);
        Assert.Empty(rig.Browser.Scripts);
        Assert.False(rig.Window.HasJob);
        Assert.False(rig.Window.IsBusy);
        rig.Say(FillWord);
        rig.Say(Report);
        Thread.Sleep(50);
        Assert.Empty(rig.Steps);
        Assert.Empty(rig.Reports);

        Assert.Null(rig.Window.Open("B", Phone));
        Assert.Equal(new[] { "auto쪽지:B" }, rig.Browser.Scripts);
        rig.Say(FillWord);
        Assert.Single(rig.Steps);
    }

    private static readonly Func<Sent, string?> NoAnswerToRemove = sent => sent.Method == "Page.removeScriptToEvaluateOnNewDocument" ? "" : null;

    [Theory(DisplayName = "AC-19404.6 넣은 프로그램을 뺐는지 알 수 없으면(브라우저가 답하지 않음) 다음 화면에서 뒤늦게 혼자 채우지 않게 그 창을 닫는다: 신호가 없을 때 · 끝났을 때 · 끊겼을 때")]
    [InlineData("drop")]
    [InlineData("report")]
    [InlineData("reload")]
    public void ClosesWhenNotRemoved(string how)
    {
        using var rig = new Rig(0.3);
        Assert.Null(rig.Window.Open("A", Phone));
        rig.Say("running");
        rig.Browser.Override = NoAnswerToRemove;
        if (how == "drop") rig.Window.Drop();
        else if (how == "report") rig.Browser.Say(Report);
        else rig.Browser.Reload();
        Assert.True(Soon.Is(() => rig.Browser.LetGo));
        Assert.False(rig.Window.HasJob);
    }

    [Fact(DisplayName = "AC-19404.6 새로 넣을 때도 같다: 앞 것을 뺐는지 · 새 것을 넣었는지 알 수 없으면 E-ERP-OPEN이고 그 창을 닫는다. 이미 없다는 답(거절)이면 닫지 않는다")]
    public void ClosesWhenOpeningIsUnsure()
    {
        using (var rig = new Rig(0.3))
        {
            Assert.Null(rig.Window.Open("사람 쪽지"));
            rig.Browser.Override = NoAnswerToRemove;
            Assert.Equal("E-ERP-OPEN", rig.Window.Open("A", Phone));
            Assert.True(rig.Browser.LetGo);
        }
        using (var rig = new Rig(0.3))
        {
            rig.Browser.Override = sent => sent.Method == "Page.addScriptToEvaluateOnNewDocument" ? "" : null;
            Assert.Equal("E-ERP-OPEN", rig.Window.Open("A", Phone));
            Assert.True(rig.Browser.LetGo);
        }
        using (var rig = new Rig())
        {
            Assert.Null(rig.Window.Open("A", Phone));
            rig.Browser.Override = sent => sent.Method == "Page.removeScriptToEvaluateOnNewDocument" ? "{\"id\":" + sent.Id + ",\"error\":{\"code\":1,\"message\":\"x\"}}" : null;
            rig.Window.Drop();
            Assert.False(rig.Browser.LetGo);
        }
    }

    [Fact(DisplayName = "AC-19404.8 사람이 연 쪽지 · ERP 자동 마감은 지금 그대로다: 빼는 답이 없어도 창을 닫지 않는다")]
    public void OthersKeepWindow()
    {
        foreach (var options in new[] { null, new FillOptions { Auto = true, SkipConfirmed = true } })
        {
            using var rig = new Rig(0.3);
            Assert.Null(rig.Window.Open("A", options));
            rig.Browser.Override = NoAnswerToRemove;
            rig.Say("drop");
            Assert.True(Soon.Is(() => rig.Browser.Methods.Contains("Page.removeScriptToEvaluateOnNewDocument")));
            Thread.Sleep(600);
            Assert.False(rig.Browser.LetGo);
        }
    }

    [Theory(DisplayName = "AC-19404.6 AC-19405.5 결과 없이 끊기면(탭 닫힘 · 화면 죽음 · 채우던 화면이 새로 열림) 한 번 알리고, 다시 열린 화면에서 혼자 채우지 않게 프로그램을 뺀다")]
    [InlineData("tab")]
    [InlineData("crash")]
    [InlineData("reload")]
    [InlineData("context")]
    public void LosesFill(string how)
    {
        using var rig = new Rig();
        Assert.Null(rig.Window.Open("A", Phone));
        rig.Say("running");
        rig.Say(FillWord);
        if (how == "tab") rig.Browser.CloseTab();
        else if (how == "crash") rig.Browser.Emit("Inspector.targetCrashed", "{}", rig.Browser.Session);
        else if (how == "reload") rig.Browser.Reload();
        else rig.Browser.Emit("Runtime.executionContextDestroyed", "{\"executionContextId\":2}", rig.Browser.Session);
        rig.Settle();

        Assert.Equal(1, rig.Lost);
        Assert.False(rig.Window.HasJob);
        Assert.False(rig.Window.IsBusy);
        Assert.True(Soon.Is(() => rig.Browser.Scripts.Length == 0));
        Assert.Empty(rig.Reports);
        // 빼기 전에 새 화면이 먼저 열려 거기서 또 돌기 시작했을 수 있다(진짜 크롬에서 봄): 그 화면도 멈추게 한다. 화면이 없으면 부르지 않는다
        if (how == "reload" || how == "context") Assert.True(Soon.Is(() => HaltCalls(rig) == 1));
        else Assert.Equal(0, HaltCalls(rig));
        Assert.Null(rig.Window.Open("B", Phone));
    }

    private static int HaltCalls(Rig rig) => rig.Browser.Calls.Count(c => c.Method == "Page.addScriptToEvaluateOnNewDocument" && c.Text("source") == "globalThis.sskErpFillHalt?.()");

    [Theory(DisplayName = "AC-19404.5 AC-19405.5 화면을 떠나 끝난 보고(다른 화면 · 로그인 · 다른 병원)면 새로 열린 화면에서 또 돌지 않게 멈추기까지 하고 알린다. 다른 끝 · ERP 자동 마감은 그대로다")]
    [InlineData("elsewhere", true, 1)]
    [InlineData("login", true, 1)]
    [InlineData("hospital", true, 1)]
    [InlineData("done", true, 0)]
    [InlineData("stopped", true, 0)]
    [InlineData("elsewhere", false, 0)]
    [InlineData("login", false, 0)]
    public void LeavesPage(string status, bool steps, int halts)
    {
        using var rig = new Rig();
        Assert.Null(rig.Window.Open("A", new FillOptions { Auto = true, SkipConfirmed = true, Steps = steps }));
        rig.Say("running");
        rig.Say(Report.Replace("done", status));
        Assert.True(Soon.Is(() => rig.Reports.Count == 1));
        Assert.Equal(halts, HaltCalls(rig));
        Assert.Empty(rig.Browser.Scripts);
        Assert.False(rig.Window.HasJob);
    }

    [Fact(DisplayName = "AC-19404.6 끊긴 바로 뒤 새로 시킨 채우기는 앞 것을 멈추는 부탁에 걸리지 않는다")]
    public void HaltNeverHitsNewJob()
    {
        for (var i = 0; i < 20; i++)
        {
            using var rig = new Rig();
            Assert.Null(rig.Window.Open("A", Phone));
            rig.Say("running");
            rig.Browser.Reload();
            rig.Settle();
            Assert.Null(rig.Window.Open("B", Phone));
            Thread.Sleep(20);
            var adds = rig.Browser.Calls.Where(c => c.Method == "Page.addScriptToEvaluateOnNewDocument").Select(c => c.Text("source")).ToArray();
            Assert.Equal("auto쪽지:B", adds.Last());
        }
    }

    [Fact(DisplayName = "AC-19404.2 살펴보는 중에 화면이 새로 열린 것(로그인 화면에서 돌아옴 등)은 끊긴 것이 아니다")]
    public void ReloadWhileScanning()
    {
        using var rig = new Rig();
        Assert.Null(rig.Window.Open("A", Phone));
        rig.Say("step:1:2:2026-11-02:scan");
        rig.Browser.Reload();
        rig.Settle();
        Assert.Equal(0, rig.Lost);
        Assert.True(rig.Window.HasJob);
    }

    [Fact(DisplayName = "AC-19404.5 앞으로 가져오기(ToFront)는 Page.bringToFront 하나이고, 탭이 없으면 아무것도 하지 않는다")]
    public void Front()
    {
        using var rig = new Rig();
        rig.Window.ToFront();
        Assert.Empty(rig.Browser.Methods);
        Assert.Null(rig.Window.Open("A", Phone));
        Assert.DoesNotContain("Page.bringToFront", rig.Browser.Methods);
        rig.Window.ToFront();
        Assert.Equal("Page.bringToFront", rig.Browser.Methods.Last());
        rig.Browser.Exit();
        Assert.True(Soon.Is(() => rig.Cdp.IsClosed));
        rig.Window.ToFront();
    }

    [Fact(DisplayName = "AC-19406.3 부를 수 있는 관 이름은 그대로 11개다")]
    public void SameMethods() => Assert.Equal(11, CdpClient.Methods.Count);
}
