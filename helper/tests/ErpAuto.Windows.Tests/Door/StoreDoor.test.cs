using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using ErpAuto.Tray.Run.Door;
using ErpAuto.Windows.Tests.Agent;
using Precheck.Core.Protocol;
using Precheck.Windows;
using Precheck.Windows.Tests.Serve;
using Xunit;

namespace ErpAuto.Windows.Tests.Door;

// spec uis-helper TASK-3 REQ-18106: 이 PC에 둔 자료. 글은 모두 지어낸 것
[Collection(DoorCollection.Name)]
public class StoreDoorTests
{
    private const string Secret = "김가짜환자|010-9876-5432";

    private static string B64(string text) => Convert.ToBase64String(Encoding.UTF8.GetBytes(text));

    private static JsonObject Part(string name, int part, int parts, string data) => new() { ["name"] = name, ["part"] = part, ["parts"] = parts, ["data"] = data };

    private static string? Load(DoorClient web, string name)
    {
        var data = web.Data("uis.store.load", new JsonObject { ["name"] = name }).GetProperty("data");
        return data.ValueKind == JsonValueKind.Null ? null : Encoding.UTF8.GetString(Convert.FromBase64String(data.GetString()!));
    }

    [Fact(DisplayName = "AC-18106.1 마지막 조각까지 오면 잠가서 두고 다시 읽으면 그대로다. 조각은 넷으로 안 나뉘어도 된다")]
    public void SaveAndLoad()
    {
        using var rig = new DoorRig();
        using var web = rig.Paired();
        var data = B64(Secret);
        var cut = data.Length / 2 + 1;
        var path = Path.Combine(rig.Temp, "store", "m-2026-12.dat");

        Assert.True(web.Post("uis.store.save", Part("m-2026-12", 0, 2, data.Substring(0, cut))).Data.GetProperty("saved").GetBoolean());
        Assert.False(File.Exists(path));
        Assert.True(web.Post("uis.store.save", Part("m-2026-12", 1, 2, data.Substring(cut))).Data.GetProperty("saved").GetBoolean());
        Assert.True(File.Exists(path));
        Assert.Equal(Secret, Load(web, "m-2026-12"));
        Assert.DoesNotContain("김가짜환자", rig.AllText());
        Assert.DoesNotContain(data, rig.AllText());
        Assert.Empty(Directory.GetFiles(Path.Combine(rig.Temp, "store"), "*.tmp"));
    }

    [Fact(DisplayName = "AC-18106.1 중간에 끊기거나 차례가 틀리면 앞 파일이 그대로다")]
    public void HalfWayKeepsOld()
    {
        using var rig = new DoorRig();
        using (var web = rig.Paired())
        {
            web.Post("uis.store.save", Part("people", 0, 1, B64("앞 것")));
            web.Post("uis.store.save", Part("people", 0, 3, B64("새 것 ")));
            Assert.Equal("E-AUTO-PIPE-BAD", web.Post("uis.store.save", Part("people", 2, 3, B64("셋째"))).Code);
            Assert.Equal("앞 것", Load(web, "people"));
            web.Post("uis.store.save", Part("people", 0, 2, B64("또 새 것 ")));
        }
        Assert.True(Wait.For(() => !rig.Door.Attached));
        using (var web = rig.Paired())
        {
            // 앞 연결의 반쪽에 이어 붙지 않는다
            Assert.Equal("E-AUTO-PIPE-BAD", web.Post("uis.store.save", Part("people", 1, 2, B64("뒤 반쪽"))).Code);
            Assert.Equal("앞 것", Load(web, "people"));
        }
    }

    [Fact(DisplayName = "AC-18106.1 쓰다 실패해도 앞 파일이 그대로고 다음에 다시 쓸 수 있다")]
    public void WriteFailureKeepsOld()
    {
        using var rig = new DoorRig();
        using var web = rig.Paired();
        web.Post("uis.store.save", Part("index", 0, 1, B64("앞")));
        var path = Path.Combine(rig.Temp, "store", "index.dat");
        using (new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
            Assert.Equal("E-UIS-STORE", web.Post("uis.store.save", Part("index", 0, 1, B64("뒤"))).Code);
        Assert.Equal("앞", Load(web, "index"));
        Assert.Null(web.Post("uis.store.save", Part("index", 0, 1, B64("뒤"))).Code);
        Assert.Equal("뒤", Load(web, "index"));
    }

    [Fact(DisplayName = "AC-18106.2 정한 이름이 아니면 E-AUTO-PIPE-BAD이고 파일을 만들지 않는다")]
    public void OnlyKnownNames()
    {
        using var rig = new DoorRig();
        foreach (var name in new[] { "pair", "m-2026-13", "m-2026-1", "../people", "people.dat", "PEOPLE", "", "index\n", "quiet" })
        {
            Assert.Equal("E-AUTO-PIPE-BAD", Assert.Throws<HelperException>(() => rig.Store.Save(name, 0, 1, "AAAA")).Code);
            Assert.Equal("E-AUTO-PIPE-BAD", Assert.Throws<HelperException>(() => rig.Store.Load(name)).Code);
        }
        foreach (var name in new[] { "m-2026-12", "people", "rsv", "marks", "index" }) Assert.True(rig.Store.Save(name, 0, 1, "AAAA"));
        Assert.Equal(5, Directory.GetFileSystemEntries(Path.Combine(rig.Temp, "store")).Length);
        // 창구에서는 명령 표가 먼저 막는다
        using var web = rig.Paired();
        Assert.NotNull(web.Post("uis.store.save", Part("pair", 0, 1, "AAAA")).Code);
    }

    [Fact(DisplayName = "AC-18106.2 정한 이름 다섯은 창구의 명령 표도 모두 지난다(rsv는 세 글자)")]
    public void KnownNamesPassTheDoor()
    {
        using var rig = new DoorRig();
        using var web = rig.Paired();
        foreach (var name in new[] { "m-2026-12", "people", "rsv", "marks", "index" })
        {
            Assert.Null(web.Post("uis.store.save", Part(name, 0, 1, B64(name))).Code);
            Assert.Equal(name, Load(web, name));
        }
    }

    [Fact(DisplayName = "AC-18102.4 짝을 확인한 바로 뒤에 [병원 연결 지우기]를 눌러도 하던 저장 · 열쇠 · 표시가 뒤늦게 남지 않는다")]
    public void ForgetBeatsWrite()
    {
        foreach (var late in new Func<DoorClient, DoorAnswer>[]
        {
            web => web.Post("uis.store.save", Part("people", 0, 1, B64(Secret))),
            web => web.Call("uis.key", new JsonObject { ["key"] = new string('a', 64) }),
            web => web.Call("uis.quiet.done", new JsonObject { ["ok"] = true }),
        })
        {
            using var rig = new DoorRig();
            using var web = rig.Paired();
            web.State();
            rig.OnNow = () => Assert.True(rig.Door.Forget());
            Assert.Equal("E-UIS-NOT-PAIRED", late(web).Code);
            Assert.Null(rig.OnNow);
            Assert.Empty(Directory.GetFileSystemEntries(Path.Combine(rig.Temp, "store")));
        }
    }

    [Fact(DisplayName = "AC-18101.2 바쁘다고 거절되는 둘째 연결은 첫 연결이 저장하던 조각을 버리지 않는다")]
    public void RefusedVisitorKeepsParts()
    {
        using var rig = new DoorRig();
        using var web = rig.Paired();
        var data = B64(Secret);
        Assert.Null(web.Post("uis.store.save", Part("people", 0, 2, data.Substring(0, 8))).Code);
        using (var second = rig.Open()) Assert.Contains("E-BRIDGE-BUSY", second.RawText());
        Assert.Null(web.Post("uis.store.save", Part("people", 1, 2, data.Substring(8))).Code);
        Assert.Equal(Secret, Load(web, "people"));
    }

    [Fact(DisplayName = "AC-18106.3 파일이 없으면 null, 못 풀면 E-UIS-STORE")]
    public void MissingAndBroken()
    {
        using var rig = new DoorRig();
        using var web = rig.Paired();
        Assert.Null(Load(web, "marks"));
        web.Post("uis.store.save", Part("marks", 0, 1, B64("표시")));
        rig.Lock.Broken = true;
        Assert.Equal("E-UIS-STORE", web.Code("uis.store.load", new JsonObject { ["name"] = "marks" }));
        // 짝 파일을 못 풀 때도 남의 병원인지 모르므로 새로 맺지 않는다
        Assert.Equal("E-UIS-STORE", web.Code("uis.pair", new JsonObject { ["clinic"] = DoorRig.Clinic }));
    }

    [Fact(DisplayName = "AC-18106.3 진짜 DPAPI(지금 윈도 사용자)로 잠그고 깨진 파일은 E-UIS-STORE")]
    public void RealDpapi()
    {
        var temp = AgentKit.NewTemp();
        try
        {
            var store = new PullStore(temp, new DpapiProtector(Encoding.UTF8.GetBytes(PullStore.Entropy)));
            store.Save("people", 0, 1, B64(Secret));
            var path = Path.Combine(temp, "people.dat");
            var bytes = File.ReadAllBytes(path);
            Assert.DoesNotContain("김가짜환자", Encoding.UTF8.GetString(bytes));
            Assert.Equal(Secret, Encoding.UTF8.GetString(store.Load("people")!));
            // 비트 도우미 저장 파일의 열쇠로는 풀리지 않는다
            Assert.ThrowsAny<System.Security.Cryptography.CryptographicException>(() => new DpapiProtector().Unprotect(bytes));
            bytes[bytes.Length / 2] ^= 1;
            File.WriteAllBytes(path, bytes);
            Assert.Equal("E-UIS-STORE", Assert.Throws<HelperException>(() => store.Load("people")).Code);
        }
        finally
        {
            AgentKit.Wipe(temp);
        }
    }

    [Fact(DisplayName = "AC-18106.4 목록은 이름 · 크기 · 저장 때만이고 짝 파일은 빠진다")]
    public void ListIsBare()
    {
        using var rig = new DoorRig();
        using var web = rig.Paired();
        Assert.Empty(web.Data("uis.store.list").GetProperty("items").EnumerateArray());
        web.Post("uis.store.save", Part("people", 0, 1, B64(Secret)));
        web.Post("uis.store.save", Part("m-2026-11", 0, 1, B64(Secret)));
        var items = web.Data("uis.store.list").GetProperty("items").EnumerateArray().ToList();
        Assert.Equal(new[] { "m-2026-11", "people" }, items.Select(i => i.GetProperty("name").GetString()));
        foreach (var item in items)
        {
            Assert.Equal(new[] { "name", "bytes", "at" }, item.EnumerateObject().Select(p => p.Name));
            Assert.True(item.GetProperty("bytes").GetInt64() > 0);
            Assert.True(DateTimeOffset.TryParse(item.GetProperty("at").GetString(), out _));
        }
    }

    [Fact(DisplayName = "AC-18106.1 이름 하나는 64MiB까지다")]
    public void TooBig()
    {
        Assert.Equal(64 * 1024 * 1024, PullStore.MaxBytes);
        var temp = AgentKit.NewTemp();
        try
        {
            var store = new PullStore(temp, new FlipProtector(), maxBytes: 5);
            Assert.True(store.Save("people", 0, 1, B64("12345")));
            Assert.Equal("E-UIS-STORE", Assert.Throws<HelperException>(() => store.Save("people", 0, 1, B64("123456"))).Code);
            Assert.Equal("12345", Encoding.UTF8.GetString(store.Load("people")!));
        }
        finally
        {
            AgentKit.Wipe(temp);
        }
    }
}
