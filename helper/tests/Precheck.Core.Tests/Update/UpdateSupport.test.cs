using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using Precheck.Core.Update;

namespace Precheck.Core.Tests.Update;

/// <summary>
/// 새 판 시험 공용(spec helper-direct TASK-3): 시험 안에서 만든 RSA 열쇠, 메모리 zip, 알림 파일 JSON.
/// 열쇠·zip·판 번호는 모두 지어낸 것이다(진짜 서명 열쇠·진짜 릴리스와 상관없음).
/// </summary>
internal static class UpdateFake
{
    public const string Version = "0.19.1";

    /// <summary>판 X.Y.Z의 zip 주소(AC-10808.2). 시험은 규칙을 코드에서 가져오지 않고 글로 적는다.</summary>
    public static string ZipUrl(string version) =>
        "https://github.com/seoseungkwan/seoseungkwanapp/releases/download/helper-v" + version + "/precheck-helper-" + version + ".zip";

    private static readonly Lazy<RSAParameters> SignerKey = new Lazy<RSAParameters>(() => NewKey());
    private static readonly Lazy<RSAParameters> StrangerKey = new Lazy<RSAParameters>(() => NewKey());

    /// <summary>도우미 안에 들어갈 공개 열쇠(시험용).</summary>
    public static RSAParameters PublicKey => Public(SignerKey.Value);

    /// <summary>우리 것이 아닌 다른 열쇠의 비밀 부분.</summary>
    public static RSAParameters StrangerPrivate => StrangerKey.Value;

    public static RSAParameters SignerPrivate => SignerKey.Value;

    private static RSAParameters NewKey()
    {
        using var rsa = RSA.Create(2048);
        return rsa.ExportParameters(true);
    }

    private static RSAParameters Public(RSAParameters p) => new RSAParameters { Modulus = p.Modulus, Exponent = p.Exponent };

    public static byte[] Sign(byte[] data, RSAParameters? privateKey = null)
    {
        using var rsa = RSA.Create();
        rsa.ImportParameters(privateKey ?? SignerKey.Value);
        return rsa.SignData(data, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
    }

    public static string Sha256Hex(byte[] data)
    {
        using var sha = SHA256.Create();
        return string.Concat(sha.ComputeHash(data).Select(b => b.ToString("x2", System.Globalization.CultureInfo.InvariantCulture)));
    }

    public static byte[] B(string text) => Encoding.UTF8.GetBytes(text);

    /// <summary>지금 릴리스 zip과 같은 모양(맨 위 설치 파일 다섯 + app\ exe·config·dll).</summary>
    public static List<KeyValuePair<string, byte[]?>> GoodEntries() => new List<KeyValuePair<string, byte[]?>>
    {
        E("app/Precheck.Core.dll", B("MZ fake core")),
        E("app/PrecheckHelper.exe", B("MZ fake helper " + Version)),
        E("app/PrecheckHelper.exe.config", B("<configuration />")),
        E("app/System.Text.Json.dll", B("MZ fake json")),
        E("host-manifest.json", B("{}")),
        E("install.cmd", B("@echo off")),
        E("install.ps1", B("# fake install")),
        E("README.md", B("fake")),
        E("uninstall.ps1", B("# fake uninstall")),
    };

    public static KeyValuePair<string, byte[]?> E(string name, byte[]? data) => new KeyValuePair<string, byte[]?>(name, data);

    /// <summary>항목 차례대로 zip을 만든다. data가 null이면 빈 항목(폴더 항목 등).</summary>
    public static byte[] Zip(IEnumerable<KeyValuePair<string, byte[]?>> entries)
    {
        var zip = new FakeZip();
        foreach (var pair in entries) zip.Add(pair.Key, pair.Value);
        return zip.ToArray();
    }

    public static string Json(string version, string url, string sha256, string signature) =>
        "{\"version\":\"" + version + "\",\"url\":\"" + url + "\",\"sha256\":\"" + sha256 + "\",\"signature\":\"" + signature + "\"}";

    /// <summary>zip에 맞는 알림 파일(시험 열쇠로 서명). 파일 모양이 틀리면 시험이 여기서 멈춘다.</summary>
    public static UpdateManifest ManifestFor(byte[] zip, RSAParameters? privateKey = null, string version = Version, byte[]? signedBytes = null)
    {
        var json = Json(version, ZipUrl(version), Sha256Hex(zip), Convert.ToBase64String(Sign(signedBytes ?? zip, privateKey)));
        return UpdateManifest.Parse(B(json)) ?? throw new InvalidOperationException("시험 알림 파일을 읽지 못했다");
    }
}

/// <summary>
/// 시험용 zip 쓰개(PKZIP 2.0: 지역 머리 + 본문 + 가운데 목록 + 끝 기록, 이름 UTF-8). ZipArchive를 쓰지 않는 까닭: 시험 프로젝트의
/// net48 대상은 System.IO.Compression.dll을 참조하지 않는다(DeflateStream은 System.dll에 있음). 항목 이름을 손대지 않고 그대로 적는다.
/// </summary>
internal sealed class FakeZip
{
    private static readonly uint[] CrcTable = MakeCrcTable();
    private readonly MemoryStream body = new MemoryStream();
    private readonly MemoryStream central = new MemoryStream();
    private int count;

    /// <summary>항목 하나. 내용이 있으면 deflate, 없으면(null·빈 것) 저장 방식 0바이트.</summary>
    public FakeZip Add(string name, byte[]? data) =>
        data == null || data.Length == 0 ? Put(name, 0, 0, 0, Array.Empty<byte>()) : AddChunks(name, 1, _ => data);

    /// <summary>chunk(0..chunks-1)를 차례로 이어 deflate한 항목(큰 항목을 메모리에 다 두지 않고 만든다).</summary>
    public FakeZip AddChunks(string name, int chunks, Func<int, byte[]> chunk)
    {
        var crc = 0xFFFFFFFFu;
        long size = 0;
        byte[] packed;
        using (var ms = new MemoryStream())
        {
            using (var deflate = new DeflateStream(ms, CompressionMode.Compress, leaveOpen: true))
            {
                for (var i = 0; i < chunks; i++)
                {
                    var c = chunk(i);
                    foreach (var b in c) crc = CrcTable[(crc ^ b) & 0xFF] ^ (crc >> 8);
                    size += c.Length;
                    deflate.Write(c, 0, c.Length);
                }
            }
            packed = ms.ToArray();
        }
        return Put(name, 8, crc ^ 0xFFFFFFFFu, size, packed);
    }

    private FakeZip Put(string name, ushort method, uint crc, long size, byte[] packed)
    {
        var nameBytes = Encoding.UTF8.GetBytes(name);
        var offset = (uint)body.Position;
        U32(body, 0x04034b50);
        U16(body, 20);
        U16(body, 0x0800);
        U16(body, method);
        U16(body, 0);
        U16(body, 0x21);
        U32(body, crc);
        U32(body, (uint)packed.Length);
        U32(body, (uint)size);
        U16(body, (ushort)nameBytes.Length);
        U16(body, 0);
        body.Write(nameBytes, 0, nameBytes.Length);
        body.Write(packed, 0, packed.Length);

        U32(central, 0x02014b50);
        U16(central, 20);
        U16(central, 20);
        U16(central, 0x0800);
        U16(central, method);
        U16(central, 0);
        U16(central, 0x21);
        U32(central, crc);
        U32(central, (uint)packed.Length);
        U32(central, (uint)size);
        U16(central, (ushort)nameBytes.Length);
        U16(central, 0);
        U16(central, 0);
        U16(central, 0);
        U16(central, 0);
        U32(central, 0);
        U32(central, offset);
        central.Write(nameBytes, 0, nameBytes.Length);
        count++;
        return this;
    }

    public byte[] ToArray()
    {
        using var all = new MemoryStream();
        body.Position = 0;
        body.CopyTo(all);
        var centralOffset = (uint)all.Position;
        central.Position = 0;
        central.CopyTo(all);
        U32(all, 0x06054b50);
        U16(all, 0);
        U16(all, 0);
        U16(all, (ushort)count);
        U16(all, (ushort)count);
        U32(all, (uint)central.Length);
        U32(all, centralOffset);
        U16(all, 0);
        body.Position = body.Length;
        central.Position = central.Length;
        return all.ToArray();
    }

    private static void U16(Stream s, ushort v)
    {
        s.WriteByte((byte)v);
        s.WriteByte((byte)(v >> 8));
    }

    private static void U32(Stream s, uint v)
    {
        U16(s, (ushort)v);
        U16(s, (ushort)(v >> 16));
    }

    private static uint[] MakeCrcTable()
    {
        var table = new uint[256];
        for (var n = 0u; n < 256; n++)
        {
            var c = n;
            for (var k = 0; k < 8; k++) c = (c & 1) != 0 ? 0xEDB88320u ^ (c >> 1) : c >> 1;
            table[n] = c;
        }
        return table;
    }
}
