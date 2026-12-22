using System;
using System.Collections.Generic;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using ErpAuto.Tray.Run.Door;
using ErpAuto.Windows.Tests.Door;
using Precheck.Windows.Quiet;
using Precheck.Windows.Tests.Serve;
using Xunit;

namespace ErpAuto.Windows.Tests.Quiet;

// spec uis-helper TASK-15 시험 도움: 진짜 창구(빈 번호) + 가짜 조용한 브라우저 · 가짜 시계. 진짜 크롬 · 사이트 · 의사랑은 쓰지 않고, 열쇠는 지어낸 값이다

/// <summary>도우미가 연 척하는 브라우저. 그 연결인지는 시험이 정한다</summary>
internal sealed class FakeQuietBrowser : IQuietBrowser
{
    private readonly QuietRig rig;

    public FakeQuietBrowser(QuietRig rig) => this.rig = rig;

    /// <summary>쪽이 스스로 닫힘</summary>
    public readonly ManualResetEventSlim Left = new(false);
    public volatile bool Killed;
    /// <summary>지켜보기가 시작됨</summary>
    public volatile bool Watched;

    public bool Owns(TcpClient client) => rig.QuietNext;

    public bool WaitForExit(TimeSpan timeout)
    {
        Watched = true;
        return Left.Wait(TimeSpan.FromMilliseconds(Math.Min(50, timeout.TotalMilliseconds)));
    }

    public void Dispose() => Killed = true;
}

internal sealed class QuietRig : IDisposable
{
    public const string Key = "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789";

    public readonly DoorRig Rig;
    public readonly List<FakeQuietBrowser> Browsers = new();
    /// <summary>다음 연결은 조용한 브라우저의 것</summary>
    public volatile bool QuietNext;
    public bool NoBrowser;
    private long up;

    /// <summary>ERP 저절로가 꺼진 PC. 처음은 2026-12-19(토) 19:31</summary>
    public QuietRig(DateTimeOffset? now = null)
    {
        Rig = new DoorRig(p =>
        {
            p.Elapsed = () => TimeSpan.FromTicks(Interlocked.Read(ref up));
            p.OpenQuiet = () =>
            {
                if (NoBrowser) return null;
                var browser = new FakeQuietBrowser(this);
                Browsers.Add(browser);
                return browser;
            };
        }, now: now);
        Rig.Rig.Store.Settings.Auto.On = false;
    }

    public static DateTimeOffset At(int day, int hour, int minute) => new(2026, 12, day, hour, minute, 0, TimeSpan.FromHours(9));

    public DoorQuiet Quiet => Rig.Door.Quiet;

    /// <summary>도우미가 켜진 뒤 지난 시간만 옮긴다(한도 재기)</summary>
    public void Pass(TimeSpan time) => Interlocked.Add(ref up, time.Ticks);

    /// <summary>그 시각이 되고, 5분 전부터 아무도 PC를 안 씀</summary>
    public void Set(DateTimeOffset now) => Rig.Rig.Later(now - Rig.Rig.Clock.Now);

    /// <summary>버튼으로 한 번 끝낸 PC: 짝 · 표시 · 열쇠</summary>
    public QuietRig Used(bool key = true)
    {
        using var web = Rig.Paired();
        if (key) web.Data("uis.key", new JsonObject { ["key"] = Key });
        web.Data("uis.quiet.done", new JsonObject { ["ok"] = true });
        web.Dispose();
        Gone();
        return this;
    }

    public void Gone() => Assert.True(Wait.For(() => !Rig.Door.Attached));

    /// <summary>시계 한 번을 뒤에서 돌린다</summary>
    public Task<QuietStep> Tick() => Task.Factory.StartNew(() => Quiet.RunOnce(), TaskCreationOptions.LongRunning);

    public static QuietStep End(Task<QuietStep> step)
    {
        Assert.True(step.Wait(20_000), "조용한 일이 끝나지 않음");
        return step.Result;
    }

    /// <summary>그 브라우저가 열리기를 기다린다</summary>
    public FakeQuietBrowser Opened(int count = 1)
    {
        Assert.True(Wait.For(() => Browsers.Count == count && Browsers[count - 1].Watched));
        return Browsers[count - 1];
    }

    /// <summary>붙은 웹앱에 맡기기를 기다린다</summary>
    public static void Offered(DoorClient web)
    {
        Assert.True(Wait.For(() => web.State().GetProperty("quiet").GetProperty("due").GetBoolean()));
        // 지켜보기가 때를 재기 시작할 틈
        Thread.Sleep(200);
    }

    /// <summary>조용한 쪽의 연결</summary>
    public DoorClient Page()
    {
        QuietNext = true;
        try { return Rig.Open(); }
        finally { QuietNext = false; }
    }

    /// <summary>한 번 돌며 쪽이 ok로 끝을 알림</summary>
    public QuietStep Once(bool ok)
    {
        var browsers = Browsers.Count;
        var step = Tick();
        var browser = Opened(browsers + 1);
        using (var page = Page())
        {
            page.Data("uis.key", new JsonObject { ["key"] = "read" });
            page.Data("uis.pair", new JsonObject { ["clinic"] = DoorRig.Clinic });
            page.Data("uis.quiet.done", new JsonObject { ["ok"] = ok });
        }
        var end = End(step);
        Assert.True(browser.Killed);
        Gone();
        return end;
    }

    public static string Sha(string text)
    {
        using var sha = SHA256.Create();
        return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(text))).Replace("-", "").ToLowerInvariant();
    }

    public void Dispose()
    {
        foreach (var browser in Browsers) browser.Left.Set();
        Rig.Dispose();
    }
}
