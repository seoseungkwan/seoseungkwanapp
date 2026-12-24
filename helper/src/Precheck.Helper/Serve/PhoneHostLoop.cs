using System;
using System.Diagnostics;
using System.Threading;
using Precheck.Core.Phone;
using Precheck.Core.Protocol;
using Precheck.Helper.Commands;
using Precheck.Windows.Erp;
using Precheck.Windows.PhoneHost;
using Precheck.Windows.Serve;

namespace Precheck.Helper.Serve;

/// <summary>
/// 창구 모드의 폰 · 태블릿 늘 연결(spec phone-always, ADR-109). 차례는 Precheck.Windows/PhoneHost/PhoneHostAgent가 정하고(시험함), 여기서는 진짜 부품만 잇는다:
/// 브라우저는 PhoneHostBrowser(도우미 data\phone-browser), 켬 표시는 data\phone-always.dat, 폰 자리는 창구(DirectServer.PhonePeer), 짝 지우기는 PhoneHelperServices.
/// 붙지 못해도 창구는 그대로 돈다(던지지 않고 기록만). 확장이 켜는 네이티브 모드에서는 켜지 않는다.
/// </summary>
internal static class PhoneHostLoop
{
    private static PhoneHostAgent? agent;

    /// <summary>phone.host · phone.hostSay가 부르는 곳. 붙지 못했으면 null(두 명령을 모르는 명령으로 답한다).</summary>
    public static IPhoneHost? Host => Volatile.Read(ref agent);

    /// <summary>창구를 열기 앞에 한 번: 첫 연결부터 폰 자리를 가릴 수 있게.</summary>
    public static void Attach(DirectServer server, CommandTable table, DiagnosticLog log)
    {
        try
        {
            var up = Stopwatch.StartNew();
            var states = HelperServices.PhoneHostStates();
            var created = new PhoneHostAgent(new PhoneHostAgentParts
            {
                Now = () => DateTime.Now,
                Elapsed = () => up.Elapsed,
                Sleep = Thread.Sleep,
                LoadState = states.Load,
                SaveState = state => Try(() => states.Save(state)),
                Open = (window, kind) => PhoneHostBrowser.Start(BrowserFinder.ForThisPc().Find(), kind, HelperServices.DataDirectory(), table, window),
                HasFolder = () => PhoneHostBrowser.HasFolder(HelperServices.DataDirectory()),
                ClearFolder = () => PhoneHostBrowser.ClearFolder(HelperServices.DataDirectory()),
                IsWorking = () => server.PhoneIsWorking,
                Hospital = HelperServices.RegisteredProfile,
                RemoveLinks = () => Try(PhoneHelperServices.RemoveLinks),
                Log = log.Write,
            });
            server.PhonePeer = created.SeatOf;
            Volatile.Write(ref agent, created);
        }
        catch (Exception)
        {
            // 예외 글은 쓰지 않는다
            log.Write(null, PhoneHostErrors.Host);
        }
    }

    /// <summary>창구를 연 뒤: 켜 둔 것이면 화면 없이 다시 켠다.</summary>
    public static void Start() => Volatile.Read(ref agent)?.Start();

    /// <summary>창구가 죽어 도우미를 다시 켜기 앞.</summary>
    public static void Stop() => Volatile.Read(ref agent)?.Stop();

    /// <summary>새 판 바꾸기를 미룰 만큼 하던 일이 있나.</summary>
    public static bool IsBusy() => Volatile.Read(ref agent)?.IsBusy == true;

    public static bool TryPause() => Volatile.Read(ref agent)?.TryPause() != false;

    public static void Resume() => Volatile.Read(ref agent)?.Resume();

    private static bool Try(Action save)
    {
        try
        {
            save();
            return true;
        }
        catch (Exception)
        {
            // 저장 실패(E-STORE-FAILED 등): 돌보는 쪽이 다시 한다. 예외 글은 쓰지 않는다
            return false;
        }
    }
}
