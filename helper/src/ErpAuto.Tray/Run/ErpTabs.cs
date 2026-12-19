using System;
using System.Text.Json;
using Precheck.Core.Erp;

namespace ErpAuto.Tray.Run;

/// <summary>[ERP 창 열기](AC-17014.4): ERP 쪽 탭이 있으면 참. 없으면 마감일지 주소로 새 탭을 연다(로그인은 그 창에서 사람이). 빈 첫 탭은 채우기 쪽지용으로 그대로 둔다</summary>
public static class ErpTabs
{
    public static bool LookOrOpen(CdpClient cdp, TimeSpan timeout)
    {
        var result = cdp.Call("Target.getTargets", null, null, timeout);
        if (!result.TryGetProperty("targetInfos", out var infos) || infos.ValueKind != JsonValueKind.Array) return false;
        foreach (var t in infos.EnumerateArray())
        {
            var url = t.TryGetProperty("url", out var u) && u.ValueKind == JsonValueKind.String ? u.GetString() : null;
            if (url != null && url.StartsWith(FillScript.Origin, StringComparison.Ordinal)) return true;
        }
        cdp.Call("Target.createTarget", w => w.WriteString("url", FillScript.ClosingUrl), null, timeout);
        return false;
    }
}
