using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;

namespace Precheck.Core.Update;

/// <summary>바꿀 파일 하나: 설치 폴더 바로 아래 이름(예: PrecheckHelper.exe)과 내용.</summary>
public sealed class PackageFile
{
    public PackageFile(string name, byte[] bytes)
    {
        Name = name;
        Bytes = bytes;
    }

    public string Name { get; }

    public byte[] Bytes { get; }
}

/// <summary>zip 검사 결과. 통과면 Code가 null이고 바꿀 파일이 있다. 실패면 오류 번호 하나뿐이고 파일은 없다.</summary>
public sealed class PackageResult
{
    private static readonly IReadOnlyList<PackageFile> None = Array.AsReadOnly(Array.Empty<PackageFile>());

    private PackageResult(string? code, IReadOnlyList<PackageFile> files)
    {
        Code = code;
        Files = files;
    }

    public bool Ok => Code == null;

    /// <summary>실패 오류 번호(<see cref="UpdateErrors"/>). 통과면 null.</summary>
    public string? Code { get; }

    /// <summary>바꿀 파일(zip 차례). 실패면 비어 있다.</summary>
    public IReadOnlyList<PackageFile> Files { get; }

    internal static PackageResult Fail(string code) => new PackageResult(code, None);

    internal static PackageResult Pass(List<PackageFile> files) => new PackageResult(null, files.AsReadOnly());
}

/// <summary>
/// 받은 새 판 zip 검사(spec helper-direct AC-10809.1~.3, design.md 7.2): 크기 → SHA-256 → RSA-SHA256(PKCS#1 v1.5) 서명 → zip 항목.
/// 바꿀 파일은 <c>app/</c> 바로 아래 <c>.exe</c>·<c>.exe.config</c>·<c>.dll</c>뿐이고 <c>app/PrecheckHelper.exe</c>(의사랑 도우미는 그 이름표의 exe 모두)가 꼭 있어야 한다.
/// app/ 밖 파일(install.cmd·install.ps1·uninstall.ps1·host-manifest.json·README.md 등)은 넣지 않고 넘긴다.
/// 어느 항목이든 <c>..</c>·<c>.</c>·빈 칸·절대 경로·드라이브·역슬래시·제어 글자가 있으면 zip 전체를 버린다.
/// </summary>
public static class PackageCheck
{
    /// <summary>바꿀 파일이 있는 zip 안 폴더.</summary>
    public const string AppFolder = "app";

    /// <summary>꼭 있어야 하는 도우미 실행 파일(app/ 아래).</summary>
    public const string MainExe = "PrecheckHelper.exe";

    /// <summary>app/ 파일을 다 풀었을 때 합 한도(아주 커지는 zip 막기). 지금 판은 4MB쯤.</summary>
    public const long MaxUnpackedBytes = 64L * 1024 * 1024;

    /// <summary>zip 항목 수 한도.</summary>
    public const int MaxEntries = 1000;

    /// <summary>바꿀 수 있는 확장자(대소문자 무시). .exe.config는 .config 하나만으로는 받지 않는다.</summary>
    private static readonly string[] AllowedEndings = { ".exe.config", ".exe", ".dll" };

    /// <summary>윈도 장치 이름(점 앞 이름이 이것이면 파일이 아니라 장치를 가리킨다).</summary>
    private static readonly string[] DeviceNames =
    {
        "CON", "PRN", "AUX", "NUL",
        "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
        "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    };

    private const string BadNameChars = "\\:<>\"|?*";

    /// <summary>zip 바이트를 알림 파일·공개 열쇠로 검사한다. 예외를 던지지 않고 결과 하나를 돌려준다. product가 없으면 비트 도우미.</summary>
    public static PackageResult Verify(byte[]? zip, UpdateManifest? manifest, RSAParameters publicKey, UpdateProduct? product = null)
    {
        if (zip == null || zip.Length == 0 || zip.Length > UpdateHosts.ZipMaxBytes) return PackageResult.Fail(UpdateErrors.Zip);
        if (manifest == null) return PackageResult.Fail(UpdateErrors.Manifest);
        if (!string.Equals(Sha256Hex(zip), manifest.Sha256, StringComparison.Ordinal)) return PackageResult.Fail(UpdateErrors.Hash);
        if (!SignatureOk(zip, manifest.SignatureBytes(), publicKey)) return PackageResult.Fail(UpdateErrors.Signature);
        var files = ReadApp(zip, (product ?? UpdateProduct.Bit).MainExes);
        return files == null ? PackageResult.Fail(UpdateErrors.Zip) : PackageResult.Pass(files);
    }

    private static string Sha256Hex(byte[] data)
    {
        using var sha = SHA256.Create();
        var hash = sha.ComputeHash(data);
        var text = new StringBuilder(hash.Length * 2);
        foreach (var b in hash) text.Append(b.ToString("x2", CultureInfo.InvariantCulture));
        return text.ToString();
    }

    private static bool SignatureOk(byte[] data, byte[] signature, RSAParameters publicKey)
    {
        if (publicKey.Modulus == null || publicKey.Modulus.Length == 0 || publicKey.Exponent == null || publicKey.Exponent.Length == 0) return false;
        try
        {
            using var rsa = RSA.Create();
            rsa.ImportParameters(new RSAParameters { Modulus = publicKey.Modulus, Exponent = publicKey.Exponent });
            return rsa.VerifyData(data, signature, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        }
        catch (CryptographicException)
        {
            return false;
        }
        catch (ArgumentException)
        {
            return false;
        }
        catch (NotSupportedException)
        {
            return false;
        }
    }

    /// <summary>항목을 모두 보고 바꿀 파일을 읽는다. 하나라도 틀리면 null.</summary>
    private static List<PackageFile>? ReadApp(byte[] zip, IReadOnlyList<string> mainExes)
    {
        try
        {
            using var archive = new ZipArchive(new MemoryStream(zip, writable: false), ZipArchiveMode.Read);
            if (archive.Entries.Count > MaxEntries) return null;
            var files = new List<PackageFile>();
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var missing = new HashSet<string>(mainExes, StringComparer.OrdinalIgnoreCase);
            long total = 0;
            foreach (var entry in archive.Entries)
            {
                var full = entry.FullName;
                var isFolder = full.EndsWith("/", StringComparison.Ordinal);
                var segments = (isFolder ? full.Substring(0, full.Length - 1) : full).Split('/');
                if (!SafePath(full, segments)) return null;
                if (!seen.Add(full)) return null;
                if (isFolder && entry.Length != 0) return null;

                var inApp = string.Equals(segments[0], AppFolder, StringComparison.OrdinalIgnoreCase);
                if (!inApp) continue; // app/ 밖은 설치하지 않는다(맨 위 설치 파일 등)
                if (isFolder)
                {
                    // app/ 폴더 항목만 받는다. app 아래 하위 폴더는 없다
                    if (segments.Length != 1) return null;
                    continue;
                }
                if (segments.Length != 2) return null;
                var name = segments[1];
                if (!Installable(name)) return null;

                total += entry.Length;
                if (entry.Length < 0 || total > MaxUnpackedBytes) return null;
                var bytes = ReadEntry(entry, MaxUnpackedBytes - (total - entry.Length));
                if (bytes == null) return null;
                missing.Remove(name);
                files.Add(new PackageFile(name, bytes));
            }
            return missing.Count == 0 ? files : null;
        }
        catch (InvalidDataException)
        {
            return null;
        }
        catch (IOException)
        {
            return null;
        }
        catch (NotSupportedException)
        {
            return null;
        }
        catch (ArgumentException)
        {
            return null;
        }
    }

    /// <summary>
    /// 경로 글자 검사(모든 항목): 비지 않음, 역슬래시·드라이브 콜론·윈도 금지 글자·제어 글자 없음, / 로 시작하지 않음,
    /// 칸마다 비지 않고 . · .. 이 아니며 점·빈칸으로 끝나지 않음.
    /// </summary>
    private static bool SafePath(string full, string[] segments)
    {
        if (full.Length == 0 || full.Length > 260) return false;
        foreach (var c in full)
        {
            if (c < 0x20 || c == 0x7F || BadNameChars.IndexOf(c) >= 0) return false;
        }
        foreach (var segment in segments)
        {
            if (segment.Length == 0 || segment == "." || segment == "..") return false;
            var last = segment[segment.Length - 1];
            if (last == '.' || last == ' ') return false;
        }
        return true;
    }

    /// <summary>app/ 아래 이름: 정해 둔 확장자 앞에 이름이 있고, 장치 이름이 아님.</summary>
    private static bool Installable(string name)
    {
        string? ending = null;
        foreach (var e in AllowedEndings)
        {
            if (name.EndsWith(e, StringComparison.OrdinalIgnoreCase))
            {
                ending = e;
                break;
            }
        }
        if (ending == null || name.Length <= ending.Length) return false;
        var dot = name.IndexOf('.');
        var stem = dot < 0 ? name : name.Substring(0, dot);
        if (stem.Length == 0) return false;
        foreach (var device in DeviceNames)
        {
            if (string.Equals(stem.TrimEnd(' '), device, StringComparison.OrdinalIgnoreCase)) return false;
        }
        return true;
    }

    /// <summary>항목 하나를 한도(limit)까지만 읽는다. 적힌 크기와 실제 크기가 다르거나 한도를 넘으면 null.</summary>
    private static byte[]? ReadEntry(ZipArchiveEntry entry, long limit)
    {
        using var input = entry.Open();
        using var output = new MemoryStream();
        var buffer = new byte[81920];
        long read = 0;
        int n;
        while ((n = input.Read(buffer, 0, buffer.Length)) > 0)
        {
            read += n;
            if (read > limit || read > entry.Length) return null;
            output.Write(buffer, 0, n);
        }
        return read == entry.Length ? output.ToArray() : null;
    }
}
