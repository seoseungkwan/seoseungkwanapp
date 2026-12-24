using System;
using System.Threading;

namespace Precheck.Windows.Serve;

/// <summary>창구 모드 켜기에 끼우는 부품(helper-direct design.md 4.2). 도우미(ServeHost)는 진짜를, 시험은 가짜를 넣는다.</summary>
public sealed class ServeRunParts
{
    /// <summary>콘솔 창이면 창 없는 새 도우미를 켰나(켰으면 이 프로세스는 바로 끝난다). HiddenStart.RelaunchIfConsole.</summary>
    public Func<bool> RelaunchHidden { get; set; } = () => false;

    /// <summary>하나만 잠금. 못 잡으면 null(이미 창구 모드 도우미가 있다). SingleInstance.TryAcquire.</summary>
    public Func<IDisposable?> AcquireLock { get; set; } = () => null;

    /// <summary>시작 프로그램 값·크롬 호스트 등록 고치기. 던지면 기록만 남기고 창구는 연다. AutoStart.Heal.</summary>
    public Action Heal { get; set; } = () => { };

    /// <summary>창구를 만들어 연다. 인자는 '세션이 죽었다'를 알릴 곳이다.</summary>
    public Func<Action, DirectServer> StartServer { get; set; } = _ => throw new InvalidOperationException("창구가 없다");

    /// <summary>창구를 연 뒤 한 번(새 판 확인·바꾸기를 붙이는 자리, TASK-9).</summary>
    public Action<DirectServer>? Started { get; set; }

    /// <summary>창구를 닫은 뒤, 하나만 잠금을 놓기 앞에 한 번: 도우미가 켠 전용 브라우저를 닫는다(spec phone-always AC-19703.5). 새 도우미가 같은 자리로 켠다.</summary>
    public Action? Stopping { get; set; }

    /// <summary>다시 켜기 한도(RestartBudget.TryTake).</summary>
    public Func<bool> TakeRestart { get; set; } = () => false;

    /// <summary>창 없는 새 창구 모드 도우미를 켠다(HiddenStart.StartServe).</summary>
    public Func<bool> StartReplacement { get; set; } = () => false;

    /// <summary>기록: (명령 이름, 오류 번호)만.</summary>
    public Action<string?, string?>? Log { get; set; }
}

/// <summary>
/// 창구 모드 한 번의 일생(design.md 4.2): 콘솔이면 숨겨 다시 켜고 끝 → 하나만 잠금(못 잡으면 끝, AC-10802.2) → 시작 프로그램·호스트 등록 고치기
/// (AC-10802.3) → 창구 열기 → 세션이 뜻밖의 예외로 죽을 때까지 기다림 → 창구 닫기 → 전용 브라우저 닫기 → 잠금 놓기 → 한도(한 시간 3번) 안이면 창 없는 새 도우미 켜기 → 끝.
/// 잠금을 놓은 뒤에 켜야 새 도우미가 '하나 더'로 바로 끝나지 않는다. 창구를 먼저 닫아야 새 도우미가 번호를 잡는다.
/// </summary>
public static class ServeRun
{
    public const int ExitOk = 0;
    public const int ExitCrashed = 1;

    public static int Run(ServeRunParts parts)
    {
        if (parts == null) throw new ArgumentNullException(nameof(parts));

        if (parts.RelaunchHidden()) return ExitOk;

        var held = parts.AcquireLock();
        if (held == null) return ExitOk;

        DirectServer? server = null;
        try
        {
            try
            {
                parts.Heal();
            }
            catch (Exception)
            {
                // 예외 글은 쓰지 않는다
                parts.Log?.Invoke(null, ServeErrors.AutoStart);
            }

            // 닫지 않는다: 창구를 닫은 뒤 끝나는 세션이 늦게 알려도 던지지 않게
            var crashed = new ManualResetEventSlim(false);
            server = parts.StartServer(() => crashed.Set());
            parts.Started?.Invoke(server);
            crashed.Wait();

            server.Dispose();
            server = null;
            parts.Stopping?.Invoke();
            held.Dispose();
            held = null;

            if (!parts.TakeRestart())
            {
                parts.Log?.Invoke(null, ServeErrors.RestartLimit);
            }
            else if (!parts.StartReplacement())
            {
                parts.Log?.Invoke(null, ServeErrors.Restart);
            }
            return ExitCrashed;
        }
        finally
        {
            server?.Dispose();
            held?.Dispose();
        }
    }
}
