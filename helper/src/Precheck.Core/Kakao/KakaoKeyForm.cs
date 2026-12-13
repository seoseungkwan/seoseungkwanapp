using System;
using System.Globalization;
using System.Linq;

namespace Precheck.Core.Kakao;

/// <summary>열쇠 넣기 창 글(spec kakao-alimtalk AC-11313.1). Windows KakaoKeyWindow(TASK-9)가 그대로 쓴다.</summary>
public static class KakaoPrompt
{
    public const string Title = "솔라피 열쇠 넣기 — 서승관 비트 도우미";
    public const int Width = 600;
    public const string Font = "맑은 고딕";

    // 허용 IP·권한: https://solapi.com/developers/api/authority · https://solapi.com/updates/updates-202611 (2026-12-12 확인)
    public const string Intro =
        "솔라피의 API Key 화면에서 만든 열쇠 두 개와 보내는 번호 · 시험 번호를 넣어 주세요. 열쇠는 이 PC에만 잠가 두고 웹앱 · 서버로 보내지 않아요.\n"
        + "카톡만 보낼 열쇠면 보내는 번호를 비워 두세요. 문자까지 보낼 열쇠면 허용 IP에 이 PC 인터넷 주소를 꼭 넣어 주세요.";

    public const string ApiKeyLabel = "API Key (열쇠)";
    public const string SecretLabel = "API Secret (비밀 열쇠 · 가려서 보여요)";
    public const string SenderLabel = "보내는 번호 (문자까지 보낼 때만)";
    public const string TestLabel = "시험 번호 (휴대폰 · 시험 문자는 이 번호로만 가요)";
    public const string TestButton = "시험";
    public const string SaveButton = "저장";
    public const string CancelButton = "취소";

    public const string Untested = "아직 시험하지 않았어요. 시험이 되어야 저장할 수 있어요.";
    public const string Incomplete = "✗ 칸을 바르게 채워 주세요. 시험 번호는 010으로 시작하는 휴대폰이어야 해요. 보내는 번호만 비워 둘 수 있어요.";
    public const string Testing = "시험 중…";
    public const string Note = "시험은 솔라피에 남은 돈을 읽어 보기만 해요. 문자는 보내지 않아요. 10분 동안 아무것도 안 하면 창이 저절로 닫혀요.";

    public static readonly TimeSpan Timeout = TimeSpan.FromMinutes(10);

    private static readonly TimeSpan Korea = TimeSpan.FromHours(9);

    /// <summary>시험 결과 줄(창 안에만, 웹에는 가지 않음). 열쇠·번호를 싣지 않는다.</summary>
    public static string TestLine(KakaoTestResult? result)
    {
        if (result == null) return Untested;
        if (result.Ok)
        {
            var at = (result.At ?? DateTimeOffset.MinValue).ToOffset(Korea).ToString("HH:mm", CultureInfo.InvariantCulture);
            var won = Math.Floor(result.Balance ?? 0).ToString("#,0", CultureInfo.InvariantCulture);
            return "✓ 솔라피에 연결됐어요 — 남은 돈 " + won + "원 (" + at + ")";
        }
        switch (result.Code)
        {
            case KakaoErrors.Key: return "✗ 솔라피가 열쇠를 받지 않았어요. 열쇠 두 개를 다시 붙여 넣고, 솔라피에서 허용 IP와 열쇠 권한을 봐 주세요.";
            case KakaoErrors.Net: return "✗ 솔라피에 닿지 못했어요. 인터넷 연결을 보고 다시 눌러 주세요.";
            default: return "✗ 솔라피가 답을 제대로 주지 않았어요. 이 PC 시계가 맞는지 보고 잠시 뒤 다시 눌러 주세요.";
        }
    }
}

/// <summary>
/// 열쇠 넣기 창의 칸 논리(spec kakao-alimtalk AC-11313.1·11323.2): API 열쇠·비밀 열쇠·보내는 번호(비우면 카톡만)·시험 번호(휴대폰 꼴만) 칸, [시험](남은 돈 읽기), [저장](시험 전 막힘).
/// 칸 값을 바꾸면 시험 결과가 지워져 [저장]이 다시 막힌다. 붙여 넣은 값의 앞뒤 빈칸·줄바꿈과 번호의 줄표·빈칸은 뺀다.
/// </summary>
public sealed class KakaoKeyForm
{
    public const int MaxKey = 200;

    private bool refused;

    public string ApiKey { get; private set; } = "";

    public string Secret { get; private set; } = "";

    public string Sender { get; private set; } = "";

    public string Test { get; private set; } = "";

    /// <summary>마지막 [시험] 결과. 칸을 바꾸면 null.</summary>
    public KakaoTestResult? Result { get; private set; }

    public string StatusLine => refused ? KakaoPrompt.Incomplete : KakaoPrompt.TestLine(Result);

    public bool CanTest => SolapiAuth.IsKeyText(ApiKey, MaxKey) && SolapiAuth.IsKeyText(Secret, MaxKey) && KakaoPhones.IsSenderOrNone(Sender) && KakaoPhones.IsMobile(Test);

    public bool CanSave => Result != null && Result.Ok && Result.At.HasValue && CanTest;

    public void SetApiKey(string? text)
    {
        ApiKey = (text ?? "").Trim();
        Edited();
    }

    public void SetSecret(string? text)
    {
        Secret = (text ?? "").Trim();
        Edited();
    }

    public void SetSender(string? text)
    {
        Sender = Number(text);
        Edited();
    }

    public void SetTest(string? text)
    {
        Test = Number(text);
        Edited();
    }

    /// <summary>[시험]. 칸이 틀리면 솔라피를 부르지 않는다.</summary>
    public KakaoTestResult Try(Func<SolapiCredentials, KakaoTestResult> test)
    {
        if (test == null) throw new ArgumentNullException(nameof(test));
        refused = !CanTest;
        Result = refused ? KakaoTestResult.Failure(KakaoErrors.Key) : test(new SolapiCredentials(ApiKey, Secret)) ?? KakaoTestResult.Failure(KakaoErrors.Failed);
        return Result;
    }

    /// <summary>[저장]: 시험이 된 칸 값. 시험 전이면 InvalidOperationException(단추가 막혀 있어야 함).</summary>
    public KakaoWindowResult Save()
    {
        if (!CanSave) throw new InvalidOperationException("시험 전에는 저장하지 않는다");
        return new KakaoWindowResult { Saved = true, ApiKey = ApiKey, Secret = Secret, Sender = Sender, Test = Test, TestedAt = Result!.At };
    }

    private static string Number(string? text) => new string((text ?? "").Where(c => c != '-' && !char.IsWhiteSpace(c)).ToArray());

    private void Edited()
    {
        Result = null;
        refused = false;
    }
}
