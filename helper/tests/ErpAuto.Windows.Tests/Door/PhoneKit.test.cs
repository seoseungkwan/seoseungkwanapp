using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using ErpAuto.Tray.Run.Door;
using ErpAuto.Windows.Tests.TrayRun;
using Precheck.Core.Phone;
using Precheck.Windows.PhoneHost;
using Precheck.Windows.Tests.Serve;
using Xunit;

namespace ErpAuto.Windows.Tests.Door;

// spec phone-erp-uis TASK-2 시험 도움: 진짜 창구(127.0.0.1의 빈 번호)에 사람 자리와 폰 자리를 함께 붙인다.
// 폰을 잇는 브라우저 · 짝 창 · ERP 창 · 일꾼은 가짜, 파일은 임시 폴더뿐이다. 시계(5초마다 보기)는 끄고 시험이 Look()으로 돌린다

internal sealed class FakePhoneBrowser : IPhoneHostBrowser
{
    private readonly Func<bool> owns;

    public FakePhoneBrowser(bool window, Func<bool> owns)
    {
        Window = window;
        this.owns = owns;
    }

    public bool Window { get; }
    public string Kind => "chrome";
    public bool HasEnded { get; set; }
    public bool Disposed { get; private set; }
    public bool Owns(TcpClient client) => !Disposed && owns();
    public void AskToClose() => HasEnded = true;
    public void Kill() => HasEnded = true;
    public bool TryRaise() => true;
    public void Dispose() => Disposed = true;
}

/// <summary>짝 숫자 창 흉내</summary>
internal sealed class FakePairWindow : IPhonePairWindow
{
    public readonly List<(string Code, string Label)> Asked = new();

    /// <summary>사람이 하는 일. 받는 것은 '창을 닫아야 하나'</summary>
    public Func<Func<bool>, bool> Answer = _ => true;

    public bool Ask(string code, string label, TimeSpan timeout, Func<bool> closeRequested)
    {
        lock (Asked) Asked.Add((code, label));
        return Answer(closeRequested);
    }
}

/// <summary>폰 하나: 짝 번호와 서명 열쇠</summary>
internal sealed class FakePhone : IDisposable
{
    private readonly ECDsa key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
    private static readonly RandomNumberGenerator Random = RandomNumberGenerator.Create();

    public readonly string Link = Guid.NewGuid().ToString("D");

    public string PublicKey
    {
        get
        {
            var q = key.ExportParameters(false).Q;
            return Convert.ToBase64String(new byte[] { 4 }.Concat(q.X!).Concat(q.Y!).ToArray());
        }
    }

    public static string Nonce()
    {
        var bytes = new byte[16];
        Random.GetBytes(bytes);
        return Convert.ToBase64String(bytes);
    }

    public JsonObject PairArgs(string label = "원장님 폰") => new()
    {
        ["link"] = Link,
        ["pcKey"] = PublicKey,
        ["phoneKey"] = PublicKey,
        ["signKey"] = PublicKey,
        ["pcNonce"] = Nonce(),
        ["label"] = label,
    };

    /// <summary>uis.phone.fill에 실을 승인: 쪽지 글에 서명한다</summary>
    public JsonObject Approve(string job, DateTimeOffset at, string institution = PhoneRig.Institution, string? link = null)
    {
        var (ms, nonce) = (at.ToUnixTimeMilliseconds().ToString(CultureInfo.InvariantCulture), Nonce());
        var text = RemoteSignature.ErpText(link ?? Link, institution, ms, nonce, job);
        return new JsonObject
        {
            ["h"] = PhoneRig.Hash(job),
            ["link"] = link ?? Link,
            ["at"] = ms,
            ["nonce"] = nonce,
            ["sig"] = Convert.ToBase64String(key.SignData(Encoding.UTF8.GetBytes(text), HashAlgorithmName.SHA256)),
        };
    }

    public void Dispose() => key.Dispose();
}

internal sealed class PhoneRig : IDisposable
{
    /// <summary>짝 병원 값(DoorRig.Clinic)의 앞 20자</summary>
    public const string Institution = "00112233445566778899";
    public const string Hospital = "가나의원";
    public const string Codes = "{\"v\":1,\"counts\":{\"manual\":[\"MM001\"]},\"sales\":{\"manual\":[\"MM001\"]},\"etcNames\":{\"etc1\":\"\"}}";

    public readonly DoorRig Door;
    public readonly FakePairWindow Window = new();
    public readonly List<FakePhoneBrowser> Browsers = new();
    /// <summary>도우미가 켜진 뒤 지난 시간(늘 연결만 본다)</summary>
    public TimeSpan Up = TimeSpan.FromSeconds(1);
    private volatile bool coming;

    public PhoneRig(Action<DoorParts>? tune = null)
    {
        Door = new DoorRig(p =>
        {
            p.PhoneBeat = Timeout.InfiniteTimeSpan;
            p.PairWindow = Window;
            p.Elapsed = () => Up;
            p.PhoneSleep = time => Up += time;
            p.OpenPhone = (window, _) =>
            {
                var made = new FakePhoneBrowser(window, () => coming);
                Browsers.Add(made);
                return made;
            };
            tune?.Invoke(p);
        });
        Run.Store.Settings.CodesJson = Codes;
        Door.Store.Pair(DoorRig.Clinic);
    }

    public Rig Run => Door.Rig;
    public DoorServer Server => Door.Door;

    public static string Hash(string text)
    {
        using var sha = SHA256.Create();
        return string.Concat(sha.ComputeHash(Encoding.UTF8.GetBytes(text)).Select(b => b.ToString("x2", CultureInfo.InvariantCulture)));
    }

    /// <summary>phone.hostSay에 실을 소식</summary>
    public static JsonObject Say(string login = "ok") => new()
    {
        ["login"] = login,
        ["say"] = new JsonObject { ["v"] = 1, ["devices"] = new JsonArray(), ["wait"] = false, ["adding"] = false, ["run"] = null, ["erp"] = null, ["working"] = false, ["code"] = null },
    };

    /// <summary>도우미가 켠 브라우저에서 막 붙은 연결(폰 자리)</summary>
    public DoorClient Join()
    {
        coming = true;
        try
        {
            var client = Door.Open();
            client.Data("hello");
            return client;
        }
        finally
        {
            coming = false;
        }
    }

    /// <summary>켜서 로그인하고 화면 없는 쪽이 이어진 데까지. 그 쪽의 연결</summary>
    public DoorClient Seat(bool paired = true)
    {
        Server.Host.Do("on", null);
        using (var login = Join()) login.Data("phone.hostSay", Say());
        End();
        Assert.False(Browsers.Last().Window);
        var seat = Join();
        seat.Data("phone.hostSay", Say());
        if (paired) seat.Data("uis.pair", new JsonObject { ["clinic"] = DoorRig.Clinic });
        return seat;
    }

    /// <summary>지금 브라우저가 스스로 닫힘</summary>
    public void End()
    {
        Browsers.Last().HasEnded = true;
        Server.Host.Tick();
    }

    // ---- 받기 ----

    public static JsonObject Span(string from, string to) => new() { ["from"] = from, ["to"] = to, ["hospital"] = Hospital };

    public static JsonObject Id(string id) => new() { ["id"] = id };

    public static JsonElement State(DoorClient phone) => phone.Data("uis.phone.state");

    public static string Nums(DoorClient phone, string from, string to) => phone.Data("uis.phone.nums", Span(from, to)).GetProperty("id").GetString()!;

    /// <summary>PC를 막 쓴 것 · 오래 안 쓴 것</summary>
    public void Touch() => Run.Idle.LastInput = Run.Clock.Now;

    public void Rest() => Run.Idle.LastInput = Run.Clock.Now.AddMinutes(-5);

    public void Look() => Server.Phone.Look();

    /// <summary>다 받을 때까지. 받은 쪽지(이름표 · 글)</summary>
    public (string Id, string Job) Sheet(DoorClient phone, string from, string to)
    {
        Rest();
        var id = Nums(phone, from, to);
        Assert.True(Wait.For(() => State(phone).GetProperty("pull").ValueKind == JsonValueKind.Null));
        var sheet = phone.Data("uis.phone.sheet", Id(id));
        return (id, sheet.GetProperty("job").GetString()!);
    }

    /// <summary>짝지은 폰 하나</summary>
    public FakePhone Pair(DoorClient seat)
    {
        var phone = new FakePhone();
        Assert.True(seat.Data("phone.pair", phone.PairArgs()).GetProperty("paired").GetBoolean());
        return phone;
    }

    /// <summary>회차 스레드가 하던 것을 다 할 때까지</summary>
    public void Settle() => Assert.True(Door.Queue.Flush(TimeSpan.FromSeconds(10)));

    /// <summary>임시 폴더에 이 글이 남은 파일이 있나(잠근 것은 풀어서도 본다)</summary>
    public bool Left(string text) => Directory.GetFiles(Door.Temp, "*", SearchOption.AllDirectories).Select(File.ReadAllBytes)
        .Any(bytes => Encoding.UTF8.GetString(bytes).Contains(text) || Encoding.UTF8.GetString(Door.Lock.Unprotect(bytes)).Contains(text));

    public void Dispose() => Door.Dispose();
}
