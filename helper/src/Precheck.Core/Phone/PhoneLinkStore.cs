using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using Precheck.Core.Bit;
using Precheck.Core.Revisit;
using Precheck.Core.Store;

namespace Precheck.Core.Phone;

/// <summary>이 PC 도우미에 저장된 폰 짝 하나(design.md 6-2): 짝 id · 서명 공개 열쇠 · 폰 이름 · 짝지은 때 · 마지막으로 받은 승인 때(ms, 없으면 null).</summary>
public sealed class PhoneLink
{
    public PhoneLink(string link, string signKey, string label, DateTimeOffset pairedAt, long? lastAt = null)
    {
        Link = link ?? throw new ArgumentNullException(nameof(link));
        SignKey = signKey ?? throw new ArgumentNullException(nameof(signKey));
        Label = label ?? throw new ArgumentNullException(nameof(label));
        PairedAt = pairedAt;
        LastAt = lastAt;
    }

    public string Link { get; }

    /// <summary>폰 서명 공개 열쇠(raw 65바이트 base64). 도우미 밖으로 내지 않는다.</summary>
    public string SignKey { get; }

    public string Label { get; }
    public DateTimeOffset PairedAt { get; }

    /// <summary>이 짝에서 마지막으로 받은 승인의 때(폰 시계 ms). 새 승인은 이보다 늦어야 한다(AC-19110.2).</summary>
    public long? LastAt { get; }

    /// <summary>답에 싣는 짝지은 때: UTC ISO 글자(밀리초).</summary>
    public string PairedAtText => PairedAt.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);

    internal PhoneLink WithLastAt(long at) => new PhoneLink(Link, SignKey, Label, PairedAt, at);
}

/// <summary>
/// phone-links.dat 읽기 · 쓰기(spec phone-memo AC-19105.1 · .2 · .4): 머리 PRECHECK-STORE-1 + IProtector(도우미는 DPAPI, entropy Phone.links.v1)로 잠근 JSON.
/// 짝은 20개까지(넘으면 가장 오래 지은 것을 뺀다). 없거나 깨졌으면 빈 목록이고, 깨진 파일은 다음 쓰기 때 옆으로 치운 뒤 새로 쓴다.
/// 읽기 · 쓰기 실패는 E-STORE-FAILED. 한 프로세스 안의 동시 부르기는 한 자물쇠로 줄 세운다.
/// </summary>
public sealed class PhoneLinkStore
{
    public const string FileName = "phone-links.dat";
    public const string Entropy = "Phone.links.v1";
    public const int MaxLinks = 20;

    private const int Version = 1;
    private const long MaxBytes = 256 * 1024;

    private readonly RevisitFile file;
    private readonly object gate = new object();

    public PhoneLinkStore(string directory, IProtector protector)
    {
        file = new RevisitFile(directory, FileName, protector, MaxBytes);
    }

    public static byte[] EntropyBytes => Encoding.UTF8.GetBytes(Entropy);

    public string FilePath => file.FilePath;

    public IReadOnlyList<PhoneLink> Load()
    {
        lock (gate) return Read();
    }

    public PhoneLink? Find(string link)
    {
        lock (gate) return Read().FirstOrDefault(entry => string.Equals(entry.Link, link, StringComparison.Ordinal));
    }

    /// <summary>짝을 더한다. 같은 짝 id는 바꾼다. 20개를 넘으면 가장 오래 지은 것부터 뺀다.</summary>
    public void Save(PhoneLink link)
    {
        if (link == null) throw new ArgumentNullException(nameof(link));
        lock (gate)
        {
            var links = Read().Where(entry => !string.Equals(entry.Link, link.Link, StringComparison.Ordinal)).ToList();
            links.Add(link);
            while (links.Count > MaxLinks)
            {
                links.Remove(links.OrderBy(entry => entry.PairedAt).First());
            }
            Write(links);
        }
    }

    /// <summary>짝을 지운다. 없었으면 거짓(파일은 건드리지 않음).</summary>
    public bool Remove(string link)
    {
        lock (gate)
        {
            var links = Read().ToList();
            var removed = links.RemoveAll(entry => string.Equals(entry.Link, link, StringComparison.Ordinal));
            if (removed == 0) return false;
            Write(links);
            return true;
        }
    }

    /// <summary>받은 승인 때를 남긴다(AC-19110.2). 짝이 없으면 거짓.</summary>
    public bool MarkApproved(string link, long at)
    {
        lock (gate)
        {
            var links = Read().ToList();
            var index = links.FindIndex(entry => string.Equals(entry.Link, link, StringComparison.Ordinal));
            if (index < 0) return false;
            links[index] = links[index].WithLastAt(at);
            Write(links);
            return true;
        }
    }

    private List<PhoneLink> Read() => file.Load(Parse) ?? new List<PhoneLink>();

    private void Write(List<PhoneLink> links)
    {
        if (!file.TrySave(Serialize(links))) throw new BitException(BitErrors.StoreFailed);
    }

    private static byte[] Serialize(IEnumerable<PhoneLink> links)
    {
        var buffer = new MemoryStream();
        using (var w = new Utf8JsonWriter(buffer, RevisitFile.WriterOptions))
        {
            w.WriteStartObject();
            w.WriteNumber("v", Version);
            w.WriteStartArray("links");
            foreach (var link in links)
            {
                w.WriteStartObject();
                w.WriteString("id", link.Link);
                w.WriteString("key", link.SignKey);
                w.WriteString("label", link.Label);
                w.WriteString("at", link.PairedAtText);
                if (link.LastAt.HasValue) w.WriteNumber("last", link.LastAt.Value); else w.WriteNull("last");
                w.WriteEndObject();
            }
            w.WriteEndArray();
            w.WriteEndObject();
        }
        return buffer.ToArray();
    }

    private static List<PhoneLink>? Parse(JsonElement root)
    {
        if (root.ValueKind != JsonValueKind.Object) return null;
        if (!root.TryGetProperty("v", out var v) || v.ValueKind != JsonValueKind.Number || !v.TryGetInt32(out var version) || version != Version) return null;
        if (!root.TryGetProperty("links", out var array) || array.ValueKind != JsonValueKind.Array) return null;
        var links = new List<PhoneLink>();
        foreach (var entry in array.EnumerateArray())
        {
            // 한 줄이 틀리면 그 줄만 뺀다(그 폰은 다시 지으면 된다)
            var link = Entry(entry);
            if (link != null && !links.Any(other => other.Link == link.Link)) links.Add(link);
        }
        return links;
    }

    private static PhoneLink? Entry(JsonElement entry)
    {
        if (entry.ValueKind != JsonValueKind.Object) return null;
        if (!RevisitFile.Text(entry, "id", out var id) || !PhoneKeys.IsLink(id)) return null;
        if (!RevisitFile.Text(entry, "key", out var key) || PhoneKeys.Decode(key) == null) return null;
        if (!RevisitFile.Text(entry, "label", out var label) || label.Length == 0 || label.Length > 20) return null;
        if (!RevisitFile.Text(entry, "at", out var at)
            || !DateTimeOffset.TryParseExact(at, "yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var pairedAt))
        {
            return null;
        }
        long? last = null;
        if (entry.TryGetProperty("last", out var lastValue))
        {
            if (lastValue.ValueKind == JsonValueKind.Number && lastValue.TryGetInt64(out var number) && number >= 0) last = number;
            else if (lastValue.ValueKind != JsonValueKind.Null) return null;
        }
        return new PhoneLink(id, key, label, pairedAt.ToUniversalTime(), last);
    }
}
