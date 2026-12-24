using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Precheck.Core.Input;
using Precheck.Core.Phone;
using Precheck.Core.Protocol;
using Precheck.Core.Registration;
using Precheck.Core.Store;
using Precheck.Core.Tests.Bit;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.PhoneAlways;

/// <summary>
/// spec phone-always AC-19705.1 · .3: store.save의 선택 칸 visits(그 진료만 바꾸기). 진짜 명령 표 · Dispatcher에 가짜 암호화를 붙여 메시지로 부른다.
/// 내원번호 · 글은 모두 지어낸 것이다(9로 시작하는 6자리, 가상 글).
/// </summary>
public class WorkStoreVisitsTests
{
    private const string A = "900001";
    private const string B = "900002";
    private const string C = "900003";

    private sealed class Rig : IDisposable
    {
        private readonly TempFolder registrationFolder = new TempFolder();
        private readonly string lockName = @"Local\PrecheckTest." + Guid.NewGuid().ToString("N");
        private readonly RegistrationStore registrations;

        public Rig()
        {
            registrations = new RegistrationStore(registrationFolder.Path, Files.Protector);
            registrations.Save(Synthetic.Registration());
        }

        public Store.StoreRig Files { get; } = new Store.StoreRig();

        /// <summary>연결 하나의 처리기 묶음(청구 탭과 이어 주는 쪽은 저마다 제 것이 있다).</summary>
        public Dispatcher Connect()
        {
            var dispatcher = new Dispatcher(CommandTable.LoadEmbedded());
            StoreCommands.Register(
                dispatcher,
                () => WorkStore.ForRegistered(new StoreFolder(Files.Folder), Files.Protector, registrations, () => Store.StoreRig.Today),
                () => WorkLock.TryAcquire(WorkLock.StoreSaveWait, lockName));
            return dispatcher;
        }

        public static List<JsonElement> Send(Dispatcher dispatcher, string cmd, string argsJson)
        {
            var sink = new ListSink();
            dispatcher.Handle(Encoding.UTF8.GetBytes(Requests.Envelope(cmd, argsJson)), sink);
            return sink.Replies;
        }

        public void Save(object payload, Dispatcher? by = null)
        {
            var reply = Assert.Single(Send(by ?? Connect(), "store.save", JsonSerializer.Serialize(new { payload = JsonSerializer.Serialize(payload) })));
            Assert.Equal("{\"saved\":true}", reply.GetProperty("data").GetRawText());
        }

        public string Error(object payload)
        {
            var reply = Assert.Single(Send(Connect(), "store.save", JsonSerializer.Serialize(new { payload = JsonSerializer.Serialize(payload) })));
            Assert.Equal("error", reply.GetProperty("type").GetString());
            return reply.GetProperty("code").GetString()!;
        }

        public Dictionary<string, string> Field(string name) =>
            Files.Inside(Store.StoreRig.MonthFile).GetProperty(name).EnumerateObject().ToDictionary(p => p.Name, p => p.Value.ToString());

        public void Dispose()
        {
            Files.Dispose();
            registrationFolder.Dispose();
        }
    }

    private static Dictionary<string, string> Map(params string[] pairs)
    {
        var map = new Dictionary<string, string>();
        for (var i = 0; i < pairs.Length; i += 2) map[pairs[i]] = pairs[i + 1];
        return map;
    }

    [Fact(DisplayName = "AC-19705.1 두 곳이 같은 달의 서로 다른 환자를 고쳐 저장하면 둘 다 남는다: 나중에 저장한 쪽의 옛 달 전체가 앞의 글 · 완료 표시를 덮지 않는다")]
    public void DifferentVisitsBothStay()
    {
        using var rig = new Rig();
        var month = Store.StoreRig.Month;
        rig.Save(new { month, drafts = Map(A, "처음 A", B, "처음 B"), done = Map() });

        // 청구 탭은 A를, 이어 주는 쪽은 B를 고쳤다. 둘 다 제가 아는 달 전체를 보낸다
        rig.Save(new { month, drafts = Map(A, "청구 탭 A", B, "처음 B"), done = Map(A, "청구 탭 A"), visits = new[] { A } });
        rig.Save(new { month, drafts = Map(A, "처음 A", B, "폰 B"), done = Map(B, "폰 B"), visits = new[] { B } });

        Assert.Equal(Map(A, "청구 탭 A", B, "폰 B"), rig.Field("drafts"));
        Assert.Equal(Map(A, "청구 탭 A", B, "폰 B"), rig.Field("done"));
    }

    [Fact(DisplayName = "AC-19705.1 같은 환자면 나중에 저장한 글이 남고, 목록에 있는데 값이 없으면 지운다. 목록에 없는 값은 보내도 쓰지 않는다")]
    public void SameVisitLastWinsAndMissingIsRemoved()
    {
        using var rig = new Rig();
        var month = Store.StoreRig.Month;
        rig.Save(new { month, drafts = Map(A, "처음 A", B, "처음 B"), done = Map(A, "처음 A", B, "처음 B") });

        rig.Save(new { month, drafts = Map(A, "나중 A", C, "목록에 없는 C"), done = Map(), visits = new[] { A } });

        Assert.Equal(Map(A, "나중 A", B, "처음 B"), rig.Field("drafts"));
        // 완료 풀기: 목록에 있는데 값이 없으면 지운다
        Assert.Equal(Map(B, "처음 B"), rig.Field("done"));
    }

    [Fact(DisplayName = "AC-19705.1 그 진료에 딸린 열쇠(특정내역 · 상병 · 손으로 씀 · 붙임 기록)도 그 진료 것이다: 함께 바뀌고 함께 지워지며, 다른 진료의 것은 남는다")]
    public void AttachedKeysFollowTheVisit()
    {
        using var rig = new Rig();
        var month = Store.StoreRig.Month;
        rig.Save(new
        {
            month,
            drafts = Map(" note:" + A + "|JS010", "옛 문구", " note:" + A + "|MM080", "지울 문구", " dx:" + B, "M545", " hand:" + B, "1", " note:" + B + "|JS010", "B 문구"),
            done = Map(" appendedFrom:" + A, "앞 글", " appendedFrom:" + B, "B 앞 글"),
        });

        rig.Save(new { month, drafts = Map(A, "새 글", " note:" + A + "|JS010", "새 문구", " dx:" + A, "M546", " dx:" + B, "남의 것"), done = Map(), visits = new[] { A } });

        Assert.Equal(
            Map(A, "새 글", " note:" + A + "|JS010", "새 문구", " dx:" + A, "M546", " dx:" + B, "M545", " hand:" + B, "1", " note:" + B + "|JS010", "B 문구").OrderBy(p => p.Key, StringComparer.Ordinal),
            rig.Field("drafts").OrderBy(p => p.Key, StringComparer.Ordinal));
        Assert.Equal(Map(" appendedFrom:" + B, "B 앞 글"), rig.Field("done"));
    }

    [Fact(DisplayName = "AC-19705.1 앞 글자가 같은 다른 내원번호(900001과 9000010)를 한 진료로 보지 않고, 칸 하나만 보내면 다른 칸은 그대로다")]
    public void LookalikeKeysAndMissingField()
    {
        using var rig = new Rig();
        var month = Store.StoreRig.Month;
        rig.Save(new { month, drafts = Map(A + "0", "다른 진료", " note:" + A + "0|JS010", "다른 문구", A, "A"), done = Map(A, "A") });

        rig.Save(new { month, drafts = Map(), visits = new[] { A } });

        Assert.Equal(Map(A + "0", "다른 진료", " note:" + A + "0|JS010", "다른 문구"), rig.Field("drafts"));
        Assert.Equal(Map(A, "A"), rig.Field("done"));
    }

    [Fact(DisplayName = "AC-19705.1 저장된 달이 없어도 목록의 진료만 쓰고, 수납일지 · 입력 기록 · 연락 · 설정 칸은 visits와 상관없이 지금 그대로다")]
    public void NewMonthAndOtherFields()
    {
        using var rig = new Rig();
        var month = Store.StoreRig.Month;
        rig.Save(new { month, drafts = Map(A, "A", B, "B"), visits = new[] { A } });
        Assert.Equal(Map(A, "A"), rig.Field("drafts"));

        rig.Save(new { month, sunap = Map("2026-10-30", "가상"), visits = new[] { B } });
        Assert.Equal(Map(A, "A"), rig.Field("drafts"));
        Assert.Equal(Map("2026-10-30", "가상"), rig.Field("sunap"));
    }

    [Fact(DisplayName = "AC-19705.3 visits가 없으면 지금처럼 보낸 칸 전체를 바꾼다")]
    public void WithoutVisitsReplacesWhole()
    {
        using var rig = new Rig();
        var month = Store.StoreRig.Month;
        rig.Save(new { month, drafts = Map(A, "A", B, "B"), done = Map(A, "A") });
        rig.Save(new { month, drafts = Map(C, "C") });
        Assert.Equal(Map(C, "C"), rig.Field("drafts"));
        Assert.Equal(Map(A, "A"), rig.Field("done"));
    }

    [Fact(DisplayName = "AC-19705.3 visits는 달 저장에만 쓴다: 달 없이 오거나 빈 목록이면 아무것도 쓰지 않고 E-HELPER-BAD-MESSAGE")]
    public void VisitsNeedMonth()
    {
        using var rig = new Rig();
        Assert.Equal(ErrorCodes.BadMessage, rig.Error(new { contact = Map("a", "b"), visits = new[] { A } }));
        Assert.Equal(ErrorCodes.BadMessage, rig.Error(new { month = Store.StoreRig.Month, drafts = Map(A, "A"), visits = new string[0] }));
        Assert.Equal(ErrorCodes.BadMessage, rig.Error(new { month = Store.StoreRig.Month, visits = new[] { A } }));
        Assert.Empty(rig.Files.Names());
    }

    [Fact(DisplayName = "AC-19705.1 AC-19703.4 두 연결이 같은 달 파일을 한꺼번에 읽고 써도 저장이 하나도 빠지지 않고 읽기가 깨지지 않는다")]
    public async Task ConcurrentSavesAndLoads()
    {
        using var rig = new Rig();
        var month = Store.StoreRig.Month;
        rig.Save(new { month, drafts = Map(), done = Map() });
        const int Each = 30;
        var problems = new List<string>();

        void Writer(string head)
        {
            var mine = rig.Connect();
            for (var i = 0; i < Each; i++)
            {
                var key = head + i.ToString("00");
                try
                {
                    rig.Save(new { month, drafts = Map(key, "글"), visits = new[] { key } }, mine);
                }
                catch (Exception e)
                {
                    lock (problems) problems.Add(e.GetType().Name);
                }
            }
        }

        var stop = false;
        void Reader()
        {
            var mine = rig.Connect();
            while (!Volatile.Read(ref stop))
            {
                var replies = Rig.Send(mine, "store.load", "{\"months\":[\"" + month + "\"]}");
                if (replies[replies.Count - 1].GetProperty("type").GetString() != "end")
                {
                    lock (problems) problems.Add("load " + replies[0].GetRawText());
                }
            }
        }

        var reading = Task.Run(Reader);
        await Task.WhenAll(Task.Run(() => Writer("90001")), Task.Run(() => Writer("90002")));
        Volatile.Write(ref stop, true);
        await reading;

        Assert.Empty(problems);
        Assert.Equal(Each * 2, rig.Field("drafts").Count);
    }
}

/// <summary>
/// spec phone-always REQ-19704(도우미 부분) · AC-19701.6: phone.host · phone.hostSay의 자리 검사 · say 검사 · 답 모양과 켬 표시 파일.
/// 켜고 끄는 차례(PhoneHostAgent)는 Precheck.Windows.Tests가 본다.
/// </summary>
public class PhoneHostCommandsTests
{
    private const string Link = "0b7f1a52-3c4d-4e5f-8a6b-7c8d9e0f1a2b";
    private const string GoodSay =
        "{\"v\":1,\"devices\":[{\"link\":\"" + Link + "\",\"label\":\"Android 폰\",\"pairedAt\":\"2026-12-24T01:02:03.004Z\",\"seen\":null}],"
        + "\"wait\":false,\"adding\":false,\"run\":{\"day\":\"2026-12-23\",\"total\":3,\"stopping\":false},\"erp\":{\"from\":\"2026-12-01\",\"to\":\"2026-12-02\"},\"working\":true,\"code\":\"E-PHONE-BUSY\"}";

    private sealed class FakeHost : IPhoneHost
    {
        public List<string> Asked { get; } = new List<string>();
        public PhoneHostView View { get; set; } = new PhoneHostView(false, PhoneHostPhase.Off, null, null, null);
        public PhoneHostReply Reply { get; set; } = new PhoneHostReply(false, new HostOrder[0]);
        public HostSay? Said { get; private set; }

        public PhoneHostView Do(string what, string? link)
        {
            Asked.Add(what + (link == null ? "" : " " + link));
            return View;
        }

        public PhoneHostReply Say(object seat, bool loggedIn, HostSay say)
        {
            Asked.Add("say " + (loggedIn ? "ok" : "needed"));
            Said = say;
            return Reply;
        }

        public bool MayPair(object seat) => true;

        public bool MustStop(object seat) => false;
    }

    private static JsonElement Send(IPhoneHost? host, object? seat, string cmd, string argsJson)
    {
        var dispatcher = new Dispatcher(CommandTable.LoadEmbedded());
        PhoneHostCommands.Register(dispatcher, host, seat);
        var sink = new ListSink();
        dispatcher.Handle(Encoding.UTF8.GetBytes(Requests.Envelope(cmd, argsJson)), sink);
        return Assert.Single(sink.Replies);
    }

    private static string Code(JsonElement reply)
    {
        Assert.Equal("error", reply.GetProperty("type").GetString());
        return reply.GetProperty("code").GetString()!;
    }

    private static string Data(JsonElement reply)
    {
        Assert.Equal("result", reply.GetProperty("type").GetString());
        return reply.GetProperty("data").GetRawText();
    }

    private static string SayArgs(string say, string login = "ok") => "{\"login\":\"" + login + "\",\"say\":" + say + "}";

    [Fact(DisplayName = "AC-19704.3 알리는 명령은 폰 자리에서만, 시키는 명령은 사람 자리에서만 받는다. 확장으로 이은 도우미는 둘 다 모르는 명령이다")]
    public void SeatRules()
    {
        var host = new FakeHost();
        var seat = new object();
        Assert.Equal(ErrorCodes.Rejected, Code(Send(host, null, "phone.hostSay", SayArgs(GoodSay))));
        Assert.Equal(ErrorCodes.Rejected, Code(Send(host, seat, "phone.host", "{\"do\":\"state\"}")));
        Assert.Equal(ErrorCodes.UnknownCommand, Code(Send(null, null, "phone.host", "{\"do\":\"on\"}")));
        Assert.Equal(ErrorCodes.UnknownCommand, Code(Send(null, null, "phone.hostSay", SayArgs(GoodSay))));
        Assert.Empty(host.Asked);
    }

    [Fact(DisplayName = "AC-19704.2 카드가 시키는 일은 정해 둔 아홉 가지이고, 끊기(unpair)는 짝 번호가 있어야 한다. 답은 on · phase · say · age · code 다섯 칸이다")]
    public void HostOrders()
    {
        var host = new FakeHost { View = new PhoneHostView(true, PhoneHostPhase.Up, HostSay.Read(Json.Parse(GoodSay)), 4, null) };
        foreach (var what in new[] { "state", "on", "login", "cancelLogin", "close", "pair", "cancelPair", "stop" }) Data(Send(host, null, "phone.host", "{\"do\":\"" + what + "\"}"));
        Data(Send(host, null, "phone.host", "{\"do\":\"unpair\",\"link\":\"" + Link + "\"}"));
        Assert.Equal(new[] { "state", "on", "login", "cancelLogin", "close", "pair", "cancelPair", "stop", "unpair " + Link }, host.Asked);

        Assert.Equal(ErrorCodes.BadMessage, Code(Send(host, null, "phone.host", "{\"do\":\"unpair\"}")));
        Assert.Equal(ErrorCodes.BadMessage, Code(Send(host, null, "phone.host", "{\"do\":\"restart\"}")));
        Assert.Equal(9, host.Asked.Count);

        Assert.Equal("{\"on\":true,\"phase\":\"up\",\"say\":" + GoodSay + ",\"age\":4,\"code\":null}", Data(Send(host, null, "phone.host", "{\"do\":\"state\"}")));
        host.View = new PhoneHostView(false, PhoneHostPhase.Off, null, null, "E-PHONE-HOST");
        Assert.Equal("{\"on\":false,\"phase\":\"off\",\"say\":null,\"age\":null,\"code\":\"E-PHONE-HOST\"}", Data(Send(host, null, "phone.host", "{\"do\":\"state\"}")));
        Assert.Equal(new[] { "off", "login", "starting", "up", "lost" }, new[] { PhoneHostPhase.Off, PhoneHostPhase.Login, PhoneHostPhase.Starting, PhoneHostPhase.Up, PhoneHostPhase.Lost });
    }

    [Fact(DisplayName = "AC-19704.2 이어 주는 쪽이 받는 답은 window와 시킨 일뿐이고, 끊기에만 짝 번호가 붙는다")]
    public void SayReply()
    {
        var host = new FakeHost { Reply = new PhoneHostReply(true, new[] { new HostOrder(HostOrder.Unpair, Link), new HostOrder(HostOrder.SignOut), new HostOrder(HostOrder.Close) }) };
        Assert.Equal("{\"window\":true,\"do\":[{\"k\":\"unpair\",\"link\":\"" + Link + "\"},{\"k\":\"signOut\"},{\"k\":\"close\"}]}",
            Data(Send(host, new object(), "phone.hostSay", SayArgs(GoodSay, "needed"))));
        Assert.Equal(new[] { "say needed" }, host.Asked);
    }

    [Fact(DisplayName = "AC-19704.3 알리는 것은 기기 이름 · 이은 날 · 마지막 연락 · 넣는 날짜와 수 · 오류 번호뿐이다: 모르는 칸은 어느 깊이든 버리고 아는 칸만 카드에 돌려준다")]
    public void UnknownFieldsDropped()
    {
        var dirty = GoodSay.Replace("\"wait\":false", "\"name\":\"가상환자01\",\"wait\":false")
            .Replace("\"seen\":null}", "\"seen\":null,\"memo\":\"가상환자01 메모\"}")
            .Replace("\"total\":3", "\"chart\":\"900001\",\"total\":3")
            .Replace("\"to\":\"2026-12-02\"", "\"to\":\"2026-12-02\",\"who\":[\"가상환자01\"]");
        var host = new FakeHost();
        Data(Send(host, new object(), "phone.hostSay", SayArgs(dirty)));
        Assert.Equal(GoodSay, host.Said!.Json.GetRawText());
        Assert.True(host.Said.IsBusy);
    }

    [Theory(DisplayName = "AC-19704.3 say의 칸 · 종류 · 모양이 틀리면 E-HELPER-BAD-MESSAGE이고 아무것도 넘기지 않는다")]
    [InlineData("\"v\":1", "\"v\":2")]
    [InlineData("\"v\":1,", "")]
    [InlineData("\"wait\":false", "\"wait\":\"가상환자01\"")]
    [InlineData("\"adding\":false", "\"adding\":0")]
    [InlineData("\"working\":true", "\"working\":null")]
    [InlineData("\"total\":3", "\"total\":-1")]
    [InlineData("\"total\":3", "\"total\":\"3\"")]
    [InlineData("\"day\":\"2026-12-23\"", "\"day\":\"2026-02-30\"")]
    [InlineData("\"day\":\"2026-12-23\"", "\"day\":\"가상환자01\"")]
    [InlineData("\"erp\":{\"from\":\"2026-12-01\",\"to\":\"2026-12-02\"}", "\"erp\":\"가상환자01\"")]
    [InlineData("\"code\":\"E-PHONE-BUSY\"", "\"code\":\"가상환자01\"")]
    [InlineData("\"seen\":null", "\"seen\":\"어제\"")]
    [InlineData("2026-12-24T01:02:03.004Z", "2026-12-24T25:02:03.004Z")]
    [InlineData("0b7f1a52", "0B7F1A52")]
    [InlineData("Android 폰", "")]
    [InlineData("Android 폰", "스물한글자가넘는이름은기기이름이아니다가상환자")]
    [InlineData("Android 폰", "두\\n줄")]
    public void BadSay(string from, string to)
    {
        var host = new FakeHost();
        Assert.Contains(from, GoodSay);
        Assert.Equal(ErrorCodes.BadMessage, Code(Send(host, new object(), "phone.hostSay", SayArgs(GoodSay.Replace(from, to)))));
        Assert.Empty(host.Asked);
    }

    [Fact(DisplayName = "AC-19704.3 say는 4,000자까지이고 기기는 20개까지다. 기기 20개는 들어간다")]
    public void SayLimits()
    {
        string Device(int i) => "{\"link\":\"" + Link.Substring(0, 34) + i.ToString("00") + "\",\"label\":\"스무글자까지되는기기이름이라이만큼이에요\",\"pairedAt\":\"2026-12-24T01:02:03.004Z\",\"seen\":\"2026-12-24T01:02:03.004Z\"}";
        string With(int devices, string more = "") => "{\"v\":1,\"devices\":[" + string.Join(",", Enumerable.Range(0, devices).Select(Device)) + "],\"wait\":false,\"adding\":false,\"run\":null,\"erp\":null,\"working\":false,\"code\":null" + more + "}";
        Assert.False(HostSay.Read(Json.Parse(With(20))).IsBusy);
        Assert.Throws<HelperException>(() => HostSay.Read(Json.Parse(With(21))));
        Assert.Throws<HelperException>(() => HostSay.Read(Json.Parse(With(1, ",\"x\":\"" + new string('가', HostSay.MaxLength) + "\""))));
        Assert.Equal(4000, HostSay.MaxLength);
    }

    [Fact(DisplayName = "AC-19701.6 켬 표시는 도우미 data 폴더의 phone-always.dat에 있다: 다시 열어도 켬과 브라우저가 그대로이고, 끄면 꺼짐이다. 깨진 파일은 꺼짐과 가려진다")]
    public void StateFile()
    {
        using var folder = new TempFolder();
        PhoneHostStateStore Open() => new PhoneHostStateStore(folder.Path, new FakeProtector());
        Assert.Equal(PhoneHostSaved.None, Open().Load().Saved);

        Open().Save(PhoneHostState.TurnedOn("edge"));
        var back = Open().Load();
        Assert.Equal(PhoneHostSaved.On, back.Saved);
        Assert.Equal("edge", back.Browser);
        Assert.Equal("phone-always.dat", PhoneHostStateStore.FileName);

        Open().Save(PhoneHostState.TurnedOff);
        Assert.Equal(PhoneHostSaved.Off, Open().Load().Saved);

        var file = System.IO.Path.Combine(folder.Path, PhoneHostStateStore.FileName);
        foreach (var path in System.IO.Directory.GetFiles(folder.Path)) System.IO.File.WriteAllText(path, "깨짐");
        Assert.True(System.IO.File.Exists(file));
        Assert.Equal(PhoneHostSaved.Broken, Open().Load().Saved);
    }
}

/// <summary>AC-19703.4: 비트 로그인 기억(claim.month)은 폰 자리끼리 이어지고, 사람 연결끼리는 지금처럼 따로다.</summary>
public class SharedStatsLoginTests
{
    private sealed class CountingLogin : Precheck.Core.Bit.IVendorLogin
    {
        public int Asked { get; private set; }

        public Precheck.Core.Bit.VendorUser? Login(string installPath) => new Precheck.Core.Bit.VendorUser("SYN" + (++Asked), "20261224");
    }

    [Fact(DisplayName = "AC-19702.1 사람이 비트에 로그인해 두었으면 폰 자리는 다시 묻지 않는다. 거꾸로 사람 연결은 지금처럼 저마다 묻는다")]
    public void PersonLoginServesPhone()
    {
        var login = new CountingLogin();
        var phone = new Precheck.Core.Claim.StatsLogin();
        var person = new Precheck.Core.Claim.StatsLogin(phone);
        Assert.Equal("SYN1", person.Ensure(login, @"C:\A").UserId);
        Assert.Equal("SYN1", phone.Ensure(login, @"C:\A").UserId);
        Assert.Equal(1, login.Asked);

        // 새 사람 연결은 제 기억이 없으니 묻고, 폰 쪽은 새 로그인으로 바뀐다
        Assert.Equal("SYN2", new Precheck.Core.Claim.StatsLogin(phone).Ensure(login, @"C:\A").UserId);
        Assert.Equal("SYN2", phone.Ensure(login, @"C:\A").UserId);
        // 앞 사람의 로그인을 잊어도 폰 쪽의 새 기억은 남는다
        person.Forget();
        Assert.Equal("SYN2", phone.Ensure(login, @"C:\A").UserId);
        // 다른 설치면 다시 묻는다
        Assert.Equal("SYN3", phone.Ensure(login, @"C:\B").UserId);
        Assert.Equal(3, login.Asked);
    }

    [Fact(DisplayName = "AC-19702.1 통계 권한이 없는 등 못 쓰는 로그인을 사람 쪽이 잊으면 폰 쪽에 나눠 준 그 로그인도 잊는다")]
    public void RejectedLoginForgottenOnBoth()
    {
        var login = new CountingLogin();
        var phone = new Precheck.Core.Claim.StatsLogin();
        var person = new Precheck.Core.Claim.StatsLogin(phone);
        person.Ensure(login, @"C:\A");
        person.Forget();
        Assert.Equal("SYN2", phone.Ensure(login, @"C:\A").UserId);
    }
}
