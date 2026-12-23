using System;
using Precheck.Core.Input;
using Precheck.Core.Phone;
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

    public static PhoneServices Create(HostSignal? signal) =>
        new PhoneServices(SharedLinks.Value, new PhonePairWindow(), HelperServices.RegisteredInstitution, () => signal != null && (signal.StdinClosed || signal.ConnectionLost));
}
