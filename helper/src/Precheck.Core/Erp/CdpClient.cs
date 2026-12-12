using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading;
using Precheck.Core.Protocol;

namespace Precheck.Core.Erp;

/// <summary>브라우저가 보낸 알림 하나.</summary>
public sealed class CdpEvent
{
    public CdpEvent(string method, string? sessionId, JsonElement args)
    {
        Method = method;
        SessionId = sessionId;
        Params = args;
    }

    public string Method { get; }

    /// <summary>알림을 보낸 탭의 세션. 브라우저 전체 알림이면 null.</summary>
    public string? SessionId { get; }

    public JsonElement Params { get; }
}

/// <summary>부르기가 안 된 까닭.</summary>
public enum CdpFailure
{
    /// <summary>브라우저가 거절했다(error 답).</summary>
    Refused,

    /// <summary>정한 시간 안에 답이 없다.</summary>
    Timeout,

    /// <summary>관이 끊겼다(창이 닫혔다).</summary>
    Closed,
}

/// <summary>부르기가 안 됨. 브라우저가 준 글은 싣지 않는다(화면 글이 섞일 수 있다).</summary>
public sealed class CdpException : Exception
{
    public CdpException(CdpFailure failure) : base("browser call failed: " + failure)
    {
        Failure = failure;
    }

    public CdpFailure Failure { get; }
}

/// <summary>
/// 우리가 켠 브라우저와 관으로 말하기(spec erp-tab AC-11416.3 · .8, design.md 6-2): 보내는 관 · 받는 관에 0 글자로 끊는 JSON을 주고받는다(크롬 개발자 도구 약속).
/// 부를 수 있는 이름은 <see cref="Methods"/> 11개뿐이다 — ERP의 로그인 칸 · 쿠키 · 저장 자리 · 화면 글 · 네트워크를 읽는 이름은 없고, 목록 밖이면 보내기 전에 던진다.
/// 쓰기 · 읽기 스레드를 따로 둬 브라우저가 멈춰도 부르는 쪽은 정한 시간에 돌아온다. 알림(Received)은 읽기 스레드에서 부르므로 받는 쪽은 거기서 다시 부르면 안 된다.
/// </summary>
public sealed class CdpClient : IDisposable
{
    /// <summary>이보다 긴 알림은 버린다(ERP 화면이 콘솔에 찍은 큰 글 등). 우리가 부르는 것의 답은 모두 짧다.</summary>
    public const int MaxMessage = 4 * 1024 * 1024;

    /// <summary>부를 수 있는 이름 전부.</summary>
    public static readonly IReadOnlyList<string> Methods = Array.AsReadOnly(new[]
    {
        "Browser.getVersion",
        "Target.getTargets",
        "Target.attachToTarget",
        "Target.createTarget",
        "Page.enable",
        "Page.addScriptToEvaluateOnNewDocument",
        "Page.removeScriptToEvaluateOnNewDocument",
        "Page.navigate",
        "Page.bringToFront",
        "Runtime.enable",
        "Runtime.addBinding",
    });

    private readonly Stream toBrowser;
    private readonly Stream fromBrowser;
    private readonly BlockingCollection<byte[]> outgoing = new BlockingCollection<byte[]>();
    private readonly Dictionary<int, Pending> waiting = new Dictionary<int, Pending>();
    private readonly ManualResetEvent closed = new ManualResetEvent(false);
    private int lastId;
    private int disposed;

    public CdpClient(Stream toBrowser, Stream fromBrowser)
    {
        this.toBrowser = toBrowser ?? throw new ArgumentNullException(nameof(toBrowser));
        this.fromBrowser = fromBrowser ?? throw new ArgumentNullException(nameof(fromBrowser));
        new Thread(WriteLoop) { IsBackground = true, Name = "precheck-erp-write" }.Start();
        new Thread(ReadLoop) { IsBackground = true, Name = "precheck-erp-read" }.Start();
    }

    /// <summary>알림마다(읽기 스레드에서). 던져도 듣기는 이어진다.</summary>
    public event Action<CdpEvent>? Received;

    /// <summary>관이 끊기면 켜진다(창이 닫혔다). 한 번 켜지면 그대로다.</summary>
    public WaitHandle Closed => closed;

    public bool IsClosed => closed.WaitOne(0);

    /// <summary>하나 부르고 답의 result를 기다린다. 안 되면 CdpException, 목록 밖 이름이면 ArgumentException.</summary>
    /// <param name="writeParams">params 안의 칸을 쓴다. 없으면 빈 것.</param>
    /// <param name="sessionId">탭에 보낼 것이면 그 세션.</param>
    public JsonElement Call(string method, Action<Utf8JsonWriter>? writeParams, string? sessionId, TimeSpan timeout)
    {
        if (!Methods.Contains(method)) throw new ArgumentException("부를 수 있는 이름이 아니다", nameof(method));

        var pending = new Pending();
        int id;
        lock (waiting)
        {
            if (IsClosed) throw new CdpException(CdpFailure.Closed);
            id = ++lastId;
            waiting[id] = pending;
        }
        try
        {
            outgoing.Add(Message(id, method, writeParams, sessionId));
            if (!pending.Done.Wait(timeout)) throw new CdpException(CdpFailure.Timeout);
        }
        catch (InvalidOperationException)
        {
            // 보내는 줄이 닫혔다
            throw new CdpException(CdpFailure.Closed);
        }
        finally
        {
            lock (waiting) waiting.Remove(id);
        }
        return pending.Failure == null ? pending.Result : throw new CdpException(pending.Failure.Value);
    }

    /// <summary>보내는 관을 닫는다. 크롬 · 엣지는 관이 끊기면 스스로 닫힌다. 받는 관은 브라우저가 끝나며 닫힌다.</summary>
    public void Dispose()
    {
        if (Interlocked.Exchange(ref disposed, 1) != 0) return;
        outgoing.CompleteAdding();
        toBrowser.Dispose();
    }

    private static byte[] Message(int id, string method, Action<Utf8JsonWriter>? writeParams, string? sessionId)
    {
        var json = Envelope.Write(writer =>
        {
            writer.WriteNumber("id", id);
            writer.WriteString("method", method);
            writer.WriteStartObject("params");
            writeParams?.Invoke(writer);
            writer.WriteEndObject();
            if (sessionId != null) writer.WriteString("sessionId", sessionId);
        });
        // JSON에는 0 글자가 없다(\u0000으로 쓴다) → 0 하나가 메시지의 끝이다
        Array.Resize(ref json, json.Length + 1);
        return json;
    }

    private void WriteLoop()
    {
        try
        {
            foreach (var message in outgoing.GetConsumingEnumerable())
            {
                toBrowser.Write(message, 0, message.Length);
                toBrowser.Flush();
            }
        }
        catch (Exception e) when (e is IOException || e is ObjectDisposedException || e is InvalidOperationException)
        {
            // 관이 끊겼다: 읽기 스레드도 곧 끝을 본다
        }
    }

    private void ReadLoop()
    {
        try
        {
            var buffer = new byte[64 * 1024];
            using var message = new MemoryStream();
            var skipping = false;
            while (true)
            {
                var read = fromBrowser.Read(buffer, 0, buffer.Length);
                if (read <= 0) break;
                var start = 0;
                while (start < read)
                {
                    var end = Array.IndexOf(buffer, (byte)0, start, read - start);
                    var length = (end < 0 ? read : end) - start;
                    if (!skipping && message.Length + length <= MaxMessage) message.Write(buffer, start, length);
                    else skipping = true;
                    if (end < 0) break;

                    if (!skipping && message.Length > 0) Handle(new ReadOnlyMemory<byte>(message.GetBuffer(), 0, (int)message.Length));
                    message.SetLength(0);
                    skipping = false;
                    start = end + 1;
                }
            }
        }
        catch (Exception e) when (e is IOException || e is ObjectDisposedException || e is InvalidOperationException)
        {
            // 관이 끊겼다
        }
        Pending[] left;
        lock (waiting)
        {
            closed.Set();
            left = waiting.Values.ToArray();
        }
        foreach (var pending in left) pending.Fail(CdpFailure.Closed);
    }

    private void Handle(ReadOnlyMemory<byte> utf8Json)
    {
        try
        {
            using var document = JsonDocument.Parse(utf8Json);
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return;
            if (root.TryGetProperty("id", out var idValue))
            {
                if (idValue.ValueKind != JsonValueKind.Number || !idValue.TryGetInt32(out var id)) return;
                Pending? pending;
                lock (waiting) waiting.TryGetValue(id, out pending);
                if (pending == null) return;
                if (root.TryGetProperty("result", out var result)) pending.Succeed(result.Clone());
                else pending.Fail(CdpFailure.Refused);
                return;
            }
            if (!root.TryGetProperty("method", out var methodValue) || !Envelope.TryGetString(methodValue, out var method)) return;
            var session = root.TryGetProperty("sessionId", out var sessionValue) && Envelope.TryGetString(sessionValue, out var text) ? text : null;
            var args = root.TryGetProperty("params", out var paramsValue) ? paramsValue.Clone() : default;
            Received?.Invoke(new CdpEvent(method, session, args));
        }
        catch (Exception)
        {
            // 깨진 글이나 받는 쪽의 실수로 듣기를 멈추지 않는다. 예외 글은 쓰지 않는다
        }
    }

    private sealed class Pending
    {
        public ManualResetEventSlim Done { get; } = new ManualResetEventSlim(false);
        public JsonElement Result { get; private set; }
        public CdpFailure? Failure { get; private set; }

        public void Succeed(JsonElement result)
        {
            Result = result;
            Done.Set();
        }

        public void Fail(CdpFailure failure)
        {
            Failure = failure;
            Done.Set();
        }
    }
}
