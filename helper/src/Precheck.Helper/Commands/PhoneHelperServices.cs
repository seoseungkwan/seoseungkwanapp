using System;
using Precheck.Core.Input;
using Precheck.Core.Phone;
using Precheck.Helper.Serve;
using Precheck.Windows;

namespace Precheck.Helper.Commands;

/// <summary>
/// 폰 짝 명령(phone.*, spec phone-memo TASK-3)과 bit.input 폰 묶음이 쓰는 윈도 부품 한 벌. 만들기만 하고 비트를 건드리지 않는다.
/// - phone-links.dat: 도우미 저장 폴더(%LOCALAPPDATA%\Seoseungkwan\PrecheckHelper\data) · DPAPI CurrentUser, entropy Phone.links.v1(design.md 6-2)
/// - 짝 창: 맨 위 STA 창(PhonePairWindow). 연결이 끝나면(표준 입력 닫힘 · 창구 연결 끊김) 닫히고 짓지 않는다: 웹이 답을 받지 못하면 그 짝을 지우기 때문이다
/// - 등록 기관기호(AC-19105.5): bit.check와 같은 등록 파일을 부를 때마다 다시 읽는다(HelperServices.RegisteredInstitution). 짝을 지을 때 적고,
///   phone.links는 지금 등록과 같은 기관기호로 지은 짝만 낸다. bit.input 폰 묶음은 등록 확인 관문이 읽은 등록으로 RemoteApprovals.Check가 본다
/// - 승인 검사(Approvals): 이 도우미 프로세스에 하나다. 창구 모드는 연결마다 처리기를 새로 만들어도 같은 승인 상태(받은 사람 · 승인 때)를 쓴다
/// </summary>
internal static class PhoneHelperServices
{
    private static readonly Lazy<PhoneLinkStore> SharedLinks = new Lazy<PhoneLinkStore>(
        () => new PhoneLinkStore(HelperServices.DataDirectory(), new DpapiProtector(PhoneLinkStore.EntropyBytes)));

    private static readonly Lazy<RemoteApprovals> SharedApprovals = new Lazy<RemoteApprovals>(() => new RemoteApprovals(SharedLinks.Value));

    /// <summary>bit.input 폰 묶음과 erp.fill의 승인 검사(두 모드 같은 것).</summary>
    public static RemoteApprovals Approvals => SharedApprovals.Value;

    /// <summary>이 PC 도우미의 짝을 모두 지운다([늘 연결 끄기], spec phone-always AC-19701.5). 못 쓰면 E-STORE-FAILED를 던진다.</summary>
    public static void RemoveLinks() => SharedLinks.Value.RemoveAll();

    public static PhoneServices Create(HostSignal? signal) =>
        new PhoneServices(SharedLinks.Value, new PhonePairWindow(), HelperServices.RegisteredInstitution, () => signal != null && MustClosePairing(signal));

    /// <summary>카드의 [멈추기]가 이 폰 자리의 넣기를 멈추라고 했나(phone-always AC-19704.2). 사람 자리면 늘 아니다.</summary>
    public static bool MustStop(HostSignal signal) => signal.PhoneSeat is object seat && PhoneHostLoop.Host?.MustStop(seat) == true;

    /// <summary>떠 있는 짝 숫자 창을 닫을 때인가: 연결이 끊겼거나, 폰을 이어 주는 쪽이 띄운 것인데 카드에서 [취소] · [끄기]를 눌렀다(phone-always AC-19704.2).</summary>
    private static bool MustClosePairing(HostSignal signal) =>
        signal.StdinClosed || signal.ConnectionLost || (signal.PhoneSeat is object seat && PhoneHostLoop.Host?.MayPair(seat) == false);
}
