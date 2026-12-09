using System;
using System.Collections.Generic;
using Precheck.Core.Input;
using Precheck.Windows;
using Xunit;

namespace Precheck.Windows.Tests.Serve;

/// <summary>
/// 창구 모드 bit.input의 크롬 창 내리기·올리기(helper-direct design.md 4.2, AC-10803.2). 명령이 올 때(작업 잠금을 잡기 직전) 맨 앞 창을
/// 보고, 크롬이면 첫 진행 직전에 내리고 입력이 끝나면(진행 창을 닫을 때: 성공·실패·끊김) 올린다. 크롬이 아니면 아무 창도 건드리지 않는다.
/// 진짜 창은 건드리지 않는다: 맨 앞 창·프로세스 이름·내리기·올리기를 가짜로 끼운다.
/// </summary>
public class BrowserWindowTests
{
    private static readonly IntPtr Chrome = new IntPtr(100);
    private static readonly IntPtr Notepad = new IntPtr(200);
    private static readonly IntPtr Helper = new IntPtr(300);

    private sealed class Desk
    {
        public IntPtr Front = Chrome;
        public readonly List<string> Calls = new List<string>();
        public readonly Dictionary<IntPtr, string> Names = new Dictionary<IntPtr, string>
        {
            [Chrome] = "chrome",
            [Notepad] = "notepad",
            [Helper] = "PrecheckHelper",
        };
        public bool ThrowOnName;
        public bool ThrowOnShow;

        public BrowserWindow Make() => new BrowserWindow(
            () => Front,
            handle =>
            {
                if (ThrowOnName) throw new InvalidOperationException("가짜");
                return Names.TryGetValue(handle, out var name) ? name : null;
            },
            handle =>
            {
                if (ThrowOnShow) throw new InvalidOperationException("가짜");
                Calls.Add("min:" + handle);
            },
            handle =>
            {
                if (ThrowOnShow) throw new InvalidOperationException("가짜");
                Calls.Add("restore:" + handle);
            });
    }

    private sealed class FakeLock : IDisposable
    {
        public void Dispose() { }
    }

    private sealed class FakeProgress : IProgressWindow
    {
        private readonly List<string> calls;

        public FakeProgress(List<string> calls) { this.calls = calls; }

        public bool StopPressed => false;
        public void Update(int done, int total) => calls.Add("update:" + done + "/" + total);
        public void Dispose() => calls.Add("close");
    }

    /// <summary>Core InputCommands가 부르는 차례대로: 잠금(명령이 올 때) → [확인] 뒤 첫 진행에 창 열기 → 진행 → 끝에 창 닫기.</summary>
    private static void RunInput(Desk desk, BrowserWindow browser, bool progress = true, Action? beforeProgress = null)
    {
        var tryLock = browser.CaptureBefore(() =>
        {
            desk.Calls.Add("lock");
            return new FakeLock();
        });
        var open = browser.LowerBefore(total =>
        {
            desk.Calls.Add("open:" + total);
            return new FakeProgress(desk.Calls);
        });

        using var held = tryLock();
        beforeProgress?.Invoke();
        if (!progress) return;
        using var window = open(2);
        window.Update(0, 2);
        window.Update(1, 2);
    }

    [Fact(DisplayName = "AC-10803.2 명령이 올 때 맨 앞이 크롬이면 첫 진행 직전에 그 창을 내리고 입력이 끝나면(진행 창을 닫을 때) 다시 올린다")]
    public void ChromeLoweredThenRestored()
    {
        var desk = new Desk();
        var browser = desk.Make();

        // 확인 창이 떠서 맨 앞이 도우미 창으로 바뀌어도, 명령이 온 때의 크롬 창을 내린다
        RunInput(desk, browser, beforeProgress: () => desk.Front = Helper);

        Assert.Equal(new[] { "lock", "min:100", "open:2", "update:0/2", "update:1/2", "close", "restore:100" }, desk.Calls);
    }

    [Fact(DisplayName = "AC-10803.2 맨 앞 창이 크롬이 아니면 아무 창도 내리거나 올리지 않는다")]
    public void NotChromeUntouched()
    {
        var desk = new Desk { Front = Notepad };
        RunInput(desk, desk.Make());
        Assert.Equal(new[] { "lock", "open:2", "update:0/2", "update:1/2", "close" }, desk.Calls);
    }

    [Fact(DisplayName = "AC-10803.2 프로세스 이름은 대소문자를 가리지 않고 chrome만 크롬이다(크롬 비슷한 이름은 아님)")]
    public void ChromeNameOnly()
    {
        var upper = new Desk();
        upper.Names[Chrome] = "Chrome";
        RunInput(upper, upper.Make());
        Assert.Contains("min:100", upper.Calls);

        var edge = new Desk();
        edge.Names[Chrome] = "msedge";
        RunInput(edge, edge.Make());
        Assert.DoesNotContain(edge.Calls, call => call.StartsWith("min:", StringComparison.Ordinal));

        var lookalike = new Desk();
        lookalike.Names[Chrome] = "chrome_proxy";
        RunInput(lookalike, lookalike.Make());
        Assert.DoesNotContain(lookalike.Calls, call => call.StartsWith("min:", StringComparison.Ordinal));
    }

    [Fact(DisplayName = "AC-10803.2 진행 없이 끝나면(취소·바로 끝남·실패) 내리지도 올리지도 않는다")]
    public void NoProgressNoTouch()
    {
        var desk = new Desk();
        RunInput(desk, desk.Make(), progress: false);
        Assert.Equal(new[] { "lock" }, desk.Calls);
    }

    [Fact(DisplayName = "AC-10803.2 입력이 예외로 끝나도 진행 창을 닫으면 올린다(성공·실패 모두)")]
    public void RestoredOnFailure()
    {
        var failing = new Desk();
        var browser = failing.Make();
        var tryLock = browser.CaptureBefore(() => new FakeLock());
        var open = browser.LowerBefore(_ => new FakeProgress(failing.Calls));
        Action run = () =>
        {
            using var held = tryLock();
            using var window = open(1);
            throw new InvalidOperationException("가짜 실패");
        };
        Assert.Throws<InvalidOperationException>(run);
        Assert.Equal(new[] { "min:100", "close", "restore:100" }, failing.Calls);
    }

    [Fact(DisplayName = "AC-10803.2 진행 창을 열다 실패하면 내린 크롬을 바로 올린다")]
    public void RestoredWhenOpenFails()
    {
        var desk = new Desk();
        var browser = desk.Make();
        var tryLock = browser.CaptureBefore(() => new FakeLock());
        var open = browser.LowerBefore(_ => throw new InvalidOperationException("가짜"));
        using (tryLock())
        {
            Assert.Throws<InvalidOperationException>(() => open(1));
        }
        Assert.Equal(new[] { "min:100", "restore:100" }, desk.Calls);
    }

    [Fact(DisplayName = "AC-10803.2 진행 창을 두 번 닫아도 한 번만 올리고, 명령마다 맨 앞 창을 새로 본다")]
    public void OncePerCommand()
    {
        var desk = new Desk();
        var browser = desk.Make();
        var tryLock = browser.CaptureBefore(() => new FakeLock());
        var open = browser.LowerBefore(_ => new FakeProgress(desk.Calls));

        using (tryLock())
        {
            var window = open(1);
            window.Dispose();
            window.Dispose();
        }
        Assert.Equal(new[] { "min:100", "close", "restore:100", "close" }, desk.Calls);

        desk.Calls.Clear();
        desk.Front = Notepad;
        using (tryLock())
        {
            using var window = open(1);
        }
        Assert.Equal(new[] { "close" }, desk.Calls);
    }

    [Fact(DisplayName = "AC-10803.2 맨 앞 창이 없거나 이름을 못 읽거나 창 바꾸기가 던져도 입력을 막지 않는다")]
    public void FailuresIgnored()
    {
        var none = new Desk { Front = IntPtr.Zero };
        RunInput(none, none.Make());
        Assert.DoesNotContain(none.Calls, call => call.StartsWith("min:", StringComparison.Ordinal));

        var nameFails = new Desk { ThrowOnName = true };
        RunInput(nameFails, nameFails.Make());
        Assert.DoesNotContain(nameFails.Calls, call => call.StartsWith("min:", StringComparison.Ordinal));

        var showFails = new Desk { ThrowOnShow = true };
        RunInput(showFails, showFails.Make());
        Assert.Equal(new[] { "lock", "open:2", "update:0/2", "update:1/2", "close" }, showFails.Calls);
    }

    [Fact(DisplayName = "AC-10803.2 진짜 바탕화면 판(ForDesktop)을 만들 수 있다(창은 건드리지 않음)")]
    public void DesktopVersionExists()
    {
        Assert.NotNull(BrowserWindow.ForDesktop());
        Assert.Equal("chrome", BrowserWindow.ChromeProcess);
    }
}
