using Precheck.Core.Kakao;
using Precheck.Core.Revisit;
using Precheck.Windows;

namespace Precheck.Helper.Commands;

/// <summary>
/// 카톡알림(contact.targets kind kakao, spec kakao-alimtalk TASK-9)이 쓰는 윈도 부품 한 벌. 만들기만 하고 비트·솔라피를 건드리지 않는다.
/// - kakao-key.dat · kakao-sent.dat · kakao-phones.dat · kakao-live.dat: 도우미 저장 폴더(%LOCALAPPDATA%\Seoseungkwan\PrecheckHelper\data) · DPAPI CurrentUser,
///   entropy는 파일마다 따로(Kakao.key.v1 · Kakao.sent.v1 · Kakao.phones.v1 · Kakao.live.v1)
/// - 솔라피: HttpWebRequest(정해 둔 경로만, TLS 1.2, 넘겨주기 안 따라감, 30초) · 열쇠 창은 STA · 파일 고쳐 쓰기는 한 PC에 하나씩(이름 붙은 잠금 Kakao.files)
/// - 시계와 기다리기는 리비짓 것을 함께 쓴다(한국 시각 계산은 KakaoServices)
/// </summary>
internal static class KakaoHelperServices
{
    public static KakaoServices Create()
    {
        var folder = HelperServices.DataDirectory();
        return new KakaoServices(
            HelperServices.Create(),
            new KakaoKeyStore(folder, new DpapiProtector(KakaoKeyStore.EntropyBytes)),
            new KakaoSentStore(folder, new DpapiProtector(KakaoSentStore.EntropyBytes)),
            new KakaoPhoneStore(folder, new DpapiProtector(KakaoPhoneStore.EntropyBytes)),
            new KakaoLiveStore(folder, new DpapiProtector(KakaoLiveStore.EntropyBytes)),
            new SolapiHttpTransport(),
            new KakaoKeyWindow(),
            new KakaoLock(),
            new RevisitSystemClock(),
            new RevisitThreadDelay());
    }
}
