using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Precheck.Core.Update;

namespace Precheck.Windows.Tests.Update;

/// <summary>
/// 새 판 시험이 같이 쓰는 것(helper-direct design.md 7.2·7.3): 임시 폴더(설치 폴더 · data\ · logs\ · 설치 폴더 밖 칸)와 그 안 모든 파일의 사진,
/// 시험 안에서 만든 열쇠로 서명한 가짜 새 판(zip · 알림 파일), 이 PC 안 127.0.0.1의 작은 가짜 HTTP 서버. 진짜 네트워크 · 진짜 설치 폴더는 쓰지 않는다.
/// </summary>
internal sealed class TempRoot : IDisposable
{
    public TempRoot()
    {
        Root = Path.Combine(Path.GetTempPath(), "precheck-update-" + Guid.NewGuid().ToString("N"));
        Install = Path.Combine(Root, "PrecheckHelper");
        Outside = Path.Combine(Root, "outside");
        Directory.CreateDirectory(Install);
        Directory.CreateDirectory(Outside);
    }

    /// <summary>모든 것이 이 아래에 있다.</summary>
    public string Root { get; }

    /// <summary>가짜 설치 폴더(%LOCALAPPDATA%\Seoseungkwan\PrecheckHelper 자리).</summary>
    public string Install { get; }

    /// <summary>설치 폴더 밖(건드리면 안 되는 곳).</summary>
    public string Outside { get; }

    public string InInstall(params string[] parts) => Path.Combine(new[] { Install }.Concat(parts).ToArray());

    public void Write(string path, string text)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, text, new UTF8Encoding(false));
    }

    public string Read(string path) => File.ReadAllText(path, Encoding.UTF8);

    /// <summary>지금 설치된 옛 판(0.18.2)처럼 꾸민다: 프로그램 파일 · 등록 파일 · data\ · logs\ · 설치 폴더 밖 파일.</summary>
    public void SeedOldInstall()
    {
        Write(InInstall("PrecheckHelper.exe"), "old exe");
        Write(InInstall("PrecheckHelper.exe.config"), "old config");
        Write(InInstall("Precheck.Core.dll"), "old core");
        Write(InInstall("Obsolete.dll"), "old obsolete");
        Write(InInstall("com.seoseungkwan.precheck.json"), "{\"path\":\"old\"}");
        Write(InInstall("uninstall.ps1"), "# old uninstall");
        Write(InInstall("data", "update-state.json"), "{}");
        Write(InInstall("data", "work-store.bin"), "고치던 메모(암호화)");
        Write(InInstall("data", "Precheck.Core.dll.old"), "data 안 이름만 닮은 파일");
        Write(InInstall("logs", "helper-20261210.log"), "2026-12-10T09:00:00.000+09:00 hello -");
        Write(Path.Combine(Outside, "PrecheckHelper.exe.old"), "밖의 파일");
        Write(Path.Combine(Outside, "keep.txt"), "밖의 파일 둘");
    }

    /// <summary>폴더 안 모든 파일(상대 경로 → 내용). 설치 폴더 밖·data\·logs\가 그대로인지 보려고.</summary>
    public static SortedDictionary<string, string> Snapshot(string folder)
    {
        var files = new SortedDictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (!Directory.Exists(folder)) return files;
        foreach (var file in Directory.GetFiles(folder, "*", SearchOption.AllDirectories))
        {
            files[file.Substring(folder.Length).TrimStart('\\')] = File.ReadAllText(file, Encoding.UTF8);
        }
        return files;
    }

    public void Dispose()
    {
        for (var i = 0; i < 20; i++)
        {
            try
            {
                if (Directory.Exists(Root)) Directory.Delete(Root, true);
                return;
            }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
            {
                Thread.Sleep(100);
            }
        }
    }
}

/// <summary>시험 안에서 만든 열쇠로 서명한 가짜 새 판: zip(app\ 아래 파일들)과 알림 파일 바이트.</summary>
internal sealed class TestRelease
{
    private static readonly Lazy<RSACng> SharedKey = new Lazy<RSACng>(() => new RSACng(2048));

    public TestRelease(string version, params (string Name, string Text)[] appFiles)
    {
        Version = version;
        Zip = MakeZip(appFiles.Length == 0 ? new[] { ("PrecheckHelper.exe", "new exe " + version) } : appFiles);
        Manifest = MakeManifest(version, Zip, Sign(Zip));
    }

    public string Version { get; }

    public byte[] Zip { get; }

    public byte[] Manifest { get; }

    public static RSAParameters PublicKey => SharedKey.Value.ExportParameters(false);

    public UpdateManifest Parsed => UpdateManifest.Parse(Manifest) ?? throw new InvalidOperationException("알림 파일을 만들지 못했다");

    public static byte[] Sign(byte[] data) => SharedKey.Value.SignData(data, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);

    public static byte[] MakeZip(IEnumerable<(string Name, string Text)> appFiles)
    {
        using var ms = new MemoryStream();
        using (var zip = new ZipArchive(ms, ZipArchiveMode.Create, true))
        {
            foreach (var (name, text) in appFiles)
            {
                var entry = zip.CreateEntry("app/" + name);
                using var stream = entry.Open();
                var bytes = Encoding.UTF8.GetBytes(text);
                stream.Write(bytes, 0, bytes.Length);
            }
            var readme = zip.CreateEntry("README.md");
            using (var stream = readme.Open())
            {
                var bytes = Encoding.UTF8.GetBytes("# 설치 안내");
                stream.Write(bytes, 0, bytes.Length);
            }
        }
        return ms.ToArray();
    }

    public static byte[] MakeManifest(string version, byte[] zip, byte[] signature)
    {
        using var sha = SHA256.Create();
        var hash = string.Concat(sha.ComputeHash(zip).Select(b => b.ToString("x2", CultureInfo.InvariantCulture)));
        var json = "{\"version\":\"" + version + "\",\"url\":\"" + UpdateManifest.ZipUrl(version) + "\",\"sha256\":\"" + hash
            + "\",\"signature\":\"" + Convert.ToBase64String(signature) + "\"}";
        return Encoding.UTF8.GetBytes(json);
    }
}

/// <summary>
/// 요청을 차례로 받아 정해 둔 답 바이트를 쓰는 가짜 HTTP 서버(127.0.0.1 빈 번호). 받은 요청 머리를 모아 둔다.
/// 진짜 새 판 주소(https)는 시험용 만들기 길(route)로 이 서버의 http 주소로 돌린다.
/// </summary>
internal sealed class FakeHttp : IDisposable
{
    private readonly TcpListener listener = new TcpListener(IPAddress.Loopback, 0);
    private readonly Task serving;
    private readonly object gate = new object();
    private readonly List<string> received = new List<string>();
    private int accepted;

    public FakeHttp(TimeSpan delay, params byte[][] responses)
    {
        listener.Start();
        serving = Task.Run(() =>
        {
            foreach (var response in responses)
            {
                TcpClient client;
                try
                {
                    client = listener.AcceptTcpClient();
                }
                catch (Exception e) when (e is SocketException || e is ObjectDisposedException || e is InvalidOperationException)
                {
                    return;
                }
                Interlocked.Increment(ref accepted);
                using (client)
                using (var stream = client.GetStream())
                {
                    try
                    {
                        var head = ReadHead(stream);
                        lock (gate) received.Add(head);
                        if (delay > TimeSpan.Zero) Thread.Sleep(delay);
                        stream.Write(response, 0, response.Length);
                    }
                    catch (IOException)
                    {
                        // 받는 쪽이 먼저 끊었다(한도 넘음 · 시간 넘음)
                    }
                }
            }
        });
    }

    public FakeHttp(params byte[][] responses) : this(TimeSpan.Zero, responses) { }

    public int Port => ((IPEndPoint)listener.LocalEndpoint).Port;

    public int Accepted => Volatile.Read(ref accepted);

    public List<string> Received
    {
        get
        {
            lock (gate) return received.ToList();
        }
    }

    /// <summary>https 주소의 경로·물음표 뒤를 그대로 이 서버로 돌린다.</summary>
    public Uri Route(Uri uri) => new Uri("http://127.0.0.1:" + Port + uri.PathAndQuery);

    public static byte[] Response(int status, string reason, byte[] body, params string[] headers)
    {
        var head = "HTTP/1.1 " + status + " " + reason + "\r\n" + string.Concat(headers.Select(h => h + "\r\n"))
            + "Content-Length: " + body.Length + "\r\nConnection: close\r\n\r\n";
        return Encoding.ASCII.GetBytes(head).Concat(body).ToArray();
    }

    /// <summary>Content-Length 없이 몸통을 보내고 닫는 답(길이를 미리 모르는 몸통).</summary>
    public static byte[] Unsized(byte[] body) =>
        Encoding.ASCII.GetBytes("HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n").Concat(body).ToArray();

    private static string ReadHead(NetworkStream stream)
    {
        var head = new List<byte>();
        while (!(head.Count >= 4 && head[head.Count - 4] == '\r' && head[head.Count - 3] == '\n' && head[head.Count - 2] == '\r' && head[head.Count - 1] == '\n'))
        {
            var b = stream.ReadByte();
            if (b < 0) break;
            head.Add((byte)b);
        }
        return Encoding.ASCII.GetString(head.ToArray());
    }

    public void Dispose()
    {
        listener.Stop();
        try
        {
            serving.Wait(TimeSpan.FromSeconds(10));
        }
        catch (AggregateException)
        {
            // 멈춘 서버
        }
    }
}

internal static class Until
{
    public static bool True(Func<bool> condition, int timeoutMs = 10_000)
    {
        var until = DateTime.UtcNow.AddMilliseconds(timeoutMs);
        while (DateTime.UtcNow < until)
        {
            if (condition()) return true;
            Thread.Sleep(20);
        }
        return condition();
    }
}
