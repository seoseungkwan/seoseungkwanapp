using System;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Precheck.Core.Bit;
using Precheck.Core.Revisit;
using Precheck.Core.Store;

namespace Precheck.Core.Quiet;

/// <summary>
/// 올리기 열쇠 하나(spec quiet-upload REQ-18203, <c>data\upload-key.dat</c>). 숫자 올리기만 되는 열쇠라 로그인 정보가 아니다.
/// 이 윈도 사용자만 풀 수 있게 잠가 두고(IProtector), 원문은 조용한 올리기가 도는 동안 도우미가 켠 브라우저의 'read'에만 준다. 기록 · 오류에는 싣지 않는다.
/// 열쇠는 맡길 때의 등록(owner — 비트면 HospitalRegistration.ProfileId)에 묶인다: 등록이 바뀌면 없는 열쇠다(새 병원 숫자가 옛 병원으로 가지 않게, AC-18203.6).
/// </summary>
public sealed class UploadKeyStore
{
    public const string FileName = "upload-key.dat";
    public const string State = "state";
    public const string Read = "read";
    public const string Done = "done";

    /// <summary>read의 답: 이 등록의 열쇠가 없다. 조용한 쪽은 이 답에 병원을 알아보고 새 열쇠를 맡긴다(AC-18207.6).</summary>
    public const string None = "none";

    /// <summary>DPAPI 구분자(비밀이 아니다: 다른 저장 파일의 값과 섞이지 않게).</summary>
    public static readonly byte[] EntropyBytes = Encoding.UTF8.GetBytes("Seoseungkwan PrecheckHelper Upload.key.v1");

    private const long MaxBytes = 64 * 1024;
    private static readonly Regex KeyShape = new Regex(@"^[0-9a-f]{64}\z", RegexOptions.CultureInvariant);

    private readonly RevisitFile file;
    private readonly QuietGate gate;
    private readonly bool quietLink;

    /// <param name="quietLink">묻는 연결이 도우미가 켠 조용한 브라우저의 것인가(창구가 가린다, HostSignal.QuietStop). read · done은 이때만 듣는다.</param>
    public UploadKeyStore(string directory, IProtector protector, QuietGate gate, bool quietLink)
    {
        this.quietLink = quietLink;
        file = new RevisitFile(directory, FileName, protector, MaxBytes);
        this.gate = gate ?? throw new ArgumentNullException(nameof(gate));
    }

    /// <summary>이 등록의 풀 수 있는 열쇠가 있나.</summary>
    public bool Has(string? owner) => Load(owner) != null;

    /// <summary>
    /// bit.check의 uploadKey 답. state = 저장된 열쇠의 SHA-256, read = 조용한 연결이고 문이 열려 있을 때만 열쇠(이 등록의 것이 없으면 none), done = 그때 끝까지 했다고 적음(빈 글자),
    /// 그 밖(64자리 16진수) = 지금 등록에 묶어 저장하고 그 SHA-256. 열쇠나 등록이 없으면 빈 글자. 저장 자리를 읽거나 쓰지 못하면 E-STORE-FAILED.
    /// </summary>
    /// <param name="owner">지금 등록의 번호. 등록이 없으면 null.</param>
    public string Answer(string ask, string? owner)
    {
        if (ask == State) return Load(owner) is string saved ? Hash(saved) : "";
        if (ask == Read) return quietLink && gate.TryRead() && owner != null ? Load(owner) ?? None : "";
        if (ask == Done)
        {
            if (quietLink) gate.MarkDone();
            return "";
        }
        if (!KeyShape.IsMatch(ask)) throw new ArgumentException("열쇠 모양이 아니다", nameof(ask));
        if (owner == null) return "";
        file.TrySave(JsonSerializer.SerializeToUtf8Bytes(new { v = 1, key = ask, owner }));
        return Hash(ask);
    }

    private string? Load(string? owner) => owner == null ? null : file.Load(root =>
        RevisitFile.Text(root, "key", out var key) && KeyShape.IsMatch(key) && RevisitFile.Text(root, "owner", out var saved) && saved == owner ? key : null);

    private static string Hash(string key)
    {
        using var sha = SHA256.Create();
        return string.Concat(sha.ComputeHash(Encoding.UTF8.GetBytes(key)).Select(b => b.ToString("x2")));
    }
}
