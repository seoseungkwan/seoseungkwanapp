using System;
using Precheck.Core.Update;

namespace Precheck.Windows.Update;

/// <summary>
/// 새 판 알림 파일 · zip 받기(spec helper-direct AC-10808.4, design.md 7.2). 처음 주소와 넘겨주기 hop마다 <see cref="UpdateHosts"/>로 검사하고
/// (https · 허용 host 넷 · 기본 번호 · 사용자 정보 없음), 검사한 그 Uri로만 관에 넘긴다. 넘겨주기(301·302·303·307·308)는 다섯 번까지 따라가고
/// 여섯 번째에서 멈춘다. 알림 파일은 64KB, zip은 20MB까지. 200도 넘겨주기도 아닌 답은 E-UPDATE-NET.
/// </summary>
public sealed class UpdateDownloader
{
    private readonly IUpdateTransport transport;
    private readonly UpdateProduct product;

    /// <param name="product">어느 도우미의 새 판인가. 없으면 비트 도우미</param>
    public UpdateDownloader(IUpdateTransport transport, UpdateProduct? product = null)
    {
        this.transport = transport ?? throw new ArgumentNullException(nameof(transport));
        this.product = product ?? UpdateProduct.Bit;
    }

    /// <summary>알림 파일(비트 도우미는 https://n-medi.vercel.app/helper-update/latest.json) 바이트.</summary>
    public byte[] Manifest() => Fetch(product.ManifestUrl, UpdateHosts.ManifestMaxBytes);

    /// <summary>알림 파일이 가리키는 zip 바이트(검사는 PackageCheck.Verify가 한다).</summary>
    public byte[] Zip(UpdateManifest manifest)
    {
        if (manifest == null) throw new ArgumentNullException(nameof(manifest));
        return Fetch(manifest.Url, UpdateHosts.ZipMaxBytes);
    }

    /// <summary>주소 하나를 넘겨주기를 손으로 따라가며 받는다. 실패면 <see cref="UpdateFetchException"/>.</summary>
    public byte[] Fetch(string url, int maxBytes)
    {
        if (maxBytes <= 0) throw new ArgumentOutOfRangeException(nameof(maxBytes));
        if (url == null || !Uri.TryCreate(url, UriKind.Absolute, out var uri) || !UpdateHosts.IsAllowed(uri))
        {
            throw new UpdateFetchException(UpdateRunErrors.Host);
        }

        for (var redirects = 0; ; redirects++)
        {
            var reply = transport.Get(uri, maxBytes);
            if (reply.Status == 200)
            {
                if (reply.Body.Length > maxBytes) throw new UpdateFetchException(UpdateRunErrors.Size);
                return reply.Body;
            }
            if (!IsRedirect(reply.Status)) throw new UpdateFetchException(UpdateRunErrors.Net);
            if (redirects >= UpdateHosts.MaxRedirects) throw new UpdateFetchException(UpdateRunErrors.Host);
            uri = UpdateHosts.Redirect(uri, reply.Location) ?? throw new UpdateFetchException(UpdateRunErrors.Host);
        }
    }

    private static bool IsRedirect(int status) => status == 301 || status == 302 || status == 303 || status == 307 || status == 308;
}
