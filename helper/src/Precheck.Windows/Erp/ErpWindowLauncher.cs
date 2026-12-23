using System;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using System.Threading;
using Precheck.Core.Erp;

namespace Precheck.Windows.Erp;

/// <summary>부르는 쪽에 끼우는 값. 도우미는 처음 값 + 자기 exe 켜기를 쓴다.</summary>
public sealed class ErpLauncherParts
{
    public string PipeName { get; set; } = ErpPipe.PipeName;

    /// <summary>창 맡은 도우미(--erp)를 켠다. 못 켜면 false.</summary>
    public Func<bool> StartHost { get; set; } = () => false;

    /// <summary>관을 연 프로그램이 이 사용자 · 이 로그인의 것인가.</summary>
    public Func<int, bool> IsMyProcess { get; set; } = ErpPipe.IsMine;

    /// <summary>이미 있는 창에 붙어 보는 한도.</summary>
    public TimeSpan ConnectWait { get; set; } = TimeSpan.FromMilliseconds(300);

    /// <summary>켠 뒤 붙을 때까지의 한도.</summary>
    public TimeSpan StartWait { get; set; } = TimeSpan.FromSeconds(10);

    /// <summary>쪽지를 넘긴 뒤 답을 기다리는 한도(크롬이 안 되면 엣지까지 켜기 · 화면 열기).</summary>
    public TimeSpan AnswerWait { get; set; } = TimeSpan.FromSeconds(70);

    /// <summary>상태 묻기 · 멈추기({ask})의 답을 기다리는 한도.</summary>
    public TimeSpan AskWait { get; set; } = TimeSpan.FromSeconds(15);

    /// <summary>창 맡은 도우미가 살아 있나(관에 닿지 못했을 때만 본다). 살아 있는데 닿지 못한 것은 '없음'이 아니다.</summary>
    public Func<bool> IsHostAlive { get; set; } = () => false;
}

/// <summary>
/// erp.open의 윈도 부분(spec erp-tab AC-11416.1, design.md 6-2): 창 맡은 도우미의 관에 붙어 보고, 없으면 자기 exe를 --erp로 창 없이 켠 뒤 붙어 쪽지를 넘기고 답을 기다린다.
/// 손잡이를 하나도 물려주지 않고 켠다(CleanProcess). 명령 줄은 --erp 하나뿐이고 쪽지는 관으로만 간다. 어디서든 안 되면 E-ERP-OPEN이다.
/// 폰으로 채우기(erp.fill · fillState · fillStop, spec phone-erp design.md 5절)는 쪽지를 넘기기 전에 늘 상태를 물어, 앞 판이 맡은 창(state를 모름)이면 넘기지 않는다.
/// 상태 묻기 · 멈추기는 창을 켜지 않는다.
/// </summary>
public sealed class ErpWindowLauncher : IErpOpener, IErpFiller
{
    /// <summary>창 맡은 도우미를 켜는 인자 전부.</summary>
    public const string HostArguments = ErpWindowHost.ErpFlag;

    private const int MaxAnswer = 1024;
    private static readonly TimeSpan WriteWait = TimeSpan.FromSeconds(5);

    private readonly ErpLauncherParts parts;

    /// <param name="exePath">도우미 exe(자기 자신)의 절대 경로.</param>
    public ErpWindowLauncher(string exePath) : this(new ErpLauncherParts { StartHost = () => StartSelf(exePath), IsHostAlive = () => ErpWindowHost.IsOpen() })
    {
    }

    public ErpWindowLauncher(ErpLauncherParts parts)
    {
        this.parts = parts ?? throw new ArgumentNullException(nameof(parts));
    }

    public ErpOpenResult Open(string jobJson)
    {
        if (jobJson == null) throw new ArgumentNullException(nameof(jobJson));
        try
        {
            // 한 번 더 해 보는 때는 하나: 붙은 창이 막 닫혀 답 없이 끊긴 때(그때는 새 창을 연다)
            return Send(jobJson, false, parts.ConnectWait) ?? (parts.StartHost() ? Send(jobJson, false, parts.StartWait) : null) ?? ErpOpenResult.Failed(ErpErrors.Open);
        }
        catch (Exception)
        {
            // 예외 글은 쓰지 않는다
            return ErpOpenResult.Failed(ErpErrors.Open);
        }
    }

    public string? Probe() => Ask(ErpWindowHost.AskState, parts.ConnectWait).Blocked;

    public ErpOpenResult Fill(string jobJson)
    {
        if (jobJson == null) throw new ArgumentNullException(nameof(jobJson));
        try
        {
            // 한 번 더 해 보는 때는 하나: 쪽지를 넘기기 전에 붙은 창이 막 닫힌 때(그때는 새 창을 연다)
            for (var tries = 0; tries < 2; tries++)
            {
                var host = Ask(ErpWindowHost.AskState, parts.ConnectWait);
                if (!host.Reached)
                {
                    if (!parts.StartHost()) break;
                    // 막 켠 것이 아니라 앞 판이 맡고 있을 수 있다: 켠 뒤에도 물어본다
                    host = Ask(ErpWindowHost.AskState, parts.StartWait);
                    if (!host.Reached) break;
                }
                if (host.Blocked != null) return ErpOpenResult.Failed(host.Blocked);
                var result = Send(jobJson, true, parts.ConnectWait);
                if (result != null) return result;
            }
        }
        catch (Exception)
        {
            // 예외 글은 쓰지 않는다
        }
        return ErpOpenResult.Failed(ErpErrors.Open);
    }

    public FillStatus? State()
    {
        var host = Ask(ErpWindowHost.AskState, parts.ConnectWait);
        if (host.Reached) return host.IsOld ? FillStatus.None : host.Status;
        return parts.IsHostAlive() ? null : FillStatus.None;
    }

    public bool Stop()
    {
        var host = Ask(ErpWindowHost.AskStop, parts.ConnectWait);
        return host.Reached ? host.IsOld || host.Status != null : !parts.IsHostAlive();
    }

    /// <summary>{ask}의 끝. 처음 값(Reached 거짓)은 창 맡은 도우미가 없거나 답 없이 끊긴 것이다.</summary>
    private readonly struct Heard
    {
        private Heard(bool isOld, FillStatus? status)
        {
            Reached = true;
            IsOld = isOld;
            Status = status;
        }

        /// <summary>남의 관 · 시간 넘음 · 깨진 답: 있기는 한데 상태를 모른다.</summary>
        public static Heard Broken => new Heard(false, null);

        /// <summary>state를 모르는 앞 판(0.32.1까지)이 맡은 창.</summary>
        public static Heard Old => new Heard(true, null);

        public static Heard Now(FillStatus status) => new Heard(false, status);

        public bool Reached { get; }
        public bool IsOld { get; }
        public FillStatus? Status { get; }

        /// <summary>채우기를 넘기면 안 되는 까닭 번호. 넘겨도 되면(창이 없음 포함) null.</summary>
        public string? Blocked => !Reached ? null : IsOld ? ErpErrors.Window : Status == null ? ErpErrors.Open : Status.Busy ? ErpErrors.Busy : null;
    }

    private Heard Ask(string word, TimeSpan connectWait)
    {
        try
        {
            using var pipe = Connect(connectWait);
            if (pipe == null) return default;
            if (!ErpPipe.ServerIsMine(pipe, parts.IsMyProcess)) return Heard.Broken;
            if (!ErpPipe.WriteFrame(pipe, Encoding.UTF8.GetBytes("{\"ask\":\"" + word + "\"}"), WriteWait)) return default;
            var watch = Stopwatch.StartNew();
            var answer = ErpPipe.ReadFrame(pipe, MaxAnswer, parts.AskWait);
            if (answer == null) return watch.Elapsed >= parts.AskWait ? Heard.Broken : default;
            using var json = JsonDocument.Parse(answer);
            var root = json.RootElement;
            if (root.ValueKind == JsonValueKind.Object && !root.TryGetProperty("state", out _)) return Heard.Old;
            var status = FillStatus.Read(root);
            return status == null ? Heard.Broken : Heard.Now(status);
        }
        catch (Exception)
        {
            // 예외 글은 쓰지 않는다
            return Heard.Broken;
        }
    }

    private static bool StartSelf(string exePath)
    {
        using var started = CleanProcess.Start(exePath, HostArguments, hidden: true);
        return started != null;
    }

    /// <summary>
    /// 붙어서 넘기고 답을 받는다. 붙지 못했거나 답 없이 끊겼으면 null(새로 켤 때).
    /// 폰으로 채우기는 넘긴 뒤 답이 없으면 채우고 있을 수 있다: 다시 넘기지 않게 연 것으로 답하고, 웹이 erp.fillState로 이어 본다(AC-19405.5).
    /// </summary>
    /// <param name="jobJson">쪽지.</param>
    /// <param name="fill">폰으로 채우기({job, fill:true}). 답에 fill이 없으면 앞 판이라 E-ERP-WINDOW다.</param>
    /// <param name="connectWait">붙어 보는 한도.</param>
    private ErpOpenResult? Send(string jobJson, bool fill, TimeSpan connectWait)
    {
        using var pipe = Connect(connectWait);
        if (pipe == null) return null;
        // 다른 윈도 사용자가 같은 이름으로 연 관이면 쪽지를 보내지 않는다
        if (!ErpPipe.ServerIsMine(pipe, parts.IsMyProcess)) return ErpOpenResult.Failed(ErpErrors.Open);
        if (!ErpPipe.WriteFrame(pipe, Encoding.UTF8.GetBytes("{\"job\":" + jobJson + (fill ? ",\"fill\":true}" : "}")), WriteWait)) return null;

        var watch = Stopwatch.StartNew();
        var answer = ErpPipe.ReadFrame(pipe, MaxAnswer, parts.AnswerWait);
        if (answer != null) return Read(answer, fill);
        if (fill) return ErpOpenResult.Opened(BrowserFinder.Chrome);
        return watch.Elapsed >= parts.AnswerWait ? ErpOpenResult.Failed(ErpErrors.Open) : null;
    }

    private NamedPipeClientStream? Connect(TimeSpan wait)
    {
        var watch = Stopwatch.StartNew();
        while (true)
        {
            // 상대가 우리 이름으로 일하지 못하게(Anonymous), 물려주지 않게
            var pipe = new NamedPipeClientStream(".", parts.PipeName, PipeDirection.InOut, PipeOptions.Asynchronous, TokenImpersonationLevel.Anonymous, HandleInheritability.None);
            try
            {
                pipe.Connect(100);
                return pipe;
            }
            catch (Exception e) when (e is TimeoutException || e is IOException || e is UnauthorizedAccessException)
            {
                pipe.Dispose();
            }
            if (watch.Elapsed >= wait) return null;
            Thread.Sleep(50);
        }
    }

    private static ErpOpenResult Read(byte[] answer, bool fill)
    {
        try
        {
            using var json = JsonDocument.Parse(answer);
            var root = json.RootElement;
            if (root.ValueKind != JsonValueKind.Object || !(Text(root, "code") is { } code)) return ErpOpenResult.Failed(ErpErrors.Open);
            if (fill && !(root.TryGetProperty("fill", out var filled) && filled.ValueKind == JsonValueKind.True)) return ErpOpenResult.Failed(ErpErrors.Window);
            if (code.Length > 0) return ErpOpenResult.Failed(code);
            var browser = Text(root, "browser");
            return browser == BrowserFinder.Chrome || browser == BrowserFinder.Edge ? ErpOpenResult.Opened(browser!) : ErpOpenResult.Failed(ErpErrors.Open);
        }
        catch (JsonException)
        {
            return ErpOpenResult.Failed(ErpErrors.Open);
        }
    }

    private static string? Text(JsonElement root, string name) =>
        root.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;
}
