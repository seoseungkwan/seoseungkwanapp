using System;
using System.Globalization;
using System.Text.RegularExpressions;

namespace Precheck.Core.Revisit;

/// <summary>
/// 도우미가 붙는 바깥 주소는 https://api.re-visit.kr(기본 포트)의 정해 둔 경로 넷뿐이다(spec revisit-sync AC-9712.5, design.md 3-10).
/// 주소는 여기서만 만들고, 보내기 직전(RevisitApi · Windows 통로)마다 IsAllowed로 다시 본다. Uri로 풀지 않고 글자 그대로 본다
/// (../ 같은 점 조각이 풀려 다른 경로가 되는 것을 막는다).
/// </summary>
public static class RevisitUrls
{
    public const string Host = "api.re-visit.kr";

    public const string Base = "https://" + Host;

    public const string TokenPath = "/v1/open-api/auth/token";

    public const string Token = Base + TokenPath;

    /// <summary>연결 시험이 GET으로 보는 없는 job(design.md 4-6). 환자를 보내지 않는다.</summary>
    public const string PingJob = "ssk-ping-0";

    private const string Scheme = "https://";

    private static readonly Regex PathShape = new Regex(
        "^/v1/open-api/(?:auth/token|hospitals/[1-9][0-9]{0,9}/chart-sync/jobs(?:/[A-Za-z0-9_-][A-Za-z0-9._:-]{0,127})?)\\z",
        RegexOptions.CultureInvariant);

    private static readonly Regex JobShape = new Regex("^[A-Za-z0-9_-][A-Za-z0-9._:-]{0,127}\\z", RegexOptions.CultureInvariant);

    /// <summary>POST …/hospitals/{병원}/chart-sync/jobs.</summary>
    public static string Jobs(int hospital)
    {
        if (hospital < 1) throw new ArgumentOutOfRangeException(nameof(hospital));
        return Base + "/v1/open-api/hospitals/" + hospital.ToString(CultureInfo.InvariantCulture) + "/chart-sync/jobs";
    }

    /// <summary>GET …/chart-sync/jobs/{jobId}. jobId 꼴이 틀리면 RevisitException(E-REVISIT-FAILED).</summary>
    public static string Job(int hospital, string? jobId)
    {
        if (!IsJobId(jobId)) throw new RevisitException(RevisitErrors.Failed);
        return Jobs(hospital) + "/" + jobId;
    }

    /// <summary>연결 시험 주소(없는 job).</summary>
    public static string Ping(int hospital) => Job(hospital, PingJob);

    /// <summary>리비짓 답의 jobId가 경로 한 조각으로만 쓰일 글자인가(/·?·%·.. 시작 없음, 128자 이하).</summary>
    public static bool IsJobId(string? jobId) => jobId != null && JobShape.IsMatch(jobId);

    /// <summary>https · api.re-visit.kr(대소문자 무관) · 포트 없음 또는 443 · 사용자 정보·물음표·# 없음 · 정해 둔 경로.</summary>
    public static bool IsAllowed(string? url)
    {
        if (url == null || !url.StartsWith(Scheme, StringComparison.Ordinal)) return false;
        var rest = url.Substring(Scheme.Length);
        var slash = rest.IndexOf('/');
        if (slash <= 0) return false;
        var authority = rest.Substring(0, slash);
        if (!string.Equals(authority, Host, StringComparison.OrdinalIgnoreCase)
            && !string.Equals(authority, Host + ":443", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }
        return PathShape.IsMatch(rest.Substring(slash));
    }
}
