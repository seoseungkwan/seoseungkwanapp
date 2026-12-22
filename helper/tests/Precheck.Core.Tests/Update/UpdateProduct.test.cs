using System;
using System.Collections.Generic;
using System.Text;
using Precheck.Core.Update;
using Xunit;

namespace Precheck.Core.Tests.Update;

/// <summary>
/// 새 판 이름표(spec uis-helper AC-18116.1 · .2, design.md 8절): 비트 도우미와 의사랑 도우미의 알림 주소 · 릴리스 주소 · zip 이름 · 주 exe.
/// 값은 규칙을 코드에서 가져오지 않고 글로 적는다. 열쇠 · zip은 지어낸 것이다.
/// </summary>
public class UpdateProductTests
{
    private const string Site = "https://n-medi.vercel.app/";
    private const string Releases = "https://github.com/seoseungkwan/seoseungkwanapp/releases/download/";
    private static readonly string Sha = new string('a', 64);

    private static byte[] Json(string version, string url) => Encoding.UTF8.GetBytes(UpdateFake.Json(version, url, Sha, "QUJD"));

    [Fact(DisplayName = "AC-18116.2 비트 도우미 이름표는 지금 주소 · 이름 그대로고, 이름표를 주지 않으면 비트 도우미다")]
    public void BitIsUnchanged()
    {
        Assert.Equal(Site + "helper-update/latest.json", UpdateProduct.Bit.ManifestUrl);
        Assert.Equal(UpdateHosts.ManifestUrl, UpdateProduct.Bit.ManifestUrl);
        Assert.Equal(Releases + "helper-v0.29.0/precheck-helper-0.29.0.zip", UpdateProduct.Bit.ZipUrl("0.29.0"));
        Assert.Equal(UpdateManifest.ZipUrl("0.29.0"), UpdateProduct.Bit.ZipUrl("0.29.0"));
        Assert.Equal(new[] { "PrecheckHelper.exe" }, UpdateProduct.Bit.MainExes);
        Assert.NotNull(UpdateManifest.Parse(Json("0.29.0", UpdateManifest.ZipUrl("0.29.0"))));
    }

    [Fact(DisplayName = "AC-18116.1 의사랑 도우미: 알림 파일 /uis-helper-update/latest.json · 태그 uis-helper-vX.Y.Z · zip uis-helper-X.Y.Z.zip · 주 exe 둘")]
    public void UisNames()
    {
        Assert.Equal(Site + "uis-helper-update/latest.json", UpdateProduct.Uis.ManifestUrl);
        Assert.Equal(Releases + "uis-helper-v1.2.0/uis-helper-1.2.0.zip", UpdateProduct.Uis.ZipUrl("1.2.0"));
        Assert.Equal(new[] { "ErpAutoAgent.exe", "ErpAuto.exe" }, UpdateProduct.Uis.MainExes);
        Assert.True(UpdateHosts.IsAllowed(UpdateProduct.Uis.ManifestUrl));
        Assert.True(UpdateHosts.IsAllowed(UpdateProduct.Uis.ZipUrl("1.2.0")));
    }

    [Fact(DisplayName = "AC-18116.1 서로의 알림 파일은 받지 않는다(주소가 그 도우미 것이 아니면 null)")]
    public void ManifestsDoNotMix()
    {
        var bit = Json("1.2.0", UpdateProduct.Bit.ZipUrl("1.2.0"));
        var uis = Json("1.2.0", UpdateProduct.Uis.ZipUrl("1.2.0"));
        Assert.NotNull(UpdateManifest.Parse(uis, UpdateProduct.Uis));
        Assert.Null(UpdateManifest.Parse(bit, UpdateProduct.Uis));
        Assert.Null(UpdateManifest.Parse(uis));
    }

    [Fact(DisplayName = "AC-18116.1 서명이 맞아도 다른 도우미의 zip이면 E-UPDATE-ZIP이다(주 exe가 모두 있어야 함)")]
    public void PackagesDoNotMix()
    {
        string? Check(UpdateProduct product, params string[] names)
        {
            var entries = new List<KeyValuePair<string, byte[]?>>();
            foreach (var name in names) entries.Add(UpdateFake.E("app/" + name, UpdateFake.B("MZ " + name)));
            var zip = UpdateFake.Zip(entries);
            var manifest = UpdateManifest.Of("1.2.0", UpdateFake.Sha256Hex(zip), Convert.ToBase64String(UpdateFake.Sign(zip)), product);
            return PackageCheck.Verify(zip, manifest, UpdateFake.PublicKey, product).Code;
        }

        Assert.Null(Check(UpdateProduct.Uis, "ErpAuto.exe", "ErpAutoAgent.exe", "ErpAuto.Core.dll"));
        Assert.Null(Check(UpdateProduct.Bit, "PrecheckHelper.exe"));
        Assert.Equal(UpdateErrors.Zip, Check(UpdateProduct.Uis, "PrecheckHelper.exe"));
        Assert.Equal(UpdateErrors.Zip, Check(UpdateProduct.Uis, "ErpAuto.exe"));
        Assert.Equal(UpdateErrors.Zip, Check(UpdateProduct.Bit, "ErpAuto.exe", "ErpAutoAgent.exe"));
    }

    [Theory(DisplayName = "AC-18116.1 관으로 온 판 · 해시 · 서명 글자도 알림 파일과 같은 규칙으로 본다")]
    [InlineData("1.2", null, null)]
    [InlineData("v1.2.0", null, null)]
    [InlineData("1.2.0", "AAAA", null)]
    [InlineData("1.2.0", null, "QU JD")]
    [InlineData("1.2.0", null, "")]
    public void OfRefusesBadShapes(string version, string? sha, string? sig)
    {
        Assert.NotNull(UpdateManifest.Of("1.2.0", Sha, "QUJD", UpdateProduct.Uis));
        Assert.Null(UpdateManifest.Of(version, sha ?? Sha, sig ?? "QUJD", UpdateProduct.Uis));
    }
}
