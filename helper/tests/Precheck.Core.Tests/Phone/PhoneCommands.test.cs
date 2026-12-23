using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using Precheck.Core.Input;
using Precheck.Core.Phone;
using Precheck.Core.Protocol;
using Precheck.Core.Tests.Bit;
using Precheck.Core.Tests.Input;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Phone;

/// <summary>가짜 짝 창: 받은 숫자 · 이름 · 기다림을 적고 정한 답을 준다.</summary>
internal sealed class FakePairWindow : IPhonePairWindow
{
    public bool Answer { get; set; } = true;
    public List<(string Code, string Label, TimeSpan Timeout)> Shown { get; } = new List<(string Code, string Label, TimeSpan Timeout)>();
    public Func<Func<bool>, bool>? Behavior { get; set; }

    public bool Ask(string code, string label, TimeSpan timeout, Func<bool> closeRequested)
    {
        Shown.Add((code, label, timeout));
        return Behavior != null ? Behavior(closeRequested) : Answer;
    }
}

/// <summary>짝 저장 파일(가짜 암호화) · 짝 창 · 시계를 묶은 것.</summary>
internal sealed class PhoneRig : IDisposable
{
    private static readonly CommandTable Table = CommandTable.LoadEmbedded();
    private readonly TempFolder folder = new TempFolder();

    public PhoneRig()
    {
        Links = new PhoneLinkStore(folder.Path, new FakeProtector());
    }

    public string Folder => folder.Path;
    public PhoneLinkStore Links { get; }
    public FakePairWindow Window { get; } = new FakePairWindow();
    public DateTimeOffset Now { get; set; } = new DateTimeOffset(2026, 12, 23, 1, 2, 3, 456, TimeSpan.Zero);

    /// <summary>지금 이 PC 도우미에 등록된 기관기호(null이면 등록 없음). 다른 병원으로 다시 등록한 것은 이 값을 바꿔 본다.</summary>
    public string? Institution { get; set; } = Synthetic.Institution;

    public List<JsonElement> Send(string cmd, string argsJson)
    {
        var dispatcher = new Dispatcher(Table);
        PhoneCommands.Register(dispatcher, new PhoneServices(Links, Window, () => Institution, now: () => Now));
        var sink = new ListSink();
        dispatcher.Handle(System.Text.Encoding.UTF8.GetBytes(Requests.Envelope(cmd, argsJson)), sink);
        return sink.Replies;
    }

    public JsonElement Result(string cmd, string argsJson)
    {
        var reply = Assert.Single(Send(cmd, argsJson));
        Assert.Equal("result", reply.GetProperty("type").GetString());
        return reply.GetProperty("data");
    }

    public string Error(string cmd, string argsJson)
    {
        var reply = Assert.Single(Send(cmd, argsJson));
        Assert.Equal("error", reply.GetProperty("type").GetString());
        return reply.GetProperty("code").GetString()!;
    }

    public static string PairArgs(string? link = null, string? pcKey = null, string? phoneKey = null, string? signKey = null, string? label = null, string? pcNonce = null) =>
        JsonSerializer.Serialize(new
        {
            link = link ?? PhoneCryptoTests.Link,
            pcKey = pcKey ?? PhoneCryptoTests.PcKey,
            phoneKey = phoneKey ?? PhoneCryptoTests.PhoneKey,
            signKey = signKey ?? PhoneCryptoTests.SignKey,
            pcNonce = pcNonce ?? PhoneCryptoTests.PcNonce,
            label = label ?? "Android 폰",
        });

    private static readonly byte[] Header = System.Text.Encoding.ASCII.GetBytes("PRECHECK-STORE-1\n");

    /// <summary>짝 파일 한 줄(design.md 6-2 칸). inst가 null이면 기관기호 칸이 없는 옛 판 줄이다.</summary>
    public static object Row(string link, string signKey, string? inst, string label = "Android 폰") =>
        inst == null
            ? new { id = link, key = signKey, label, at = "2026-12-22T01:02:03.456Z", last = (long?)null }
            : (object)new { id = link, key = signKey, label, at = "2026-12-22T01:02:03.456Z", last = (long?)null, inst };

    /// <summary>짝 파일에 줄을 그대로 적는다(옛 판 줄 · 다른 병원에서 지은 줄을 만들 때). .bak은 지운다.</summary>
    public void WriteRows(params object[] rows)
    {
        var json = JsonSerializer.Serialize(new { v = 1, links = rows });
        Directory.CreateDirectory(Folder);
        File.WriteAllBytes(Links.FilePath, Header.Concat(new FakeProtector().Protect(System.Text.Encoding.UTF8.GetBytes(json))).ToArray());
        if (File.Exists(Links.FilePath + ".bak")) File.Delete(Links.FilePath + ".bak");
    }

    /// <summary>짝 파일(.bak 아님)을 풀어 읽은 JSON 글.</summary>
    public string ReadRows()
    {
        var bytes = File.ReadAllBytes(Links.FilePath);
        Assert.True(bytes.Take(Header.Length).SequenceEqual(Header));
        return System.Text.Encoding.UTF8.GetString(new FakeProtector().Unprotect(bytes.Skip(Header.Length).ToArray()));
    }

    public void Dispose() => folder.Dispose();
}

public class PhoneCommandsTests
{
    private static readonly CommandTable Table = CommandTable.LoadEmbedded();

    // ---- AC-19105.1 phone.pair ---------------------------------------------------------------------------

    [Fact(DisplayName = "AC-19105.1 phone.pair는 숫자를 스스로 셈해(888 517) 이름과 함께 5분 창을 띄우고 [연결]이면 짝(id · 서명 열쇠 · 이름 · 짝지은 때)을 저장하고 {paired: true}다")]
    public void PairSaves()
    {
        using var rig = new PhoneRig();
        var data = rig.Result("phone.pair", PhoneRig.PairArgs());
        Assert.Equal("{\"paired\":true}", data.GetRawText());
        var (code, label, timeout) = Assert.Single(rig.Window.Shown);
        Assert.Equal("888 517", code);
        Assert.Equal("Android 폰", label);
        Assert.Equal(TimeSpan.FromMinutes(5), timeout);
        Assert.Equal(PhoneCommands.PairTimeout, timeout);

        var link = Assert.Single(rig.Links.Load());
        Assert.Equal(PhoneCryptoTests.Link, link.Link);
        Assert.Equal(PhoneCryptoTests.SignKey, link.SignKey);
        Assert.Equal("Android 폰", link.Label);
        Assert.Equal(rig.Now, link.PairedAt);
        Assert.Null(link.LastAt);
        // 다시 읽어도(프로세스를 새로 띄운 것과 같다) 그대로다
        Assert.Equal(PhoneCryptoTests.SignKey, new PhoneLinkStore(rig.Folder, new FakeProtector()).Find(PhoneCryptoTests.Link)!.SignKey);
    }

    [Fact(DisplayName = "AC-19105.5 phone.pair는 지을 때 이 PC 도우미에 등록된 기관기호를 짝에 함께 저장한다(파일에도)")]
    public void PairKeepsInstitution()
    {
        using var rig = new PhoneRig();
        rig.Result("phone.pair", PhoneRig.PairArgs());
        Assert.Equal(Synthetic.Institution, Assert.Single(rig.Links.Load()).Institution);
        Assert.Equal(Synthetic.Institution, new PhoneLinkStore(rig.Folder, new FakeProtector()).Find(PhoneCryptoTests.Link)!.Institution);
        Assert.Contains("\"inst\":\"" + Synthetic.Institution + "\"", rig.ReadRows(), StringComparison.Ordinal);
    }

    [Theory(DisplayName = "AC-19105.5 이 PC 도우미에 등록이 없으면(기관기호 없음 포함) phone.pair는 창을 띄우지 않고 E-PHONE-NOT-PAIRED이며 아무것도 저장하지 않는다")]
    [InlineData(null)]
    [InlineData("")]
    public void PairNeedsRegistration(string? institution)
    {
        using var rig = new PhoneRig { Institution = institution };
        Assert.Equal("E-PHONE-NOT-PAIRED", PhoneErrors.NotPaired);
        Assert.Equal(PhoneErrors.NotPaired, rig.Error("phone.pair", PhoneRig.PairArgs()));
        Assert.Empty(rig.Window.Shown);
        Assert.Empty(rig.Links.Load());
        Assert.False(File.Exists(rig.Links.FilePath));
    }

    [Fact(DisplayName = "AC-19105.1 짝 창 글은 시안 PC ② 그대로다: 제목 · 묻는 줄 · 숫자 · 알림 줄 · [연결](기본) · [취소]")]
    public void PairWindowTexts()
    {
        Assert.Equal("청구 도우미 · 폰 연결", PhonePrompt.PairTitle);
        Assert.Equal("폰에 보이는 숫자가 아래와 같으면 [연결]을 누르세요.", PhonePrompt.PairAsk);
        Assert.Equal("연결하면, 이 PC의 청구 탭이 열려 있을 때 폰에서 [넣기]를 누른 메모를 이 PC가 비트에 넣습니다. 그때는 이 PC에서 다시 묻지 않습니다. 끊으려면 청구 탭의 [연결 끊기]를 누르세요.", PhonePrompt.PairNote);
        Assert.Equal("연결", PhonePrompt.Connect);
        Assert.Equal("취소", PhonePrompt.Cancel);
    }

    [Fact(DisplayName = "AC-19105.1 짝 창은 도우미 연결이 끊기면 닫히라는 신호(closeRequested)를 받는다: 끊겼으면 {paired: false}이고 저장하지 않는다")]
    public void PairClosesWhenAsked()
    {
        using var rig = new PhoneRig();
        var closed = false;
        var dispatcher = new Dispatcher(Table);
        PhoneCommands.Register(dispatcher, new PhoneServices(rig.Links, rig.Window, () => rig.Institution, () => closed, () => rig.Now));
        rig.Window.Behavior = closeRequested =>
        {
            Assert.False(closeRequested());
            closed = true;
            return !closeRequested();
        };
        var sink = new ListSink();
        dispatcher.Handle(System.Text.Encoding.UTF8.GetBytes(Requests.Envelope("phone.pair", PhoneRig.PairArgs())), sink);
        Assert.Equal("{\"paired\":false}", Assert.Single(sink.Replies).GetProperty("data").GetRawText());
        Assert.Empty(rig.Links.Load());
    }

    [Theory(DisplayName = "AC-19105.1 [취소] · 창 닫기 · 시간 지남이면 {paired: false}이고 아무것도 저장하지 않는다")]
    [InlineData(false)]
    [InlineData(true)]
    public void PairRefused(bool closeAsked)
    {
        using var rig = new PhoneRig();
        if (closeAsked) rig.Window.Behavior = _ => false;
        else rig.Window.Answer = false;
        Assert.Equal("{\"paired\":false}", rig.Result("phone.pair", PhoneRig.PairArgs()).GetRawText());
        Assert.Single(rig.Window.Shown);
        Assert.Empty(rig.Links.Load());
        Assert.False(File.Exists(rig.Links.FilePath));
    }

    // ---- AC-19102.1 짝 숫자에 PC 한 번 값 -------------------------------------------------------------------

    [Fact(DisplayName = "AC-19102.1 phone.pair는 PC 한 번 값(pcNonce)까지 넣어 짝 숫자를 셈한다: design.md 2-2 시험 값이면 888 517이다(옛 판 474 582가 아님)")]
    public void PairCodeUsesNonce()
    {
        using var rig = new PhoneRig();
        Assert.Equal("{\"paired\":true}", rig.Result("phone.pair", PhoneRig.PairArgs()).GetRawText());
        var shown = Assert.Single(rig.Window.Shown);
        Assert.Equal("888 517", shown.Code);
        Assert.NotEqual("474 582", shown.Code);
    }

    [Fact(DisplayName = "AC-19102.1 PC 한 번 값이 한 글자만 달라도 짝 숫자가 다르다(888 517 → 676 899)")]
    public void PairCodeChangesWithNonce()
    {
        using var rig = new PhoneRig();
        rig.Result("phone.pair", PhoneRig.PairArgs());
        rig.Result("phone.pair", PhoneRig.PairArgs(pcNonce: "AAECAwQFBgcICQoLDA0ODg=="));
        Assert.Equal(new[] { "888 517", "676 899" }, rig.Window.Shown.Select(shown => shown.Code));
    }

    // ---- AC-19105.1 열쇠 · 한 번 값 모양 ------------------------------------------------------------------

    [Fact(DisplayName = "AC-19105.1 PC 한 번 값(pcNonce)이 없거나 · 글자가 아니면 E-HELPER-BAD-MESSAGE이고 창을 띄우지 않는다")]
    public void PairNeedsNonce()
    {
        using var rig = new PhoneRig();
        var args = JsonSerializer.Deserialize<Dictionary<string, object?>>(PhoneRig.PairArgs())!;
        args.Remove("pcNonce");
        Assert.Equal(ErrorCodes.BadMessage, rig.Error("phone.pair", JsonSerializer.Serialize(args)));
        args["pcNonce"] = 16;
        Assert.Equal(ErrorCodes.BadMessage, rig.Error("phone.pair", JsonSerializer.Serialize(args)));
        args["pcNonce"] = null;
        Assert.Equal(ErrorCodes.BadMessage, rig.Error("phone.pair", JsonSerializer.Serialize(args)));
        Assert.Empty(rig.Window.Shown);
        Assert.Empty(rig.Links.Load());
    }

    [Theory(DisplayName = "AC-19105.1 짝 id · 열쇠 · 한 번 값 · 이름 모양이 틀리면 E-HELPER-BAD-MESSAGE이고 창을 띄우지 않는다")]
    [InlineData("pcNonce", "")]
    [InlineData("pcNonce", "AAECAwQFBgcICQoLDA0ODw=")]
    [InlineData("pcNonce", "AAECAwQFBgcICQoLDA0ODw===")]
    [InlineData("pcNonce", "AAECAwQFBgcICQoLDA0ODwAA")]
    [InlineData("pcNonce", "AAECAwQFBgcICQoLDA0OD-==")]
    [InlineData("pcNonce", "AAECAwQFBgcICQoLDA0O=w==")]
    [InlineData("pcNonce", "AAECAwQFBgcICQoLDA0ODw==\n")]
    [InlineData("pcNonce", "AAECAwQFBgcICQoLDA0ODw== ")]
    [InlineData("link", "6F1C2D3E-4A5B-4C6D-8E7F-90A1B2C3D4E5")]
    [InlineData("link", "6f1c2d3e4a5b4c6d8e7f90a1b2c3d4e5")]
    [InlineData("link", "")]
    [InlineData("pcKey", "BBucq/11jWcdzfH7NgjJvNRYU/oVDnJZdsGc8z8m2ot2Bt89gKX1Xg225rW1b6W42ncUgoqJX0hkXDaRsfiLe6")]
    [InlineData("pcKey", "ABucq/11jWcdzfH7NgjJvNRYU/oVDnJZdsGc8z8m2ot2Bt89gKX1Xg225rW1b6W42ncUgoqJX0hkXDaRsfiLe60=")]
    [InlineData("phoneKey", "BCAbS4Xn4LEntEdornC0ZYOI9BpzzVuTGyY/WV3yLAh1XqA1VEYKsb1-VbJL6mQoVB0TPQMF/0vQLhcejdxHcRk=")]
    [InlineData("signKey", "BWq3xxVuhrvOcp6uSwI7BUX+yGOEbgLbwwkgLPMNVSfMRxgbEZiAsV004bCnwecw8r746IGHq8Fvna6q6I1YIaI=")]
    [InlineData("signKey", "BGq3xxVuhrvOcp6uSwI7BUX+yGOEbgLbwwkgLPMNVSfMRxgbEZiAsV004bCnwecw8r746IGHq8Fvna6q6I1YIaI=\n")]
    [InlineData("label", "")]
    [InlineData("label", "스물한 글자가 넘는 아주 긴 폰 이름입니다요")]
    public void PairBadShape(string field, string value)
    {
        using var rig = new PhoneRig();
        var args = JsonSerializer.Deserialize<Dictionary<string, string>>(PhoneRig.PairArgs())!;
        args[field] = value;
        Assert.Equal(ErrorCodes.BadMessage, rig.Error("phone.pair", JsonSerializer.Serialize(args)));
        Assert.Empty(rig.Window.Shown);
        Assert.Empty(rig.Links.Load());
    }

    [Fact(DisplayName = "AC-19105.1 칸이 빠지거나 더 있으면 E-HELPER-BAD-MESSAGE이고 창을 띄우지 않는다")]
    public void PairMissingOrExtraField()
    {
        using var rig = new PhoneRig();
        var args = JsonSerializer.Deserialize<Dictionary<string, string>>(PhoneRig.PairArgs())!;
        args.Remove("signKey");
        Assert.Equal(ErrorCodes.BadMessage, rig.Error("phone.pair", JsonSerializer.Serialize(args)));
        args = JsonSerializer.Deserialize<Dictionary<string, string>>(PhoneRig.PairArgs())!;
        args["secret"] = "x";
        Assert.Equal(ErrorCodes.BadMessage, rig.Error("phone.pair", JsonSerializer.Serialize(args)));
        Assert.Empty(rig.Window.Shown);
    }

    [Fact(DisplayName = "AC-19105.1 같은 짝 id로 다시 지으면 한 줄로 바뀐다(새 서명 열쇠 · 이름 · 짝지은 때, 마지막 승인 때는 비움)")]
    public void PairAgainReplaces()
    {
        using var rig = new PhoneRig();
        rig.Result("phone.pair", PhoneRig.PairArgs());
        rig.Links.MarkApproved(PhoneCryptoTests.Link, 1766400000000);
        rig.Now = rig.Now.AddHours(1);
        rig.Result("phone.pair", PhoneRig.PairArgs(signKey: PhoneCryptoTests.PhoneKey, label: "새 폰"));
        var link = Assert.Single(rig.Links.Load());
        Assert.Equal(PhoneCryptoTests.PhoneKey, link.SignKey);
        Assert.Equal("새 폰", link.Label);
        Assert.Equal(rig.Now, link.PairedAt);
        Assert.Null(link.LastAt);
    }

    // ---- AC-19105.2 phone.off · phone.links -------------------------------------------------------------

    [Fact(DisplayName = "AC-19105.2 phone.off는 그 짝을 지우고 {ok: true}다(없어도 참), 다른 짝은 그대로다")]
    public void OffRemoves()
    {
        using var rig = new PhoneRig();
        const string other = "11111111-2222-4333-8444-555555555555";
        rig.Result("phone.pair", PhoneRig.PairArgs());
        rig.Result("phone.pair", PhoneRig.PairArgs(link: other, label: "다른 폰"));
        Assert.Equal("{\"ok\":true}", rig.Result("phone.off", "{\"link\":\"" + PhoneCryptoTests.Link + "\"}").GetRawText());
        Assert.Equal(new[] { other }, rig.Links.Load().Select(link => link.Link));
        Assert.Equal("{\"ok\":true}", rig.Result("phone.off", "{\"link\":\"" + PhoneCryptoTests.Link + "\"}").GetRawText());
        Assert.Equal(ErrorCodes.BadMessage, rig.Error("phone.off", "{\"link\":\"nope\"}"));
        Assert.Equal(ErrorCodes.BadMessage, rig.Error("phone.off", "{}"));
    }

    [Fact(DisplayName = "AC-19105.2 phone.links {}는 저장된 짝 id · 이름 · 짝지은 때(ISO 글자)만 준다(서명 열쇠 · 마지막 승인 때 없음)")]
    public void LinksListOnlyThree()
    {
        using var rig = new PhoneRig();
        Assert.Equal("{\"links\":[]}", rig.Result("phone.links", "{}").GetRawText());
        rig.Result("phone.pair", PhoneRig.PairArgs());
        rig.Links.MarkApproved(PhoneCryptoTests.Link, 1766400000000);
        var data = rig.Result("phone.links", "{}");
        Assert.Equal(new[] { "links" }, Json.Keys(data));
        var row = Assert.Single(data.GetProperty("links").EnumerateArray().ToList());
        Assert.Equal(new[] { "link", "label", "pairedAt" }, Json.Keys(row));
        Assert.Equal(PhoneCryptoTests.Link, row.GetProperty("link").GetString());
        Assert.Equal("Android 폰", row.GetProperty("label").GetString());
        Assert.Equal("2026-12-23T01:02:03.456Z", row.GetProperty("pairedAt").GetString());
        Assert.DoesNotContain(PhoneCryptoTests.SignKey, data.GetRawText(), StringComparison.Ordinal);
        Assert.Equal(ErrorCodes.BadMessage, rig.Error("phone.links", "{\"all\":true}"));
    }

    [Fact(DisplayName = "AC-19105.2 짝 파일은 머리 + 잠근 글이라 서명 열쇠 · 이름이 파일에 그대로 보이지 않는다")]
    public void StoreIsProtected()
    {
        using var rig = new PhoneRig();
        rig.Result("phone.pair", PhoneRig.PairArgs());
        Assert.Equal(PhoneLinkStore.FileName, Path.GetFileName(rig.Links.FilePath));
        Assert.Equal("phone-links.dat", PhoneLinkStore.FileName);
        Assert.Equal("Phone.links.v1", PhoneLinkStore.Entropy);
        var text = File.ReadAllText(rig.Links.FilePath);
        Assert.StartsWith("PRECHECK-STORE-1\n", text, StringComparison.Ordinal);
        Assert.DoesNotContain(PhoneCryptoTests.SignKey, text, StringComparison.Ordinal);
        Assert.DoesNotContain("Android", text, StringComparison.Ordinal);
    }

    // ---- AC-19105.4 20개 · 깨진 파일 ----------------------------------------------------------------------

    [Fact(DisplayName = "AC-19105.4 저장된 짝이 20개일 때 하나 더 저장하면 가장 오래 지은 것을 뺀다")]
    public void KeepsTwenty()
    {
        using var rig = new PhoneRig();
        var links = Enumerable.Range(0, 21).Select(n => "00000000-0000-4000-8000-" + n.ToString("000000000000", System.Globalization.CultureInfo.InvariantCulture)).ToList();
        foreach (var link in links)
        {
            rig.Now = rig.Now.AddMinutes(1);
            rig.Result("phone.pair", PhoneRig.PairArgs(link: link));
        }
        var kept = rig.Links.Load();
        Assert.Equal(20, PhoneLinkStore.MaxLinks);
        Assert.Equal(20, kept.Count);
        Assert.DoesNotContain(kept, link => link.Link == links[0]);
        Assert.Equal(links.Skip(1).OrderBy(l => l, StringComparer.Ordinal), kept.Select(link => link.Link).OrderBy(l => l, StringComparer.Ordinal));
    }

    [Theory(DisplayName = "AC-19105.4 저장 파일이 깨졌으면 빈 목록으로 보고(짝이 없음) 다음 짓기가 새로 쓴다")]
    [InlineData("garbage")]
    [InlineData("header")]
    [InlineData("json")]
    public void BrokenFileIsEmpty(string kind)
    {
        using var rig = new PhoneRig();
        rig.Result("phone.pair", PhoneRig.PairArgs());
        var bytes = kind switch
        {
            "garbage" => new byte[] { 1, 2, 3 },
            "header" => System.Text.Encoding.ASCII.GetBytes("PRECHECK-STORE-1\nnot-fake"),
            _ => System.Text.Encoding.ASCII.GetBytes("PRECHECK-STORE-1\n").Concat(new FakeProtector().Protect(System.Text.Encoding.UTF8.GetBytes("{\"v\":9}"))).ToArray(),
        };
        File.WriteAllBytes(rig.Links.FilePath, bytes);
        if (File.Exists(rig.Links.FilePath + ".bak")) File.Delete(rig.Links.FilePath + ".bak");

        Assert.Empty(rig.Links.Load());
        Assert.Null(rig.Links.Find(PhoneCryptoTests.Link));
        Assert.Equal("{\"links\":[]}", rig.Result("phone.links", "{}").GetRawText());

        rig.Result("phone.pair", PhoneRig.PairArgs(label: "다시 지음"));
        Assert.Equal("다시 지음", Assert.Single(rig.Links.Load()).Label);
    }

    // ---- AC-19105.5 짝지은 때의 기관기호 -----------------------------------------------------------------

    [Fact(DisplayName = "AC-19105.5 짝 파일의 옛 판 줄(짝지은 때의 기관기호 칸이 없거나 비었거나 틀림)은 없는 짝으로 본다: 읽어도 찾아도 phone.links에도 없다")]
    public void OldRowWithoutInstitutionIsNoLink()
    {
        using var rig = new PhoneRig();
        const string old = "11111111-2222-4333-8444-555555555555";
        const string blank = "22222222-3333-4444-8555-666666666666";
        const string bad = "33333333-4444-4555-8666-777777777777";
        rig.WriteRows(
            PhoneRig.Row(old, PhoneCryptoTests.SignKey, null),
            PhoneRig.Row(blank, PhoneCryptoTests.SignKey, ""),
            PhoneRig.Row(bad, PhoneCryptoTests.SignKey, "1234\n5678"),
            PhoneRig.Row(PhoneCryptoTests.Link, PhoneCryptoTests.SignKey, Synthetic.Institution));

        Assert.Equal(new[] { PhoneCryptoTests.Link }, rig.Links.Load().Select(link => link.Link));
        Assert.Null(rig.Links.Find(old));
        Assert.Null(rig.Links.Find(blank));
        Assert.Null(rig.Links.Find(bad));
        var listed = rig.Result("phone.links", "{}").GetProperty("links").EnumerateArray().Select(row => row.GetProperty("link").GetString()).ToList();
        Assert.Equal(new[] { PhoneCryptoTests.Link }, listed);
    }

    [Fact(DisplayName = "AC-19105.5 다른 병원으로 다시 등록하면(또는 등록이 없으면) 옛 기관기호로 지은 짝은 phone.links에 나오지 않는다: 지금 등록과 같은 기관기호로 지은 짝만 낸다")]
    public void LinksOnlyForCurrentRegistration()
    {
        using var rig = new PhoneRig();
        const string other = "11111111-2222-4333-8444-555555555555";
        rig.Result("phone.pair", PhoneRig.PairArgs());
        rig.Institution = Synthetic.OtherInstitution;
        rig.Result("phone.pair", PhoneRig.PairArgs(link: other, label: "다른 병원 폰"));
        Assert.Equal(2, rig.Links.Load().Count);

        string?[] Listed() => rig.Result("phone.links", "{}").GetProperty("links").EnumerateArray().Select(row => row.GetProperty("link").GetString()).ToArray();
        Assert.Equal(new[] { other }, Listed());
        rig.Institution = Synthetic.Institution;
        Assert.Equal(new[] { PhoneCryptoTests.Link }, Listed());
        rig.Institution = null;
        Assert.Empty(Listed());
        rig.Institution = "";
        Assert.Empty(Listed());
        // 숨기기만 하고 지우지 않는다(지우는 것은 원격 승인 · phone.off)
        Assert.Equal(2, rig.Links.Load().Count);
    }

    // ---- AC-19105.3 bit.listPeriod -----------------------------------------------------------------------

    [Fact(DisplayName = "AC-19105.3 bit.listPeriod {}는 등록 확인 뒤 비트 내원내역 창의 기간 {from, to}(YYYY-MM-DD)와 PC를 쓰지 않은 초 idle만 준다(처방코드 칸 등은 없음)")]
    public void ListPeriodReads()
    {
        using var rig = new WiringRig();
        rig.Ui.Filter = new ListFilter("2026-12-01", "2026-12-22", "LA358", true, null);
        rig.IdleSeconds = () => 240;
        var data = ListPeriod(rig);
        Assert.Equal("{\"from\":\"2026-12-01\",\"to\":\"2026-12-22\",\"idle\":240}", data.GetRawText());
        Assert.Equal(new[] { "lock", "ui" }, rig.Steps);
        Assert.Equal(1, rig.UiOpened);
        Assert.Equal(0, rig.Ui.Opens);
        Assert.Empty(rig.Confirm.Shown);
    }

    [Fact(DisplayName = "AC-19105.3 기간을 못 읽으면(창 여러 개 · 날짜 못 읽음 · 시작이 늦음) from · to가 null이다. 쓰지 않은 초를 못 재면 idle도 null이다")]
    public void ListPeriodUnreadable()
    {
        using var rig = new WiringRig();
        rig.Ui.Filter = new ListFilter(null, null, null, null, "U차트 내원내역 창이 여러 개 열려 있습니다");
        Assert.Equal("{\"from\":null,\"to\":null,\"idle\":null}", ListPeriod(rig).GetRawText());
        rig.Ui.Filter = new ListFilter("2026-12-22", "2026-12-01", null, null, "내원내역 기간의 시작일이 종료일보다 늦습니다");
        Assert.Equal("{\"from\":null,\"to\":null,\"idle\":null}", ListPeriod(rig).GetRawText());
    }

    [Fact(DisplayName = "AC-19105.3 비트 내원내역 창이 없으면 E-BIT-LIST-WINDOW다")]
    public void ListPeriodNoWindow()
    {
        using var rig = new WiringRig();
        rig.Ui.Filter = new ListFilter(null, null, null, null, "U차트 내원내역 창이 열려 있지 않습니다", windowMissing: true);
        Assert.True(rig.Ui.Filter.WindowMissing);
        Assert.Equal("E-BIT-LIST-WINDOW", InputErrors.ListWindow);
        Assert.Equal("E-BIT-LIST-WINDOW", ListPeriodError(rig));
    }

    [Fact(DisplayName = "AC-19105.3 등록한 병원이 없으면 비트 화면을 잡지 않고 E-BIT-NOT-REGISTERED, 다른 입력이 잠금을 쥐면 E-BRIDGE-BUSY다")]
    public void ListPeriodGates()
    {
        using (var rig = new WiringRig())
        {
            File.Delete(rig.Bit.Store.FilePath);
            if (File.Exists(rig.Bit.Store.BackupPath)) File.Delete(rig.Bit.Store.BackupPath);
            Assert.Equal("E-BIT-NOT-REGISTERED", ListPeriodError(rig));
            Assert.Equal(0, rig.UiOpened);
        }
        using (var rig = new WiringRig())
        using (var held = new System.Threading.ManualResetEventSlim())
        using (var release = new System.Threading.ManualResetEventSlim())
        {
            // 뮤텍스는 잡은 스레드에서 다시 잡히므로 다른 스레드가 쥔다(다른 도우미 프로세스와 같다)
            var holder = new System.Threading.Thread(() =>
            {
                using var mutex = new System.Threading.Mutex(false, rig.LockName);
                mutex.WaitOne();
                held.Set();
                release.Wait();
                mutex.ReleaseMutex();
            }) { IsBackground = true };
            holder.Start();
            Assert.True(held.Wait(TimeSpan.FromSeconds(10)));
            var code = ListPeriodError(rig);
            release.Set();
            holder.Join(TimeSpan.FromSeconds(10));
            Assert.Equal("E-BRIDGE-BUSY", code);
            Assert.Equal(0, rig.UiOpened);
        }
    }

    private static List<JsonElement> ListPeriodReplies(WiringRig rig)
    {
        var dispatcher = new Dispatcher(Table);
        rig.Register(dispatcher);
        var sink = new ListSink();
        dispatcher.Handle(System.Text.Encoding.UTF8.GetBytes(Requests.Envelope("bit.listPeriod", "{}")), sink);
        return sink.Replies;
    }

    private static JsonElement ListPeriod(WiringRig rig)
    {
        var reply = Assert.Single(ListPeriodReplies(rig));
        Assert.Equal("result", reply.GetProperty("type").GetString());
        return reply.GetProperty("data");
    }

    private static string ListPeriodError(WiringRig rig)
    {
        var reply = Assert.Single(ListPeriodReplies(rig));
        Assert.Equal("error", reply.GetProperty("type").GetString());
        return reply.GetProperty("code").GetString()!;
    }

    // ---- AC-19115.1 명령 표 · 판 --------------------------------------------------------------------------

    [Fact(DisplayName = "AC-19115.1 도우미 판은 0.32.1이고 명령 표에 phone.pair(확인 창) · phone.off · phone.links · bit.listPeriod가 있으며 모두 환자 자료 아님이다")]
    public void TableHasPhoneCommands()
    {
        Assert.Equal("0.32.1", HelperVersion.Value);
        foreach (var name in new[] { "phone.pair", "phone.off", "phone.links", "bit.listPeriod" })
        {
            Assert.True(Table.Has(name), name);
            Assert.False(Table.IsPatient(name), name);
        }
        Assert.True(Table.NeedsConfirm("phone.pair"));
        Assert.False(Table.NeedsConfirm("phone.off"));
        Assert.False(Table.NeedsConfirm("phone.links"));
        Assert.False(Table.NeedsConfirm("bit.listPeriod"));
    }

    [Fact(DisplayName = "AC-19115.1 bit.input 명령 표에 선택 칸 remote(link · at · nonce · sig · all · from · of)가 있다")]
    public void InputTableHasRemote()
    {
        using var doc = JsonDocument.Parse(CommandTable.EmbeddedBytes());
        var remote = doc.RootElement.GetProperty("commands").GetProperty("bit.input").GetProperty("args").GetProperty("payload").GetProperty("fields").GetProperty("remote");
        Assert.Equal("object", remote.GetProperty("type").GetString());
        Assert.True(remote.GetProperty("optional").GetBoolean());
        Assert.Equal(new[] { "link", "at", "nonce", "sig", "all", "from", "of" }, Json.Keys(remote.GetProperty("fields")));
        Assert.Equal(500, remote.GetProperty("fields").GetProperty("all").GetProperty("max").GetInt32());
    }
}
