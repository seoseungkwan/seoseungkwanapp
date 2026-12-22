using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Reflection.Emit;
using System.Security.Cryptography;
using System.Text;
using ErpAuto.Agent;
using ErpAuto.Core.Contracts;
using ErpAuto.Windows.Tests.Agent;
using Precheck.Windows.Update;

namespace ErpAuto.Windows.Tests.Update;

// spec uis-helper TASK-4 시험 도움: 시험 안에서 만든 열쇠 · 가짜 새 판 zip(판 번호가 든 빈 exe) · 임시 설치 폴더 · 가짜 HTTP.
// 진짜 서명 열쇠 · 진짜 설치 폴더 · 예약 작업 · 네트워크는 쓰지 않는다

internal static class UpdateKit
{
    public const string Installed = "1.1.0";
    public const string Next = "1.2.0";

    private static readonly RSAParameters Signer = NewKey();
    private static readonly RSAParameters Stranger = NewKey();

    public static RSAParameters PublicKey => new() { Modulus = Signer.Modulus, Exponent = Signer.Exponent };

    private static RSAParameters NewKey()
    {
        using var rsa = new RSACryptoServiceProvider(2048) { PersistKeyInCsp = false };
        return rsa.ExportParameters(true);
    }

    public static string Sign(byte[] data, bool stranger = false)
    {
        using var rsa = RSA.Create();
        rsa.ImportParameters(stranger ? Stranger : Signer);
        return Convert.ToBase64String(rsa.SignData(data, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1));
    }

    public static string Sha(byte[] data)
    {
        using var sha = SHA256.Create();
        return string.Concat(sha.ComputeHash(data).Select(b => b.ToString("x2", CultureInfo.InvariantCulture)));
    }

    /// <summary>어셈블리 이름 · 판만 든 빈 exe</summary>
    public static byte[] Exe(string name, string version)
    {
        var dir = Path.Combine(Path.GetTempPath(), "erpauto-exe-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        try
        {
            var made = AppDomain.CurrentDomain.DefineDynamicAssembly(new AssemblyName(name) { Version = new Version(version + ".0") }, AssemblyBuilderAccess.Save, dir);
            made.DefineDynamicModule(name, name + ".exe");
            made.Save(name + ".exe");
            return File.ReadAllBytes(Path.Combine(dir, name + ".exe"));
        }
        finally
        {
            Directory.Delete(dir, true);
        }
    }

    public static byte[] Zip(params (string Name, byte[] Bytes)[] files)
    {
        using var buffer = new MemoryStream();
        using (var zip = new ZipArchive(buffer, ZipArchiveMode.Create, true))
        {
            foreach (var (name, bytes) in files)
            {
                using var to = zip.CreateEntry(name).Open();
                to.Write(bytes, 0, bytes.Length);
            }
        }
        return buffer.ToArray();
    }

    /// <summary>의사랑 도우미 릴리스 zip과 같은 모양(app\ + 설치 파일)</summary>
    public static byte[] Release(string version = Next, string? trayVersion = null) => Zip(
        ("설치.cmd", Encoding.ASCII.GetBytes("@echo off")),
        ("tasks/tray.xml", Encoding.ASCII.GetBytes("<Task />")),
        ("app/ErpAuto.exe", Exe("ErpAuto", trayVersion ?? version)),
        ("app/ErpAutoAgent.exe", Exe("ErpAutoAgent", version)),
        ("app/ErpAuto.Core.dll", Encoding.ASCII.GetBytes("core " + version)),
        ("app/New.dll", Encoding.ASCII.GetBytes("new " + version)));

    public static AgentRequest Request(byte[] zip, string version = Next, string? sig = null, string? sha = null) => new()
    {
        Id = 1,
        Command = AgentCommand.Update,
        Version = version,
        Sha256 = sha ?? Sha(zip),
        Sig = sig ?? Sign(zip),
        Zip = Convert.ToBase64String(zip),
    };

    public static byte[] Manifest(byte[] zip, string version = Next) => Encoding.UTF8.GetBytes(
        "{\"version\":\"" + version + "\",\"url\":\"" + ZipUrl(version) + "\",\"sha256\":\"" + Sha(zip) + "\",\"signature\":\"" + Sign(zip) + "\"}");

    public const string ManifestUrl = "https://n-medi.vercel.app/uis-helper-update/latest.json";

    public static string ZipUrl(string version) =>
        "https://github.com/seoseungkwan/seoseungkwanapp/releases/download/uis-helper-v" + version + "/uis-helper-" + version + ".zip";
}

/// <summary>임시 설치 폴더(app)와 그 PC 자료 폴더(data). 자료는 바꾸기가 건드리면 안 된다</summary>
internal sealed class FakeInstall : IDisposable
{
    public readonly string Root = AgentKit.NewTemp();
    public readonly List<string> Did = new();
    public string App => Path.Combine(Root, "app");
    public string Data => Path.Combine(Root, "data");
    /// <summary>새 트레이가 켜지면 하는 일</summary>
    public Action Started = () => { };
    public Func<bool> TrayGone = () => true;
    public bool Ready;

    public FakeInstall()
    {
        Put(App, "ErpAuto.exe", "old tray");
        Put(App, "ErpAutoAgent.exe", "old agent");
        Put(App, "ErpAuto.Core.dll", "old core");
        Put(App, "Other.dll", "old other");
        Put(Data, "settings.json", "{\"mine\":1}");
        Put(Path.Combine(Data, "store"), "people.dat", "locked");
    }

    public static void Put(string dir, string name, string text)
    {
        Directory.CreateDirectory(dir);
        File.WriteAllText(Path.Combine(dir, name), text);
    }

    /// <summary>파일을 갈 때마다 그 이름과 함께 바로 앞에 부른다(던지면 그때 PC가 꺼진 것)</summary>
    public Action<string> Putting = _ => { };

    public UpdateSwap Swap() => new(new UpdateParts
    {
        Put = (from, to) =>
        {
            Putting(Path.GetFileName(to));
            UpdateSwap.Put(from, to);
        },
        AppDir = App,
        Installed = UpdateKit.Installed,
        Key = UpdateKit.PublicKey,
        TrayGone = _ =>
        {
            Did.Add("gone:" + File.ReadAllText(Path.Combine(App, "ErpAuto.Core.dll")));
            return TrayGone();
        },
        StartTray = () =>
        {
            Did.Add("start:" + File.ReadAllText(Path.Combine(App, "ErpAuto.Core.dll")));
            Started();
        },
        KillTray = () => Did.Add("kill"),
        Ready = (version, since) => version == UpdateKit.Next && Ready,
        ReadyWait = TimeSpan.FromMilliseconds(200),
        StartAgain = TimeSpan.FromSeconds(30),
    });

    /// <summary>모든 파일의 이름과 내용</summary>
    public string Photo(string dir) => string.Join("\n", Directory.GetFiles(dir, "*", SearchOption.AllDirectories)
        .OrderBy(f => f, StringComparer.Ordinal).Select(f => f.Substring(dir.Length) + "=" + UpdateKit.Sha(File.ReadAllBytes(f))));

    public void Dispose() => AgentKit.Wipe(Root);
}

/// <summary>주소마다 정해 둔 답. 없으면 404(아직 릴리스가 없는 사이트)</summary>
internal sealed class FakeSite : IUpdateTransport
{
    public readonly Dictionary<string, byte[]> Files = new();
    public readonly List<string> Asked = new();

    public void Release(byte[] zip, string version = UpdateKit.Next)
    {
        Files[UpdateKit.ManifestUrl] = UpdateKit.Manifest(zip, version);
        Files[UpdateKit.ZipUrl(version)] = zip;
    }

    public UpdateReply Get(Uri url, int maxBytes)
    {
        lock (Asked) Asked.Add(url.AbsoluteUri);
        return Files.TryGetValue(url.AbsoluteUri, out var body) ? new UpdateReply(200, null, body) : new UpdateReply(404, null, null);
    }
}
