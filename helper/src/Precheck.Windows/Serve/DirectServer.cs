using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Threading;
using Precheck.Core.Direct;
using Precheck.Core.Input;
using Precheck.Core.Protocol;

namespace Precheck.Windows.Serve;

/// <summary>
/// 바로 잇기 창구(helper-direct design.md 4.2, AC-10801.1·.4·.5·AC-10803.1). 127.0.0.1의 표 번호(47613)에서만 혼자(ExclusiveAddressUse) 듣는다.
/// 번호를 잡지 못하면 기록 E-DIRECT-PORT를 남기고 1분마다 다시 잡아 본다. 연결마다 스레드 하나:
/// 같은 윈도 사용자 검사(아니면 손잡기 답 없이 닫기) → 손잡기 시간 한도(10초, 손잡기를 지나면 없앰) → 연결마다 새 신호(끊긴 뒤 30분)와
/// 새 처리기 묶음(묻지 않기 같은 연결 상태가 다음 페이지로 넘어가지 않게) → DirectSession. 사람 자리는 하나: 붙은 세션이 있으면 바쁨으로 닫는다.
/// 도우미가 켠 폰 전용 브라우저의 연결만 따로 두 번째 '폰 자리'에 앉는다(spec phone-always REQ-19703): 두 자리는 서로 막지 않고, 폰 자리는 웹 연결로 세지 않는다.
/// 세션 자리는 그 연결의 처리기가 끝날 때 풀린다(끊긴 뒤에도 bit.input이 도는 동안은 바쁨, 확장의 AC-003.9와 같음).
/// 세션이 뜻밖의 예외로 죽으면 crashed를 부른다(부르는 쪽이 창 없는 새 도우미를 켜고 끝난다).
/// 새 판 바꾸기(TASK-9)는 HasActiveSession으로 '웹 연결 없음'을 보고, Stop/Start로 창구를 닫고 다시 연다.
/// </summary>
public sealed class DirectServer : IDisposable
{
    public static readonly TimeSpan DefaultHandshakeTimeout = TimeSpan.FromSeconds(10);
    public static readonly TimeSpan DefaultRetryDelay = TimeSpan.FromMinutes(1);

    /// <summary>웹소켓 닫기 글의 첫 바이트(FIN + 0x8).</summary>
    private const byte CloseFrame = 0x88;

    private static readonly TimeSpan AcceptErrorPause = TimeSpan.FromMilliseconds(200);

    /// <summary>조용한 쪽이 제 앞 연결의 자리가 풀리기를 기다리는 한도(닫자마자 다시 붙는다).</summary>
    private static readonly TimeSpan HandoverWait = TimeSpan.FromSeconds(5);

    private readonly CommandTable table;
    private readonly Func<HostSignal, Dispatcher> newDispatcher;
    private readonly Action<string?, string?>? log;
    private readonly Action? crashed;
    private readonly Func<TcpClient, bool> sameUser;
    private readonly int handshakeTimeoutMs;
    private readonly TimeSpan retryDelay;
    private readonly object gate = new object();
    private TcpListener? listener;
    private Timer? retry;
    private bool wanted;
    private bool disposed;
    private Seat? seat;
    private Seat? phoneSeat;
    private volatile Func<TcpClient, bool>? quietPeer;
    private volatile Func<TcpClient, object?>? phonePeer;

    // 1 = 사람에게 비키기로 했다: 새 브라우저를 알릴 때까지 조용한 쪽의 새 연결을 거절한다
    private int refusesQuiet;

    /// <param name="table">명령 표(손잡기의 Host·Origin, 기본 번호).</param>
    /// <param name="newDispatcher">연결마다 처리기 묶음을 만든다. 인자는 그 연결의 신호(끊긴 뒤 30분)다.</param>
    /// <param name="log">기록: (명령 이름, 오류 번호)만.</param>
    /// <param name="crashed">세션이 뜻밖의 예외로 죽었을 때(세션 스레드에서 부른다).</param>
    /// <param name="port">시험만 다른 번호를 준다. 없으면 표의 directUrl 번호.</param>
    /// <param name="sameUser">같은 윈도 사용자 검사. 없으면 LoopbackPeer.SameUser. 던지면 거절로 본다.</param>
    /// <param name="handshakeTimeout">손잡기 시간 한도(없으면 10초).</param>
    /// <param name="retryDelay">번호를 못 잡았을 때 다시 잡아 보는 간격(없으면 1분).</param>
    public DirectServer(CommandTable table, Func<HostSignal, Dispatcher> newDispatcher, Action<string?, string?>? log = null, Action? crashed = null,
        int? port = null, Func<TcpClient, bool>? sameUser = null, TimeSpan? handshakeTimeout = null, TimeSpan? retryDelay = null)
    {
        this.table = table ?? throw new ArgumentNullException(nameof(table));
        this.newDispatcher = newDispatcher ?? throw new ArgumentNullException(nameof(newDispatcher));
        this.log = log;
        this.crashed = crashed;
        Port = port ?? table.DirectPort;
        if (Port < IPEndPoint.MinPort || Port > IPEndPoint.MaxPort) throw new ArgumentOutOfRangeException(nameof(port));
        this.sameUser = sameUser ?? LoopbackPeer.SameUser;
        var timeout = handshakeTimeout ?? DefaultHandshakeTimeout;
        if (timeout <= TimeSpan.Zero) throw new ArgumentOutOfRangeException(nameof(handshakeTimeout));
        handshakeTimeoutMs = (int)Math.Min(int.MaxValue, Math.Ceiling(timeout.TotalMilliseconds));
        this.retryDelay = retryDelay ?? DefaultRetryDelay;
        if (this.retryDelay <= TimeSpan.Zero) throw new ArgumentOutOfRangeException(nameof(retryDelay));
    }

    /// <summary>듣는 번호.</summary>
    public int Port { get; }

    /// <summary>지금 듣고 있나(번호를 잡았나).</summary>
    public bool IsListening
    {
        get
        {
            lock (gate) return listener != null;
        }
    }

    /// <summary>듣는 끝점(127.0.0.1:번호). 듣지 않으면 null.</summary>
    public IPEndPoint? Endpoint
    {
        get
        {
            lock (gate) return listener == null ? null : (IPEndPoint)listener.LocalEndpoint;
        }
    }

    /// <summary>손잡기를 지나 자리를 잡은 연결이 있나(그 연결의 처리기가 끝날 때까지 참). 새 판 바꾸기의 '웹 연결 없음' 조건. 폰 자리는 세지 않는다(늘 앉아 있어 영영 참이 된다).</summary>
    public bool HasActiveSession => Volatile.Read(ref seat) != null;

    /// <summary>
    /// 조용한 올리기가 켠 브라우저의 연결인가(spec quiet-upload AC-18206.5). 도는 동안만 둔다. 없거나 던지면 사람으로 본다.
    /// 새로 두면 앞에 비키며 건 거절(DropQuiet)이 풀린다. 이렇게 가린 연결의 신호(HostSignal.QuietStop)로 처리기가 조용한 쪽인지 안다.
    /// </summary>
    public Func<TcpClient, bool>? QuietPeer
    {
        get => quietPeer;
        set
        {
            quietPeer = value;
            Interlocked.Exchange(ref refusesQuiet, 0);
        }
    }

    /// <summary>
    /// 폰을 이어 주는 전용 브라우저의 연결인가(spec phone-always AC-19703.1). 그러면 그 브라우저의 표를, 아니면 null을 준다. 없거나 던지면 사람으로 본다.
    /// 표는 그 연결의 신호(HostSignal.PhoneSeat)로 처리기에 넘어간다.
    /// </summary>
    public Func<TcpClient, object?>? PhonePeer
    {
        get => phonePeer;
        set => phonePeer = value;
    }

    /// <summary>폰 자리가 명령을 처리하는 중인가(다음 명령을 기다리는 중이면 거짓). 연결이 끊겨도 하던 명령이 끝날 때까지 참이다.</summary>
    public bool PhoneIsWorking => Volatile.Read(ref phoneSeat) is Seat sitting && !sitting.IsWaiting;

    /// <summary>조용한 쪽도 폰 자리도 아닌 연결이 자리를 청했다(잡았든 바쁨으로 닫혔든). 그 연결의 스레드에서 부른다.</summary>
    public event Action? VisitorCame;

    /// <summary>
    /// 조용한 쪽이 쥔 연결만 끊고, 하던 비트 읽기에 멈춤을 알리고(AC-18206.8), 그 브라우저의 새 연결을 거절한다. 사람이 쥔 연결은 건드리지 않는다.
    /// 자리는 하던 명령이 멈추면 풀린다. 여러 번 불러도 된다.
    /// </summary>
    public void DropQuiet()
    {
        Interlocked.Exchange(ref refusesQuiet, 1);
        var holder = Volatile.Read(ref seat);
        if (holder != null && holder.IsQuiet) holder.Drop();
    }

    /// <summary>듣기 시작. 번호를 못 잡으면 E-DIRECT-PORT를 남기고 retryDelay마다 다시 잡아 본다. 이미 듣고 있으면 그대로.</summary>
    public void Start()
    {
        lock (gate)
        {
            if (disposed) throw new ObjectDisposedException(nameof(DirectServer));
            wanted = true;
            TryBindLocked();
        }
    }

    /// <summary>듣기를 멈춘다(새 연결을 받지 않는다). 붙은 세션은 그대로 끝까지 간다. 다시 Start할 수 있다.</summary>
    public void Stop()
    {
        lock (gate)
        {
            wanted = false;
            StopLocked();
        }
    }

    public void Dispose()
    {
        lock (gate)
        {
            disposed = true;
            wanted = false;
            StopLocked();
        }
    }

    private void StopLocked()
    {
        retry?.Dispose();
        retry = null;
        listener?.Stop();
        listener = null;
    }

    private void TryBindLocked()
    {
        if (listener != null || !wanted) return;
        var candidate = new TcpListener(IPAddress.Loopback, Port) { ExclusiveAddressUse = true };
        try
        {
            candidate.Start();
        }
        catch (SocketException)
        {
            candidate.Stop();
            log?.Invoke(null, ServeErrors.Port);
            ScheduleRetryLocked();
            return;
        }
        listener = candidate;
        new Thread(() => AcceptLoop(candidate)) { IsBackground = true, Name = "precheck-direct-accept" }.Start();
    }

    private void ScheduleRetryLocked()
    {
        if (retry != null) return;
        Timer? timer = null;
        timer = new Timer(_ =>
        {
            lock (gate)
            {
                if (!ReferenceEquals(retry, timer)) return;
                retry = null;
                timer!.Dispose();
                if (!disposed) TryBindLocked();
            }
        }, null, Timeout.Infinite, Timeout.Infinite);
        retry = timer;
        timer.Change(retryDelay, Timeout.InfiniteTimeSpan);
    }

    private bool IsCurrent(TcpListener source)
    {
        lock (gate) return ReferenceEquals(listener, source);
    }

    private void AcceptLoop(TcpListener source)
    {
        while (true)
        {
            TcpClient client;
            try
            {
                client = source.AcceptTcpClient();
            }
            catch (Exception e) when (e is SocketException || e is ObjectDisposedException || e is InvalidOperationException)
            {
                // Stop으로 닫혔으면 끝. 아니면(상대가 곧바로 끊은 연결 등) 잠깐 쉬고 계속 받는다
                if (!IsCurrent(source)) return;
                Thread.Sleep(AcceptErrorPause);
                continue;
            }

            try
            {
                new Thread(() => Serve(client)) { IsBackground = true, Name = "precheck-direct-session" }.Start();
            }
            catch (Exception)
            {
                client.Close();
            }
        }
    }

    private void Serve(TcpClient client)
    {
        Seat? mine = null;
        try
        {
            using (client)
            {
                if (!SameUser(client))
                {
                    log?.Invoke(null, ServeErrors.OtherUser);
                    return;
                }

                client.NoDelay = true;
                var network = client.GetStream();
                network.ReadTimeout = handshakeTimeoutMs;
                var phone = PhoneOf(client);
                var asked = new Seat(client, phone == null && IsQuiet(client), phone);
                var signal = HostSignal.KeepAfterLoss(HostSignal.InputKeep);
                signal.QuietStop = asked.Stop;
                signal.PhoneSeat = phone;
                signal.PeerGone = () => HasLeft(client.Client);
                var dispatcher = newDispatcher(signal);
                var stream = new LossWatchStream(network, signal.MarkConnectionLost, waiting => asked.IsWaiting = waiting);

                var end = DirectSession.Run(stream, table, dispatcher, log, () =>
                {
                    // 손잡기를 지났다: 쉬는 연결을 닫지 않는다(크롬은 핑을 보내지 않는다)
                    network.ReadTimeout = Timeout.Infinite;
                    if (asked.Phone != null ? ClaimPhone(asked) : Claim(asked)) mine = asked;
                    if (!asked.IsQuiet && asked.Phone == null) VisitorCame?.Invoke();
                    return mine == null;
                });
                if (end == SessionEnd.Crashed) crashed?.Invoke();
            }
        }
        catch (Exception)
        {
            // 연결 하나의 실패로 창구가 죽지 않는다. 예외 글은 쓰지 않는다
            log?.Invoke(null, ErrorCodes.Disconnected);
        }
        finally
        {
            if (mine != null)
            {
                if (mine.Phone != null) Volatile.Write(ref phoneSeat, null); else Volatile.Write(ref seat, null);
            }
        }
    }

    /// <summary>
    /// 자리를 잡는다. 못 잡으면 false(바쁨). 조용한 쪽은 비키기로 했으면 잡지 못하고, 앞 자리가 제 것이면 풀리기를 잠깐 기다린다
    /// (한 연결을 닫자마자 다음 연결을 여는데, 웹의 다시 붙기를 껐다).
    /// </summary>
    private bool Claim(Seat asked)
    {
        var waited = Stopwatch.StartNew();
        while (true)
        {
            if (asked.IsQuiet && Volatile.Read(ref refusesQuiet) != 0) return false;
            var holder = Interlocked.CompareExchange(ref seat, asked, null);
            if (holder == null)
            {
                if (!asked.IsQuiet || Volatile.Read(ref refusesQuiet) == 0) return true;
                // 잡는 사이에 비키기로 했다
                Volatile.Write(ref seat, null);
                return false;
            }
            if (!asked.IsQuiet || !holder.IsQuiet || waited.Elapsed >= HandoverWait) return false;
            Thread.Sleep(50);
        }
    }

    /// <summary>폰 자리를 잡는다. 이어 주는 쪽이 다시 열리면 앞 연결이 풀리기를 잠깐 기다린다(조용한 쪽과 같다). 앞 연결의 명령이 아직 돌고 있으면 false(바쁨).</summary>
    private bool ClaimPhone(Seat asked)
    {
        var waited = Stopwatch.StartNew();
        while (Interlocked.CompareExchange(ref phoneSeat, asked, null) != null)
        {
            if (waited.Elapsed >= HandoverWait) return false;
            Thread.Sleep(50);
        }
        return true;
    }

    /// <summary>
    /// 상대가 닫았나를 읽지 않고 본다: 끊겼거나(FIN · RST), 기다리는 첫 글이 닫겠다는 웹소켓 글(0x88)이다. 다음 명령이 와 있는 것은 닫힘이 아니고,
    /// 그때는 그 뒤의 끊김이 엿보기로 보이지 않아 윈도의 연결 상태로 본다(넣는 동안에도 카드 · 이어 주는 쪽이 2 · 3초마다 묻는다).
    /// 세션 스레드가 명령을 처리하는 동안만 부른다(그때는 아무도 읽지 않는다).
    /// </summary>
    private static bool HasLeft(Socket socket)
    {
        try
        {
            if (!socket.Poll(0, SelectMode.SelectRead)) return false;
            var first = new byte[1];
            return socket.Receive(first, 0, 1, SocketFlags.Peek) == 0 || first[0] == CloseFrame || !IsEstablished(socket);
        }
        catch (Exception e) when (e is SocketException || e is ObjectDisposedException)
        {
            return true;
        }
    }

    /// <summary>윈도의 연결 표에서 두 끝이 다 열려 있나. 표를 못 읽으면 열려 있는 것으로 본다(멀쩡한 넣기를 멈추지 않는다).</summary>
    private static bool IsEstablished(Socket socket)
    {
        try
        {
            var row = IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpConnections()
                .FirstOrDefault(one => one.LocalEndPoint.Equals(socket.LocalEndPoint) && one.RemoteEndPoint.Equals(socket.RemoteEndPoint));
            return row != null && row.State == TcpState.Established;
        }
        catch (NetworkInformationException)
        {
            return true;
        }
    }

    private object? PhoneOf(TcpClient client)
    {
        try
        {
            return phonePeer?.Invoke(client);
        }
        catch (Exception)
        {
            return null;
        }
    }

    private bool IsQuiet(TcpClient client)
    {
        try
        {
            return quietPeer?.Invoke(client) ?? false;
        }
        catch (Exception)
        {
            return false;
        }
    }

    private bool SameUser(TcpClient client)
    {
        try
        {
            return sameUser(client);
        }
        catch (Exception)
        {
            return false;
        }
    }

    /// <summary>세션 자리 하나: 누구의 연결인가와, 조용한 쪽이면 그 연결의 멈춤 신호, 폰 자리면 그 브라우저의 표.</summary>
    private sealed class Seat
    {
        private readonly TcpClient client;
        private readonly CancellationTokenSource? stop;
        private volatile bool waiting;

        public Seat(TcpClient client, bool quiet, object? phone)
        {
            this.client = client;
            stop = quiet ? new CancellationTokenSource() : null;
            Phone = phone;
        }

        /// <summary>폰 자리를 청하는 연결이면 그 브라우저의 표.</summary>
        public object? Phone { get; }

        /// <summary>다음 명령을 읽느라 기다리는 중인가.</summary>
        public bool IsWaiting
        {
            get => waiting;
            set => waiting = value;
        }

        public bool IsQuiet => stop != null;

        /// <summary>사람 연결이면 null.</summary>
        public CancellationToken? Stop => stop?.Token;

        /// <summary>먼저 연결을 끊는다: 멈춘 명령의 실패 답이 아니라 끊김으로 알게.</summary>
        public void Drop()
        {
            client.Close();
            try
            {
                stop?.Cancel();
            }
            catch (AggregateException)
            {
                // 멈추는 쪽의 실패로 부른 쪽(사람 연결의 스레드)이 죽지 않는다
            }
        }
    }

    /// <summary>
    /// 연결 흐름을 감싸 끊김을 신호에 남긴다(AC-10803.1): 쓰기가 실패하거나 읽기가 끝나면 MarkConnectionLost.
    /// 세션은 명령을 처리하는 동안 읽지 않으므로, bit.input 중의 끊김은 다음 진행 답을 쓰다 실패할 때 알게 된다.
    /// </summary>
    private sealed class LossWatchStream : Stream
    {
        private readonly Stream inner;
        private readonly Action lost;
        private readonly Action<bool> waiting;

        public LossWatchStream(Stream inner, Action lost, Action<bool> waiting)
        {
            this.inner = inner;
            this.lost = lost;
            this.waiting = waiting;
        }

        public override int Read(byte[] buffer, int offset, int count)
        {
            waiting(true);
            try
            {
                var read = inner.Read(buffer, offset, count);
                if (read <= 0 && count > 0) lost();
                return read;
            }
            catch (Exception e) when (e is IOException || e is ObjectDisposedException)
            {
                lost();
                throw;
            }
            finally
            {
                waiting(false);
            }
        }

        public override void Write(byte[] buffer, int offset, int count)
        {
            try
            {
                inner.Write(buffer, offset, count);
            }
            catch (Exception e) when (e is IOException || e is ObjectDisposedException)
            {
                lost();
                throw;
            }
        }

        public override void Flush()
        {
            try
            {
                inner.Flush();
            }
            catch (Exception e) when (e is IOException || e is ObjectDisposedException)
            {
                lost();
                throw;
            }
        }

        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => true;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
    }
}
