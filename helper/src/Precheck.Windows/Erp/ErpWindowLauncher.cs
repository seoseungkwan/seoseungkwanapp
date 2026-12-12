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
}

/// <summary>
/// erp.open의 윈도 부분(spec erp-tab AC-11416.1, design.md 6-2): 창 맡은 도우미의 관에 붙어 보고, 없으면 자기 exe를 --erp로 창 없이 켠 뒤 붙어 쪽지를 넘기고 답을 기다린다.
/// 손잡이를 하나도 물려주지 않고 켠다(CleanProcess). 명령 줄은 --erp 하나뿐이고 쪽지는 관으로만 간다. 어디서든 안 되면 E-ERP-OPEN이다.
/// </summary>
public sealed class ErpWindowLauncher : IErpOpener
{
    /// <summary>창 맡은 도우미를 켜는 인자 전부.</summary>
    public const string HostArguments = ErpWindowHost.ErpFlag;

    private const int MaxAnswer = 1024;
    private static readonly TimeSpan WriteWait = TimeSpan.FromSeconds(5);

    private readonly ErpLauncherParts parts;

    /// <param name="exePath">도우미 exe(자기 자신)의 절대 경로.</param>
    public ErpWindowLauncher(string exePath) : this(new ErpLauncherParts { StartHost = () => StartSelf(exePath) })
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
            return Send(jobJson, parts.ConnectWait) ?? (parts.StartHost() ? Send(jobJson, parts.StartWait) : null) ?? ErpOpenResult.Failed(ErpErrors.Open);
        }
        catch (Exception)
        {
            // 예외 글은 쓰지 않는다
            return ErpOpenResult.Failed(ErpErrors.Open);
        }
    }

    private static bool StartSelf(string exePath)
    {
        using var started = CleanProcess.Start(exePath, HostArguments, hidden: true);
        return started != null;
    }

    /// <summary>붙어서 넘기고 답을 받는다. 붙지 못했거나 답 없이 끊겼으면 null(새로 켤 때).</summary>
    private ErpOpenResult? Send(string jobJson, TimeSpan connectWait)
    {
        using var pipe = Connect(connectWait);
        if (pipe == null) return null;
        // 다른 윈도 사용자가 같은 이름으로 연 관이면 쪽지를 보내지 않는다
        if (!ErpPipe.ServerIsMine(pipe, parts.IsMyProcess)) return ErpOpenResult.Failed(ErpErrors.Open);
        if (!ErpPipe.WriteFrame(pipe, Encoding.UTF8.GetBytes("{\"job\":" + jobJson + "}"), WriteWait)) return null;

        var watch = Stopwatch.StartNew();
        var answer = ErpPipe.ReadFrame(pipe, MaxAnswer, parts.AnswerWait);
        if (answer != null) return Read(answer);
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

    private static ErpOpenResult Read(byte[] answer)
    {
        try
        {
            using var json = JsonDocument.Parse(answer);
            var root = json.RootElement;
            if (root.ValueKind != JsonValueKind.Object || !(Text(root, "code") is { } code)) return ErpOpenResult.Failed(ErpErrors.Open);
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
