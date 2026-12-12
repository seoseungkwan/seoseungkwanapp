using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.IO.Pipes;
using System.Linq;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Precheck.Core.Erp;
using Precheck.Core.Tests.Erp;
using Precheck.Windows.Erp;
using Precheck.Windows.Serve;
using Xunit;

namespace Precheck.Windows.Tests.Erp;

/// <summary>가짜 브라우저 하나를 창처럼 쥔다.</summary>
internal sealed class FakeWindow : IErpBrowser
{
    public FakeWindow(string kind)
    {
        Kind = kind;
    }

    public FakeBrowser Browser { get; } = new FakeBrowser();
    public string Kind { get; }
    public bool Closed { get; private set; }
    public Stream ToBrowser => Browser.ToBrowser;
    public Stream FromBrowser => Browser.FromBrowser;

    /// <summary>브라우저가 끝나는 데 걸리는 시간(로그인 자리를 적는 동안).</summary>
    public TimeSpan Ending { get; set; } = TimeSpan.Zero;

    /// <summary>스스로 다 끝났나. 닫기(Dispose)가 먼저면 강제로 꺼진 것이다.</summary>
    public bool EndedByItself { get; private set; }

    public bool WaitForExit(TimeSpan timeout)
    {
        Thread.Sleep(Ending < timeout ? Ending : timeout);
        EndedByItself = Ending <= timeout;
        return EndedByItself;
    }

    public void Dispose()
    {
        Closed = true;
        Browser.Dispose();
    }
}

/// <summary>창 맡은 도우미 하나(가짜 브라우저 · 시험용 관과 잠금 이름). 이 PC에 깔린 진짜 도우미의 이름은 쓰지 않는다.</summary>
internal sealed class HostRig : IDisposable
{
    private readonly string mark = Guid.NewGuid().ToString("N");
    private readonly List<Task<int>> runs = new List<Task<int>>();

    public HostRig(params string[] kinds)
    {
        Kinds = kinds;
        Parts = new ErpWindowHostParts
        {
            PipeName = "ssk-erp-test-" + mark,
            TryLock = () => SingleInstance.TryAcquire(LockName),
            FindBrowsers = () => Kinds.Select(k => new BrowserChoice(k, @"C:\x\" + k + ".exe")).ToArray(),
            StartBrowser = choice =>
            {
                var window = Make(choice.Kind);
                if (window != null) Windows.Enqueue(window);
                return window;
            },
            LockWait = TimeSpan.FromMilliseconds(300),
            FirstJobWait = TimeSpan.FromSeconds(20),
            BrowserWait = TimeSpan.FromSeconds(10),
            TickEvery = TimeSpan.FromMilliseconds(50),
            Window = new ErpWindowParts { NavigateTimeout = TimeSpan.FromMilliseconds(500) },
            Log = (name, code) => Log.Enqueue(name + " " + code),
        };
        Launcher = new ErpLauncherParts
        {
            PipeName = Parts.PipeName,
            StartHost = () =>
            {
                Interlocked.Increment(ref starts);
                Run();
                return true;
            },
            ConnectWait = TimeSpan.FromSeconds(1),
            AnswerWait = TimeSpan.FromSeconds(20),
        };
    }

    private int starts;

    public string LockName => @"Local\ssk-erp-test-" + mark;
    public string[] Kinds { get; set; }
    public ErpWindowHostParts Parts { get; }
    public ErpLauncherParts Launcher { get; }
    public ConcurrentQueue<FakeWindow> Windows { get; } = new ConcurrentQueue<FakeWindow>();
    public ConcurrentQueue<string> Log { get; } = new ConcurrentQueue<string>();
    public Func<string, FakeWindow?> Make { get; set; } = kind => new FakeWindow(kind);
    public int Starts => Volatile.Read(ref starts);

    public Task<int> Run()
    {
        var run = Task.Factory.StartNew(() => ErpWindowHost.Run(Parts), CancellationToken.None, TaskCreationOptions.LongRunning, TaskScheduler.Default);
        lock (runs) runs.Add(run);
        // 잠금을 잡을(또는 하나 더라 바로 끝날) 때까지
        Soon.Is(() => run.IsCompleted || ErpWindowHost.IsOpen(LockName));
        return run;
    }

    public ErpOpenResult Open(string? job = null) => new ErpWindowLauncher(Launcher).Open(job ?? FillJobCheck.Read(Jobs.Json())!);

    public void Dispose()
    {
        Parts.FirstJobWait = TimeSpan.Zero;
        foreach (var window in Windows) window.Browser.Exit();
        Task<int>[] all;
        lock (runs) all = runs.ToArray();
        Task.WaitAll(all, 30_000);
    }
}

/// <summary>
/// 창 맡은 도우미(--erp, spec erp-tab AC-11416.1 · .2 · .3 · .6 · .7 · .8, design.md 6-2 ErpWindowHost)와 부르는 쪽(ErpWindowLauncher).
/// 진짜 이름 있는 관 · 진짜 뮤텍스(시험용 이름)로 보고 브라우저만 가짜다.
/// </summary>
public class ErpWindowHostTests
{
    private static readonly SecurityIdentifier Me = WindowsIdentity.GetCurrent().User!;

    /// <summary>10초 안에 끝나고 그 값을 준다.</summary>
    private static async Task<int> Ended(Task<int> run)
    {
        Assert.Same(run, await Task.WhenAny(run, Task.Delay(10_000)));
        return await run;
    }

    [Fact(DisplayName = "AC-11416.1 창이 없으면 창 맡은 도우미를 켜 쪽지를 넘기고, 열린 브라우저 이름으로 답한다. 다시 부르면 켜지 않고 같은 창을 쓴다")]
    public void OpenTwice()
    {
        using var rig = new HostRig("chrome", "edge");

        var first = rig.Open();
        var second = rig.Open(FillJobCheck.Read(Jobs.Json("job-2"))!);

        Assert.Null(first.Code);
        Assert.Equal("chrome", first.Browser);
        Assert.Null(second.Code);
        Assert.Equal(1, rig.Starts);
        var window = Assert.Single(rig.Windows);
        Assert.Equal("Browser.getVersion", window.Browser.Methods[0]);
        Assert.Equal(2, window.Browser.Methods.Count(m => m == "Page.navigate"));
        Assert.Contains("job-2", Assert.Single(window.Browser.Scripts));
    }

    [Fact(DisplayName = "AC-11416.5 채우는 중이면 부르는 쪽까지 E-ERP-BUSY로 온다")]
    public void Busy()
    {
        using var rig = new HostRig("chrome");
        Assert.Null(rig.Open().Code);
        rig.Windows.Single().Browser.Say("running");
        Assert.True(Soon.Is(() => rig.Open().Code == "E-ERP-BUSY"));
    }

    [Fact(DisplayName = "AC-11416.6 AC-11416.7 창이 열려 있는 동안만 '열림'이고(새 판 미루기), 창을 닫으면 창 맡은 도우미가 끝나 풀린다")]
    public async Task EndsWithWindow()
    {
        using var rig = new HostRig("chrome");
        Assert.False(ErpWindowHost.IsOpen(rig.LockName));
        var run = rig.Run();
        Assert.Null(rig.Open().Code);
        Assert.Equal(0, rig.Starts);
        Assert.True(ErpWindowHost.IsOpen(rig.LockName));

        rig.Windows.Single().Browser.Exit();

        Assert.Equal(0, await Ended(run));
        Assert.True(rig.Windows.Single().Closed);
        Assert.False(ErpWindowHost.IsOpen(rig.LockName));
    }

    [Fact(DisplayName = "AC-11416.6 창을 닫고 곧바로 다시 열면 새 도우미가 앞 도우미가 끝나기를 기다렸다가 새 창을 연다")]
    public void ReopenAfterClose()
    {
        using var rig = new HostRig("chrome");
        rig.Parts.LockWait = TimeSpan.FromSeconds(10);
        Assert.Null(rig.Open().Code);

        rig.Windows.Single().Browser.Exit();

        Assert.Null(rig.Open().Code);
        Assert.Equal(2, rig.Windows.Count);
        Assert.Equal(2, rig.Starts);
    }

    [Fact(DisplayName = "AC-11416.6 사람이 닫은 브라우저가 로그인 자리를 적느라 늦게 끝나도 강제로 끄지 않고 기다리고, 다 끝난 뒤에 잠금을 놓는다")]
    public async Task WaitsForBrowserToEnd()
    {
        using var rig = new HostRig("chrome");
        rig.Make = kind => new FakeWindow(kind) { Ending = TimeSpan.FromMilliseconds(600) };
        var run = rig.Run();
        Assert.Null(rig.Open().Code);

        rig.Windows.Single().Browser.Exit();
        Assert.True(Soon.Is(() => rig.Windows.Single().EndedByItself || !ErpWindowHost.IsOpen(rig.LockName)));

        Assert.True(rig.Windows.Single().EndedByItself);
        await Ended(run);
        Assert.False(ErpWindowHost.IsOpen(rig.LockName));
    }

    [Fact(DisplayName = "AC-11416.6 쪽지를 정한 시간 안에 못 받으면 브라우저를 켜지 않고 끝난다(처음 값 60초)")]
    public async Task NoJob()
    {
        using var rig = new HostRig("chrome");
        Assert.Equal(TimeSpan.FromSeconds(60), new ErpWindowHostParts().FirstJobWait);
        rig.Parts.FirstJobWait = TimeSpan.FromMilliseconds(300);

        await Ended(rig.Run());
        Assert.Empty(rig.Windows);
    }

    [Fact(DisplayName = "AC-11416.1 이 윈도 사용자 · 이 로그인에 하나: 이미 있으면 나중 것은 바로 끝난다")]
    public async Task OnlyOne()
    {
        using var rig = new HostRig("chrome");
        Assert.Null(rig.Open().Code);

        await Ended(rig.Run());
        Assert.Single(rig.Windows);
        Assert.Null(rig.Open().Code);
    }

    [Fact(DisplayName = "AC-11416.2 크롬이 안 켜지거나 답이 없으면 그 크롬을 닫고 엣지로 연다")]
    public void FallsBackToEdge()
    {
        using var silent = new HostRig("chrome", "edge");
        silent.Parts.BrowserWait = TimeSpan.FromMilliseconds(300);
        silent.Make = kind =>
        {
            var window = new FakeWindow(kind);
            if (kind == "chrome") window.Browser.Override = _ => "";
            return window;
        };
        Assert.Equal("edge", silent.Open().Browser);
        Assert.Equal(new[] { "chrome True", "edge False" }, silent.Windows.Select(w => w.Kind + " " + w.Closed).ToArray());

        using var missing = new HostRig("chrome", "edge");
        missing.Make = kind => kind == "chrome" ? null : new FakeWindow(kind);
        Assert.Equal("edge", missing.Open().Browser);

        using var gone = new HostRig("chrome", "edge");
        gone.Make = kind =>
        {
            var window = new FakeWindow(kind);
            if (kind == "chrome") window.Browser.Exit();
            return window;
        };
        Assert.Equal("edge", gone.Open().Browser);
    }

    [Fact(DisplayName = "AC-11416.2 크롬 · 엣지가 없거나 둘 다 안 되면 E-ERP-NO-BROWSER이고 창 맡은 도우미도 끝난다")]
    public async Task NoBrowser()
    {
        using var none = new HostRig();
        var run = none.Run();
        Assert.Equal("E-ERP-NO-BROWSER", none.Open().Code);
        await Ended(run);

        using var broken = new HostRig("chrome", "edge") { Make = _ => null };
        Assert.Equal("E-ERP-NO-BROWSER", broken.Open().Code);
        Assert.Equal(new[] { "erp.open E-ERP-NO-BROWSER" }, broken.Log.ToArray());
    }

    [Fact(DisplayName = "AC-11416.1 브라우저는 켜졌는데 프로그램을 넣지 못하면 E-ERP-OPEN이고 그 창을 닫고 끝난다")]
    public async Task CannotInject()
    {
        using var rig = new HostRig("chrome", "edge");
        rig.Make = kind =>
        {
            var window = new FakeWindow(kind);
            window.Browser.Override = sent => sent.Method == "Runtime.addBinding" ? "{\"id\":" + sent.Id + ",\"error\":{\"code\":1,\"message\":\"x\"}}" : null;
            return window;
        };
        var run = rig.Run();

        Assert.Equal("E-ERP-OPEN", rig.Open().Code);
        await Ended(run);
        Assert.True(Assert.Single(rig.Windows).Closed);
    }

    [Fact(DisplayName = "AC-11415.3 창 맡은 도우미도 쪽지를 다시 본다: 틀리면 브라우저를 켜지 않고 E-ERP-JOB, 이어서 맞는 쪽지를 받는다")]
    public void BadJob()
    {
        using var rig = new HostRig("chrome");
        rig.Run();

        Assert.Equal("E-ERP-JOB", rig.Open("{\"v\":1}").Code);
        Assert.Empty(rig.Windows);
        Assert.Null(rig.Open().Code);
        Assert.Equal(0, rig.Starts);
    }

    [Fact(DisplayName = "AC-11416.3 깨진 글 · 너무 긴 글 · 말없이 끊는 연결에도 창 맡은 도우미는 계속 돈다")]
    public void Garbage()
    {
        using var rig = new HostRig("chrome");
        rig.Run();
        foreach (var bytes in new[]
        {
            new byte[0], new byte[] { 1, 2 }, new byte[] { 0xFF, 0xFF, 0xFF, 0x7F }, new byte[] { 0xFF, 0xFF, 0xFF, 0xFF },
            new byte[] { 2, 0, 0, 0, (byte)'{', (byte)'}' }, new byte[] { 3, 0, 0, 0, (byte)'x', (byte)'x', (byte)'x' },
        })
        {
            using var client = new NamedPipeClientStream(".", rig.Parts.PipeName, PipeDirection.InOut, PipeOptions.Asynchronous);
            client.Connect(10_000);
            client.Write(bytes, 0, bytes.Length);
            client.Flush();
        }
        Assert.Null(rig.Open().Code);
    }

    [Fact(DisplayName = "AC-11416.3 붙자마자 끊는 연결이 이어져도 창 맡은 도우미가 죽지 않는다(죽으면 ERP 창이 닫힌다)")]
    public void QuickDisconnects()
    {
        using var rig = new HostRig("chrome");
        Assert.Null(rig.Open().Code);
        Parallel.For(0, 4, _ =>
        {
            for (var i = 0; i < 40; i++)
            {
                using var client = new NamedPipeClientStream(".", rig.Parts.PipeName, PipeDirection.InOut, PipeOptions.Asynchronous);
                try
                {
                    client.Connect(10_000);
                }
                catch (IOException)
                {
                    // 넷이 한꺼번에 붙으려다 진 것
                }
            }
        });
        Assert.Null(rig.Open().Code);
        Assert.Equal(1, rig.Starts);
        Assert.False(Assert.Single(rig.Windows).Closed);
    }

    [Fact(DisplayName = "AC-11416.3 관 이름에는 사용자 SID와 로그인 세션 번호가 들고, 권한은 이 사용자만(네트워크로 붙기는 막음)이다")]
    public void PipeNames()
    {
        Assert.Contains(Me.Value, ErpPipe.PipeName);
        Assert.EndsWith("-" + System.Diagnostics.Process.GetCurrentProcess().SessionId, ErpPipe.PipeName);
        Assert.StartsWith(@"Local\", ErpPipe.LockName);
        Assert.Contains(Me.Value, ErpPipe.LockName);
        Assert.NotEqual(SingleInstance.ServeName, ErpPipe.LockName);
        Assert.Equal(ErpPipe.PipeName, new ErpWindowHostParts().PipeName);
        Assert.Equal(ErpPipe.PipeName, new ErpLauncherParts().PipeName);

        var rules = ErpPipe.Security().GetAccessRules(true, false, typeof(SecurityIdentifier)).Cast<PipeAccessRule>()
            .Select(r => r.AccessControlType + " " + r.IdentityReference.Value).OrderBy(r => r, StringComparer.Ordinal).ToArray();
        Assert.Equal(new[] { "Allow " + Me.Value, "Deny S-1-5-2" }, rules);

        using var rig = new HostRig("chrome");
        rig.Run();
        using var client = new NamedPipeClientStream(".", rig.Parts.PipeName, PipeDirection.InOut, PipeOptions.Asynchronous);
        client.Connect(10_000);
        Assert.True(ErpPipe.ServerIsMine(client));
        var actual = client.GetAccessControl().GetAccessRules(true, true, typeof(SecurityIdentifier)).Cast<PipeAccessRule>()
            .Where(r => r.AccessControlType == AccessControlType.Allow).Select(r => r.IdentityReference.Value).ToArray();
        Assert.Equal(new[] { Me.Value }, actual);
    }

    [Fact(DisplayName = "AC-11416.8 기록은 명령 이름과 오류 번호뿐이고 쪽지의 숫자 · 병원 이름 · ERP 주소가 없다")]
    public void LogHasNoJob()
    {
        using var rig = new HostRig("chrome");
        Assert.Null(rig.Open().Code);
        rig.Open("{\"hospital\":\"" + Jobs.Hospital + "\"}");
        rig.Windows.Single().Browser.Say("running");
        Assert.True(Soon.Is(() => rig.Open().Code == "E-ERP-BUSY"));

        var log = rig.Log.Distinct().ToArray();
        Assert.Equal(new[] { "erp.open ", "erp.open E-ERP-JOB", "erp.open E-ERP-BUSY" }, log);
    }

    [Fact(DisplayName = "AC-11416.1 창 맡기 모드는 인자가 꼭 --erp 하나일 때뿐이다(주소 · 자리 · 쪽지를 인자로 바꿀 수 없음)")]
    public void Args()
    {
        Assert.True(ErpWindowHost.IsErp(new[] { "--erp" }));
        foreach (var args in new[]
        {
            new string[0], new[] { "--serve" }, new[] { "--ERP" }, new[] { "--erp", "--url" }, new[] { "--erp", "https://example.test" }, new[] { "x", "--erp" },
        })
        {
            Assert.False(ErpWindowHost.IsErp(args));
        }
        Assert.False(ErpWindowHost.IsErp(null));
        Assert.Equal("--erp", ErpWindowLauncher.HostArguments);
        Assert.Equal("https://erp.minesolution.com/h/closing", new ErpWindowHostParts().Window.Url);
    }

    [Fact(DisplayName = "AC-11416.1 못 켜거나 · 정한 시간 안에 관이 안 열리거나 · 답이 없거나 · 답이 이상하면 E-ERP-OPEN이다(처음 값 10초 · 70초, 브라우저 첫 답은 25초 — 크롬이 늦으면 엣지까지 켜 볼 수 있게)")]
    public async Task LauncherFails()
    {
        Assert.Equal(TimeSpan.FromSeconds(10), new ErpLauncherParts().StartWait);
        Assert.Equal(TimeSpan.FromSeconds(70), new ErpLauncherParts().AnswerWait);
        Assert.Equal(TimeSpan.FromSeconds(25), new ErpWindowHostParts().BrowserWait);
        var name = "ssk-erp-test-" + Guid.NewGuid().ToString("N");

        ErpOpenResult Open(Func<bool> start, Func<int, bool>? mine = null) => new ErpWindowLauncher(new ErpLauncherParts
        {
            PipeName = name,
            StartHost = start,
            StartWait = TimeSpan.FromMilliseconds(500),
            AnswerWait = TimeSpan.FromMilliseconds(500),
            IsMyProcess = mine ?? (_ => true),
        }).Open("{}");

        Assert.Equal("E-ERP-OPEN", Open(() => false).Code);
        Assert.Equal("E-ERP-OPEN", Open(() => throw new InvalidOperationException("x")).Code);
        Assert.Equal("E-ERP-OPEN", Open(() => true).Code);

        foreach (var answer in new[] { null, "", "x", "{}", "[]", "{\"code\":\"E-OTHER\"}", "{\"code\":\"\",\"browser\":\"firefox\"}", "{\"code\":5}", "{\"code\":\"\",\"browser\":5}" })
        {
            using var server = new NamedPipeServerStream(name, PipeDirection.InOut, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous);
            var serve = Task.Run(() =>
            {
                server.WaitForConnection();
                ErpPipe.ReadFrame(server, 100, TimeSpan.FromSeconds(5));
                if (answer != null) ErpPipe.WriteFrame(server, Encoding.UTF8.GetBytes(answer), TimeSpan.FromSeconds(5));
                ErpPipe.ReadFrame(server, 100, TimeSpan.FromSeconds(5));
                return 0;
            });
            Assert.Equal("E-ERP-OPEN", Open(() => false).Code);
            await Ended(serve);
        }
    }

    [Fact(DisplayName = "AC-11416.3 관을 연 쪽이 이 윈도 사용자의 프로그램이 아니면 쪽지를 보내지 않는다")]
    public async Task ForeignServer()
    {
        var name = "ssk-erp-test-" + Guid.NewGuid().ToString("N");
        using var server = new NamedPipeServerStream(name, PipeDirection.InOut, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous);
        byte[]? got = null;
        var serve = Task.Run(() =>
        {
            try
            {
                server.WaitForConnection();
            }
            catch (IOException)
            {
                // 기다리기 전에 이미 붙었다 끊었다: 받은 것이 없다
                return 0;
            }
            got = ErpPipe.ReadFrame(server, 100, TimeSpan.FromSeconds(5));
            return 0;
        });

        var result = new ErpWindowLauncher(new ErpLauncherParts
        {
            PipeName = name,
            StartHost = () => false,
            IsMyProcess = _ => false,
        }).Open("{}");

        Assert.Equal("E-ERP-OPEN", result.Code);
        await Ended(serve);
        Assert.Null(got);
    }
}
