using Precheck.Core.Revisit;
using Precheck.Windows;

namespace Precheck.Helper.Commands;

/// <summary>
/// 리비짓 명령(revisit.*, spec revisit-sync TASK-9)이 쓰는 윈도 부품 한 벌. 만들기만 하고 비트·리비짓을 건드리지 않는다.
/// - revisit-key.dat · revisit-sent.dat: 도우미 저장 폴더(%LOCALAPPDATA%\Seoseungkwan\PrecheckHelper\data) · DPAPI CurrentUser,
///   entropy는 파일마다 따로(Revisit.key.v1 · Revisit.sent.v1, design.md 4-5·4-6)
/// - 리비짓: HttpWebRequest(api.re-visit.kr만, TLS 1.2, 넘김 안 따라감, 60초) · 열쇠 창은 STA · 넣기는 한 PC에 하나씩(이름 붙은 잠금 Revisit.push)
/// - 토큰은 RevisitServices 안 RevisitApi 메모리에만 있다(도우미가 켜져 있는 동안 하나)
/// </summary>
internal static class RevisitHelperServices
{
    public static RevisitServices Create()
    {
        var folder = HelperServices.DataDirectory();
        return new RevisitServices(
            HelperServices.Create(),
            new RevisitKeyStore(folder, new DpapiProtector(RevisitKeyStore.EntropyBytes)),
            new RevisitSentStore(folder, new DpapiProtector(RevisitSentStore.EntropyBytes)),
            new RevisitHttpTransport(),
            new RevisitKeyWindow(),
            new RevisitPushLock(),
            new RevisitSystemClock(),
            new RevisitThreadDelay());
    }
}
