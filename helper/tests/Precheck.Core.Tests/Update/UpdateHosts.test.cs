using System;
using Precheck.Core.Update;
using Xunit;

namespace Precheck.Core.Tests.Update;

/// <summary>
/// 새 판 읽기·받기가 가도 되는 곳(spec helper-direct AC-10808.4의 Core 부분, design.md 7.2): https + host 넷만, 넘겨주기 hop마다 같은 검사,
/// 넘겨주기 5번·알림 파일 64KB·zip 20MB. 실제 네트워크에는 붙지 않는다(주소 글자만 본다).
/// </summary>
public class UpdateHostsTests
{
    [Fact(DisplayName = "AC-10808.4 정한 값: 알림 파일 주소·넘겨주기 5번·알림 파일 64KB·zip 20MB·host 넷")]
    public void Constants()
    {
        Assert.Equal("https://n-medi.vercel.app/helper-update/latest.json", UpdateHosts.ManifestUrl);
        Assert.Equal(5, UpdateHosts.MaxRedirects);
        Assert.Equal(64 * 1024, UpdateHosts.ManifestMaxBytes);
        Assert.Equal(20 * 1024 * 1024, UpdateHosts.ZipMaxBytes);
        Assert.Equal(new[] { "n-medi.vercel.app", "github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com" }, UpdateHosts.Hosts);
        Assert.True(UpdateHosts.IsAllowed(UpdateHosts.ManifestUrl));
    }

    [Theory(DisplayName = "AC-10808.4 https이고 host가 넷 가운데 하나(기본 번호 443)면 간다")]
    [InlineData("https://n-medi.vercel.app/helper-update/latest.json")]
    [InlineData("https://github.com/seoseungkwan/seoseungkwanapp/releases/download/helper-v0.19.1/precheck-helper-0.19.1.zip")]
    [InlineData("https://objects.githubusercontent.com/github-production-release-asset/1?X-Amz-Signature=abc")]
    [InlineData("https://release-assets.githubusercontent.com/github-production-release-asset/1?sp=r&sig=abc")]
    [InlineData("https://GitHub.com/a")]
    [InlineData("https://github.com:443/a")]
    public void Allows(string url)
    {
        Assert.True(UpdateHosts.IsAllowed(url));
        Assert.True(UpdateHosts.IsAllowed(new Uri(url)));
    }

    [Theory(DisplayName = "AC-10808.4 https가 아니거나 host가 넷 밖이거나(닮은 이름·하위 이름·IP·끝 점) 다른 번호·사용자 정보가 있으면 멈춘다")]
    [InlineData("http://github.com/a")]
    [InlineData("ftp://github.com/a")]
    [InlineData("file:///C:/a.zip")]
    [InlineData("https://evil.example/a")]
    [InlineData("https://github.com.evil.example/a")]
    [InlineData("https://evilgithub.com/a")]
    [InlineData("https://www.github.com/a")]
    [InlineData("https://raw.githubusercontent.com/a")]
    [InlineData("https://vercel.app/a")]
    [InlineData("https://seoseungkwanapp.vercel.app/helper-update/latest.json")]
    [InlineData("https://github.com./a")]
    [InlineData("https://github.com:8443/a")]
    [InlineData("https://user:pw@github.com/a")]
    [InlineData("https://github.com@evil.example/a")]
    [InlineData("https://140.82.112.3/a")]
    [InlineData("https://[::1]/a")]
    [InlineData("/helper-update/latest.json")]
    [InlineData("github.com/a")]
    [InlineData("")]
    [InlineData(null)]
    public void Refuses(string? url)
    {
        Assert.False(UpdateHosts.IsAllowed(url));
        if (url != null && Uri.TryCreate(url, UriKind.Absolute, out var uri)) Assert.False(UpdateHosts.IsAllowed(uri));
    }

    [Fact(DisplayName = "AC-10808.4 null Uri·상대 Uri는 멈춘다")]
    public void RefusesUriObjects()
    {
        Assert.False(UpdateHosts.IsAllowed((Uri?)null));
        Assert.False(UpdateHosts.IsAllowed(new Uri("/a", UriKind.Relative)));
    }

    [Theory(DisplayName = "AC-10808.4 넘겨주기 Location은 지금 주소에 맞춰 풀고(상대 주소 포함) 그 hop도 같은 검사를 한다")]
    [InlineData("https://objects.githubusercontent.com/x/y?sig=1", "https://objects.githubusercontent.com/x/y?sig=1")]
    [InlineData("https://release-assets.githubusercontent.com/x", "https://release-assets.githubusercontent.com/x")]
    [InlineData("/seoseungkwan/seoseungkwanapp/x.zip", "https://github.com/seoseungkwan/seoseungkwanapp/x.zip")]
    [InlineData("other.zip", "https://github.com/seoseungkwan/seoseungkwanapp/releases/download/helper-v0.19.1/other.zip")]
    public void RedirectAllowed(string location, string expected)
    {
        var from = new Uri("https://github.com/seoseungkwan/seoseungkwanapp/releases/download/helper-v0.19.1/precheck-helper-0.19.1.zip");
        var next = UpdateHosts.Redirect(from, location);
        Assert.NotNull(next);
        Assert.Equal(expected, next!.AbsoluteUri);
    }

    [Theory(DisplayName = "AC-10808.4 넘겨주기가 https 아님·다른 host·scheme 없는 //host·빈 값이면 멈춘다(null)")]
    [InlineData("http://objects.githubusercontent.com/x")]
    [InlineData("https://evil.example/x")]
    [InlineData("//evil.example/x")]
    [InlineData("https://github.com:8443/x")]
    [InlineData("")]
    [InlineData(" ")]
    [InlineData(null)]
    public void RedirectRefused(string? location)
    {
        var from = new Uri("https://github.com/seoseungkwan/seoseungkwanapp/releases/download/helper-v0.19.1/precheck-helper-0.19.1.zip");
        Assert.Null(UpdateHosts.Redirect(from, location));
    }

    [Fact(DisplayName = "AC-10808.4 출발 주소가 허용 밖이면 넘겨주기도 멈춘다")]
    public void RedirectFromRefused()
    {
        Assert.Null(UpdateHosts.Redirect(new Uri("http://github.com/a"), "https://github.com/b"));
        Assert.Null(UpdateHosts.Redirect(null, "https://github.com/b"));
    }
}
