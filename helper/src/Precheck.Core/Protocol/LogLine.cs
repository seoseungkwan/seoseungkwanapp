using System;
using System.Collections.Generic;
using System.Globalization;

namespace Precheck.Core.Protocol;

/// <summary>
/// 진단 기록 한 줄 = "시각 명령이름 오류번호" (AC-001.6). 요청 id·args·예외 글은 쓰지 않는다.
/// 명령 이름은 표에 있는 이름만, 없으면 "unknown"(모르는 cmd 글자에 환자 글자가 섞여 올 수 있다).
/// 오류 번호는 'E-…' 모양만, 아니면 "invalid". 값이 없으면 "-".
/// claim.month가 비트 읽기 오류로 멈추면 넷째 칸에 멈춘 단계(ClaimSteps 일곱 낱말, 아니면 "invalid")를 붙인다(claim-code-chars AC-10202.2).
/// </summary>
public static class LogLine
{
    private static readonly Lazy<CommandTable> Table = new Lazy<CommandTable>(CommandTable.LoadEmbedded);

    public static string Format(DateTimeOffset at, string? cmd, string? code)
    {
        var time = at.ToString("yyyy-MM-dd'T'HH:mm:ss.fffzzz", CultureInfo.InvariantCulture);
        var name = cmd == null ? "-" : Table.Value.Has(cmd) ? cmd : "unknown";
        var number = code == null ? "-" : ErrorCodes.IsCode(code) ? code : "invalid";
        return time + " " + name + " " + number;
    }

    /// <summary>단계가 null이면 세 칸 줄 그대로, 있으면 정해 둔 낱말만(그 밖은 "invalid") 넷째 칸으로.</summary>
    public static string Format(DateTimeOffset at, string? cmd, string? code, string? step)
    {
        var line = Format(at, cmd, code);
        return step == null ? line : line + " " + (ClaimSteps.IsStep(step) ? step : "invalid");
    }

    /// <summary>묶음 하나에서 잰 숫자(memo-input-speed AC-18305.1). InputCounts의 이름만 정해 둔 차례로 쓴다: 다른 이름은 버리고, 없거나 0보다 작으면 0이다.</summary>
    public static string FormatCounts(DateTimeOffset at, string? cmd, IReadOnlyDictionary<string, long> counts)
    {
        if (counts == null) throw new ArgumentNullException(nameof(counts));
        var line = Format(at, cmd, null);
        foreach (var name in InputCounts.Names)
        {
            var value = counts.TryGetValue(name, out var count) && count > 0 ? count : 0;
            line += " " + name + "=" + value.ToString(CultureInfo.InvariantCulture);
        }
        return line;
    }
}

/// <summary>청구메모 넣기에서 잰 숫자의 이름(memo-input-speed AC-18305.1). 기록에는 이 여덟 이름과 숫자만 쓰여 환자 글자가 들어갈 길이 없다.</summary>
public static class InputCounts
{
    /// <summary>연 사람(진료) 수.</summary>
    public const string People = "people";

    /// <summary>[확인] 뒤 첫 진행부터 끝까지 걸린 밀리초.</summary>
    public const string Ms = "ms";

    /// <summary>검색 단추를 누른 수.</summary>
    public const string Searches = "searches";

    /// <summary>줄 수가 맞아 일찍 끝낸 검색 수.</summary>
    public const string Early = "early";

    /// <summary>앞 검색을 다시 쓴 수.</summary>
    public const string Reused = "reused";

    /// <summary>지금 방식으로 되돌아간 수.</summary>
    public const string Redone = "redone";

    /// <summary>연 줄 수.</summary>
    public const string Rows = "rows";

    /// <summary>저장된 것을 DB로 보고 일찍 넘어간 수.</summary>
    public const string Saved = "saved";

    public static readonly IReadOnlyList<string> Names = new[] { People, Ms, Searches, Early, Reused, Redone, Rows, Saved };
}

/// <summary>
/// claim.month가 멈춘 단계 낱말(claim-code-chars AC-10202.1). 기록 줄 규칙과 한자리에 둔다:
/// 기록에는 이 일곱 낱말만 쓰여 환자 글자가 들어갈 길이 없다.
/// </summary>
public static class ClaimSteps
{
    /// <summary>병원 확인(HospitalGate).</summary>
    public const string Gate = "gate";

    /// <summary>비트 통계 화면: 메뉴·로그인·권한·표 셋 읽기.</summary>
    public const string Screens = "screens";

    /// <summary>12개월 이력.</summary>
    public const string History = "history";

    /// <summary>상병 추세.</summary>
    public const string Trend = "trend";

    /// <summary>병원 처방 목록.</summary>
    public const string Catalog = "catalog";

    /// <summary>LA 신경차단술 목록.</summary>
    public const string La = "la";

    /// <summary>진료의.</summary>
    public const string Doctors = "doctors";

    public static bool IsStep(string? step) =>
        step == Gate || step == Screens || step == History || step == Trend || step == Catalog || step == La || step == Doctors;
}
