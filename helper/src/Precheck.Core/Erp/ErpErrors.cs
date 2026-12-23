namespace Precheck.Core.Erp;

/// <summary>ERP 창 열기(erp.open)와 폰으로 채우기(erp.fill)의 오류 번호(spec erp-tab design.md 2-2 · 8절, phone-erp design.md 4절). 문구는 웹 lib/errors.ts 한 곳에 있다.</summary>
public static class ErpErrors
{
    /// <summary>쪽지가 틀렸다(FillJobCheck). 창을 열지 않는다.</summary>
    public const string Job = "E-ERP-JOB";

    /// <summary>크롬 · 엣지를 찾지 못했거나 둘 다 열지 못했다.</summary>
    public const string NoBrowser = "E-ERP-NO-BROWSER";

    /// <summary>ERP 창에서 채우고 저장하는 중이라 쪽지를 바꾸지 않았다.</summary>
    public const string Busy = "E-ERP-BUSY";

    /// <summary>그 밖에 창을 열지 못했거나 창 맡은 도우미에게서 답을 못 받았다.</summary>
    public const string Open = "E-ERP-OPEN";

    /// <summary>앞 판 도우미가 맡은 ERP 창이 열려 있어 폰 채우기를 넘기지 않았다(그 창을 닫으면 된다, spec phone-erp AC-19404.7).</summary>
    public const string Window = "E-ERP-WINDOW";

    /// <summary>웹에 보내도 되는 번호인가(위 다섯).</summary>
    public static bool IsKnown(string? code) => code == Job || code == NoBrowser || code == Busy || code == Open || code == Window;
}
