using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using ErpAuto.Agent;
using Xunit;

namespace ErpAuto.Windows.Tests.Agent;

// spec erp-auto TASK-5: 덤프 막기 · DLL 자리 · 네트워크 · Precheck.Core 안 실음 · 명령 줄 깃발 없음(소스 글자 시험)
public class GuardTests
{
    private static string ProgramText() => File.ReadAllText(Path.Combine(AgentKit.Root(), "helper", "src", "ErpAuto.Agent", "Program.cs"));

    [Fact]
    public void AC_17012_4_agent_loads_no_precheck_and_no_network()
    {
        var agent = typeof(AgentSession).Assembly;
        var names = new[] { agent }
            .Concat(agent.GetReferencedAssemblies().Where(a => a.Name.StartsWith("ErpAuto.", StringComparison.Ordinal)).Select(Assembly.Load))
            .ToList();
        Assert.Contains(names, a => a.GetName().Name == "ErpAuto.Uis");
        foreach (var a in names)
        {
            foreach (var r in a.GetReferencedAssemblies())
            {
                Assert.False(r.Name.StartsWith("Precheck", StringComparison.Ordinal), a.GetName().Name + " → " + r.Name);
                Assert.NotEqual("System.Net.Http", r.Name);
            }
        }
        var network = new[] { "HttpClient", "WebClient", "Socket", "WebRequest", "System.Net.Http" };
        // 새 판 확인 파일은 소스로만 잇는다(AC-17012.4 · 17018.3): 그 이름 하나 말고는 Precheck 글자가 없다
        var src = AgentKit.AgentSource().Replace("using Precheck.Core.Update;", "");
        foreach (var bad in network.Concat(new[] { "Precheck" })) Assert.DoesNotContain(bad, src);
        var proj = File.ReadAllText(Path.Combine(AgentKit.Root(), "helper", "src", "ErpAuto.Agent", "ErpAuto.Agent.csproj"));
        Assert.DoesNotContain("Precheck.Core.csproj", proj);
        Assert.DoesNotContain("Precheck.Windows.csproj", proj);
        var linked = System.Text.RegularExpressions.Regex.Matches(proj, "<Compile Include=\"([^\"]+)\"").Cast<System.Text.RegularExpressions.Match>().Select(m => m.Groups[1].Value).ToArray();
        Assert.Equal(new[] { "PackageCheck", "SemVer", "UpdateHosts", "UpdateKey", "UpdateManifest", "UpdateProduct" }.Select(n => "../Precheck.Core/Update/" + n + ".cs"), linked);
        foreach (var file in linked)
        {
            var text = File.ReadAllText(Path.Combine(AgentKit.Root(), "helper", "src", "ErpAuto.Agent", file));
            foreach (var bad in network) Assert.DoesNotContain(bad, text);
        }
    }

    [Fact]
    public void AC_17012_5_wer_exclusion_and_error_mode_called_first()
    {
        var hard = File.ReadAllText(Path.Combine(AgentKit.Root(), "helper", "src", "ErpAuto.Agent", "Hardening.cs"));
        Assert.Contains("WerAddExcludedApplication", hard);
        Assert.Contains("SetErrorMode", hard);
        var main = ProgramText();
        Assert.True(main.IndexOf("Hardening.Apply", StringComparison.Ordinal) > 0);
        Assert.True(main.IndexOf("Hardening.Apply", StringComparison.Ordinal) < main.IndexOf("AgentPipe.Create", StringComparison.Ordinal));
    }

    [Fact]
    public void AC_17012_5_profiler_environment_means_exit()
    {
        Assert.False(Hardening.ProfilerSet(new Dictionary<string, string>()));
        Assert.True(Hardening.ProfilerSet(new Dictionary<string, string> { ["COR_ENABLE_PROFILING"] = "1" }));
        Assert.True(Hardening.ProfilerSet(new Dictionary<string, string> { ["COR_PROFILER"] = "{x}" }));
        Assert.True(Hardening.ProfilerSet(new Dictionary<string, string> { ["CORECLR_ENABLE_PROFILING"] = "1" }));
        Assert.True(Hardening.ProfilerSet(new Dictionary<string, string> { ["cor_profiler_path"] = "C:\\p.dll" }));
        Assert.False(Hardening.ProfilerSet(new Dictionary<string, string> { ["COR_ENABLE_PROFILING"] = "0" }));
        Assert.Contains("ProfilerSet", ProgramText());
    }

    [Fact]
    public void AC_17019_5_dll_search_app_folder_and_system32_only()
    {
        var hard = File.ReadAllText(Path.Combine(AgentKit.Root(), "helper", "src", "ErpAuto.Agent", "Hardening.cs"));
        Assert.Contains("SetDefaultDllDirectories", hard);
        Assert.Contains("LOAD_LIBRARY_SEARCH_APPLICATION_DIR", hard);
        Assert.Contains("LOAD_LIBRARY_SEARCH_SYSTEM32", hard);
        Assert.Equal(0x00000A00u, Hardening.DllSearch);
    }

    [Fact]
    public void AC_17021_5_no_command_line_flags()
    {
        var main = ProgramText();
        Assert.Contains("static int Main()", main);
        foreach (var bad in new[] { "args", "GetCommandLineArgs", "CommandLine" }) Assert.DoesNotContain(bad, main);
        var src = AgentKit.AgentSource();
        Assert.DoesNotContain("GetCommandLineArgs", src);
        Assert.DoesNotContain("Environment.CommandLine", src);
    }
}
