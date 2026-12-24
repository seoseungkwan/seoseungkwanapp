using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Precheck.Core.Input;

namespace Precheck.Core.Phone;

/// <summary>폰 짝 오류 번호(spec phone-memo design.md 9절). 문구는 웹 lib/errors.ts 한 곳에 있다.</summary>
public static class PhoneErrors
{
    /// <summary>폰에서 누른 것을 확인하지 못했다: 서명 · 때 · 목록 · 다시 쓰기(AC-19110.1~.3).</summary>
    public const string Sign = "E-PHONE-SIGN";

    /// <summary>이 PC 도우미에 그 짝이 없다(AC-19110.1).</summary>
    public const string NotPaired = "E-PHONE-NOT-PAIRED";

    /// <summary>PC에서 먼저 확인할 것이 있어 폰 묶음은 넣지 않았다(AC-19110.5).</summary>
    public const string NeedPc = "E-PHONE-NEED-PC";
}

/// <summary>짝 창 · 폰 진행 창 글(시안 PC ② · ④ 그대로). 창 쪽(Precheck.Windows)은 이 글만 쓴다.</summary>
public static class PhonePrompt
{
    public const string PairTitle = "청구 도우미 · 폰 연결";
    public const string PairAsk = "폰에 보이는 숫자가 아래와 같으면 [연결]을 누르세요.";
    public const string PairNote = "연결하면, 이 PC의 청구 탭이 열려 있을 때 폰에서 [넣기]를 누른 메모를 이 PC가 비트에 넣습니다. 그때는 이 PC에서 다시 묻지 않습니다. 끊으려면 청구 탭의 [연결 끊기]를 누르세요.";

    /// <summary>의사랑 도우미의 짝 창(spec phone-erp-uis AC-20001.3): 이 PC가 하게 될 일이 비트와 다르다.</summary>
    public const string UisPairTitle = "의사랑 도우미 · 폰 연결";
    public const string UisPairNote = "연결하면, 폰에서 [채우고 저장]을 누른 숫자를 이 PC가 ERP 마감일지에 채우고 저장합니다. 그때는 이 PC에서 다시 묻지 않습니다. 끊으려면 ERP 마감 탭의 [연결 끊기]를 누르세요.";
    public const string Connect = "연결";
    public const string Cancel = "취소";

    public const string ProgressNote = "끝날 때까지 이 PC의 마우스 · 키보드를 쓰지 말아 주세요.";
    public const string Stop = "멈추기";

    /// <summary>폰 묶음 진행 줄(AC-19110.6). done은 폰 묶음 전체에서 센 수(from + 이 묶음에서 한 수), of는 폰 묶음 전체 수다.</summary>
    public static string Progress(int done, int of) =>
        "폰에서 청구메모를 넣는 중이에요 (" + done.ToString(CultureInfo.InvariantCulture) + "/" + of.ToString(CultureInfo.InvariantCulture) + "명)";
}

/// <summary>짝 id · 공개 열쇠 모양(design.md 2-1). 공개 열쇠 = raw 65바이트(04 ‖ X ‖ Y)의 표준 base64(88자).</summary>
public static class PhoneKeys
{
    private static readonly Regex LinkShape = new Regex("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\z", RegexOptions.CultureInvariant);
    private static readonly Regex KeyShape = new Regex("^B[A-Za-z0-9+/]{86}=\\z", RegexOptions.CultureInvariant);
    private static readonly Regex NonceShape = new Regex("^[A-Za-z0-9+/]{22}==\\z", RegexOptions.CultureInvariant);

    public static bool IsLink(string? link) => link != null && LinkShape.IsMatch(link);

    /// <summary>PC 한 번 값(design.md 2-2): 무작위 16바이트의 표준 base64(패딩 있음, 정확히 24자). 모양이 맞고 풀면 16바이트일 때만 참(예외 없음).</summary>
    public static bool IsNonce(string? nonce)
    {
        if (nonce == null || !NonceShape.IsMatch(nonce)) return false;
        try
        {
            return Convert.FromBase64String(nonce).Length == 16;
        }
        catch (FormatException)
        {
            return false;
        }
    }

    /// <summary>열쇠 글을 65바이트로 푼다. 모양이 틀리거나 압축 안 한 점(04)이 아니면 null.</summary>
    public static byte[]? Decode(string? key)
    {
        if (key == null || !KeyShape.IsMatch(key)) return null;
        byte[] raw;
        try
        {
            raw = Convert.FromBase64String(key);
        }
        catch (FormatException)
        {
            return null;
        }
        return raw.Length == 65 && raw[0] == 4 ? raw : null;
    }

    /// <summary>P-256 위의 점으로 읽히는 열쇠인가(못 읽으면 거짓, 예외 없음).</summary>
    public static bool IsKey(string? key)
    {
        var raw = Decode(key);
        if (raw == null) return false;
        try
        {
            using var ecdsa = Open(raw);
            return true;
        }
        catch (Exception e) when (IsKeyFailure(e))
        {
            return false;
        }
    }

    /// <summary>곡선 위에 없는 점 등: 윈도 CNG는 PlatformNotSupportedException(안에 CryptographicException)으로 알린다.</summary>
    internal static bool IsKeyFailure(Exception e) => e is CryptographicException || e is ArgumentException || e is PlatformNotSupportedException;

    internal static ECDsa Open(byte[] raw)
    {
        var x = new byte[32];
        var y = new byte[32];
        Buffer.BlockCopy(raw, 1, x, 0, 32);
        Buffer.BlockCopy(raw, 33, y, 0, 32);
        return ECDsa.Create(new ECParameters { Curve = ECCurve.NamedCurves.nistP256, Q = new ECPoint { X = x, Y = y } });
    }

    internal static byte[] Sha256(string text)
    {
        using var sha = SHA256.Create();
        return sha.ComputeHash(Encoding.UTF8.GetBytes(text));
    }

    internal static string Hex(byte[] bytes)
    {
        var text = new StringBuilder(bytes.Length * 2);
        foreach (var b in bytes) text.Append(b.ToString("x2", CultureInfo.InvariantCulture));
        return text.ToString();
    }
}

/// <summary>
/// 짝 숫자(design.md 2-2, AC-19102.1): 두 쪽이 같은 열쇠를 받았는지 사람이 눈으로 맞춰 본다.
/// d = SHA-256("ssk-phone-pair/2\n" + 짝 id + "\n" + PC 열쇠 + "\n" + 폰 열쇠 + "\n" + 서명 열쇠 + "\n" + PC 한 번 값), 숫자 = d 앞 4바이트(big-endian) % 1000000.
/// PC 한 번 값은 PC가 열쇠와 함께 먼저 잠가 두었다가(commit) 폰 열쇠를 본 뒤에 드러낸 값이라, 서버를 쥔 사람이 두 쪽 숫자를 맞춰 끼어들지 못한다.
/// </summary>
public static class PairCode
{
    public static string Compute(string link, string pcKey, string phoneKey, string signKey, string pcNonce)
    {
        var d = PhoneKeys.Sha256("ssk-phone-pair/2\n" + link + "\n" + pcKey + "\n" + phoneKey + "\n" + signKey + "\n" + pcNonce);
        var n = ((uint)d[0] << 24) | ((uint)d[1] << 16) | ((uint)d[2] << 8) | d[3];
        return (n % 1000000u).ToString("D6", CultureInfo.InvariantCulture);
    }

    /// <summary>보일 때: 앞 3 · 빈칸 · 뒤 3("888 517").</summary>
    public static string Format(string code)
    {
        if (code == null || code.Length != 6) throw new ArgumentException("짝 숫자는 6자리다", nameof(code));
        return code.Substring(0, 3) + " " + code.Substring(3);
    }
}

/// <summary>
/// 넣을 사람 줄의 내용 해시(design.md 2-4, AC-19102.3). 사람 id h = hex(SHA-256(내원 열쇠)), 내용 c = hex(SHA-256(canon)), 짝 글 = h + ":" + c.
/// canon = [extraOnly ? "x" : "m", memo, notes, dx]를 U+001E로 잇는다. notes는 코드 서수 순으로 code U+001F text U+001F (ifEmpty ? 1 : 0)를 U+001D로,
/// dx는 서수 순으로 U+001F로 잇는다. 웹 Worker와 같은 글이다.
/// </summary>
public static class ItemHash
{
    public static string Person(string visitKey) => PhoneKeys.Hex(PhoneKeys.Sha256(visitKey ?? ""));

    public static string Content(InputItem item)
    {
        if (item == null) throw new ArgumentNullException(nameof(item));
        var notes = string.Join("\u001d", item.Notes
            .OrderBy(note => note.Code, StringComparer.Ordinal)
            .Select(note => note.Code + "\u001f" + note.Text + "\u001f" + (note.IfEmpty ? "1" : "0")));
        var dx = string.Join("\u001f", item.Dx.OrderBy(code => code, StringComparer.Ordinal));
        var canon = string.Join("\u001e", item.ExtraOnly ? "x" : "m", item.ExtraOnly ? "" : item.Memo, notes, dx);
        // 바꾸거나 붙이는 사람만 비트 글을 끝에 잇는다: 없는 사람의 값은 0.32.0과 같다(AC-19110.3, 웹 canonOf와 같다)
        if (item.Replaces != null) canon += "\u001er\u001f" + item.Replaces;
        else if (item.Appends != null) canon += "\u001ea\u001f" + item.Appends;
        return PhoneKeys.Hex(PhoneKeys.Sha256(canon));
    }

    public static string Pair(InputItem item) => Person(item.VisitKey) + ":" + Content(item);
}

/// <summary>
/// 폰 승인 서명(design.md 2-5, AC-19102.4). 서명 글 = "ssk-phone-input/1\n" + 짝 id + "\n" + 기관기호 + "\n" + at + "\n" + nonce + "\n" + hex(SHA-256(all을 서수 순으로 줄바꿈으로 이은 글)).
/// ECDSA P-256 · SHA-256, 서명은 IEEE P1363(r ‖ s, 64바이트) base64 — WebCrypto와 .NET VerifyData의 기본 꼴이 같다.
/// </summary>
public static class RemoteSignature
{
    public static string Text(string link, string institution, string at, string nonce, IEnumerable<string> all)
    {
        if (all == null) throw new ArgumentNullException(nameof(all));
        var sorted = all.OrderBy(pair => pair, StringComparer.Ordinal).ToList();
        return "ssk-phone-input/1\n" + link + "\n" + institution + "\n" + at + "\n" + nonce + "\n" + PhoneKeys.Hex(PhoneKeys.Sha256(string.Join("\n", sorted)));
    }

    /// <summary>
    /// ERP 채우기 승인 서명 글(spec phone-erp design.md 3절). 머리가 청구메모 승인과 달라 서로 바꿔 쓸 수 없고, 끝은 폰에서 본 쪽지 글 그대로의 해시다.
    /// </summary>
    public static string ErpText(string link, string institution, string at, string nonce, string jobText)
    {
        if (jobText == null) throw new ArgumentNullException(nameof(jobText));
        return "ssk-phone-erp/1\n" + link + "\n" + institution + "\n" + at + "\n" + nonce + "\n" + PhoneKeys.Hex(PhoneKeys.Sha256(jobText));
    }

    /// <summary>서명 열쇠(공개 열쇠 글)로 확인한다. 열쇠 · 서명 모양이 틀리거나 맞지 않으면 거짓(예외 없음).</summary>
    public static bool Verify(string signKey, string text, string sig)
    {
        var raw = PhoneKeys.Decode(signKey);
        if (raw == null || text == null || sig == null) return false;
        byte[] signature;
        try
        {
            signature = Convert.FromBase64String(sig);
        }
        catch (FormatException)
        {
            return false;
        }
        if (signature.Length != 64) return false;
        try
        {
            using var ecdsa = PhoneKeys.Open(raw);
            return ecdsa.VerifyData(Encoding.UTF8.GetBytes(text), signature, HashAlgorithmName.SHA256);
        }
        catch (Exception e) when (PhoneKeys.IsKeyFailure(e))
        {
            return false;
        }
    }
}
