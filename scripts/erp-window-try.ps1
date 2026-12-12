# ERP 창 열기를 이 PC의 진짜 크롬 · 엣지로 한 번 확인한다(spec erp-tab TASK-11, design.md 6-2 · 9절). 손으로만 돌린다(시험 · 명령 · CI 어디서도 부르지 않는다).
# - 실제 ERP에 붙지 않는다: 이 스크립트가 127.0.0.1에 띄운 작은 서버의 가짜 화면만 열고, 채우기 프로그램 안의 ERP 주소도 가짜 주소로 바꿔 끼운다
#   (도우미 명령 · 실행 인자에는 주소를 바꿀 길이 없다. 여기서는 DLL의 ErpWindowHostParts를 바로 부른다)
# - 깔려 있는 도우미 · 늘 쓰는 크롬을 건드리지 않는다: 시험용 관 · 잠금 이름, 임시 폴더 자리를 쓰고, 끝에 그 임시 폴더로 켠 브라우저만 끈다
# - 부르는 법: 도우미를 Release로 빌드한 뒤  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\erp-window-try.ps1 [-Browser chrome|edge]
#   (도우미처럼 32비트로 돌려고 스스로 32비트 파워셸로 다시 켠다). 모두 되면 0으로 끝난다
param([ValidateSet('chrome', 'edge', 'all')][string]$Browser = 'all')
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false

if ([IntPtr]::Size -ne 4) {
    & "$env:WINDIR\SysWOW64\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File $PSCommandPath -Browser $Browser
    exit $LASTEXITCODE
}

$root = Split-Path -Parent $PSScriptRoot
$bin = Join-Path $root 'helper\src\Precheck.Helper\bin\Release\net48'
if (-not (Test-Path -LiteralPath (Join-Path $bin 'Precheck.Windows.dll'))) { throw "도우미를 먼저 빌드하세요: dotnet build helper\src\Precheck.Helper -c Release" }

# 도우미의 바인딩 리디렉트(exe.config) 대신, 이름만 보고 빌드 폴더의 DLL을 준다
Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Reflection;
public static class BinFolder
{
    public static void Use(string folder)
    {
        AppDomain.CurrentDomain.AssemblyResolve += (sender, e) =>
        {
            var path = Path.Combine(folder, new AssemblyName(e.Name).Name + ".dll");
            return File.Exists(path) ? Assembly.LoadFrom(path) : null;
        };
    }
}
'@
[BinFolder]::Use($bin)
foreach ($name in 'Precheck.Core.dll', 'Precheck.Windows.dll') { [void][System.Reflection.Assembly]::LoadFrom((Join-Path $bin $name)) }
$netstandard = [System.Reflection.Assembly]::Load('netstandard, Version=2.0.0.0, Culture=neutral, PublicKeyToken=cc7b13ffcd2ddd51').Location
$references = @((Join-Path $bin 'Precheck.Core.dll'), (Join-Path $bin 'Precheck.Windows.dll'), (Join-Path $bin 'System.Text.Json.dll'), $netstandard, 'System.dll', 'System.Core.dll', 'System.Management.dll')

# C# 5 글로 적는다(윈도우 파워셸 5.1의 컴파일러). netstandard와 mscorlib에 같은 형식이 있다는 경고는 넘긴다
Add-Type -IgnoreWarnings -ReferencedAssemblies $references -TypeDefinition @'
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Precheck.Core.Erp;
using Precheck.Windows.Erp;
using Precheck.Windows.Serve;

/// <summary>127.0.0.1 가짜 ERP: 화면 하나 + 화면과 채우기 자리가 적어 보내는 것(report) + 화면 · 채우기 자리에 시킬 것(do · word).</summary>
public sealed class FakeErp
{
    private const string Page = @"<!doctype html><html lang=ko><head><meta charset=utf-8><title>가짜 ERP 화면</title></head><body><h1>가짜 ERP 화면(시험)</h1>
<script>
const id = Math.random().toString(36).slice(2)
setInterval(async () => {
  const host = document.getElementById('erp-fill-host')
  const seen = ['page', id, typeof window.sskErpFill, typeof window.sskErpFillStart, host ? 'host' : 'none', host ? String(host.shadowRoot) : '-', String(navigator.webdriver)]
  await fetch('/report', { method: 'POST', body: seen.join(' ') })
  if (await (await fetch('/do')).text() === 'reload') location.reload()
}, 200)
</script></body></html>";

    private TcpListener listener;
    public readonly int Port;
    public readonly ConcurrentQueue<string> Reports = new ConcurrentQueue<string>();
    public readonly ConcurrentQueue<string> Words = new ConcurrentQueue<string>();
    public readonly ConcurrentQueue<string> Commands = new ConcurrentQueue<string>();

    public FakeErp()
    {
        listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        Port = ((IPEndPoint)listener.LocalEndpoint).Port;
        Listen(listener);
    }

    public string Origin { get { return "http://127.0.0.1:" + Port; } }

    public void Stop() { listener.Stop(); }

    /// <summary>같은 번호를 다시 연다. 브라우저가 듣는 소켓을 물려받았으면 던진다.</summary>
    public void Restart()
    {
        listener = new TcpListener(IPAddress.Loopback, Port);
        listener.ExclusiveAddressUse = true;
        listener.Start();
        Listen(listener);
    }

    private void Listen(TcpListener from)
    {
        new Thread(() =>
        {
            while (true)
            {
                TcpClient client;
                try { client = from.AcceptTcpClient(); }
                catch (Exception) { return; }
                ThreadPool.QueueUserWorkItem(_ => Answer(client));
            }
        }) { IsBackground = true }.Start();
    }

    private void Answer(TcpClient client)
    {
        try
        {
            using (client)
            using (var stream = client.GetStream())
            {
                stream.ReadTimeout = 5000;
                var text = new StringBuilder();
                var buffer = new byte[8192];
                while (true)
                {
                    var read = stream.Read(buffer, 0, buffer.Length);
                    if (read <= 0) return;
                    text.Append(Encoding.UTF8.GetString(buffer, 0, read));
                    var all = text.ToString();
                    var end = all.IndexOf("\r\n\r\n", StringComparison.Ordinal);
                    if (end < 0) continue;
                    var length = 0;
                    foreach (var line in all.Substring(0, end).Split('\n'))
                        if (line.StartsWith("Content-Length:", StringComparison.OrdinalIgnoreCase)) length = int.Parse(line.Substring(15).Trim());
                    if (Encoding.UTF8.GetByteCount(all.Substring(end + 4)) < length) continue;

                    var path = all.Split(' ')[1];
                    var body = "";
                    var type = "text/plain";
                    string next;
                    if (path == "/h/closing") { body = Page; type = "text/html"; }
                    else if (path == "/report") Reports.Enqueue(all.Substring(end + 4));
                    else if (path == "/do" && Commands.TryDequeue(out next)) body = next;
                    else if (path == "/word" && Words.TryDequeue(out next)) body = next;
                    var bytes = Encoding.UTF8.GetBytes(body);
                    var head = Encoding.ASCII.GetBytes("HTTP/1.1 200 OK\r\nContent-Type: " + type + "; charset=utf-8\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: " + bytes.Length + "\r\n\r\n");
                    stream.Write(head, 0, head.Length);
                    stream.Write(bytes, 0, bytes.Length);
                    return;
                }
            }
        }
        catch (Exception)
        {
            // 브라우저가 화면을 떠나며 끊은 것
        }
    }
}

public sealed class ErpTry
{
    /// <summary>신호 시험용 작은 프로그램(진짜 채우기 프로그램과 같은 이름 하나). 서버가 시키는 낱말을 신호 통로로 보낸다.</summary>
    private const string SignalProgram = @"var sskErpFillStart = (job, signal) => {
  fetch('/report', { method: 'POST', body: ['world', job.id, typeof signal, job.days.length].join(' ') })
  setInterval(async () => { const word = await (await fetch('/word')).text(); if (word) signal(word) }, 150)
}";

    private readonly string kind;
    private readonly string work;
    private readonly FakeErp erp = new FakeErp();
    private readonly ErpWindowHostParts host;
    private readonly ErpWindowLauncher launcher;
    private readonly string lockName = @"Local\ssk-erp-try-" + Guid.NewGuid().ToString("N");
    private readonly List<string> log = new List<string>();
    private bool realProgram = true;
    private Thread running;
    private IErpBrowser last;
    private int failed;

    public ErpTry(string kind, string work)
    {
        this.kind = kind;
        this.work = work;
        host = new ErpWindowHostParts
        {
            PipeName = "ssk-erp-try-" + Guid.NewGuid().ToString("N"),
            TryLock = () => SingleInstance.TryAcquire(lockName),
            FindBrowsers = () => BrowserFinder.ForThisPc().Find().Where(b => b.Kind == kind).ToArray(),
            StartBrowser = choice => last = BrowserProcess.Start(choice, work),
            Window = new ErpWindowParts { Url = erp.Origin + "/h/closing", Script = Script },
            Log = (name, code) => { lock (log) log.Add(name + " " + (code ?? "-")); },
        };
        launcher = new ErpWindowLauncher(new ErpLauncherParts { PipeName = host.PipeName, StartHost = StartHost });
    }

    private string Script(string job)
    {
        var program = realProgram ? FillScript.Load().Replace(FillScript.Origin, erp.Origin) : SignalProgram;
        var script = FillScript.Build(job, program, erp.Origin);
        if (script.Contains(FillScript.Origin)) throw new InvalidOperationException("진짜 주소가 남아 있다");
        return script;
    }

    private bool StartHost()
    {
        running = new Thread(() => ErpWindowHost.Run(host)) { IsBackground = true };
        running.Start();
        return true;
    }

    private static string Job(string id)
    {
        return FillJobCheck.Read("{\"v\":1,\"id\":\"" + id + "\",\"hospital\":\"시험 의원 \\\"</script>\\\\ \\u2028\",\"source\":\"bit\",\"madeAt\":1,"
            + "\"cells\":[{\"j\":1,\"box\":\"외래\",\"row\":\"초진\"}],\"days\":[{\"date\":\"2026-12-01\",\"zero\":true,\"values\":[\"12345\"]}]}");
    }

    private string Open(string id)
    {
        var watch = Stopwatch.StartNew();
        var result = launcher.Open(Job(id));
        return (result.Code ?? "열림 " + result.Browser) + " (" + watch.ElapsedMilliseconds + "ms)";
    }

    private void Check(string what, bool ok, string seen)
    {
        if (!ok) failed++;
        Console.WriteLine((ok ? "  [됨] " : "  [안 됨] ") + what + (string.IsNullOrEmpty(seen) ? "" : "  — " + seen));
    }

    private static bool Until(Func<bool> done, int ms)
    {
        var watch = Stopwatch.StartNew();
        while (watch.ElapsedMilliseconds < ms)
        {
            if (done()) return true;
            Thread.Sleep(50);
        }
        return done();
    }

    private void Forget()
    {
        string gone;
        while (erp.Reports.TryDequeue(out gone)) { }
    }

    private string Find(string start, int ms)
    {
        string found = null;
        Until(() => (found = erp.Reports.FirstOrDefault(r => r.StartsWith(start, StringComparison.Ordinal))) != null, ms);
        return found;
    }

    /// <summary>이 시험의 임시 자리로 켠 브라우저(맨 위 프로세스)의 번호와 명령 줄.</summary>
    private Dictionary<int, string> Mine()
    {
        return Processes(work).Where(p => p.Value.IndexOf("--type=", StringComparison.Ordinal) < 0).ToDictionary(p => p.Key, p => p.Value);
    }

    public static Dictionary<int, string> Processes(string work)
    {
        var found = new Dictionary<int, string>();
        using (var search = new System.Management.ManagementObjectSearcher("select ProcessId, CommandLine from Win32_Process where Name='chrome.exe' or Name='msedge.exe'"))
        {
            foreach (var item in search.Get())
            {
                var line = item["CommandLine"] as string;
                if (line != null && line.IndexOf(work, StringComparison.OrdinalIgnoreCase) >= 0) found[Convert.ToInt32(item["ProcessId"])] = line;
            }
        }
        return found;
    }

    public int Run()
    {
        Console.WriteLine("== " + kind + " (도우미와 같은 " + IntPtr.Size * 8 + "비트)");

        // 1. 진짜 채우기 프로그램(주소만 가짜로 바꾼 것)
        var first = Open("try-1");
        Check("창이 열린다", first.StartsWith("열림 " + kind, StringComparison.Ordinal), first);
        var page = Find("page ", 10000);
        Until(() => erp.Reports.Any(r => r.Contains(" host ")), 5000);
        page = erp.Reports.LastOrDefault(r => r.StartsWith("page ", StringComparison.Ordinal)) ?? "화면이 안 열림";
        var parts = page.Split(' ');
        Check("채우기 안내가 화면에 붙는다(진짜 erp-fill.js)", parts.Length == 7 && parts[4] == "host", page);
        Check("화면 스크립트는 신호 통로 · 프로그램 · 안내 속을 못 본다", parts.Length == 7 && parts[2] == "undefined" && parts[3] == "undefined" && parts[5] == "null", "");
        Console.WriteLine("  [참고] navigator.webdriver = " + (parts.Length == 7 ? parts[6] : "?"));

        var mine = Mine();
        Check("창은 하나이고 명령 줄에 포트 · 쪽지 · 주소가 없다", mine.Count == 1 && !mine.Values.Any(v => v.Contains("debugging-port") || v.Contains("12345") || v.Contains("127.0.0.1") || v.Contains("http")),
            string.Join(" | ", mine.Values.ToArray()).Replace(work, "<임시 자리>"));
        var id = mine.Keys.FirstOrDefault();
        var listening = Listening().Where(p => Processes(work).ContainsKey(p)).ToArray();
        Check("브라우저가 듣는 TCP 포트가 없다", listening.Length == 0, "");
        int front;
        GetWindowThreadProcessId(GetForegroundWindow(), out front);
        Console.WriteLine("  [참고] 맨 앞 창이 이 창인가 = " + (front == id));

        // 2. 듣는 소켓을 물려받지 않는다
        erp.Stop();
        Exception reopen = null;
        try { erp.Restart(); }
        catch (SocketException e) { reopen = e; }
        Check("브라우저가 살아 있는 채로, 우리가 놓은 듣기 포트를 다시 연다", reopen == null && Mine().ContainsKey(id), reopen == null ? "" : reopen.GetType().Name);

        // 3. 새 쪽지로 바꾸기(앞 프로그램은 빠진다)
        realProgram = false;
        Forget();
        var second = Open("try-2");
        var world = Find("world ", 5000);
        Check("같은 창에 새 쪽지를 넣고 다시 연다", second.StartsWith("열림", StringComparison.Ordinal) && world == "world try-2 function 1" && Mine().Count == 1, second + ", " + world);
        Forget();
        Thread.Sleep(1500);
        Check("앞 쪽지 프로그램은 다시 돌지 않는다", erp.Reports.Count > 0 && !erp.Reports.Any(r => r.Contains(" host ")), "");

        // 4. 채우는 중 → 바쁨
        erp.Words.Enqueue("이상한 말");
        erp.Words.Enqueue("running");
        Until(() => erp.Words.IsEmpty, 5000);
        Thread.Sleep(300);
        Check("채우는 중이면 새 쪽지를 받지 않는다", Open("try-3").StartsWith("E-ERP-BUSY", StringComparison.Ordinal), "");

        // 5. 신호 없이 화면이 새로 열리면 풀리고, 새 화면에도 같은 쪽지가 나온다
        Forget();
        erp.Commands.Enqueue("reload");
        Check("화면을 새로 열어도 쪽지가 이어진다", Find("world try-2", 8000) != null, "");
        Forget();
        var third = Open("try-4");
        Check("화면이 새로 열리면 신호가 없어도 바쁨이 풀린다", third.StartsWith("열림", StringComparison.Ordinal) && Find("world try-4", 5000) != null, third);

        // 6. 멈춤(idle) 뒤에는 다시 받고, 닫음(drop) 뒤 새 화면에는 나오지 않는다
        erp.Words.Enqueue("running");
        erp.Words.Enqueue("idle");
        Until(() => erp.Words.IsEmpty, 5000);
        Thread.Sleep(300);
        Forget();
        var fourth = Open("try-5");
        Check("멈춘 뒤에는 새 쪽지를 받는다", fourth.StartsWith("열림", StringComparison.Ordinal) && Find("world try-5", 5000) != null, fourth);
        erp.Words.Enqueue("drop");
        Until(() => erp.Words.IsEmpty, 5000);
        Thread.Sleep(500);
        Forget();
        erp.Commands.Enqueue("reload");
        Until(() => erp.Commands.IsEmpty, 5000);
        Thread.Sleep(2500);
        Check("닫음 뒤 새로 연 화면에는 쪽지가 없다", erp.Reports.Any(r => r.StartsWith("page ", StringComparison.Ordinal)) && !erp.Reports.Any(r => r.StartsWith("world ", StringComparison.Ordinal)), "");

        // 7. 사람이 창을 닫으면(WM_CLOSE) 브라우저 · 창 맡은 도우미가 끝난다
        var watch = Stopwatch.StartNew();
        var closed = CloseWindows(id);
        var ended = running.Join(30000);
        Check("창을 닫으면 창 맡은 도우미가 끝나고 잠금이 풀린다", closed > 0 && ended && !ErpWindowHost.IsOpen(lockName), watch.ElapsedMilliseconds + "ms, 닫은 창 " + closed);
        Check("브라우저도 남지 않는다", Until(() => Processes(work).Count == 0, 5000), string.Join(", ", Processes(work).Keys.Select(p => p.ToString()).ToArray()));

        // 8. 같은 자리로 바로 다시 열린다(로그인 자리가 그대로) → 관이 끊기면(창 맡은 도우미가 죽으면) 브라우저가 스스로 닫힌다
        var again = Open("try-6");
        Check("닫은 뒤 다시 열린다", again.StartsWith("열림", StringComparison.Ordinal), again);
        Thread.Sleep(1500);
        watch = Stopwatch.StartNew();
        last.ToBrowser.Dispose();
        var gone = Until(() => Mine().Count == 0, 25000);
        Check("관이 끊기면 브라우저가 스스로 닫힌다(10초 안 = 우리가 강제로 끄기 전)", gone && watch.ElapsedMilliseconds < 10000, watch.ElapsedMilliseconds + "ms");
        Check("창 맡은 도우미도 끝난다", running.Join(30000), "");

        lock (log) Check("기록에는 명령 이름과 번호뿐이다", log.All(l => l == "erp.open -" || l == "erp.open E-ERP-BUSY"), string.Join(", ", log.Distinct().ToArray()));
        erp.Stop();
        return failed;
    }

    private static int CloseWindows(int processId)
    {
        var count = 0;
        EnumWindows((window, _) =>
        {
            int owner;
            GetWindowThreadProcessId(window, out owner);
            if (owner == processId && IsWindowVisible(window))
            {
                PostMessage(window, 0x0010, IntPtr.Zero, IntPtr.Zero);
                count++;
            }
            return true;
        }, IntPtr.Zero);
        return count;
    }

    /// <summary>듣는 TCP 포트를 쥔 프로세스들(netstat -ano).</summary>
    private static IEnumerable<int> Listening()
    {
        var start = new ProcessStartInfo("netstat.exe", "-ano -p TCP") { UseShellExecute = false, RedirectStandardOutput = true, CreateNoWindow = true };
        using (var process = Process.Start(start))
        {
            var text = process.StandardOutput.ReadToEnd();
            foreach (var line in text.Split('\n'))
            {
                var cells = line.Split(new[] { ' ', '\r' }, StringSplitOptions.RemoveEmptyEntries);
                int id;
                // 듣는 줄은 바깥 주소가 0.0.0.0:0이다(상태 낱말은 윈도 말에 따라 다르다)
                if (cells.Length >= 5 && cells[2] == "0.0.0.0:0" && int.TryParse(cells[cells.Length - 1], out id)) yield return id;
            }
        }
    }

    private delegate bool EachWindow(IntPtr window, IntPtr state);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EachWindow each, IntPtr state);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out int processId);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] private static extern bool PostMessage(IntPtr window, uint message, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
}
'@

$found = @([Precheck.Windows.Erp.BrowserFinder]::ForThisPc().Find() | ForEach-Object { $_.Kind })
$kinds = @('chrome', 'edge') | Where-Object { ($Browser -eq 'all' -or $Browser -eq $_) -and ($found -contains $_) }
if (@($kinds).Count -eq 0) { throw '이 PC에 크롬 · 엣지가 없습니다' }

$bad = 0
foreach ($kind in $kinds) {
    $work = Join-Path ([System.IO.Path]::GetTempPath()) ('ssk-erp-try-' + [Guid]::NewGuid().ToString('N'))
    [void](New-Item -ItemType Directory -Path $work)
    try {
        $bad += (New-Object ErpTry -ArgumentList $kind, $work).Run()
    }
    finally {
        # 이 임시 자리로 켠 브라우저만 끈다
        foreach ($id in @([ErpTry]::Processes($work).Keys)) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
        for ($i = 0; $i -lt 20 -and (Test-Path -LiteralPath $work); $i++) {
            Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
            Start-Sleep -Milliseconds 250
        }
    }
}
Write-Output $(if ($bad -eq 0) { '모두 됨' } else { "안 된 것 $bad" })
exit $(if ($bad -eq 0) { 0 } else { 1 })
