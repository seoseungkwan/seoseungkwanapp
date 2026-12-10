using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

namespace Precheck.Windows.Serve;

/// <summary>
/// 창구 모드 도우미를 창 없이 켜기(helper-direct design.md 4.2·8절). PrecheckHelper.exe는 콘솔 exe다(네이티브 메시징이 표준 입출력을 써서
/// 그대로 둔다). 그래서 윈도가 시작 프로그램(HKCU Run)으로 --serve를 켜면 검은 콘솔 창이 떠 있게 된다.
/// 창구 모드는 콘솔 창이 있으면 같은 인자로 창 없는 새 도우미(CreateNoWindow)를 켜고 바로 끝난다. 새 도우미에는 표시 환경 변수를 실어
/// 콘솔이 다시 보이더라도 또 켜지 않는다(끝없이 켜지 않게). 죽은 뒤 다시 켜기도 같은 길(StartServe)로만 켠다.
/// </summary>
public static class HiddenStart
{
    /// <summary>창 없이 다시 켠 도우미 표시. 값은 "1".</summary>
    public const string MarkerVariable = "SEOSEUNGKWAN_PRECHECK_HIDDEN";

    [DllImport("kernel32.dll")]
    private static extern IntPtr GetConsoleWindow();

    /// <summary>이 프로세스의 콘솔 창(없으면 0). 창 없이 켜진(CREATE_NO_WINDOW) 프로세스는 0이다.</summary>
    public static IntPtr ConsoleWindow() => GetConsoleWindow();

    /// <summary>
    /// 콘솔 창이 있고 아직 다시 켠 도우미가 아니면, 같은 인자로 창 없는 새 도우미를 켠다. 켰으면 true(이 프로세스는 바로 끝난다).
    /// 창이 없거나, 표시가 있거나, 켜지 못했으면 false(이 프로세스가 창구를 맡는다).
    /// </summary>
    public static bool RelaunchIfConsole(string exePath, string[] args, Func<IntPtr> consoleWindow, Func<string, string?> environment,
        Func<ProcessStartInfo, bool> start)
    {
        if (exePath == null) throw new ArgumentNullException(nameof(exePath));
        if (args == null) throw new ArgumentNullException(nameof(args));
        if (consoleWindow == null) throw new ArgumentNullException(nameof(consoleWindow));
        if (environment == null) throw new ArgumentNullException(nameof(environment));
        if (start == null) throw new ArgumentNullException(nameof(start));

        if (consoleWindow() == IntPtr.Zero) return false;
        if (string.Equals(environment(MarkerVariable), "1", StringComparison.Ordinal)) return false;
        return start(Info(exePath, args));
    }

    /// <summary>창 없이 켜는 설정: 셸을 거치지 않고(UseShellExecute 끔) CREATE_NO_WINDOW, 일하는 폴더는 exe 폴더, 표시 환경 변수.</summary>
    public static ProcessStartInfo Info(string exePath, IEnumerable<string> args)
    {
        if (exePath == null) throw new ArgumentNullException(nameof(exePath));
        if (args == null) throw new ArgumentNullException(nameof(args));
        var info = new ProcessStartInfo(exePath, Join(args))
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            WorkingDirectory = Path.GetDirectoryName(exePath) ?? "",
        };
        info.EnvironmentVariables[MarkerVariable] = "1";
        return info;
    }

    /// <summary>켜고 바로 놓는다(기다리지 않음). 켜지 못하면 false.</summary>
    public static bool Start(ProcessStartInfo info)
    {
        if (info == null) throw new ArgumentNullException(nameof(info));
        try
        {
            using var process = Process.Start(info);
            return process != null;
        }
        catch (Exception e) when (e is Win32Exception || e is InvalidOperationException || e is FileNotFoundException || e is ObjectDisposedException)
        {
            return false;
        }
    }

    /// <summary>창 없는 창구 모드 도우미(--serve)를 켠다. 죽은 뒤 다시 켜기가 쓴다.</summary>
    public static bool StartServe(string exePath) => Start(Info(exePath, new[] { ServeArgs.ServeFlag }));

    /// <summary>윈도 명령 줄 규칙(CommandLineToArgvW)대로 인자를 잇는다.</summary>
    private static string Join(IEnumerable<string> args)
    {
        var line = new StringBuilder();
        foreach (var arg in args)
        {
            if (line.Length > 0) line.Append(' ');
            line.Append(Quote(arg ?? ""));
        }
        return line.ToString();
    }

    private static string Quote(string arg)
    {
        if (arg.Length > 0 && arg.IndexOfAny(new[] { ' ', '\t', '\n', '\v', '"' }) < 0) return arg;
        var quoted = new StringBuilder("\"");
        var slashes = 0;
        foreach (var c in arg)
        {
            if (c == '\\')
            {
                slashes++;
                continue;
            }
            if (c == '"')
            {
                quoted.Append('\\', slashes * 2 + 1);
            }
            else
            {
                quoted.Append('\\', slashes);
            }
            slashes = 0;
            quoted.Append(c);
        }
        quoted.Append('\\', slashes * 2);
        quoted.Append('"');
        return quoted.ToString();
    }
}
