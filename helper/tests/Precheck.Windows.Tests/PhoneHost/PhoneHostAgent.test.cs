using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.Sockets;
using System.Text.Json;
using Precheck.Core.Phone;
using Precheck.Core.Protocol;
using Precheck.Windows.Erp;
using Precheck.Windows.PhoneHost;
using Precheck.Windows.Quiet;
using Precheck.Windows.Tests.Serve;
using Xunit;

namespace Precheck.Windows.Tests.PhoneAlways;

/// <summary>
/// 전용 브라우저를 켜고 끄는 차례(spec phone-always REQ-19701 · REQ-19703 · REQ-19704). 가짜 시계 · 가짜 브라우저 · 가짜 폴더만 쓴다:
/// 진짜 크롬 · 진짜 도우미 자리(%LOCALAPPDATA%) · 진짜 창구는 건드리지 않는다.
/// </summary>
public sealed class PhoneHostAgentTests : IDisposable
{
    private const string Link = "0b7f1a52-3c4d-4e5f-8a6b-7c8d9e0f1a2b";

    private readonly Rig rig = new Rig();

    public void Dispose() => rig.Dispose();

    private sealed class FakeBrowser : IPhoneHostBrowser
    {
        public FakeBrowser(bool window, string kind)
        {
            Window = window;
            Kind = kind;
        }

        public bool Window { get; }
        public string Kind { get; }
        public bool HasEnded { get; set; }

        /// <summary>닫아 달라고 하면(WM_CLOSE) 닫히나.</summary>
        public bool ObeysAsk { get; set; } = true;
        public int Asks { get; private set; }
        public int Kills { get; private set; }
        public int Raises { get; private set; }
        public bool Disposed { get; private set; }

        public bool Owns(TcpClient client) => !Disposed;

        public void AskToClose()
        {
            Asks++;
            if (ObeysAsk) HasEnded = true;
        }

        public void Kill()
        {
            Kills++;
            HasEnded = true;
        }

        public bool TryRaise() => ++Raises >= 2;

        public void Dispose() => Disposed = true;
    }

    private sealed class Rig : IDisposable
    {
        private readonly TcpClient client = new TcpClient();

        public DateTime Now = new DateTime(2026, 12, 24, 10, 0, 0);
        public TimeSpan Elapsed = TimeSpan.FromSeconds(1);
        public PhoneHostState State = PhoneHostState.Missing;
        public readonly List<string> Events = new List<string>();
        public readonly List<FakeBrowser> Browsers = new List<FakeBrowser>();
        public readonly List<(string? Cmd, string? Code)> Log = new List<(string? Cmd, string? Code)>();
        public bool OpenFails;
        public bool HasFolder;
        public bool Working;
        public bool SaveFails;
        public bool LinksFail;
        public string? Hospital = "가";
        public Func<FolderClear>? Clear;
        public string BrowserKind = "chrome";

        /// <summary>1초마다 도는 쪽 흉내. 없으면 아무 소식이 없다.</summary>
        public Action? EachSecond;

        private PhoneHostAgent? agent;

        public PhoneHostAgent Agent => agent ??= new PhoneHostAgent(new PhoneHostAgentParts
        {
            Now = () => Now,
            Elapsed = () => Elapsed,
            Sleep = time => Pass(time),
            LoadState = () => State,
            SaveState = state =>
            {
                if (SaveFails) return false;
                State = state;
                Events.Add("save " + state.Saved + " " + (state.Browser ?? "-"));
                return true;
            },
            Open = (window, kind) =>
            {
                Assert.True(Browsers.Count == 0 || Browsers.Last().HasEnded, "앞 브라우저가 끝나기 전에 같은 자리를 또 켰다");
                Assert.True(Browsers.Count == 0 || Browsers.Last().Disposed, "앞 브라우저를 놓지 않았다");
                if (OpenFails) return null;
                HasFolder = true;
                Events.Add(window ? "window" : "hidden");
                var browser = new FakeBrowser(window, kind ?? BrowserKind);
                Browsers.Add(browser);
                return browser;
            },
            HasFolder = () => HasFolder,
            ClearFolder = () =>
            {
                Assert.True(Browsers.Count == 0 || Browsers.Last().HasEnded, "브라우저가 끝나기 전에 자리를 지웠다");
                var result = Clear?.Invoke() ?? FolderClear.Done;
                Events.Add("clear " + result);
                if (result == FolderClear.Done) HasFolder = false;
                return result;
            },
            IsWorking = () => Working,
            Hospital = () => Hospital,
            RemoveLinks = () => { Events.Add("links"); return !LinksFail; },
            Log = (cmd, code) => Log.Add((cmd, code)),
        });

        public FakeBrowser Browser => Browsers.Last();

        public object? Seat => Agent.SeatOf(client);

        private void Pass(TimeSpan time)
        {
            Now += time;
            Elapsed += time;
            EachSecond?.Invoke();
        }

        /// <summary>1초씩 시계를 돌린다.</summary>
        public void Run(double seconds)
        {
            for (var i = 0; i < seconds; i++)
            {
                Pass(TimeSpan.FromSeconds(1));
                Agent.Tick();
            }
        }

        public PhoneHostView Do(string what, string? link = null) => Agent.Do(what, link);

        public string Phase => Agent.Do("state", null).Phase;

        /// <summary>지금 브라우저의 쪽이 알린다.</summary>
        public PhoneHostReply Say(bool ok, HostSay? say = null) => Agent.Say(Seat ?? throw new InvalidOperationException("폰 자리가 없다"), ok, say ?? Idle());

        public static HostSay Idle() => Said();

        public static HostSay Said(bool wait = false, bool adding = false, bool working = false, bool run = false, bool erp = false) => HostSay.Read(JsonDocument.Parse(
            "{\"v\":1,\"devices\":[],\"wait\":" + Bool(wait) + ",\"adding\":" + Bool(adding)
            + ",\"run\":" + (run ? "{\"day\":\"2026-12-23\",\"total\":3,\"stopping\":false}" : "null")
            + ",\"erp\":" + (erp ? "{\"from\":\"2026-12-01\",\"to\":\"2026-12-02\"}" : "null")
            + ",\"working\":" + Bool(working) + ",\"code\":null}").RootElement.Clone());

        private static string Bool(bool value) => value ? "true" : "false";

        /// <summary>켜서 로그인하고 화면 없이 도는 데까지.</summary>
        public void TurnOn()
        {
            Do("on");
            Say(true);
            Browser.HasEnded = true;
            Run(1);
            Say(true);
            Assert.Equal("up", Phase);
            Assert.False(Browser.Window);
            Events.Clear();
        }

        /// <summary>화면 없는 쪽이 2초마다 알리는 것처럼.</summary>
        public void KeepSaying(bool ok = true, HostSay? say = null) => EachSecond = () =>
        {
            if (Seat is object seat) Agent.Say(seat, ok, say ?? Idle());
        };

        public void Dispose() => client.Dispose();
    }

    private static string[] Orders(PhoneHostReply reply) => reply.Orders.Select(order => order.Kind + (order.Link == null ? "" : " " + order.Link)).ToArray();

    // ── REQ-19701 켜고 끄기 ──────────────────────────────────

    [Fact(DisplayName = "AC-19701.2 [늘 연결 켜기]를 누르면 이어 주는 쪽을 보이는 창으로 바로 열고 phase는 login이다. 창에는 window: true라고 답한다")]
    public void TurnOnOpensWindow()
    {
        Assert.Equal("off", rig.Phase);
        Assert.False(rig.Do("state").On);
        Assert.Empty(rig.Browsers);

        var view = rig.Do("on");
        Assert.True(view.On);
        Assert.Equal("login", view.Phase);
        Assert.Null(view.Code);
        Assert.True(Assert.Single(rig.Browsers).Window);

        // 앞으로 한 번 가져온다(될 때까지만)
        rig.Run(5);
        Assert.Equal(2, rig.Browser.Raises);
        var reply = rig.Say(false);
        Assert.True(reply.Window);
        Assert.Empty(reply.Orders);
        // 로그인이 끝나기 전에는 켬으로 적지 않는다
        Assert.Equal(PhoneHostSaved.None, rig.State.Saved);
        // 다시 눌러도 하나만 연다
        rig.Do("on");
        Assert.Single(rig.Browsers);
    }

    [Fact(DisplayName = "AC-19701.2 전용 자리에 이미 로그인이 있으면 창 없이 바로 켜지고, 로그인이 없으면(또는 30초 안에 소식이 없으면) 그때 창을 연다")]
    public void ExistingLoginNeedsNoWindow()
    {
        rig.HasFolder = true;
        rig.State = PhoneHostState.Unreadable;
        rig.Do("on");
        Assert.False(rig.Browser.Window);
        Assert.Equal("starting", rig.Phase);
        Assert.Empty(rig.Say(true).Orders);
        Assert.Equal("up", rig.Phase);
        Assert.Equal(PhoneHostSaved.On, rig.State.Saved);
        Assert.Single(rig.Browsers);

        foreach (var silent in new[] { false, true })
        {
            using var other = new Rig { HasFolder = true, State = PhoneHostState.Unreadable };
            other.Do("on");
            if (silent)
            {
                other.Run(31);
            }
            else
            {
                Assert.Equal(new[] { "close" }, Orders(other.Say(false)));
            }
            other.Browser.HasEnded = true;
            other.Run(1);
            Assert.True(other.Browser.Window);
            Assert.Equal("login", other.Phase);
        }
    }

    [Fact(DisplayName = "AC-19701.3 로그인이 끝나면 창에 닫히라고 한 번 시키고, 창이 끝난 뒤에야 화면 없이 다시 켠다. phase는 login → starting → up이다")]
    public void LoginClosesWindowThenHidden()
    {
        rig.Do("on");
        rig.Run(60);
        rig.Say(false);
        rig.Run(3);
        Assert.Equal(new[] { "close" }, Orders(rig.Say(true)));
        Assert.Equal("save On chrome", rig.Events.Last());
        Assert.Equal("starting", rig.Phase);
        // 시킨 일은 한 번만 준다
        Assert.Empty(rig.Say(true).Orders);
        rig.Run(1);
        Assert.Single(rig.Browsers);

        rig.Browser.HasEnded = true;
        rig.Run(1);
        Assert.Equal(2, rig.Browsers.Count);
        Assert.False(rig.Browser.Window);
        Assert.Equal("starting", rig.Phase);
        Assert.False(rig.Say(true).Window);
        Assert.Equal("up", rig.Phase);
    }

    [Theory(DisplayName = "AC-19701.4 로그인하지 않고 창을 닫거나 · [취소]를 누르거나 · 10분이 지나면: 처음 켜는 중이었으면 꺼진 상태로 돌아가고 만든 자리를 지운다")]
    [InlineData("closed")]
    [InlineData("cancel")]
    [InlineData("time")]
    public void GivingUpFirstLogin(string how)
    {
        rig.Do("on");
        rig.Run(20);
        rig.Say(false);
        GiveUp(how);
        Assert.Equal("off", rig.Phase);
        Assert.False(rig.Do("state").On);
        rig.Run(15);
        Assert.Contains("clear Done", rig.Events);
        Assert.Single(rig.Browsers);
        Assert.Equal(PhoneHostSaved.None, rig.State.Saved);
        Assert.Null(rig.Do("state").Code);
        // 처음 켜는 중에는 이은 기기가 없다: 짝을 지우지 않는다
        Assert.DoesNotContain("links", rig.Events);
    }

    [Theory(DisplayName = "AC-19701.4 [다시 로그인]이었으면 로그인하지 않아도 멈춤(lost)으로 남고, 화면 없는 쪽이 다시 켜지며 자리는 지우지 않는다")]
    [InlineData("closed")]
    [InlineData("cancel")]
    [InlineData("time")]
    public void GivingUpRelogin(string how)
    {
        rig.TurnOn();
        rig.Say(false);
        Assert.Equal("lost", rig.Phase);
        rig.Do("login");
        Assert.Equal("login", rig.Phase);
        rig.Browser.HasEnded = true;
        rig.Run(1);
        Assert.True(rig.Browser.Window);

        rig.Run(20);
        rig.Say(false);
        GiveUp(how);
        Assert.Equal("lost", rig.Phase);
        rig.Run(15);
        Assert.False(rig.Browser.Window);
        rig.Say(false);
        Assert.Equal("lost", rig.Phase);
        Assert.Equal(PhoneHostSaved.On, rig.State.Saved);
        Assert.DoesNotContain(rig.Events, e => e.StartsWith("clear", StringComparison.Ordinal));
        Assert.DoesNotContain("links", rig.Events);
    }

    private void GiveUp(string how)
    {
        if (how == "closed")
        {
            rig.Browser.HasEnded = true;
            rig.Run(1);
        }
        else if (how == "cancel")
        {
            rig.Do("cancelLogin");
        }
        else
        {
            rig.Run(10 * 60);
        }
    }

    [Fact(DisplayName = "AC-19701.4 [취소]한 뒤 늦게 온 로그인 알림은 켬으로 바꾸지 않는다: 닫히라고만 답하고 꺼진 채다")]
    public void LateLoginAfterCancel()
    {
        rig.Do("on");
        rig.Run(20);
        rig.Browser.ObeysAsk = false;
        rig.Do("cancelLogin");
        Assert.Equal(new[] { "close" }, Orders(rig.Say(true)));
        Assert.Empty(Orders(rig.Say(true)));
        Assert.Equal("off", rig.Phase);
        rig.Run(15);
        Assert.Equal("off", rig.Phase);
        Assert.Equal(PhoneHostSaved.None, rig.State.Saved);
        Assert.Equal(1, rig.Browser.Kills);
        Assert.Contains("clear Done", rig.Events);
    }

    [Fact(DisplayName = "AC-19701.5 [늘 연결 끄기]를 누르면 바로 꺼짐이고, 로그아웃 · 닫기를 차례로 한 번 시키고, 브라우저가 끝난 뒤에만 자리를 지운다. 이 PC 도우미의 짝도 모두 지운다")]
    public void TurnOff()
    {
        rig.TurnOn();
        rig.Browser.ObeysAsk = false;
        var view = rig.Do("close");
        Assert.False(view.On);
        Assert.Equal("off", view.Phase);
        Assert.Null(view.Say);
        Assert.Equal(new[] { "save Off -", "links" }, rig.Events);

        rig.Run(1);
        Assert.Equal(new[] { "signOut", "close" }, Orders(rig.Say(true)));
        Assert.Empty(rig.Say(true).Orders);
        rig.Run(5);
        Assert.DoesNotContain(rig.Events, e => e.StartsWith("clear", StringComparison.Ordinal));
        rig.Browser.HasEnded = true;
        rig.Run(2);
        Assert.Equal("clear Done", rig.Events.Last());
        Assert.Equal(0, rig.Browser.Kills);
        rig.Run(600);
        Assert.Equal(2, rig.Browsers.Count);
        Assert.Equal("off", rig.Phase);
    }

    [Fact(DisplayName = "AC-19701.5 이어 주는 쪽이 대답하지 않아도(서버에 닿지 않음 · 멈춤) 이 PC에서는 꺼진다: 10초 뒤 끄고 자리를 지운다")]
    public void TurnOffWithoutAnswer()
    {
        rig.TurnOn();
        rig.Browser.ObeysAsk = false;
        rig.Do("close");
        rig.Run(9);
        Assert.Equal(0, rig.Browser.Kills);
        rig.Run(3);
        Assert.Equal(1, rig.Browser.Kills);
        Assert.Equal("clear Done", rig.Events.Last());
        Assert.Equal(PhoneHostSaved.Off, rig.State.Saved);
    }

    [Fact(DisplayName = "AC-19701.5 자리를 바로 못 지우면 다시 해 보고, 다시 가리키는 폴더면 지우지 않고 그만둔다. 켬 표시를 못 적으면 적힐 때까지 다시 적는다")]
    public void TurnOffRetries()
    {
        rig.TurnOn();
        var fails = 3;
        rig.Clear = () => fails-- > 0 ? FolderClear.Failed : FolderClear.Done;
        rig.SaveFails = true;
        rig.LinksFail = true;
        rig.Do("close");
        Assert.Equal(PhoneHostSaved.On, rig.State.Saved);
        rig.Browser.HasEnded = true;
        rig.SaveFails = false;
        rig.Run(20);
        Assert.Equal(PhoneHostSaved.Off, rig.State.Saved);
        Assert.Equal(3, rig.Events.Count(e => e == "clear Failed"));
        Assert.Equal(1, rig.Events.Count(e => e == "clear Done"));
        Assert.True(rig.Events.Count(e => e == "links") >= 2);

        using var pointed = new Rig();
        pointed.TurnOn();
        pointed.Clear = () => FolderClear.Refused;
        pointed.Do("close");
        pointed.Browser.HasEnded = true;
        pointed.Run(60);
        Assert.Equal(1, pointed.Events.Count(e => e == "clear Refused"));
        Assert.Contains((null, PhoneHostErrors.Folder), pointed.Log);
        Assert.Equal("off", pointed.Phase);
    }

    [Fact(DisplayName = "AC-19701.5 AC-19701.2 끄는 중에 다시 켜면 앞의 것이 닫히고 자리가 지워진 뒤에 새 창을 연다")]
    public void TurnOnWhileTurningOff()
    {
        rig.TurnOn();
        rig.Browser.ObeysAsk = false;
        rig.Do("close");
        var view = rig.Do("on");
        Assert.True(view.On);
        Assert.Equal("starting", view.Phase);
        Assert.Equal(2, rig.Browsers.Count);
        // 앞 로그인은 그대로 로그아웃한다
        Assert.Equal(new[] { "signOut", "close" }, Orders(rig.Say(true)));
        rig.Browser.HasEnded = true;
        rig.Run(3);
        Assert.Equal(new[] { "save Off -", "links", "clear Done", "window" }, rig.Events);
        Assert.Equal("login", rig.Phase);

        // 켜는 창이 떠 있는 중에 끄면 도로 꺼진다
        rig.Do("close");
        Assert.Equal("off", rig.Phase);
        rig.Browser.HasEnded = true;
        rig.Run(3);
        Assert.Equal("clear Done", rig.Events.Last());
        Assert.Equal(3, rig.Browsers.Count);
    }

    [Fact(DisplayName = "AC-19701.6 켠 것은 도우미나 PC를 다시 켜도 그대로다: 3초 뒤 처음 켠 그 브라우저로 화면 없이 켠다")]
    public void StartsAgainAfterReboot()
    {
        rig.State = PhoneHostState.TurnedOn("edge");
        rig.HasFolder = true;
        rig.Agent.Tick();
        Assert.True(rig.Do("state").On);
        Assert.Equal("starting", rig.Phase);
        Assert.Empty(rig.Browsers);
        rig.Run(4);
        Assert.Equal("edge", rig.Browser.Kind);
        Assert.False(rig.Browser.Window);
        rig.Say(true);
        Assert.Equal("up", rig.Phase);
    }

    [Fact(DisplayName = "AC-19701.6 꺼져 있었으면 켜지 않고, 켜다 만 자리가 남았으면 지운다. 켬 표시를 읽을 수 없으면 켜지도 지우지도 않는다")]
    public void StaysOffAfterReboot()
    {
        rig.HasFolder = true;
        rig.State = PhoneHostState.TurnedOff;
        rig.Run(10);
        Assert.Equal(new[] { "clear Done" }, rig.Events);
        Assert.Equal("off", rig.Phase);

        using var broken = new Rig { HasFolder = true, State = PhoneHostState.Unreadable };
        broken.Run(60);
        Assert.Empty(broken.Events);
        Assert.Equal("off", broken.Phase);
    }

    // ── REQ-19703 돌보기 ─────────────────────────────────────

    [Fact(DisplayName = "AC-19703.5 전용 브라우저가 죽으면 1분 안에 다시 켠다. 잇달아 실패하면 1 · 2 · 5 · 10분으로 사이를 늘리고 카드는 멈춤이다")]
    public void RestartsAfterDeath()
    {
        rig.TurnOn();
        var waits = new List<int>();
        for (var i = 0; i < 6; i++)
        {
            rig.Browser.HasEnded = true;
            var count = rig.Browsers.Count;
            var seconds = 0;
            while (rig.Browsers.Count == count && seconds < 3600)
            {
                rig.Run(1);
                seconds++;
                if (rig.Browsers.Count == count) Assert.Equal(i == 0 ? "starting" : "lost", rig.Phase);
            }
            waits.Add(seconds);
        }
        Assert.InRange(waits[0], 1, 60);
        Assert.InRange(waits[1], 60, 62);
        Assert.InRange(waits[2], 120, 122);
        Assert.InRange(waits[3], 300, 302);
        Assert.InRange(waits[4], 600, 602);
        Assert.InRange(waits[5], 600, 602);
        // 창은 저절로 뜨지 않는다
        Assert.DoesNotContain("window", rig.Events);

        // 10분 잘 돌면 다시 처음부터 센다
        rig.KeepSaying();
        rig.Run(11 * 60);
        Assert.Equal("up", rig.Phase);
        rig.EachSecond = null;
        rig.Browser.HasEnded = true;
        var before = rig.Browsers.Count;
        rig.Run(10);
        Assert.Equal(before + 1, rig.Browsers.Count);
    }

    [Fact(DisplayName = "AC-19703.5 2분 동안 아무 소식이 없으면 닫고 1분 안에 다시 켠다. 폰 자리가 명령을 처리하는 중이면 기다린다")]
    public void RestartsAfterSilence()
    {
        rig.TurnOn();
        rig.Browser.ObeysAsk = false;
        rig.Working = true;
        rig.Run(20 * 60);
        Assert.Equal(0, rig.Browser.Kills);
        rig.Working = false;
        rig.Run(110);
        Assert.Equal(0, rig.Browser.Kills);
        Assert.Equal(2, rig.Browsers.Count);
        rig.Run(80);
        Assert.Equal(1, rig.Browsers[1].Kills);
        Assert.Equal(3, rig.Browsers.Count);
        Assert.False(rig.Browser.Window);
    }

    [Fact(DisplayName = "AC-19703.6 새벽 4시대에 하루 한 번, 하던 일이 없을 때 새로 켠다. 하던 일이 있으면 끝난 뒤에 한다")]
    public void RestartsAtNight()
    {
        rig.TurnOn();
        rig.Now = new DateTime(2026, 12, 25, 3, 58, 0);
        rig.KeepSaying(say: Rig.Said(run: true));
        rig.Run(5 * 60);
        Assert.Equal(2, rig.Browsers.Count);
        rig.KeepSaying();
        rig.Browser.ObeysAsk = true;
        rig.Run(20);
        Assert.Equal(3, rig.Browsers.Count);
        Assert.Equal(0, rig.Browsers[1].Kills);
        rig.Run(50 * 60);
        Assert.Equal(3, rig.Browsers.Count);
        rig.Now = new DateTime(2026, 12, 26, 4, 0, 0);
        rig.Run(20);
        Assert.Equal(4, rig.Browsers.Count);
        // 낮에는 새로 켜지 않는다
        rig.Now = new DateTime(2026, 12, 27, 13, 0, 0);
        rig.Run(60);
        Assert.Equal(4, rig.Browsers.Count);
    }

    [Fact(DisplayName = "AC-19703.7 닫을 때는 먼저 쪽에 닫히라고 알리고, 안 닫히면 창에 닫기를 부탁하고, 10초가 지나야 끈다")]
    public void ClosesPolitely()
    {
        rig.Do("on");
        rig.Run(40);
        rig.Browser.ObeysAsk = false;
        Assert.Equal(new[] { "close" }, Orders(rig.Say(true)));
        rig.Run(1);
        Assert.Equal(0, rig.Browser.Asks);
        rig.Run(8);
        Assert.Equal(1, rig.Browser.Asks);
        Assert.Equal(0, rig.Browser.Kills);
        rig.Run(2);
        Assert.Equal(1, rig.Browsers[0].Kills);
        Assert.True(rig.Browsers[0].Disposed);
        Assert.Equal(2, rig.Browsers.Count);
    }

    [Fact(DisplayName = "AC-19703.8 크롬도 엣지도 없거나 켜지지 않으면 그 자리에서 E-PHONE-HOST이고 꺼진 채다. 다시 누르면 지우고 다시 해 본다")]
    public void NoBrowser()
    {
        rig.OpenFails = true;
        var view = rig.Do("on");
        Assert.False(view.On);
        Assert.Equal("off", view.Phase);
        Assert.Equal("E-PHONE-HOST", view.Code);
        rig.Run(5);
        Assert.Equal("E-PHONE-HOST", rig.Do("state").Code);
        rig.OpenFails = false;
        Assert.Null(rig.Do("on").Code);
        rig.Run(2);
        Assert.Equal("login", rig.Phase);

        // 켜졌지만 아무 말 없이 곧바로 끝난 창
        using var quick = new Rig();
        quick.Do("on");
        quick.Browser.HasEnded = true;
        quick.Run(2);
        Assert.Equal("E-PHONE-HOST", quick.Do("state").Code);
        Assert.Equal("off", quick.Phase);
    }

    [Fact(DisplayName = "AC-19703.8 이미 켜 둔 것의 [다시 로그인] 창이 안 뜨면 E-PHONE-HOST이고 멈춤으로 남는다")]
    public void NoBrowserOnRelogin()
    {
        rig.TurnOn();
        rig.Say(false);
        rig.Do("login");
        rig.Browser.HasEnded = true;
        rig.OpenFails = true;
        rig.Run(1);
        var view = rig.Do("state");
        Assert.True(view.On);
        Assert.Equal("lost", view.Phase);
        Assert.Equal("E-PHONE-HOST", view.Code);
        rig.OpenFails = false;
        rig.Run(11 * 60);
        Assert.False(rig.Browser.Window);
        Assert.Equal(PhoneHostSaved.On, rig.State.Saved);
    }

    [Fact(DisplayName = "AC-19703.3 하던 일이 있을 때만 새 판 바꾸기를 미룬다: 명령 처리 · 넣는 중 · ERP · 연결하는 중 · 로그인 창. 놀고 있으면 아니다")]
    public void BusyOnlyWithWork()
    {
        Assert.False(rig.Agent.IsBusy);
        rig.Do("on");
        Assert.True(rig.Agent.IsBusy);
        rig.Say(true);
        rig.Browser.HasEnded = true;
        rig.Run(1);
        rig.Say(true);
        Assert.False(rig.Agent.IsBusy);
        rig.Working = true;
        Assert.True(rig.Agent.IsBusy);
        rig.Working = false;
        foreach (var say in new[] { Rig.Said(wait: true), Rig.Said(adding: true), Rig.Said(working: true), Rig.Said(run: true), Rig.Said(erp: true) })
        {
            rig.Say(true, say);
            Assert.True(rig.Agent.IsBusy);
            Assert.False(rig.Agent.TryPause());
        }
        rig.Say(true);
        Assert.False(rig.Agent.IsBusy);
        Assert.Equal("up", rig.Phase);
    }

    [Fact(DisplayName = "AC-19703.3 하던 일이 3시간 넘게 안 끝나면 더는 새 판을 미루지 않는다(영영 멈추지 않게)")]
    public void BusyIsBounded()
    {
        rig.TurnOn();
        rig.KeepSaying(say: Rig.Said(working: true));
        rig.Run(3 * 3600 - 60);
        Assert.True(rig.Agent.IsBusy);
        rig.Run(120);
        Assert.False(rig.Agent.IsBusy);
        // 한 번 놀고 나면 다시 처음부터 잰다
        rig.KeepSaying();
        rig.Run(5);
        rig.KeepSaying(say: Rig.Said(working: true));
        rig.Run(5);
        Assert.True(rig.Agent.IsBusy);
    }

    [Fact(DisplayName = "AC-19703.5 새 판으로 바뀌기 앞에 쪽에 알려 닫고 끝날 때까지 기다린다. 닫은 동안은 켜지 않고, 되돌아오면 다시 켠다")]
    public void PauseAndResume()
    {
        rig.TurnOn();
        rig.Browser.ObeysAsk = false;
        var told = new List<string>();
        rig.EachSecond = () =>
        {
            if (rig.Seat is object seat) told.AddRange(Orders(rig.Agent.Say(seat, true, Rig.Idle())));
        };
        Assert.True(rig.Agent.TryPause());
        Assert.Equal(new[] { "close" }, told);
        Assert.True(rig.Browser.Disposed);
        rig.EachSecond = null;
        rig.Run(300);
        Assert.Equal(2, rig.Browsers.Count);
        // 꺼짐으로 적지 않는다: 새 도우미가 그대로 켠다
        Assert.Equal(PhoneHostSaved.On, rig.State.Saved);

        rig.Agent.Resume();
        rig.Run(5);
        Assert.Equal(3, rig.Browsers.Count);
        rig.Say(true);
        Assert.Equal("up", rig.Phase);
    }

    [Fact(DisplayName = "AC-19703.5 도우미가 끝날 때(Stop)는 닫고 다시는 켜지 않는다. 꺼져 있거나 창이 떠 있어도 된다")]
    public void StopIsFinal()
    {
        rig.TurnOn();
        rig.Agent.Stop();
        Assert.True(rig.Browser.Disposed);
        rig.Do("login");
        rig.Do("on");
        rig.Run(600);
        Assert.Equal(2, rig.Browsers.Count);

        using var off = new Rig();
        off.Agent.Stop();
        using var idle = new Rig();
        Assert.True(idle.Agent.TryPause());

        using var window = new Rig();
        window.Do("on");
        window.Browser.ObeysAsk = false;
        window.Agent.Stop();
        Assert.True(window.Browser.Disposed);
        Assert.Null(window.Seat);
    }

    // ── REQ-19704 카드와 이어 주는 쪽 사이 ───────────────────

    [Fact(DisplayName = "AC-19704.2 카드가 누른 일을 다음 알림에 차례대로 한 번만 건넨다. 이어진 때가 아니면 받지 않고, 스무 개를 넘지 않는다")]
    public void OrdersReachThePage()
    {
        rig.Do("pair");
        rig.TurnOn();
        Assert.Empty(rig.Say(true).Orders);

        rig.Do("pair");
        rig.Do("unpair", Link);
        rig.Do("stop");
        rig.Do("stop");
        Assert.Equal(new[] { "pair", "unpair " + Link, "stop" }, Orders(rig.Say(true)));
        Assert.Empty(rig.Say(true).Orders);

        for (var i = 0; i < 40; i++) rig.Do("unpair", Link.Substring(0, 34) + i.ToString("00"));
        Assert.Equal(20, rig.Say(true).Orders.Count);

        // 브라우저가 바뀌면 못 건넨 일은 버린다(옛 일을 나중에 하지 않는다)
        rig.Do("pair");
        rig.Browser.HasEnded = true;
        rig.Run(10);
        Assert.Empty(rig.Say(true).Orders);
    }

    [Fact(DisplayName = "AC-19704.2 [취소]는 아직 못 건넨 연결하기를 지우고, 떠 있는 짝 숫자 창도 바로 닫게 한다")]
    public void CancelPair()
    {
        rig.TurnOn();
        var seat = rig.Seat!;
        Assert.True(rig.Agent.MayPair(seat));
        rig.Do("pair");
        rig.Do("cancelPair");
        Assert.False(rig.Agent.MayPair(seat));
        Assert.Equal(new[] { "cancelPair" }, Orders(rig.Say(true)));
        Assert.True(rig.Agent.MayPair(seat));

        // 끄는 중이거나 옛 브라우저면 짝을 짓지 않는다
        rig.Do("close");
        Assert.False(rig.Agent.MayPair(seat));
        Assert.False(rig.Agent.MayPair(new object()));
    }

    [Fact(DisplayName = "AC-19704.2 카드의 [멈추기]는 쪽이 받을 때까지 도우미가 바로 본다: 넣는 동안 쪽은 다음 소식을 못 보낸다. 받은 뒤에는 쪽이 멈춘다")]
    public void StopReachesTheRunningInput()
    {
        rig.TurnOn();
        var seat = rig.Seat!;
        Assert.False(rig.Agent.MustStop(seat));
        rig.Do("stop");
        Assert.True(rig.Agent.MustStop(seat));
        Assert.False(rig.Agent.MustStop(new object()));
        Assert.Equal(new[] { "stop" }, Orders(rig.Say(true)));
        Assert.False(rig.Agent.MustStop(seat));
    }

    [Fact(DisplayName = "AC-19704.2 [멈추기]를 누르고 이어서 끄거나, 넣는 중에 끄거나, 병원이 바뀌어도 도는 묶음은 멈춘다. 브라우저가 저절로 죽은 것만으로는 멈추지 않는다")]
    public void StopSurvivesClosing()
    {
        rig.TurnOn();
        var seat = rig.Seat!;
        rig.Working = true;
        rig.Do("stop");
        rig.Do("close");
        Assert.True(rig.Agent.MustStop(seat));
        rig.Browser.HasEnded = true;
        rig.Run(3);
        Assert.Null(rig.Seat);
        Assert.True(rig.Agent.MustStop(seat));

        using var off = new Rig();
        off.TurnOn();
        var offSeat = off.Seat!;
        off.Working = true;
        off.Do("close");
        Assert.True(off.Agent.MustStop(offSeat));

        using var moved = new Rig();
        moved.TurnOn();
        moved.Run(6);
        var movedSeat = moved.Seat!;
        moved.Working = true;
        moved.Hospital = "나";
        moved.Run(6);
        Assert.True(moved.Agent.MustStop(movedSeat));

        using var died = new Rig();
        died.TurnOn();
        var diedSeat = died.Seat!;
        died.Working = true;
        died.Browser.HasEnded = true;
        died.Run(3);
        Assert.False(died.Agent.MustStop(diedSeat));
    }

    [Fact(DisplayName = "AC-19702.8 이 PC에 등록한 병원이 바뀌면 전용 브라우저를 닫고 다시 켠다. 잠깐 못 읽은 것은 바뀐 것이 아니다")]
    public void HospitalChangeReopens()
    {
        rig.TurnOn();
        rig.KeepSaying();
        rig.Run(30);
        var before = rig.Browsers.Count;
        rig.Hospital = null;
        rig.Run(20);
        rig.Hospital = "가";
        rig.Run(20);
        Assert.Equal(before, rig.Browsers.Count);

        // 넣는 중이어도 기다리지 않는다: 다른 병원의 자료가 이어진 폰으로 가지 않게
        rig.EachSecond = null;
        rig.Working = true;
        rig.Hospital = "나";
        rig.Run(6);
        Assert.Equal(new[] { "close" }, Orders(rig.Say(true)));
        rig.Browser.HasEnded = true;
        rig.Working = false;
        rig.Run(3);
        rig.KeepSaying();
        Assert.Equal(before + 1, rig.Browsers.Count);
        Assert.False(rig.Browser.Window);
        Assert.True(rig.Do("state").On);
        rig.Run(30);
        Assert.Equal(before + 1, rig.Browsers.Count);
    }

    [Fact(DisplayName = "AC-19701.5 AC-19703.5 껐는데 켬 표시를 아직 못 지웠으면 새 판으로 바꾸지 않는다: 새 도우미가 끈 것을 되살리지 않게. 끝내 안 되면 3시간 뒤에는 바꾼다")]
    public void UnsavedTurnOffHoldsTheUpdate()
    {
        rig.TurnOn();
        rig.SaveFails = true;
        rig.Do("close");
        rig.Browser.HasEnded = true;
        rig.Run(5);
        Assert.Equal("off", rig.Phase);
        Assert.True(rig.Agent.IsBusy);
        Assert.False(rig.Agent.TryPause());
        rig.SaveFails = false;
        rig.Run(120);
        Assert.False(rig.Agent.IsBusy);
        Assert.Equal(PhoneHostSaved.Off, rig.State.Saved);
    }

    [Fact(DisplayName = "AC-19704.1 AC-19704.4 카드에는 마지막 알림과 지난 초를 준다. 로그인이 풀리면 멈춤이고 창은 [다시 로그인]을 누를 때만 뜬다")]
    public void ViewAndLostLogin()
    {
        rig.TurnOn();
        var say = Rig.Said(run: true);
        rig.Say(true, say);
        rig.Run(7);
        var view = rig.Do("state");
        Assert.Same(say, view.Say);
        Assert.Equal(7, view.Age);

        rig.KeepSaying(ok: false);
        rig.Run(600);
        view = rig.Do("state");
        Assert.True(view.On);
        Assert.Equal("lost", view.Phase);
        Assert.Empty(rig.Events);

        // 스스로 돌아오면 다시 이어진다
        rig.EachSecond = null;
        rig.Say(true);
        Assert.Equal("up", rig.Phase);

        rig.Say(false);
        rig.Do("login");
        Assert.Equal(new[] { "close" }, Orders(rig.Say(false)));
        rig.Browser.HasEnded = true;
        rig.Run(1);
        Assert.Equal("login", rig.Phase);
        rig.Say(true);
        rig.Browser.HasEnded = true;
        rig.Run(1);
        rig.Say(true);
        Assert.Equal("up", rig.Phase);
        Assert.Equal(new[] { "window", "save On chrome", "hidden" }, rig.Events);
    }

    [Fact(DisplayName = "AC-19704.3 지금 브라우저가 아닌 자리의 알림은 카드에 가지 않고, 닫히라고만 답한다")]
    public void OldSeatIsIgnored()
    {
        rig.TurnOn();
        rig.Do("pair");
        var reply = rig.Agent.Say(new object(), false, Rig.Said(run: true));
        Assert.False(reply.Window);
        Assert.Equal(new[] { "close" }, Orders(reply));
        Assert.Equal("up", rig.Phase);
        Assert.False(rig.Do("state").Say!.IsBusy);
        Assert.Equal(new[] { "pair" }, Orders(rig.Say(true)));
    }
}

/// <summary>
/// 전용 브라우저의 인자 · 자리 · 끄기(AC-19701.2 · .5, AC-19703.5 · .7). 진짜 크롬은 켜지 않는다: 인자는 글로, 끄기는 cmd · ping으로, 지우기는 임시 폴더로 본다.
/// </summary>
[Collection("erp-handles")]
public sealed class PhoneHostBrowserTests : IDisposable
{
    private readonly string root = Path.Combine(Path.GetTempPath(), "phone-host-" + Guid.NewGuid().ToString("N"));

    public PhoneHostBrowserTests() => Directory.CreateDirectory(root);

    public void Dispose()
    {
        foreach (var link in Directory.GetDirectories(root, "*", SearchOption.TopDirectoryOnly).Where(IsLink)) Directory.Delete(link);
        Directory.Delete(root, true);
    }

    private static bool IsLink(string path) => (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0;

    private static string System32(string name) => Path.Combine(Environment.SystemDirectory, name);

    /// <summary>폴더를 다시 가리키는 자리(junction)를 만든다. 관리자 권한이 없어도 된다.</summary>
    private static void Junction(string link, string target)
    {
        var info = new ProcessStartInfo(System32("cmd.exe"), "/d /c mklink /J \"" + link + "\" \"" + target + "\"") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true };
        using var made = Process.Start(info)!;
        made.StandardOutput.ReadToEnd();
        Assert.True(made.WaitForExit(60_000));
        Assert.True(IsLink(link));
    }

    [Fact(DisplayName = "AC-19701.2 AC-19701.3 여는 주소는 명령 표 origin + /phone-host 하나뿐이고 자리는 data\\phone-browser다. 창은 --app, 화면 없는 쪽은 --headless=new이며 원격 조종 · 보안 끄기 인자가 없다")]
    public void Arguments()
    {
        var table = CommandTable.LoadEmbedded();
        var profile = PhoneHostBrowser.ProfileFolder(@"C:\data dir", BrowserFinder.Chrome);
        Assert.Equal(@"C:\data dir\phone-browser\chrome", profile);
        Assert.Equal(@"C:\data dir\phone-browser\edge", PhoneHostBrowser.ProfileFolder(@"C:\data dir", BrowserFinder.Edge));
        Assert.ThrowsAny<ArgumentException>(() => PhoneHostBrowser.ProfileFolder(@"C:\data dir", "other"));
        Assert.ThrowsAny<ArgumentException>(() => PhoneHostBrowser.ProfileFolder("data", BrowserFinder.Chrome));

        var hidden = PhoneHostBrowser.Arguments(table, profile, window: false);
        Assert.StartsWith("\"--user-data-dir=" + profile + "\" --headless=new ", hidden);
        Assert.EndsWith(" " + table.Origin + "/phone-host", hidden);
        var window = PhoneHostBrowser.Arguments(table, profile, window: true);
        Assert.StartsWith("\"--user-data-dir=" + profile + "\" ", window);
        Assert.Contains(" --app=" + table.Origin + "/phone-host", window);
        Assert.Contains(" --window-size=520,640", window);
        Assert.DoesNotContain("headless", window);
        foreach (var arguments in new[] { hidden, window })
        {
            Assert.Contains(" --disable-features=LocalNetworkAccessChecks ", arguments);
            foreach (var never in new[] { "--no-sandbox", "--disable-web-security", "--remote-debugging", "--enable-automation", "--allow-running-insecure-content", "--ignore-certificate", "?" })
            {
                Assert.DoesNotContain(never, arguments);
            }
        }
    }

    [Fact(DisplayName = "AC-19703.8 브라우저가 없거나 켜지지 않으면 null이다. 한 번 켠 브라우저를 정했으면 다른 것은 켜 보지 않고, 자리가 다시 가리키는 폴더면 켜지 않는다")]
    public void NoBrowser()
    {
        var table = CommandTable.LoadEmbedded();
        Assert.Null(PhoneHostBrowser.Start(Array.Empty<BrowserChoice>(), null, root, table, window: true));
        var missing = new BrowserChoice(BrowserFinder.Chrome, @"C:\없는 폴더\chrome.exe");
        var works = new BrowserChoice(BrowserFinder.Edge, System32("whoami.exe"));
        Assert.Null(PhoneHostBrowser.Start(new[] { missing }, null, root, table, window: true));
        Assert.Null(PhoneHostBrowser.Start(new[] { missing, works }, BrowserFinder.Chrome, root, table, window: true));
        using (var started = PhoneHostBrowser.Start(new[] { missing, works }, null, root, table, window: true))
        {
            Assert.Equal(BrowserFinder.Edge, started!.Kind);
            Assert.True(Wait.For(() => started.HasEnded, 90_000));
        }

        var other = Path.Combine(root, "other");
        var data = Path.Combine(root, "data");
        Directory.CreateDirectory(other);
        Directory.CreateDirectory(data);
        Junction(Path.Combine(data, PhoneHostBrowser.Folder), other);
        try
        {
            Assert.Null(PhoneHostBrowser.Start(new[] { works }, null, data, table, window: true));
            Assert.Empty(Directory.GetFileSystemEntries(other));
        }
        finally
        {
            Directory.Delete(Path.Combine(data, PhoneHostBrowser.Folder));
        }
    }

    [Fact(DisplayName = "AC-19701.5 자리 지우기는 data 아래 phone-browser 하나만 지운다: 읽기 전용 파일 · 깊은 폴더까지 지우고 옆의 조용한 자리 · 저장 파일은 그대로다")]
    public void ClearsOnlyItsFolder()
    {
        Assert.False(PhoneHostBrowser.HasFolder(root));
        Assert.Equal(FolderClear.Done, PhoneHostBrowser.ClearFolder(root));

        var deep = Path.Combine(root, "phone-browser", "chrome", "Default", new string('a', 30), new string('b', 30));
        Directory.CreateDirectory(deep);
        File.WriteAllText(Path.Combine(deep, "Cookies"), "x");
        File.SetAttributes(Path.Combine(deep, "Cookies"), FileAttributes.ReadOnly);
        Directory.CreateDirectory(Path.Combine(root, "quiet-browser", "chrome"));
        File.WriteAllText(Path.Combine(root, "contact.dat"), "x");
        Assert.True(PhoneHostBrowser.HasFolder(root));

        Assert.Equal(FolderClear.Done, PhoneHostBrowser.ClearFolder(root));
        Assert.False(PhoneHostBrowser.HasFolder(root));
        Assert.Equal(new[] { "contact.dat", "quiet-browser" }, Directory.GetFileSystemEntries(root).Select(Path.GetFileName).OrderBy(name => name, StringComparer.Ordinal));
        Assert.True(Directory.Exists(Path.Combine(root, "quiet-browser", "chrome")));
        Assert.ThrowsAny<ArgumentException>(() => PhoneHostBrowser.ClearFolder("data"));
    }

    [Fact(DisplayName = "AC-19701.5 phone-browser가 다른 곳을 다시 가리키면(junction) 지우지 않는다. 안쪽에 그런 자리가 있으면 그 자리만 떼고 가리킨 곳의 파일은 남긴다")]
    public void NeverFollowsJunctions()
    {
        var precious = Path.Combine(root, "precious");
        Directory.CreateDirectory(precious);
        var kept = Path.Combine(precious, "keep.txt");
        File.WriteAllText(kept, "소중한 것");
        var data = Path.Combine(root, "data");
        Directory.CreateDirectory(data);
        var top = Path.Combine(data, "phone-browser");

        Junction(top, precious);
        Assert.Equal(FolderClear.Refused, PhoneHostBrowser.ClearFolder(data));
        Assert.True(File.Exists(kept));
        Assert.True(IsLink(top));
        Directory.Delete(top);

        Directory.CreateDirectory(Path.Combine(top, "chrome"));
        File.WriteAllText(Path.Combine(top, "chrome", "x"), "x");
        Junction(Path.Combine(top, "chrome", "inner"), precious);
        Assert.Equal(FolderClear.Done, PhoneHostBrowser.ClearFolder(data));
        Assert.False(Directory.Exists(top));
        Assert.Equal("소중한 것", File.ReadAllText(kept));
    }

    [Fact(DisplayName = "AC-19701.5 쓰이는 파일이 있으면 실패로 답하고(던지지 않음), 놓은 뒤 다시 하면 지워진다")]
    public void BusyFileFails()
    {
        var folder = Path.Combine(root, "phone-browser", "chrome");
        Directory.CreateDirectory(folder);
        using (new FileStream(Path.Combine(folder, "LOCK"), FileMode.Create, FileAccess.Write, FileShare.None))
        {
            Assert.Equal(FolderClear.Failed, PhoneHostBrowser.ClearFolder(root));
        }
        Assert.Equal(FolderClear.Done, PhoneHostBrowser.ClearFolder(root));
    }

    [Fact(DisplayName = "AC-19703.5 AC-19703.7 끄면 딸린 것까지 모두 끝나고, 다 끝나야 끝난 것으로 본다. 닫기 부탁은 우리가 켠 것의 창에만 간다")]
    public void KillEndsTheWholeTree()
    {
        var before = Process.GetProcessesByName("PING").Select(p => p.Id).ToArray();
        using var job = JobProcess.Start(System32("cmd.exe"), "/d /c ping -n 300 127.0.0.1 >nul")!;
        var children = Array.Empty<int>();
        Assert.True(Wait.For(() => (children = Process.GetProcessesByName("PING").Select(p => p.Id).Except(before).Where(job.Contains).ToArray()).Length > 0, 90_000));

        using var browser = new PhoneHostProcess(job, BrowserFinder.Chrome);
        Assert.False(browser.HasEnded);
        // 창이 없는 프로그램: 부탁해도 아무 일이 없다
        browser.AskToClose();
        Assert.False(browser.TryRaise());
        Assert.False(browser.HasEnded);
        browser.Kill();
        Assert.True(Wait.For(() => browser.HasEnded, 30_000));
        Assert.True(Wait.For(() => !Process.GetProcessesByName("PING").Select(p => p.Id).Intersect(children).Any(), 30_000));
    }
}
