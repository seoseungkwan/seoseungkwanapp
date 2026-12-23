using System.Globalization;
using System.Text.RegularExpressions;
using Precheck.Core.Protocol;

namespace Precheck.Core.Erp;

/// <summary>
/// erp-fill이 채우는 동안 보내는 걸음 한 줄 `step:몇째:모두:날짜:scan|fill|save`(spec phone-erp design.md 5절, FillOptions.Steps일 때만). 칸 값 · 병원 이름은 없다.
/// 모양이 아니면(길이 · 숫자 · 없는 날짜 · 모르는 걸음) 버린다.
/// </summary>
public sealed class FillStep
{
    /// <summary>신호 앞머리.</summary>
    public const string Prefix = "step:";

    /// <summary>살펴보기(칸을 바꾸지 않음).</summary>
    public const string Scan = "scan";

    /// <summary>칸 채우기.</summary>
    public const string Fill = "fill";

    /// <summary>저장(업무일지 1 저장 바로 앞에 온다).</summary>
    public const string Save = "save";

    private const int MaxLength = 40;
    private static readonly Regex Shape = new Regex("^step:([1-9][0-9]{0,2}):([1-9][0-9]{0,2}):([0-9]{4}-[0-9]{2}-[0-9]{2}):(scan|fill|save)\\z", RegexOptions.CultureInvariant);

    private FillStep(int i, int of, string day, string step)
    {
        I = i;
        Of = of;
        Day = day;
        Step = step;
    }

    /// <summary>몇째 날(1부터).</summary>
    public int I { get; }

    /// <summary>모두 몇 날.</summary>
    public int Of { get; }

    /// <summary>YYYY-MM-DD.</summary>
    public string Day { get; }

    /// <summary>scan · fill · save.</summary>
    public string Step { get; }

    public static FillStep? Parse(string? payload)
    {
        if (payload == null || payload.Length > MaxLength) return null;
        var match = Shape.Match(payload);
        if (!match.Success) return null;
        var i = int.Parse(match.Groups[1].Value, CultureInfo.InvariantCulture);
        var of = int.Parse(match.Groups[2].Value, CultureInfo.InvariantCulture);
        var day = match.Groups[3].Value;
        return i <= of && FieldSpec.TryParseDate(day, out _) ? new FillStep(i, of, day, match.Groups[4].Value) : null;
    }
}
