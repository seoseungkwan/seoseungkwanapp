using System;

namespace Precheck.Core.Input;

/// <summary>비트 창의 지금 모양(bit-open REQ-19601).</summary>
public enum BitWindowsState
{
    /// <summary>외래진료실 프로그램이 꺼져 있다.</summary>
    Off,

    /// <summary>같은 이름의 프로그램이 떠 있지만 등록 위치 · 이 사용자의 것이 아니거나 권한이 달라 다룰 수 없다.</summary>
    Unreachable,

    /// <summary>등록한 프로그램은 떠 있는데 본 화면이 아직 없다(켜지는 중 · 로그인 창).</summary>
    Starting,

    /// <summary>본 화면만 있고 눌릴 수 있다.</summary>
    MainOnly,

    /// <summary>본 화면만 있고 다른 창이 떠 눌리지 않는다.</summary>
    MainBlocked,

    /// <summary>본 화면과 내원내역이 하나씩 떠 있다.</summary>
    Both,

    /// <summary>프로그램이나 창이 여럿이다: 고르지 않는다.</summary>
    Several,
}

/// <summary>비트 창과의 경계(bit-open). 윈도우에서는 Precheck.Windows.BitWindows, 시험에서는 가짜.</summary>
public interface IBitWindows
{
    BitWindowsState Look();

    /// <summary>이 도우미가 비트를 켤 수 있는가(관리자 권한). 아니면 켜 보지도 않는다: 허락 창이 뜬다.</summary>
    bool CanStart { get; }

    /// <summary>등록한 설치 위치의 외래진료실을 켠다. 못 켰으면 false.</summary>
    bool Start();

    /// <summary>최소화된 외래진료실 · 내원내역을 되돌린다. 되돌린 것이 있으면 true.</summary>
    bool Restore();

    /// <summary>도구 줄에서 [외래환자] 누르기 단추가 하나뿐일 때 한 번 누른다. 눌렀으면 true: 답은 기다리지 않는다. 못 찾았거나 그사이 stop이 참이면 누르지 않고 false.</summary>
    bool PressOutpatients(Func<bool> stop);
}

/// <summary>
/// 외래진료실과 내원내역을 연다(bit-open REQ-19601). 차례와 기다림만 여기서 정하고 창은 IBitWindows가 다룬다.
/// 꺼져 있으면 한 번 켜서 2분까지, [외래환자]를 한 번 눌러 20초까지 기다린다. 다시 켜거나 다시 누르지 않는다.
/// </summary>
public static class VisitsOpener
{
    private const int StartMs = 120000;
    private const int OpenMs = 20000;
    private const int SettleMs = 500;
    private const int PollMs = 200;

    // 까닭(AC-19601.4)
    private const string CannotStart = "비트 외래진료실이 꺼져 있는데 이 PC에서는 도우미가 켤 수 없습니다. 비트를 켜고 다시 눌러 주세요.";
    private const string CannotReach = "비트 외래진료실이 켜져 있지만 도우미가 다룰 수 없습니다. 비트가 관리자 권한으로 켜졌거나 등록한 설치 위치가 아닙니다.";
    private const string StartFailed = "비트 외래진료실을 켜지 못했습니다. 비트를 켜고 다시 눌러 주세요.";
    private const string NotUp = "비트를 켰지만 외래진료실이 아직 뜨지 않았습니다. 로그인 창이나 안내 창이 떠 있는지 봐 주세요.";
    private const string OtherWindow = "비트에 다른 창이 떠 있습니다. 그 창을 닫고 다시 눌러 주세요.";
    private const string NoButton = "비트 도구 줄에서 [외래환자]를 찾지 못했습니다. 외래환자를 눌러 내원내역을 띄운 뒤 다시 눌러 주세요.";
    private const string NotOpened = "[외래환자]를 눌렀지만 내원내역 창이 뜨지 않았습니다. 내원내역을 띄운 뒤 다시 눌러 주세요.";

    /// <summary>멈춤: 부르는 쪽(InputRunner)이 취소로 끝내므로 화면에 보이지 않는다(AC-19601.5).</summary>
    private const string Stopped = "여는 중에 멈췄습니다.";

    /// <summary>열려 있거나 열었으면 null, 못 열었으면 까닭. 여럿이면 열지 않고 null이다: 지문 검사가 알린다(AC-19601.6).</summary>
    /// <param name="opening">켜거나 누르기 바로 앞에 한 번: 부르는 쪽이 [멈추기]가 달린 진행 창을 먼저 띄운다(AC-19601.5). 할 일이 없으면 부르지 않는다.</param>
    public static string? Open(IBitWindows windows, IWaitClock clock, Func<bool> stop, Action? opening = null)
    {
        if (windows == null) throw new ArgumentNullException(nameof(windows));
        if (clock == null) throw new ArgumentNullException(nameof(clock));
        if (stop == null) throw new ArgumentNullException(nameof(stop));

        if (stop()) return Stopped;
        var state = Look(windows, stop);
        if (state == BitWindowsState.Both || state == BitWindowsState.Several) return null;
        var starting = state == BitWindowsState.Off || state == BitWindowsState.Starting;
        if (state == BitWindowsState.Off && !windows.CanStart) return CannotStart;
        if (starting || state == BitWindowsState.MainOnly) opening?.Invoke();
        if (state == BitWindowsState.Off)
        {
            if (stop()) return Stopped;
            if (!windows.Start()) return StartFailed;
        }

        // 켜지는 중이면 2분까지 본다: 그동안은 로그인 · 안내 창을 지나며 모양이 여러 번 바뀐다. 이미 떠 있던 비트는 한 번만 본다
        var until = clock.NowMs + (starting ? StartMs : 0);
        while (true)
        {
            if (stop()) return Stopped;
            if (state == BitWindowsState.Both || (state == BitWindowsState.MainOnly && windows.PressOutpatients(stop))) return WaitVisits(windows, clock, stop);
            if (stop()) return Stopped;
            // [외래환자]를 찾는 동안 바뀌었을 수 있어 까닭은 지금 모양으로 정한다
            if (clock.NowMs >= until) return Reason(Look(windows, stop));
            clock.Sleep(PollMs);
            state = Look(windows, stop);
        }
    }

    /// <summary>지금 모양. 최소화된 창은 먼저 되돌린다: 본 화면을 내리면 내원내역도 함께 숨는다.</summary>
    private static BitWindowsState Look(IBitWindows windows, Func<bool> stop)
    {
        var state = windows.Look();
        var one = state == BitWindowsState.Both || state == BitWindowsState.MainOnly || state == BitWindowsState.MainBlocked;
        return one && !stop() && windows.Restore() ? windows.Look() : state;
    }

    private static string? Reason(BitWindowsState state) => state switch
    {
        BitWindowsState.Unreachable => CannotReach,
        BitWindowsState.MainBlocked => OtherWindow,
        BitWindowsState.MainOnly => NoButton,
        BitWindowsState.Off or BitWindowsState.Starting => NotUp,
        _ => null,
    };

    /// <summary>내원내역이 뜰 때까지. 막 뜬 창은 목록을 읽느라 답이 없을 수 있어 0.5초 그대로 보일 때 끝낸다: 바로 뒤의 지문 검사가 어긋나지 않게.</summary>
    private static string? WaitVisits(IBitWindows windows, IWaitClock clock, Func<bool> stop)
    {
        var until = clock.NowMs + OpenMs;
        long? since = null;
        while (true)
        {
            if (stop()) return Stopped;
            var shown = windows.Look() is BitWindowsState.Both or BitWindowsState.Several;
            since = shown ? since ?? clock.NowMs : null;
            if (clock.NowMs - since >= SettleMs) return null;
            if (clock.NowMs >= until) return shown ? null : NotOpened;
            clock.Sleep(PollMs);
        }
    }
}
