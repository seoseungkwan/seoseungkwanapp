using System;
using System.Net;
using System.Net.Sockets;
using System.Threading;
using ErpAuto.Core.Contracts;
using Precheck.Core.Input;
using Precheck.Core.Protocol;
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
    /// <summary>uis.state의 quiet.due: 지금 저절로 불러올 때인가(REQ-18118, TASK-13이 넣는다)</summary>
    public Func<bool> QuietDue { get; set; } = () => false;
    /// <summary>웹앱이 붙어 hello를 함(새 판 알아보기). 바로 돌아와야 한다</summary>
    public Action OnHello { get; set; } = () => { };
    /// <summary>짝을 맺거나 지움(도우미 창을 새로 그림)</summary>
    public Action PairChanged { get; set; } = () => { };
    /// <summary>불러오기 중 이만큼 아무 명령이 없으면 닫는다(AC-18105.3)</summary>
    public TimeSpan Silence { get; set; } = TimeSpan.FromSeconds(60);
    /// <summary>uis.pull.next가 사건을 기다리는 때(AC-18105.2)</summary>
    public TimeSpan NextWait { get; set; } = TimeSpan.FromSeconds(3);
    /// <summary>회차 스레드가 부탁을 집기를 기다리는 때. 넘으면 E-AUTO-BUSY</summary>
    public TimeSpan StartWait { get; set; } = TimeSpan.FromSeconds(5);
}

/// <summary>
/// 의사랑 도우미 창구(spec uis-helper REQ-18101): 비트 도우미의 <see cref="DirectServer"/>(127.0.0.1 · Host · Origin · 같은 윈도 사용자 · 하나만)를
/// 의사랑 명령 표(47614)로 연다. 비트 도우미와 번호 · 잠금 이름 · 자료 자리가 모두 다르다
/// </summary>
public sealed class DoorServer : IDisposable
{
    private readonly DoorParts parts;
    private readonly DirectServer server;
    private readonly CommandTable table = CommandTable.Parse(DoorTable.EmbeddedBytes());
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
        server = new DirectServer(table, Connect, port: port, sameUser: sameUser);
    }

    public int Port => server.Port;

    public IPEndPoint? Endpoint => server.Endpoint;

    /// <summary>웹앱이 붙어 있나(TASK-13은 이때 새 창을 열지 않는다, AC-18118.4)</summary>
    public bool Attached => server.HasActiveSession;

    /// <summary>짝을 맺은 병원이 있나</summary>
    public bool Paired => parts.Store.HasPair;

    /// <summary>
    /// 새 판으로 바꿔도 되나(AC-18116.6): 붙은 웹앱이 없거나, 붙어만 있고 quiet 동안 hello · uis.pair · uis.state 말고 명령이 없었다.
    /// 회차 · 불러오기 중인지는 여기서 보지 않는다(RunQueue가 막음)
    /// </summary>
    public bool Free(TimeSpan quiet) => !Attached || parts.Now().UtcTicks - Interlocked.Read(ref used) >= quiet.Ticks;

    private void Use() => Interlocked.Exchange(ref used, parts.Now().UtcTicks);

    public void Start() => server.Start();

    private Dispatcher Connect(HostSignal signal)
    {
        var dispatcher = new Dispatcher(table);
        Use();
        // 새 연결은 앞 연결이 보내다 만 조각에 이어 붙지 않는다
        parts.Store.DropParts();
        new DoorCommands(parts, dispatcher, () => signal.ConnectionLost, () => pull, p => pull = p, Use).Register(table);
        return dispatcher;
    }

    /// <summary>[병원 연결 지우기](AC-18102.4): 도는 불러오기를 닫고 짝 · 이 PC 자료를 지운다. 못 지운 파일이 있으면 거짓</summary>
    public bool Forget()
    {
        pull?.Close();
        var ok = parts.Store.Clear();
        parts.PairChanged();
        return ok;
    }

    public void Dispose()
    {
        server.Dispose();
        pull?.Close();
    }
}
