using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Security.Principal;
using System.Threading;
using ErpAuto.Core.Contracts;
using ErpAuto.Fstat;

namespace ErpAuto.Agent;

/// <summary>
/// 일꾼 입구(spec erp-auto TASK-1 뼈대 · TASK-5). 예약 작업 `ErpAuto Agent`(가장 높은 권한)가 켠다.
/// exe는 시험 깃발을 받지 않는다(관 이름 · 폴더 · 시계는 늘 처음 값, AC-17021.5). 손님 하나와 말하고 끝난다.
/// 손님이 새 판을 넘겼으면 말하기가 끝난 뒤 바꾼다(spec uis-helper REQ-18116)
/// </summary>
internal static class Program
{
    private static int Main()
    {
        if (Hardening.ProfilerSet(Environment.GetEnvironmentVariables())) return 3;
        var exe = Assembly.GetEntryAssembly()?.Location ?? "";
        Hardening.Apply(exe);

        var folders = RunFolders.Default();
        try
        {
            folders.CleanLeftovers();
        }
        catch (AgentException) { }

        var sid = WindowsIdentity.GetCurrent().User?.Value;
        if (sid == null) return 4;
        var session = Process.GetCurrentProcess().SessionId;
        var app = Path.GetDirectoryName(exe) ?? "";

        System.IO.Pipes.NamedPipeServerStream pipe;
        try
        {
            pipe = AgentPipe.Create(AgentPipe.NameFor(sid, session), sid);
        }
        catch (IOException)
        {
            return 5;
        }
        // 이 관을 쥔 일꾼은 하나뿐이라(FILE_FLAG_FIRST_PIPE_INSTANCE) 바꾸는 중인 다른 일꾼이 없다.
        // 앞 바꾸기가 도중에 끊겨 두 판의 파일이 섞였을 수 있다: 여기까지는 이 exe와 윈도 것만 쓰고, 다른 DLL을 쓰는 일은 되돌린 뒤 Serve에서 처음 읽힌다
        UpdateSwap.CleanUp(app);
        return Serve(pipe, folders, app, session);
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static int Serve(System.IO.Pipes.NamedPipeServerStream pipe, RunFolders folders, string app, int session)
    {
        using (pipe)
        using (var driver = new FstatDriver())
        {
            var connect = pipe.WaitForConnectionAsync();
            if (!connect.Wait(TimeSpan.FromMinutes(2))) return 6;
            var (peer, peerSession, pid) = AgentPipe.Client(pipe);
            if (!PeerRule.Ok(peer, peerSession, app, session)) return 7;
            using var tray = Hold(pid);
            var swap = new UpdateSwap(Parts(app, session, tray));
            new AgentSession(pipe, new AgentOptions(driver, folders) { Update = swap }).Run();
            if (swap.Staged) swap.Apply();
        }
        try
        {
            folders.CleanLeftovers();
        }
        catch (AgentException) { }
        return 0;
    }

    // ---- 새 판으로 바꾸기의 진짜 자리 ----

    private const string TrayTask = @"\Seoseungkwan\ErpAuto Tray";

    /// <summary>붙어 있는 동안 손잡이를 쥐어 둔다(끝난 뒤 같은 번호의 다른 프로세스를 기다리지 않게)</summary>
    private static Process? Hold(int pid)
    {
        try
        {
            var process = Process.GetProcessById(pid);
            _ = process.Handle;
            return process;
        }
        catch (Exception e) when (e is ArgumentException || e is InvalidOperationException || e is Win32Exception)
        {
            return null;
        }
    }

    private static UpdateParts Parts(string app, int session, Process? tray)
    {
        var data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Seoseungkwan", "ErpAuto");
        return new UpdateParts
        {
            AppDir = app,
            TrayGone = wait => tray != null && tray.WaitForExit((int)wait.TotalMilliseconds),
            StartTray = () => StartTray(Path.Combine(app, PeerRule.TrayExe), session),
            KillTray = () =>
            {
                Schtasks("/End");
                KillTrays(Path.Combine(app, PeerRule.TrayExe), session);
            },
            Ready = (version, since) =>
            {
                var file = ReadyFile.PathIn(data, version);
                return File.Exists(file) && File.GetLastWriteTimeUtc(file) >= since;
            },
        };
    }

    /// <summary>트레이 예약 작업(그 사용자 · 보통 권한)을 켜거나 끈다. 새 트레이가 높은 권한으로 뜨지 않게 직접 켜지 않는다</summary>
    private static void Schtasks(string verb)
    {
        try
        {
            using var process = Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "schtasks.exe"), verb + " /TN \"" + TrayTask + "\"")
            {
                CreateNoWindow = true,
                UseShellExecute = false,
                WindowStyle = ProcessWindowStyle.Hidden,
            });
            process?.WaitForExit(10_000);
        }
        catch (Exception e) when (e is Win32Exception || e is InvalidOperationException || e is IOException) { }
    }

    /// <summary>작업은 하나만 돌아, 앞 트레이가 막 끝난 때는 켜 달라는 말이 버려질 수 있다 → 켜졌나 보고 다시 부른다</summary>
    private static void StartTray(string exe, int session)
    {
        for (var i = 0; i < 5; i++)
        {
            Schtasks("/Run");
            for (var wait = 0; wait < 10; wait++)
            {
                if (Trays(exe, session, _ => { })) return;
                Thread.Sleep(200);
            }
        }
    }

    private static void KillTrays(string exe, int session) => Trays(exe, session, process =>
    {
        process.Kill();
        process.WaitForExit(10_000);
    });

    /// <summary>이 세션에서 도는, 앱 폴더의 트레이마다(이름만 같은 다른 프로그램은 건드리지 않음). 하나라도 있었나</summary>
    private static bool Trays(string exe, int session, Action<Process> act)
    {
        var any = false;
        foreach (var process in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(exe)))
        {
            using (process)
            {
                try
                {
                    if (process.SessionId != session || !string.Equals(AgentPipe.ImageOf((uint)process.Id), exe, StringComparison.OrdinalIgnoreCase)) continue;
                    any = true;
                    act(process);
                }
                catch (Exception e) when (e is Win32Exception || e is InvalidOperationException) { }
            }
        }
        return any;
    }
}
