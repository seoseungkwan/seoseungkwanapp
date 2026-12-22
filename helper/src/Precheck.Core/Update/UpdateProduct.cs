using System;
using System.Collections.Generic;

namespace Precheck.Core.Update;

/// <summary>
/// 새 판 이름표(spec uis-helper REQ-18116, design.md 8절): 같은 새 판 코드를 쓰는 두 도우미가 섞이지 않게, 알림 파일 주소 · 릴리스 주소 · zip 이름 ·
/// 꼭 있어야 하는 exe를 묶는다. 허용 host · 크기 한도 · 서명 열쇠는 둘이 같다. 이름표를 주지 않는 자리는 모두 비트 도우미다.
/// </summary>
public sealed class UpdateProduct
{
    /// <summary>비트 도우미(청구 사전점검 도우미). 값은 예전 그대로다.</summary>
    public static readonly UpdateProduct Bit = new UpdateProduct(
        UpdateHosts.ManifestUrl, UpdateManifest.ReleasePrefix, "precheck-helper-", PackageCheck.MainExe);

    /// <summary>의사랑 도우미(helper/src/ErpAuto.*). 일꾼과 트레이가 모두 있어야 한다.</summary>
    public static readonly UpdateProduct Uis = new UpdateProduct(
        "https://n-medi.vercel.app/uis-helper-update/latest.json",
        "https://github.com/seoseungkwan/seoseungkwanapp/releases/download/uis-helper-v",
        "uis-helper-", "ErpAutoAgent.exe", "ErpAuto.exe");

    private readonly string releasePrefix;
    private readonly string zipPrefix;

    private UpdateProduct(string manifestUrl, string releasePrefix, string zipPrefix, params string[] mainExes)
    {
        ManifestUrl = manifestUrl;
        this.releasePrefix = releasePrefix;
        this.zipPrefix = zipPrefix;
        MainExes = Array.AsReadOnly(mainExes);
    }

    /// <summary>새 판 알림 파일(사이트).</summary>
    public string ManifestUrl { get; }

    /// <summary>zip의 app/ 아래 꼭 있어야 하는 실행 파일.</summary>
    public IReadOnlyList<string> MainExes { get; }

    /// <summary>판 X.Y.Z의 릴리스 zip 주소.</summary>
    public string ZipUrl(string version) => releasePrefix + version + "/" + zipPrefix + version + ".zip";
}
