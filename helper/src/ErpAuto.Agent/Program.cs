using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Security.Principal;
using ErpAuto.Fstat;

namespace ErpAuto.Agent;

/// <summary>
/// 일꾼 입구(spec erp-auto TASK-1 뼈대 · TASK-5). 예약 작업 `ErpAuto Agent`(가장 높은 권한)가 켠다.
/// exe는 시험 깃발을 받지 않는다(관 이름 · 폴더 · 시계는 늘 처음 값, AC-17021.5). 손님 하나와 말하고 끝난다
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
        using (pipe)
        using (var driver = new FstatDriver())
        {
            var connect = pipe.WaitForConnectionAsync();
            if (!connect.Wait(TimeSpan.FromMinutes(2))) return 6;
            var (peer, peerSession) = AgentPipe.Client(pipe);
            if (!PeerRule.Ok(peer, peerSession, app, session)) return 7;
            new AgentSession(pipe, new AgentOptions(driver, folders)).Run();
        }
        try
        {
            folders.CleanLeftovers();
        }
        catch (AgentException) { }
        return 0;
    }
}
