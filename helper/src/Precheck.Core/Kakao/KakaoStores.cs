using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Precheck.Core.Bit;
using Precheck.Core.Registration;
using Precheck.Core.Revisit;
using Precheck.Core.Store;

namespace Precheck.Core.Kakao;

/// <summary>이 PC 솔라피 열쇠(spec kakao-alimtalk AC-11313.1). kakao-key.dat에만 있다(답·기록·웹·서버에 가지 않음).</summary>
public sealed class KakaoKey
{
    public string ApiKey { get; set; } = "";

    public string Secret { get; set; } = "";

    /// <summary>보내는 번호(숫자만). 빈 글이면 카톡만 보내는 열쇠다(AC-11323.2).</summary>
    public string Sender { get; set; } = "";

    /// <summary>시험 번호(숫자만, 휴대폰). 시험 문자 · 시험 카톡을 보내는 단 하나의 번호.</summary>
    public string Test { get; set; } = "";

    /// <summary>이 PC 표시(16자리 16진수, 열쇠를 처음 저장할 때 만들고 그 뒤로 그대로).</summary>
    public string PcTag { get; set; } = "";

    /// <summary>[시험]이 된 때(yyyy-MM-ddTHH:mm:ss+09:00).</summary>
    public string TestedAt { get; set; } = "";

    public SolapiCredentials Credentials => new SolapiCredentials(ApiKey, Secret);
}

/// <summary>kakao-key.dat: 머리 + DPAPI(entropy Kakao.key.v1) JSON {v:1, apiKey, secret, sender, test, pcTag, testedAt}, 4KB 이하. 없거나 깨졌으면 열쇠 없음.</summary>
public sealed class KakaoKeyStore
{
    public const string FileName = "kakao-key.dat";
    public const string Entropy = "Kakao.key.v1";
    public const int MaxBytes = 4096;

    private static readonly Regex PcTagShape = new Regex("^[0-9a-f]{16}\\z", RegexOptions.CultureInvariant);
    private static readonly Regex TimeShape = new Regex("^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\+09:00\\z", RegexOptions.CultureInvariant);

    private readonly RevisitFile file;

    public KakaoKeyStore(string directory, IProtector protector)
    {
        file = new RevisitFile(directory, FileName, protector, MaxBytes);
    }

    public static byte[] EntropyBytes => Encoding.UTF8.GetBytes(Entropy);

    public string FilePath => file.FilePath;

    /// <summary>모양이 맞는 열쇠인가. 시험 번호는 휴대폰 꼴만, 보내는 번호는 비울 수 있다.</summary>
    public static bool IsValid(KakaoKey? key) =>
        key != null && SolapiAuth.IsKeyText(key.ApiKey, KakaoKeyForm.MaxKey) && SolapiAuth.IsKeyText(key.Secret, KakaoKeyForm.MaxKey)
        && KakaoPhones.IsSenderOrNone(key.Sender) && KakaoPhones.IsMobile(key.Test)
        && PcTagShape.IsMatch(key.PcTag ?? "") && TimeShape.IsMatch(key.TestedAt ?? "");

    public KakaoKey? Load()
    {
        var key = file.Load(Parse);
        if (key == null) file.SetAsideIfBroken();
        return key;
    }

    /// <summary>쓴다. 모양이 틀린 열쇠는 ArgumentException(부르는 쪽 버그), 쓰지 못하면 E-STORE-FAILED.</summary>
    public void Save(KakaoKey key)
    {
        if (!IsValid(key)) throw new ArgumentException("열쇠 모양이 틀렸다", nameof(key));
        KakaoFile.Save(file, w =>
        {
            w.WriteString("apiKey", key.ApiKey);
            w.WriteString("secret", key.Secret);
            w.WriteString("sender", key.Sender);
            w.WriteString("test", key.Test);
            w.WriteString("pcTag", key.PcTag);
            w.WriteString("testedAt", key.TestedAt);
        });
    }

    private static KakaoKey? Parse(JsonElement root)
    {
        if (!KakaoFile.IsVersion1(root)) return null;
        if (!RevisitFile.Text(root, "apiKey", out var apiKey) || !RevisitFile.Text(root, "secret", out var secret)
            || !RevisitFile.Text(root, "sender", out var sender) || !RevisitFile.Text(root, "test", out var test)
            || !RevisitFile.Text(root, "pcTag", out var pcTag) || !RevisitFile.Text(root, "testedAt", out var testedAt))
        {
            return null;
        }
        var key = new KakaoKey { ApiKey = apiKey, Secret = secret, Sender = sender, Test = test, PcTag = pcTag, TestedAt = testedAt };
        return IsValid(key) ? key : null;
    }
}

/// <summary>이 PC가 보내기를 시작한 줄 하나: 줄 번호 · 한국 날(yyyyMMdd).</summary>
public sealed class KakaoSentLine
{
    public KakaoSentLine(string id, string day)
    {
        Id = id;
        Day = day;
    }

    public string Id { get; }

    public string Day { get; }
}

/// <summary>
/// kakao-sent.dat(spec kakao-alimtalk AC-11312.3·11313.4): DPAPI(entropy Kakao.sent.v1) JSON {v:1, sent:[[줄 번호, yyyyMMdd]…]}, 30일치.
/// 문자 글·이름·번호는 두지 않는다. 읽고 쓰는 것은 부르는 쪽이 잠금(KakaoServices.WorkLock) 안에서 한다.
/// </summary>
public sealed class KakaoSentStore
{
    public const string FileName = "kakao-sent.dat";
    public const string Entropy = "Kakao.sent.v1";
    public const int MaxBytes = 256 * 1024;

    /// <summary>줄 번호를 기억하는 날 수(서버 쪽 차지는 10분이면 끝나므로 넉넉하다).</summary>
    public const int KeepDays = 30;

    private readonly RevisitFile file;

    public KakaoSentStore(string directory, IProtector protector)
    {
        file = new RevisitFile(directory, FileName, protector, MaxBytes);
    }

    public static byte[] EntropyBytes => Encoding.UTF8.GetBytes(Entropy);

    public string FilePath => file.FilePath;

    /// <summary>적어 둔 줄(오래된 것부터). 없거나 깨졌으면 빈 목록(깨진 파일은 옆에 둔다).</summary>
    public List<KakaoSentLine> Load()
    {
        var sent = file.Load(Parse);
        if (sent == null) file.SetAsideIfBroken();
        return sent ?? new List<KakaoSentLine>();
    }

    /// <summary>30일 지난 줄을 빼고 쓴다. 못 쓰면 E-STORE-FAILED.</summary>
    public void Save(IEnumerable<KakaoSentLine> lines, DateTime today)
    {
        var kept = lines.Where(line => !KakaoFile.Older(line.Day, today, KeepDays)).ToList();
        Write(file, kept);
    }

    internal static void Write(RevisitFile file, IEnumerable<KakaoSentLine> lines) =>
        KakaoFile.Save(file, w => KakaoFile.Rows(w, "sent", lines.Select(line => new[] { line.Id, line.Day })));

    internal static List<KakaoSentLine>? Parse(JsonElement root) =>
        KakaoFile.ReadRows(root, "sent", 2)?.Where(row => KakaoFile.IsUuid(row[0]) && KakaoFile.IsDay(row[1])).Select(row => new KakaoSentLine(row[0], row[1])).ToList();
}

/// <summary>
/// kakao-live.dat(spec kakao-fu-send AC-15003.3): 환자에게 보내기를 시작한 줄. DPAPI(entropy Kakao.live.v1), 모양은 kakao-sent.dat와 같고 7일치.
/// 하루 1000통까지라 시험 줄과 파일을 나눈다. 이름·번호·차트번호는 두지 않는다. 읽고 쓰는 것은 부르는 쪽이 잠금 안에서 한다.
/// </summary>
public sealed class KakaoLiveStore
{
    public const string FileName = "kakao-live.dat";
    public const string Entropy = "Kakao.live.v1";
    public const int MaxBytes = 512 * 1024;
    public const int KeepDays = 7;

    private readonly RevisitFile file;

    public KakaoLiveStore(string directory, IProtector protector)
    {
        file = new RevisitFile(directory, FileName, protector, MaxBytes);
    }

    public static byte[] EntropyBytes => Encoding.UTF8.GetBytes(Entropy);

    public string FilePath => file.FilePath;

    /// <summary>적어 둔 줄(오래된 것부터). 없거나 깨졌으면 빈 목록(깨진 파일은 옆에 둔다. 같은 분 · 같은 날은 서버도 막는다).</summary>
    public List<KakaoSentLine> Load()
    {
        var sent = file.Load(KakaoSentStore.Parse);
        if (sent == null) file.SetAsideIfBroken();
        return sent ?? new List<KakaoSentLine>();
    }

    /// <summary>7일 지난 줄을 빼고 쓴다. 못 쓰면 E-STORE-FAILED.</summary>
    public void Save(IEnumerable<KakaoSentLine> lines, DateTime today) =>
        KakaoSentStore.Write(file, lines.Where(line => !KakaoFile.Older(line.Day, today, KeepDays)).ToList());
}

/// <summary>신환 예약의 휴대폰 한 줄: 예약 id · 번호(숫자만) · 넣은 날(yyyyMMdd).</summary>
public sealed class KakaoKeptPhone
{
    public KakaoKeptPhone(string appt, string phone, string day)
    {
        Appt = appt;
        Phone = phone;
        Day = day;
    }

    public string Appt { get; }

    public string Phone { get; }

    public string Day { get; }
}

/// <summary>
/// kakao-phones.dat(spec kakao-alimtalk AC-11314.2): DPAPI(entropy Kakao.phones.v1) JSON {v:1, phones:[[예약 id, 번호, yyyyMMdd]…]}.
/// 넣은 지 90일이 지난 번호는 읽을 때 거르고 쓸 때 지운다. 번호는 이 PC 밖으로 나가지 않는다(가린 글만).
/// </summary>
public sealed class KakaoPhoneStore
{
    public const string FileName = "kakao-phones.dat";
    public const string Entropy = "Kakao.phones.v1";
    public const int MaxBytes = 1024 * 1024;
    public const int KeepDays = 90;

    private readonly RevisitFile file;

    public KakaoPhoneStore(string directory, IProtector protector)
    {
        file = new RevisitFile(directory, FileName, protector, MaxBytes);
    }

    public static byte[] EntropyBytes => Encoding.UTF8.GetBytes(Entropy);

    public string FilePath => file.FilePath;

    /// <summary>90일 안의 번호. expired = 파일에 지난 번호가 아직 남아 있는가.</summary>
    public List<KakaoKeptPhone> Load(DateTime today, out bool expired)
    {
        var all = file.Load(Parse);
        if (all == null) file.SetAsideIfBroken();
        var kept = (all ?? new List<KakaoKeptPhone>()).Where(line => !KakaoFile.Older(line.Day, today, KeepDays)).ToList();
        expired = all != null && kept.Count < all.Count;
        return kept;
    }

    public void Save(IEnumerable<KakaoKeptPhone> lines) =>
        KakaoFile.Save(file, w => KakaoFile.Rows(w, "phones", lines.Select(line => new[] { line.Appt, line.Phone, line.Day })));

    private static List<KakaoKeptPhone>? Parse(JsonElement root) =>
        KakaoFile.ReadRows(root, "phones", 3)?.Where(row => KakaoFile.IsUuid(row[0]) && KakaoPhones.IsMobile(row[1]) && KakaoFile.IsDay(row[2]))
            .Select(row => new KakaoKeptPhone(row[0], row[1], row[2])).ToList();
}

/// <summary>네 파일이 같이 쓰는 JSON 읽기·쓰기({v:1, …} · 글자 줄 목록 · 날 꼴).</summary>
internal static class KakaoFile
{
    private const string DayFormat = "yyyyMMdd";

    private static readonly Regex UuidShape = new Regex("^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\\z", RegexOptions.CultureInvariant);

    public static string Day(DateTime day) => day.ToString(DayFormat, CultureInfo.InvariantCulture);

    public static bool IsDay(string text) => TryDay(text, out _);

    public static bool IsUuid(string text) => UuidShape.IsMatch(text);

    /// <summary>그날이 today보다 days일 넘게 앞인가.</summary>
    public static bool Older(string day, DateTime today, int days) => !TryDay(day, out var at) || (today.Date - at).TotalDays > days;

    public static bool IsVersion1(JsonElement root) =>
        root.ValueKind == JsonValueKind.Object && root.TryGetProperty("v", out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var version) && version == 1;

    public static void Save(RevisitFile file, Action<Utf8JsonWriter> cells)
    {
        byte[] clear;
        using (var buffer = new MemoryStream())
        {
            using (var w = new Utf8JsonWriter(buffer, RevisitFile.WriterOptions))
            {
                w.WriteStartObject();
                w.WriteNumber("v", 1);
                cells(w);
                w.WriteEndObject();
            }
            clear = buffer.ToArray();
            var inner = buffer.GetBuffer();
            Array.Clear(inner, 0, inner.Length);
        }
        if (!file.TrySave(clear)) throw new BitException(BitErrors.StoreFailed);
    }

    public static void Rows(Utf8JsonWriter w, string name, IEnumerable<string[]> rows)
    {
        w.WriteStartArray(name);
        foreach (var row in rows)
        {
            w.WriteStartArray();
            foreach (var cell in row) w.WriteStringValue(cell);
            w.WriteEndArray();
        }
        w.WriteEndArray();
    }

    /// <summary>글자 줄 목록. 파일 모양이 틀리면 null, 칸이 틀린 줄은 그 줄만 뺀다.</summary>
    public static List<string[]>? ReadRows(JsonElement root, string name, int cells)
    {
        if (!IsVersion1(root) || !root.TryGetProperty(name, out var list) || list.ValueKind != JsonValueKind.Array) return null;
        return list.EnumerateArray()
            .Where(row => row.ValueKind == JsonValueKind.Array && row.GetArrayLength() == cells && row.EnumerateArray().All(cell => cell.ValueKind == JsonValueKind.String))
            .Select(row => row.EnumerateArray().Select(cell => cell.GetString() ?? "").ToArray()).ToList();
    }

    private static bool TryDay(string text, out DateTime day) =>
        DateTime.TryParseExact(text, DayFormat, CultureInfo.InvariantCulture, DateTimeStyles.None, out day);
}
