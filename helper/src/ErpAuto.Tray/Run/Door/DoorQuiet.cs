using System;
using System.Net.Sockets;
using System.Threading;
using ErpAuto.Core.Contracts;
using ErpAuto.Core.Schedule;
using Precheck.Core.Protocol;
using Precheck.Core.Quiet;
using Precheck.Windows.Quiet;
using Precheck.Windows.Serve;

namespace ErpAuto.Tray.Run.Door;

/// <summary>
/// 웹앱을 안 열어도 올라가기(spec uis-helper REQ-18118, design.md 8-1절). 차례 · 지켜보기 · 끄기는 비트 도우미의 <see cref="QuietAgent"/>(ADR-100) 그대로고,
/// 때(<see cref="QuietTimes"/> + ERP 회차가 끝났나)와 '붙은 웹앱에 맡기기'만 의사랑 것이다. 버튼으로 한 번 끝낸 PC에서만 한다.
/// 기록은 남기지 않는다
/// </summary>
public sealed class DoorQuiet : IDisposable
{
    /// <summary>연 쪽이 열쇠를 받아 가거나, 붙은 웹앱이 불러오기를 시작하는 한도</summary>
    private static readonly TimeSpan StartLimit = TimeSpan.FromMinutes(3);

    /// <summary>한 번의 한도. 첫날 · 밀린 달은 처방 환자 줄이 오래 걸린다(일꾼 예약 작업도 2시간이면 윈도가 끈다)</summary>
    private static readonly TimeSpan RunLimit = TimeSpan.FromHours(2);

    /// <summary>못 했다고 알린 쪽이 스스로 닫히기를 기다리는 한도</summary>
    private static readonly TimeSpan LeaveWait = TimeSpan.FromSeconds(8);

    private readonly DoorParts parts;
    private readonly DirectServer server;
    private readonly QuietGate gate = new();
    private readonly QuietAgent agent;
    private volatile Turn? turn;

    internal DoorQuiet(DoorParts parts, DirectServer server)
    {
        this.parts = parts;
        this.server = server;
        var states = new QuietStateStore(parts.Store.Folder, parts.QuietLock);
        agent = new QuietAgent(new QuietAgentParts
        {
            Now = () => Ymd.ToKst(parts.Now()).DateTime,
            Elapsed = parts.Elapsed,
            Due = (now, _, state) => Due(now, state),
            ReadLimit = StartLimit,
            RunLimit = RunLimit,
            LoadState = states.Load,
            SaveState = state => TrySave(states, state),
            IsWorking = () => parts.Engine.Busy || !IsIdle,
            IsReady = () => server.HasActiveSession || Keys(ours: false).Has(parts.Store.Clinic),
            Open = _ => Open(),
            Watch = browser => server.QuietPeer = browser == null ? null : browser.Owns,
            Drop = server.DropQuiet,
            Gate = gate,
        });
        server.VisitorCame += () =>
        {
            // 붙은 웹앱이 하는 중이면 비킬 조용한 창이 없다
            if (turn is not { Offered: true }) agent.OnVisitor();
        };
    }

    /// <summary>조용한 일이 도는 중(새 판 바꾸기를 미룬다)</summary>
    public bool Running => gate.IsOpen;

    /// <summary>uis.state의 quiet.due: 붙은 웹앱이 지금 불러오기를 시작할 때</summary>
    internal bool IsDue => turn is { Offered: true, Started: false } && IsIdle;

    /// <summary>PC를 2분 넘게 안 쓰고 잠기지 않았다(ERP 저절로 회차와 같은 규칙)</summary>
    internal bool IsIdle => IdleGate.Decide(parts.Now(), parts.Idle.LastInput, parts.Idle.Locked) == IdleDecision.Start;

    /// <summary>1분 시계를 켠다</summary>
    public void Start() => agent.Start();

    /// <summary>시계 한 번. 열었으면 끝날 때까지 돌아오지 않는다</summary>
    public QuietStep RunOnce() => agent.RunOnce();

    public void Dispose() => agent.Dispose();

    /// <param name="ours">도우미가 연 조용한 브라우저의 연결인가(창구가 가린다)</param>
    internal QuietLink Link(bool ours) => new(this, ours);

    internal UploadKeyStore Keys(bool ours) => new(parts.Store.Folder, parts.QuietLock, gate, ours);

    internal string? Clinic => parts.Store.Clinic;

    internal void Started(PullSession pull)
    {
        gate.TryRead();
        if (turn is not { } now) return;
        now.Pull = pull;
        now.Started = true;
    }

    internal void Ended(bool ok)
    {
        if (ok) gate.MarkDone();
        turn?.Over.Set();
    }

    private DateTime? Due(DateTime now, QuietState state)
    {
        if (parts.Store.QuietDone == null) return null;
        // 앞날의 것으로 적혀 있으면(시계가 뒤로 감) 기다리지 않는다
        if (state.LastAt is DateTime last && last <= now && now - last < QuietPlan.RetryAfter) return null;
        if (Slot() is not { } slot) return null;
        return state.Slot == slot.At && (state.Done || state.Tries >= slot.Tries) ? null : slot.At;
    }

    /// <summary>시간표는 회차 스레드의 것이라 거기서 묻는다. 회차가 도는 중이면 null</summary>
    private (DateTime At, int Tries)? Slot()
    {
        (DateTime At, int Tries)? slot = null;
        using var done = new ManualResetEventSlim(false);
        var asked = parts.Queue.TryStart(engine =>
        {
            try { slot = engine.QuietSlot(); }
            finally { done.Set(); }
        }, parts.StartWait);
        if (asked) done.Wait();
        return slot;
    }

    private IQuietBrowser? Open()
    {
        if (server.HasActiveSession) return turn = new Turn(this, null);
        return parts.OpenQuiet() is { } browser ? turn = new Turn(this, browser) : null;
    }

    private static bool TrySave(QuietStateStore states, QuietState state)
    {
        try
        {
            states.Save(state);
            return true;
        }
        catch (HelperException)
        {
            return false;
        }
    }

    /// <summary>한 번: 우리가 연 브라우저이거나, 이미 붙어 있는 웹앱에 맡긴 것(AC-18118.4)</summary>
    private sealed class Turn : IQuietBrowser
    {
        private readonly DoorQuiet quiet;
        private readonly IQuietBrowser? browser;

        public Turn(DoorQuiet quiet, IQuietBrowser? browser)
        {
            this.quiet = quiet;
            this.browser = browser;
        }

        public bool Offered => browser == null;

        /// <summary>불러오기를 시작했다</summary>
        public volatile bool Started;

        /// <summary>이 한 번이 연 불러오기</summary>
        public volatile PullSession? Pull;

        /// <summary>uis.quiet.done이 왔다</summary>
        public readonly ManualResetEventSlim Over = new(false);

        public bool Owns(TcpClient client) => browser?.Owns(client) ?? false;

        public bool WaitForExit(TimeSpan timeout)
        {
            // 맡긴 것은 끝을 알리거나, 웹앱이 닫히거나, 시작하기 앞에 사람이 돌아오면 끝이다
            if (browser == null) return Over.Wait(timeout) || !quiet.server.HasActiveSession || (!Started && !quiet.IsIdle);
            if (browser.WaitForExit(timeout)) return true;
            // 다 했으면(IsDone) 부르는 쪽이 닫히기를 기다린다. 못 했다고 알린 쪽도 한도까지 두지 않는다
            if (!Over.IsSet || quiet.gate.IsDone) return false;
            browser.WaitForExit(LeaveWait);
            return true;
        }

        public void Dispose()
        {
            quiet.turn = null;
            // 붙은 웹앱에 맡긴 것은 닫을 브라우저가 없다: 한도가 지났거나 끝난 뒤에는 회차 스레드를 놓게 불러오기를 닫는다
            Pull?.Close();
            browser?.Dispose();
        }
    }
}

/// <summary>연결 하나가 보는 조용한 일(명령 uis.key · uis.quiet.done · uis.pull.start)</summary>
internal sealed class QuietLink
{
    private readonly DoorQuiet quiet;
    private readonly UploadKeyStore keys;

    public QuietLink(DoorQuiet quiet, bool ours)
    {
        this.quiet = quiet;
        Ours = ours;
        keys = quiet.Keys(ours);
    }

    /// <summary>도우미가 연 조용한 브라우저의 연결</summary>
    public bool Ours { get; }

    public bool Due => quiet.IsDue;

    public bool Idle => quiet.IsIdle;

    public void Started(PullSession pull) => quiet.Started(pull);

    public void Ended(bool ok) => quiet.Ended(ok);

    /// <summary>맡은 열쇠의 SHA-256(없으면 빈 글자), 또는 새로 맡고 그 SHA-256</summary>
    public string Keep(string ask, string? clinic) => keys.Answer(ask, clinic);

    /// <summary>열쇠 원문. 우리가 연 브라우저가 아니거나, 도는 중이 아니거나, 열쇠가 없으면 빈 글자(AC-18118.7)</summary>
    public string Read()
    {
        try
        {
            var key = keys.Answer(UploadKeyStore.Read, quiet.Clinic);
            return key == UploadKeyStore.None ? "" : key;
        }
        catch (HelperException)
        {
            return "";
        }
    }
}
