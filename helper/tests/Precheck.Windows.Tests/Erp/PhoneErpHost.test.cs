using System;
using System.Collections.Concurrent;
using System.IO;
using System.IO.Pipes;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Precheck.Core.Erp;
using Precheck.Core.Tests.Erp;
using Precheck.Windows.Erp;
using Xunit;

namespace Precheck.Windows.Tests.Erp;

/// <summary>
/// 폰에서 시킨 채우기의 창 쪽(spec phone-erp REQ-19404, design.md 5절): 부르는 쪽(ErpWindowLauncher) ↔ 진짜 이름 있는 관 ↔ 창 맡은 도우미(ErpWindowHost) ↔ 가짜 크롬.
/// </summary>
public class PhoneErpHostTests
{
    private const string Done = "{\"s\":\"done\",\"days\":1,\"cells\":2,\"skipped\":1,\"failed\":0,\"missed\":0,\"why\":\"none\"}";

    /// <summary>폰에 보이는 것: 이 쪽지의 진료 0건 날 하루가 건너뛴 날에서 빠진다(AC-19405.3).</summary>
    private static readonly string Shown = Done.Replace("\"skipped\":1", "\"skipped\":0");
    private static readonly string Job = FillJobCheck.Read(Jobs.Json())!;

    private static ErpWindowLauncher Calls(HostRig rig) => new ErpWindowLauncher(rig.Launcher);

    private static FakeBrowser Browser(HostRig rig) => rig.Windows.Last().Browser;

    private static void Report(HostRig rig, string json) => Browser(rig).Say(("report:" + json).Replace("\"", "\\\""));

    /// <summary>지금 상태를 웹에 줄 글로.</summary>
    private static string State(HostRig rig) => JsonSerializer.Serialize(Calls(rig).State()!.Reply());

    private static bool Becomes(HostRig rig, string part) => Soon.Is(() => State(rig).Contains(part));

    private sealed class Clock
    {
        private long ticks = new DateTimeOffset(2026, 12, 23, 9, 0, 0, TimeSpan.Zero).Ticks;

        public DateTimeOffset Now => new DateTimeOffset(Interlocked.Read(ref ticks), TimeSpan.Zero);

        public void Pass(TimeSpan time) => Interlocked.Add(ref ticks, time.Ticks);
    }

    private static HostRig Rig(out Clock clock)
    {
        var made = new Clock();
        clock = made;
        var rig = new HostRig("chrome", "edge");
        rig.Parts.Window = new ErpWindowParts { NavigateTimeout = TimeSpan.FromMilliseconds(500), Now = () => made.Now };
        return rig;
    }

    [Fact(DisplayName = "AC-19404.1 AC-19404.2 창이 없으면 켜서 저절로 채우는 글(확정된 날 건너뜀 · 걸음)을 넣고 연다. 앞으로 가져오지 않고, 걸음과 결과가 상태로 보인다")]
    public void FillsAndTells()
    {
        using var rig = Rig(out var clock);

        var opened = Calls(rig).Fill(Job);

        Assert.Null(opened.Code);
        Assert.Equal("chrome", opened.Browser);
        Assert.Equal(1, rig.Starts);
        Assert.Contains("\"skipConfirmed\":true,\"steps\":true}", Assert.Single(Browser(rig).Scripts));
        Assert.Contains("Page.navigate", Browser(rig).Methods);
        Assert.DoesNotContain("Page.bringToFront", Browser(rig).Methods);
        Assert.Contains("\"state\":\"run\",\"run\":{\"id\":\"job-1\",\"from\":\"2026-11-02\",\"to\":\"2026-11-03\",\"days\":1,\"i\":0,\"of\":0,\"day\":null,\"step\":\"open\"}", State(rig));

        Browser(rig).Say("step:1:1:2026-11-02:scan");
        Assert.True(Becomes(rig, "\"i\":1,\"of\":1,\"day\":\"2026-11-02\",\"step\":\"scan\""));
        Browser(rig).Say("running");
        Browser(rig).Say("step:1:1:2026-11-02:save");
        Assert.True(Becomes(rig, "\"step\":\"save\""));

        clock.Pass(TimeSpan.FromSeconds(30));
        Report(rig, Done);
        Assert.True(Becomes(rig, "\"state\":\"end\",\"end\":{\"id\":\"job-1\",\"at\":" + clock.Now.ToUnixTimeMilliseconds()
            + ",\"from\":\"2026-11-02\",\"to\":\"2026-11-03\",\"days\":1,\"blank\":1,\"report\":" + Shown + "}"));
        Assert.Empty(Browser(rig).Scripts);

        // 창이 있으면 그 창을 다시 쓴다
        Assert.Null(Calls(rig).Fill(FillJobCheck.Read(Jobs.Json("job-2"))!).Code);
        Assert.Equal(1, rig.Starts);
        Assert.Single(rig.Windows);
        Assert.Contains("\"run\":{\"id\":\"job-2\"", State(rig));
    }

    [Fact(DisplayName = "AC-19404.4 채우는 중(살펴보기 · 열기 포함)이면 폰이든 PC [ERP 열기]든 E-ERP-BUSY이고 하던 것은 그대로다. 끝나면 다시 열린다")]
    public void OneAtATime()
    {
        using var rig = Rig(out _);
        Assert.Null(Calls(rig).Probe());
        Assert.Equal(0, rig.Starts);
        Assert.Null(Calls(rig).Fill(Job).Code);

        var other = FillJobCheck.Read(Jobs.Json("job-2"))!;
        Assert.Equal("E-ERP-BUSY", Calls(rig).Probe());
        Assert.Equal("E-ERP-BUSY", Calls(rig).Fill(other).Code);
        Assert.Equal("E-ERP-BUSY", rig.Open(other).Code);
        Assert.Contains("job-1", Assert.Single(Browser(rig).Scripts));
        Assert.Contains("\"run\":{\"id\":\"job-1\"", State(rig));

        Report(rig, Done);
        Assert.True(Becomes(rig, "\"state\":\"end\""));
        Assert.Null(Calls(rig).Probe());
        Assert.Null(rig.Open(other).Code);
        // 사람이 연 뒤에도 폰 채우기의 끝 결과는 그대로이고, 도는 것으로 보이지 않는다
        Assert.Contains("\"end\":{\"id\":\"job-1\"", State(rig));
        Assert.Contains("\"report\":" + Shown, State(rig));
    }

    [Fact(DisplayName = "AC-19404.4 PC에서 [덮어쓰고 저장 시작]으로 채우는 중이면 폰 채우기는 E-ERP-BUSY이고, 폰이 볼 상태는 none이다. 멈추기도 사람이 하는 것을 건드리지 않는다")]
    public void PersonIsFilling()
    {
        using var rig = Rig(out _);
        Assert.Null(rig.Open(Job).Code);
        Assert.Null(Calls(rig).Probe());
        Browser(rig).Say("running");
        Assert.True(Soon.Is(() => Calls(rig).Probe() == "E-ERP-BUSY"));
        Assert.Equal("E-ERP-BUSY", Calls(rig).Fill(Job).Code);
        Assert.Contains("\"state\":\"none\"", State(rig));
        Browser(rig).Clear();
        Assert.True(Calls(rig).Stop());
        Assert.Empty(Browser(rig).Methods);
    }

    [Fact(DisplayName = "AC-19404.2 AC-19404.3 창이 없으면 상태는 none, 멈추기는 ok이고 창을 켜지 않는다. 창 맡은 도우미가 살아 있는데 닿지 못하면 모름이다(없다고 하지 않음)")]
    public void NothingOpen()
    {
        using var rig = Rig(out _);
        rig.Launcher.ConnectWait = TimeSpan.FromMilliseconds(200);
        Assert.Contains("\"state\":\"none\"", State(rig));
        Assert.True(Calls(rig).Stop());
        Assert.Equal(0, rig.Starts);
        Assert.Empty(rig.Windows);

        rig.Launcher.IsHostAlive = () => true;
        Assert.Null(Calls(rig).State());
        Assert.False(Calls(rig).Stop());
        Assert.Equal(0, rig.Starts);
    }

    [Fact(DisplayName = "AC-19404.3 멈추기는 한 줄을 그 자리에서 돌려 부탁하고, 화면이 열리기 전에 눌렀으면 첫 걸음에 다시 부탁한다. stopped 결과로 끝난다")]
    public void Stops()
    {
        using var rig = Rig(out _);
        Assert.Null(Calls(rig).Fill(Job).Code);
        int Asked() => Browser(rig).Calls.Count(c => c.Method == "Page.addScriptToEvaluateOnNewDocument" && c.Text("source") == "globalThis.sskErpFillHalt?.()");

        Assert.True(Calls(rig).Stop());
        Assert.Equal(1, Asked());
        Assert.Contains("\"state\":\"run\"", State(rig));

        Browser(rig).Say("step:1:1:2026-11-02:scan");
        Assert.True(Soon.Is(() => Asked() == 2));
        Report(rig, Done.Replace("done", "stopped"));
        Assert.True(Becomes(rig, "\"s\":\"stopped\""));
        Assert.True(Calls(rig).Stop());
        Assert.Equal(2, Asked());
    }

    [Theory(DisplayName = "AC-19404.5 AC-19405.5 로그인이 풀려 있으면 login으로 끝내고 그 창을 앞으로 가져온다. 칸을 채운 뒤에 풀렸으면 결과 모름이고 앞으로 가져오기는 같다")]
    [InlineData(false)]
    [InlineData(true)]
    public void NeedsLogin(bool afterFill)
    {
        using var rig = Rig(out _);
        Assert.Null(Calls(rig).Fill(Job).Code);
        if (afterFill) Browser(rig).Say("step:1:1:2026-11-02:fill");
        var login = "{\"s\":\"login\",\"days\":0,\"cells\":0,\"skipped\":0,\"failed\":0,\"missed\":0,\"why\":\"none\"}";
        Report(rig, login);
        Assert.True(Becomes(rig, "\"report\":" + (afterFill ? "null" : login)));
        Assert.True(Soon.Is(() => Browser(rig).Methods.Contains("Page.bringToFront")));
        Assert.Empty(Browser(rig).Scripts);
    }

    [Fact(DisplayName = "AC-19404.5 화면을 떠나 먼저 끝난 뒤(elsewhere) 새로 열린 로그인 화면이 login을 알려도 그 창을 앞으로 가져온다(결과는 처음 것 그대로)")]
    public void LoginAfterLeaving()
    {
        using var rig = Rig(out _);
        Assert.Null(Calls(rig).Fill(Job).Code);
        Browser(rig).Say("step:1:1:2026-11-02:fill");
        const string left = "\"days\":0,\"cells\":0,\"skipped\":0,\"failed\":0,\"missed\":0,\"why\":\"none\"}";
        Report(rig, "{\"s\":\"elsewhere\"," + left);
        Assert.True(Becomes(rig, "\"report\":null"));
        Assert.DoesNotContain("Page.bringToFront", Browser(rig).Methods);
        Report(rig, "{\"s\":\"login\"," + left);
        Assert.True(Soon.Is(() => Browser(rig).Methods.Contains("Page.bringToFront")));
        Assert.Contains("\"report\":null", State(rig));
    }

    [Theory(DisplayName = "AC-19404.6 열고 2분 · 하던 중 10분 신호가 없으면 넣은 프로그램을 빼고 결과 모름으로 끝낸다. 그 뒤에는 다시 채울 수 있다")]
    [InlineData(false, 120)]
    [InlineData(true, 600)]
    public void TimesOut(bool signalled, int seconds)
    {
        using var rig = Rig(out var clock);
        Assert.Null(Calls(rig).Fill(Job).Code);
        if (signalled)
        {
            Browser(rig).Say("running");
            Browser(rig).Say("step:1:1:2026-11-02:fill");
            Assert.True(Becomes(rig, "\"step\":\"fill\""));
        }
        clock.Pass(TimeSpan.FromSeconds(seconds - 1));
        Thread.Sleep(200);
        Assert.Contains("\"state\":\"run\"", State(rig));
        Assert.Contains("job-1", Assert.Single(Browser(rig).Scripts));

        clock.Pass(TimeSpan.FromSeconds(1));
        Assert.True(Becomes(rig, "\"report\":null"));
        Assert.True(Soon.Is(() => Browser(rig).Scripts.Length == 0));
        // 뒤늦은 신호는 새 상태를 만들지 않는다
        Report(rig, Done);
        Thread.Sleep(100);
        Assert.Contains("\"report\":null", State(rig));
        Assert.Null(Calls(rig).Fill(FillJobCheck.Read(Jobs.Json("job-2"))!).Code);
    }

    [Fact(DisplayName = "AC-19404.2 AC-19404.6 채우던 탭이 닫히면 결과 모름으로 끝나고, 창이 다 닫혀 도우미가 끝나면 none이다")]
    public void WindowGone()
    {
        using var rig = Rig(out _);
        Assert.Null(Calls(rig).Fill(Job).Code);
        Browser(rig).Say("step:1:1:2026-11-02:fill");
        Browser(rig).CloseTab();
        Assert.True(Becomes(rig, "\"report\":null"));

        Browser(rig).Exit();
        Assert.True(Becomes(rig, "\"state\":\"none\""));
        Assert.Equal(1, rig.Starts);
    }

    [Fact(DisplayName = "AC-19404.7 앞 판 도우미가 맡은 창이면 쪽지를 넘기지 않고 E-ERP-WINDOW다. 상태는 none, 멈추기는 ok다")]
    public async Task OldHost()
    {
        var name = "ssk-erp-test-" + Guid.NewGuid().ToString("N");
        var got = new ConcurrentQueue<string>();
        using var stop = new CancellationTokenSource();
        // 0.32.1의 창 맡은 도우미: 모르는 글이면 {code: E-ERP-JOB}으로 답한다
        var old = Task.Run(() =>
        {
            while (!stop.IsCancellationRequested)
            {
                using var server = ErpPipe.NewServer(name);
                var waiting = server.BeginWaitForConnection(null, null);
                while (!waiting.AsyncWaitHandle.WaitOne(20)) if (stop.IsCancellationRequested) return;
                try
                {
                    server.EndWaitForConnection(waiting);
                }
                catch (IOException)
                {
                    continue;
                }
                var request = ErpPipe.ReadFrame(server, ErpPipe.MaxFrame, TimeSpan.FromSeconds(5));
                if (request == null) continue;
                got.Enqueue(Encoding.UTF8.GetString(request));
                ErpPipe.WriteFrame(server, Encoding.UTF8.GetBytes("{\"code\":\"E-ERP-JOB\",\"browser\":\"chrome\"}"), TimeSpan.FromSeconds(5));
                ErpPipe.ReadFrame(server, 0, TimeSpan.FromSeconds(5));
            }
        });
        var started = 0;
        var launcher = new ErpWindowLauncher(new ErpLauncherParts
        {
            PipeName = name,
            StartHost = () => Interlocked.Increment(ref started) > 0,
            ConnectWait = TimeSpan.FromSeconds(5),
        });

        Assert.Equal("E-ERP-WINDOW", launcher.Probe());
        Assert.Equal("E-ERP-WINDOW", launcher.Fill(Job).Code);
        Assert.Equal("none", launcher.State()!.State);
        Assert.True(launcher.Stop());

        Assert.Equal(0, started);
        Assert.NotEmpty(got);
        Assert.All(got, text => Assert.DoesNotContain("job", text));
        stop.Cancel();
        await old;
    }

    [Fact(DisplayName = "AC-19404.7 상태를 못 읽거나(깨진 답 · 답 없음) 다른 사람이 연 관이면 쪽지를 보내지 않고 E-ERP-OPEN이다")]
    public async Task BrokenHost()
    {
        foreach (var answer in new[] { "x", "[]", "{\"state\":\"won\",\"busy\":false}", "{\"state\":\"run\",\"busy\":true}" })
        {
            var name = "ssk-erp-test-" + Guid.NewGuid().ToString("N");
            using var server = ErpPipe.NewServer(name);
            string? got = null;
            var serve = Task.Run(() =>
            {
                server.WaitForConnection();
                got = Encoding.UTF8.GetString(ErpPipe.ReadFrame(server, ErpPipe.MaxFrame, TimeSpan.FromSeconds(5)) ?? new byte[0]);
                ErpPipe.WriteFrame(server, Encoding.UTF8.GetBytes(answer), TimeSpan.FromSeconds(5));
                ErpPipe.ReadFrame(server, 0, TimeSpan.FromSeconds(5));
            });
            var launcher = new ErpWindowLauncher(new ErpLauncherParts { PipeName = name, ConnectWait = TimeSpan.FromSeconds(5), StartHost = () => false });
            Assert.Equal("E-ERP-OPEN", launcher.Fill(Job).Code);
            await serve;
            Assert.Equal("{\"ask\":\"state\"}", got);
        }

        var foreign = "ssk-erp-test-" + Guid.NewGuid().ToString("N");
        using var other = ErpPipe.NewServer(foreign);
        Assert.Equal("E-ERP-OPEN", new ErpWindowLauncher(new ErpLauncherParts
        {
            PipeName = foreign,
            ConnectWait = TimeSpan.FromSeconds(5),
            IsMyProcess = _ => false,
        }).Probe());
    }

    [Theory(DisplayName = "AC-19405.5 쪽지를 넘긴 뒤 답을 못 받으면(끊김 · 시간 넘음) 다시 넘기지 않는다: 한 승인으로 두 번 채우지 않게 시작한 것으로 답하고, 웹이 상태를 물어 이어 본다")]
    [InlineData(true)]
    [InlineData(false)]
    public async Task HandsOverOnce(bool cut)
    {
        var name = "ssk-erp-test-" + Guid.NewGuid().ToString("N");
        var jobs = 0;
        using var stop = new CancellationTokenSource();
        var host = Task.Run(() =>
        {
            while (!stop.IsCancellationRequested)
            {
                using var server = ErpPipe.NewServer(name);
                var waiting = server.BeginWaitForConnection(null, null);
                while (!waiting.AsyncWaitHandle.WaitOne(20)) if (stop.IsCancellationRequested) return;
                try
                {
                    server.EndWaitForConnection(waiting);
                }
                catch (IOException)
                {
                    continue;
                }
                var request = ErpPipe.ReadFrame(server, ErpPipe.MaxFrame, TimeSpan.FromSeconds(5));
                if (request == null) continue;
                if (Encoding.UTF8.GetString(request).StartsWith("{\"ask\"", StringComparison.Ordinal))
                {
                    ErpPipe.WriteFrame(server, Encoding.UTF8.GetBytes("{\"state\":\"none\",\"busy\":false}"), TimeSpan.FromSeconds(5));
                    ErpPipe.ReadFrame(server, 0, TimeSpan.FromSeconds(5));
                    continue;
                }
                Interlocked.Increment(ref jobs);
                if (!cut) ErpPipe.ReadFrame(server, 0, TimeSpan.FromSeconds(5));
            }
        });
        var started = 0;
        var launcher = new ErpWindowLauncher(new ErpLauncherParts
        {
            PipeName = name,
            StartHost = () => Interlocked.Increment(ref started) > 0,
            ConnectWait = TimeSpan.FromSeconds(5),
            AnswerWait = TimeSpan.FromMilliseconds(500),
        });

        Assert.Null(launcher.Fill(Job).Code);

        Assert.Equal(1, Volatile.Read(ref jobs));
        Assert.Equal(0, started);
        stop.Cancel();
        await host;
    }

    [Fact(DisplayName = "AC-19404.6 있던 창이 답하지 않아 닫으며 채우지 못했으면 끊지 않고 E-ERP-OPEN으로 답한다. 다음에는 새 창으로 채운다")]
    public void ClosesSilentWindow()
    {
        using var rig = Rig(out _);
        rig.Parts.Window.CallTimeout = TimeSpan.FromMilliseconds(500);
        Assert.Null(Calls(rig).Fill(Job).Code);
        Report(rig, Done);
        Assert.True(Becomes(rig, "\"state\":\"end\""));
        Browser(rig).Override = sent => sent.Method == "Page.addScriptToEvaluateOnNewDocument" ? "" : null;
        var next = FillJobCheck.Read(Jobs.Json("job-2"))!;
        Assert.Equal("E-ERP-OPEN", Calls(rig).Fill(next).Code);
        Assert.True(Browser(rig).LetGo);
        Browser(rig).Exit();
        Assert.True(Soon.Is(() => !ErpWindowHost.IsOpen(rig.LockName)));
        Assert.Null(Calls(rig).Fill(next).Code);
        Assert.Equal(2, rig.Windows.Count);
    }

    [Fact(DisplayName = "AC-19404.4 창을 못 열면 그 번호로 답하고 앞 결과는 그대로다(도는 것으로 남지 않는다)")]
    public void CannotOpen()
    {
        using var none = new HostRig();
        Assert.Equal("E-ERP-NO-BROWSER", Calls(none).Fill(Job).Code);
        Assert.Equal(new[] { "erp.fill E-ERP-NO-BROWSER" }, none.Log.ToArray());

        using var rig = Rig(out _);
        Assert.Null(Calls(rig).Fill(Job).Code);
        Report(rig, Done);
        Assert.True(Becomes(rig, "\"state\":\"end\""));
        Browser(rig).Override = sent => sent.Method == "Page.addScriptToEvaluateOnNewDocument" ? "{\"id\":" + sent.Id + ",\"error\":{\"code\":1,\"message\":\"x\"}}" : null;
        Assert.Equal("E-ERP-OPEN", Calls(rig).Fill(FillJobCheck.Read(Jobs.Json("job-2"))!).Code);
        Assert.Contains("\"end\":{\"id\":\"job-1\"", State(rig));
        Assert.Null(Calls(rig).Probe());
    }

    [Fact(DisplayName = "AC-19404.8 [ERP 열기]의 답은 지금과 같은 두 칸이고, 폰 채우기 답에만 fill 칸이 있다. 모르는 물음 · 틀린 fill 칸은 창을 열지 않고 E-ERP-JOB이다")]
    public void Answers()
    {
        using var rig = Rig(out _);
        rig.Run();
        Assert.Equal("{\"code\":\"E-ERP-JOB\",\"browser\":\"\"}", Raw(rig, "{\"ask\":\"values\"}"));
        Assert.Equal("{\"code\":\"E-ERP-JOB\",\"browser\":\"\"}", Raw(rig, "{\"job\":" + Job + ",\"fill\":1}"));
        Assert.Empty(rig.Windows);
        Assert.Equal("{\"state\":\"none\",\"busy\":false}", Raw(rig, "{\"ask\":\"state\"}"));
        Assert.Equal("{\"state\":\"none\",\"busy\":false}", Raw(rig, "{\"ask\":\"stop\"}"));
        Assert.Equal("{\"code\":\"\",\"browser\":\"chrome\"}", Raw(rig, "{\"job\":" + Job + "}"));
        Assert.DoesNotContain("\"auto\"", Assert.Single(Browser(rig).Scripts).Substring(Browser(rig).Scripts[0].LastIndexOf("sskErpFillStart", StringComparison.Ordinal)));
        Assert.Equal("{\"code\":\"\",\"browser\":\"chrome\",\"fill\":true}", Raw(rig, "{\"job\":" + Job + ",\"fill\":true}"));
    }

    private static string Raw(HostRig rig, string request)
    {
        using var client = new NamedPipeClientStream(".", rig.Parts.PipeName, PipeDirection.InOut, PipeOptions.Asynchronous);
        client.Connect(10_000);
        Assert.True(ErpPipe.WriteFrame(client, Encoding.UTF8.GetBytes(request), TimeSpan.FromSeconds(5)));
        return Encoding.UTF8.GetString(ErpPipe.ReadFrame(client, 1024, TimeSpan.FromSeconds(20)) ?? new byte[0]);
    }

    [Fact(DisplayName = "AC-19404.9 창 맡은 도우미의 기록은 erp.fill과 오류 번호뿐이다. 상태 묻기 · 멈추기는 적지 않고, 칸 값 · 병원 이름이 없다")]
    public void LogHasNoJob()
    {
        using var rig = Rig(out _);
        Assert.Null(Calls(rig).Fill(Job).Code);
        State(rig);
        Calls(rig).Stop();
        Raw(rig, "{\"job\":" + Job + ",\"fill\":true}");
        Assert.Equal(new[] { "erp.fill ", "erp.fill E-ERP-BUSY" }, rig.Log.ToArray());
    }

    [Fact(DisplayName = "AC-19404.3 물음의 답을 기다리는 한도는 15초, 새 창은 지금 [ERP 열기]와 같은 10초 · 70초다")]
    public void Waits()
    {
        Assert.Equal(TimeSpan.FromSeconds(15), new ErpLauncherParts().AskWait);
        Assert.Equal(TimeSpan.FromSeconds(70), new ErpLauncherParts().AnswerWait);
    }
}
