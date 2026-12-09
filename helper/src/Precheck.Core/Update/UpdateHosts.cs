using System;
using System.Collections.Generic;

namespace Precheck.Core.Update;

/// <summary>
/// 새 판 읽기·받기가 가도 되는 곳과 한도(spec helper-direct AC-10808.4, design.md 7.2). 받는 쪽(Windows UpdateDownloader)은
/// 처음 주소와 넘겨주기 hop마다 <see cref="IsAllowed(Uri?)"/>를 보고, 검사한 그 Uri 객체로만 연결한다(글자로 다시 만들지 않는다).
/// </summary>
public static class UpdateHosts
{
    /// <summary>새 판 알림 파일(사이트 public/helper-update/latest.json).</summary>
    public const string ManifestUrl = "https://n-medi.vercel.app/helper-update/latest.json";

    /// <summary>넘겨주기(3xx)는 이만큼까지 따라간다. 넘으면 멈춘다.</summary>
    public const int MaxRedirects = 5;

    /// <summary>알림 파일 크기 한도.</summary>
    public const int ManifestMaxBytes = 64 * 1024;

    /// <summary>새 판 zip 크기 한도.</summary>
    public const int ZipMaxBytes = 20 * 1024 * 1024;

    /// <summary>
    /// 갈 수 있는 host 넷: 사이트(알림 파일), github 릴리스 주소, github이 넘겨주는 파일 저장소 둘. 하위 이름·닮은 이름은 받지 않는다.
    /// </summary>
    public static IReadOnlyList<string> Hosts { get; } = Array.AsReadOnly(new[]
    {
        "n-medi.vercel.app",
        "github.com",
        "objects.githubusercontent.com",
        "release-assets.githubusercontent.com",
    });

    /// <summary>주소 글자가 허용된 곳인가(절대 주소만).</summary>
    public static bool IsAllowed(string? url) =>
        url != null && Uri.TryCreate(url, UriKind.Absolute, out var uri) && IsAllowed(uri);

    /// <summary>https · 기본 번호(443) · 사용자 정보 없음 · host가 넷 가운데 하나(DNS 이름, 끝 점 없음)일 때만 true.</summary>
    public static bool IsAllowed(Uri? uri)
    {
        if (uri == null || !uri.IsAbsoluteUri) return false;
        if (!string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.Ordinal)) return false;
        if (!uri.IsDefaultPort || uri.UserInfo.Length != 0) return false;
        if (uri.HostNameType != UriHostNameType.Dns) return false;
        var host = uri.Host;
        foreach (var allowed in Hosts)
        {
            if (string.Equals(host, allowed, StringComparison.OrdinalIgnoreCase)) return true;
        }
        return false;
    }

    /// <summary>
    /// 넘겨주기 한 hop: Location을 지금 주소(from)에 맞춰 풀고(상대 주소 포함) 출발·도착 둘 다 허용된 곳이면 도착 주소, 아니면 null(멈춤).
    /// 몇 번째 hop인지는 받는 쪽이 <see cref="MaxRedirects"/>로 센다.
    /// </summary>
    public static Uri? Redirect(Uri? from, string? location)
    {
        if (!IsAllowed(from) || location == null || location.Trim().Length == 0) return null;
        if (!Uri.TryCreate(from, location, out var next)) return null;
        return IsAllowed(next) ? next : null;
    }
}
