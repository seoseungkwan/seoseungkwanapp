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
/// 이 윈도 사용자만 풀 수 있게 잠가 두고(IProtector), 원문은 조용한 올리기가 도는 동안의 'read'에만 준다. 기록 · 오류에는 싣지 않는다.
/// </summary>
public sealed class UploadKeyStore
{
    public const string FileName = "upload-key.dat";
    public const string State = "state";
    public const string Read = "read";

    /// <summary>DPAPI 구분자(비밀이 아니다: 다른 저장 파일의 값과 섞이지 않게).</summary>
    public static readonly byte[] EntropyBytes = Encoding.UTF8.GetBytes("Seoseungkwan PrecheckHelper Upload.key.v1");

    private const long MaxBytes = 64 * 1024;
    private static readonly Regex KeyShape = new Regex(@"^[0-9a-f]{64}\z", RegexOptions.CultureInvariant);

    private readonly RevisitFile file;
    private readonly QuietGate gate;

    public UploadKeyStore(string directory, IProtector protector, QuietGate gate)
    {
        file = new RevisitFile(directory, FileName, protector, MaxBytes);
        this.gate = gate ?? throw new ArgumentNullException(nameof(gate));
    }

    /// <summary>풀 수 있는 열쇠가 있나.</summary>
    public bool HasKey => Load() != null;

    /// <summary>
    /// bit.check의 uploadKey 답. state = 저장된 열쇠의 SHA-256, read = 문이 열려 있을 때만 열쇠, 그 밖(64자리 16진수) = 저장하고 그 SHA-256.
    /// 없으면 빈 글자. 저장 자리를 읽거나 쓰지 못하면 E-STORE-FAILED.
    /// </summary>
    public string Answer(string ask)
    {
        if (ask == State) return Load() is string saved ? Hash(saved) : "";
        if (ask == Read) return gate.TryRead() ? Load() ?? "" : "";
        if (!KeyShape.IsMatch(ask)) throw new ArgumentException("열쇠 모양이 아니다", nameof(ask));
        file.TrySave(JsonSerializer.SerializeToUtf8Bytes(new { v = 1, key = ask }));
        return Hash(ask);
    }

    private string? Load() => file.Load(root =>
        root.ValueKind == JsonValueKind.Object && root.TryGetProperty("key", out var key) && key.ValueKind == JsonValueKind.String
        && key.GetString() is string text && KeyShape.IsMatch(text)
            ? text
            : null);

    private static string Hash(string key)
    {
        using var sha = SHA256.Create();
        return string.Concat(sha.ComputeHash(Encoding.UTF8.GetBytes(key)).Select(b => b.ToString("x2")));
    }
}
