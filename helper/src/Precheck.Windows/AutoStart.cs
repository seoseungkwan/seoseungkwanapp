using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using Microsoft.Win32;
using Precheck.Core.Protocol;

namespace Precheck.Windows;

/// <summary>AutoStart.Heal이 다시 적은 것.</summary>
[Flags]
public enum AutoStartFix
{
    None = 0,

    /// <summary>시작 프로그램(HKCU Run) 값.</summary>
    Run = 1,

    /// <summary>크롬 네이티브 호스트 키의 기본값(등록 파일 경로).</summary>
    HostKey = 2,

    /// <summary>등록 파일(설치 폴더의 com.seoseungkwan.precheck.json).</summary>
    Manifest = 4,
}

/// <summary>
/// 창구 모드가 켜질 때 시작 프로그램 값과 크롬 네이티브 호스트 등록이 지금 폴더를 가리키게 고친다(helper-direct design.md 4.2, AC-10802.3).
/// - HKCU Run 값 SeoseungkwanPrecheckHelper = "&lt;exe&gt;" --serve
/// - HKCU 크롬 호스트 키 com.seoseungkwan.precheck 기본값 = &lt;exe 폴더&gt;\com.seoseungkwan.precheck.json
/// - 그 등록 파일 = 설치 틀(helper/install/host-manifest.json)에 exe 경로를 채운 것(install.ps1과 같은 모양, UTF-8 BOM 없음)
/// 없거나 다른 곳을 가리킬 때만 다시 적는다(등록 파일은 뜻으로 견준다: 설치 스크립트가 쓴 CRLF 파일도 맞다).
/// 레지스트리 뿌리·키 경로는 끼울 수 있다: 시험은 시험용 키만 쓰고 진짜 Run 키·호스트 키를 건드리지 않는다.
/// </summary>
public sealed class AutoStart
{
    public const string RunKeyPath = @"Software\Microsoft\Windows\CurrentVersion\Run";
    public const string RunValueName = "SeoseungkwanPrecheckHelper";
    public const string HostKeyPath = @"Software\Google\Chrome\NativeMessagingHosts\com.seoseungkwan.precheck";

    private const string Description = "청구 사전점검 도우미";
    private static readonly UTF8Encoding Utf8 = new UTF8Encoding(false);

    private readonly CommandTable table;

    public AutoStart(RegistryKey root, string runKey, string hostKey, CommandTable table)
    {
        Root = root ?? throw new ArgumentNullException(nameof(root));
        RunKey = string.IsNullOrEmpty(runKey) ? throw new ArgumentException("Run 키 경로가 비었다", nameof(runKey)) : runKey;
        HostKey = string.IsNullOrEmpty(hostKey) ? throw new ArgumentException("호스트 키 경로가 비었다", nameof(hostKey)) : hostKey;
        this.table = table ?? throw new ArgumentNullException(nameof(table));
    }

    /// <summary>진짜 자리: HKCU의 Run 키와 크롬 호스트 키.</summary>
    public static AutoStart ForCurrentUser(CommandTable table) => new AutoStart(Registry.CurrentUser, RunKeyPath, HostKeyPath, table);

    public RegistryKey Root { get; }
    public string RunKey { get; }
    public string HostKey { get; }

    /// <summary>시작 프로그램 값: "&lt;exe&gt;" --serve.</summary>
    public static string RunCommand(string exePath) => "\"" + exePath + "\" --serve";

    /// <summary>등록 파일 글: 설치 틀과 같은 줄·같은 차례, path만 채운다(줄 끝 LF, 마지막 줄 끝 LF).</summary>
    public static string ManifestJson(string exePath, CommandTable table)
    {
        if (exePath == null) throw new ArgumentNullException(nameof(exePath));
        if (table == null) throw new ArgumentNullException(nameof(table));
        return "{\n"
            + "  \"name\": \"" + table.HostName + "\",\n"
            + "  \"description\": \"" + Description + "\",\n"
            + "  \"path\": \"" + exePath.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\",\n"
            + "  \"type\": \"stdio\",\n"
            + "  \"allowed_origins\": [\"chrome-extension://" + table.ExtensionId + "/\"]\n"
            + "}\n";
    }

    /// <summary>지금 exe를 가리키게 고친다. 다시 적은 것을 돌려준다. 레지스트리·파일 오류는 부르는 쪽으로 올린다.</summary>
    public AutoStartFix Heal(string exePath)
    {
        if (string.IsNullOrEmpty(exePath)) throw new ArgumentException("exe 경로가 비었다", nameof(exePath));
        var folder = Path.GetDirectoryName(exePath) ?? throw new ArgumentException("exe 폴더가 없다", nameof(exePath));
        var manifestPath = Path.Combine(folder, table.HostName + ".json");
        var fixes = AutoStartFix.None;

        if (!ManifestOk(manifestPath, exePath))
        {
            File.WriteAllText(manifestPath, ManifestJson(exePath, table), Utf8);
            fixes |= AutoStartFix.Manifest;
        }

        using (var host = Root.CreateSubKey(HostKey))
        {
            if (!SameText(host.GetValue(""), manifestPath))
            {
                host.SetValue("", manifestPath, RegistryValueKind.String);
                fixes |= AutoStartFix.HostKey;
            }
        }

        using (var run = Root.CreateSubKey(RunKey))
        {
            if (!SameText(run.GetValue(RunValueName), RunCommand(exePath)))
            {
                run.SetValue(RunValueName, RunCommand(exePath), RegistryValueKind.String);
                fixes |= AutoStartFix.Run;
            }
        }
        return fixes;
    }

    private static bool SameText(object? value, string expected) =>
        value is string text && string.Equals(text, expected, StringComparison.OrdinalIgnoreCase);

    /// <summary>등록 파일이 있고, 정확히 그 이름·그 exe·stdio·우리 확장 하나만 허락하나.</summary>
    private bool ManifestOk(string manifestPath, string exePath)
    {
        try
        {
            if (!File.Exists(manifestPath)) return false;
            using var json = JsonDocument.Parse(File.ReadAllText(manifestPath, Utf8));
            var root = json.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return false;
            if (!Text(root, "name", out var name) || !string.Equals(name, table.HostName, StringComparison.Ordinal)) return false;
            if (!Text(root, "path", out var path) || !string.Equals(path, exePath, StringComparison.OrdinalIgnoreCase)) return false;
            if (!Text(root, "type", out var type) || !string.Equals(type, "stdio", StringComparison.Ordinal)) return false;
            if (!root.TryGetProperty("allowed_origins", out var origins) || origins.ValueKind != JsonValueKind.Array) return false;
            var allowed = origins.EnumerateArray().Select(e => e.ValueKind == JsonValueKind.String ? e.GetString() : null).ToList();
            return allowed.Count == 1 && string.Equals(allowed[0], "chrome-extension://" + table.ExtensionId + "/", StringComparison.Ordinal);
        }
        catch (JsonException)
        {
            return false;
        }
    }

    private static bool Text(JsonElement root, string name, out string value)
    {
        value = "";
        if (!root.TryGetProperty(name, out var element) || element.ValueKind != JsonValueKind.String) return false;
        value = element.GetString() ?? "";
        return true;
    }
}
