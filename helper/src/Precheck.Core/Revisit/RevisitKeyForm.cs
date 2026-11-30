using System;
using System.Globalization;
using System.Text.RegularExpressions;

namespace Precheck.Core.Revisit;

/// <summary>열쇠 넣기 창 글(spec revisit-sync AC-9713.1, design.md 9절). Windows RevisitKeyWindow(TASK-9)가 그대로 쓴다.</summary>
public static class RevisitPrompt
{
    public const string Title = "리비짓 열쇠 넣기 — 서승관 비트 도우미";
    public const int Width = 600;
    public const string Font = "맑은 고딕";

    public const string Intro = "리비짓 원장 계정의 Open API 화면에서 만든 열쇠 두 개를 붙여 넣어 주세요. 열쇠는 이 PC에만 잠가 두고 웹앱 · 서버로 보내지 않아요.";
    public const string ClientIdLabel = "Client ID (아이디)";
    public const string SecretLabel = "Client Secret (비밀 열쇠 · 가려서 보여요)";
    public const string HospitalLabel = "리비짓 병원 번호";
    public const string Untested = "아직 시험하지 않았어요. 시험이 되어야 저장할 수 있어요.";
    public const string Testing = "연결 시험 중…";
    public const string Note = "연결 시험은 리비짓에 들어가 보기만 해요. 환자는 아직 보내지 않아요. 10분 동안 아무것도 안 하면 창이 저절로 닫혀요.";

    public static readonly TimeSpan Timeout = TimeSpan.FromMinutes(10);

    private static readonly TimeSpan Korea = TimeSpan.FromHours(9);

    /// <summary>병원 번호 줄: 읽었으면 `리비짓 병원 번호: {번호} (Client ID에서 읽었어요)`, 못 읽으면 9절 글, 직접 넣었으면 번호만.</summary>
    public static string HospitalLine(int? hospital, bool fromClientId)
    {
        if (!hospital.HasValue) return "리비짓 병원 번호: (Client ID에서 읽지 못했어요)";
        var number = hospital.Value.ToString(CultureInfo.InvariantCulture);
        return fromClientId ? "리비짓 병원 번호: " + number + " (Client ID에서 읽었어요)" : "리비짓 병원 번호: " + number;
    }

    /// <summary>시험 결과 줄(창 안에만, 웹에는 가지 않음).</summary>
    public static string TestLine(RevisitTestResult? result)
    {
        if (result == null) return Untested;
        if (result.Ok)
        {
            var at = (result.At ?? DateTimeOffset.MinValue).ToOffset(Korea);
            return "✓ 연결됐어요 — 리비짓이 열쇠와 이 의원 인터넷 주소를 받았어요 (" + at.ToString("HH:mm", CultureInfo.InvariantCulture) + ")";
        }
        switch (result.Code)
        {
            case RevisitErrors.Key: return "✗ 리비짓이 열쇠를 받지 않았어요. Client ID · Client Secret을 다시 붙여 넣어 주세요.";
            case RevisitErrors.Ip: return "✗ 리비짓이 이 의원 인터넷 주소를 막았어요. 리비짓 허용 IP에 이 의원 주소를 더해 주세요.";
            case RevisitErrors.Hospital: return "✗ 이 병원 번호로 들어갈 수 없어요. 번호를 확인해 주세요.";
            default: return "✗ 리비짓에 닿지 못했어요. 인터넷 연결을 보고 다시 눌러 주세요.";
        }
    }
}

/// <summary>
/// 열쇠 넣기 창의 칸 논리(spec revisit-sync AC-9713.2·9713.3): 아이디·비밀·병원 번호 칸, [연결 시험], [저장](시험 전 막힘).
/// 병원 번호는 Client ID ^hospital-([1-9][0-9]{0,9})- 에서 읽고, 못 읽으면 숫자 칸으로 직접 넣는다.
/// 칸 값을 바꾸면 시험 결과가 지워져 [저장]이 다시 막힌다. 붙여 넣은 값의 앞뒤 빈칸·줄바꿈은 뺀다.
/// </summary>
public sealed class RevisitKeyForm
{
    public const int MaxClientId = 200;
    public const int MaxSecret = 500;

    private static readonly Regex HospitalInId = new Regex("^hospital-([1-9][0-9]{0,9})-", RegexOptions.CultureInvariant);
    private static readonly Regex HospitalText = new Regex("^[1-9][0-9]{0,9}\\z", RegexOptions.CultureInvariant);
    private static readonly Regex KeyText = new Regex("^[\\x21-\\x7E]+\\z", RegexOptions.CultureInvariant);

    public string ClientId { get; private set; } = "";

    public string Secret { get; private set; } = "";

    public int? Hospital { get; private set; }

    /// <summary>병원 번호를 Client ID에서 읽었는가(아니면 직접 넣음·없음).</summary>
    public bool HospitalFromClientId { get; private set; }

    /// <summary>마지막 [연결 시험] 결과. 칸을 바꾸면 null.</summary>
    public RevisitTestResult? Result { get; private set; }

    public string HospitalLine => RevisitPrompt.HospitalLine(Hospital, HospitalFromClientId);

    public string StatusLine => RevisitPrompt.TestLine(Result);

    public bool CanTest => IsKeyText(ClientId, MaxClientId) && IsKeyText(Secret, MaxSecret) && Hospital.HasValue;

    public bool CanSave => Result != null && Result.Ok && Result.At.HasValue && CanTest;

    /// <summary>Client ID의 리비짓 병원 번호(int 안). 못 읽으면 null.</summary>
    public static int? HospitalOf(string? clientId)
    {
        if (clientId == null) return null;
        var match = HospitalInId.Match(clientId);
        if (!match.Success) return null;
        return int.TryParse(match.Groups[1].Value, NumberStyles.None, CultureInfo.InvariantCulture, out var number) ? number : (int?)null;
    }

    /// <summary>열쇠 칸 글자: 보이는 ASCII만(빈칸·제어 글자·한글 없음), 1~max자.</summary>
    public static bool IsKeyText(string? text, int max) => text != null && text.Length <= max && KeyText.IsMatch(text);

    public void SetClientId(string? text)
    {
        ClientId = (text ?? "").Trim();
        var read = HospitalOf(ClientId);
        if (read.HasValue)
        {
            Hospital = read;
            HospitalFromClientId = true;
        }
        else if (HospitalFromClientId)
        {
            Hospital = null;
            HospitalFromClientId = false;
        }
        Result = null;
    }

    public void SetSecret(string? text)
    {
        Secret = (text ?? "").Trim();
        Result = null;
    }

    /// <summary>[고치기]·숫자 칸: 1 이상 int. 틀리면 번호 없음.</summary>
    public void SetHospitalText(string? text)
    {
        var value = (text ?? "").Trim();
        Hospital = HospitalText.IsMatch(value) && int.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out var number) ? number : (int?)null;
        HospitalFromClientId = false;
        Result = null;
    }

    /// <summary>[연결 시험]. 칸이 틀리면 부르지 않고 E-REVISIT-KEY.</summary>
    public RevisitTestResult Test(Func<RevisitCredentials, RevisitTestResult> test)
    {
        if (test == null) throw new ArgumentNullException(nameof(test));
        Result = CanTest ? test(new RevisitCredentials(ClientId, Secret, Hospital!.Value)) ?? RevisitTestResult.Failure(RevisitErrors.Failed) : RevisitTestResult.Failure(RevisitErrors.Key);
        return Result;
    }

    /// <summary>[저장]: 시험이 된 칸 값. 시험 전이면 InvalidOperationException(단추가 막혀 있어야 함).</summary>
    public RevisitWindowResult Save()
    {
        if (!CanSave) throw new InvalidOperationException("시험 전에는 저장하지 않는다");
        return new RevisitWindowResult { Saved = true, ClientId = ClientId, Secret = Secret, Hospital = Hospital, TestedAt = Result!.At };
    }
}
