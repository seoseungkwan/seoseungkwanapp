using System;
using System.Collections.Generic;
using System.Text.Json;

namespace Precheck.Core.Update;

/// <summary>
/// 새 판 오류 번호(spec helper-direct AC-10809.4: 기록에는 오류 번호만). 글은 웹에 없다(도우미 기록에만 남음).
/// </summary>
public static class UpdateErrors
{
    /// <summary>알림 파일이 없거나 모양이 틀림.</summary>
    public const string Manifest = "E-UPDATE-MANIFEST";

    /// <summary>받은 zip의 SHA-256이 알림 파일 값과 다름.</summary>
    public const string Hash = "E-UPDATE-HASH";

    /// <summary>RSA-SHA256(PKCS#1 v1.5) 서명이 도우미 안 공개 열쇠로 맞지 않음.</summary>
    public const string Signature = "E-UPDATE-SIG";

    /// <summary>zip이 아님·크기 넘음·바꿀 수 없는 항목·app/PrecheckHelper.exe 없음.</summary>
    public const string Zip = "E-UPDATE-ZIP";
}

/// <summary>
/// 새 판 알림 파일 latest.json(spec helper-direct AC-10808.2, design.md 7.1·7.2): 정확히 네 칸
/// <c>{version, url, sha256, signature}</c>. 판은 X.Y.Z, url은 그 판 github 릴리스 zip 주소 하나, sha256은 소문자 16진 64자,
/// signature는 zip 바이트에 한 RSA-SHA256(PKCS#1 v1.5) 서명의 base64. 하나라도 틀리면 <see cref="Parse"/>가 null(아무것도 하지 않음).
/// </summary>
public sealed class UpdateManifest
{
    /// <summary>릴리스 zip 주소 앞부분. 뒤는 <c>{판}/precheck-helper-{판}.zip</c>.</summary>
    public const string ReleasePrefix = "https://github.com/seoseungkwan/seoseungkwanapp/releases/download/helper-v";

    private static readonly string[] Keys = { "version", "url", "sha256", "signature" };

    private readonly byte[] signature;

    private UpdateManifest(string version, SemVer number, string url, string sha256, string signatureText, byte[] signature)
    {
        Version = version;
        Number = number;
        Url = url;
        Sha256 = sha256;
        Signature = signatureText;
        this.signature = signature;
    }

    /// <summary>판 글자(X.Y.Z).</summary>
    public string Version { get; }

    /// <summary>판 번호(비교용).</summary>
    public SemVer Number { get; }

    /// <summary>zip 주소 = <see cref="ZipUrl"/>(Version).</summary>
    public string Url { get; }

    /// <summary>zip SHA-256(소문자 16진 64자).</summary>
    public string Sha256 { get; }

    /// <summary>서명 base64 글자(파일에 적힌 그대로).</summary>
    public string Signature { get; }

    /// <summary>서명 바이트. 꺼낼 때마다 새 배열이다.</summary>
    public byte[] SignatureBytes() => (byte[])signature.Clone();

    /// <summary>판 X.Y.Z의 릴리스 zip 주소.</summary>
    public static string ZipUrl(string version) => UpdateProduct.Bit.ZipUrl(version);

    /// <summary>이 알림 파일 판이 지금 판보다 높은가(AC-10808.3). 지금 판을 못 읽으면 false.</summary>
    public bool IsNewerThan(string? currentVersion) => SemVer.TryParse(currentVersion, out var current) && Number > current;

    /// <summary>알림 파일 바이트(UTF-8, 앞 BOM 허용) → 알림 파일. 비었거나 64KB를 넘거나 모양이 틀리면 null. product가 없으면 비트 도우미.</summary>
    public static UpdateManifest? Parse(byte[]? bytes, UpdateProduct? product = null)
    {
        if (bytes == null || bytes.Length == 0 || bytes.Length > UpdateHosts.ManifestMaxBytes) return null;
        var start = bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF ? 3 : 0;
        try
        {
            using var doc = JsonDocument.Parse(new ReadOnlyMemory<byte>(bytes, start, bytes.Length - start));
            return FromRoot(doc.RootElement, product ?? UpdateProduct.Bit);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    /// <summary>
    /// 판 · 해시 · 서명 글자만으로(의사랑 도우미 일꾼이 관으로 받은 것, spec uis-helper REQ-18116). 주소는 그 판의 정해진 주소다. 모양이 틀리면 null.
    /// </summary>
    public static UpdateManifest? Of(string? version, string? sha256, string? signature, UpdateProduct product)
    {
        if (version == null || sha256 == null || signature == null) return null;
        if (!SemVer.TryParse(version, out var number) || !IsLowerHex64(sha256)) return null;
        var bytes = StrictBase64(signature);
        return bytes == null ? null : new UpdateManifest(version, number, product.ZipUrl(version), sha256, signature, bytes);
    }

    private static UpdateManifest? FromRoot(JsonElement root, UpdateProduct product)
    {
        if (root.ValueKind != JsonValueKind.Object) return null;
        var values = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var p in root.EnumerateObject())
        {
            // 정해 둔 네 이름(대소문자까지)만, 한 번씩만, 글자 값만
            if (Array.IndexOf(Keys, p.Name) < 0 || values.ContainsKey(p.Name)) return null;
            if (p.Value.ValueKind != JsonValueKind.String) return null;
            values[p.Name] = p.Value.GetString() ?? "";
        }
        if (values.Count != Keys.Length) return null;

        var manifest = Of(values["version"], values["sha256"], values["signature"], product);
        return manifest != null && string.Equals(values["url"], manifest.Url, StringComparison.Ordinal) ? manifest : null;
    }

    private static bool IsLowerHex64(string text)
    {
        if (text.Length != 64) return false;
        foreach (var c in text)
        {
            if (!(c >= '0' && c <= '9') && !(c >= 'a' && c <= 'f')) return false;
        }
        return true;
    }

    /// <summary>
    /// 빈칸·줄바꿈 없는 표준 base64(A-Z a-z 0-9 + /, 끝에 = 두 개까지, 길이 4의 배수)만 푼다. Convert.FromBase64String은 빈칸을 넘겨서 먼저 본다.
    /// </summary>
    private static byte[]? StrictBase64(string text)
    {
        if (text.Length == 0 || text.Length % 4 != 0) return null;
        var pad = 0;
        for (var i = 0; i < text.Length; i++)
        {
            var c = text[i];
            if (c == '=')
            {
                pad++;
                continue;
            }
            if (pad > 0) return null;
            var ok = (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '+' || c == '/';
            if (!ok) return null;
        }
        if (pad > 2 || pad == text.Length) return null;
        try
        {
            var bytes = Convert.FromBase64String(text);
            return bytes.Length == 0 ? null : bytes;
        }
        catch (FormatException)
        {
            return null;
        }
    }
}
