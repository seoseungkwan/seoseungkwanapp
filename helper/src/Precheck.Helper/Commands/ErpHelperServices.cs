using System;
using System.Reflection;
using Precheck.Core.Erp;
using Precheck.Windows.Erp;

namespace Precheck.Helper.Commands;

/// <summary>erp.open이 쓰는 윈도 부품(spec erp-tab design.md 6-1). 만들기만 하고 아무것도 켜지 않는다: 창 맡은 도우미는 명령을 처리할 때 켠다.</summary>
internal static class ErpHelperServices
{
    /// <summary>창 맡은 도우미로 켤 exe는 지금 도는 이 도우미다.</summary>
    public static IErpOpener Create()
    {
        var exe = Assembly.GetEntryAssembly()?.Location;
        if (string.IsNullOrEmpty(exe)) throw new InvalidOperationException("도우미 exe 자리를 모른다");
        return new ErpWindowLauncher(exe!);
    }
}
