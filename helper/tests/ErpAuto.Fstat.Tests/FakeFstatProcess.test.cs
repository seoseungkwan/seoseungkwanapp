using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;

namespace ErpAuto.Fstat.Tests;

/// <summary>가짜 FStat 하나를 켜고 끈다. 눌린 것은 가짜가 적는 기록 파일(--log)로 본다</summary>
public sealed class FakeFstatProcess : IDisposable
{
    public string Log { get; }
    public string Out { get; }
    private readonly Process _process;

    public FakeFstatProcess(params string[] args)
    {
        // dotnet test를 바로 불러도 화면에 창이 뜨지 않게: 켤 때만(FAKE_FSTAT=1) 띄운다
        if (Environment.GetEnvironmentVariable("FAKE_FSTAT") != "1")
            throw new InvalidOperationException("가짜 FStat은 FAKE_FSTAT=1일 때만 띄운다");
        KillLeftovers();
        var root = Path.Combine(Path.GetTempPath(), "erpauto-fstat-test-" + Guid.NewGuid().ToString("N").Substring(0, 8));
        Directory.CreateDirectory(root);
        Out = Path.Combine(root, "out");
        Directory.CreateDirectory(Out);
        Log = Path.Combine(root, "fake.log");
        var all = new List<string>(args) { "--log=" + Log };
        _process = Process.Start(new ProcessStartInfo(ExePath, string.Join(" ", all.Select(a => "\"" + a + "\"")))
        {
            UseShellExecute = false,
        })!;
        var deadline = DateTime.UtcNow.AddSeconds(15);
        while (DateTime.UtcNow < deadline)
        {
            if (File.Exists(Log) && Lines().Contains("ready")) return;
            Thread.Sleep(100);
        }
        throw new InvalidOperationException("가짜 FStat이 켜지지 않았다");
    }

    public static string ExePath
    {
        get
        {
            var bin = AppDomain.CurrentDomain.BaseDirectory; // .../ErpAuto.Fstat.Tests/bin/<Config>/net48/
            var config = new DirectoryInfo(bin).Parent!.Name;
            return Path.GetFullPath(Path.Combine(bin, "..", "..", "..", "..", "FakeFStat", "bin", config, "net48", "FStat.exe"));
        }
    }

    public string[] Lines()
    {
        try
        {
            using var stream = new FileStream(Log, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using var reader = new StreamReader(stream);
            return reader.ReadToEnd().Split(new[] { '\n' }, StringSplitOptions.RemoveEmptyEntries).Select(l => l.Trim()).ToArray();
        }
        catch (IOException)
        {
            return new string[0];
        }
    }

    public string[] Presses() => Lines().Where(l => l.StartsWith("press:", StringComparison.Ordinal)).ToArray();

    /// <summary>
    /// 가짜에 시험 말: 지금 보고서 창의 단추 하나(btnSearch · btnExcel1)를 <paramref name="ms"/> 동안 꺼 둔다(누르기 전부터 바쁜 FStat 흉내).
    /// 돌아오면 이미 꺼져 있다(가짜가 hold:이름 · 다시 켜면 release:이름을 적음)
    /// </summary>
    public void Hold(string button, int ms)
    {
        var which = button switch { "btnSearch" => 1, "btnExcel1" => 2, _ => throw new ArgumentOutOfRangeException(nameof(button)) };
        _process.Refresh();
        var main = _process.MainWindowHandle;
        if (main == IntPtr.Zero || SendMessage(main, HoldMessage, new IntPtr(which), new IntPtr(ms)) != new IntPtr(1))
            throw new InvalidOperationException("가짜 FStat이 단추를 끄지 못했다");
    }

    /// <summary>주 창(가장 큰 맨 위 창)이 작게 내려가 있나</summary>
    public bool Minimized
    {
        get
        {
            _process.Refresh();
            return IsIconic(_process.MainWindowHandle);
        }
    }

    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr hwnd);

    /// <summary>가짜 FStat MainForm.HoldMessage(WM_APP + 0x31)</summary>
    private const uint HoldMessage = 0x8000 + 0x31;

    /// <summary>가짜의 창(주 창 말고) 가운데 보이는 것의 클래스 이름</summary>
    public string[] PopupClasses()
    {
        var found = new List<string>();
        var main = _process.MainWindowHandle;
        EnumWindows((hwnd, _) =>
        {
            GetWindowThreadProcessId(hwnd, out var pid);
            if (pid == _process.Id && hwnd != main && IsWindowVisible(hwnd))
            {
                var name = new System.Text.StringBuilder(256);
                GetClassName(hwnd, name, name.Capacity);
                found.Add(name.ToString());
            }
            return true;
        }, IntPtr.Zero);
        return found.ToArray();
    }

    public void Dispose()
    {
        try { if (!_process.HasExited) _process.Kill(); } catch (InvalidOperationException) { }
        _process.WaitForExit(5000);
        try { Directory.Delete(Path.GetDirectoryName(Log)!, true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }

    private static void KillLeftovers()
    {
        var exe = ExePath;
        foreach (var p in Process.GetProcessesByName("FStat"))
        {
            try
            {
                if (string.Equals(p.MainModule?.FileName, exe, StringComparison.OrdinalIgnoreCase)) { p.Kill(); p.WaitForExit(5000); }
            }
            catch (Exception) { }
        }
    }

    private delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc proc, IntPtr lParam);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int pid);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr hwnd, System.Text.StringBuilder name, int max);
}
