using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading;
using Precheck.Core.Erp;
using Xunit;

namespace Precheck.Core.Tests.Erp;

/// <summary>브라우저와 관으로 말하기(spec erp-tab AC-11416.3 · AC-11416.8, design.md 6-2 · 9절): 0 글자로 끊는 JSON, 부를 수 있는 이름 11개뿐.</summary>
public class CdpClientTests
{
    private static readonly TimeSpan Long = TimeSpan.FromSeconds(10);
    private static readonly TimeSpan Short = TimeSpan.FromMilliseconds(150);

    [Fact(DisplayName = "AC-11416.8 부를 수 있는 이름은 정해 둔 11개뿐이다(로그인 칸 · 쿠키 · 저장 자리 · 화면 글 · 네트워크를 읽는 부르기 없음)")]
    public void AllowedNames()
    {
        Assert.Equal(new[]
        {
            "Browser.getVersion", "Page.addScriptToEvaluateOnNewDocument", "Page.bringToFront", "Page.enable", "Page.navigate",
            "Page.removeScriptToEvaluateOnNewDocument", "Runtime.addBinding", "Runtime.enable", "Target.attachToTarget", "Target.createTarget",
            "Target.getTargets",
        }, CdpClient.Methods.OrderBy(m => m, StringComparer.Ordinal).ToArray());
    }

    [Theory(DisplayName = "AC-11416.8 목록에 없는 이름은 보내지 않고 던진다")]
    [InlineData("Runtime.evaluate")]
    [InlineData("Runtime.callFunctionOn")]
    [InlineData("Network.getAllCookies")]
    [InlineData("Network.getCookies")]
    [InlineData("Storage.getCookies")]
    [InlineData("DOMStorage.getDOMStorageItems")]
    [InlineData("DOM.getDocument")]
    [InlineData("DOM.getOuterHTML")]
    [InlineData("DOMSnapshot.captureSnapshot")]
    [InlineData("Page.captureScreenshot")]
    [InlineData("Page.getResourceContent")]
    [InlineData("Network.enable")]
    [InlineData("Fetch.enable")]
    [InlineData("Input.dispatchKeyEvent")]
    [InlineData("browser.getversion")]
    [InlineData("")]
    public void OthersRefused(string method)
    {
        using var browser = new FakeBrowser();
        using var cdp = new CdpClient(browser.ToBrowser, browser.FromBrowser);

        Assert.Throws<ArgumentException>(() => cdp.Call(method, null, null, Long));
        cdp.Call("Browser.getVersion", null, null, Long);
        Assert.Equal(new[] { "Browser.getVersion" }, browser.Methods);
    }

    [Fact(DisplayName = "AC-11416.3 부르기는 id · method · params · sessionId를 실은 JSON 하나이고 답의 result를 돌려준다. 알림이 끼어도 제 답을 찾는다")]
    public void CallAndReply()
    {
        using var browser = new FakeBrowser();
        using var cdp = new CdpClient(browser.ToBrowser, browser.FromBrowser);
        var events = new List<string>();
        cdp.Received += e =>
        {
            lock (events) events.Add(e.Method + "/" + e.SessionId + "/" + (e.Params.TryGetProperty("name", out var n) ? n.GetString() : ""));
        };
        browser.Before = sent =>
        {
            if (sent.Method == "Page.bringToFront") browser.Emit("Runtime.bindingCalled", "{\"name\":\"한글 이름\"}", "S9");
        };

        var version = cdp.Call("Browser.getVersion", null, null, Long);
        cdp.Call("Page.bringToFront", null, "S9", Long);
        cdp.Call("Target.createTarget", w => w.WriteString("url", "about:blank 가나\""), null, Long);

        Assert.Equal("Chrome/158", version.GetProperty("product").GetString());
        Assert.Equal(new[] { "Runtime.bindingCalled/S9/한글 이름" }, events);
        var calls = browser.Calls;
        Assert.Equal(new[] { 1, 2, 3 }, calls.Select(c => c.Id).ToArray());
        Assert.Equal(new[] { null, "S9", null }, calls.Select(c => c.Session).ToArray());
        Assert.Equal(JsonValueKind.Object, calls[0].Args.ValueKind);
        Assert.Equal("about:blank 가나\"", calls[2].Text("url"));
    }

    [Fact(DisplayName = "AC-11416.8 브라우저가 거절하면(error) 그 글은 싣지 않고 까닭 종류만 던진다")]
    public void Refused()
    {
        using var browser = new FakeBrowser();
        using var cdp = new CdpClient(browser.ToBrowser, browser.FromBrowser);
        browser.Override = sent => "{\"id\":" + sent.Id + ",\"error\":{\"code\":-32000,\"message\":\"비밀 글자\"}}";

        var refused = Assert.Throws<CdpException>(() => cdp.Call("Page.enable", null, "S1", Long));
        Assert.Equal(CdpFailure.Refused, refused.Failure);
        Assert.DoesNotContain("비밀", refused.ToString());
    }

    [Fact(DisplayName = "AC-11416.2 답이 없으면 정한 시간 뒤 시간 넘김으로 던지고, 늦게 온 답은 버리고 다음 부르기는 그대로 된다")]
    public void TimedOut()
    {
        using var browser = new FakeBrowser();
        using var cdp = new CdpClient(browser.ToBrowser, browser.FromBrowser);
        browser.Override = sent => sent.Method == "Page.enable" ? "" : null;

        var late = Assert.Throws<CdpException>(() => cdp.Call("Page.enable", null, "S1", Short));
        Assert.Equal(CdpFailure.Timeout, late.Failure);
        browser.Send("{\"id\":1,\"result\":{}}");
        Assert.Equal("Chrome/158", cdp.Call("Browser.getVersion", null, null, Long).GetProperty("product").GetString());
    }

    [Fact(DisplayName = "AC-11416.6 관이 끊기면 기다리던 부르기가 바로 끝나고 닫힘을 한 번 알린다. 그 뒤 부르기는 모두 끊김이다")]
    public void Closed()
    {
        using var browser = new FakeBrowser();
        using var cdp = new CdpClient(browser.ToBrowser, browser.FromBrowser);
        browser.Override = _ => "";
        Exception? failure = null;
        var waiting = new Thread(() => failure = Record.Exception(() => cdp.Call("Page.enable", null, "S1", TimeSpan.FromMinutes(1))));
        waiting.Start();
        Assert.True(Soon.Is(() => browser.Calls.Count == 1));
        Assert.False(cdp.IsClosed);

        browser.Exit();

        Assert.True(waiting.Join(10_000));
        Assert.Equal(CdpFailure.Closed, Assert.IsType<CdpException>(failure).Failure);
        Assert.True(cdp.Closed.WaitOne(10_000));
        Assert.True(cdp.IsClosed);
        Assert.Equal(CdpFailure.Closed, Assert.Throws<CdpException>(() => cdp.Call("Browser.getVersion", null, null, Long)).Failure);
    }

    [Fact(DisplayName = "AC-11416.6 놓으면(Dispose) 보내는 관을 닫는다 — 크롬은 관이 끊기면 스스로 닫힌다")]
    public void DisposeLetsGo()
    {
        using var browser = new FakeBrowser();
        var cdp = new CdpClient(browser.ToBrowser, browser.FromBrowser);
        cdp.Call("Browser.getVersion", null, null, Long);
        Assert.False(browser.LetGo);

        cdp.Dispose();
        cdp.Dispose();

        Assert.True(Soon.Is(() => browser.LetGo));
        Assert.True(cdp.Closed.WaitOne(10_000));
    }

    [Fact(DisplayName = "AC-11416.3 깨진 글 · 모르는 답 · 아주 긴 알림은 건너뛰고 계속 듣는다")]
    public void Garbage()
    {
        using var browser = new FakeBrowser();
        using var cdp = new CdpClient(browser.ToBrowser, browser.FromBrowser);
        browser.Send("깨진 글");
        browser.Send("[]");
        browser.Send("{\"id\":\"글자\"}");
        browser.Send("{\"id\":999,\"result\":{}}");
        browser.Send("{\"method\":5}");
        browser.Send("");
        browser.Send("{\"method\":\"Runtime.consoleAPICalled\",\"params\":{\"x\":\"" + new string('가', CdpClient.MaxMessage / 3 + 10) + "\"}}");

        Assert.Equal("Chrome/158", cdp.Call("Browser.getVersion", null, null, Long).GetProperty("product").GetString());
    }

    [Fact(DisplayName = "AC-11416.5 알림을 받는 쪽이 던져도 듣기는 이어진다")]
    public void HandlerThrows()
    {
        using var browser = new FakeBrowser();
        using var cdp = new CdpClient(browser.ToBrowser, browser.FromBrowser);
        cdp.Received += _ => throw new InvalidOperationException("x");
        browser.Emit("Runtime.bindingCalled", "{}", "S1");

        Assert.Equal("Chrome/158", cdp.Call("Browser.getVersion", null, null, Long).GetProperty("product").GetString());
        Assert.False(cdp.IsClosed);
    }
}
