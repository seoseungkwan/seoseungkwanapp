using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Sockets;
using System.Threading;
using Precheck.Core.Phone;
using Precheck.Core.Protocol;

namespace Precheck.Windows.PhoneHost;

/// <summary>늘 연결의 오류 번호(기록에는 이 번호만 남긴다).</summary>
public static class PhoneHostErrors
{
    /// <summary>전용 브라우저를 켜지 못했다. 카드에도 보인다(AC-19703.8).</summary>
    public const string Host = "E-PHONE-HOST";

    /// <summary>전용 자리를 지우지 못했다(다른 곳을 가리키는 폴더 · 오래 쓰이는 파일). 기록에만 남긴다.</summary>
    public const string Folder = "E-PHONE-HOST-FOLDER";
}

/// <summary>돌보는 쪽이 쓰는 것들. 실제 부품은 Precheck.Helper/Serve/PhoneHostLoop, 시험은 가짜 시계 · 가짜 브라우저 · 가짜 폴더.</summary>
public sealed class PhoneHostAgentParts
{
    /// <summary>벽시계(새벽 새로 켜기에만).</summary>
    public Func<DateTime> Now { get; set; } = null!;

    /// <summary>도우미가 켜진 뒤 지난 시간. PC 시계가 바뀌어도 거꾸로 가지 않는다.</summary>
    public Func<TimeSpan> Elapsed { get; set; } = null!;

    public Action<TimeSpan> Sleep { get; set; } = null!;

    /// <summary>켬 표시 읽기. 지금 못 읽으면 던진다.</summary>
    public Func<PhoneHostState> LoadState { get; set; } = null!;

    /// <summary>켬 표시 적기. 못 적으면 false.</summary>
    public Func<PhoneHostState, bool> SaveState { get; set; } = null!;

    /// <summary>전용 브라우저 켜기(보이는 창인가, 정해진 브라우저). 못 켜면 null.</summary>
    public Func<bool, string?, IPhoneHostBrowser?> Open { get; set; } = null!;

    /// <summary>전용 자리가 있나.</summary>
    public Func<bool> HasFolder { get; set; } = null!;

    public Func<FolderClear> ClearFolder { get; set; } = null!;

    /// <summary>폰 자리가 명령을 처리하는 중인가(DirectServer.PhoneIsWorking).</summary>
    public Func<bool> IsWorking { get; set; } = null!;

    /// <summary>이 PC 도우미의 폰 짝을 모두 지운다. 못 지우면 false.</summary>
    public Func<bool> RemoveLinks { get; set; } = null!;

    /// <summary>이 PC에 등록한 병원의 표(AC-19702.8). 등록이 없거나 못 읽으면 null.</summary>
    public Func<string?> Hospital { get; set; } = null!;

    /// <summary>명령 이름 · 오류 번호 기록. 의사랑 도우미는 기록하지 않는다(spec phone-erp-uis).</summary>
    public Action<string?, string?> Log { get; set; } = (_, _) => { };
}

/// <summary>
/// 폰 · 태블릿을 이어 주는 전용 브라우저를 켜고 · 돌보고 · 끈다(spec phone-always REQ-19701 · REQ-19703, design.md 1절).
/// 켜기: 자리에 로그인이 남아 있나 화면 없이 먼저 보고, 없으면 보이는 창에서 사람이 로그인한다. 로그인이 끝나면 그 창이 닫힌 뒤 화면 없이 다시 켠다.
/// 돌보기: 죽거나 · 2분 소식이 없으면 다시 켜고(잇달아 실패하면 사이를 늘림), 새벽 4시대에 하루 한 번 새로 켠다. 로그인이 풀리면 멈춤으로 두고 창은 사람이 누를 때만 연다.
/// 끄기: 켬 표시와 짝을 지우고, 쪽에 로그아웃 · 닫기를 시키고, 브라우저가 끝난 뒤 자리를 지운다.
/// 같은 자리로 브라우저 둘을 켤 수 없으므로 켜기는 늘 앞의 것(run)이 끝난 뒤다. 모든 상태는 gate 하나로 지킨다. 자리 지우기(오래 걸림)와 기다림만 잠금 밖이다.
/// </summary>
public sealed class PhoneHostAgent : IPhoneHost
{
    /// <summary>돌아보는 사이.</summary>
    public static readonly TimeSpan TickEvery = TimeSpan.FromSeconds(1);

    /// <summary>도우미가 켜지거나 되돌아온 뒤 켜기까지(옛 도우미의 것이 다 끝날 틈).</summary>
    public static readonly TimeSpan StartDelay = TimeSpan.FromSeconds(3);

    /// <summary>로그인 창을 두는 끝(AC-19701.4).</summary>
    public static readonly TimeSpan LoginLimit = TimeSpan.FromMinutes(10);

    /// <summary>자리에 로그인이 남아 있나 보려고 화면 없이 켠 것의 소식을 기다리는 끝(AC-19701.2).</summary>
    public static readonly TimeSpan TrialLimit = TimeSpan.FromSeconds(30);

    /// <summary>소식이 이만큼 없으면 새로 켠다(AC-19703.5).</summary>
    public static readonly TimeSpan SilenceLimit = TimeSpan.FromMinutes(2);

    /// <summary>쪽에 닫으라고 알린 뒤 기다리는 끝(AC-19703.7). 알릴 틈이 없었으면 닫기로 한 때부터다.</summary>
    public static readonly TimeSpan CloseLimit = TimeSpan.FromSeconds(10);

    /// <summary>이만큼 이어서 바쁘면 새 판을 더 미루지 않는다(AC-19703.3). 비트에 넣는 중이면 바꾸는 쪽이 일 잠금으로 따로 막는다.</summary>
    public static readonly TimeSpan BusyLimit = TimeSpan.FromHours(3);

    /// <summary>새 판 바꾸기 · 끝내기 앞에서 닫히기를 기다리는 끝(알림 전 10초 + 알림 뒤 10초 + 틈).</summary>
    private static readonly TimeSpan PauseLimit = TimeSpan.FromSeconds(25);

    private static readonly TimeSpan RaiseLimit = TimeSpan.FromSeconds(30);
    private static readonly TimeSpan QuickEnd = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan GoodRun = TimeSpan.FromMinutes(10);
    private static readonly TimeSpan BusySayLimit = TimeSpan.FromMinutes(2);

    private static readonly TimeSpan HospitalEvery = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan PauseStep = TimeSpan.FromMilliseconds(100);

    /// <summary>잇달아 실패한 수마다 다시 켜기까지. 첫 번은 1분 안이어야 한다.</summary>
    private static readonly TimeSpan[] RestartAfter =
    {
        TimeSpan.FromSeconds(5), TimeSpan.FromMinutes(1), TimeSpan.FromMinutes(2), TimeSpan.FromMinutes(5), TimeSpan.FromMinutes(10),
    };

    private const int NightHour = 4;
    private const int MaxOrders = 20;
    private const int LoadTries = 5;

    private enum Goal
    {
        /// <summary>꺼짐.</summary>
        None,

        /// <summary>로그인할 보이는 창.</summary>
        Window,

        /// <summary>화면 없이 늘.</summary>
        Hidden,
    }

    private readonly PhoneHostAgentParts parts;
    private readonly object gate = new object();

    private bool loaded;
    private int loadFails;
    private Goal goal;

    /// <summary>켠 상태인가(로그인이 한 번 끝나 켬으로 적었거나 적는 중).</summary>
    private bool saved;

    /// <summary>자리에 로그인이 남아 있나 화면 없이 보는 중(아직 켬이 아니다).</summary>
    private bool trial;

    /// <summary>끄는 중에 다시 켜기를 눌렀다: 자리를 지운 뒤 켠다.</summary>
    private bool again;

    /// <summary>전용 자리를 지울 참이다(run이 끝난 뒤).</summary>
    private bool removing;

    private bool clearing;
    private bool needsLogin;
    private bool paused;
    private bool stopped;
    private int failures;
    private TimeSpan openAt;
    private string? kind;
    private string? code;
    private PhoneHostState? unsaved;
    private bool dropLinks;
    private readonly Retry saving = new Retry();
    private readonly Retry dropping = new Retry();
    private readonly Retry wiping = new Retry();
    private TimeSpan? busySince;
    private HostSay? lastSay;
    private TimeSpan lastSaidAt;
    private Run? run;
    private Thread? thread;

    public PhoneHostAgent(PhoneHostAgentParts parts)
    {
        this.parts = parts ?? throw new ArgumentNullException(nameof(parts));
    }

    /// <summary>
    /// 하던 일이 있나(AC-19703.3): 폰 자리가 명령을 처리하는 중 · 로그인 창 · 닫는 중 · 쪽이 넣는 중 · ERP · 연결하는 중이라고 알림. 놀고 있는 이어 주기는 아니다.
    /// 3시간 넘게 이어지면 거짓이다: 쪽이 잘못 알려도 도우미 새 판이 영영 멈추지 않는다.
    /// </summary>
    public bool IsBusy
    {
        get
        {
            lock (gate) return MeasureBusy();
        }
    }

    /// <summary>1초마다 돌아보는 스레드를 켠다. 창구를 연 뒤 한 번.</summary>
    public void Start()
    {
        lock (gate)
        {
            if (thread != null) return;
            thread = new Thread(Loop) { IsBackground = true, Name = "phone-host" };
        }
        thread.Start();
    }

    private void Loop()
    {
        var logged = false;
        while (!IsStopped())
        {
            try
            {
                Tick();
            }
            catch (Exception)
            {
                // 예외 글은 쓰지 않는다. 되풀이되면 한 번만 남긴다
                if (!logged) parts.Log(null, PhoneHostErrors.Host);
                logged = true;
            }
            parts.Sleep(TickEvery);
        }
    }

    private bool IsStopped()
    {
        lock (gate) return stopped;
    }

    /// <summary>한 번 돌아본다. 자리 지우기는 오래 걸릴 수 있어 잠금 밖에서 한다.</summary>
    public void Tick()
    {
        lock (gate)
        {
            Step();
            if (!removing || clearing || run != null || paused || stopped || !wiping.IsDue(parts.Elapsed())) return;
            clearing = true;
        }
        var result = FolderClear.Failed;
        try
        {
            result = parts.ClearFolder();
        }
        finally
        {
            lock (gate)
            {
                clearing = false;
                Cleared(result);
            }
        }
        lock (gate) Step();
    }

    /// <summary>창구에 붙은 이 연결이 지금 전용 브라우저의 것이면 그 표를 준다(AC-19703.1). 아니면 null(사람 자리).</summary>
    public object? SeatOf(TcpClient client)
    {
        lock (gate) return run != null && run.Browser.Owns(client) ? run : null;
    }

    public bool MayPair(object seat)
    {
        lock (gate) return run != null && ReferenceEquals(seat, run) && !run.IsClosing && saved && !run.PairCancelled;
    }

    public bool MustStop(object seat)
    {
        // 자리의 표는 그 브라우저(Run)다: 닫는 중이거나 이미 끝났어도 그 자리에서 시작한 묶음은 멈춘다
        lock (gate) return seat is Run asked && asked.StopAsked;
    }

    public PhoneHostView Do(string what, string? link)
    {
        lock (gate)
        {
            Load(must: what != "state");
            if (!stopped)
            {
                Order(what, link);
                Step();
            }
            return View();
        }
    }

    private void Order(string what, string? link)
    {
        switch (what)
        {
            case "state":
                break;
            case "on":
                TurnOn();
                break;
            case "login":
                Login();
                break;
            case "cancelLogin":
                CancelLogin();
                break;
            case "close":
                TurnOff();
                break;
            case HostOrder.Pair:
            case HostOrder.CancelPair:
            case HostOrder.Unpair:
            case HostOrder.Stop:
                Ask(new HostOrder(what, link));
                break;
            default:
                throw new HelperException(ErrorCodes.BadMessage);
        }
    }

    public PhoneHostReply Say(object seat, bool loggedIn, HostSay say)
    {
        if (say == null) throw new ArgumentNullException(nameof(say));
        lock (gate)
        {
            // 옛 브라우저의 늦은 알림은 아무것도 바꾸지 않는다
            if (run == null || !ReferenceEquals(seat, run)) return new PhoneHostReply(false, new[] { new HostOrder(HostOrder.Close) });
            var now = parts.Elapsed();
            var from = run;
            from.HeardAt = now;
            from.Spoke = true;
            if (!from.IsClosing)
            {
                from.Say = say;
                from.SaidAt = now;
                Heard(from, loggedIn, say, now);
                Chores(now);
            }
            return new PhoneHostReply(from.Window, from.TakeOrders(now));
        }
    }

    /// <summary>
    /// 새 판으로 바꾸기 앞(AC-19703.5): 쪽에 알려 닫고 끝날 때까지 기다린다. 새 도우미가 같은 자리로 켜므로 먼저 끝나 있어야 한다.
    /// 하던 일이 있거나 안 닫히면 false(바꾸지 않는다). true면 Resume까지 켜지 않는다.
    /// </summary>
    public bool TryPause()
    {
        lock (gate)
        {
            if (MeasureBusy()) return false;
            paused = true;
            Close(HostOrder.Close);
        }
        if (WaitForEnd()) return true;
        lock (gate) paused = false;
        return false;
    }

    /// <summary>바꾸지 않았거나 되돌린 뒤 다시 켠다.</summary>
    public void Resume()
    {
        lock (gate)
        {
            paused = false;
            var earliest = parts.Elapsed() + StartDelay;
            if (openAt < earliest) openAt = earliest;
        }
    }

    /// <summary>도우미가 끝난다: 닫고 다시는 켜지 않는다. 켬 표시는 그대로라 다음 도우미가 다시 켠다.</summary>
    public void Stop()
    {
        lock (gate)
        {
            stopped = true;
            Close(HostOrder.Close);
        }
        WaitForEnd();
        lock (gate)
        {
            run?.Browser.Dispose();
            run = null;
        }
    }

    private bool WaitForEnd()
    {
        var limit = parts.Elapsed() + PauseLimit;
        for (; ; )
        {
            lock (gate)
            {
                Step();
                if (run == null && !clearing) return true;
                if (parts.Elapsed() >= limit) return false;
            }
            parts.Sleep(PauseStep);
        }
    }

    // ── 카드가 시키는 것 ─────────────────────────────────────

    private void TurnOn()
    {
        if (saved || goal != Goal.None || again) return;
        code = null;
        if (removing || run != null) again = true;
        else Begin(look: parts.HasFolder());
    }

    /// <param name="look">자리에 로그인이 남아 있을 수 있다: 창 없이 먼저 본다.</param>
    private void Begin(bool look)
    {
        again = false;
        failures = 0;
        needsLogin = false;
        openAt = parts.Elapsed();
        goal = look ? Goal.Hidden : Goal.Window;
        trial = look;
    }

    private void Login()
    {
        // 이미 이어져 있으면 하던 것을 끊지 않는다(카드에서 늦게 누른 것)
        if (!saved || goal == Goal.Window || IsUp()) return;
        code = null;
        goal = Goal.Window;
        openAt = parts.Elapsed();
        Close(HostOrder.Close);
    }

    private void CancelLogin()
    {
        if (again) again = false;
        else if (goal == Goal.Window || trial) GiveUp();
    }

    /// <summary>로그인하지 않았다(AC-19701.4): 처음이면 꺼지고 자리를 지운다. 켜 둔 것이면 멈춤으로 두고 화면 없는 쪽을 다시 켠다.</summary>
    private void GiveUp()
    {
        Close(HostOrder.Close);
        if (saved)
        {
            goal = Goal.Hidden;
            needsLogin = true;
            openAt = parts.Elapsed();
        }
        else
        {
            GoOff();
        }
    }

    private void TurnOff()
    {
        code = null;
        again = false;
        if (goal == Goal.None) return;
        if (run != null) run.StopAsked = true;
        if (saved)
        {
            saved = false;
            unsaved = PhoneHostState.TurnedOff;
            saving.Reset();
            dropLinks = true;
            dropping.Reset();
        }
        if (run != null && run.IsClosing && !run.CloseTold) run.CloseWith(HostOrder.SignOut, HostOrder.Close);
        else Close(HostOrder.SignOut, HostOrder.Close);
        GoOff();
    }

    /// <summary>꺼진 상태로 두고 전용 자리를 지울 차례에 넣는다. 지우는 것은 브라우저가 끝난 뒤 Tick이 한다.</summary>
    private void GoOff()
    {
        goal = Goal.None;
        trial = false;
        needsLogin = false;
        failures = 0;
        kind = null;
        lastSay = null;
        removing = true;
        wiping.Reset();
    }

    /// <summary>이어 주는 쪽에 시킬 일을 줄에 넣는다. 이어져 있을 때만이고, 못 건넨 같은 일은 한 번만 둔다.</summary>
    private void Ask(HostOrder order)
    {
        if (run == null || !IsUp()) return;
        if (order.Kind == HostOrder.CancelPair)
        {
            run.Orders.RemoveAll(waiting => waiting.Kind == HostOrder.Pair);
            run.PairCancelled = true;
        }
        if (order.Kind == HostOrder.Stop) run.StopAsked = true;
        if (run.Orders.Count < MaxOrders && !run.Orders.Any(waiting => waiting.Kind == order.Kind && waiting.Link == order.Link)) run.Orders.Add(order);
    }

    // ── 이어 주는 쪽이 알린 것 ───────────────────────────────

    private void Heard(Run from, bool loggedIn, HostSay say, TimeSpan now)
    {
        if (from.Window)
        {
            if (!loggedIn) return;
            TurnedOn(from);
            Close(HostOrder.Close);
            return;
        }
        if (trial)
        {
            if (!loggedIn)
            {
                LookEnded(now);
                Close(HostOrder.Close);
                return;
            }
            TurnedOn(from);
        }
        needsLogin = !loggedIn;
        if (loggedIn) code = null;
        lastSay = say;
        lastSaidAt = now;
    }

    /// <summary>로그인이 있다: 켬으로 적는다.</summary>
    private void TurnedOn(Run from)
    {
        saved = true;
        trial = false;
        needsLogin = false;
        failures = 0;
        code = null;
        goal = Goal.Hidden;
        openAt = parts.Elapsed();
        unsaved = PhoneHostState.TurnedOn(from.Browser.Kind);
        saving.Reset();
        // 이제부터 짓는 짝은 새것이다: 못 지운 옛 짝 지우기를 뒤늦게 하지 않는다
        dropLinks = false;
    }

    /// <summary>자리에 로그인이 없다(모른다): 다음은 보이는 창이다.</summary>
    private void LookEnded(TimeSpan now)
    {
        trial = false;
        goal = Goal.Window;
        openAt = now;
    }

    // ── 돌아보기 ─────────────────────────────────────────────

    private void Load(bool must)
    {
        if (loaded) return;
        PhoneHostState state;
        try
        {
            state = parts.LoadState();
        }
        catch (Exception)
        {
            if (!must && ++loadFails < LoadTries) return;
            state = PhoneHostState.Unreadable;
        }
        loaded = true;
        if (state.Saved == PhoneHostSaved.On)
        {
            saved = true;
            kind = state.Browser;
            goal = Goal.Hidden;
            openAt = parts.Elapsed() + StartDelay;
        }
        else if (state.Saved != PhoneHostSaved.Broken && parts.HasFolder())
        {
            // 켜다 만 자리나 끄다 만 자리. 켬 표시가 깨졌으면 켜 둔 것일 수 있어 지우지 않는다
            removing = true;
        }
    }

    private void Step()
    {
        Load(must: false);
        if (!loaded) return;
        Chores(parts.Elapsed());
        // 끝난 것 치우기 → 다음 것 켜기 → 못 켰을 때 다음 길. 한 번에 이어 가되 돌기만 하지는 않는다
        for (var i = 0; i < 4 && Advance(parts.Elapsed()); i++)
        {
        }
        MeasureBusy();
    }

    /// <summary>한 걸음. 이어서 할 것이 있을 수 있으면 true.</summary>
    private bool Advance(TimeSpan now)
    {
        if (run is Run sitting)
        {
            if (sitting.Browser.HasEnded)
            {
                Ended(sitting, now);
                return true;
            }
            if (sitting.IsClosing) return Closing(sitting, now);
            Watch(sitting, now);
            return false;
        }
        if (paused || stopped || removing || clearing) return false;
        if (again)
        {
            Begin(look: false);
            return true;
        }
        if (goal == Goal.None || now < openAt) return false;
        Open(now);
        return true;
    }

    private void Open(TimeSpan now)
    {
        var window = goal == Goal.Window;
        IPhoneHostBrowser? browser = null;
        try
        {
            browser = parts.Open(window, kind);
        }
        catch (Exception e) when (!(e is OutOfMemoryException))
        {
            // 못 켠 것과 같다. 예외 글은 쓰지 않는다
        }
        if (browser != null)
        {
            kind = browser.Kind;
            run = new Run(browser, window, now, parts.Now());
        }
        else if (trial)
        {
            LookEnded(now);
        }
        else
        {
            CannotOpen(now);
        }
    }

    private void CannotOpen(TimeSpan now)
    {
        code = PhoneHostErrors.Host;
        parts.Log(null, PhoneHostErrors.Host);
        if (saved)
        {
            goal = Goal.Hidden;
            Failed(now);
        }
        else
        {
            GoOff();
        }
    }

    private void Failed(TimeSpan now)
    {
        failures++;
        openAt = now + RestartAfter[Math.Min(failures, RestartAfter.Length) - 1];
    }

    private void Ended(Run ended, TimeSpan now)
    {
        run = null;
        ended.Browser.Dispose();
        // 우리가 닫은 것이면 다음 할 일은 이미 정해 두었다
        if (ended.IsClosing) return;
        if (ended.Window)
        {
            if (!ended.Spoke && now - ended.StartedAt < QuickEnd) CannotOpen(now);
            else GiveUp();
        }
        else if (trial)
        {
            LookEnded(now);
        }
        else
        {
            Failed(now);
        }
    }

    /// <summary>닫기(AC-19703.7): 쪽이 스스로 → 창에 부탁 → 10초 뒤 끔.</summary>
    private bool Closing(Run closing, TimeSpan now)
    {
        if (closing.KilledAt is TimeSpan killed)
        {
            if (now - killed < CloseLimit) return false;
            // 껐는데도 끝났다고 하지 않는다: 묶음을 놓아 윈도가 끝내게 하고 넘어간다
            closing.Browser.Dispose();
            run = null;
            return true;
        }
        if (!closing.Asked && now >= closing.AskAt)
        {
            closing.Asked = true;
            closing.Browser.AskToClose();
        }
        if (now >= closing.KillAt)
        {
            closing.KilledAt = now;
            closing.Browser.Kill();
        }
        return closing.Browser.HasEnded;
    }

    private void Watch(Run watched, TimeSpan now)
    {
        if (watched.Window)
        {
            if (!watched.Raised && now - watched.StartedAt < RaiseLimit) watched.Raised = watched.Browser.TryRaise();
            if (now - watched.StartedAt >= LoginLimit) GiveUp();
            return;
        }
        if (parts.IsWorking()) watched.HeardAt = now;
        if (!trial && HospitalChanged(watched, now))
        {
            // 넣는 중이어도 기다리지 않는다: 새 병원의 자료가 앞 병원 때 이은 폰으로 가지 않게. 다시 켜면 병원 확인부터 한다
            openAt = now;
            watched.StopAsked = true;
            Close(HostOrder.Close);
        }
        else if (trial)
        {
            if (watched.Spoke || now - watched.StartedAt < TrialLimit) return;
            LookEnded(now);
            Close(HostOrder.Close);
        }
        else if (now - watched.HeardAt >= SilenceLimit)
        {
            Failed(now);
            Close(HostOrder.Close);
        }
        else if (IsNightTurn(watched) && !HasWork(now))
        {
            openAt = now;
            Close(HostOrder.Close);
        }
        else if (watched.Spoke && now - watched.StartedAt >= GoodRun)
        {
            failures = 0;
        }
    }

    /// <summary>켠 뒤로 이 PC에 등록한 병원이 바뀌었나(5초마다 본다). 못 읽은 것은 바뀐 것이 아니다.</summary>
    private bool HospitalChanged(Run watched, TimeSpan now)
    {
        if (now < watched.LookAt) return false;
        watched.LookAt = now + HospitalEvery;
        var hospital = parts.Hospital();
        if (hospital == null) return false;
        watched.Hospital ??= hospital;
        return watched.Hospital != hospital;
    }

    /// <summary>새벽 4시대이고 오늘 4시 전에 켠 것인가(AC-19703.6). 새로 켜면 4시 뒤에 켠 것이라 하루 한 번이다.</summary>
    private bool IsNightTurn(Run watched)
    {
        var clock = parts.Now();
        return clock.Hour == NightHour && watched.Started < clock.Date.AddHours(NightHour);
    }

    /// <summary>켬 표시 적기 · 짝 지우기. 안 되면 될 때까지 다시 한다.</summary>
    private void Chores(TimeSpan now)
    {
        if (unsaved is PhoneHostState state && saving.IsDue(now))
        {
            if (parts.SaveState(state)) unsaved = null;
            else saving.Failed(now);
        }
        if (dropLinks && dropping.IsDue(now))
        {
            if (parts.RemoveLinks()) dropLinks = false;
            else dropping.Failed(now);
        }
    }

    private void Cleared(FolderClear result)
    {
        if (result == FolderClear.Failed)
        {
            wiping.Failed(parts.Elapsed());
            if (!wiping.IsSlow) return;
            if (!wiping.Told) parts.Log(null, PhoneHostErrors.Folder);
            wiping.Told = true;
            // 다시 켜기를 기다리게만 하지 않는다: 남은 자리 위에 새 창을 연다
            if (again) removing = false;
            return;
        }
        removing = false;
        if (result == FolderClear.Refused) parts.Log(null, PhoneHostErrors.Folder);
    }

    private void Close(params string[] orders)
    {
        if (run == null || run.IsClosing) return;
        run.ClosingAt = parts.Elapsed();
        run.CloseWith(orders);
    }

    // ── 지금 상태 ────────────────────────────────────────────

    private bool IsUp() => goal == Goal.Hidden && saved && !needsLogin && run != null && !run.IsClosing && run.Spoke;

    private PhoneHostView View()
    {
        var on = goal != Goal.None || again;
        var age = on && lastSay != null ? (int?)(parts.Elapsed() - lastSaidAt).TotalSeconds : null;
        return new PhoneHostView(on, Phase(on), on ? lastSay : null, age, code);
    }

    private string Phase(bool on)
    {
        if (!on) return PhoneHostPhase.Off;
        if (goal == Goal.Window) return PhoneHostPhase.Login;
        if (needsLogin) return PhoneHostPhase.Lost;
        if (IsUp()) return PhoneHostPhase.Up;
        return failures >= 2 ? PhoneHostPhase.Lost : PhoneHostPhase.Starting;
    }

    /// <summary>켬 표시 적기 · 짝 지우기가 남은 것도 일이다: 끈 것을 못 적은 채 새 도우미로 바뀌면 되살아난다.</summary>
    private bool HasWork(TimeSpan now) =>
        parts.IsWorking() || unsaved != null || dropLinks || (run != null && (run.Window || run.IsClosing || (run.Say != null && run.Say.IsBusy && now - run.SaidAt < BusySayLimit)));

    /// <summary>바쁜가를 보고 언제부터 이어졌나를 잰다. 매 걸음마다 불러 잠깐 노는 때를 놓치지 않는다.</summary>
    private bool MeasureBusy()
    {
        var now = parts.Elapsed();
        if (!HasWork(now))
        {
            busySince = null;
            return false;
        }
        busySince ??= now;
        return now - busySince.Value < BusyLimit;
    }

    /// <summary>켜진 브라우저 하나. 이것 자체가 폰 자리의 표다.</summary>
    private sealed class Run
    {
        private static readonly TimeSpan AskAfterTold = TimeSpan.FromSeconds(2);
        private static readonly TimeSpan AskUntold = TimeSpan.FromSeconds(3);
        private static readonly TimeSpan AskAfterSignOut = TimeSpan.FromSeconds(8);

        private TimeSpan? toldAt;
        private bool signsOut;

        public Run(IPhoneHostBrowser browser, bool window, TimeSpan startedAt, DateTime started)
        {
            Browser = browser;
            Window = window;
            StartedAt = startedAt;
            Started = started;
            HeardAt = startedAt;
        }

        public IPhoneHostBrowser Browser { get; }
        public bool Window { get; }
        public TimeSpan StartedAt { get; }

        /// <summary>켠 벽시계(새벽 새로 켜기에만).</summary>
        public DateTime Started { get; }

        /// <summary>마지막 소식(알림 또는 명령을 처리하는 중).</summary>
        public TimeSpan HeardAt { get; set; }

        public bool Spoke { get; set; }
        public HostSay? Say { get; set; }
        public TimeSpan SaidAt { get; set; }
        public bool Raised { get; set; }

        /// <summary>카드가 연결하기를 [취소]했고 아직 쪽에 못 건넸다.</summary>
        public bool PairCancelled { get; set; }

        /// <summary>도는 묶음을 멈춰야 한다: 카드의 [멈추기]를 쪽이 아직 못 받았거나, 사람이 껐거나, 등록한 병원이 바뀌었다.</summary>
        public bool StopAsked { get; set; }

        public List<HostOrder> Orders { get; } = new List<HostOrder>();

        /// <summary>처음 본 병원의 표와 다음에 볼 때.</summary>
        public string? Hospital { get; set; }
        public TimeSpan LookAt { get; set; }

        public TimeSpan? ClosingAt { get; set; }
        public bool IsClosing => ClosingAt != null;
        public bool CloseTold => toldAt != null;
        public bool Asked { get; set; }
        public TimeSpan? KilledAt { get; set; }

        private TimeSpan ClosingFrom => toldAt ?? ClosingAt!.Value;

        /// <summary>창에 닫기를 부탁할 때. 로그아웃을 시켰으면 서버에 닿을 틈을 준다.</summary>
        public TimeSpan AskAt => ClosingFrom + (signsOut ? AskAfterSignOut : toldAt != null ? AskAfterTold : AskUntold);

        public TimeSpan KillAt => ClosingFrom + CloseLimit;

        /// <summary>닫을 때는 이것만 시킨다(못 건넨 다른 일은 버린다).</summary>
        public void CloseWith(params string[] kinds)
        {
            Orders.Clear();
            Orders.AddRange(kinds.Select(one => new HostOrder(one)));
            signsOut = kinds.Contains(HostOrder.SignOut);
        }

        /// <summary>시킬 일을 건넨다(한 번만).</summary>
        public IReadOnlyList<HostOrder> TakeOrders(TimeSpan now)
        {
            if (Orders.Count == 0) return Array.Empty<HostOrder>();
            var taken = Orders.ToArray();
            Orders.Clear();
            PairCancelled = false;
            if (taken.Any(order => order.Kind == HostOrder.Stop)) StopAsked = false;
            if (IsClosing) toldAt = now;
            return taken;
        }
    }

    /// <summary>실패하면 다시 하는 일의 때: 10번까지는 1초마다, 그 뒤는 1분마다.</summary>
    private sealed class Retry
    {
        private const int QuickTries = 10;

        private int fails;
        private TimeSpan at;

        public bool IsSlow => fails >= QuickTries;

        /// <summary>오래 안 되는 것을 기록했나.</summary>
        public bool Told { get; set; }

        public bool IsDue(TimeSpan now) => fails == 0 || now >= at;

        public void Failed(TimeSpan now)
        {
            fails++;
            at = now + (IsSlow ? TimeSpan.FromMinutes(1) : TickEvery);
        }

        public void Reset()
        {
            fails = 0;
            Told = false;
        }
    }
}
