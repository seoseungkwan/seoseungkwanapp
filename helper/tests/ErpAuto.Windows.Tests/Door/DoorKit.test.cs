using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Pipes;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using ErpAuto.Agent;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Run;
using ErpAuto.Tray.Run.Door;
using ErpAuto.Windows.Tests.Agent;
using ErpAuto.Windows.Tests.TrayRun;
using Precheck.Core.Protocol;
using Precheck.Core.Store;
using Precheck.Windows.Tests.Serve;
using TrayPipe = ErpAuto.Tray.Run.AgentPipe;
using WorkerPipe = ErpAuto.Agent.AgentPipe;

namespace ErpAuto.Windows.Tests.Door;

// spec uis-helper TASK-3 시험 도움: 진짜 창구(127.0.0.1의 빈 번호) + 진짜 관 + 진짜 일꾼 말하기(시험용 운전기).
// 진짜 47614 · %LOCALAPPDATA% · 예약 작업 · 의사랑 · 브라우저는 쓰지 않는다. 글자는 모두 지어낸 것

/// <summary>관 · 소켓을 여럿 여는 시험이라 다른 시험과 나란히 돌지 않는다(서로 스레드를 기다리다 늦어짐)</summary>
[Xunit.CollectionDefinition(Name, DisableParallelization = true)]
public sealed class DoorCollection
{
    public const string Name = "uis-helper door";
}

/// <summary>지금 누구인지와 상관없는 잠그기 흉내. 진짜 DPAPI는 Store 시험 하나가 본다</summary>
internal sealed class FlipProtector : IProtector
{
    public bool Broken;

    private static byte[] Flip(byte[] bytes)
    {
        var made = (byte[])bytes.Clone();
        for (var i = 0; i < made.Length; i++) made[i] ^= 0x5A;
        return made;
    }

    public byte[] Protect(byte[] plain) => Flip(plain);

    public byte[] Unprotect(byte[] cipher) => Broken ? throw new System.Security.Cryptography.CryptographicException() : Flip(cipher);
}

internal sealed class DoorRig : IDisposable
{
    public const string Clinic = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
    public const string Other = "ff112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
    private const string Install = @"C:\Program Files\Seoseungkwan\ErpAuto";

    public readonly string Temp = AgentKit.NewTemp();
    public readonly Rig Rig;
    public readonly RunQueue Queue;
    public readonly FlipProtector Lock = new();
    public readonly PullStore Store;
    public readonly DoorServer Door;
    public readonly FakeDriver Driver;
    /// <summary>일꾼 관을 붙인 횟수 · 켜 달라고 부른 횟수</summary>
    public int Pipes;
    public int Starts;
    /// <summary>참이면 일꾼이 켜지지 않는다</summary>
    public bool NoAgent;
    /// <summary>일꾼 관에 붙기 바로 앞(일꾼이 늦게 켜지는 흉내)</summary>
    public Action? BeforePipe;
    public Task? Served;
    private readonly List<IDisposable> keep = new();

    public DoorRig(Action<DoorParts>? tune = null, FakeDriver? driver = null, DateTimeOffset? now = null)
    {
        Driver = driver ?? new FakeDriver();
        Rig = new Rig(now);
        Queue = new RunQueue(Rig.Engine);
        Store = new PullStore(Path.Combine(Temp, "store"), Lock);
        var parts = new DoorParts
        {
            Engine = Rig.Engine,
            Queue = Queue,
            Link = new AgentClient(Connect, () => Starts++, Install, startWait: TimeSpan.FromMilliseconds(300)),
            Idle = Rig.Idle,
            Store = Store,
            QuietLock = Lock,
            PhoneLock = Lock,
            PairWindow = new FakePairWindow(),
            Now = () =>
            {
                Interlocked.Exchange(ref OnNow, null)?.Invoke();
                return Rig.Clock.Now;
            },
        };
        tune?.Invoke(parts);
        Door = new DoorServer(parts, port: 0);
        Door.Start();
    }

    public int Port => Door.Endpoint!.Port;

    public static CommandTable Table { get; } = CommandTable.Parse(DoorTable.EmbeddedBytes());

    private TrayPipe? Connect()
    {
        BeforePipe?.Invoke();
        if (NoAgent) return null;
        Pipes++;
        var name = "erpauto-door-" + Guid.NewGuid().ToString("N");
        var server = WorkerPipe.Create(name, AgentKit.Me);
        var waiting = server.WaitForConnectionAsync();
        var client = new NamedPipeClientStream(".", name, PipeDirection.InOut, PipeOptions.Asynchronous);
        client.Connect(5000);
        waiting.GetAwaiter().GetResult();
        keep.Add(server);
        var options = new AgentOptions(Driver, AgentKit.Folders(Path.Combine(Temp)))
        {
            Reader = AgentKit.FakeReader,
            Today = () => AgentKit.Today,
            TakeLock = () => new MemoryStream(),
            Pause = _ => { },
            LastInput = () => Rig.Idle.LastInput.ToUnixTimeMilliseconds(),
        };
        Served = Task.Factory.StartNew(() =>
        {
            new AgentSession(server, options).Run();
            server.Dispose();
        }, TaskCreationOptions.LongRunning);
        return new TrayPipe(client, Path.Combine(Install, PeerRuleExe), "S-1-5-32-544");
    }

    private const string PeerRuleExe = "ErpAutoAgent.exe";

    public bool AgentEnded() => Served!.Wait(10_000);

    public DoorClient Open() => new(Port);

    /// <summary>짝까지 맺은 연결</summary>
    public DoorClient Paired(string clinic = Clinic)
    {
        var client = Open();
        client.Data("uis.pair", new JsonObject { ["clinic"] = clinic });
        return client;
    }

    /// <summary>창구가 다음에 시각을 볼 때(짝을 확인한 바로 뒤) 한 번 한다</summary>
    public Action? OnNow;

    public string[] Leftovers() => Directory.GetFileSystemEntries(AgentKit.Folders(Temp).Out);

    /// <summary>임시 폴더 안 모든 파일의 글(잠근 것 포함)</summary>
    public string AllText()
    {
        var all = new StringBuilder();
        foreach (var file in Directory.GetFiles(Temp, "*", SearchOption.AllDirectories)) all.Append(Encoding.UTF8.GetString(File.ReadAllBytes(file)));
        return all.ToString();
    }

    public void Dispose()
    {
        Door.Dispose();
        Queue.Dispose();
        foreach (var one in keep) one.Dispose();
        AgentKit.Wipe(Temp);
    }
}

/// <summary>답 하나: result · 조각을 이은 것이면 Data, error면 Code</summary>
internal sealed class DoorAnswer
{
    public string Type = "";
    public string? Code;
    public JsonElement Data;
}

/// <summary>웹앱 흉내: 웹소켓 하나로 명령을 차례로 부른다</summary>
internal sealed class DoorClient : IDisposable
{
    private readonly WsClient ws;
    private int calls;

    public DoorClient(int port)
    {
        (ws, Head) = WsClient.Open(port, DoorRig.Table);
    }

    public string Head { get; }

    public DoorAnswer Call(string cmd, JsonNode? args = null)
    {
        Send(cmd, args);
        return Read();
    }

    /// <summary>보내는 명령: args = { payload: 글자 }</summary>
    public DoorAnswer Post(string cmd, JsonNode payload) => Call(cmd, new JsonObject { ["payload"] = payload.ToJsonString() });

    public void Send(string cmd, JsonNode? args = null) =>
        ws.SendText(WsClient.Envelope(DoorRig.Table, cmd, "c-" + ++calls, (args ?? new JsonObject()).ToJsonString()));

    public DoorAnswer Read()
    {
        var chunks = new StringBuilder();
        for (;;)
        {
            var text = ws.ReadText() ?? throw new EndOfStreamException("답 앞에 끊김");
            using var doc = JsonDocument.Parse(text);
            var root = doc.RootElement;
            var type = root.GetProperty("type").GetString()!;
            switch (type)
            {
                case "chunk":
                    chunks.Append(root.GetProperty("data").GetString());
                    continue;
                case "end":
                    return new DoorAnswer { Type = "chunks", Data = JsonDocument.Parse(chunks.ToString()).RootElement.Clone() };
                case "error":
                    return new DoorAnswer { Type = type, Code = root.GetProperty("code").GetString() };
                default:
                    return new DoorAnswer { Type = type, Data = root.GetProperty("data").Clone() };
            }
        }
    }

    /// <summary>되어야 하는 명령의 답</summary>
    public JsonElement Data(string cmd, JsonNode? args = null)
    {
        var answer = Call(cmd, args);
        if (answer.Code != null) throw new InvalidOperationException(cmd + " " + answer.Code);
        return answer.Data;
    }

    public string? Code(string cmd, JsonNode? args = null) => Call(cmd, args).Code;

    public JsonElement State() => Data("uis.state");

    // ---- 불러오기 ----

    public string Start(bool quiet = false) => Data("uis.pull.start", quiet ? new JsonObject { ["quiet"] = true } : null).GetProperty("pull").GetString()!;

    public int Sheet(string pull, string report = "income", string grid = "upper", string from = "2026-12-01", string to = "2026-12-18", int? pick = null)
    {
        var args = new JsonObject { ["pull"] = pull, ["report"] = report, ["grid"] = grid, ["from"] = from, ["to"] = to };
        if (pick != null) args["pick"] = pick;
        return Data("uis.pull.sheet", args).GetProperty("ask").GetInt32();
    }

    public JsonElement Next(string pull) => Data("uis.pull.next", new JsonObject { ["pull"] = pull });

    /// <summary>그 부탁의 끝(done · fail)까지 사건을 모은다</summary>
    public List<JsonElement> Events(string pull, int ask)
    {
        var got = new List<JsonElement>();
        var until = DateTime.UtcNow.AddSeconds(30);
        while (DateTime.UtcNow < until)
        {
            var next = Next(pull);
            var e = next.GetProperty("event");
            if (e.ValueKind != JsonValueKind.Null && e.GetProperty("ask").GetInt32() == ask)
            {
                got.Add(e);
                var type = e.GetProperty("type").GetString();
                if (type == "done" || type == "fail") return got;
            }
            if (next.GetProperty("state").GetString() == "closed") return got;
        }
        throw new TimeoutException("끝 사건이 오지 않음");
    }

    public void Abort() => ws.Abort();

    public bool ServerClosed() => ws.ServerClosed();

    public string? RawText() => ws.ReadText();

    public void Dispose() => ws.Dispose();
}
