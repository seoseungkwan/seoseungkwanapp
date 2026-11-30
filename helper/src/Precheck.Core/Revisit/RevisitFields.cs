using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.RegularExpressions;
using Precheck.Core.Claim;

namespace Precheck.Core.Revisit;

/// <summary>
/// 비트에서 읽은 사람 줄 하나(RevisitSql.ChartsSql). 주민번호는 앞 7자리만 온다(뒤 6자리는 도우미에도 오지 않음).
/// 넣기가 끝나면 버린다(그 PC에 남기지 않음, AC-9719.3).
/// </summary>
public sealed class RevisitPerson
{
    public string Chart { get; set; } = "";

    public string? Name { get; set; }

    /// <summary>LEFT(PbsResNum, 7).</summary>
    public string? Rrn7 { get; set; }

    /// <summary>PbsSexTyp(M·F).</summary>
    public string? Sex { get; set; }

    /// <summary>PbsBirDte(yyyyMMdd).</summary>
    public string? Birth { get; set; }

    /// <summary>PbsCelPhn(휴대폰만, 집 전화는 읽지 않음).</summary>
    public string? Mobile { get; set; }

    /// <summary>마지막 센 접수 OcmAcpDtm(yyyyMMddHHmm).</summary>
    public string? LastVisit { get; set; }

    /// <summary>그 접수 보험 OcmInsCod.</summary>
    public string? Insurance { get; set; }
}

public enum RevisitRowState
{
    /// <summary>리비짓으로 보낸다.</summary>
    Ready,

    /// <summary>휴대폰 번호가 아님(빈칸 포함) — 보내지 않고 noPhone으로 센다.</summary>
    NoPhone,

    /// <summary>이름이 비었거나 50자를 넘음 · 주민번호 앞 7자리가 숫자 7개가 아님 · 비트에 사람 줄이 없음 — 보내지 않고 rejected로 센다.</summary>
    Rejected,
}

/// <summary>리비짓 칸 한 줄: 보낼 JSON(Ready일 때만)과 마지막 내원일(yyyyMMdd, 모르면 빈 글).</summary>
public sealed class RevisitRow
{
    public RevisitRow(RevisitRowState state, string? json, string day)
    {
        State = state;
        Json = json;
        Day = day ?? "";
    }

    public RevisitRowState State { get; }

    public string? Json { get; }

    public string Day { get; }
}

/// <summary>
/// 리비짓 칸 만들기(spec revisit-sync AC-9711.4·9711.5, design.md 4-3). 칸 차례는
/// name, phone, rrn, gender, birthDate, birthYear, chartNumber, visitedAt, insurance, tagNames. 한글은 그대로(UTF-8).
/// address·memo·marketingAgreedAt·집 전화는 만들지 않는다.
/// </summary>
public static class RevisitFields
{
    public const int MaxName = 50;

    private static readonly Regex MobileShape = new Regex("^01[016789][0-9]{7,8}\\z", RegexOptions.CultureInvariant);
    private static readonly Regex RrnShape = new Regex("^[0-9]{7}\\z", RegexOptions.CultureInvariant);
    private static readonly Regex DayShape = new Regex("^[0-9]{8}\\z", RegexOptions.CultureInvariant);
    private static readonly Regex StampShape = new Regex("^[0-9]{12}(?:[0-9]{2})?\\z", RegexOptions.CultureInvariant);

    private static readonly JsonWriterOptions WriterOptions = new JsonWriterOptions { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    /// <summary>휴대폰: 숫자만 뽑아 ^01[016789][0-9]{7,8}$이면 11자리 3-4-4 · 10자리 3-3-4, 아니면 null.</summary>
    public static string? Phone(string? raw)
    {
        if (raw == null) return null;
        var digits = new StringBuilder(raw.Length);
        foreach (var ch in raw)
        {
            if (ch >= '0' && ch <= '9') digits.Append(ch);
        }
        var text = digits.ToString();
        if (!MobileShape.IsMatch(text)) return null;
        return text.Length == 11
            ? text.Substring(0, 3) + "-" + text.Substring(3, 4) + "-" + text.Substring(7)
            : text.Substring(0, 3) + "-" + text.Substring(3, 3) + "-" + text.Substring(6);
    }

    /// <summary>
    /// 주민번호 앞 7자리 → YYMMDD-G******. 숫자 7개가 아니면 null. 리비짓이 다른 꼴(예: YYMMDD-G)을 바라면 여기 한 곳만 고친다(design.md 10절 2).
    /// </summary>
    public static string? Rrn(string? first7)
    {
        if (first7 == null || !RrnShape.IsMatch(first7)) return null;
        return first7.Substring(0, 6) + "-" + first7.Substring(6, 1) + "******";
    }

    /// <summary>성별 칸 M/F(남/여)가 먼저, 없으면 주민번호 7번째 자리 1·3·5·7·9 → M, 2·4·6·8·0 → F.</summary>
    public static string? Gender(string? sex, string? rrn7)
    {
        var given = (sex ?? "").Trim().ToUpperInvariant();
        if (given == "M" || given == "남") return "M";
        if (given == "F" || given == "여") return "F";
        if (rrn7 == null || !RrnShape.IsMatch(rrn7)) return null;
        return (rrn7[6] - '0') % 2 == 1 ? "M" : "F";
    }

    /// <summary>보험 맞춤 표(AC-9711.4). 모르는 코드는 null(칸 없음).</summary>
    public static string? Insurance(string? code)
    {
        switch ((code ?? "").Trim())
        {
            case "11": return "일반";
            case "31": return "건강보험";
            case "51": return "1종";
            case "52": return "2종";
            case "21":
            case "22": return "자보";
            case "41":
            case "42":
            case "43":
            case "44": return "산재";
            case "38":
            case "54": return "NONE";
            default: return null;
        }
    }

    /// <summary>마지막 센 접수 yyyyMMddHHmm → YYYY-MM-DDTHH:mm:00+09:00. 있는 시각이 아니면 null.</summary>
    public static string? VisitedAt(string? stamp)
    {
        var at = Stamp(stamp);
        return at?.ToString("yyyy-MM-dd'T'HH:mm':00+09:00'", CultureInfo.InvariantCulture);
    }

    /// <summary>생일 yyyyMMdd가 있는 날이면 YYYY-MM-DD.</summary>
    public static string? BirthDate(string? raw) => Birth(raw)?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    /// <summary>생일이 있는 날이면 그 해.</summary>
    public static int? BirthYear(string? raw) => Birth(raw)?.Year;

    /// <summary>
    /// tagNames 칸: 관리 꼬리표가 있으면 그 이름, 없으면 기록에 꼬리표가 있었을 때만 [](떼기), 둘 다 없으면 null(칸 없음).
    /// </summary>
    public static IReadOnlyList<string>? TagField(IReadOnlyList<string> now, IReadOnlyList<string>? before)
    {
        if (now != null && now.Count > 0) return now;
        return before != null && before.Count > 0 ? new string[0] : null;
    }

    /// <summary>사람 줄 → 리비짓 칸. 휴대폰이 아니면 NoPhone(먼저 봄), 이름·주민번호가 틀리면 Rejected.</summary>
    public static RevisitRow Build(RevisitPerson person, IReadOnlyList<string>? tagNames)
    {
        if (person == null) throw new ArgumentNullException(nameof(person));
        var visitedAt = VisitedAt(person.LastVisit);
        var day = visitedAt == null ? "" : person.LastVisit!.Substring(0, 8);

        var phone = Phone(person.Mobile);
        if (phone == null) return new RevisitRow(RevisitRowState.NoPhone, null, day);
        var name = ClaimText.Safe((person.Name ?? "").Trim());
        var rrn = Rrn(person.Rrn7);
        if (name.Length == 0 || name.Length > MaxName || rrn == null) return new RevisitRow(RevisitRowState.Rejected, null, day);

        var buffer = new MemoryStream();
        using (var w = new Utf8JsonWriter(buffer, WriterOptions))
        {
            w.WriteStartObject();
            w.WriteString("name", name);
            w.WriteString("phone", phone);
            w.WriteString("rrn", rrn);
            var gender = Gender(person.Sex, person.Rrn7);
            if (gender != null) w.WriteString("gender", gender);
            var birthDate = BirthDate(person.Birth);
            if (birthDate != null)
            {
                w.WriteString("birthDate", birthDate);
                w.WriteNumber("birthYear", BirthYear(person.Birth)!.Value);
            }
            w.WriteString("chartNumber", person.Chart);
            if (visitedAt != null) w.WriteString("visitedAt", visitedAt);
            var insurance = Insurance(person.Insurance);
            if (insurance != null) w.WriteString("insurance", insurance);
            if (tagNames != null)
            {
                w.WriteStartArray("tagNames");
                foreach (var tag in tagNames) w.WriteStringValue(tag);
                w.WriteEndArray();
            }
            w.WriteEndObject();
        }
        return new RevisitRow(RevisitRowState.Ready, Encoding.UTF8.GetString(buffer.ToArray()), day);
    }

    private static DateTime? Birth(string? raw)
    {
        var text = (raw ?? "").Trim();
        if (!DayShape.IsMatch(text)) return null;
        return DateTime.TryParseExact(text, "yyyyMMdd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day) ? day : (DateTime?)null;
    }

    private static DateTime? Stamp(string? raw)
    {
        var text = (raw ?? "").Trim();
        if (!StampShape.IsMatch(text)) return null;
        return DateTime.TryParseExact(text.Substring(0, 12), "yyyyMMddHHmm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var at)
            ? at
            : (DateTime?)null;
    }
}

/// <summary>묶음 하나: 이번에 쓴 후보 수(Taken, 못 보내는 분 포함) · 몸통에 넣은 자리 · 몸통 · UTF-8 바이트.</summary>
public sealed class RevisitPacked
{
    public RevisitPacked(int taken, IReadOnlyList<int> included, string body, int bytes)
    {
        Taken = taken;
        Included = included;
        Body = body;
        Bytes = bytes;
    }

    public int Taken { get; }

    public IReadOnlyList<int> Included { get; }

    public string Body { get; }

    public int Bytes { get; }
}

/// <summary>묶음 나누기(spec revisit-sync AC-9711.6): 앞에서부터 보내는 분 500명 이하 · 몸통 {"users":[…]} UTF-8 512,000바이트 이하.</summary>
public static class RevisitBatch
{
    public const int MaxUsers = 500;
    public const int MaxBytes = 512_000;

    private const string Head = "{\"users\":[";
    private const string Tail = "]}";

    /// <summary>앞에서부터 담는다. null(보내지 않는 분)은 몸통 없이 이번 묶음에서 쓴 것으로 센다. 넘치는 자리부터 뒤는 모두 남긴다.</summary>
    public static RevisitPacked Pack(IReadOnlyList<string?> users, int maxUsers = MaxUsers, int maxBytes = MaxBytes)
    {
        if (users == null) throw new ArgumentNullException(nameof(users));
        var body = new StringBuilder(Head);
        var bytes = Encoding.UTF8.GetByteCount(Head) + Encoding.UTF8.GetByteCount(Tail);
        var included = new List<int>();
        var taken = 0;
        for (var i = 0; i < users.Count; i++)
        {
            var user = users[i];
            if (user != null)
            {
                if (included.Count >= maxUsers) break;
                var size = Encoding.UTF8.GetByteCount(user) + (included.Count > 0 ? 1 : 0);
                if (bytes + size > maxBytes) break;
                if (included.Count > 0) body.Append(',');
                body.Append(user);
                bytes += size;
                included.Add(i);
            }
            taken = i + 1;
        }
        body.Append(Tail);
        return new RevisitPacked(taken, included, body.ToString(), bytes);
    }

    /// <summary>⌈n / 500⌉.</summary>
    public static int Batches(int count) => count <= 0 ? 0 : (count + MaxUsers - 1) / MaxUsers;
}
