using System;
using System.IO;
using Precheck.Core.Bit;
using Precheck.Core.Closing;
using Precheck.Core.Contact;
using Precheck.Core.Erp;
using Precheck.Core.Input;
using Precheck.Core.Phone;
using Precheck.Core.Protocol;
using Precheck.Core.Revenue;
using Precheck.Core.Revisit;
using Precheck.Core.Sam;
using Precheck.Core.Sheet;
using Precheck.Helper.Commands;
using Precheck.Helper.Serve;
using Precheck.Windows.Erp;
using Precheck.Windows.Serve;

namespace Precheck.Helper;

/// <summary>
/// 도우미 입구. 세 모드(helper-direct design.md 1절 · erp-tab design.md 6-1):
/// - 네이티브 모드: 크롬이 켜고 첫 인자로 호출 origin을 넘긴다. 표준 입력·출력으로 메시지 틀을 주고받는다(MessageLoop). 표준 출력에는 메시지 틀만 나간다 (AC-001.1·AC-001.3·AC-001.6).
/// - 창구 모드(--serve): 윈도 로그인 때 켜져 127.0.0.1 창구에서 웹과 바로 잇는다(Serve/ServeHost, AC-10801·AC-10802).
/// - ERP 창 맡기 모드(--erp): erp.open이 이 exe를 따로 켜, 우리가 켠 ERP 창의 관을 쥐고 창이 닫힐 때까지 산다(Precheck.Windows/Erp/ErpWindowHost, AC-11416). 웹과는 말하지 않는다.
/// 명령 처리기: hello, 비트 명령, stats.rows, revenue.days, contact.targets(patients TASK-9, kind kakao는 카톡알림 kakao-alimtalk TASK-9), store.*, bit.input(TASK-35), 수납 구글 시트 sheet.*(google-link TASK-10), 리비짓 넣기 revisit.*(revisit-sync TASK-9), ERP 마감 closing.*(erp-tab TASK-2), ERP 창 열기 erp.open(erp-tab TASK-11), 청구 파일 찾기 sam.latest(sam-check TASK-9). 다른 명령은 뒤 TASK가 붙인다
/// (비트를 읽는 명령은 처음에 Commands/RequireHospital로 등록 병원을 다시 확인한다). 네이티브 · 창구 모드는 bit.input 말고 같은 표·같은 처리기(NewDispatcher)를 쓴다.
/// </summary>
internal static class Program
{
    /// <summary>
    /// 두 모드가 같이 쓰는 처리기 묶음(bit.input 빼고). hello 답 모양은 모드를 따른다(네이티브 두 칸, 창구 세 칸 link:'direct', AC-10801.7).
    /// onHello는 창구 모드의 새 판 확인이 붙는 자리다(TASK-9). 네이티브는 null.
    /// signal은 창구 연결의 신호다: 도우미가 스스로 켠 브라우저가 쓰는 비트 명령(확인 · 통계 줄 · 매출)만 받는다. 네이티브는 null.
    /// </summary>
    internal static Dispatcher NewDispatcher(CommandTable table, DiagnosticLog log, HelloMode mode, Action? onHello, HostSignal? signal = null)
    {
        var dispatcher = new Dispatcher(table, log.Write, log.WriteStep);
        Hello.Register(dispatcher, table, mode, onHello);
        BitCommands.Register(dispatcher, HelperServices.Create(signal));
        Precheck.Core.Stats.StatsCommands.Register(dispatcher, HelperServices.Create(signal));
        RevenueCommands.Register(dispatcher, HelperServices.Create(signal));
        ContactCommands.RegisterTargets(dispatcher, HelperServices.Create(), KakaoHelperServices.Create());
        HelperStore.Register(dispatcher);
        SheetCommands.Register(dispatcher, SheetHelperServices.Create());
        RevisitCommands.Register(dispatcher, RevisitHelperServices.Create());
        ClosingCommands.Register(dispatcher, HelperServices.Create());
        ErpCommands.Register(dispatcher, ErpHelperServices.Create());
        SamCommands.Register(dispatcher, SamFolder.Roots);
        PhoneCommands.Register(dispatcher, PhoneHelperServices.Create(signal));
        // 늘 연결은 창구 모드에만 있다(ServeHost가 진짜 것으로 바꿔 넣는다): 여기서는 두 명령을 거절한다(phone-always AC-19704.3)
        PhoneHostCommands.Register(dispatcher, null, null);
        ErpFillCommands.Register(dispatcher, ErpHelperServices.CreateFiller(), PhoneHelperServices.Approvals, HelperServices.RegisteredInstitution);
        return dispatcher;
    }

    private static int Main(string[] args)
    {
        // 표준 출력은 크롬과의 메시지 통로다. 어디서든 Console 글쓰기가 섞여 통로를 깨지 않게 버린다
        Console.SetOut(TextWriter.Null);
        Console.SetError(TextWriter.Null);

        var log = new DiagnosticLog();
        AppDomain.CurrentDomain.UnhandledException += (sender, e) => log.Write(null, ErrorCodes.Disconnected);

        // 창구 모드: 크롬은 첫 인자로 호출 origin을 넘기므로 --serve와 섞이지 않는다
        if (ServeArgs.IsServe(args)) return ServeHost.Run(args, log);
        // ERP 창 맡기 모드: 인자가 꼭 --erp 하나일 때만. 여는 주소 · 넣는 글은 인자로 바꿀 수 없다(저장 자리와 기록만 넘긴다)
        if (ErpWindowHost.IsErp(args)) return ErpWindowHost.Run(HelperServices.DataDirectory(), log.Write);

        try
        {
            var table = CommandTable.LoadEmbedded();
            var dispatcher = NewDispatcher(table, log, HelloMode.Native, null);

            // 표준 입력은 따로 읽는다: 긴 명령 중에도 닫힘을 알아챈다(AC-017.9). 메시지는 지금처럼 하나씩 처리한다
            var signal = new HostSignal();
            var bit = HelperServices.Create();
            InputCommands.Register(dispatcher, InputParts.Create(bit, signal, HelperStore.OpenJournal, new MemoMatcher(), log.Write));
            using var stdin = Console.OpenStandardInput();
            using var input = new StdinPump(stdin, signal);
            using var output = Console.OpenStandardOutput();
            return MessageLoop.Run(args, input, output, table, dispatcher, log.Write);
        }
        catch (Exception)
        {
            log.Write(null, ErrorCodes.Disconnected);
            return MessageLoop.ExitCrashed;
        }
    }
}
