using System;
using Precheck.Core.Input;
using Precheck.Core.Protocol;
using Precheck.Windows;

namespace Precheck.Helper.Commands;

/// <summary>
/// 창구 모드의 bit.input 부품(helper-direct design.md 4.2, AC-10803). 네이티브 모드는 InputParts 그대로다(확장이 크롬 창을 다룬다).
/// - 신호: 연결마다 새 것(끊긴 뒤 30분이 지나야 멈춤, AC-10803.1). 답은 끊긴 연결이면 WsSink가 버린다.
/// - 크롬 창(AC-10803.2): 작업 잠금을 잡기 직전(명령이 온 때) 맨 앞 창을 보고, 첫 진행 직전 진행 창을 열 때 크롬이면 내리고 진행 창을 닫을 때 올린다.
/// - 묻지 않기: 연결마다 새 InputServices라 페이지를 새로 고치면 꺼진다(네이티브의 프로세스마다 하나와 같은 뜻, AC-037.4).
/// </summary>
internal static class ServeInputCommands
{
    public static void Register(Dispatcher dispatcher, HostSignal signal, BrowserWindow browser, Action<string?, string?> log)
    {
        if (dispatcher == null) throw new ArgumentNullException(nameof(dispatcher));
        if (signal == null) throw new ArgumentNullException(nameof(signal));
        if (browser == null) throw new ArgumentNullException(nameof(browser));

        var services = new InputServices(
            HelperServices.Create(),
            signal,
            install => new UChartAutomation(install),
            new ConfirmWindow(),
            browser.LowerBefore(_ => new ProgressWindow()),
            HelperStore.OpenJournal,
            new MemoMatcher(),
            browser.CaptureBefore(() => WorkLock.TryAcquire(WorkLock.InputWaitOf(signal))),
            log,
            phone: PhoneHelperServices.Approvals,
            openPhoneProgress: browser.LowerBefore(_ => ProgressWindow.ForPhone()),
            idleSeconds: UserIdle.Seconds,
            logCounts: new DiagnosticLog().WriteCounts,
            stopAsked: () => PhoneHelperServices.MustStop(signal));
        InputCommands.Register(dispatcher, services);
    }
}
