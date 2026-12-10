using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using Precheck.Core.Direct;
using Precheck.Core.Protocol;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Direct;

/// <summary>창구 연결 하나(design.md 4.1 DirectSession, AC-10801.2·.3·.5·.6).</summary>
public class DirectSessionTests
{
    private static readonly CommandTable Table = CommandTable.LoadEmbedded();

    /// <summary>
    /// 네이티브·창구가 같이 쓰는 처리기들. 같은 요청에 같은 답이 나오는지 보려고 둘 다 같은 것을 붙인다.
    /// 처리기가 불린 이름은 Calls에 남는다.
    /// </summary>
    private sealed class Rig
    {
        public List<string> Calls { get; } = new List<string>();
        public List<string> Log { get; } = new List<string>();
        public Dispatcher Dispatcher { get; }
        public Action<Request, IReplySink>? OnSam { get; set; }

        public Rig(HelloMode mode = HelloMode.Native)
        {
            Dispatcher = new Dispatcher(Table, (cmd, code) => Log.Add((cmd ?? "-") + " " + (code ?? "ok")));
            Precheck.Core.Protocol.Hello.Register(Dispatcher, Table, mode);
            Dispatcher.Register("claim.dates", (request, sink) =>
            {
                Calls.Add("claim.dates");
                sink.Send(Envelope.Result(request.Id, new { days = new[] { "2026-01-02" } }));
            });
            Dispatcher.Register("sam.latest", (request, sink) =>
            {
                Calls.Add("sam.latest");
                if (OnSam != null)
                {
                    OnSam(request, sink);
                    return;
                }
                sink.Send(Envelope.Progress(request.Id, 1, 2));
                // 1MB 넘는 환자 자료 → 조각 둘 이상 + end (가짜 글자)
                Chunker.Send(sink, request.Id, "{\"rows\":\"" + new string('가', 400_000) + "\"}");
            });
            Dispatcher.Register("stats.rows", (request, sink) =>
            {
                Calls.Add("stats.rows");
                sink.Send(Envelope.Result(request.Id, new { wrong = true }));
            });
            Dispatcher.Register("bit.check", (request, sink) =>
            {
                Calls.Add("bit.check");
                throw new HelperException("E-BIT-NOT-FOUND");
            });
        }
    }

    private sealed class Outcome
    {
        public SessionEnd End { get; set; }
        public ServerOutput Output { get; set; } = new ServerOutput();
        public int BusyAsked { get; set; }
    }

    private static Outcome RunSession(Rig rig, byte[] incoming, bool busy = false, Action<DuplexStream>? prepare = null)
    {
        var stream = new DuplexStream(incoming);
        prepare?.Invoke(stream);
        var outcome = new Outcome();
        outcome.End = DirectSession.Run(stream, Table, rig.Dispatcher, (cmd, code) => rig.Log.Add((cmd ?? "-") + " " + (code ?? "ok")), () =>
        {
            outcome.BusyAsked++;
            return busy;
        });
        outcome.Output = Server.Parse(stream.Output.ToArray());
        return outcome;
    }

    private static byte[] Session(params byte[][] frames) => Client.Concat(new[] { Head.Ok(Table) }.Concat(frames).ToArray());

    private static JsonElement Parse(ServerFrame frame) => Json.Parse(frame.Payload);

    private static string Req(string cmd, string args, string id) => Requests.Envelope(cmd, args, id);

    // ---- AC-10801.2·.3 손잡기에서 막히면 명령을 하나도 받지 않는다 ---------------------------------

    [Fact(DisplayName = "AC-10801.2 Origin이 틀리면 403만 쓰고 뒤에 온 명령 프레임은 하나도 처리하지 않는다")]
    public void BadOriginProcessesNothing()
    {
        var rig = new Rig();
        var outcome = RunSession(rig, Client.Concat(
            Head.With(Table, "Origin", "https://evil.example"),
            Client.TextFrame(Req("claim.dates", "{\"from\":\"2026-01-02\",\"to\":\"2026-01-02\"}", "c-1"))));

        Assert.Equal(SessionEnd.Rejected, outcome.End);
        Assert.Equal(403, outcome.Output.Status);
        Assert.Empty(outcome.Output.Frames);
        Assert.Empty(rig.Calls);
        Assert.Equal(0, outcome.BusyAsked);
        Assert.Equal(new[] { "- E-BRIDGE-REJECTED" }, rig.Log);
    }

    [Fact(DisplayName = "AC-10801.2 Origin 머리가 없으면 403, 명령을 받지 않는다")]
    public void MissingOriginProcessesNothing()
    {
        var rig = new Rig();
        var outcome = RunSession(rig, Client.Concat(Head.With(Table, "Origin", null), Client.Hello()));

        Assert.Equal(SessionEnd.Rejected, outcome.End);
        Assert.Equal(403, outcome.Output.Status);
        Assert.Empty(outcome.Output.Frames);
        Assert.DoesNotContain(rig.Log, line => line.StartsWith("hello", StringComparison.Ordinal));
    }

    [Fact(DisplayName = "AC-10801.3 Host가 127.0.0.1:47613이 아니면 403, 명령을 받지 않고 바쁨도 묻지 않는다")]
    public void BadHostProcessesNothing()
    {
        var rig = new Rig();
        var outcome = RunSession(rig, Client.Concat(
            Head.With(Table, "Host", "localhost:47613"),
            Client.TextFrame(Req("claim.dates", "{\"from\":\"2026-01-02\",\"to\":\"2026-01-02\"}", "c-1"))));

        Assert.Equal(SessionEnd.Rejected, outcome.End);
        Assert.Equal(403, outcome.Output.Status);
        Assert.Empty(outcome.Output.Frames);
        Assert.Empty(rig.Calls);
        Assert.Equal(0, outcome.BusyAsked);
    }

    [Fact(DisplayName = "AC-10801.2 모양이 틀린 여는 요청은 400만 쓰고 명령을 받지 않는다")]
    public void MalformedProcessesNothing()
    {
        var rig = new Rig();
        var outcome = RunSession(rig, Client.Concat(
            Head.With(Table, "Sec-WebSocket-Version", "8"),
            Client.TextFrame(Req("claim.dates", "{\"from\":\"2026-01-02\",\"to\":\"2026-01-02\"}", "c-1"))));

        Assert.Equal(SessionEnd.Rejected, outcome.End);
        Assert.Equal(400, outcome.Output.Status);
        Assert.Empty(outcome.Output.Frames);
        Assert.Empty(rig.Calls);
    }

    [Fact(DisplayName = "AC-10801.2 머리가 끝나기 전에 끊긴 연결은 Rejected, 아무 명령도 받지 않는다")]
    public void TruncatedHeadIsRejected()
    {
        var rig = new Rig();
        var head = Head.Ok(Table);
        var stream = new DuplexStream(head.Take(head.Length - 1).ToArray());

        var end = DirectSession.Run(stream, Table, rig.Dispatcher, null, () => false);

        Assert.Equal(SessionEnd.Rejected, end);
        Assert.Empty(rig.Calls);
    }

    // ---- AC-10801.5 바쁨 --------------------------------------------------------------------------

    [Fact(DisplayName = "AC-10801.5 이미 붙은 연결이 있으면 101 뒤 {v,id:'',type:'error',code:'E-BRIDGE-BUSY'} 하나를 보내고 1013으로 닫는다")]
    public void BusySendsOneErrorThenCloses()
    {
        var rig = new Rig();
        var outcome = RunSession(rig, Session(
            Client.Hello(),
            Client.TextFrame(Req("claim.dates", "{\"from\":\"2026-01-02\",\"to\":\"2026-01-02\"}", "c-1"))), busy: true);

        Assert.Equal(SessionEnd.Busy, outcome.End);
        Assert.Equal(101, outcome.Output.Status);
        Assert.Equal(1, outcome.BusyAsked);
        Assert.Equal(2, outcome.Output.Frames.Count);

        var error = outcome.Output.Frames[0];
        Assert.Equal(Client.Text, error.Opcode);
        Assert.Equal("{\"v\":1,\"id\":\"\",\"type\":\"error\",\"code\":\"E-BRIDGE-BUSY\"}", error.Text);
        Assert.Equal(Precheck.Core.Protocol.Envelope.Error("", DirectErrors.Busy), error.Payload);
        Assert.Equal("E-BRIDGE-BUSY", DirectErrors.Busy);

        var close = outcome.Output.Frames[1];
        Assert.Equal(Client.Close, close.Opcode);
        Assert.Equal((ushort)1013, close.CloseCode);
        Assert.Equal((ushort)1013, WsFrames.CloseTryAgainLater);

        Assert.Empty(rig.Calls);
        Assert.Equal(new[] { "- E-BRIDGE-BUSY" }, rig.Log);
    }

    [Fact(DisplayName = "AC-10801.5 바쁘지 않으면 바쁨을 손잡기 뒤에 한 번만 묻고 명령을 받는다")]
    public void NotBusyAsksOnce()
    {
        var rig = new Rig();
        var outcome = RunSession(rig, Session(Client.Hello("h-1"), Client.Hello("h-2"), Client.CloseFrame(1000)));

        Assert.Equal(SessionEnd.Closed, outcome.End);
        Assert.Equal(1, outcome.BusyAsked);
        Assert.Equal(new[] { "h-1", "h-2" }, outcome.Output.TextFrames.Select(f => Parse(f).GetProperty("id").GetString()).ToArray());
    }

    // ---- AC-10801.6 네이티브와 같은 표·검사·답 -----------------------------------------------------

    [Fact(DisplayName = "AC-10801.6 같은 요청들에 네이티브(MessageLoop)와 창구가 같은 답 바이트·같은 차례·같은 기록을 낸다(result·chunk·end·progress·error)")]
    public void SameRepliesAsNative()
    {
        var requests = new[]
        {
            Req("hello", "{}", "h-1"),
            Req("claim.dates", "{\"from\":\"2026-01-02\",\"to\":\"2026-01-02\"}", "c-1"),
            Req("claim.dates", "{\"from\":\"x\",\"to\":\"2026-01-02\"}", "c-2"),
            Req("claim.dates", "{\"from\":\"2026-01-02\",\"to\":\"2026-01-02\",\"extra\":1}", "c-3"),
            Req("nope.cmd", "{}", "n-1"),
            "{",
            "{\"v\":2,\"id\":\"v-2\",\"cmd\":\"hello\",\"args\":{}}",
            Req("sam.latest", "{}", "s-1"),
            Req("stats.rows", "{\"from\":\"2026-01-02\",\"to\":\"2026-01-02\"}", "r-1"),
            Req("bit.check", "{}", "b-1"),
            "",
            Req("hello", "{}", "h-2"),
        };

        var nativeRig = new Rig();
        var input = new MemoryStream(Frames.Concat(requests.Select(r => Frames.Frame(r)).ToArray()));
        var output = new MemoryStream();
        var code = MessageLoop.Run(new[] { Requests.Allowed(Table) }, input, output, Table, nativeRig.Dispatcher,
            (cmd, c) => nativeRig.Log.Add((cmd ?? "-") + " " + (c ?? "ok")));
        Assert.Equal(MessageLoop.ExitOk, code);
        var native = Frames.ReadAll(output.ToArray());

        var directRig = new Rig();
        var outcome = RunSession(directRig, Session(requests.Select(r => Client.TextFrame(r)).Concat(new[] { Client.CloseFrame(1000) }).ToArray()));

        Assert.Equal(SessionEnd.Closed, outcome.End);
        var direct = outcome.Output.Frames;
        Assert.Equal(Client.Close, direct.Last().Opcode);
        var texts = direct.Take(direct.Count - 1).ToList();
        Assert.All(texts, f => Assert.True(f.Fin && f.Opcode == Client.Text));
        Assert.Equal(native.Count, texts.Count);
        for (var i = 0; i < native.Count; i++) Assert.Equal(native[i], texts[i].Payload);

        Assert.Equal(nativeRig.Calls, directRig.Calls);
        Assert.Equal(nativeRig.Log, directRig.Log);

        // 답 종류가 다 나왔는지(시험 자체 확인)
        var types = texts.Select(f => Parse(f).GetProperty("type").GetString()).Distinct().OrderBy(t => t, StringComparer.Ordinal).ToArray();
        Assert.Equal(new[] { "chunk", "end", "error", "progress", "result" }, types);
        Assert.True(texts.Count(f => Parse(f).GetProperty("type").GetString() == "chunk") >= 2);
    }

    [Fact(DisplayName = "AC-10801.6 조각난 글 메시지·사이에 온 핑·16·64비트 길이 메시지도 명령 하나로 처리한다")]
    public void FragmentedAndLongMessages()
    {
        var hello = Req("hello", "{}", "h-1");
        var padded300 = Req("hello", "{}", "h-2").PadRight(300);
        var padded70k = Req("hello", "{}", "h-3").PadRight(70_000);

        var rig = new Rig();
        var outcome = RunSession(rig, Session(
            Client.TextFrame(hello.Substring(0, 5), fin: false),
            Client.Frame(Client.Ping, Encoding.UTF8.GetBytes("p")),
            Client.ContinuationFrame(hello.Substring(5, 10), fin: false),
            Client.ContinuationFrame(hello.Substring(15), fin: true),
            Client.TextFrame(padded300),
            Client.TextFrame(padded70k),
            Client.CloseFrame(1000)));

        var frames = outcome.Output.Frames;
        Assert.Equal(Client.Pong, frames[0].Opcode);
        Assert.Equal("p", frames[0].Text);
        Assert.Equal(new[] { "h-1", "h-2", "h-3" }, outcome.Output.TextFrames.Select(f => Parse(f).GetProperty("id").GetString()).ToArray());
        Assert.Equal(Client.Close, frames.Last().Opcode);
        Assert.Equal((ushort)1000, frames.Last().CloseCode);
    }

    [Fact(DisplayName = "AC-10801.6 바이너리 프레임은 1003으로 닫고 기록은 E-HELPER-BAD-MESSAGE, 뒤 명령은 받지 않는다")]
    public void BinaryClosesSession()
    {
        var rig = new Rig();
        var outcome = RunSession(rig, Session(Client.Frame(Client.Binary, new byte[] { 1 }), Client.Hello()));

        Assert.Equal(SessionEnd.Closed, outcome.End);
        var close = Assert.Single(outcome.Output.Frames);
        Assert.Equal((ushort)1003, close.CloseCode);
        Assert.Equal(new[] { "- E-HELPER-BAD-MESSAGE" }, rig.Log);
    }

    [Fact(DisplayName = "AC-10801.6 MASK 없는 프레임은 1002, 64MiB 넘는 메시지는 1009로 닫고 명령을 받지 않는다")]
    public void ProtocolErrorsCloseSession()
    {
        var unmasked = new Rig();
        var a = RunSession(unmasked, Session(Client.Frame(Client.Text, Encoding.UTF8.GetBytes(Req("hello", "{}", "h-1")), mask: false)));
        Assert.Equal((ushort)1002, Assert.Single(a.Output.Frames).CloseCode);
        Assert.Equal(new[] { "- E-HELPER-BAD-MESSAGE" }, unmasked.Log);

        var big = new Rig();
        var b = RunSession(big, Session(Client.Header(Client.Text, (long)WsFrames.MaxMessage + 1)));
        Assert.Equal((ushort)1009, Assert.Single(b.Output.Frames).CloseCode);
        Assert.Equal(new[] { "- E-HELPER-BAD-MESSAGE" }, big.Log);
    }

    [Fact(DisplayName = "AC-10801.6 닫기 없이 흐름이 끝나면 Closed로 조용히 끝(기록 없음)")]
    public void EndOfStreamEndsQuietly()
    {
        var rig = new Rig();
        var outcome = RunSession(rig, Session(Client.Hello()));

        Assert.Equal(SessionEnd.Closed, outcome.End);
        Assert.Single(outcome.Output.Frames);
        Assert.Equal(new[] { "hello ok" }, rig.Log);
    }

    [Fact(DisplayName = "AC-10801.8 처리기 도중 연결이 끊기면 다음 답 쓰기에서 멈추고(뒤 일은 하지 않음) Closed로 끝난다: 1011도 다시 켜기도 없고, 기록은 명령 이름과 E-BRIDGE-DISCONNECTED, 뒤에 온 명령은 받지 않는다")]
    public void LossStopsTheCommandAndEndsClosed()
    {
        var rig = new Rig();
        DuplexStream? seen = null;
        var reached = 0;
        rig.OnSam = (request, sink) =>
        {
            sink.Send(Precheck.Core.Protocol.Envelope.Progress(request.Id, 1, 3));
            reached = 1;
            seen!.FailWrites = true;
            sink.Send(Precheck.Core.Protocol.Envelope.Progress(request.Id, 2, 3));
            reached = 2;
            Chunker.Send(sink, request.Id, "{\"rows\":[]}");
            reached = 3;
        };

        var outcome = RunSession(rig, Session(Client.TextFrame(Req("sam.latest", "{}", "s-1")), Client.TextFrame(Req("claim.dates", "{}", "c-1"))),
            prepare: stream => seen = stream);

        Assert.Equal(1, reached);
        Assert.Equal(SessionEnd.Closed, outcome.End);
        var only = Assert.Single(outcome.Output.Frames);
        Assert.Equal("progress", Parse(only).GetProperty("type").GetString());
        Assert.Equal(new[] { "sam.latest" }, rig.Calls);
        Assert.Equal(new[] { "sam.latest E-BRIDGE-DISCONNECTED" }, rig.Log);
    }

    [Fact(DisplayName = "AC-10801.8 끊긴 뒤 처리기가 오류 번호로 끝나 오류 답을 쓰려 해도 Closed로 끝난다(Crashed 아님)")]
    public void LossThenErrorReplyEndsClosed()
    {
        var rig = new Rig();
        DuplexStream? seen = null;
        rig.OnSam = (request, sink) =>
        {
            seen!.FailWrites = true;
            throw new HelperException("E-BIT-NOT-FOUND");
        };

        var outcome = RunSession(rig, Session(Client.TextFrame(Req("sam.latest", "{}", "s-1")), Client.TextFrame(Req("claim.dates", "{}", "c-1"))),
            prepare: stream => seen = stream);

        Assert.Equal(SessionEnd.Closed, outcome.End);
        Assert.Empty(outcome.Output.Frames);
        Assert.Equal(new[] { "sam.latest" }, rig.Calls);
    }

    [Fact(DisplayName = "AC-10801.6 처리기가 뜻밖의 예외로 죽으면 그 연결만 1011로 닫고 Crashed(기록은 명령 이름과 E-BRIDGE-DISCONNECTED)")]
    public void CrashClosesOnlyThisConnection()
    {
        var rig = new Rig();
        rig.OnSam = (request, sink) => throw new InvalidOperationException("가상환자01 900001");

        var outcome = RunSession(rig, Session(Client.TextFrame(Req("sam.latest", "{}", "s-1")), Client.Hello("h-9")));

        Assert.Equal(SessionEnd.Crashed, outcome.End);
        var close = Assert.Single(outcome.Output.Frames);
        Assert.Equal((ushort)1011, close.CloseCode);
        Assert.Equal(new[] { "sam.latest E-BRIDGE-DISCONNECTED" }, rig.Log);
        Assert.DoesNotContain(rig.Log, line => line.Contains("가상환자01") || line.Contains("900001"));
    }

    [Fact(DisplayName = "AC-10801.6 Run은 빈 인자를 받지 않는다")]
    public void RejectsNullArguments()
    {
        var rig = new Rig();
        var stream = new DuplexStream(new byte[0]);
        Assert.Throws<ArgumentNullException>(() => DirectSession.Run(null!, Table, rig.Dispatcher, null, () => false));
        Assert.Throws<ArgumentNullException>(() => DirectSession.Run(stream, null!, rig.Dispatcher, null, () => false));
        Assert.Throws<ArgumentNullException>(() => DirectSession.Run(stream, Table, null!, null, () => false));
        Assert.Throws<ArgumentNullException>(() => DirectSession.Run(stream, Table, rig.Dispatcher, null, null!));
    }

    // ---- AC-10801.7 hello (창구 모드) --------------------------------------------------------------

    [Fact(DisplayName = "AC-10801.7 창구 모드 연결로 hello를 보내면 data는 정확히 {helperVersion, protocol, link:'direct'}")]
    public void DirectHelloThroughSession()
    {
        var rig = new Rig(HelloMode.Direct);
        var outcome = RunSession(rig, Session(Client.Hello("h-1"), Client.CloseFrame(1000)));

        var reply = Parse(Assert.Single(outcome.Output.TextFrames));
        Assert.Equal(new[] { "v", "id", "type", "data" }, Json.Keys(reply));
        var data = reply.GetProperty("data");
        Assert.Equal(new[] { "helperVersion", "protocol", "link" }, Json.Keys(data));
        Assert.Equal(HelperVersion.Value, data.GetProperty("helperVersion").GetString());
        Assert.Equal(Table.Protocol, data.GetProperty("protocol").GetInt32());
        Assert.Equal("direct", data.GetProperty("link").GetString());
    }
}
