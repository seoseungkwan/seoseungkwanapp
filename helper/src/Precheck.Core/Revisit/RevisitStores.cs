using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.RegularExpressions;
using Precheck.Core.Bit;
using Precheck.Core.Registration;
using Precheck.Core.Store;

namespace Precheck.Core.Revisit;

/// <summary>
/// 도우미 저장 폴더 파일 하나(머리 `PRECHECK-STORE-1\n` + IProtector 암호화 JSON). sheet.dat(SheetStore)과 같은 틀:
/// 임시 파일 → File.Replace(.bak), 깨진 파일은 지우지 않고 이름을 바꿔 둔다. 읽기·쓰기 실패는 E-STORE-FAILED.
/// DPAPI entropy는 Windows 쪽이 파일마다 DpapiProtector(Entropy)로 고른다(TASK-9).
/// </summary>
internal sealed class RevisitFile
{
    private static readonly byte[] HeaderBytes = Encoding.ASCII.GetBytes(RegistrationFile.Header);

    private readonly string directory;
    private readonly string name;
    private readonly IProtector protector;
    private readonly long maxBytes;

    public RevisitFile(string directory, string name, IProtector protector, long maxBytes)
    {
        if (string.IsNullOrWhiteSpace(directory)) throw new ArgumentException("저장 폴더가 비었다", nameof(directory));
        this.directory = directory;
        this.name = name;
        this.protector = protector ?? throw new ArgumentNullException(nameof(protector));
        this.maxBytes = maxBytes;
    }

    public static readonly JsonWriterOptions WriterOptions = new JsonWriterOptions { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    public string FilePath => Path.Combine(directory, name);

    private string BackupPath => FilePath + ".bak";

    /// <summary>풀어 읽은 JSON을 parse에 넘긴다. 없거나 풀지 못하면(.bak도) default.</summary>
    public T? Load<T>(Func<JsonElement, T?> parse) where T : class
    {
        try
        {
            if (!File.Exists(FilePath)) return null;
            return ReadFile(FilePath, parse) ?? (File.Exists(BackupPath) ? ReadFile(BackupPath, parse) : null);
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
        {
            throw new BitException(BitErrors.StoreFailed);
        }
    }

    /// <summary>JSON 글을 암호화해 쓴다. 한도를 넘으면 false(아무것도 쓰지 않음).</summary>
    public bool TrySave(byte[] clear)
    {
        byte[] cipher;
        try
        {
            cipher = protector.Protect(clear);
        }
        finally
        {
            Array.Clear(clear, 0, clear.Length);
        }
        if (HeaderBytes.Length + cipher.LongLength > maxBytes) return false;
        var output = new byte[HeaderBytes.Length + cipher.Length];
        Buffer.BlockCopy(HeaderBytes, 0, output, 0, HeaderBytes.Length);
        Buffer.BlockCopy(cipher, 0, output, HeaderBytes.Length, cipher.Length);
        try
        {
            Directory.CreateDirectory(directory);
            SetAsideIfBroken(FilePath);
            SetAsideIfBroken(BackupPath);
            WriteReplacing(output);
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
        {
            throw new BitException(BitErrors.StoreFailed);
        }
        return true;
    }

    /// <summary>쓰기 전에 지금 파일이 깨졌으면 옆으로 치운다(지우지 않음).</summary>
    public void SetAsideIfBroken()
    {
        try
        {
            SetAsideIfBroken(FilePath);
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
        {
            throw new BitException(BitErrors.StoreFailed);
        }
    }

    private T? ReadFile<T>(string path, Func<JsonElement, T?> parse) where T : class
    {
        if (new FileInfo(path).Length > maxBytes) return null;
        var data = File.ReadAllBytes(path);
        if (data.Length <= HeaderBytes.Length || !data.Take(HeaderBytes.Length).SequenceEqual(HeaderBytes)) return null;
        var cipher = new byte[data.Length - HeaderBytes.Length];
        Buffer.BlockCopy(data, HeaderBytes.Length, cipher, 0, cipher.Length);
        byte[] clear;
        try
        {
            clear = protector.Unprotect(cipher);
        }
        catch (CryptographicException)
        {
            return null;
        }
        try
        {
            using var document = JsonDocument.Parse(clear, new JsonDocumentOptions { MaxDepth = 16 });
            return parse(document.RootElement);
        }
        catch (JsonException)
        {
            return null;
        }
        finally
        {
            Array.Clear(clear, 0, clear.Length);
        }
    }

    private bool Broken(string path)
    {
        if (!File.Exists(path)) return false;
        if (new FileInfo(path).Length > maxBytes) return true;
        var data = File.ReadAllBytes(path);
        if (data.Length <= HeaderBytes.Length || !data.Take(HeaderBytes.Length).SequenceEqual(HeaderBytes)) return true;
        var cipher = new byte[data.Length - HeaderBytes.Length];
        Buffer.BlockCopy(data, HeaderBytes.Length, cipher, 0, cipher.Length);
        try
        {
            var clear = protector.Unprotect(cipher);
            try
            {
                using var document = JsonDocument.Parse(clear);
                return document.RootElement.ValueKind != JsonValueKind.Object;
            }
            catch (JsonException)
            {
                return true;
            }
            finally
            {
                Array.Clear(clear, 0, clear.Length);
            }
        }
        catch (CryptographicException)
        {
            return true;
        }
    }

    private void SetAsideIfBroken(string path)
    {
        if (Broken(path)) File.Move(path, BrokenName(path));
    }

    private void WriteReplacing(byte[] data)
    {
        var temporary = FilePath + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            using (var output = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                output.Write(data, 0, data.Length);
                output.Flush(true);
            }
            if (File.Exists(FilePath)) File.Replace(temporary, FilePath, BackupPath);
            else File.Move(temporary, FilePath);
        }
        finally
        {
            if (File.Exists(temporary)) File.Delete(temporary);
        }
    }

    private static string BrokenName(string path)
    {
        var stem = path + RegistrationStore.BrokenMark + DateTime.UtcNow.ToString("yyyyMMdd'T'HHmmssfff'Z'", CultureInfo.InvariantCulture);
        var name = stem;
        for (var n = 2; File.Exists(name); n++) name = stem + "-" + n.ToString(CultureInfo.InvariantCulture);
        return name;
    }

    public static bool Text(JsonElement obj, string name, out string text)
    {
        text = "";
        if (!obj.TryGetProperty(name, out var value) || value.ValueKind != JsonValueKind.String) return false;
        text = value.GetString() ?? "";
        return true;
    }
}

/// <summary>그 PC 보낸 기록 한 차트(design.md 4-5): d 마지막 내원일 · t 꼬리표 이름 · s 보낸(본) 날 · k 보냄(s)/못 보냄(x).</summary>
public sealed class RevisitSentEntry
{
    /// <summary>마지막 센 접수 날(yyyyMMdd). 모르면 빈 글.</summary>
    public string Day { get; set; } = "";

    public List<string> Tags { get; set; } = new List<string>();

    /// <summary>보낸 날(못 보냄이면 마지막으로 다시 본 날), yyyyMMdd.</summary>
    public string Sent { get; set; } = "";

    /// <summary>true = 보냄(k 's'), false = 못 보냄(k 'x').</summary>
    public bool Ok { get; set; }
}

/// <summary>그 PC 보낸 기록 {v:1, hospital, charts}. 환자 이름·전화·주민번호·생일은 두지 않는다(AC-9719.3).</summary>
public sealed class RevisitSent
{
    /// <summary>이 기록을 쓴 리비짓 병원 번호. 열쇠 병원과 다르면 비운다(AC-9711.8).</summary>
    public int? Hospital { get; set; }

    public Dictionary<string, RevisitSentEntry> Charts { get; } = new Dictionary<string, RevisitSentEntry>(StringComparer.Ordinal);
}

/// <summary>
/// revisit-sent.dat 읽기·쓰기(spec revisit-sync AC-9711.7·9719.3, design.md 4-5): entropy Revisit.sent.v1, 16MB 이하
/// (넘으면 가장 오래 보낸 것부터 지움). 없거나 깨졌으면 빈 기록(깨진 파일은 다음 쓰기 때 옆으로 치움).
/// </summary>
public sealed class RevisitSentStore
{
    public const string FileName = "revisit-sent.dat";
    public const string Entropy = "Revisit.sent.v1";
    public const int DefaultMaxBytes = 16 * 1024 * 1024;

    private const int Version = 1;

    private static readonly Regex ChartShape = new Regex("^[0-9]{1,20}\\z", RegexOptions.CultureInvariant);
    private static readonly Regex DayShape = new Regex("^[0-9]{8}\\z", RegexOptions.CultureInvariant);
    private static readonly Regex TagShape = new Regex("^\\S{1,20}\\z", RegexOptions.CultureInvariant);

    private readonly RevisitFile file;

    public RevisitSentStore(string directory, IProtector protector, int maxBytes = DefaultMaxBytes)
    {
        file = new RevisitFile(directory, FileName, protector, maxBytes);
    }

    public static byte[] EntropyBytes => Encoding.UTF8.GetBytes(Entropy);

    public string FilePath => file.FilePath;

    public RevisitSent Load()
    {
        var sent = file.Load(Parse);
        if (sent == null) file.SetAsideIfBroken();
        return sent ?? new RevisitSent();
    }

    /// <summary>쓴다. 한도를 넘으면 가장 오래 보낸(s) 것부터 지우며 맞춘다(넘긴 객체도 그만큼 줄어든다).</summary>
    public void Save(RevisitSent sent)
    {
        if (sent == null) throw new ArgumentNullException(nameof(sent));
        while (!file.TrySave(Write(sent)))
        {
            if (sent.Charts.Count == 0) throw new BitException(BitErrors.StoreFailed);
            var drop = Math.Max(1, sent.Charts.Count / 10);
            var oldest = sent.Charts
                .OrderBy(p => p.Value.Sent, StringComparer.Ordinal)
                .ThenBy(p => p.Key, Comparer<string>.Create(RevisitPick.CompareCharts))
                .Take(drop)
                .Select(p => p.Key)
                .ToList();
            foreach (var chart in oldest) sent.Charts.Remove(chart);
        }
    }

    private static byte[] Write(RevisitSent sent)
    {
        var buffer = new MemoryStream();
        using (var w = new Utf8JsonWriter(buffer, RevisitFile.WriterOptions))
        {
            w.WriteStartObject();
            w.WriteNumber("v", Version);
            if (sent.Hospital.HasValue) w.WriteNumber("hospital", sent.Hospital.Value); else w.WriteNull("hospital");
            w.WriteStartObject("charts");
            foreach (var pair in sent.Charts)
            {
                w.WriteStartObject(pair.Key);
                w.WriteString("d", pair.Value.Day ?? "");
                w.WriteStartArray("t");
                foreach (var tag in pair.Value.Tags ?? new List<string>()) w.WriteStringValue(tag);
                w.WriteEndArray();
                w.WriteString("s", pair.Value.Sent ?? "");
                w.WriteString("k", pair.Value.Ok ? "s" : "x");
                w.WriteEndObject();
            }
            w.WriteEndObject();
            w.WriteEndObject();
        }
        return buffer.ToArray();
    }

    private static RevisitSent? Parse(JsonElement root)
    {
        if (root.ValueKind != JsonValueKind.Object) return null;
        if (!root.TryGetProperty("v", out var v) || v.ValueKind != JsonValueKind.Number || !v.TryGetInt32(out var version) || version != Version) return null;
        var sent = new RevisitSent();
        if (root.TryGetProperty("hospital", out var hospital) && hospital.ValueKind == JsonValueKind.Number && hospital.TryGetInt32(out var number) && number > 0)
        {
            sent.Hospital = number;
        }
        if (!root.TryGetProperty("charts", out var charts) || charts.ValueKind != JsonValueKind.Object) return null;
        foreach (var chart in charts.EnumerateObject())
        {
            var entry = Entry(chart.Value);
            // 한 줄이 틀리면 그 줄만 뺀다(다음 넣기 때 다시 후보가 된다)
            if (entry != null && ChartShape.IsMatch(chart.Name)) sent.Charts[chart.Name] = entry;
        }
        return sent;
    }

    private static RevisitSentEntry? Entry(JsonElement value)
    {
        if (value.ValueKind != JsonValueKind.Object) return null;
        if (!RevisitFile.Text(value, "d", out var day) || (day.Length > 0 && !DayShape.IsMatch(day))) return null;
        if (!RevisitFile.Text(value, "s", out var sentDay) || !DayShape.IsMatch(sentDay)) return null;
        if (!RevisitFile.Text(value, "k", out var kind) || (kind != "s" && kind != "x")) return null;
        if (!value.TryGetProperty("t", out var tags) || tags.ValueKind != JsonValueKind.Array || tags.GetArrayLength() > RevisitPayload.MaxTags) return null;
        var names = new List<string>();
        foreach (var tag in tags.EnumerateArray())
        {
            if (tag.ValueKind != JsonValueKind.String) return null;
            var name = tag.GetString() ?? "";
            if (!TagShape.IsMatch(name)) return null;
            names.Add(name);
        }
        return new RevisitSentEntry { Day = day, Tags = names, Sent = sentDay, Ok = kind == "s" };
    }
}

/// <summary>이 PC 리비짓 열쇠(design.md 4-6). 아이디·비밀은 revisit-key.dat에만 있다(답·기록·웹·서버에 가지 않음).</summary>
public sealed class RevisitKey
{
    public string ClientId { get; set; } = "";

    public string Secret { get; set; } = "";

    public int Hospital { get; set; }

    /// <summary>이 PC 표시(16자리 16진수, 열쇠를 처음 저장할 때 만들고 그 뒤로 그대로).</summary>
    public string PcTag { get; set; } = "";

    /// <summary>마지막 연결 시험이 된 때(yyyy-MM-ddTHH:mm:ss+09:00).</summary>
    public string TestedAt { get; set; } = "";

    public RevisitCredentials Credentials => new RevisitCredentials(ClientId, Secret, Hospital);
}

/// <summary>
/// revisit-key.dat 읽기·쓰기(spec revisit-sync AC-9713.3, design.md 4-6): 머리 + DPAPI(entropy Revisit.key.v1) JSON
/// {v:1, clientId, secret, hospital, pcTag, testedAt}, 4KB 이하. 없거나 깨졌으면 열쇠 없음.
/// </summary>
public sealed class RevisitKeyStore
{
    public const string FileName = "revisit-key.dat";
    public const string Entropy = "Revisit.key.v1";
    public const int MaxBytes = 4096;

    private const int Version = 1;

    private static readonly Regex PcTagShape = new Regex("^[0-9a-f]{16}\\z", RegexOptions.CultureInvariant);
    private static readonly Regex TimeShape = new Regex("^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[+-][0-9]{2}:[0-9]{2}\\z", RegexOptions.CultureInvariant);

    private readonly RevisitFile file;

    public RevisitKeyStore(string directory, IProtector protector)
    {
        file = new RevisitFile(directory, FileName, protector, MaxBytes);
    }

    public static byte[] EntropyBytes => Encoding.UTF8.GetBytes(Entropy);

    public string FilePath => file.FilePath;

    /// <summary>새 이 PC 표시: 무작위 16자리 16진수.</summary>
    public static string NewPcTag()
    {
        var bytes = new byte[8];
        using (var random = RandomNumberGenerator.Create()) random.GetBytes(bytes);
        return string.Concat(bytes.Select(b => b.ToString("x2", CultureInfo.InvariantCulture)));
    }

    /// <summary>모양이 맞는 열쇠인가(아이디·비밀은 RevisitKeyForm 칸 규칙, 병원 1 이상, pcTag 16진수 16자리, 시험 때 꼴).</summary>
    public static bool IsValid(RevisitKey? key) =>
        key != null && RevisitKeyForm.IsKeyText(key.ClientId, RevisitKeyForm.MaxClientId) && RevisitKeyForm.IsKeyText(key.Secret, RevisitKeyForm.MaxSecret)
        && key.Hospital >= 1 && PcTagShape.IsMatch(key.PcTag ?? "") && TimeShape.IsMatch(key.TestedAt ?? "");

    public RevisitKey? Load()
    {
        var key = file.Load(Parse);
        if (key == null) file.SetAsideIfBroken();
        return key;
    }

    /// <summary>쓴다. 모양이 틀린 열쇠는 ArgumentException(부르는 쪽 버그), 4KB를 넘거나 쓰지 못하면 E-STORE-FAILED.</summary>
    public void Save(RevisitKey key)
    {
        if (!IsValid(key)) throw new ArgumentException("열쇠 모양이 틀렸다", nameof(key));
        var buffer = new MemoryStream();
        using (var w = new Utf8JsonWriter(buffer, RevisitFile.WriterOptions))
        {
            w.WriteStartObject();
            w.WriteNumber("v", Version);
            w.WriteString("clientId", key.ClientId);
            w.WriteString("secret", key.Secret);
            w.WriteNumber("hospital", key.Hospital);
            w.WriteString("pcTag", key.PcTag);
            w.WriteString("testedAt", key.TestedAt);
            w.WriteEndObject();
        }
        var clear = buffer.ToArray();
        buffer.SetLength(0);
        if (!file.TrySave(clear)) throw new BitException(BitErrors.StoreFailed);
    }

    private static RevisitKey? Parse(JsonElement root)
    {
        if (root.ValueKind != JsonValueKind.Object) return null;
        if (!root.TryGetProperty("v", out var v) || v.ValueKind != JsonValueKind.Number || !v.TryGetInt32(out var version) || version != Version) return null;
        if (!RevisitFile.Text(root, "clientId", out var clientId) || !RevisitFile.Text(root, "secret", out var secret)
            || !RevisitFile.Text(root, "pcTag", out var pcTag) || !RevisitFile.Text(root, "testedAt", out var testedAt))
        {
            return null;
        }
        if (!root.TryGetProperty("hospital", out var hospital) || hospital.ValueKind != JsonValueKind.Number || !hospital.TryGetInt32(out var number)) return null;
        var key = new RevisitKey { ClientId = clientId, Secret = secret, Hospital = number, PcTag = pcTag, TestedAt = testedAt };
        return IsValid(key) ? key : null;
    }
}
