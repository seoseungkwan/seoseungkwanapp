using System;
using System.IO;
using System.Text;
using System.Text.Json;

namespace Precheck.Core.Erp;

/// <summary>
/// ERP 화면에 넣을 글(spec erp-tab AC-11416.4 · AC-11418.2, design.md 6-2). 도우미 안에 실은 채우기 프로그램(erp-fill.js, `npm run erp-fill:build`가 만듦)
/// 뒤에 쪽지를 싸서 부르는 한 줄을 붙인다(erp-fill/src/main.ts 머리의 약속). 새 화면마다 · 틀(iframe)마다 도는 글이라, 첫 줄에서 주소가 ERP가 아니면
/// 쪽지를 풀지도 않고 끝난다.
/// </summary>
public static class FillScript
{
    /// <summary>Precheck.Core에 싣는 이름(csproj LogicalName).</summary>
    public const string ResourceName = "erp-fill.js";

    /// <summary>화면과 떨어진 자리의 이름. 프로그램과 신호 통로를 이 자리에만 둔다 → ERP 화면의 스크립트는 둘 다 볼 수 없다.</summary>
    public const string WorldName = "ssk-erp-fill";

    /// <summary>신호 통로 이름(채우기 프로그램이 부르는 함수).</summary>
    public const string BindingName = "sskErpFill";

    /// <summary>채우기 프로그램이 도는 주소 하나.</summary>
    public const string Origin = "https://erp.minesolution.com";

    /// <summary>도우미가 여는 화면 하나. 웹 src/lib/erp/fillJob.ts ERP_URL과 같다.</summary>
    public const string ClosingUrl = Origin + "/h/closing";

    /// <summary>실린 erp-fill.js 글.</summary>
    public static string Load()
    {
        using var stream = typeof(FillScript).Assembly.GetManifestResourceStream(ResourceName)
            ?? throw new InvalidDataException("채우기 프로그램(erp-fill.js)이 도우미에 실려 있지 않다");
        using var reader = new StreamReader(stream, new UTF8Encoding(false, true));
        return reader.ReadToEnd();
    }

    /// <summary>쪽지(FillJobCheck가 다시 쓴 JSON)를 실은 글.</summary>
    public static string Build(string jobJson) => Build(jobJson, Load(), Origin);

    /// <summary>ERP 자동 마감(spec erp-auto design.md 8절): 부르는 줄에 셋째 인자 {auto, skipConfirmed}를 붙인다(폰으로 채우기만 steps를 더한다, spec phone-erp design.md 5절). options가 null이면 Build(jobJson)과 같다.</summary>
    public static string Build(string jobJson, FillOptions? options) => Build(jobJson, Load(), Origin, options);

    /// <summary>프로그램과 주소를 바꿔 끼운 글. 시험과 scripts/erp-window-try.ps1(가짜 ERP 화면)만 쓴다 — 도우미에는 이리로 오는 길이 없다.</summary>
    public static string Build(string jobJson, string program, string origin) => Build(jobJson, program, origin, null);

    /// <summary>프로그램 · 주소 · 옵션을 바꿔 끼운 글(끝에서 끝 시험의 가짜 ERP용).</summary>
    public static string Build(string jobJson, string program, string origin, FillOptions? options)
    {
        if (jobJson == null) throw new ArgumentNullException(nameof(jobJson));
        if (program == null) throw new ArgumentNullException(nameof(program));
        if (origin == null) throw new ArgumentNullException(nameof(origin));
        // 글자 값은 System.Text.Json의 처음 인코더로 싼다: 따옴표 · 역슬래시 · < > & · U+2028/2029 · 한글을 모두 \uXXXX로 바꿔 아스키만 남는다(그대로 자바스크립트 글자 값이다)
        return "if (location.origin === " + JsonSerializer.Serialize(origin) + ") (() => {\n"
            + program + "\n"
            + "sskErpFillStart(JSON.parse(" + JsonSerializer.Serialize(jobJson) + "), globalThis." + BindingName + Third(options) + ")\n"
            + "})()\n";
    }

    private static string Third(FillOptions? options) => options == null ? ""
        : ", {\"auto\":" + (options.Auto ? "true" : "false") + ",\"skipConfirmed\":" + (options.SkipConfirmed ? "true" : "false") + (options.Steps ? ",\"steps\":true" : "") + "}";
}
