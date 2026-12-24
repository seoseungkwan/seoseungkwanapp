using System;
using System.IO;
using System.Threading;
using Precheck.Core.Bit;
using Precheck.Core.Claim;
using Precheck.Core.Input;
using Precheck.Core.Phone;
using Precheck.Core.Protocol;
using Precheck.Core.Quiet;
using Precheck.Core.Registration;
using Precheck.Windows;

namespace Precheck.Helper.Commands;

/// <summary>
/// 비트 명령이 쓰는 윈도우 부품을 한 벌로 묶는다(Precheck.Windows). 만들기만 하고 비트를 건드리지 않는다:
/// hello는 비트가 없는 PC에서도 답해야 한다. 비트 DLL은 명령을 처리할 때 처음 불러온다.
/// </summary>
internal static class HelperServices
{
    /// <summary>도우미 저장 폴더(design.md 9-3). 프로그램 폴더(app\)와 따로 있어 업데이트해도 남는다.</summary>
    public static string DataDirectory() =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Seoseungkwan", "PrecheckHelper", "data");

    /// <summary>올리기 열쇠를 읽을 수 있는 때(spec quiet-upload AC-18203.3). 창구 모드의 조용한 올리기만 연다. 이 프로그램에 하나다.</summary>
    public static QuietGate QuietGate { get; } = new QuietGate();

    /// <summary>올리기 열쇠 자리(<c>data\upload-key.dat</c>, DPAPI CurrentUser + 따로 둔 구분자).</summary>
    private static UploadKeyStore UploadKeys(bool quietLink) =>
        new UploadKeyStore(DataDirectory(), new DpapiProtector(UploadKeyStore.EntropyBytes), QuietGate, quietLink);

    /// <summary>조용한 올리기를 언제 몇 번 열었나(<c>data\quiet-upload.dat</c>).</summary>
    public static QuietStateStore QuietStates() => new QuietStateStore(DataDirectory(), new DpapiProtector());

    /// <summary>폰 · 태블릿 늘 연결을 켜 두었나(<c>data\phone-always.dat</c>, spec phone-always AC-19701.6).</summary>
    public static PhoneHostStateStore PhoneHostStates() => new PhoneHostStateStore(DataDirectory(), new DpapiProtector());

    /// <summary>
    /// 폰을 이어 주는 쪽의 비트 로그인 기억(spec phone-always AC-19702.1). 이 프로그램에 하나이고 메모리에만 있다: 그 쪽은 새벽마다 · 끊길 때마다 다시 이어지는데,
    /// 그때마다 아무도 없는 PC에 비트 로그인 창이 뜨지 않게 한다. 사람 연결에서 한 로그인도 여기에 나눠 준다.
    /// </summary>
    private static readonly StatsLogin PhoneStatsLogin = new StatsLogin();

    /// <summary>등록된 병원이 있나(spec quiet-upload AC-18207.7). 등록을 읽지 못하면 없는 것으로 본다.</summary>
    public static bool IsRegistered() => Registered(NewStore()) != null;

    /// <summary>등록된 병원이 있고 그 등록의 올리기 열쇠가 있나(AC-18203.6 · AC-18208.1).</summary>
    public static bool CanUploadQuietly() => Registered(NewStore()) is HospitalRegistration registration && UploadKeys(quietLink: false).Has(registration.ProfileId);

    /// <summary>
    /// 지금 등록의 기관기호(spec phone-memo AC-19105.5): 폰 짝을 지을 때 적고, phone.links는 이것과 같은 기관기호로 지은 짝만 낸다.
    /// bit.check · 등록 확인(HospitalGate)과 같은 등록 파일(registration.dat)을 읽는다. 등록이 없거나 · 읽지 못하거나 · 기관기호가 비었으면 null.
    /// </summary>
    /// <summary>등록한 병원의 프로필 ID: 같은 병원으로 다시 등록하면 그대로고 다른 병원이면 바뀐다(phone-always AC-19702.8). 못 읽으면 null.</summary>
    public static string? RegisteredProfile() => Registered(NewStore())?.ProfileId;

    public static string? RegisteredInstitution() => Registered(NewStore())?.InstitutionCode is { Length: > 0 } code ? code : null;

    private static RegistrationStore NewStore() => new RegistrationStore(DataDirectory(), new DpapiProtector());

    /// <param name="signal">창구 연결의 신호. 조용한 브라우저의 연결이면(QuietStop) 올리기 열쇠를 읽을 수 있고, 비트 읽기를 도중에 멈출 수 있다. 네이티브 모드는 null.</param>
    public static BitServices Create(HostSignal? signal = null)
    {
        var store = NewStore();
        var locator = new InstallationLocator(AppDomain.CurrentDomain.BaseDirectory, () => RegisteredInstall(store));
        // 비트 통계 화면(claim.month의 83·83D·47 표)도 만들기만 한다. 화면 DLL은 claim.month를 처리할 때 처음 불러온다
        // 비트에 병원 범위가 여럿이면 등록 때 병원 고르기 창을 띄운다(AC-005.19)
        IBitConnector bit = new SqlBitConnector();
        if (signal?.QuietStop is CancellationToken stop) bit = new StoppableConnector(bit, stop);
        return new BitServices(locator, bit, new VendorLogin(signal?.PhoneSeat != null ? VendorLogin.PhoneLimit : null), new ConfirmWindow(), store, screens: new VendorGridExport(),
            pick: new HospitalPickWindow(), uploadKeys: UploadKeys(signal?.QuietStop != null),
            statsLogin: signal == null ? null : signal.PhoneSeat != null ? PhoneStatsLogin : new StatsLogin(PhoneStatsLogin));
    }

    /// <summary>등록해 둔 설치 위치(원본 '이전에 선택한 설치').</summary>
    private static string? RegisteredInstall(RegistrationStore store) => Registered(store)?.InstallPath;

    /// <summary>지금 등록. 읽지 못하면 없는 것으로 본다.</summary>
    private static HospitalRegistration? Registered(RegistrationStore store)
    {
        try
        {
            return store.Load();
        }
        catch (HelperException)
        {
            return null;
        }
    }
}
