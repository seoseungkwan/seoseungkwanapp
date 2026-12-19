using System;
using System.Collections;
using System.Runtime.InteropServices;

namespace ErpAuto.Agent;

/// <summary>
/// 켤 때 지키기(AC-17012.5 · AC-17019.5): 오류 보고 빼기(WerAddExcludedApplication) · 오류 창 없음(SetErrorMode) ·
/// DLL은 앱 폴더 · System32에서만(SetDefaultDllDirectories). 프로파일러 환경 변수가 있으면 일꾼은 바로 끝난다(메모리 엿보기 막기)
/// </summary>
public static class Hardening
{
    private const uint LOAD_LIBRARY_SEARCH_APPLICATION_DIR = 0x00000200;
    private const uint LOAD_LIBRARY_SEARCH_SYSTEM32 = 0x00000800;
    public const uint DllSearch = LOAD_LIBRARY_SEARCH_APPLICATION_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32;

    private const uint SEM_FAILCRITICALERRORS = 0x0001;
    private const uint SEM_NOGPFAULTERRORBOX = 0x0002;
    private const uint SEM_NOOPENFILEERRORBOX = 0x8000;

    private static readonly string[] Switches = { "COR_ENABLE_PROFILING", "CORECLR_ENABLE_PROFILING", "DOTNET_ENABLEPROFILING" };
    private static readonly string[] Paths = { "COR_PROFILER", "CORECLR_PROFILER" };

    /// <summary>프로파일러 · 계측 환경 변수가 켜져 있나</summary>
    public static bool ProfilerSet(IDictionary env)
    {
        foreach (DictionaryEntry e in env)
        {
            var key = (e.Key as string ?? "").ToUpperInvariant();
            var value = (e.Value as string ?? "").Trim();
            if (value.Length == 0) continue;
            if (Array.IndexOf(Switches, key) >= 0 && value != "0") return true;
            foreach (var p in Paths)
            {
                if (key.StartsWith(p, StringComparison.Ordinal)) return true;
            }
        }
        return false;
    }

    public static void Apply(string exePath)
    {
        SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX | SEM_NOOPENFILEERRORBOX);
        try
        {
            SetDefaultDllDirectories(DllSearch);
        }
        catch (EntryPointNotFoundException) { }
        try
        {
            WerAddExcludedApplication(exePath, false);
        }
        catch (DllNotFoundException) { }
        catch (EntryPointNotFoundException) { }
    }

    [DllImport("kernel32.dll")]
    private static extern uint SetErrorMode(uint mode);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetDefaultDllDirectories(uint flags);

    [DllImport("wer.dll", CharSet = CharSet.Unicode)]
    private static extern int WerAddExcludedApplication(string exe, bool allUsers);
}
