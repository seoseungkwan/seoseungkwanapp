using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using Microsoft.Win32;
using Precheck.Core.Protocol;
using Precheck.Windows;
using Xunit;

namespace Precheck.Windows.Tests.Serve;

/// <summary>
/// 창구 모드가 켜질 때 시작 프로그램 값·크롬 네이티브 호스트 등록을 지금 폴더로 고치기(helper-direct design.md 4.2, AC-10802.3).
/// 시험은 진짜 Run 키·진짜 호스트 키를 건드리지 않는다: HKCU\Software\SeoseungkwanPrecheckTest\&lt;새 이름&gt; 아래 시험 키와
/// 임시 폴더만 쓰고 끝에 지운다. 진짜 Run 값은 읽기만 해서 시험 앞뒤가 같은지 본다.
/// </summary>
public sealed class AutoStartTests : IDisposable
{
    private const string TestRootParent = @"Software\SeoseungkwanPrecheckTest";
    private static readonly CommandTable Table = CommandTable.LoadEmbedded();

    private readonly string testRoot = TestRootParent + @"\" + Guid.NewGuid().ToString("N");
    private readonly string folder;
    private readonly string exe;
    private readonly object? realRunBefore;

    public AutoStartTests()
    {
        realRunBefore = ReadRealRun();
        // 빈칸·한글이 든 폴더(진짜 의원 PC 사용자 이름이 한글일 수 있다)
        folder = Path.Combine(Path.GetTempPath(), "precheck-autostart-" + Guid.NewGuid().ToString("N"), "서승관 도우미");
        Directory.CreateDirectory(folder);
        exe = Path.Combine(folder, "PrecheckHelper.exe");
    }

    private string RunPath => testRoot + @"\Run";
    private string HostPath => testRoot + @"\NativeMessagingHosts\" + Table.HostName;
    private string ManifestPath => Path.Combine(folder, Table.HostName + ".json");

    private AutoStart Make() => new AutoStart(Registry.CurrentUser, RunPath, HostPath, Table);

    private static object? ReadRealRun()
    {
        using var run = Registry.CurrentUser.OpenSubKey(AutoStart.RunKeyPath, false);
        return run?.GetValue(AutoStart.RunValueName);
    }

    public void Dispose()
    {
        Registry.CurrentUser.DeleteSubKeyTree(testRoot, false);
        using (var parent = Registry.CurrentUser.OpenSubKey(TestRootParent, true))
        {
            if (parent != null && parent.SubKeyCount == 0 && parent.ValueCount == 0)
            {
                parent.Close();
                Registry.CurrentUser.DeleteSubKey(TestRootParent, false);
            }
        }
        Directory.Delete(Path.GetDirectoryName(folder)!, true);
        // 진짜 시작 프로그램 값은 시험 앞과 같아야 한다
        Assert.Equal(realRunBefore, ReadRealRun());
    }

    private object? RunValue()
    {
        using var key = Registry.CurrentUser.OpenSubKey(RunPath, false);
        return key?.GetValue(AutoStart.RunValueName);
    }

    private object? HostDefault()
    {
        using var key = Registry.CurrentUser.OpenSubKey(HostPath, false);
        return key?.GetValue("");
    }

    private static void SetValue(string path, string name, string value)
    {
        using var key = Registry.CurrentUser.CreateSubKey(path);
        key.SetValue(name, value, RegistryValueKind.String);
    }

    private static JsonElement ReadJson(string file) => JsonDocument.Parse(File.ReadAllText(file, Encoding.UTF8)).RootElement.Clone();

    [Fact(DisplayName = "AC-10802.3 진짜 자리: HKCU Run 값 SeoseungkwanPrecheckHelper, 크롬 호스트 키 com.seoseungkwan.precheck, 값은 \"<exe>\" --serve")]
    public void RealLocations()
    {
        Assert.Equal(@"Software\Microsoft\Windows\CurrentVersion\Run", AutoStart.RunKeyPath);
        Assert.Equal("SeoseungkwanPrecheckHelper", AutoStart.RunValueName);
        Assert.Equal(@"Software\Google\Chrome\NativeMessagingHosts\com.seoseungkwan.precheck", AutoStart.HostKeyPath);
        Assert.Equal("\"C:\\x y\\PrecheckHelper.exe\" --serve", AutoStart.RunCommand(@"C:\x y\PrecheckHelper.exe"));

        var real = AutoStart.ForCurrentUser(Table);
        Assert.Equal(AutoStart.RunKeyPath, real.RunKey);
        Assert.Equal(AutoStart.HostKeyPath, real.HostKey);
        Assert.Equal(Registry.CurrentUser.Name, real.Root.Name);
    }

    [Fact(DisplayName = "AC-10802.3 아무것도 없으면 Run 값·호스트 키·등록 파일을 지금 폴더로 적는다")]
    public void WritesWhenMissing()
    {
        var fixes = Make().Heal(exe);

        Assert.Equal(AutoStartFix.Run | AutoStartFix.HostKey | AutoStartFix.Manifest, fixes);
        Assert.Equal("\"" + exe + "\" --serve", RunValue());
        Assert.Equal(ManifestPath, HostDefault());
        var json = ReadJson(ManifestPath);
        Assert.Equal(Table.HostName, json.GetProperty("name").GetString());
        Assert.Equal(exe, json.GetProperty("path").GetString());
        Assert.Equal("stdio", json.GetProperty("type").GetString());
        Assert.Equal(new[] { "chrome-extension://" + Table.ExtensionId + "/" },
            json.GetProperty("allowed_origins").EnumerateArray().Select(e => e.GetString()).ToArray());
    }

    [Fact(DisplayName = "AC-10802.3 다른 폴더를 가리키면 지금 폴더로 다시 적고, Run 키의 다른 값은 건드리지 않는다")]
    public void RewritesOtherFolder()
    {
        var old = Path.Combine(Path.GetDirectoryName(folder)!, "old");
        Directory.CreateDirectory(old);
        var oldExe = Path.Combine(old, "PrecheckHelper.exe");
        Make().Heal(oldExe);
        SetValue(RunPath, "OtherApp", "\"C:\\other.exe\"");

        var fixes = Make().Heal(exe);

        Assert.Equal(AutoStartFix.Run | AutoStartFix.HostKey | AutoStartFix.Manifest, fixes);
        Assert.Equal("\"" + exe + "\" --serve", RunValue());
        Assert.Equal(ManifestPath, HostDefault());
        Assert.Equal(exe, ReadJson(ManifestPath).GetProperty("path").GetString());
        using var run = Registry.CurrentUser.OpenSubKey(RunPath, false);
        Assert.Equal("\"C:\\other.exe\"", run!.GetValue("OtherApp"));
    }

    [Fact(DisplayName = "AC-10802.3 이미 맞으면 아무것도 다시 적지 않는다(파일도 그대로)")]
    public void LeavesCorrectAlone()
    {
        Make().Heal(exe);
        var written = File.GetLastWriteTimeUtc(ManifestPath);
        File.SetLastWriteTimeUtc(ManifestPath, written.AddMinutes(-5));
        var before = File.GetLastWriteTimeUtc(ManifestPath);

        Assert.Equal(AutoStartFix.None, Make().Heal(exe));
        Assert.Equal(before, File.GetLastWriteTimeUtc(ManifestPath));
    }

    [Fact(DisplayName = "AC-10802.3 설치 스크립트가 만든 등록 파일(틀 그대로, 줄 끝 CRLF여도)은 맞는 것으로 본다")]
    public void InstallerManifestAccepted()
    {
        Make().Heal(exe);
        File.WriteAllText(ManifestPath, AutoStart.ManifestJson(exe, Table).Replace("\n", "\r\n"), new UTF8Encoding(false));
        Assert.Equal(AutoStartFix.None, Make().Heal(exe));
    }

    [Fact(DisplayName = "AC-10802.3 레지스트리는 맞는데 등록 파일 경로가 다르거나 깨졌으면 파일만 다시 적는다")]
    public void RewritesManifestOnly()
    {
        Make().Heal(exe);
        File.WriteAllText(ManifestPath, AutoStart.ManifestJson(@"C:\elsewhere\PrecheckHelper.exe", Table), new UTF8Encoding(false));
        Assert.Equal(AutoStartFix.Manifest, Make().Heal(exe));
        Assert.Equal(exe, ReadJson(ManifestPath).GetProperty("path").GetString());

        File.WriteAllText(ManifestPath, "{ 깨진", new UTF8Encoding(false));
        Assert.Equal(AutoStartFix.Manifest, Make().Heal(exe));
        Assert.Equal(exe, ReadJson(ManifestPath).GetProperty("path").GetString());

        var other = ReadJson(ManifestPath).GetRawText().Replace(Table.ExtensionId, new string('a', 32));
        File.WriteAllText(ManifestPath, other, new UTF8Encoding(false));
        Assert.Equal(AutoStartFix.Manifest, Make().Heal(exe));
    }

    [Fact(DisplayName = "AC-10802.3 등록 파일은 설치 틀(helper/install/host-manifest.json)에 exe 경로를 채운 것과 같다(install.ps1과 같은 모양, UTF-8 BOM 없음)")]
    public void ManifestMatchesInstallTemplate()
    {
        var template = FindTemplate();
        var text = File.ReadAllText(template, Encoding.UTF8).Replace("\r\n", "\n");
        var expected = text.Replace("\"__HELPER_EXE__\"", "\"" + exe.Replace("\\", "\\\\") + "\"");
        Assert.Equal(expected, AutoStart.ManifestJson(exe, Table));

        Make().Heal(exe);
        var bytes = File.ReadAllBytes(ManifestPath);
        Assert.False(bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF);
        Assert.Equal(expected, Encoding.UTF8.GetString(bytes));
    }

    private static string FindTemplate()
    {
        var dir = new DirectoryInfo(AppDomain.CurrentDomain.BaseDirectory);
        while (dir != null)
        {
            var candidate = Path.Combine(dir.FullName, "helper", "install", "host-manifest.json");
            if (File.Exists(candidate)) return candidate;
            dir = dir.Parent;
        }
        throw new FileNotFoundException("helper/install/host-manifest.json을 찾지 못했다");
    }
}
