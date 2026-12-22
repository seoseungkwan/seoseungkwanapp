using System;
using System.Diagnostics;
using System.Linq;
using Precheck.Core.Bit;
using Precheck.Core.Input;
using Precheck.Core.Protocol;
using Precheck.Core.Quiet;
using Precheck.Helper.Commands;
using Precheck.Windows.Erp;
using Precheck.Windows.Quiet;
using Precheck.Windows.Serve;

namespace Precheck.Helper.Serve;

/// <summary>
/// 창구 모드의 조용한 올리기(spec quiet-upload REQ-18206, ADR-100). 차례는 Precheck.Windows/Quiet/QuietAgent가 정하고(시험함), 여기서는 진짜 부품만 잇는다.
/// 켜지지 못해도 창구는 그대로 돈다(던지지 않고 기록만). 확장이 켜는 네이티브 모드에서는 켜지 않는다.
/// </summary>
internal static class QuietLoop
{
    public static void Start(DirectServer server, CommandTable table, DiagnosticLog log)
    {
        try
        {
            var up = Stopwatch.StartNew();
            var states = HelperServices.QuietStates();
            var agent = new QuietAgent(new QuietAgentParts
            {
                Elapsed = () => up.Elapsed,
                LoadState = states.Load,
                SaveState = state => TrySave(states, state),
                HasActiveSession = () => server.HasActiveSession,
                IsErpOpen = ErpWindowHost.IsOpen,
                HasOtherHelper = HasOtherHelper,
                IsWorking = IsWorking,
                IsReady = HelperServices.IsRegistered,
                HasKey = HelperServices.CanUploadQuietly,
                Open = onlyToday => QuietBrowser.Start(BrowserFinder.ForThisPc().Find(), HelperServices.DataDirectory(), table, onlyToday),
                Watch = browser => server.QuietPeer = browser == null ? null : browser.Owns,
                Drop = server.DropQuiet,
                Gate = HelperServices.QuietGate,
                Log = log.Write,
            });
            server.VisitorCame += agent.OnVisitor;
            agent.Start();
        }
        catch (Exception)
        {
            // 예외 글은 쓰지 않는다
            log.Write(null, QuietErrors.Failed);
        }
    }

    private static bool TrySave(QuietStateStore states, QuietState state)
    {
        try
        {
            states.Save(state);
            return true;
        }
        catch (BitException)
        {
            return false;
        }
    }

    /// <summary>비트 입력(bit.input)이 도는 중인가. 일 잠금을 기다리지 않고 잡아 보고 바로 놓는다.</summary>
    private static bool IsWorking()
    {
        using var held = WorkLock.TryAcquire(TimeSpan.Zero);
        return held == null;
    }

    /// <summary>이 윈도 화면에 다른 도우미(확장이 켠 것 · ERP 창을 맡은 것)가 떠 있나.</summary>
    private static bool HasOtherHelper()
    {
        using var me = Process.GetCurrentProcess();
        var found = Process.GetProcessesByName(me.ProcessName);
        try
        {
            return found.Any(other => other.Id != me.Id && other.SessionId == me.SessionId);
        }
        finally
        {
            foreach (var other in found) other.Dispose();
        }
    }
}
