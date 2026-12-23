using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Text.Json;
using System.Threading;
using Precheck.Core.Erp;
using Precheck.Windows.Serve;

namespace Precheck.Windows.Erp;

/// <summary>창 맡은 도우미에 끼우는 부품. 도우미는 진짜를, 시험과 scripts/erp-window-try.ps1은 가짜 브라우저 · 가짜 화면을 넣는다.</summary>
public sealed class ErpWindowHostParts
{
    public string PipeName { get; set; } = ErpPipe.PipeName;

    /// <summary>하나만 잠금. 못 잡으면 null.</summary>
    public Func<IDisposable?> TryLock { get; set; } = () => SingleInstance.TryAcquire(ErpPipe.LockName);

    /// <summary>열어 볼 브라우저 차례(크롬 → 엣지).</summary>
    public Func<IReadOnlyList<BrowserChoice>> FindBrowsers { get; set; } = () => BrowserFinder.ForThisPc().Find();

    /// <summary>브라우저 하나를 켠다. 못 켜면 null.</summary>
    public Func<BrowserChoice, IErpBrowser?> StartBrowser { get; set; } = _ => null;

    /// <summary>창에 끼우는 값(여는 주소 · 넣는 글).</summary>
    public ErpWindowParts Window { get; set; } = new ErpWindowParts();

    /// <summary>앞 도우미가 창을 닫고 끝나기를 기다리는 한도.</summary>
    public TimeSpan LockWait { get; set; } = TimeSpan.FromSeconds(10);

    /// <summary>켜진 뒤 첫 쪽지를 기다리는 한도.</summary>
    public TimeSpan FirstJobWait { get; set; } = TimeSpan.FromSeconds(60);

    /// <summary>막 켠 브라우저의 첫 답(Browser.getVersion)을 기다리는 한도. 넘으면 그 브라우저는 실패다(느린 PC에서 크롬이 12~15초 걸린 적이 있다).</summary>
    public TimeSpan BrowserWait { get; set; } = TimeSpan.FromSeconds(25);

    /// <summary>낡은 쪽지 · 남은 화면을 보는 간격.</summary>
    public TimeSpan TickEvery { get; set; } = TimeSpan.FromSeconds(5);

    /// <summary>기록: (명령 이름, 오류 번호)만.</summary>
    public Action<string?, string?>? Log { get; set; }
}

/// <summary>
/// ERP 창을 맡는 도우미(--erp, spec erp-tab AC-11416.1 · .6 · .7, design.md 6-1 · 6-2). 관이 끊기면 창이 닫히므로 창구 도우미(--serve)가 아니라 따로 켠 이 프로세스가
/// 관을 쥔다 — 웹 화면을 닫거나 창구가 다시 켜져도 ERP 창과 채우기는 그대로 돈다.
/// 이 윈도 사용자 · 이 로그인에 하나(뮤텍스). 이름 있는 관으로 <c>{job}</c>을 받아 <c>{code, browser}</c>로 답한다(code가 비면 열림). 창이 닫히면 끝나고,
/// 첫 쪽지를 60초 안에 못 받아도 끝난다. 쪽지는 이 프로세스와 그 창의 기억에만 있고 파일 · 기록 · 명령 줄에 남기지 않는다.
/// 폰으로 채우기(spec phone-erp design.md 5절): <c>{job, fill:true}</c>면 사람 누름 없이 채우는 글을 넣고 <c>{code, browser, fill:true}</c>로,
/// <c>{ask:'state'}</c> · <c>{ask:'stop'}</c>이면 창을 켜지 않고 <c>{state, busy, run?, end?}</c>로 답한다. 채우기 하나의 셈(FillRun)은 창이 있는 동안만 지닌다.
/// </summary>
public static class ErpWindowHost
{
    public const string ErpFlag = "--erp";

    /// <summary>관 글 {ask}의 값: 지금 상태 · 멈추기. 둘 다 창을 켜지 않고 지금 상태로 답한다.</summary>
    public const string AskState = "state";
    public const string AskStop = "stop";

    public const int ExitOk = 0;
    public const int ExitCrashed = 1;

    private static readonly TimeSpan LockPoll = TimeSpan.FromMilliseconds(100);
    private static readonly TimeSpan PeerWait = TimeSpan.FromSeconds(5);

    /// <summary>쓰던 창이 닫힌 뒤 브라우저가 로그인 자리(ERP '자동 로그인')를 다 적고 끝나기를 기다리는 한도. 창은 이미 안 보이므로 사람은 기다리지 않는다.</summary>
    private static readonly TimeSpan BrowserEndWait = TimeSpan.FromSeconds(10);

    /// <summary>창 맡기 모드인가: 인자가 꼭 --erp 하나. 더 있으면 아니다(주소 · 자리를 인자로 바꿀 길을 두지 않는다).</summary>
    public static bool IsErp(string[]? args) => args != null && args.Length == 1 && string.Equals(args[0], ErpFlag, StringComparison.Ordinal);

    /// <summary>ERP 창(창 맡은 도우미)이 있나. 새 판 바꾸기는 이 동안 미룬다(AC-11416.7).</summary>
    public static bool IsOpen() => IsOpen(ErpPipe.LockName);

    public static bool IsOpen(string lockName)
    {
        try
        {
            if (!Mutex.TryOpenExisting(lockName, out var found)) return false;
            found.Dispose();
            return true;
        }
        catch (UnauthorizedAccessException)
        {
            // 있는데 열 수 없다
            return true;
        }
    }

    /// <summary>도우미 입구(Program.cs). 창 자리는 이 저장 폴더 아래다.</summary>
    public static int Run(string dataDirectory, Action<string?, string?> log) => Run(new ErpWindowHostParts
    {
        StartBrowser = choice => BrowserProcess.Start(choice, dataDirectory),
        Log = log,
    });

    public static int Run(ErpWindowHostParts parts)
    {
        if (parts == null) throw new ArgumentNullException(nameof(parts));
        using var held = Acquire(parts);
        // 이미 창 맡은 도우미가 있다: 부르는 쪽은 그 관에 붙는다
        if (held == null) return ExitOk;
        var host = new Host(parts);
        try
        {
            host.Loop();
            return ExitOk;
        }
        catch (Exception)
        {
            // 예외 글은 쓰지 않는다
            parts.Log?.Invoke(ErpCommands.OpenName, ErpErrors.Open);
            return ExitCrashed;
        }
        finally
        {
            // 브라우저가 다 끝난 뒤에 잠금을 놓는다(다음 도우미가 같은 자리로 바로 켤 수 있게)
            host.Close();
        }
    }

    private static IDisposable? Acquire(ErpWindowHostParts parts)
    {
        var watch = Stopwatch.StartNew();
        while (true)
        {
            var held = parts.TryLock();
            if (held != null || watch.Elapsed >= parts.LockWait) return held;
            Thread.Sleep(LockPoll);
        }
    }

    /// <summary>폰으로 채우기: 승인은 폰 서명으로 이미 받았다. 확정된 날은 건너뛰고 걸음을 알린다(AC-19404.1 · .2).</summary>
    private static readonly FillOptions PhoneFill = new FillOptions { Auto = true, SkipConfirmed = true, Steps = true };

    /// <summary>관으로 받은 글 하나: {job} · {job, fill:true} · {ask}. 모르는 글이면 Ask · Job이 비어 E-ERP-JOB이 된다.</summary>
    private sealed class Request
    {
        /// <summary>state · stop, 아니면 null.</summary>
        public string? Ask { get; private set; }

        /// <summary>FillJobCheck가 다시 쓴 쪽지. 틀렸으면 null.</summary>
        public string? Job { get; private set; }

        public bool Fill { get; private set; }

        public static Request Read(byte[] utf8Json)
        {
            var request = new Request();
            try
            {
                using var json = JsonDocument.Parse(utf8Json);
                var root = json.RootElement;
                if (root.ValueKind != JsonValueKind.Object) return request;
                if (root.TryGetProperty("ask", out var ask))
                {
                    var word = ask.ValueKind == JsonValueKind.String ? ask.GetString() : null;
                    if (word == AskState || word == AskStop) request.Ask = word;
                    return request;
                }
                if (root.TryGetProperty("fill", out var fill))
                {
                    if (fill.ValueKind != JsonValueKind.True) return request;
                    request.Fill = true;
                }
                if (root.TryGetProperty("job", out var job)) request.Job = FillJobCheck.Read(job);
            }
            catch (JsonException)
            {
                // JSON이 아니다
            }
            return request;
        }
    }

    private sealed class Host
    {
        private readonly ErpWindowHostParts parts;
        private IErpBrowser? browser;
        private CdpClient? cdp;
        private ErpWindow? window;

        /// <summary>폰에서 시킨 채우기(도는 것 또는 마지막 결과). 바꾸는 것은 관 스레드뿐이고 신호 스레드는 읽기만 한다.</summary>
        private volatile FillRun? fill;

        public Host(ErpWindowHostParts parts)
        {
            this.parts = parts;
        }

        public void Loop()
        {
            var started = Stopwatch.StartNew();
            var more = true;
            while (more)
            {
                using var server = ErpPipe.NewServer(parts.PipeName);
                try
                {
                    var connecting = server.BeginWaitForConnection(null, null);
                    while (!connecting.IsCompleted)
                    {
                        if (window == null && started.Elapsed >= parts.FirstJobWait) return;
                        var signals = cdp == null ? new[] { connecting.AsyncWaitHandle } : new[] { cdp.Closed, connecting.AsyncWaitHandle };
                        WaitHandle.WaitAny(signals, parts.TickEvery);
                        if (cdp != null && cdp.IsClosed) return;
                        window?.Tick();
                        DropSilent();
                    }
                    server.EndWaitForConnection(connecting);
                }
                catch (IOException)
                {
                    // 기다리기도 전에 붙었다 끊은 연결이다(관이 닫히는 중). 이것으로 끝나면 ERP 창이 닫힌다 → 새 관으로 이어서 기다린다
                    continue;
                }
                more = Serve(server);
            }
        }

        public void Close()
        {
            window?.Dispose();
            cdp?.Dispose();
            if (window != null) browser?.WaitForExit(BrowserEndWait);
            browser?.Dispose();
            window = null;
            cdp = null;
            browser = null;
        }

        /// <summary>붙은 쪽 하나. 이어서 기다리면 true, 끝낼 때면 false.</summary>
        private bool Serve(NamedPipeServerStream server)
        {
            if (!ErpPipe.ClientIsMine(server)) return true;
            var request = ErpPipe.ReadFrame(server, ErpPipe.MaxFrame, PeerWait);
            if (request == null) return true;

            var asked = Request.Read(request);
            var existed = window != null;
            DropSilent();
            if (asked.Ask != null)
            {
                if (asked.Ask == AskStop) StopFill();
                if (existed && cdp!.IsClosed) return false;
                Answer(server, Status().Frame());
                return true;
            }
            var kind = "";
            var code = asked.Job == null ? ErpErrors.Job : asked.Fill ? Fill(asked.Job, out kind) : Open(asked.Job, null, out kind);
            // 있던 창이 막 닫혔다: 답하지 않고 끊으면 부르는 쪽이 새 도우미를 켜 새 창을 연다. 폰으로 채우기는 다시 넘기지 않으므로, 못 채운 것이 분명하면 답한다
            if (existed && cdp!.IsClosed && !(asked.Fill && code != null)) return false;
            if (asked.Fill) parts.Log?.Invoke(ErpFillCommands.FillName, code);
            else parts.Log?.Invoke(ErpCommands.OpenName, code);
            Answer(server, asked.Fill
                ? JsonSerializer.SerializeToUtf8Bytes(new { code = code ?? "", browser = kind, fill = true })
                : JsonSerializer.SerializeToUtf8Bytes(new { code = code ?? "", browser = kind }));
            return window != null || asked.Job == null;
        }

        private static void Answer(NamedPipeServerStream server, byte[] answer)
        {
            // 답을 다 읽고 끊을 때까지(먼저 닫으면 답이 사라질 수 있다)
            if (ErpPipe.WriteFrame(server, answer, PeerWait)) ErpPipe.ReadFrame(server, 0, PeerWait);
        }

        // ---- 폰으로 채우기(spec phone-erp design.md 5절) ------------------------------------------------

        private FillStatus Status()
        {
            var busy = window != null && window.IsBusy;
            return fill?.Status(busy) ?? FillStatus.Idle(busy);
        }

        /// <summary>사람 누름 없이 채우는 글을 넣고 연다. 못 열면 앞 결과를 그대로 둔다.</summary>
        private string? Fill(string job, out string kind)
        {
            kind = "";
            var before = fill;
            if (before != null && before.IsLive) return ErpErrors.Busy;
            // 여는 동안 온 신호도 받게 먼저 둔다
            var run = FillRun.Of(job, parts.Window.Now);
            fill = run;
            var code = Open(job, PhoneFill, out kind);
            if (code == null) run.Opened();
            else fill = before;
            return code;
        }

        private void StopFill()
        {
            var run = fill;
            if (run != null && run.Stop()) window?.Halt();
        }

        /// <summary>신호가 없는 채우기를 놓는다: 결과 모름으로 끝내고 넣은 프로그램을 뺀다(AC-19404.6).</summary>
        private void DropSilent()
        {
            var run = fill;
            if (run != null && run.TimedOut() && run.End(null)) window?.Drop();
        }

        /// <summary>걸음(브라우저 읽기 스레드). 멈추기를 부탁한 뒤에 온 걸음이면 다른 스레드에서 다시 부탁한다.</summary>
        private void OnStepped(ErpWindow from, FillStep step)
        {
            var run = fill;
            if (run == null || !run.Step(step)) return;
            ThreadPool.QueueUserWorkItem(_ =>
            {
                if (run.IsLive) from.Halt();
            });
        }

        private void OnReported(ErpWindow from, ErpReport report)
        {
            fill?.End(report);
            // 떠난 것(elsewhere)으로 먼저 끝나고 새로 열린 로그인 화면이 알릴 수도 있다: 결과는 처음 것이고 창은 앞으로 가져온다
            if (report.NeedsLogin) from.ToFront();
        }

        /// <summary>쪽지를 창에 넣는다. 창이 없으면 크롬 → 엣지 차례로 켠다. 열렸으면 null, 아니면 오류 번호.</summary>
        /// <param name="job">쪽지.</param>
        /// <param name="options">null이면 사람이 여는 쪽지다: 폰이 시킨 것이 도는 중이면(열기 · 살펴보기 포함) 바꾸지 않는다.</param>
        /// <param name="kind">연 브라우저.</param>
        private string? Open(string job, FillOptions? options, out string kind)
        {
            kind = browser?.Kind ?? "";
            if (options == null && fill?.IsLive == true) return ErpErrors.Busy;
            if (window != null) return window.Open(job, options);
            foreach (var choice in parts.FindBrowsers())
            {
                if (!Start(choice)) continue;
                kind = browser!.Kind;
                var code = window!.Open(job, options);
                // 켜졌는데 넣지 못한 창은 빈 화면이다: 남기지 않고 닫는다
                if (code != null) Close();
                return code;
            }
            return ErpErrors.NoBrowser;
        }

        private bool Start(BrowserChoice choice)
        {
            browser = parts.StartBrowser(choice);
            if (browser == null) return false;
            cdp = new CdpClient(browser.ToBrowser, browser.FromBrowser);
            try
            {
                cdp.Call("Browser.getVersion", null, null, parts.BrowserWait);
                var made = new ErpWindow(cdp, parts.Window);
                made.Stepped += step => OnStepped(made, step);
                made.Reported += report => OnReported(made, report);
                made.Lost += () => fill?.End(null);
                window = made;
                return true;
            }
            catch (CdpException)
            {
                // 관을 막은 크롬(회사 정책 등) · 켜지다 끝난 크롬: 닫고 다음 브라우저로
                Close();
                return false;
            }
        }
    }
}
