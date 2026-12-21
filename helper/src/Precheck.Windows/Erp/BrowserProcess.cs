using System;
using System.ComponentModel;
using System.IO;
using System.IO.Pipes;

namespace Precheck.Windows.Erp;

/// <summary>우리가 켠 브라우저 하나와 그 관. 시험은 가짜를 넣는다.</summary>
public interface IErpBrowser : IDisposable
{
    /// <summary>chrome · edge.</summary>
    string Kind { get; }

    Stream ToBrowser { get; }

    Stream FromBrowser { get; }

    /// <summary>스스로 끝나기를 기다린다. 끝났으면 true.</summary>
    bool WaitForExit(TimeSpan timeout);
}

/// <summary>
/// ERP 창 켜기(spec erp-tab AC-11416.2 · .3, design.md 6-2): 크롬 · 엣지를 도우미 전용 자리(data\erp-browser)로 따로 켜고, 이름 없는 관 둘로만 말한다.
/// 포트를 열지 않으므로 다른 프로그램 · 다른 PC가 붙을 수 없고, 자리가 달라 늘 쓰는 크롬 창 · 로그인 · 확장은 그대로다. 명령 줄에 쪽지 · 주소를 싣지 않는다.
/// 관을 놓으면 브라우저가 스스로 닫힌다. 그래도 남으면 우리가 켠 그 프로그램만 끈다.
/// </summary>
public sealed class BrowserProcess : IErpBrowser
{
    /// <summary>창 자리(도우미 data 폴더 아래).</summary>
    public const string Folder = "erp-browser";

    /// <summary>관을 놓은 뒤 스스로 끝나기를 기다리는 한도. 넘으면 끈다.</summary>
    private static readonly TimeSpan CloseWait = TimeSpan.FromSeconds(3);

    /// <summary>끈 뒤 다 없어지기를 기다리는 한도. 남아 있으면 같은 자리로 다시 열 수 없다.</summary>
    private static readonly TimeSpan KillWait = TimeSpan.FromSeconds(10);

    private readonly CleanProcess process;
    private readonly AnonymousPipeServerStream toBrowser;
    private readonly AnonymousPipeServerStream fromBrowser;

    private BrowserProcess(string kind, CleanProcess process, AnonymousPipeServerStream toBrowser, AnonymousPipeServerStream fromBrowser)
    {
        Kind = kind;
        this.process = process;
        this.toBrowser = toBrowser;
        this.fromBrowser = fromBrowser;
    }

    public string Kind { get; }

    /// <summary>우리가 켠 브라우저의 프로세스 번호(창 주인). 늘 쓰는 크롬 창과 가리는 데 쓴다</summary>
    public int Id => process.Id;

    public Stream ToBrowser => toBrowser;

    public Stream FromBrowser => fromBrowser;

    /// <summary>브라우저마다 자리 하나: &lt;data&gt;\erp-browser\chrome · edge. ERP 로그인('자동 로그인')이 여기 남는다.</summary>
    public static string ProfileFolder(string dataDirectory, string kind)
    {
        if (string.IsNullOrEmpty(dataDirectory) || !Path.IsPathRooted(dataDirectory)) throw new ArgumentException("data 폴더는 절대 경로다", nameof(dataDirectory));
        if (kind != BrowserFinder.Chrome && kind != BrowserFinder.Edge) throw new ArgumentException("모르는 브라우저다", nameof(kind));
        return Path.Combine(dataDirectory, Folder, kind);
    }

    /// <summary>
    /// 켜는 인자. 두 손잡이는 브라우저가 읽을 관 · 쓸 관이다.
    /// 뒤 셋은 ERP 창이 가려지거나 내려가도 크롬이 그 창의 시계를 늦추지 않게 한다(늦추면 기다림마다 약 1초라 채우기가 몇 배로 느려진다).
    /// </summary>
    public static string Arguments(string profileFolder, string readHandle, string writeHandle) =>
        "\"--user-data-dir=" + profileFolder + "\" --remote-debugging-pipe --remote-debugging-io-pipes=" + readHandle + "," + writeHandle
        + " --no-first-run --no-default-browser-check --hide-crash-restore-bubble"
        + " --disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-renderer-backgrounding about:blank";

    /// <summary>켠다. 켜지 못하면 null. 말이 통하는지(Browser.getVersion)는 부르는 쪽이 본다.</summary>
    public static IErpBrowser? Start(BrowserChoice choice, string dataDirectory)
    {
        if (choice == null) throw new ArgumentNullException(nameof(choice));
        var profile = ProfileFolder(dataDirectory, choice.Kind);
        AnonymousPipeServerStream? to = null;
        AnonymousPipeServerStream? from = null;
        try
        {
            Directory.CreateDirectory(profile);
            to = new AnonymousPipeServerStream(PipeDirection.Out, HandleInheritability.Inheritable);
            from = new AnonymousPipeServerStream(PipeDirection.In, HandleInheritability.Inheritable);
            var process = CleanProcess.Start(choice.Exe, Arguments(profile, to.GetClientHandleAsString(), from.GetClientHandleAsString()), hidden: false,
                to.ClientSafePipeHandle, from.ClientSafePipeHandle);
            if (process != null)
            {
                // 브라우저 쪽 끝은 브라우저만 쥔다: 그래야 브라우저가 끝날 때 관이 끊긴다
                to.DisposeLocalCopyOfClientHandle();
                from.DisposeLocalCopyOfClientHandle();
                return new BrowserProcess(choice.Kind, process, to, from);
            }
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException || e is Win32Exception || e is ArgumentException)
        {
            // 자리를 못 만들었거나 관을 못 열었다. 예외 글(경로)은 쓰지 않는다
        }
        to?.Dispose();
        from?.Dispose();
        return null;
    }

    public bool WaitForExit(TimeSpan timeout) => process.WaitForExit(timeout);

    /// <summary>창을 닫는다: 관을 놓고 3초 기다려 안 끝나면 이 프로그램만 끈다.</summary>
    public void Dispose()
    {
        toBrowser.Dispose();
        if (!process.WaitForExit(CloseWait))
        {
            process.Kill();
            process.WaitForExit(KillWait);
        }
        fromBrowser.Dispose();
        process.Dispose();
    }
}
