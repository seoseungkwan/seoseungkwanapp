using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Precheck.Windows.Erp;
using Xunit;

namespace Precheck.Windows.Tests.Erp;

/// <summary>크롬 → 엣지 찾기와 켜는 인자(spec erp-tab AC-11416.2 · .3 · .8, design.md 6-2). 레지스트리 · 폴더는 가짜로 끼운다.</summary>
public class BrowserFinderTests
{
    private const string Chrome64 = @"C:\Program Files\Google\Chrome\Application\chrome.exe";
    private const string Chrome32 = @"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe";
    private const string ChromeUser = @"C:\Users\u\AppData\Local\Google\Chrome\Application\chrome.exe";
    private const string Edge32 = @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe";

    private static IReadOnlyList<BrowserChoice> Find(IEnumerable<string> files, Func<string, IEnumerable<string?>>? appPaths = null)
    {
        var set = new HashSet<string>(files, StringComparer.OrdinalIgnoreCase);
        return new BrowserFinder(appPaths ?? (_ => new string?[0]), new[] { @"C:\Program Files", null, @"C:\Program Files (x86)" },
            @"C:\Users\u\AppData\Local", set.Contains).Find();
    }

    private static string[] Text(IReadOnlyList<BrowserChoice> found) => found.Select(b => b.Kind + " " + b.Exe).ToArray();

    [Fact(DisplayName = "AC-11416.2 크롬이 먼저, 엣지가 다음이다. 하나만 있으면 그것만, 둘 다 없으면 빈 목록")]
    public void ChromeThenEdge()
    {
        Assert.Equal(new[] { "chrome " + Chrome64, "edge " + Edge32 }, Text(Find(new[] { Edge32, Chrome64 })));
        Assert.Equal(new[] { "edge " + Edge32 }, Text(Find(new[] { Edge32 })));
        Assert.Equal(new[] { "chrome " + ChromeUser }, Text(Find(new[] { ChromeUser })));
        Assert.Empty(Find(new string[0]));
    }

    [Fact(DisplayName = "AC-11416.2 찾는 차례: App Paths(이 사용자 → 이 PC) → Program Files 두 곳 → LocalAppData")]
    public void Order()
    {
        const string mine = @"D:\mine\chrome.exe";
        const string machine = @"D:\machine\chrome.exe";
        var all = new[] { mine, machine, Chrome64, Chrome32, ChromeUser };
        IEnumerable<string?> AppPaths(string exe) => exe == "chrome.exe" ? new string?[] { mine, machine } : new string?[0];

        Assert.Equal(mine, Find(all, AppPaths).Single().Exe);
        Assert.Equal(machine, Find(all.Skip(1), AppPaths).Single().Exe);
        Assert.Equal(Chrome64, Find(all.Skip(2), AppPaths).Single().Exe);
        Assert.Equal(Chrome32, Find(all.Skip(3), AppPaths).Single().Exe);
        Assert.Equal(ChromeUser, Find(all.Skip(4), AppPaths).Single().Exe);
    }

    [Theory(DisplayName = "AC-11416.2 절대 경로이고 파일이 있고 이름이 chrome.exe · msedge.exe인 것만 쓴다")]
    [InlineData(@"chrome.exe")]
    [InlineData(@"..\chrome.exe")]
    [InlineData(@"\chrome.exe")]
    [InlineData(@"C:chrome.exe")]
    [InlineData(@"\\server\share\chrome.exe")]
    [InlineData(@"D:\other\evil.exe")]
    [InlineData(@"D:\other\chrome.exe --flag")]
    [InlineData(@"D:\other\chr|ome.exe")]
    [InlineData("")]
    [InlineData(null)]
    public void Rejected(string? path)
    {
        Assert.Empty(new BrowserFinder(_ => new[] { path }, new string?[0], null, _ => true).Find());
    }

    [Fact(DisplayName = "AC-11416.2 App Paths 값이 따옴표로 싸여 있어도 읽는다")]
    public void Quoted()
    {
        Assert.Equal(@"D:\x y\chrome.exe", Find(new[] { @"D:\x y\chrome.exe" }, exe => exe == "chrome.exe" ? new[] { "\"D:\\x y\\chrome.exe\"" } : new string?[0]).Single().Exe);
    }

    [Fact(DisplayName = "AC-11416.2 이 PC에서 찾기가 던지지 않고, 찾은 것은 모두 있는 파일이다")]
    public void ThisPc()
    {
        foreach (var found in BrowserFinder.ForThisPc().Find())
        {
            Assert.True(File.Exists(found.Exe));
            Assert.Contains(found.Kind, new[] { "chrome", "edge" });
        }
    }

    [Fact(DisplayName = "AC-11416.2 AC-11416.3 AC-11416.9 켜는 인자: 도우미 전용 자리 · 관 두 손잡이뿐이고 포트를 열지 않는다 · 안 보이는 창의 시계를 늦추지 않는다")]
    public void Arguments()
    {
        var line = BrowserProcess.Arguments(@"C:\Users\홍 길동\AppData\Local\Seoseungkwan\PrecheckHelper\data\erp-browser\chrome", "120", "124");

        Assert.Equal("\"--user-data-dir=C:\\Users\\홍 길동\\AppData\\Local\\Seoseungkwan\\PrecheckHelper\\data\\erp-browser\\chrome\""
            + " --remote-debugging-pipe --remote-debugging-io-pipes=120,124 --no-first-run --no-default-browser-check --hide-crash-restore-bubble"
            + " --disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-renderer-backgrounding about:blank", line);
        Assert.DoesNotContain("--remote-debugging-port", line);
    }

    [Fact(DisplayName = "AC-11416.2 창 자리는 도우미 data 폴더의 erp-browser 아래 브라우저마다 하나다(늘 쓰는 크롬 자리가 아님)")]
    public void ProfileFolder()
    {
        Assert.Equal(@"C:\d\data\erp-browser\chrome", BrowserProcess.ProfileFolder(@"C:\d\data", "chrome"));
        Assert.Equal(@"C:\d\data\erp-browser\edge", BrowserProcess.ProfileFolder(@"C:\d\data", "edge"));
        Assert.Throws<ArgumentException>(() => BrowserProcess.ProfileFolder(@"C:\d\data", @"..\x"));
        Assert.Throws<ArgumentException>(() => BrowserProcess.ProfileFolder(@"data", "chrome"));
    }

    [Fact(DisplayName = "AC-11416.2 켜지 못하면 null이다(다음 브라우저로 넘어간다)")]
    public void CannotStart()
    {
        var data = Path.Combine(Path.GetTempPath(), "ssk-erp-" + Guid.NewGuid().ToString("N"));
        try
        {
            Assert.Null(BrowserProcess.Start(new BrowserChoice("chrome", Path.Combine(data, "chrome.exe")), data));
        }
        finally
        {
            if (Directory.Exists(data)) Directory.Delete(data, true);
        }
    }
}
