using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Threading;

namespace Precheck.Core.Tests.Erp;

/// <summary>한 방향 관 하나(메모리). 쓰는 쪽을 닫으면 읽는 쪽은 남은 것을 다 읽은 뒤 끝(0)을 본다. 윈도 시험(Precheck.Windows.Tests)도 같이 쓴다.</summary>
internal sealed class MemoryPipe : Stream
{
    private readonly BlockingCollection<byte[]> chunks = new BlockingCollection<byte[]>();
    private byte[] current = new byte[0];
    private int at;

    public bool IsEnded => chunks.IsAddingCompleted;

    public override void Write(byte[] buffer, int offset, int count)
    {
        var copy = new byte[count];
        Buffer.BlockCopy(buffer, offset, copy, 0, count);
        try
        {
            chunks.Add(copy);
        }
        catch (InvalidOperationException)
        {
            throw new IOException("관이 끊겼다");
        }
    }

    public override int Read(byte[] buffer, int offset, int count)
    {
        while (at == current.Length)
        {
            if (!chunks.TryTake(out var next, Timeout.Infinite)) return 0;
            current = next;
            at = 0;
        }
        var size = Math.Min(count, current.Length - at);
        Buffer.BlockCopy(current, at, buffer, offset, size);
        at += size;
        return size;
    }

    public void End() => chunks.CompleteAdding();

    protected override void Dispose(bool disposing)
    {
        if (disposing) End();
        base.Dispose(disposing);
    }

    public override void Flush() { }
    public override bool CanRead => true;
    public override bool CanSeek => false;
    public override bool CanWrite => true;
    public override long Length => throw new NotSupportedException();
    public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
    public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
    public override void SetLength(long value) => throw new NotSupportedException();
}

/// <summary>도우미가 브라우저에 보낸 부르기 하나.</summary>
internal sealed class Sent
{
    public Sent(int id, string method, string? session, JsonElement args)
    {
        Id = id;
        Method = method;
        Session = session;
        Args = args;
    }

    public int Id { get; }
    public string Method { get; }
    public string? Session { get; }
    public JsonElement Args { get; }

    public string? Text(string name) => Args.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;
}

/// <summary>
/// 관으로 말하는 가짜 크롬(0 글자로 끊는 JSON). 탭 · 세션 · 넣은 프로그램을 들고 진짜처럼 답한다. 화면이 새로 열리면
/// Runtime.executionContextsCleared를 먼저 보내고 Page.navigate에 답한다(2026-12-12 크롬 158에서 본 차례).
/// </summary>
internal sealed class FakeBrowser : IDisposable
{
    private readonly object gate = new object();
    private readonly MemoryPipe fromHelper = new MemoryPipe();
    private readonly MemoryPipe toHelper = new MemoryPipe();
    private readonly Dictionary<string, string> scripts = new Dictionary<string, string>(StringComparer.Ordinal);
    private readonly Dictionary<string, string> sessions = new Dictionary<string, string>(StringComparer.Ordinal);
    private readonly List<(string Id, string Type, string Url)> targets = new List<(string Id, string Type, string Url)>();
    private readonly List<Sent> calls = new List<Sent>();
    private int lastId;
    private int context = 1;

    public FakeBrowser(bool firstTab = true)
    {
        targets.Add(("EXT", "background_page", "chrome-extension://abc/page.html"));
        if (firstTab) targets.Add(("TAB1", "page", "about:blank"));
        new Thread(Serve) { IsBackground = true, Name = "fake-browser" }.Start();
    }

    public Stream ToBrowser => fromHelper;

    public Stream FromBrowser => toHelper;

    /// <summary>도우미가 보내는 관을 놓았나(진짜 크롬은 그러면 스스로 닫힌다).</summary>
    public bool LetGo => fromHelper.IsEnded;

    /// <summary>답을 바꿔 끼운다: 돌려준 글이 result 대신 그대로 나간다. null이면 지금 길, ""이면 답하지 않음.</summary>
    public Func<Sent, string?>? Override { get; set; }

    /// <summary>부르기마다 답하기 전에 부른다(중간에 끼어드는 일을 만든다).</summary>
    public Action<Sent>? Before { get; set; }

    public IReadOnlyList<Sent> Calls
    {
        get
        {
            lock (gate) return calls.ToArray();
        }
    }

    public string[] Methods => Calls.Select(c => c.Method).ToArray();

    /// <summary>지금 들어 있는 프로그램(새 화면마다 도는 것).</summary>
    public string[] Scripts
    {
        get
        {
            lock (gate) return scripts.Values.ToArray();
        }
    }

    public string? Session
    {
        get
        {
            lock (gate) return sessions.Keys.LastOrDefault();
        }
    }

    public void Clear()
    {
        lock (gate) calls.Clear();
    }

    public void Emit(string method, string json, string? session)
    {
        var text = "{\"method\":\"" + method + "\",\"params\":" + json + (session == null ? "" : ",\"sessionId\":\"" + session + "\"") + "}";
        Send(text);
    }

    /// <summary>채우기 프로그램이 신호 통로로 낱말을 보냈다.</summary>
    public void Say(string word, string name = "sskErpFill", string? session = null) =>
        Emit("Runtime.bindingCalled", "{\"name\":\"" + name + "\",\"payload\":\"" + word + "\",\"executionContextId\":" + context + "}", session ?? Session);

    /// <summary>화면이 새로 열리거나 떠났다.</summary>
    public void Reload()
    {
        context++;
        Emit("Runtime.executionContextsCleared", "{}", Session);
    }

    /// <summary>우리 탭을 닫았다. last면 창에 다른 탭이 없다.</summary>
    public void CloseTab(bool last = false)
    {
        string session;
        lock (gate)
        {
            session = sessions.Keys.Last();
            targets.RemoveAll(t => t.Id == sessions[session]);
            if (!last) targets.Add(("OTHER", "page", "https://example.test/"));
            sessions.Remove(session);
            scripts.Clear();
        }
        Emit("Target.detachedFromTarget", "{\"sessionId\":\"" + session + "\",\"targetId\":\"x\"}", null);
    }

    public void AddTab(string id, string url)
    {
        lock (gate) targets.Add((id, "page", url));
    }

    /// <summary>창을 닫았다: 크롬이 끝나 관이 끊긴다.</summary>
    public void Exit() => toHelper.End();

    public void Dispose()
    {
        toHelper.End();
        fromHelper.End();
    }

    public void Send(string text)
    {
        var bytes = Encoding.UTF8.GetBytes(text + "\0");
        lock (toHelper)
        {
            if (!toHelper.IsEnded) toHelper.Write(bytes, 0, bytes.Length);
        }
    }

    private void Serve()
    {
        var message = new List<byte>();
        var buffer = new byte[4096];
        while (true)
        {
            var read = fromHelper.Read(buffer, 0, buffer.Length);
            if (read <= 0)
            {
                // 도우미가 관을 놓으면 크롬은 스스로 닫힌다
                toHelper.End();
                return;
            }
            for (var i = 0; i < read; i++)
            {
                if (buffer[i] != 0)
                {
                    message.Add(buffer[i]);
                    continue;
                }
                Answer(Encoding.UTF8.GetString(message.ToArray()));
                message.Clear();
            }
        }
    }

    private void Answer(string text)
    {
        using var json = JsonDocument.Parse(text);
        var root = json.RootElement;
        var sent = new Sent(root.GetProperty("id").GetInt32(), root.GetProperty("method").GetString()!,
            root.TryGetProperty("sessionId", out var session) ? session.GetString() : null,
            root.TryGetProperty("params", out var args) ? args.Clone() : default);
        lock (gate) calls.Add(sent);
        Before?.Invoke(sent);
        var replaced = Override?.Invoke(sent);
        if (replaced != null)
        {
            if (replaced.Length > 0) Send(replaced);
            return;
        }
        Send("{\"id\":" + sent.Id + ",\"result\":" + Result(sent) + "}");
    }

    private string Result(Sent sent)
    {
        lock (gate)
        {
            switch (sent.Method)
            {
                case "Browser.getVersion":
                    return "{\"protocolVersion\":\"1.3\",\"product\":\"Chrome/158\"}";
                case "Target.getTargets":
                    return "{\"targetInfos\":[" + string.Join(",", targets.Select(t =>
                        "{\"targetId\":\"" + t.Id + "\",\"type\":\"" + t.Type + "\",\"url\":\"" + t.Url + "\",\"title\":\"\",\"attached\":false}")) + "]}";
                case "Target.createTarget":
                    var made = "NEW" + ++lastId;
                    targets.Add((made, "page", sent.Text("url") ?? ""));
                    return "{\"targetId\":\"" + made + "\"}";
                case "Target.attachToTarget":
                    var id = "S" + ++lastId;
                    sessions[id] = sent.Text("targetId")!;
                    return "{\"sessionId\":\"" + id + "\"}";
                case "Page.addScriptToEvaluateOnNewDocument":
                    var key = (++lastId).ToString(System.Globalization.CultureInfo.InvariantCulture);
                    scripts[key] = sent.Text("source")!;
                    return "{\"identifier\":\"" + key + "\"}";
                case "Page.removeScriptToEvaluateOnNewDocument":
                    scripts.Remove(sent.Text("identifier")!);
                    return "{}";
                case "Page.navigate":
                    context++;
                    Emit("Runtime.executionContextsCleared", "{}", sent.Session);
                    return "{\"frameId\":\"F\",\"loaderId\":\"L\"}";
                default:
                    return "{}";
            }
        }
    }
}

internal static class Soon
{
    /// <summary>10초까지 기다린다.</summary>
    public static bool Is(Func<bool> condition)
    {
        var until = DateTime.UtcNow.AddSeconds(10);
        while (DateTime.UtcNow < until)
        {
            if (condition()) return true;
            Thread.Sleep(5);
        }
        return condition();
    }
}

/// <summary>지어낸 쪽지.</summary>
internal static class Jobs
{
    public const string Hospital = "샘플정형외과의원";

    public static string Json(string id = "job-1", string hospital = Hospital) =>
        "{\"v\":1,\"id\":\"" + id + "\",\"hospital\":\"" + hospital + "\",\"source\":\"bit\",\"madeAt\":1765500000000,"
        + "\"cells\":[{\"j\":1,\"box\":\"환자현황\",\"row\":\"신환\"},{\"j\":2,\"card\":\"예약\",\"row\":\"주사\",\"col\":\"총갯수\"},{\"j\":2,\"field\":\"주사1회환자\"}],"
        + "\"days\":[{\"date\":\"2026-11-02\",\"zero\":false,\"values\":[\"98765\",\"0\",null]},{\"date\":\"2026-11-03\",\"zero\":true,\"values\":[\"0\",null,null]}]}";
}
