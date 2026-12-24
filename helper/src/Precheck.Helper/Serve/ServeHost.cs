using System;
using System.IO;
using System.Reflection;
using Precheck.Core.Input;
using Precheck.Core.Phone;
using Precheck.Core.Protocol;
using Precheck.Helper.Commands;
using Precheck.Windows;
using Precheck.Windows.Serve;
using Precheck.Windows.Update;

namespace Precheck.Helper.Serve;

/// <summary>
/// 창구 모드(--serve) 입구(helper-direct design.md 4.2). 차례는 Precheck.Windows/Serve/ServeRun이 정하고(시험함), 여기서는 진짜 부품만 잇는다:
/// 콘솔 창이면 창 없이 다시 켜고 끝(HiddenStart) → 하나만 잠금(SingleInstance, AC-10802.2) → 시작 프로그램·크롬 호스트 등록 고치기(AutoStart, AC-10802.3)
/// → 창구(DirectServer, 같은 사용자 검사 LoopbackPeer, AC-10801.1·.4·.5) → 세션이 죽으면 창구를 닫고 잠금을 놓은 뒤 한 시간 3번까지 창 없이 다시 켜고 끝.
/// 연결마다 새 처리기 묶음: 네이티브와 같은 표(Program.NewDispatcher, hello는 창구 모양) + 창구용 bit.input(끊겨도 30분까지 이어 가기, 크롬 창 내리기).
/// 새 판(AC-10808.1·AC-10810, UpdateLoop): 창구를 연 뒤 알아보기 시계를 켜고, 창구 hello 뒤 뒤에서 알아본다. 하나만 잠금은 바꾸기가 놓았다
/// 다시 잡을 수 있게 칸(ServeLockSlot)에 담아 넘긴다.
/// 조용한 올리기(spec quiet-upload, QuietLoop): 창구를 연 뒤 시계를 켠다. 웹앱을 안 열어도 하루 몇 번 스스로 숫자를 올린다.
/// 폰 · 태블릿 늘 연결(spec phone-always, PhoneHostLoop): 창구를 열기 앞에 폰 자리를 가리게 하고, 연 뒤에 전용 브라우저를 켜며, 도우미가 끝날 때 먼저 닫는다.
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
            var serveLock = new ServeLockSlot(() => SingleInstance.TryAcquire(SingleInstance.ServeName));
            var updates = new UpdateLoop(exe, options, serveLock, log);
            return ServeRun.Run(new ServeRunParts
            {
                RelaunchHidden = () => HiddenStart.RelaunchIfConsole(exe, args, HiddenStart.ConsoleWindow, Environment.GetEnvironmentVariable, HiddenStart.Start),
                AcquireLock = serveLock.Acquire,
                Heal = () => AutoStart.ForCurrentUser(table).Heal(exe),
                StartServer = crashed =>
                {
                    var server = new DirectServer(table, signal => NewSession(table, signal, log, updates.OnHello), log.Write, crashed, sameUser: LoopbackPeer.SameUser);
                    PhoneHostLoop.Attach(server, table, log);
                    server.Start();
                    QuietLoop.Start(server, table, log);
                    PhoneHostLoop.Start();
                    return server;
                },
                // 새 판 알아보기 · 바꾸기(창구 · 하나만 잠금 칸 · --after-update/--ready)
                Started = updates.Start,
                Stopping = PhoneHostLoop.Stop,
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

    /// <summary>
    /// 연결 하나의 처리기 묶음. 묻지 않기·신호는 연결마다 새로 둔다(페이지를 새로 고치면 꺼진다, AC-037.4와 같은 뜻).
    /// onHello는 hello 답을 보낸 뒤 새 판 알아보기를 뒤로 넘긴다(AC-10808.1, hello를 막지 않음).
    /// </summary>
    private static Dispatcher NewSession(CommandTable table, HostSignal signal, DiagnosticLog log, Action onHello)
    {
        var dispatcher = Program.NewDispatcher(table, log, HelloMode.Direct, onHello, signal);
        ServeInputCommands.Register(dispatcher, signal, BrowserWindow.ForDesktop(), log.Write);
        PhoneHostCommands.Register(dispatcher, PhoneHostLoop.Host, signal.PhoneSeat);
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
