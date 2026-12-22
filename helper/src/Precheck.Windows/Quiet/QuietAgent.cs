using System;
using System.Threading;
using Precheck.Core.Quiet;

namespace Precheck.Windows.Quiet;

/// <summary>조용한 올리기가 기록에 남기는 번호. 웹에는 가지 않는다.</summary>
public static class QuietErrors
{
    /// <summary>브라우저를 켜지 못했거나, 켠 쪽이 2분 안에 열쇠를 받아 가지 않았다(인터넷 · 회사 정책 · 옛 크롬).</summary>
    public const string Start = "E-QUIET-START";

    /// <summary>열쇠는 받아 갔는데 끝까지 했다고 알리지 않고 닫혔다(인터넷 · 서버 · 비트 읽기 실패, 다른 PC가 올리는 중).</summary>
    public const string End = "E-QUIET-END";

    /// <summary>25분이 넘어 껐다.</summary>
    public const string Time = "E-QUIET-TIME";

    /// <summary>연 것을 적지 못해 열지 않았다.</summary>
    public const string State = "E-QUIET-STATE";

    /// <summary>뜻밖의 예외(버그). 예외 글은 쓰지 않는다.</summary>
    public const string Failed = "E-QUIET-FAILED";
}

/// <summary>시계 한 번의 끝.</summary>
public enum QuietStep
{
    /// <summary>앞 일이 아직 돌고 있다.</summary>
    Running,

    /// <summary>열 때가 아니다.</summary>
    NotDue,

    /// <summary>때는 됐지만 PC가 쓰이는 중이거나 아직 병원 등록이 없다. 다음 시계에 다시 본다.</summary>
    Busy,

    /// <summary>쪽이 끝까지 했다고 알렸다.</summary>
    Finished,

    /// <summary>사람 · 다른 도우미에게 비켰다. 10분 뒤 다시.</summary>
    Yielded,

    /// <summary>켜지 못했거나 끝을 알리지 않고 닫혔거나 한도를 넘겨 껐다. 10분 뒤 다시(한 때에 3번까지).</summary>
    Failed,
}

/// <summary>조용한 올리기가 쓰는 부품. 도우미(QuietLoop)는 진짜를, 시험은 가짜를 넣는다.</summary>
public sealed class QuietAgentParts
{
    /// <summary>그 PC의 지금 시각.</summary>
    public Func<DateTime> Now { get; set; } = () => DateTime.Now;

    /// <summary>도우미가 켜진 뒤 지난 시간(시계를 고쳐도 흔들리지 않는 것).</summary>
    public Func<TimeSpan> Elapsed { get; set; } = () => TimeSpan.Zero;

    public Func<QuietState> LoadState { get; set; } = () => new QuietState(0);

    /// <summary>못 쓰면 false.</summary>
    public Func<QuietState, bool> SaveState { get; set; } = _ => false;

    /// <summary>웹이 창구에 붙어 있나.</summary>
    public Func<bool> HasActiveSession { get; set; } = () => false;

    public Func<bool> IsErpOpen { get; set; } = () => false;

    /// <summary>확장이 켠 도우미 등 다른 도우미가 떠 있나.</summary>
    public Func<bool> HasOtherHelper { get; set; } = () => false;

    /// <summary>비트 입력 중인가.</summary>
    public Func<bool> IsWorking { get; set; } = () => false;

    /// <summary>등록된 병원이 있나. 올리기 열쇠가 없어도 연다 — 쪽이 병원을 알아보고 받는다(AC-18207.7).</summary>
    public Func<bool> IsReady { get; set; } = () => false;

    /// <summary>그 등록의 올리기 열쇠가 있나. 오늘만 올리기는 있을 때만 연다.</summary>
    public Func<bool> HasKey { get; set; } = () => false;

    /// <summary>브라우저를 켠다(참 = 오늘 숫자만 올리는 쪽). 못 켜면 null.</summary>
    public Func<bool, IQuietBrowser?> Open { get; set; } = _ => null;

    /// <summary>창구에 이 브라우저를 알린다(가려 보게). null = 없음. 새로 알리면 앞에 끊으며 건 거절(Drop)이 풀린다.</summary>
    public Action<IQuietBrowser?> Watch { get; set; } = _ => { };

    /// <summary>창구의 조용한 연결과 그 연결이 하던 비트 읽기를 끊고, 그 브라우저의 새 연결을 거절하게 한다.</summary>
    public Action Drop { get; set; } = () => { };

    /// <summary>열쇠를 읽을 수 있는 때. 도는 동안만 열고 사람이 오면 바로 닫는다. 쪽의 끝 알림도 여기 적힌다.</summary>
    public QuietGate Gate { get; set; } = new QuietGate();

    /// <summary>기록: (명령 이름, 오류 번호)만.</summary>
    public Action<string?, string?>? Log { get; set; }

    /// <summary>지금 열 때(지금 시각 · 켜진 뒤 지난 시간 · 지금까지 연 기록 → 때, 없으면 null). 의사랑 도우미는 제 때 셈을 넣는다.</summary>
    public Func<DateTime, TimeSpan, QuietState, DateTime?> Due { get; set; } = QuietPlan.Due;

    public TimeSpan ReadLimit { get; set; } = QuietAgent.ReadLimit;

    public TimeSpan RunLimit { get; set; } = QuietAgent.RunLimit;
}

/// <summary>
/// 조용한 올리기 차례(spec quiet-upload REQ-18206, design.md 5절): 1분마다 때를 보고(QuietPlan), PC가 안 쓰일 때 조용한 쪽을 열어 끝날 때까지 지켜본다.
/// 하루 네 때 사이의 진료 시간에는 오늘 숫자만 올리는 쪽을 10분쯤마다 연다(REQ-18208). 그 간격은 메모리에만 둔다.
/// 사람이 웹앱을 열면(창구에 붙으려 함) 그 자리에서 조용한 연결을 끊어 자리를 내준다 — 그 쪽은 끊긴 것을 알고 잡음을 놓은 뒤 닫히고, 안 닫히면 우리가 끈다.
/// 한 번에 하나만 돌고, 어떤 예외도 밖으로 던지지 않는다(창구를 죽이지 않는다). 도는 중인지는 Gate.IsOpen이다(새 판 바꾸기가 보고 미룬다).
/// </summary>
public sealed class QuietAgent : IDisposable
{
    public static readonly TimeSpan Tick = TimeSpan.FromMinutes(1);

    /// <summary>켠 쪽이 이 안에 열쇠를 받아 가지 않으면 끈다.</summary>
    public static readonly TimeSpan ReadLimit = TimeSpan.FromMinutes(2);

    /// <summary>한 번에 이만큼까지(쪽의 일은 5분 + 이어서 5분 + 날 줄 3분이다).</summary>
    public static readonly TimeSpan RunLimit = TimeSpan.FromMinutes(25);

    /// <summary>비킬 때(잡음 놓기) · 끝난 뒤에 쪽이 스스로 닫히기를 기다리는 한도.</summary>
    private static readonly TimeSpan LeaveWait = TimeSpan.FromSeconds(8);

    private static readonly TimeSpan Poll = TimeSpan.FromSeconds(1);

    private readonly QuietAgentParts parts;
    private readonly object gate = new object();
    private Timer? timer;
    private QuietState? state;
    private volatile bool visitor;

    /// <summary>마지막 조용한 일이 끝난 때(도우미가 켜진 뒤 지난 시간으로).</summary>
    private TimeSpan? lastEnd;

    /// <summary>오늘만 올리기를 잇달아 못 끝낸 수.</summary>
    private int todayFails;

    public QuietAgent(QuietAgentParts parts) => this.parts = parts ?? throw new ArgumentNullException(nameof(parts));

    /// <summary>시계를 켠다.</summary>
    public void Start() => timer = new Timer(_ => RunOnce(), null, Tick, Tick);

    public void Dispose() => timer?.Dispose();

    /// <summary>사람(조용한 쪽이 아닌 연결)이 창구에 왔다. 세션 스레드에서 부르므로 기다리지 않는다.</summary>
    public void OnVisitor()
    {
        if (!parts.Gate.IsOpen) return;
        parts.Gate.Close();
        visitor = true;
        parts.Drop();
    }

    /// <summary>시계 한 번. 열었으면 끝날 때까지 돌아오지 않는다.</summary>
    public QuietStep RunOnce()
    {
        if (!Monitor.TryEnter(gate)) return QuietStep.Running;
        try
        {
            return Step();
        }
        catch (Exception)
        {
            return Fail(QuietErrors.Failed);
        }
        finally
        {
            Monitor.Exit(gate);
        }
    }

    private QuietStep Step()
    {
        state ??= parts.LoadState();
        var now = parts.Now();
        var up = parts.Elapsed();
        if (parts.Due(now, up, state) is DateTime slot) return IsBusy() || !parts.IsReady() ? QuietStep.Busy : RunSlot(slot, now);
        if (!QuietPlan.IsTodayDue(now, up, up - lastEnd, todayFails) || !parts.HasKey()) return QuietStep.NotDue;
        return IsBusy() ? QuietStep.Busy : RunToday();
    }

    private bool IsBusy() => parts.HasActiveSession() || parts.IsErpOpen() || parts.HasOtherHelper() || parts.IsWorking();

    private QuietStep RunSlot(DateTime slot, DateTime now)
    {
        // 적지 못했어도 메모리에는 남겨 1분마다 되풀이하지 않는다
        state = state!.Opened(slot, now);
        if (!parts.SaveState(state)) return Fail(QuietErrors.State);

        var end = QuietStep.Failed;
        try
        {
            end = Run(onlyToday: false);
            return end;
        }
        finally
        {
            // 다시 여는 10분은 멈춘 지금부터 잰다
            state = end == QuietStep.Finished ? state.Finished() : state.Stopped(parts.Now());
            if (end == QuietStep.Finished) todayFails = 0;
            if (!parts.SaveState(state)) parts.Log?.Invoke(null, QuietErrors.State);
        }
    }

    private QuietStep RunToday()
    {
        var end = QuietStep.Failed;
        try
        {
            end = Run(onlyToday: true);
            return end;
        }
        finally
        {
            // 비킨 것은 세지도 지우지도 않는다(AC-18208.1)
            if (end == QuietStep.Finished) todayFails = 0;
            else if (end == QuietStep.Failed) todayFails++;
        }
    }

    /// <summary>쪽을 하나 열어 끝날 때까지 지켜본다.</summary>
    private QuietStep Run(bool onlyToday)
    {
        visitor = false;
        parts.Gate.Open();
        var end = QuietStep.Failed;
        try
        {
            using var browser = parts.Open(onlyToday);
            if (browser == null) return Fail(QuietErrors.Start);
            parts.Watch(browser);
            return end = Attend(browser);
        }
        finally
        {
            parts.Gate.Close();
            // 브라우저를 꺼도 도는 문장은 남아 자리를 쥔다. 새 연결을 받기(Watch) 전에 끊는다. 비킨 것은 이미 끊었다(AC-18206.8)
            if (end == QuietStep.Failed) parts.Drop();
            parts.Watch(null);
            lastEnd = parts.Elapsed();
        }
    }

    private QuietStep Attend(IQuietBrowser browser)
    {
        var openedAt = parts.Elapsed();
        while (true)
        {
            var left = browser.WaitForExit(Poll);
            if (parts.Gate.IsDone)
            {
                // 다 했다. 스스로 닫힐 틈을 주고, 안 닫히면 부르는 쪽이 끈다
                if (!left) browser.WaitForExit(LeaveWait);
                return QuietStep.Finished;
            }
            if (visitor || parts.IsErpOpen() || parts.HasOtherHelper())
            {
                parts.Gate.Close();
                parts.Drop();
                if (!left) browser.WaitForExit(LeaveWait);
                return QuietStep.Yielded;
            }
            if (left) return Fail(parts.Gate.WasRead ? QuietErrors.End : QuietErrors.Start);
            var spent = parts.Elapsed() - openedAt;
            if (!parts.Gate.WasRead && spent >= parts.ReadLimit) return Fail(QuietErrors.Start);
            if (spent >= parts.RunLimit) return Fail(QuietErrors.Time);
        }
    }

    private QuietStep Fail(string code)
    {
        parts.Log?.Invoke(null, code);
        return QuietStep.Failed;
    }
}
