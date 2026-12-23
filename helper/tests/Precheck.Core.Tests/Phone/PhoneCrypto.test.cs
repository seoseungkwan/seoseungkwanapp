using System;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Text;
using Precheck.Core.Input;
using Precheck.Core.Phone;
using Xunit;

namespace Precheck.Core.Tests.Phone;

/// <summary>
/// 폰 짝 숫자 · 내용 해시 · 승인 서명(spec phone-memo design.md 2-2 · 2-4 · 2-5). 시험 값은 웹(lib/phoneMemo/crypto.ts)과 같다.
/// 2-4의 두 짝 글은 design.md에 서로 바뀌어 적혀 있었다: 내원 열쇠의 SHA-256으로 확인한 짝을 쓴다(조정자 고침).
/// </summary>
public class PhoneCryptoTests
{
    public const string Link = "6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5";
    public const string PcKey = "BBucq/11jWcdzfH7NgjJvNRYU/oVDnJZdsGc8z8m2ot2Bt89gKX1Xg225rW1b6W42ncUgoqJX0hkXDaRsfiLe60=";
    public const string PhoneKey = "BCAbS4Xn4LEntEdornC0ZYOI9BpzzVuTGyY/WV3yLAh1XqA1VEYKsb1+VbJL6mQoVB0TPQMF/0vQLhcejdxHcRk=";
    public const string SignKey = "BGq3xxVuhrvOcp6uSwI7BUX+yGOEbgLbwwkgLPMNVSfMRxgbEZiAsV004bCnwecw8r746IGHq8Fvna6q6I1YIaI=";

    /// <summary>PC 한 번 값(design.md 2-2, 16바이트 00..0f의 base64 24자).</summary>
    public const string PcNonce = "AAECAwQFBgcICQoLDA0ODw==";

    public const string PairA = "c94cf6648825448323b8aa7cd59c91837143f8b3e90a3612c65ab6f9634b4eda:0f529cc1c78dccfc2b756f7fb1e562603686589b2dbe18e59fd0b3c26e8ec945";
    public const string PairB = "0b4cc7599ae42eaeff0458052ec658c1a6dbb0efa2444aecea189a38f7b4c0b6:5d89a0d884a68db6f6af60319aa0b68983296c13eebc74721bc5d884f7de49d2";

    public const string Institution = "12345678";
    public const string At = "1766400000000";
    public const string Nonce = "AAECAwQFBgcICQoLDA0ODw==";
    public const string Sig = "kmnpqoCP903W9juZWVNrypasCUw5b7Z5x1nEsvW5YSSemT4lH615eMHEQm/Z2g66Lfy0Vl8c3Xkn9kt3cY0cHg==";

    public static InputItem ItemA() =>
        new InputItem("12345|2026-12-22|1", "12345", "가상환자01", "2026-12-22", "Lt L4,5 MBB 시행함\n요통 지속",
            notes: new[] { new NoteItem("MM421", "Rt shoulder") }, dx: new[] { "M7531", "M5456" });

    public static InputItem ItemB() =>
        new InputItem("67890|2026-12-22|2", "67890", "가상환자02", "2026-12-22", "", dx: new[] { "M5456" }, extraOnly: true);

    // ---- AC-19102.1 짝 숫자 ----------------------------------------------------------------------------

    [Fact(DisplayName = "AC-19102.1 짝 숫자는 design.md 2-2 시험 값 888517(PC 한 번 값까지 넣은 ssk-phone-pair/2, 옛 판 474582가 아님)이고 보일 때는 앞 3 · 빈칸 · 뒤 3(888 517)이다")]
    public void PairCodeVector()
    {
        Assert.Equal("888517", PairCode.Compute(Link, PcKey, PhoneKey, SignKey, PcNonce));
        Assert.Equal("888 517", PairCode.Format(PairCode.Compute(Link, PcKey, PhoneKey, SignKey, PcNonce)));
        Assert.NotEqual("474582", PairCode.Compute(Link, PcKey, PhoneKey, SignKey, PcNonce));
    }

    [Fact(DisplayName = "AC-19102.1 짝 id · PC 열쇠 · 폰 열쇠 · 서명 열쇠 · PC 한 번 값이 하나라도 다르면(한 번 값은 한 글자만 달라도) 숫자가 다르다(늘 6자리, 앞 0 채움)")]
    public void PairCodeChangesWithAnyKey()
    {
        var code = PairCode.Compute(Link, PcKey, PhoneKey, SignKey, PcNonce);
        Assert.NotEqual(code, PairCode.Compute("6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e6", PcKey, PhoneKey, SignKey, PcNonce));
        Assert.NotEqual(code, PairCode.Compute(Link, PhoneKey, PcKey, SignKey, PcNonce));
        Assert.NotEqual(code, PairCode.Compute(Link, PcKey, SignKey, PhoneKey, PcNonce));
        Assert.NotEqual(code, PairCode.Compute(Link, PcKey, PhoneKey, PcKey, PcNonce));
        Assert.Equal("676899", PairCode.Compute(Link, PcKey, PhoneKey, SignKey, "AAECAwQFBgcICQoLDA0ODg=="));
        Assert.NotEqual(code, PairCode.Compute(Link, PcKey, PhoneKey, SignKey, "BAECAwQFBgcICQoLDA0ODw=="));
        for (var n = 0; n < 50; n++)
        {
            var other = PairCode.Compute(Guid.NewGuid().ToString("D"), PcKey, PhoneKey, SignKey, PcNonce);
            Assert.Matches("^[0-9]{6}$", other);
            Assert.Matches("^[0-9]{3} [0-9]{3}$", PairCode.Format(other));
        }
    }

    [Fact(DisplayName = "AC-19105.1 PC 한 번 값 모양: 16바이트 표준 base64(패딩 있음, 정확히 24자)만 맞다")]
    public void NonceShape()
    {
        Assert.True(PhoneKeys.IsNonce(PcNonce));
        Assert.True(PhoneKeys.IsNonce(Convert.ToBase64String(new byte[16])));
        foreach (var bad in new[] { null, "", "AAECAwQFBgcICQoLDA0ODw=", "AAECAwQFBgcICQoLDA0ODw===", "AAECAwQFBgcICQoLDA0ODwAA", "AAECAwQFBgcICQoLDA0OD-==",
            "AAECAwQFBgcICQoLDA0O=w==", "AAECAwQFBgcICQoLDA0ODw==\n", " AAECAwQFBgcICQoLDA0ODw==", Convert.ToBase64String(new byte[15]), Convert.ToBase64String(new byte[17]) })
        {
            Assert.False(PhoneKeys.IsNonce(bad), bad);
        }
    }

    // ---- AC-19102.3 내용 해시 ----------------------------------------------------------------------------

    [Fact(DisplayName = "AC-19102.3 내용 해시는 design.md 2-4 시험 값과 같다(메모 · 특정내역 · 상병 줄과 특정내역만 넣는 줄)")]
    public void ItemHashVectors()
    {
        Assert.Equal(PairA, ItemHash.Pair(ItemA()));
        Assert.Equal(PairB, ItemHash.Pair(ItemB()));
        Assert.Equal(PairA.Substring(0, 64), ItemHash.Person("12345|2026-12-22|1"));
    }

    [Fact(DisplayName = "AC-19110.3 바꾸기 · 붙이기 글이 있으면 그 글까지 내용 해시에 든다(design.md 2-4, 웹과 같은 시험 값)")]
    public void ItemHashSeen()
    {
        var a = ItemA();
        InputItem With(string? replaces, string? appends) => new InputItem(a.VisitKey, a.Chart, a.Name, a.Date, a.Memo, replaces: replaces, appends: appends, notes: a.Notes, dx: a.Dx);
        Assert.Equal(PairA, ItemHash.Pair(With(null, null)));
        Assert.Equal("ed4398e4dd8ec41cc2373a90c8c0a4803d77bb88b6401b11c78c9fab146ecc62", ItemHash.Content(With("어깨 충격파", null)));
        Assert.Equal("d36afecd3c3a70b969b4f190f92acf14154669893800e0d47ff35f4fef8236ea", ItemHash.Content(With(null, "어깨 충격파")));
    }

    [Fact(DisplayName = "AC-19102.3 특정내역 · 상병은 코드 순(서수)으로 이어 보낸 차례와 상관없고, 메모 · 글 · 비었을 때만 · 메모/특정내역만이 다르면 내용 해시가 다르다")]
    public void ItemHashOrderAndChanges()
    {
        var a = ItemA();
        var shuffled = new InputItem(a.VisitKey, a.Chart, a.Name, a.Date, a.Memo,
            notes: new[] { new NoteItem("MM421", "Rt shoulder") }, dx: new[] { "M5456", "M7531" });
        Assert.Equal(PairA, ItemHash.Pair(shuffled));

        var twoNotes = new InputItem(a.VisitKey, a.Chart, a.Name, a.Date, a.Memo, notes: new[] { new NoteItem("MM421", "x"), new NoteItem("JJ101", "y") });
        var twoNotesSwapped = new InputItem(a.VisitKey, a.Chart, a.Name, a.Date, a.Memo, notes: new[] { new NoteItem("JJ101", "y"), new NoteItem("MM421", "x") });
        Assert.Equal(ItemHash.Pair(twoNotes), ItemHash.Pair(twoNotesSwapped));

        var changes = new[]
        {
            new InputItem(a.VisitKey, a.Chart, a.Name, a.Date, a.Memo + " ", notes: a.Notes, dx: a.Dx),
            new InputItem(a.VisitKey, a.Chart, a.Name, a.Date, a.Memo, notes: new[] { new NoteItem("MM421", "Rt shoulder", ifEmpty: true) }, dx: a.Dx),
            new InputItem(a.VisitKey, a.Chart, a.Name, a.Date, a.Memo, notes: new[] { new NoteItem("MM421", "Lt shoulder") }, dx: a.Dx),
            new InputItem(a.VisitKey, a.Chart, a.Name, a.Date, a.Memo, notes: a.Notes, dx: new[] { "M7531" }),
            new InputItem(a.VisitKey, a.Chart, a.Name, a.Date, a.Memo, notes: a.Notes),
        };
        foreach (var changed in changes)
        {
            Assert.StartsWith(PairA.Substring(0, 65), ItemHash.Pair(changed));
            Assert.NotEqual(PairA, ItemHash.Pair(changed));
        }

        // 특정내역만(x)과 메모 빈 줄(m)은 다르다
        var b = ItemB();
        Assert.NotEqual(ItemHash.Content(b), ItemHash.Content(new InputItem(b.VisitKey, b.Chart, b.Name, b.Date, "", dx: b.Dx)));
        Assert.Matches("^[0-9a-f]{64}:[0-9a-f]{64}$", ItemHash.Pair(b));
    }

    // ---- AC-19102.4 승인 서명 ----------------------------------------------------------------------------

    [Fact(DisplayName = "AC-19102.4 폰이 서명한 승인 글(design.md 2-5 시험 값)은 서명 열쇠로 맞고, all은 서수 순으로 줄 세워 잇는다")]
    public void SignatureVector()
    {
        var text = RemoteSignature.Text(Link, Institution, At, Nonce, new[] { PairB, PairA });
        Assert.Equal(text, RemoteSignature.Text(Link, Institution, At, Nonce, new[] { PairA, PairB }));
        Assert.EndsWith("\n49d1b987b4f11503855c01be78fc0fb859e9e0afe505c15f5bb66127f9a9951a", text);
        Assert.StartsWith("ssk-phone-input/1\n" + Link + "\n" + Institution + "\n" + At + "\n" + Nonce + "\n", text);
        Assert.True(RemoteSignature.Verify(SignKey, text, Sig));
    }

    [Fact(DisplayName = "AC-19102.4 글 한 자 · 기관기호 · 짝 id · 때 · nonce · 목록이 다르거나 서명 · 열쇠가 다르면 틀리다(예외 없이 거짓)")]
    public void SignatureTampered()
    {
        var all = new[] { PairA, PairB };
        Assert.False(RemoteSignature.Verify(SignKey, RemoteSignature.Text(Link, "87654321", At, Nonce, all), Sig));
        Assert.False(RemoteSignature.Verify(SignKey, RemoteSignature.Text("6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e6", Institution, At, Nonce, all), Sig));
        Assert.False(RemoteSignature.Verify(SignKey, RemoteSignature.Text(Link, Institution, "1766400000001", Nonce, all), Sig));
        Assert.False(RemoteSignature.Verify(SignKey, RemoteSignature.Text(Link, Institution, At, "AAECAwQFBgcICQoLDA0ODg==", all), Sig));
        Assert.False(RemoteSignature.Verify(SignKey, RemoteSignature.Text(Link, Institution, At, Nonce, new[] { PairA }), Sig));
        var text = RemoteSignature.Text(Link, Institution, At, Nonce, all);
        Assert.False(RemoteSignature.Verify(SignKey, text + " ", Sig));
        Assert.False(RemoteSignature.Verify(SignKey, text.Replace("ssk-phone-input/1", "ssk-phone-input/2"), Sig));
        Assert.False(RemoteSignature.Verify(PhoneKey, text, Sig));
        var flipped = Convert.FromBase64String(Sig);
        flipped[10] ^= 1;
        Assert.False(RemoteSignature.Verify(SignKey, text, Convert.ToBase64String(flipped)));
        Assert.False(RemoteSignature.Verify(SignKey, text, "AAAA"));
        Assert.False(RemoteSignature.Verify(SignKey, text, "not base64!"));
        Assert.False(RemoteSignature.Verify("B" + new string('A', 86) + "=", text, Sig));
    }

    [Fact(DisplayName = "AC-19102.4 .NET이 만든 P-256 서명(IEEE P1363 64바이트)도 같은 꼴로 맞는다(시험용 서명기가 폰과 같은 꼴)")]
    public void SignatureRoundTrip()
    {
        using var signer = PhoneSigner.Create();
        var text = RemoteSignature.Text(Link, Institution, At, Nonce, new[] { PairA });
        var sig = signer.Sign(text);
        Assert.Equal(88, sig.Length);
        Assert.True(RemoteSignature.Verify(signer.PublicKey, text, sig));
        Assert.False(RemoteSignature.Verify(SignKey, text, sig));
    }
}

/// <summary>시험용 폰 서명기: P-256 한 쌍, 공개 열쇠는 raw 65바이트(04 ‖ X ‖ Y) base64, 서명은 P1363 base64(폰 WebCrypto와 같은 꼴).</summary>
internal sealed class PhoneSigner : IDisposable
{
    private readonly ECDsa key;

    private PhoneSigner(ECDsa key)
    {
        this.key = key;
        var q = key.ExportParameters(false).Q;
        var raw = new byte[65];
        raw[0] = 4;
        Buffer.BlockCopy(q.X!, 0, raw, 1, 32);
        Buffer.BlockCopy(q.Y!, 0, raw, 33, 32);
        PublicKey = Convert.ToBase64String(raw);
    }

    public static PhoneSigner Create() => new PhoneSigner(ECDsa.Create(ECCurve.NamedCurves.nistP256));

    public string PublicKey { get; }

    public string Sign(string text) => Convert.ToBase64String(key.SignData(Encoding.UTF8.GetBytes(text), HashAlgorithmName.SHA256));

    public string Approve(string link, string institution, long at, string nonce, IEnumerable<string> all) =>
        Sign(RemoteSignature.Text(link, institution, at.ToString(System.Globalization.CultureInfo.InvariantCulture), nonce, all));

    public void Dispose() => key.Dispose();
}
