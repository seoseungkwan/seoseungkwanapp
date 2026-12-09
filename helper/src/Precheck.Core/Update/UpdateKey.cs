using System;
using System.Security.Cryptography;

namespace Precheck.Core.Update;

/// <summary>
/// 새 판 서명을 확인하는 공개 열쇠(spec helper-direct AC-10809.2, design.md 7.1): RSA 3072, 서명은 RSA-SHA256(PKCS#1 v1.5).
/// 짝인 비밀 열쇠는 GitHub 저장소 비밀값 <c>HELPER_SIGN_KEY</c>에만 있고, 판 낼 때(.github/workflows/helper.yml) zip에 서명한다.
/// 여기에는 공개 칸(n·e)만 둔다. 열쇠를 바꾸면 새 열쇠를 넣은 판을 의원 PC에 손으로 한 번 더 설치해야 한다(design.md 9절).
/// </summary>
public static class UpdateKey
{
    /// <summary>n(모듈러스, 큰 쪽 먼저 384바이트)의 base64. 판 내기 단계가 이 글자를 읽어 서명을 다시 확인한다.</summary>
    public const string ModulusBase64 =
        "xhg5nCjw1wJGPCah0Da/v3WPSdlJk2KKOEWWHYC8hAlTKuVFP/L9ghD6S8z1nClMaiBrGYLbxqZHZ2Ro1Wkc5o2B9FK8YRzRCEFFwXhawOPsgQ9NL/OIyh5hf2iEXoiLlpEiol3LlGPCRfY4eKDIrSosoFu6DTd5ftCNQi8WFdXj8TveDNfo+2TMNwKWtV12nUQZzCB9iJbgaSt/bCqjboPfTdSb7JZDqG2e7/uQ5SmH36cWGbQrJT8coc56NOQboh7fNN2Aujoyb8DgjY0AtXcM98VIzHm/JjpRTulZVuDE6ENHdaOxIeYiJxTIdpN8tMXUGJLMuJ+ktb2e63F6tbQl4auZq+JmP5gykjrODZ3TtmBtfbM9NEsH6C75aQKrPPyZjnbl5lTqzbZNXD6vNtuzbLdA1zTDuu/MjVy6CRW1pOPeksd6iZ59zowKp0eXgVEIeJKK/J6M90yVRK4/LQxf+hGclziX3x3ADkC0pD8lnF2L3HqRG3z1i8MIWwWx";

    /// <summary>e(공개 지수 65537)의 base64.</summary>
    public const string ExponentBase64 = "AQAB";

    /// <summary>공개 열쇠. 꺼낼 때마다 새 배열이다(<see cref="PackageCheck.Verify"/>에 넘긴다).</summary>
    public static RSAParameters PublicKey() => new RSAParameters
    {
        Modulus = Convert.FromBase64String(ModulusBase64),
        Exponent = Convert.FromBase64String(ExponentBase64),
    };
}
