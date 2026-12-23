using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using Precheck.Core.Erp;
using Precheck.Core.Phone;
using Precheck.Core.Protocol;
using Precheck.Core.Tests.Bit;
using Precheck.Core.Tests.Erp;
using Precheck.Core.Tests.Input;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Phone;

/// <summary>창 맡은 도우미 쪽 가짜: 무엇을 시켰는지 적고 정한 답을 준다.</summary>
internal sealed class FakeFiller : IErpFiller
{
    public List<string> Asked { get; } = new List<string>();
    public List<string> Jobs { get; } = new List<string>();
    public string? Blocked { get; set; }
    public ErpOpenResult Result { get; set; } = ErpOpenResult.Opened("chrome");
    public FillStatus? Now { get; set; } = FillStatus.None;
    public bool Reached { get; set; } = true;

    /// <summary>창을 여는 때에 부른다(그때 파일에 무엇이 남아 있나 본다).</summary>
    public Action? Filling { get; set; }

    public string? Probe()
    {
        Asked.Add("probe");
        return Blocked;
    }

    public ErpOpenResult Fill(string jobJson)
    {
        Asked.Add("fill");
        Jobs.Add(jobJson);
        Filling?.Invoke();
        return Result;
    }

    public FillStatus? State()
    {
        Asked.Add("state");
        return Now;
    }

    public bool Stop()
    {
        Asked.Add("stop");
        return Reached;
    }
}

/// <summary>폰 짝 하나 + 폰 서명기 + 시계 + 가짜 창. erp.fill을 보낸다.</summary>
internal sealed class PhoneErpRig : IDisposable
{
    public const string Link = PhoneCryptoTests.Link;
    private static readonly CommandTable Table = CommandTable.LoadEmbedded();
    private int nonces;

    public PhoneErpRig()
    {
        Now = DateTimeOffset.FromUnixTimeMilliseconds(1766400000000);
        Links.Save(new PhoneLink(Link, Signer.PublicKey, "Android 폰", Now.AddDays(-1), Synthetic.Institution));
        Approvals = new RemoteApprovals(Links, () => Now);
    }

    private PhoneRig Phone { get; } = new PhoneRig();
    public PhoneLinkStore Links => Phone.Links;
    public PhoneSigner Signer { get; } = PhoneSigner.Create();
    public DateTimeOffset Now { get; set; }
    public RemoteApprovals Approvals { get; set; }
    public FakeFiller Filler { get; } = new FakeFiller();
    public List<string> Log { get; } = new List<string>();
    public string? Institution { get; set; } = Synthetic.Institution;

    /// <summary>다른 도우미가 비트에 입력하는 중(일 잠금을 못 잡음).</summary>
    public bool Working { get; set; }

    private sealed class Held : IDisposable
    {
        private readonly Action free;

        public Held(Action free) => this.free = free;

        public void Dispose() => free();
    }

    private IDisposable? TryLock()
    {
        Filler.Asked.Add("lock");
        return Working ? null : new Held(() => Filler.Asked.Add("free"));
    }

    public string NextNonce() => Convert.ToBase64String(BitConverter.GetBytes((long)++nonces).Concat(new byte[8]).ToArray());

    /// <summary>폰이 job 글에 서명해 보낸 것. 하나씩 바꿔 끼워 본다.</summary>
    public string Args(string? job = null, string? signed = null, long? at = null, string? nonce = null, string? institution = null, string? link = null, PhoneSigner? signer = null)
    {
        job ??= Jobs.Json();
        var when = (at ?? Now.ToUnixTimeMilliseconds()).ToString(CultureInfo.InvariantCulture);
        nonce ??= NextNonce();
        var sig = (signer ?? Signer).Sign(RemoteSignature.ErpText(Link, institution ?? Synthetic.Institution, when, nonce, signed ?? job));
        return JsonSerializer.Serialize(new { job, link = link ?? Link, at = when, nonce, sig });
    }

    public JsonElement Send(string cmd, string args)
    {
        var dispatcher = new Dispatcher(Table, (name, code) => Log.Add(name + " " + code));
        ErpFillCommands.Register(dispatcher, Filler, Approvals, () => Institution, TryLock);
        var sink = new ListSink();
        dispatcher.Handle(Encoding.UTF8.GetBytes(Requests.Envelope(cmd, args)), sink);
        return Assert.Single(sink.Replies);
    }

    /// <summary>erp.fill의 끝: 오류 번호, 열렸으면 null.</summary>
    public string? Fill(string args)
    {
        var reply = Send("erp.fill", args);
        return reply.GetProperty("type").GetString() == "error" ? reply.GetProperty("code").GetString() : null;
    }

    public long? LastAt => new PhoneLinkStore(Phone.Folder, new FakeProtector()).Find(Link)?.LastAt;

    public void Dispose()
    {
        Signer.Dispose();
        Phone.Dispose();
    }
}

/// <summary>도우미가 폰 승인을 다시 보고 ERP 창을 열기까지(spec phone-erp REQ-19403 · 19404, design.md 3 · 4절).</summary>
public class PhoneErpApprovalTests
{
    // 웹과 같이 쓰는 시험 값(지어낸 병원 · 숫자)
    private const string VecLink = "6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5";
    private const string VecInstitution = "12345678";
    private const string VecAt = "1766400000000";
    private const string VecNonce = "AAECAwQFBgcICQoLDA0ODw==";
    private const string VecJob = "{\"v\":1,\"id\":\"perp-vec-1\",\"hospital\":\"샘플정형외과의원\",\"source\":\"bit\",\"madeAt\":1766399990000,"
        + "\"cells\":[{\"j\":1,\"box\":\"환자현황\",\"row\":\"신환\"},{\"j\":2,\"field\":\"예약 부도\"}],"
        + "\"days\":[{\"date\":\"2025-12-22\",\"zero\":false,\"values\":[\"12\",null]}]}";
    private const string VecHex = "dc641ff0d8957a346f87824dd3ecea28da09962da4caa8764c0057840dcd3505";
    private const string VecPub = "BPvN42Q1N1Oq9TpfDFfiFqbPTud9rZ9YjvOwNNl7aKyezF+eyp6vkByCZk8xuBNOHzmslYejSsJt+uAxtJcyA1E=";
    private const string VecSig = "SBc9PQxlvwOnEs1Yqy7sssQLPHvdAVhGrJ8p4j3eguFFJIEK13OvrNSdzumzsIWoigLNDGLADgc4kS0ylvrAgQ==";

    private static string Job(string source = "bit", params string[] dates) =>
        "{\"v\":1,\"id\":\"job-1\",\"hospital\":\"" + Jobs.Hospital + "\",\"source\":\"" + source + "\",\"madeAt\":1766399990000,\"cells\":[{\"j\":1,\"box\":\"환자현황\",\"row\":\"신환\"}],\"days\":["
        + string.Join(",", dates.Select(d => "{\"date\":\"" + d + "\",\"zero\":false,\"values\":[\"98765\"]}")) + "]}";

    private static string[] Days(int count) =>
        Enumerable.Range(0, count).Select(n => new DateTime(2025, 11, 10).AddDays(n).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)).ToArray();

    // ---- AC-19403.4 승인 -------------------------------------------------------------------------------

    [Fact(DisplayName = "AC-19403.4 서명 글은 머리 ssk-phone-erp/1 · 짝 · 기관기호 · 때 · 한 번 값 · 쪽지 글 해시이고, 웹이 만든 시험 서명이 그대로 맞는다(글이 한 글자만 달라도 틀림)")]
    public void Vector()
    {
        var text = RemoteSignature.ErpText(VecLink, VecInstitution, VecAt, VecNonce, VecJob);
        Assert.Equal("ssk-phone-erp/1\n" + VecLink + "\n" + VecInstitution + "\n" + VecAt + "\n" + VecNonce + "\n" + VecHex, text);
        Assert.True(RemoteSignature.Verify(VecPub, text, VecSig));
        Assert.False(RemoteSignature.Verify(VecPub, RemoteSignature.ErpText(VecLink, VecInstitution, VecAt, VecNonce, VecJob.Replace("\"12\"", "\"13\"")), VecSig));
        Assert.False(RemoteSignature.Verify(VecPub, RemoteSignature.ErpText(VecLink, "12345679", VecAt, VecNonce, VecJob), VecSig));
        Assert.NotNull(FillJobCheck.Read(VecJob));
    }

    [Fact(DisplayName = "AC-19403.4 맞는 승인이면 받은 쪽지를 다시 써서 창에 한 번 넘기고 {v:1, started:true, browser}로 답한다. 받은 때는 창을 열기 전에 파일에 남아 있다")]
    public void Opens()
    {
        using var rig = new PhoneErpRig();
        long? seen = null;
        rig.Filler.Filling = () => seen = rig.LastAt;
        // 폰이 서명한 글은 받은 글 그대로다: 빈칸이 있어도 그 글로 서명을 보고, 창에는 다시 쓴 글을 넘긴다
        var spaced = Jobs.Json().Replace(",\"id\"", " , \"id\"");

        var reply = rig.Send("erp.fill", rig.Args(job: spaced));

        Assert.Equal("result", reply.GetProperty("type").GetString());
        Assert.Equal("{\"v\":1,\"started\":true,\"browser\":\"chrome\"}", reply.GetProperty("data").GetRawText());
        Assert.Equal(new[] { FillJobCheck.Read(Jobs.Json())! }, rig.Filler.Jobs);
        // 비트 입력과 겹치지 않게 일 잠금을 잡아 창에 넘길 때까지 쥔다(AC-19403.6)
        Assert.Equal(new[] { "probe", "lock", "fill", "free" }, rig.Filler.Asked);
        Assert.Equal(rig.Now.ToUnixTimeMilliseconds(), seen);
        Assert.Equal(new[] { "erp.fill " }, rig.Log);
    }

    [Fact(DisplayName = "AC-19403.4 짝이 없거나 · 등록이 없거나 · 다른 병원에서 지은 짝이면 E-PHONE-NOT-PAIRED이고 창을 열지 않는다. 다른 병원 짝은 지우고, 등록을 못 읽은 때는 지우지 않는다")]
    public void NotPaired()
    {
        using var rig = new PhoneErpRig();
        Assert.Equal("E-PHONE-NOT-PAIRED", rig.Fill(rig.Args(link: "00000000-0000-4000-8000-000000000000")));
        rig.Institution = null;
        Assert.Equal("E-PHONE-NOT-PAIRED", rig.Fill(rig.Args()));
        Assert.NotNull(rig.Links.Find(PhoneErpRig.Link));
        rig.Institution = "99999999";
        Assert.Equal("E-PHONE-NOT-PAIRED", rig.Fill(rig.Args(institution: "99999999")));
        Assert.Null(rig.Links.Find(PhoneErpRig.Link));
        Assert.Empty(rig.Filler.Asked);
    }

    [Fact(DisplayName = "AC-19403.4 서명한 글과 받은 글이 다르거나(값 하나 · 빈칸 하나) 다른 열쇠 · 다른 기관기호로 서명했으면 E-PHONE-SIGN이고 창을 열지 않으며 때도 남기지 않는다")]
    public void WrongSignature()
    {
        using var rig = new PhoneErpRig();
        using var other = PhoneSigner.Create();
        foreach (var args in new[]
        {
            rig.Args(signed: Jobs.Json().Replace("98765", "98766")),
            rig.Args(signed: Jobs.Json() + " "),
            rig.Args(signer: other),
            rig.Args(institution: "99999999"),
        })
        {
            Assert.Equal("E-PHONE-SIGN", rig.Fill(args));
        }
        Assert.Empty(rig.Filler.Asked);
        Assert.Null(rig.LastAt);
    }

    [Fact(DisplayName = "AC-19403.4 PC 시계와 10분 넘게 다르면 E-PHONE-SIGN, 꼭 10분은 받는다")]
    public void Skew()
    {
        using var rig = new PhoneErpRig();
        var now = rig.Now.ToUnixTimeMilliseconds();
        Assert.Equal("E-PHONE-SIGN", rig.Fill(rig.Args(at: now - 600_001)));
        Assert.Equal("E-PHONE-SIGN", rig.Fill(rig.Args(at: now + 600_001)));
        Assert.Empty(rig.Filler.Asked);
        Assert.Null(rig.Fill(rig.Args(at: now - 600_000)));
        Assert.Null(rig.Fill(rig.Args(at: now + 600_000)));
    }

    [Fact(DisplayName = "AC-19403.4 같은 승인을 두 번 쓰지 못한다: 그 짝의 앞 승인보다 늦어야 하고, 도우미가 다시 켜져도(파일) 그렇다")]
    public void OnlyOnce()
    {
        using var rig = new PhoneErpRig();
        var args = rig.Args();
        Assert.Null(rig.Fill(args));
        Assert.Equal("E-PHONE-SIGN", rig.Fill(args));
        rig.Approvals = new RemoteApprovals(rig.Links, () => rig.Now);
        Assert.Equal("E-PHONE-SIGN", rig.Fill(args));
        Assert.Equal("E-PHONE-SIGN", rig.Fill(rig.Args(at: rig.Now.ToUnixTimeMilliseconds() - 1)));
        Assert.Single(rig.Filler.Jobs);
        Assert.Null(rig.Fill(rig.Args(at: rig.Now.ToUnixTimeMilliseconds() + 1)));
    }

    [Fact(DisplayName = "AC-19403.4 청구메모 승인과 섞이지 않는다: 청구메모 서명으로 ERP를 채울 수 없고, ERP 서명으로 청구메모를 넣을 수 없다. 때는 한 줄로 늦어지기만 한다(진행 중인 메모 묶음은 이어 받는다)")]
    public void NotMixed()
    {
        using var rig = new PhoneErpRig();
        var at = rig.Now.ToUnixTimeMilliseconds();
        var when = at.ToString(CultureInfo.InvariantCulture);
        var people = RemoteRig.People(2);
        var all = people.Select(ItemHash.Pair).ToList();
        var job = Jobs.Json();

        // 청구메모 승인 서명(짝 글 자리에 쪽지 글을 넣어도)으로 erp.fill
        var nonce = rig.NextNonce();
        var memoSig = rig.Signer.Approve(PhoneErpRig.Link, Synthetic.Institution, at, nonce, new[] { job });
        Assert.Equal("E-PHONE-SIGN", rig.Fill(JsonSerializer.Serialize(new { job, link = PhoneErpRig.Link, at = when, nonce, sig = memoSig })));

        // ERP 서명으로 청구메모 묶음
        var erpSig = rig.Signer.Sign(RemoteSignature.ErpText(PhoneErpRig.Link, Synthetic.Institution, when, nonce, string.Join("\n", all)));
        var wrong = Assert.Throws<HelperException>(() =>
            rig.Approvals.Check(new RemoteRequest(PhoneErpRig.Link, when, nonce, erpSig, all, 0, 2), Synthetic.Institution, people.Take(1).ToList()));
        Assert.Equal("E-PHONE-SIGN", wrong.Code);
        Assert.Null(rig.LastAt);

        // 메모 묶음이 도는 중: 그보다 늦은 때만 받고, 받은 뒤에도 묶음은 이어진다
        var memo = rig.Signer.Approve(PhoneErpRig.Link, Synthetic.Institution, at, nonce, all);
        rig.Approvals.Check(new RemoteRequest(PhoneErpRig.Link, when, nonce, memo, all, 0, 2), Synthetic.Institution, people.Take(1).ToList());
        Assert.Equal("E-PHONE-SIGN", rig.Fill(rig.Args(at: at)));
        Assert.Null(rig.Fill(rig.Args(at: at + 5)));
        rig.Approvals.Check(new RemoteRequest(PhoneErpRig.Link, when, nonce, memo, all, 1, 2), Synthetic.Institution, people.Skip(1).ToList());

        // ERP 승인보다 이른 새 메모 승인은 막힌다
        var early = rig.NextNonce();
        var earlyAt = (at + 3).ToString(CultureInfo.InvariantCulture);
        var late = Assert.Throws<HelperException>(() => rig.Approvals.Check(
            new RemoteRequest(PhoneErpRig.Link, earlyAt, early, rig.Signer.Approve(PhoneErpRig.Link, Synthetic.Institution, at + 3, early, all), all, 0, 2),
            Synthetic.Institution, people.Take(1).ToList()));
        Assert.Equal("E-PHONE-SIGN", late.Code);
    }

    [Fact(DisplayName = "AC-19403.4 때를 파일에 남기지 못하면 창을 열지 않는다")]
    public void CannotKeep()
    {
        using var rig = new PhoneErpRig();
        var args = rig.Args();
        // 다른 프로그램이 짝 파일을 붙잡고 있어 바꿔 쓰지 못한다
        using (new FileStream(rig.Links.FilePath, FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            Assert.Equal("E-STORE-FAILED", rig.Fill(args));
        }
        Assert.DoesNotContain("fill", rig.Filler.Asked);
    }

    // ---- AC-19403.5 쪽지 -------------------------------------------------------------------------------

    [Fact(DisplayName = "AC-19403.5 쪽지가 아니거나 의사랑 쪽지거나 31일이 넘으면(날 수 · 첫 날부터 끝 날까지) 서명이 맞아도 E-ERP-JOB이고 창을 열지 않는다")]
    public void OnlyShortBitJobs()
    {
        using var rig = new PhoneErpRig();
        foreach (var job in new[]
        {
            "{}", "쪽지", "{\"v\":1}", Job("uisarang", "2025-12-22"), Job("bit", Days(32)), Job("bit", "2025-11-01", "2025-12-02"),
        })
        {
            Assert.Equal("E-ERP-JOB", rig.Fill(rig.Args(job: job)));
        }
        Assert.Empty(rig.Filler.Asked);
        Assert.Null(rig.LastAt);

        Assert.Null(rig.Fill(rig.Args(job: Job("bit", Days(31)))));
        rig.Now = rig.Now.AddSeconds(1);
        Assert.Null(rig.Fill(rig.Args(job: Job("bit", "2025-11-01", "2025-12-01"))));
    }

    // ---- AC-19404 명령 셋 ------------------------------------------------------------------------------

    [Theory(DisplayName = "AC-19404.4 AC-19404.7 이미 채우는 중 · 앞 판이 맡은 창이면 그 번호로 답하고 승인 때를 쓰지 않는다(끝난 뒤 같은 승인으로 다시 됨)")]
    [InlineData("E-ERP-BUSY")]
    [InlineData("E-ERP-WINDOW")]
    [InlineData("E-ERP-OPEN")]
    public void BlockedBeforeMark(string code)
    {
        using var rig = new PhoneErpRig();
        rig.Filler.Blocked = code;
        var args = rig.Args();
        Assert.Equal(code, rig.Fill(args));
        Assert.Equal(new[] { "probe" }, rig.Filler.Asked);
        Assert.Null(rig.LastAt);
        rig.Filler.Blocked = null;
        Assert.Null(rig.Fill(args));
    }

    [Fact(DisplayName = "AC-19403.6 다른 도우미가 비트에 입력하는 중이면(일 잠금) E-BRIDGE-BUSY이고 창을 열지 않으며 승인 때를 쓰지 않는다. 끝난 뒤 같은 승인으로 다시 된다")]
    public void WaitsForBitInput()
    {
        using var rig = new PhoneErpRig { Working = true };
        var args = rig.Args();
        Assert.Equal("E-BRIDGE-BUSY", rig.Fill(args));
        Assert.Equal(new[] { "probe", "lock" }, rig.Filler.Asked);
        Assert.Null(rig.LastAt);
        rig.Working = false;
        Assert.Null(rig.Fill(args));
        // 창을 못 열었어도, 승인이 틀렸어도 잠금은 놓는다
        rig.Filler.Asked.Clear();
        rig.Now = rig.Now.AddSeconds(1);
        rig.Filler.Result = ErpOpenResult.Failed("E-ERP-OPEN");
        Assert.Equal("E-ERP-OPEN", rig.Fill(rig.Args()));
        Assert.Equal("free", rig.Filler.Asked.Last());
        rig.Filler.Asked.Clear();
        Assert.Equal("E-PHONE-SIGN", rig.Fill(args));
        Assert.DoesNotContain("lock", rig.Filler.Asked);
    }

    [Theory(DisplayName = "AC-19404.4 AC-19404.7 창을 여는 사이에 막힌 번호도 그대로 답하고, 모르는 글자는 E-ERP-OPEN이다")]
    [InlineData("E-ERP-BUSY", "E-ERP-BUSY")]
    [InlineData("E-ERP-WINDOW", "E-ERP-WINDOW")]
    [InlineData("E-ERP-NO-BROWSER", "E-ERP-NO-BROWSER")]
    [InlineData("E-OTHER", "E-ERP-OPEN")]
    public void FailsOpening(string code, string expected)
    {
        using var rig = new PhoneErpRig();
        rig.Filler.Result = ErpOpenResult.Failed(code);
        Assert.Equal(expected, rig.Fill(rig.Args()));
        Assert.Equal(new[] { "erp.fill " + expected }, rig.Log);
    }

    [Fact(DisplayName = "AC-19404.2 erp.fillState는 창의 상태를 그대로 주고(없으면 none), 닿지 못하면 E-ERP-OPEN이다. AC-19404.3 erp.fillStop은 {v:1, ok:true}")]
    public void StateAndStop()
    {
        using var rig = new PhoneErpRig();
        Assert.Equal("{\"v\":1,\"state\":\"none\"}", rig.Send("erp.fillState", "{}").GetProperty("data").GetRawText());

        var run = FillRun.Of(FillJobCheck.Read(Jobs.Json())!, () => rig.Now);
        rig.Filler.Now = run.Status(false);
        Assert.Equal("{\"v\":1,\"state\":\"run\",\"run\":{\"id\":\"job-1\",\"from\":\"2026-11-02\",\"to\":\"2026-11-03\",\"days\":1,\"i\":0,\"of\":0,\"day\":null,\"step\":\"open\"}}",
            rig.Send("erp.fillState", "{}").GetProperty("data").GetRawText());

        rig.Filler.Now = null;
        Assert.Equal("E-ERP-OPEN", rig.Send("erp.fillState", "{}").GetProperty("code").GetString());

        Assert.Equal("{\"v\":1,\"ok\":true}", rig.Send("erp.fillStop", "{}").GetProperty("data").GetRawText());
        rig.Filler.Reached = false;
        Assert.Equal("E-ERP-OPEN", rig.Send("erp.fillStop", "{}").GetProperty("code").GetString());
        Assert.DoesNotContain("fill", rig.Filler.Asked);
        Assert.DoesNotContain("probe", rig.Filler.Asked);
    }

    [Fact(DisplayName = "AC-19404.9 답과 기록에는 칸 값 · 병원 이름 · 서명이 없다(명령 이름과 오류 번호뿐)")]
    public void NothingLeaks()
    {
        using var rig = new PhoneErpRig();
        var args = rig.Args();
        var text = rig.Send("erp.fill", args).GetRawText() + rig.Send("erp.fill", args).GetRawText()
            + rig.Send("erp.fill", rig.Args(job: "{}")).GetRawText() + rig.Send("erp.fillState", "{}").GetRawText() + string.Concat(rig.Log);
        Assert.DoesNotContain(Jobs.Hospital, text);
        Assert.DoesNotContain("98765", text);
        Assert.Equal(new[] { "erp.fill ", "erp.fill E-PHONE-SIGN", "erp.fill E-ERP-JOB", "erp.fillState " }, rig.Log);
    }

    [Fact(DisplayName = "AC-19406.2 도우미 판은 0.33.0이고 명령 표 맨 끝에 erp.fill · erp.fillState · erp.fillStop이 있으며 모두 환자 자료 아님 · 보내기 아님 · 확인 창 없음이다")]
    public void Table()
    {
        Assert.Equal("0.33.0", HelperVersion.Value);
        var table = CommandTable.LoadEmbedded();
        using var doc = JsonDocument.Parse(CommandTable.EmbeddedBytes());
        var commands = doc.RootElement.GetProperty("commands");
        var names = commands.EnumerateObject().Select(p => p.Name).ToArray();
        Assert.Equal(new[] { "erp.open", "erp.fill", "erp.fillState", "erp.fillStop" }, names.Skip(names.Length - 4).ToArray());
        foreach (var name in new[] { "erp.fill", "erp.fillState", "erp.fillStop" })
        {
            Assert.False(table.IsPatient(name), name);
            Assert.False(table.IsSend(name), name);
            Assert.False(table.NeedsConfirm(name), name);
        }
        var fill = commands.GetProperty("erp.fill").GetProperty("args");
        Assert.Equal(new[] { "job", "link", "at", "nonce", "sig" }, Json.Keys(fill));
        // 승인 칸 넷의 모양은 청구메모 승인(bit.input remote)과 같다
        var remote = commands.GetProperty("bit.input").GetProperty("args").GetProperty("payload").GetProperty("fields").GetProperty("remote").GetProperty("fields");
        foreach (var name in new[] { "link", "at", "nonce", "sig" }) Assert.Equal(remote.GetProperty(name).GetRawText(), fill.GetProperty(name).GetRawText());
        Assert.Equal(2, fill.GetProperty("job").GetProperty("min").GetInt32());
        Assert.Equal(2_000_000, fill.GetProperty("job").GetProperty("max").GetInt32());
        Assert.Empty(Json.Keys(commands.GetProperty("erp.fillState").GetProperty("args")));
        Assert.Empty(Json.Keys(commands.GetProperty("erp.fillStop").GetProperty("args")));
    }

    [Theory(DisplayName = "AC-19406.2 표 밖 인자는 처리기에 닿기 전에 E-HELPER-BAD-MESSAGE다")]
    [InlineData("erp.fillState", "{\"job\":\"{}\"}")]
    [InlineData("erp.fillStop", "{\"link\":\"x\"}")]
    [InlineData("erp.fill", "{}")]
    [InlineData("erp.fill", "{\"job\":{\"v\":1}}")]
    public void BadArgs(string cmd, string args)
    {
        using var rig = new PhoneErpRig();
        Assert.Equal("E-HELPER-BAD-MESSAGE", rig.Send(cmd, args).GetProperty("code").GetString());
        Assert.Empty(rig.Filler.Asked);
    }
}
