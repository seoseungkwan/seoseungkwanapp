using System;
using System.IO;
using System.Reflection;
using Precheck.Core.Input;
using Precheck.Core.Protocol;
using Precheck.Helper.Commands;
using Precheck.Windows;
using Precheck.Windows.Serve;

namespace Precheck.Helper.Serve;

/// <summary>
/// 창구 모드(--serve) 입구(helper-direct design.md 4.2). 차례는 Precheck.Windows/Serve/ServeRun이 정하고(시험함), 여기서는 진짜 부품만 잇는다:
/// 콘솔 창이면 창 없이 다시 켜고 끝(HiddenStart) → 하나만 잠금(SingleInstance, AC-10802.2) → 시작 프로그램·크롬 호스트 등록 고치기(AutoStart, AC-10802.3)
/// → 창구(DirectServer, 같은 사용자 검사 LoopbackPeer, AC-10801.1·.4·.5) → 세션이 죽으면 창구를 닫고 잠금을 놓은 뒤 한 시간 3번까지 창 없이 다시 켜고 끝.
/// 연결마다 새 처리기 묶음: 네이티브와 같은 표(Program.NewDispatcher, hello는 창구 모양) + 창구용 bit.input(끊겨도 30분까지 이어 가기, 크롬 창 내리기).
/// </summary>
internal static class ServeHost
{
    public static int Run(string[] args, DiagnosticLog log)
    {
        var options = ServeArgs.Parse(args);
        if (options == null)
        {
            log.Write(null, ErrorCodes.Rejected);
            return MessageLoop.ExitRejected;
        }

        try
        {
            var exe = ExePath();
            var table = CommandTable.LoadEmbedded();
            return ServeRun.Run(new ServeRunParts
            {
                RelaunchHidden = () => HiddenStart.RelaunchIfConsole(exe, args, HiddenStart.ConsoleWindow, Environment.GetEnvironmentVariable, HiddenStart.Start),
                AcquireLock = () => SingleInstance.TryAcquire(SingleInstance.ServeName),
                Heal = () => AutoStart.ForCurrentUser(table).Heal(exe),
                StartServer = crashed =>
                {
                    var server = new DirectServer(table, signal => NewSession(table, signal, log), log.Write, crashed, sameUser: LoopbackPeer.SameUser);
                    server.Start();
                    return server;
                },
                // 새 판 확인·바꾸기(TASK-9)가 붙는 자리: options.AfterUpdate·options.Ready, server.HasActiveSession·Stop·Start
                Started = server => { },
                TakeRestart = () => new RestartBudget(Path.Combine(HelperServices.DataDirectory(), RestartBudget.FileName), () => DateTime.UtcNow).TryTake(),
                StartReplacement = () => HiddenStart.StartServe(exe),
                Log = log.Write,
            });
        }
        catch (Exception)
        {
            log.Write(null, ErrorCodes.Disconnected);
            return MessageLoop.ExitCrashed;
        }
    }

    /// <summary>연결 하나의 처리기 묶음. 묻지 않기·신호는 연결마다 새로 둔다(페이지를 새로 고치면 꺼진다, AC-037.4와 같은 뜻).</summary>
    private static Dispatcher NewSession(CommandTable table, HostSignal signal, DiagnosticLog log)
    {
        // onHello: 새 판 확인(AC-10808.1, TASK-9)이 붙는 자리
        var dispatcher = Program.NewDispatcher(table, log, HelloMode.Direct, onHello: null);
        ServeInputCommands.Register(dispatcher, signal, BrowserWindow.ForDesktop(), log.Write);
        return dispatcher;
    }

    private static string ExePath()
    {
        var location = Assembly.GetEntryAssembly()?.Location;
        return string.IsNullOrEmpty(location)
            ? Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "PrecheckHelper.exe")
            : Path.GetFullPath(location);
    }
}
