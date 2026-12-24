using System;
using System.Threading;

namespace Precheck.Core.Input;

/// <summary>
/// bit.input이 '보낼 곳이 사라졌으니 지금 사람까지 하고 멈춘다'를 보는 신호. 한 번 서면 그대로다.
/// - 네이티브 모드(기본 생성자, AC-017.9): 표준 입력이 닫히면(StdinPump) 곧바로 닫힘이다.
/// - 창구 모드(KeepAfterLoss, helper-direct AC-10803.1): 웹 연결이 끊겨도 곧바로 닫힘이 아니다. 처음 끊긴 때부터 기다림(30분,
///   확장의 INPUT_KEEP_MS와 같은 뜻)이 지나야 닫힘이다. 그 사이 입력은 끝까지 가고 답은 끊긴 싱크가 버린다.
/// 이름(StdinClosed)은 InputCommands가 보는 그대로 둔다: 창구 모드에서는 '보낼 곳을 기다릴 만큼 기다렸다'는 뜻이다.
/// </summary>
public sealed class HostSignal
{
    /// <summary>창구 모드에서 끊긴 뒤 입력을 이어 가는 가장 긴 시간(확장 relay.ts INPUT_KEEP_MS와 같음).</summary>
    public static readonly TimeSpan InputKeep = TimeSpan.FromMinutes(30);

    /// <summary>
    /// 도우미가 스스로 켠 조용한 브라우저의 연결이면 그 연결의 멈춤 신호(spec quiet-upload AC-18206.8): 사람에게 비킬 때 선다. 사람 연결 · 네이티브 모드는 null이다.
    /// 창구가 연결을 가린 뒤, 처리기를 만들기 전에 넣는다.
    /// </summary>
    public CancellationToken? QuietStop { get; set; }

    /// <summary>
    /// 폰을 이어 주는 전용 브라우저의 연결이면 그 브라우저의 표(spec phone-always AC-19703.1). 사람 연결 · 조용한 연결 · 네이티브 모드는 null이다.
    /// 창구가 연결을 가린 뒤, 처리기를 만들기 전에 넣는다.
    /// </summary>
    public object? PhoneSeat { get; set; }

    /// <summary>
    /// 상대가 연결을 닫았는지 지금 보는 길(창구). 세션은 명령을 처리하는 동안 읽지 않아 끊김을 다음 답을 쓸 때에야 아는데,
    /// 비트를 여는 2분 동안은 쓸 답이 없다(spec bit-open AC-19601.5).
    /// </summary>
    public Func<bool>? PeerGone { get; set; }

    private readonly TimeSpan keep;
    private readonly Func<DateTime> utcNow;
    private int closed;

    // 처음 끊긴 때(UTC Ticks). 0 = 아직 끊기지 않음
    private long lostAt;

    /// <summary>네이티브 모드: 표준 입력 닫힘·끊김이 곧바로 닫힘이다.</summary>
    public HostSignal() : this(TimeSpan.Zero, () => DateTime.UtcNow) { }

    private HostSignal(TimeSpan keep, Func<DateTime> utcNow)
    {
        this.keep = keep;
        this.utcNow = utcNow;
    }

    /// <summary>창구 모드: 끊긴 뒤 keep만큼 지나야 닫힘이다. utcNow는 시험용 시계(없으면 DateTime.UtcNow).</summary>
    public static HostSignal KeepAfterLoss(TimeSpan keep, Func<DateTime>? utcNow = null)
    {
        if (keep <= TimeSpan.Zero) throw new ArgumentOutOfRangeException(nameof(keep));
        return new HostSignal(keep, utcNow ?? (() => DateTime.UtcNow));
    }

    /// <summary>닫힘인가: 표준 입력이 닫혔거나, 끊긴 뒤 기다림이 지났다(시계가 뒤로 가면 지나지 않은 것으로 본다).</summary>
    public bool StdinClosed
    {
        get
        {
            if (Volatile.Read(ref closed) != 0) return true;
            var lost = Interlocked.Read(ref lostAt);
            if (lost == 0) return false;
            return utcNow().Ticks - lost >= keep.Ticks;
        }
    }

    /// <summary>웹 연결이 끊긴 것을 알았다(창구: 답 쓰기 실패·읽기 끝).</summary>
    public bool ConnectionLost => Interlocked.Read(ref lostAt) != 0;

    /// <summary>웹 연결이 끊겼거나 지금 보니 닫혔다. 아직 아무것도 넣지 않았을 때만 멈출 까닭이 된다: 넣기는 끊겨도 이어 간다(AC-10803.1).</summary>
    public bool IsGone => ConnectionLost || PeerGone?.Invoke() == true;

    public void MarkStdinClosed() => Volatile.Write(ref closed, 1);

    /// <summary>웹 연결이 끊겼다. 처음 한 번만 시계를 건다(다시 알려도 처음 끊긴 때부터 잰다).</summary>
    public void MarkConnectionLost()
    {
        var now = Math.Max(1, utcNow().Ticks);
        Interlocked.CompareExchange(ref lostAt, now, 0);
    }
}
