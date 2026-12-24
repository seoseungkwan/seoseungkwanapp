using System;
using System.Globalization;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using Precheck.Core.Bit;

namespace Precheck.Windows;

/// <summary>
/// 비트 로그인 창(원본 HospitalIdentity.Configure): 설치 폴더의 BITUserLogIn.dll로 비트가 쓰는 로그인 창을 띄우고(자동 로그인 끔),
/// 로그인한 사용자 ID와 작업일을 받는다. 취소하면 null. 비트 DLL을 쓰지 못하면 E-BIT-NOT-FOUND.
/// 창은 STA 스레드에서 띄운다. 비트 DLL이라 통계 화면 읽기와 한 차례(VendorTurn)로 줄 세운다: 로그인 창 두 개가 겹쳐 뜨지 않는다.
/// </summary>
public sealed class VendorLogin : IVendorLogin
{
    public const string VendorAssembly = "BITUserLogIn.dll";
    public const string VendorType = "BIT.DrBIT.Library.BITUserLogIn";

    /// <summary>원본이 로그인 창에 넘긴 프로그램 이름(비트 통계).</summary>
    public const string ProgramName = "BITStatistics";

    /// <summary>폰을 이어 주는 쪽이 띄운 창의 한도(spec phone-always AC-19702.1). 아무도 없는 PC에 남아 사람의 통계 읽기 차례를 막지 않게, 차례 기다림(StatsScreens.ReadTimeout)보다 짧다.</summary>
    public static readonly TimeSpan PhoneLimit = TimeSpan.FromMinutes(2);

    private readonly TimeSpan? limit;

    /// <param name="limit">이만큼 지나도 로그인하지 않으면 [취소]처럼 창을 닫는다. 없으면(사람 연결) 지금처럼 한도가 없다.</param>
    public VendorLogin(TimeSpan? limit = null) => this.limit = limit;

    public VendorUser? Login(string installPath) => VendorTurn.Shared.Hold(() => Sta.Run(() => Limited(() => ShowLogin(installPath), limit)), StatsScreens.ReadTimeout);

    /// <summary>show가 이 스레드에 띄운 창을 limit 뒤에 닫는다(끝날 때까지 2초마다 다시). 다른 스레드 · 다른 프로그램의 창은 건드리지 않는다.</summary>
    internal static T Limited<T>(Func<T> show, TimeSpan? limit)
    {
        if (limit == null) return show();
        var thread = GetCurrentThreadId();
        using var timer = new Timer(_ => EnumThreadWindows(thread, (window, unused) =>
        {
            if (IsWindowVisible(window)) PostMessage(window, WmClose, IntPtr.Zero, IntPtr.Zero);
            return true;
        }, IntPtr.Zero), null, limit.Value, TimeSpan.FromSeconds(2));
        return show();
    }

    private static VendorUser? ShowLogin(string installRoot)
    {
        object? login = null;
        try
        {
            var type = VendorRuntime.Load(installRoot, VendorAssembly).GetType(VendorType, true)!;
            login = Activator.CreateInstance(type, new object[] { ProgramName, "" });
            const BindingFlags members = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance;
            var autoLogin = type.GetProperty("bitPUseAutoLogin", members);
            if (autoLogin != null && autoLogin.CanWrite) autoLogin.SetValue(login, false, null);
            var show = type.GetMethod("bitDisplayDialog", members, null, Type.EmptyTypes, null) ?? throw new BitException(BitErrors.NotFound);
            show.Invoke(login, null);

            if (!Convert.ToBoolean(Get(type, login!, "bitReturnValidateResult"), CultureInfo.InvariantCulture)) return null;
            var user = Convert.ToString(Get(type, login!, "bitGetCurrentUserId"), CultureInfo.InvariantCulture) ?? "";
            var day = Convert.ToString(Get(type, login!, "bitWorkDate"), CultureInfo.InvariantCulture) ?? "";
            return new VendorUser(user.Trim(), day.Trim());
        }
        catch (Exception e) when (!(e is BitException))
        {
            // 비트 DLL 안의 예외 글은 버린다
            throw new BitException(BitErrors.NotFound);
        }
        finally
        {
            (login as IDisposable)?.Dispose();
        }
    }

    private const uint WmClose = 0x0010;

    private delegate bool WindowVisitor(IntPtr window, IntPtr parameter);

    [DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool EnumThreadWindows(uint thread, WindowVisitor visitor, IntPtr parameter);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsWindowVisible(IntPtr window);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool PostMessage(IntPtr window, uint message, IntPtr first, IntPtr second);

    private static object? Get(Type type, object instance, string name)
    {
        var property = type.GetProperty(name, BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance) ?? throw new BitException(BitErrors.NotFound);
        return property.GetValue(instance, null);
    }
}
