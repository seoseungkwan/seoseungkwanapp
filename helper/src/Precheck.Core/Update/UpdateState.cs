using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;

namespace Precheck.Core.Update;

/// <summary>새 판을 알아보려는 까닭: 시계(켜진 뒤 2분·5분마다) 또는 새 웹 연결의 hello.</summary>
public enum UpdateCheckReason
{
    Timer,
    Hello,
}

/// <summary>
/// 새 판 상태(spec helper-direct design.md 7.2, 파일 <c>data\update-state.json</c>, 암호화 안 함 — 판 번호·시각·실패 수만):
/// 마지막 확인 시각, 판마다 검사 실패 수·건너뛰기 끝 시각. 시계는 읽지 않고 시각은 모두 부르는 쪽이 넣는다.
/// 파일 읽기·쓰기는 Windows 쪽이 하고, 여기는 바이트 ↔ 상태와 정하기만 한다. 파일이 없거나 깨졌으면 처음부터 시작한다.
/// </summary>
public sealed class UpdateState
{
    /// <summary>창구 모드가 켜지고 처음 알아보기까지(AC-10808.1).</summary>
    public static readonly TimeSpan FirstDelay = TimeSpan.FromMinutes(2);

    /// <summary>그 뒤 알아보는 간격(AC-10808.1).</summary>
    public static readonly TimeSpan Every = TimeSpan.FromMinutes(5);

    /// <summary>hello 때는 마지막 확인이 이보다 오래됐을 때만(AC-10808.1).</summary>
    public static readonly TimeSpan HelloAfter = TimeSpan.FromMinutes(1);

    /// <summary>검사에서 거듭 떨어진 판을 건너뛰는 시간(AC-10809.4). 5분마다 보므로 잠깐 끊긴 인터넷에도 세 번이 찬다.</summary>
    public static readonly TimeSpan FailureSkip = TimeSpan.FromHours(1);

    /// <summary>바꾸다 되돌린 판을 건너뛰는 시간이자 최대 건너뛰기(AC-10810.3).</summary>
    public static readonly TimeSpan SkipSpan = TimeSpan.FromHours(24);

    /// <summary>이만큼 검사에서 떨어지면 그 판을 건너뛴다(AC-10809.4).</summary>
    public const int FailuresToSkip = 3;

    /// <summary>상태 파일 크기 한도.</summary>
    public const int MaxBytes = 64 * 1024;

    /// <summary>적어 두는 판 수 한도(넘으면 낮은 판부터 버림).</summary>
    public const int MaxVersions = 32;

    private readonly Dictionary<string, int> failures = new Dictionary<string, int>(StringComparer.Ordinal);
    private readonly Dictionary<string, DateTimeOffset> skipUntil = new Dictionary<string, DateTimeOffset>(StringComparer.Ordinal);

    private UpdateState()
    {
    }

    /// <summary>마지막으로 알림 파일을 읽은 시각(UTC). 없으면 null.</summary>
    public DateTimeOffset? LastCheck { get; private set; }

    /// <summary>상태 파일 바이트 → 상태. null·빈 것·64KB 넘음·JSON이 아님·아는 칸의 모양이 틀림이면 새 상태(예외 없음). 모르는 칸은 넘긴다.</summary>
    public static UpdateState Load(byte[]? bytes)
    {
        if (bytes == null || bytes.Length == 0 || bytes.Length > MaxBytes) return new UpdateState();
        try
        {
            using var doc = JsonDocument.Parse(bytes);
            return FromRoot(doc.RootElement) ?? new UpdateState();
        }
        catch (JsonException)
        {
            return new UpdateState();
        }
    }

    private static UpdateState? FromRoot(JsonElement root)
    {
        if (root.ValueKind != JsonValueKind.Object) return null;
        var state = new UpdateState();
        foreach (var p in root.EnumerateObject())
        {
            switch (p.Name)
            {
                case "lastCheck":
                    if (p.Value.ValueKind == JsonValueKind.Null) break;
                    if (!TryTime(p.Value, out var last)) return null;
                    state.LastCheck = last;
                    break;
                case "failures":
                    if (p.Value.ValueKind != JsonValueKind.Object) return null;
                    foreach (var f in p.Value.EnumerateObject())
                    {
                        if (!SemVer.TryParse(f.Name, out _) || f.Value.ValueKind != JsonValueKind.Number) return null;
                        if (!f.Value.TryGetInt32(out var count) || count < 0 || count >= FailuresToSkip) return null;
                        if (count > 0) state.failures[f.Name] = count;
                    }
                    break;
                case "skipUntil":
                    if (p.Value.ValueKind != JsonValueKind.Object) return null;
                    foreach (var s in p.Value.EnumerateObject())
                    {
                        if (!SemVer.TryParse(s.Name, out _) || !TryTime(s.Value, out var until)) return null;
                        state.skipUntil[s.Name] = until;
                    }
                    break;
                default:
                    break; // 모르는 칸(다음 판이 더한 것)은 넘긴다
            }
        }
        if (state.failures.Count > MaxVersions || state.skipUntil.Count > MaxVersions) return null;
        return state;
    }

    private static bool TryTime(JsonElement value, out DateTimeOffset time)
    {
        time = default;
        if (value.ValueKind != JsonValueKind.String || !value.TryGetDateTimeOffset(out var parsed)) return false;
        time = parsed.ToUniversalTime();
        return true;
    }

    /// <summary>상태 → JSON 바이트(UTF-8). 판은 낮은 판부터 적어 같은 상태면 같은 바이트다.</summary>
    public byte[] ToJson()
    {
        using var ms = new MemoryStream();
        using (var w = new Utf8JsonWriter(ms))
        {
            w.WriteStartObject();
            if (LastCheck is DateTimeOffset last) w.WriteString("lastCheck", Iso(last));
            w.WriteStartObject("failures");
            foreach (var key in Ordered(failures.Keys)) w.WriteNumber(key, failures[key]);
            w.WriteEndObject();
            w.WriteStartObject("skipUntil");
            foreach (var key in Ordered(skipUntil.Keys)) w.WriteString(key, Iso(skipUntil[key]));
            w.WriteEndObject();
            w.WriteEndObject();
        }
        return ms.ToArray();
    }

    /// <summary>UTC ISO 8601(끝 Z). '+'를 쓰지 않아 JSON 글자 바꿈(+)이 생기지 않는다.</summary>
    private static string Iso(DateTimeOffset time) =>
        time.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss.fffffff'Z'", System.Globalization.CultureInfo.InvariantCulture);

    private static IEnumerable<string> Ordered(IEnumerable<string> versions) =>
        versions.OrderBy(v => SemVer.TryParse(v, out var n) ? n : default)
            .ThenBy(v => v, StringComparer.Ordinal)
            .ToList();

    /// <summary>
    /// 지금(now) 알림 파일을 읽을까(AC-10808.1). startedAt = 창구 모드가 켜진 시각.
    /// 시계: 켜진 지 2분이 지났고, 이번에 켜진 뒤 아직 안 봤거나 마지막 확인에서 5분이 지났으면.
    /// hello: 마지막 확인이 없거나 1분 넘었으면. 마지막 확인이 지금보다 뒤(시계가 뒤로 감)면 확인이 없는 것으로 본다.
    /// </summary>
    public bool ShouldCheck(DateTimeOffset now, UpdateCheckReason reason, DateTimeOffset startedAt)
    {
        var last = LastCheck is DateTimeOffset l && l <= now ? l : (DateTimeOffset?)null;
        if (reason == UpdateCheckReason.Hello) return last == null || now - last.Value > HelloAfter;

        var sinceStart = now - startedAt;
        // 켜진 시각보다 지금이 앞이면(시계가 뒤로 감) 기다린 것으로 본다
        if (sinceStart >= TimeSpan.Zero && sinceStart < FirstDelay) return false;
        if (last == null || last.Value < startedAt) return true;
        return now - last.Value >= Every;
    }

    /// <summary>알림 파일을 읽었다(성공·실패 상관없이 읽으려 한 시각).</summary>
    public void MarkChecked(DateTimeOffset now) => LastCheck = now.ToUniversalTime();

    /// <summary>
    /// 판 하나가 검사(받기·해시·서명·zip)에서 떨어졌다(AC-10809.4). 세 번째면 그 판을 1시간 건너뛰고 수를 0으로 돌린다(그 뒤 다시 세 번까지).
    /// 건너뛰기 시작이면 true.
    /// </summary>
    public bool RecordFailure(string version, DateTimeOffset now)
    {
        RequireVersion(version);
        failures.TryGetValue(version, out var count);
        count++;
        if (count >= FailuresToSkip)
        {
            failures.Remove(version);
            SkipFor(version, now, FailureSkip);
            return true;
        }
        failures[version] = count;
        Trim();
        return false;
    }

    /// <summary>그 판을 지금부터 span만큼 건너뛴다(최대 24시간). 바꾸기 실패 한 번(AC-10810.3)도 이것으로 24시간.</summary>
    public void SkipFor(string version, DateTimeOffset now, TimeSpan span)
    {
        RequireVersion(version);
        if (span <= TimeSpan.Zero) return;
        if (span > SkipSpan) span = SkipSpan;
        var utc = now.ToUniversalTime();
        // 끝난 건너뛰기는 지운다(파일이 늘지 않게)
        foreach (var key in skipUntil.Where(p => p.Value <= utc).Select(p => p.Key).ToList()) skipUntil.Remove(key);
        skipUntil[version] = utc + span;
        Trim();
    }

    /// <summary>지금 그 판을 건너뛰나. 끝 시각이 지금부터 24시간보다 멀면(시계가 뒤로 감) 건너뛰지 않는다.</summary>
    public bool IsSkipped(string version, DateTimeOffset now)
    {
        if (version == null || !skipUntil.TryGetValue(version, out var until)) return false;
        return now < until && until - now <= SkipSpan;
    }

    /// <summary>그 판의 지금 실패 수(건너뛰기를 시작하면 0으로 돌아감).</summary>
    public int FailureCount(string version) => version != null && failures.TryGetValue(version, out var count) ? count : 0;

    /// <summary>그 판 기록(실패 수·건너뛰기)을 지운다(예: 그 판으로 바뀐 뒤).</summary>
    public void Clear(string version)
    {
        if (version == null) return;
        failures.Remove(version);
        skipUntil.Remove(version);
    }

    private static void RequireVersion(string version)
    {
        if (!SemVer.TryParse(version, out _)) throw new ArgumentException("판 번호는 X.Y.Z다", nameof(version));
    }

    /// <summary>판 수가 한도를 넘으면 낮은 판부터 버린다.</summary>
    private void Trim()
    {
        TrimMap(failures);
        TrimMap(skipUntil);
    }

    private static void TrimMap<T>(Dictionary<string, T> map)
    {
        if (map.Count <= MaxVersions) return;
        foreach (var key in Ordered(map.Keys).Take(map.Count - MaxVersions).ToList()) map.Remove(key);
    }
}
