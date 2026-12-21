using System;
using System.Diagnostics;
using System.Text.Json;
using System.Threading;
using Precheck.Core.Protocol;

namespace Precheck.Core.Erp;

/// <summary>
/// ERP 창에 끼우는 값. 도우미는 늘 처음 값을 쓴다(여는 주소는 ERP 마감일지 하나). 바꿔 끼우는 것은 시험과 scripts/erp-window-try.ps1(가짜 ERP 화면)뿐이고,
/// 도우미 명령 · 실행 인자에는 이리로 오는 길이 없다.
/// </summary>
public sealed class ErpWindowParts
{
    public string Url { get; set; } = FillScript.ClosingUrl;

    /// <summary>쪽지 → 화면에 넣을 글.</summary>
    public Func<string, string> Script { get; set; } = FillScript.Build;

    /// <summary>쪽지 · 옵션 → 화면에 넣을 글(ERP 자동 마감, Open(job, options)).</summary>
    public Func<string, FillOptions, string> AutoScript { get; set; } = FillScript.Build;

    /// <summary>시계.</summary>
    public Func<DateTimeOffset> Now { get; set; } = () => DateTimeOffset.UtcNow;

    /// <summary>부르기 하나의 한도.</summary>
    public TimeSpan CallTimeout { get; set; } = TimeSpan.FromSeconds(5);

    /// <summary>화면 여는 답을 기다리는 한도. 넘어도 창은 열린 것이다(ERP가 느리거나 '나가시겠어요' 안내가 떠 있다).</summary>
    public TimeSpan NavigateTimeout { get; set; } = TimeSpan.FromSeconds(5);

    /// <summary>막 켠 브라우저에 첫 탭이 생기기를 기다리는 한도.</summary>
    public TimeSpan FirstTabWait { get; set; } = TimeSpan.FromSeconds(3);
}

/// <summary>
/// 우리가 켠 ERP 창 하나(spec erp-tab AC-11416.4~.6, design.md 6-2).
/// 열기: 첫 탭 붙기 → 신호 통로 → 프로그램 넣기(둘 다 화면과 떨어진 자리) → 마감일지 열기 → 앞으로. 이미 붙어 있으면 새 프로그램을 넣고 앞 것을 뺀 뒤 다시 연다.
/// 바쁨: 신호 running이면 채우는 중 → 새 쪽지를 받지 않고(E-ERP-BUSY) 낡아도 빼지 않는다. idle이면 풀린다. 신호가 없어도 화면이 새로 열리거나 떠나면
/// (Runtime.executionContextsCleared), 그 자리가 없어지거나 화면이 죽으면, 탭이 닫히거나 떨어지면(Target.detachedFromTarget) 곧바로 풀린다.
/// 쪽지: 여기에는 두지 않는다(브라우저에 넣은 프로그램의 번호만 든다). drop이거나, 마지막으로 바쁨이 풀린 때(없으면 넣은 때)부터 30분이 지나면 프로그램을 뺀다 →
/// 그 뒤 연 화면에는 나오지 않는다.
/// </summary>
public sealed class ErpWindow : IDisposable
{
    /// <summary>채우기가 돌지 않은 채 쪽지를 두는 시간.</summary>
    public static readonly TimeSpan KeepJob = TimeSpan.FromMinutes(30);

    private const string FirstTabUrl = "about:blank";
    private static readonly TimeSpan FirstTabPoll = TimeSpan.FromMilliseconds(100);

    private readonly CdpClient browser;
    private readonly ErpWindowParts parts;

    /// <summary>브라우저를 부르는 차례(열기 · 낡은 쪽지 빼기)는 한 번에 하나.</summary>
    private readonly object work = new object();

    /// <summary>아래 값들. 알림 스레드와 같이 본다. 이 잠금을 쥔 채 브라우저를 부르지 않는다.</summary>
    private readonly object state = new object();
    private string? session;
    private string? script;
    private bool attached;
    private bool busy;
    private int? busyContext;
    private DateTimeOffset idleSince;

    /// <summary>새 쪽지를 넣었고 아직 새 화면이 열리지 않았다: 지금 화면(앞 쪽지)이 보내는 drop은 새 쪽지를 지우지 않는다.</summary>
    private bool switching;

    public ErpWindow(CdpClient browser, ErpWindowParts? parts = null)
    {
        this.browser = browser ?? throw new ArgumentNullException(nameof(browser));
        this.parts = parts ?? new ErpWindowParts();
        browser.Received += OnEvent;
    }

    /// <summary>erp-fill auto가 report:를 보냈다(그때 넣은 프로그램은 지운 뒤). 브라우저 읽기 스레드가 아닌 곳에서 부른다.</summary>
    public event Action<ErpReport>? Reported;

    /// <summary>채우고 저장하는 중인가.</summary>
    public bool IsBusy
    {
        get
        {
            lock (state) return busy && !browser.IsClosed;
        }
    }

    /// <summary>새 화면을 열면 쪽지가 나오나.</summary>
    public bool HasJob
    {
        get
        {
            lock (state) return script != null && !browser.IsClosed;
        }
    }

    /// <summary>쪽지를 넣고 마감일지를 연다. 열었으면 null, 아니면 오류 번호(E-ERP-BUSY · E-ERP-OPEN).</summary>
    public string? Open(string jobJson) => Open(jobJson, null);

    /// <summary>쪽지 · 옵션으로 글을 만들어 넣고 마감일지를 연다. auto면 앞으로 가져오지 않는다(spec erp-auto AC-17013.1 · 17013.6).</summary>
    public string? Open(string jobJson, FillOptions? options)
    {
        if (jobJson == null) throw new ArgumentNullException(nameof(jobJson));
        lock (work)
        {
            if (IsBusy) return ErpErrors.Busy;
            string? tab = null;
            string? added = null;
            try
            {
                tab = Tab();
                added = Add(tab, options == null ? parts.Script(jobJson) : parts.AutoScript(jobJson, options));
                string? old;
                lock (state)
                {
                    // 탭이 그새 닫혔다
                    if (session != tab) return ErpErrors.Open;
                    if (!busy)
                    {
                        old = script;
                        script = added;
                        idleSince = parts.Now();
                        switching = true;
                    }
                    else
                    {
                        old = added;
                    }
                }
                if (old != null) Remove(tab, old);
                // 넣는 사이에 사람이 [덮어쓰고 저장 시작]을 눌렀다: 넣던 것만 빼고 그대로 둔다
                if (old == added) return ErpErrors.Busy;
                Navigate(tab);
                if (options?.Auto != true) Call("Page.bringToFront", null, tab);
                return null;
            }
            catch (CdpException)
            {
                // 반쯤 넣은 것을 남기지 않는다. 앞 쪽지도 함께 잊는다(웹이 다시 누르면 새로 넣는다)
                if (tab != null && added != null) Abandon(tab, added);
                return ErpErrors.Open;
            }
        }
    }

    /// <summary>
    /// 때때로(몇 초마다) 부른다: 낡은 쪽지를 빼고, 우리 탭이 닫힌 뒤 창에 화면이 하나도 없으면(엣지는 창을 닫아도 뒤에 남을 수 있다) 관을 놓아 브라우저를 끝낸다.
    /// 여는 중이면 기다리지 않고 지나간다.
    /// </summary>
    public void Tick()
    {
        if (!Monitor.TryEnter(work)) return;
        try
        {
            if (browser.IsClosed) return;
            string? tab;
            string? stale = null;
            bool gone;
            lock (state)
            {
                tab = session;
                gone = attached && session == null;
                if (script != null && !busy && parts.Now() - idleSince >= KeepJob)
                {
                    stale = script;
                    script = null;
                }
            }
            if (stale != null && tab != null) Remove(tab, stale);
            if (gone && PageTarget(anyUrl: true) == null) browser.Dispose();
        }
        catch (CdpException)
        {
            // 브라우저가 답하지 않는다: 다음 차례에 다시 본다. 관이 끊겼으면 창 맡은 쪽이 끝낸다
        }
        finally
        {
            Monitor.Exit(work);
        }
    }

    public void Dispose()
    {
        browser.Received -= OnEvent;
        browser.Dispose();
    }

    // ---- 브라우저 부르기(work 안에서) ---------------------------------------------------------------

    /// <summary>붙어 있는 우리 탭. 없으면 처음에는 첫 탭에, 그 탭이 닫힌 뒤에는 새 탭에 붙어 신호 통로를 단다.</summary>
    private string Tab()
    {
        bool first;
        lock (state)
        {
            if (session != null) return session;
            first = !attached;
        }
        var target = (first ? FirstTab() : null)
            ?? Text(Call("Target.createTarget", w => w.WriteString("url", FirstTabUrl), null), "targetId");
        var tab = Text(Call("Target.attachToTarget", w =>
        {
            w.WriteString("targetId", target);
            w.WriteBoolean("flatten", true);
        }, null), "sessionId");
        lock (state)
        {
            session = tab;
            script = null;
            switching = false;
            Release();
        }
        try
        {
            Call("Page.enable", null, tab);
            Call("Runtime.enable", null, tab);
            Call("Runtime.addBinding", w =>
            {
                w.WriteString("name", FillScript.BindingName);
                w.WriteString("executionContextName", FillScript.WorldName);
            }, tab);
        }
        catch (CdpException)
        {
            lock (state)
            {
                if (session == tab) session = null;
            }
            throw;
        }
        lock (state) attached = true;
        return tab;
    }

    /// <summary>우리가 켤 때 연 빈 탭. 브라우저가 막 켜져 아직 없으면 잠깐 기다린다.</summary>
    private string? FirstTab()
    {
        var watch = Stopwatch.StartNew();
        while (true)
        {
            var found = PageTarget(anyUrl: false);
            if (found != null || watch.Elapsed >= parts.FirstTabWait) return found;
            Thread.Sleep(FirstTabPoll);
        }
    }

    private string? PageTarget(bool anyUrl)
    {
        var result = Call("Target.getTargets", null, null);
        if (!result.TryGetProperty("targetInfos", out var targets) || targets.ValueKind != JsonValueKind.Array) return null;
        foreach (var target in targets.EnumerateArray())
        {
            if (Text(target, "type") == "page" && (anyUrl || Text(target, "url") == FirstTabUrl)) return Text(target, "targetId");
        }
        return null;
    }

    private string Add(string tab, string source) =>
        Text(Call("Page.addScriptToEvaluateOnNewDocument", w =>
        {
            w.WriteString("source", source);
            w.WriteString("worldName", FillScript.WorldName);
        }, tab), "identifier");

    private void Remove(string tab, string identifier) =>
        Call("Page.removeScriptToEvaluateOnNewDocument", w => w.WriteString("identifier", identifier), tab);

    private void Abandon(string tab, string added)
    {
        lock (state)
        {
            if (script == added) script = null;
        }
        try
        {
            Remove(tab, added);
        }
        catch (CdpException)
        {
            // 이미 없거나 창이 닫혔다
        }
    }

    private void Navigate(string tab)
    {
        try
        {
            browser.Call("Page.navigate", w => w.WriteString("url", parts.Url), tab, parts.NavigateTimeout);
        }
        catch (CdpException e) when (e.Failure == CdpFailure.Timeout)
        {
            // 아직 여는 중이다. 창은 떠 있고 열리면 프로그램이 돈다
        }
    }

    private JsonElement Call(string method, Action<Utf8JsonWriter>? args, string? tab) => browser.Call(method, args, tab, parts.CallTimeout);

    /// <summary>답의 글자 칸. 없으면 거절로 본다(약속과 다른 브라우저).</summary>
    private static string Text(JsonElement value, string name) =>
        value.ValueKind == JsonValueKind.Object && value.TryGetProperty(name, out var field) && Envelope.TryGetString(field, out var text)
            ? text : throw new CdpException(CdpFailure.Refused);

    // ---- 알림(브라우저 읽기 스레드에서) ---------------------------------------------------------------

    private void OnEvent(CdpEvent e)
    {
        if (e.Method == "Target.detachedFromTarget")
        {
            var lost = Field(e.Params, "sessionId");
            lock (state)
            {
                if (session == null || lost != session) return;
                session = null;
                script = null;
                switching = false;
                Release();
            }
            return;
        }

        string? dropped = null;
        ErpReport? report = null;
        lock (state)
        {
            if (session == null || e.SessionId != session) return;
            switch (e.Method)
            {
                case "Runtime.executionContextsCleared":
                    switching = false;
                    Release();
                    break;
                case "Inspector.targetCrashed":
                    Release();
                    break;
                case "Runtime.executionContextDestroyed":
                    if (busyContext != null && Number(e.Params, "executionContextId") == busyContext) Release();
                    break;
                case "Runtime.bindingCalled":
                    if (Field(e.Params, "name") != FillScript.BindingName) return;
                    var payload = Field(e.Params, "payload");
                    if (payload != null && payload.StartsWith(ErpReport.Prefix, StringComparison.Ordinal))
                    {
                        // auto 쪽지의 끝: 알리고 프로그램을 곧바로 지운다. 새 쪽지로 바꾸는 사이에 온 앞 화면의 것은 버린다
                        report = ErpReport.Parse(payload.Substring(ErpReport.Prefix.Length));
                        if (report == null || switching) return;
                        Release();
                        dropped = script;
                        script = null;
                        break;
                    }
                    switch (payload)
                    {
                        case "running":
                            busy = true;
                            busyContext = Number(e.Params, "executionContextId");
                            break;
                        case "idle":
                            Release();
                            break;
                        case "drop":
                            Release();
                            if (switching) return;
                            dropped = script;
                            script = null;
                            break;
                    }
                    break;
            }
        }
        // 여기(읽기 스레드)서 부르면 답을 읽을 사람이 없다
        var tab = e.SessionId!;
        if (report != null)
        {
            var gone = dropped;
            var done = report;
            ThreadPool.QueueUserWorkItem(_ =>
            {
                if (gone != null) Abandon(tab, gone);
                Reported?.Invoke(done);
            });
            return;
        }
        if (dropped == null) return;
        ThreadPool.QueueUserWorkItem(_ => Abandon(tab, dropped));
    }

    /// <summary>바쁨을 푼다. 풀린 때부터 30분을 센다(이미 풀려 있으면 시계를 되감지 않는다).</summary>
    private void Release()
    {
        if (!busy) return;
        busy = false;
        busyContext = null;
        idleSince = parts.Now();
    }

    private static string? Field(JsonElement value, string name) =>
        value.ValueKind == JsonValueKind.Object && value.TryGetProperty(name, out var field) && Envelope.TryGetString(field, out var text) ? text : null;

    private static int? Number(JsonElement value, string name) =>
        value.ValueKind == JsonValueKind.Object && value.TryGetProperty(name, out var field) && field.ValueKind == JsonValueKind.Number
            && field.TryGetInt32(out var number) ? number : (int?)null;
}
