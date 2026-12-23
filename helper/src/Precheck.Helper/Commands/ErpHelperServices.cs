using System;
using System.Reflection;
using Precheck.Core.Erp;
using Precheck.Windows.Erp;

namespace Precheck.Helper.Commands;

/// <summary>erp.open과 폰으로 채우기(erp.fill · fillState · fillStop, spec phone-erp design.md 4절)가 쓰는 윈도 부품(spec erp-tab design.md 6-1). 만들기만 하고 아무것도 켜지 않는다: 창 맡은 도우미는 명령을 처리할 때 켠다.</summary>
internal static class ErpHelperServices
{
    /// <summary>창 맡은 도우미로 켤 exe는 지금 도는 이 도우미다.</summary>
    public static IErpOpener Create() => Launcher();

    /// <summary>폰으로 채우기도 [ERP 열기]와 같은 창 · 같은 로그인 자리다.</summary>
    public static IErpFiller CreateFiller() => Launcher();

    private static ErpWindowLauncher Launcher()
    {
        var exe = Assembly.GetEntryAssembly()?.Location;
        if (string.IsNullOrEmpty(exe)) throw new InvalidOperationException("도우미 exe 자리를 모른다");
        return new ErpWindowLauncher(exe!);
    }
}
