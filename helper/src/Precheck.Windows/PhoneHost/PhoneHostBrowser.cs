using System;
using System.Collections.Generic;
using System.IO;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using Precheck.Core.Protocol;
using Precheck.Windows.Erp;
using Precheck.Windows.Quiet;

namespace Precheck.Windows.PhoneHost;

/// <summary>폰을 이어 주는 전용 브라우저 하나(보이는 창이거나 화면 없는 것). 놓으면(Dispose) 딸린 것까지 끝난다. 시험은 가짜를 넣는다.</summary>
public interface IPhoneHostBrowser : IDisposable
{
    /// <summary>chrome · edge(BrowserFinder).</summary>
    string Kind { get; }

    /// <summary>딸린 것까지 모두 끝났나. 그래야 같은 자리를 다시 켜거나 지울 수 있다.</summary>
    bool HasEnded { get; }

    /// <summary>창구에 붙은 이 연결이 이 브라우저의 것인가.</summary>
    bool Owns(TcpClient client);

    /// <summary>창에 닫기(X)를 부탁한다. 쪽이 스스로 못 닫을 때 쓴다(로그인하느라 오간 창은 쪽이 못 닫는다). 끝나기를 기다리지 않는다.</summary>
    void AskToClose();

    /// <summary>바로 모두 끝낸다. 막 적은 로그인 정보가 사라질 수 있어 마지막에만 쓴다(AC-19703.7).</summary>
    void Kill();

    /// <summary>창을 앞으로 가져온다. 창이 아직 없으면 false.</summary>
    bool TryRaise();
}

/// <summary>전용 자리 지우기의 결과.</summary>
public enum FolderClear
{
    /// <summary>지웠거나 처음부터 없다.</summary>
    Done,

    /// <summary>폴더가 아니거나 다른 곳을 다시 가리켜(junction) 지우지 않는다. 다시 해도 같다.</summary>
    Refused,

    /// <summary>아직 쓰이는 파일이 있어 다 못 지웠다. 잠시 뒤 다시 한다.</summary>
    Failed,
}

/// <summary>
/// 폰 · 태블릿을 이어 주는 쪽을 여는 전용 브라우저(spec phone-always AC-19701.2 · .3 · .5, ADR-109, design.md 1절). 조용한 올리기(QuietBrowser)와 같은 틀이고 자리만 따로다:
/// data\phone-browser\chrome · edge. 로그인은 사람이 그 창에서 하고 이 자리에만 남는다. 도우미는 자리의 파일을 읽지 않고, 열고 · 지우기만 한다.
/// 여는 주소는 도우미 안 명령 표의 origin + /phone-host 하나뿐이고 바깥에서 받지 않는다. 구글 로그인이 막히지 않게 원격 조종 인자는 쓰지 않는다.
/// 의사랑 도우미(spec phone-erp-uis AC-20002.1)는 제 자료 폴더와 <see cref="UisPagePath"/>로 연다.
/// </summary>
public static class PhoneHostBrowser
{
    /// <summary>전용 자리(도우미 data 폴더 아래). 지우는 폴더는 이것 하나다.</summary>
    public const string Folder = "phone-browser";

    public const string PagePath = "/phone-host";

    /// <summary>의사랑 도우미의 폰을 이어 주는 쪽(spec phone-erp-uis AC-20002.1).</summary>
    public const string UisPagePath = "/uis-phone";

    /// <summary>브라우저마다 자리 하나: &lt;data&gt;\phone-browser\chrome · edge.</summary>
    public static string ProfileFolder(string dataDirectory, string kind)
    {
        if (kind != BrowserFinder.Chrome && kind != BrowserFinder.Edge) throw new ArgumentException("모르는 브라우저다", nameof(kind));
        return Path.Combine(Root(dataDirectory), kind);
    }

    /// <summary>켜는 인자. 창은 주소 줄 없는 작은 창(--app), 화면 없는 쪽은 --headless=new. 로컬 네트워크 검사만 끄고(물어볼 사람이 없음) 보안 장치는 끄지 않는다.</summary>
    public static string Arguments(CommandTable table, string profileFolder, bool window, string pagePath = PagePath)
    {
        if (table == null) throw new ArgumentNullException(nameof(table));
        var page = table.Origin + pagePath;
        return "\"--user-data-dir=" + profileFolder + "\" " + (window ? "--app=" + page + " --window-size=520,640" : "--headless=new")
            + " --disable-features=LocalNetworkAccessChecks --no-first-run --no-default-browser-check --hide-crash-restore-bubble"
            + " --disable-extensions --disable-sync --disable-background-networking --disable-component-update --mute-audio"
            + (window ? "" : " --disable-gpu " + page);
    }

    /// <summary>찾은 차례(크롬 → 엣지)대로 켜 보고 처음 켜진 것을 준다. kind가 있으면(이미 로그인해 둔 브라우저) 그것만 켠다. 없으면 null.</summary>
    public static IPhoneHostBrowser? Start(IReadOnlyList<BrowserChoice> choices, string? kind, string dataDirectory, CommandTable table, bool window, string pagePath = PagePath)
    {
        if (choices == null) throw new ArgumentNullException(nameof(choices));
        foreach (var choice in choices)
        {
            if (kind != null && choice.Kind != kind) continue;
            var profile = ProfileFolder(dataDirectory, choice.Kind);
            try
            {
                // 다른 곳을 다시 가리키는 자리에는 로그인 정보를 두지 않는다(지울 수도 없다)
                if (IsLink(Root(dataDirectory)) || IsLink(profile)) return null;
                Directory.CreateDirectory(profile);
            }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
            {
                // 예외 글(경로)은 쓰지 않는다
                return null;
            }
            var started = JobProcess.Start(choice.Exe, Arguments(table, profile, window, pagePath));
            if (started != null) return new PhoneHostProcess(started, choice.Kind);
        }
        return null;
    }

    /// <summary>전용 자리가 있나(켠 적이 있거나 켜다 만 것).</summary>
    public static bool HasFolder(string dataDirectory) => Directory.Exists(Root(dataDirectory));

    /// <summary>
    /// 전용 자리를 지운다(AC-19701.5). 브라우저가 끝난 뒤에만 부른다. data 아래 phone-browser 하나만이고, 그것이 다른 곳을 다시 가리키면 지우지 않는다.
    /// 안쪽에 그런 자리가 있으면 그 자리만 떼고 따라가지 않는다. 못 지운 것이 있어도 나머지는 지운다.
    /// </summary>
    public static FolderClear ClearFolder(string dataDirectory)
    {
        var root = Root(dataDirectory);
        try
        {
            var attributes = File.GetAttributes(root);
            if ((attributes & FileAttributes.ReparsePoint) != 0 || (attributes & FileAttributes.Directory) == 0) return FolderClear.Refused;
            // 브라우저가 만든 파일 길이는 260자를 넘을 수 있다
            return Delete(root.StartsWith(@"\\", StringComparison.Ordinal) ? root : @"\\?\" + root) ? FolderClear.Done : FolderClear.Failed;
        }
        catch (Exception e) when (e is FileNotFoundException || e is DirectoryNotFoundException)
        {
            return FolderClear.Done;
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
        {
            return FolderClear.Failed;
        }
    }

    private static string Root(string dataDirectory)
    {
        if (string.IsNullOrEmpty(dataDirectory) || !Path.IsPathRooted(dataDirectory)) throw new ArgumentException("data 폴더는 절대 경로다", nameof(dataDirectory));
        return Path.GetFullPath(Path.Combine(dataDirectory, Folder));
    }

    private static bool IsLink(string path) => Directory.Exists(path) && (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0;

    private static bool Delete(string folder)
    {
        var done = true;
        foreach (var entry in Directory.GetFileSystemEntries(folder))
        {
            try
            {
                var attributes = File.GetAttributes(entry);
                if ((attributes & FileAttributes.Directory) == 0)
                {
                    if ((attributes & FileAttributes.ReadOnly) != 0) File.SetAttributes(entry, FileAttributes.Normal);
                    File.Delete(entry);
                }
                else if ((attributes & FileAttributes.ReparsePoint) != 0)
                {
                    // 다른 곳을 가리키는 자리: 자리만 뗀다
                    Directory.Delete(entry);
                }
                else if (!Delete(entry))
                {
                    done = false;
                }
            }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
            {
                done = false;
            }
        }
        if (done) Directory.Delete(folder);
        return done;
    }
}

/// <summary>켜진 전용 브라우저 하나: 딸린 것까지 묶은 프로그램(JobProcess)과 그 창. 우리가 켠 묶음 밖의 창 · 프로그램은 건드리지 않는다.</summary>
public sealed class PhoneHostProcess : IPhoneHostBrowser
{
    private const string BrowserWindowClass = "Chrome_WidgetWin_1";
    private const uint WmClose = 0x0010;
    private const int ShowRestore = 9;
    private const uint KeepPlaceAndSize = 0x0001 | 0x0002;
    private static readonly IntPtr AlwaysOnTop = new IntPtr(-1);
    private static readonly IntPtr NotOnTop = new IntPtr(-2);

    private readonly JobProcess job;

    public PhoneHostProcess(JobProcess job, string kind)
    {
        this.job = job ?? throw new ArgumentNullException(nameof(job));
        Kind = kind ?? throw new ArgumentNullException(nameof(kind));
    }

    public string Kind { get; }

    public bool HasEnded => job.IsEmpty;

    public bool Owns(TcpClient client) => job.Owns(client);

    public void AskToClose()
    {
        // 화면 없는 브라우저의 창은 보이지 않는다: 보이는 창이 없을 때만 그것에 부탁한다
        var windows = Windows(visible: true);
        if (windows.Count == 0) windows = Windows(visible: false);
        foreach (var window in windows) PostMessage(window, WmClose, IntPtr.Zero, IntPtr.Zero);
    }

    public void Kill() => job.Kill();

    public bool TryRaise()
    {
        var windows = Windows(visible: true);
        if (windows.Count == 0) return false;
        var window = windows[0];
        if (IsIconic(window)) ShowWindow(window, ShowRestore);
        // 도우미는 앞 프로그램이 아니라 앞으로 가져오기가 거절될 수 있다: 맨 위로 올렸다 풀어 적어도 보이게 한다
        SetWindowPos(window, AlwaysOnTop, 0, 0, 0, 0, KeepPlaceAndSize);
        SetWindowPos(window, NotOnTop, 0, 0, 0, 0, KeepPlaceAndSize);
        SetForegroundWindow(window);
        return true;
    }

    public void Dispose() => job.Dispose();

    private List<IntPtr> Windows(bool visible)
    {
        var found = new List<IntPtr>();
        var name = new StringBuilder(64);
        EnumWindows((window, unused) =>
        {
            if (IsWindowVisible(window) != visible) return true;
            if (GetClassName(window, name, name.Capacity) == 0 || name.ToString() != BrowserWindowClass) return true;
            if (GetWindowThreadProcessId(window, out var id) != 0 && job.Contains(id)) found.Add(window);
            return true;
        }, IntPtr.Zero);
        return found;
    }

    private delegate bool WindowVisitor(IntPtr window, IntPtr parameter);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool EnumWindows(WindowVisitor visitor, IntPtr parameter);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsWindowVisible(IntPtr window);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsIconic(IntPtr window);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassName(IntPtr window, StringBuilder name, int length);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr window, out int processId);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool PostMessage(IntPtr window, uint message, IntPtr first, IntPtr second);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ShowWindow(IntPtr window, int command);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetForegroundWindow(IntPtr window);
}
