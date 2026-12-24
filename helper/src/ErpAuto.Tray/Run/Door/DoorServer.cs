using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Threading;
using ErpAuto.Core.Contracts;
using Precheck.Core.Input;
using Precheck.Core.Phone;
using Precheck.Core.Protocol;
using Precheck.Core.Store;
using Precheck.Windows;
using Precheck.Windows.PhoneHost;
using Precheck.Windows.Quiet;
using Precheck.Windows.Serve;

namespace ErpAuto.Tray.Run.Door;

/// <summary>창구가 부리는 것들(시험은 가짜를 넣는다)</summary>
public sealed class DoorParts
{
    public RunEngine Engine { get; set; } = null!;
    public RunQueue Queue { get; set; } = null!;
    public IPullLink Link { get; set; } = null!;
    public IIdleProbe Idle { get; set; } = null!;
    public PullStore Store { get; set; } = null!;
    public Func<DateTimeOffset> Now { get; set; } = () => DateTimeOffset.Now;
    /// <summary>uis.state의 update 칸: 지금 판 · 새 판으로 바꾸는 중인가</summary>
    public Func<(string Version, bool Applying)> Update { get; set; } = () => (TrayState.ProductVersion, false);
    /// <summary>올리기 열쇠 · 저절로 연 기록의 잠그기(AC-18118.7)</summary>
    public IProtector QuietLock { get; set; } = null!;
    /// <summary>창 없는 전용 브라우저로 조용한 쪽을 연다(AC-18118.1). 못 켜면 null</summary>
    public Func<IQuietBrowser?> OpenQuiet { get; set; } = () => null;
    /// <summary>폰 짝 · 늘 연결 켬 표시의 잠그기(spec phone-erp-uis AC-20001.5)</summary>
    public IProtector PhoneLock { get; set; } = new DpapiProtector(PhoneLinkStore.EntropyBytes);
    /// <summary>짝 숫자를 확인하는 창(AC-20001.3)</summary>
    public IPhonePairWindow PairWindow { get; set; } = new PhonePairWindow(PhonePrompt.UisPairTitle, PhonePrompt.UisPairNote);
    /// <summary>폰을 이어 주는 전용 브라우저를 켠다(보이는 창인가, 정해진 브라우저 · AC-20001.2). 못 켜면 null</summary>
    public Func<bool, string?, IPhoneHostBrowser?> OpenPhone { get; set; } = (_, _) => null;
    public Action<TimeSpan> PhoneSleep { get; set; } = Thread.Sleep;
    /// <summary>폰이 시킨 받기가 쉬기를 기다리며 보는 간격(AC-20004.1)</summary>
    public TimeSpan PhoneBeat { get; set; } = TimeSpan.FromSeconds(5);
    /// <summary>지난 시간(시계를 고쳐도 흔들리지 않는 것). 조용한 일 · 폰을 잇는 브라우저의 한도를 잰다</summary>
    public Func<TimeSpan> Elapsed { get; set; } = Since();
    /// <summary>웹앱이 붙어 hello를 함(새 판 알아보기). 바로 돌아와야 한다</summary>
    public Action OnHello { get; set; } = () => { };
    /// <summary>짝을 맺거나 지움(도우미 창을 새로 그림)</summary>
    public Action PairChanged { get; set; } = () => { };
    /// <summary>불러오기 중 이만큼 아무 명령이 없으면 닫는다(AC-18105.3)</summary>
    public TimeSpan Silence { get; set; } = TimeSpan.FromSeconds(60);
    /// <summary>
    /// 이만큼 파일 · 진행 · 끝 · 새 부탁이 하나도 없으면 웹이 next를 계속 물어도 닫는다(AC-18105.3).
    /// 표 하나는 백업을 기다려도 39분이면 끝나므로 정상 불러오기는 걸리지 않는다
    /// </summary>
    public TimeSpan Stall { get; set; } = TimeSpan.FromMinutes(45);
    /// <summary>불러오기 중 ERP 저절로 회차에 비킬 때인지 보는 간격(AC-18105.4)</summary>
    public TimeSpan YieldBeat { get; set; } = TimeSpan.FromSeconds(5);
    /// <summary>uis.pull.next가 사건을 기다리는 때(AC-18105.2)</summary>
    public TimeSpan NextWait { get; set; } = TimeSpan.FromSeconds(3);
    /// <summary>회차 스레드가 부탁을 집기를 기다리는 때. 넘으면 E-AUTO-BUSY</summary>
    public TimeSpan StartWait { get; set; } = TimeSpan.FromSeconds(5);

    private static Func<TimeSpan> Since()
    {
        var clock = Stopwatch.StartNew();
        return () => clock.Elapsed;
    }
}

/// <summary>
/// 의사랑 도우미 창구(spec uis-helper REQ-18101): 비트 도우미의 <see cref="DirectServer"/>(127.0.0.1 · Host · Origin · 같은 윈도 사용자 · 하나만)를
/// 의사랑 명령 표(47614)로 연다. 비트 도우미와 번호 · 잠금 이름 · 자료 자리가 모두 다르다
/// </summary>
public sealed class DoorServer : IDisposable
{
    private readonly DoorParts parts;
    private readonly DirectServer server;
    private readonly PhoneLinkStore links;
    /// <summary>의사랑 명령 표(조용한 쪽을 여는 origin도 여기 것)</summary>
    public static CommandTable Table { get; } = CommandTable.Parse(DoorTable.EmbeddedBytes());

    /// <summary>지금(또는 마지막) 불러오기. 하나뿐이다(회차 스레드가 하나)</summary>
    private volatile PullSession? pull;
    /// <summary>웹앱이 붙었거나 상태 읽기 말고 다른 명령을 쓴 마지막 때(UTC 틱)</summary>
    private long used;

    /// <param name="port">시험만 다른 번호를 준다. 없으면 표의 47614</param>
    /// <param name="sameUser">같은 윈도 사용자 검사. 시험만 바꾼다</param>
    public DoorServer(DoorParts parts, int? port = null, Func<TcpClient, bool>? sameUser = null)
    {
        this.parts = parts ?? throw new ArgumentNullException(nameof(parts));
        // 기록 없음: 명령 이름 · 번호도 남기지 않는다(기록 파일은 채운 날의 결과만, AC-17017.3)
        server = new DirectServer(Table, Connect, port: port, sameUser: sameUser);
        Quiet = new DoorQuiet(parts, server);
        // 짝 파일은 도우미 자료 폴더에 둔다: [병원 연결 지우기]가 비우는 store 폴더 바로 위
        var dir = Path.GetDirectoryName(Path.GetFullPath(parts.Store.Folder))!;
        links = new PhoneLinkStore(dir, parts.PhoneLock);
        var states = new PhoneHostStateStore(dir, parts.PhoneLock);
        Phone = new PhoneErp(parts, links);
        Host = new PhoneHostAgent(new PhoneHostAgentParts
        {
            Now = () => Ymd.ToKst(parts.Now()).DateTime,
            Elapsed = parts.Elapsed,
            Sleep = parts.PhoneSleep,
            LoadState = states.Load,
            SaveState = state => Did(() => states.Save(state)),
            Open = parts.OpenPhone,
            HasFolder = () => PhoneHostBrowser.HasFolder(dir),
            ClearFolder = () => PhoneHostBrowser.ClearFolder(dir),
            IsWorking = () => server.PhoneIsWorking,
            RemoveLinks = () => Did(links.RemoveAll),
            // 병원이 바뀌려면 [병원 연결 지우기]를 거친다: 그때 늘 연결도 끈다(Forget)
            Hospital = () => null,
        });
        server.PhonePeer = Host.SeatOf;
    }

    /// <summary>파일에 못 쓰면 거짓(돌보는 쪽이 다시 한다)</summary>
    private static bool Did(Action write)
    {
        try
        {
            write();
            return true;
        }
        catch (Exception e) when (e is HelperException || e is IOException || e is UnauthorizedAccessException)
        {
            return false;
        }
    }

    public int Port => server.Port;

    public IPEndPoint? Endpoint => server.Endpoint;

    /// <summary>웹앱을 안 열어도 올라가기(REQ-18118)</summary>
    public DoorQuiet Quiet { get; }

    /// <summary>폰이 시킨 받기 · 채우기(spec phone-erp-uis)</summary>
    public PhoneErp Phone { get; }

    /// <summary>폰을 이어 주는 화면 없는 쪽을 돌봄(늘 연결, spec phone-erp-uis REQ-20002)</summary>
    public PhoneHostAgent Host { get; }

    /// <summary>웹앱이 붙어 있나</summary>
    public bool Attached => server.HasActiveSession;

    /// <summary>짝을 맺은 병원이 있나</summary>
    public bool Paired => parts.Store.HasPair;

    /// <summary>
    /// 새 판으로 바꿔도 되나(AC-18116.6): 붙은 웹앱이 없거나, 붙어만 있고 quiet 동안 hello · uis.pair · uis.state 말고 명령이 없었다.
    /// 회차 · 불러오기 중인지는 여기서 보지 않는다(RunQueue가 막음). 저절로 불러오는 동안, 폰이 시킨 것 · 로그인 창 · 폰 연결하기가 끝나기 앞은 미룬다
    /// </summary>
    public bool Free(TimeSpan quiet) => !Quiet.Running && !Phone.Active && !Host.IsBusy && (!Attached || parts.Now().UtcTicks - Interlocked.Read(ref used) >= quiet.Ticks);

    private void Use() => Interlocked.Exchange(ref used, parts.Now().UtcTicks);

    public void Start() => server.Start();

    private Dispatcher Connect(HostSignal signal)
    {
        var dispatcher = new Dispatcher(Table);
        if (signal.PhoneSeat is { } seat)
        {
            new PhoneSeat(parts, dispatcher, Phone, links, Host, seat, signal).Register(Table);
            return dispatcher;
        }
        var begun = false;
        // 자리를 얻은 연결의 첫 명령에서 한다: 바쁘다고 거절될 연결도 여기까지는 온다
        void Begin()
        {
            if (begun) return;
            begun = true;
            Use();
            // 새 연결은 앞 연결이 보내다 만 조각에 이어 붙지 않는다
            parts.Store.DropParts();
        }
        // 사람에게 비킬 때 하던 불러오기를 바로 닫아 자리를 빨리 비운다(AC-18118.4)
        signal.QuietStop?.Register(() => pull?.Close());
        new DoorCommands(parts, dispatcher, Quiet.Link(signal.QuietStop != null), () => signal.ConnectionLost, () => pull, p => pull = p, Begin, Use, new PhoneCard(Host, Phone)).Register(Table);
        return dispatcher;
    }

    /// <summary>
    /// [병원 연결 지우기](AC-18102.4 · 18118.7): 도는 불러오기를 닫고 짝 · 이 PC 자료 · 올리기 열쇠를 지운다. 폰이 시킨 것도 멈추고 늘 연결을 끄고
    /// 폰 짝을 모두 지운다(spec phone-erp-uis AC-20001.5). 못 지운 파일이 있으면 거짓
    /// </summary>
    public bool Forget()
    {
        server.DropQuiet();
        pull?.Close();
        Phone.Forget();
        Host.Do("close", null);
        // 늘 연결이 꺼져 있었으면 위에서 지우지 않는다
        var unpaired = Did(links.RemoveAll);
        var ok = parts.Store.Clear() && unpaired;
        // 짝을 지우는 사이에 폰이 새로 시킨 것도
        Phone.Forget();
        parts.PairChanged();
        return ok;
    }

    public void Dispose()
    {
        // 화면 없는 쪽이 곱게 닫혀야 로그인이 남는다. 창구가 열려 있는 동안 닫으라고 알린다
        Host.Stop();
        Quiet.Dispose();
        Phone.Dispose();
        server.Dispose();
        pull?.Close();
    }
}
