namespace Precheck.Windows.Serve;

/// <summary>
/// 창구 모드가 기록(logs)에만 남기는 오류 번호(helper-direct design.md 4.2). 웹에는 가지 않는다(웹은 연결이 안 되면 no-helper로 본다).
/// </summary>
public static class ServeErrors
{
    /// <summary>창구 번호(127.0.0.1:47613)를 다른 프로그램이 쓰고 있다. 1분마다 다시 잡아 본다(design.md 2절·9절).</summary>
    public const string Port = "E-DIRECT-PORT";

    /// <summary>붙은 프로그램이 도우미와 다른 윈도 사용자이거나 알아볼 수 없어 닫았다(AC-10801.4).</summary>
    public const string OtherUser = "E-DIRECT-USER";

    /// <summary>시작 프로그램 값·크롬 호스트 등록을 고치지 못했다(AC-10802.3). 창구는 그대로 연다.</summary>
    public const string AutoStart = "E-DIRECT-AUTOSTART";

    /// <summary>죽은 뒤 숨긴 새 도우미를 켜지 못했다.</summary>
    public const string Restart = "E-DIRECT-RESTART";

    /// <summary>한 시간에 3번을 넘게 죽어 더 켜지 않는다(다음 로그인까지 쉼, design.md 4.2).</summary>
    public const string RestartLimit = "E-DIRECT-RESTART-LIMIT";
}
