using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Microsoft.Win32;

namespace Precheck.Windows.Erp;

/// <summary>찾은 브라우저 하나. Kind는 웹에 답하는 이름(chrome · edge)이자 창 자리 폴더 이름이다.</summary>
public sealed class BrowserChoice
{
    public BrowserChoice(string kind, string exe)
    {
        Kind = kind ?? throw new ArgumentNullException(nameof(kind));
        Exe = exe ?? throw new ArgumentNullException(nameof(exe));
    }

    public string Kind { get; }

    public string Exe { get; }
}

/// <summary>
/// ERP 창을 열 브라우저 찾기(spec erp-tab AC-11416.2, design.md 6-2): 크롬 → 엣지. 저마다 레지스트리 App Paths(이 사용자 → 이 PC) → Program Files 두 곳 → LocalAppData
/// 차례로 보고, 드라이브부터 적은 절대 경로이고 파일이 있고 이름이 chrome.exe · msedge.exe인 첫 자리를 쓴다.
/// </summary>
public sealed class BrowserFinder
{
    public const string Chrome = "chrome";
    public const string Edge = "edge";

    private const string AppPathsKey = @"Software\Microsoft\Windows\CurrentVersion\App Paths\";

    private static readonly (string Kind, string Exe, string Folder)[] Known =
    {
        (Chrome, "chrome.exe", @"Google\Chrome\Application"),
        (Edge, "msedge.exe", @"Microsoft\Edge\Application"),
    };

    private readonly Func<string, IEnumerable<string?>> appPaths;
    private readonly IReadOnlyList<string?> folders;
    private readonly Func<string, bool> exists;

    /// <param name="appPaths">exe 이름 → App Paths 값들(이 사용자 것 먼저).</param>
    /// <param name="programFolders">Program Files 자리들.</param>
    /// <param name="localAppData">이 사용자의 LocalAppData.</param>
    /// <param name="exists">파일이 있나.</param>
    public BrowserFinder(Func<string, IEnumerable<string?>> appPaths, IEnumerable<string?> programFolders, string? localAppData, Func<string, bool> exists)
    {
        this.appPaths = appPaths ?? throw new ArgumentNullException(nameof(appPaths));
        folders = (programFolders ?? throw new ArgumentNullException(nameof(programFolders))).Concat(new[] { localAppData }).ToArray();
        this.exists = exists ?? throw new ArgumentNullException(nameof(exists));
    }

    /// <summary>이 PC. 도우미는 32비트라 64비트 Program Files는 ProgramW6432로 찾는다.</summary>
    public static BrowserFinder ForThisPc() => new BrowserFinder(
        exe => new[] { AppPath(Registry.CurrentUser, exe), AppPath(Registry.LocalMachine, exe) },
        new[]
        {
            Environment.GetEnvironmentVariable("ProgramW6432"),
            Environment.GetEnvironmentVariable("ProgramFiles(x86)"),
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
        },
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        File.Exists);

    /// <summary>열어 볼 차례대로. 없으면 빈 목록.</summary>
    public IReadOnlyList<BrowserChoice> Find()
    {
        var found = new List<BrowserChoice>();
        foreach (var (kind, exe, folder) in Known)
        {
            var places = appPaths(exe).Concat(folders.Where(f => !string.IsNullOrEmpty(f)).Select(f => f!.TrimEnd('\\') + "\\" + folder + "\\" + exe));
            var path = places.Select(p => p?.Trim().Trim('"')).FirstOrDefault(p => IsUsable(p, exe));
            if (path != null) found.Add(new BrowserChoice(kind, path));
        }
        return found;
    }

    private bool IsUsable(string? path, string exe)
    {
        if (path == null || path.Length < 4 || path.IndexOfAny(Path.GetInvalidPathChars()) >= 0) return false;
        // 드라이브 글자부터: \\서버\… · \chrome.exe · C:chrome.exe는 쓰지 않는다
        var letter = char.ToUpperInvariant(path[0]);
        if (letter < 'A' || letter > 'Z' || path[1] != ':' || path[2] != '\\') return false;
        return string.Equals(Path.GetFileName(path), exe, StringComparison.OrdinalIgnoreCase) && exists(path);
    }

    private static string? AppPath(RegistryKey root, string exe)
    {
        try
        {
            using var key = root.OpenSubKey(AppPathsKey + exe);
            return key?.GetValue("") as string;
        }
        catch (Exception e) when (e is System.Security.SecurityException || e is UnauthorizedAccessException || e is IOException)
        {
            return null;
        }
    }
}
