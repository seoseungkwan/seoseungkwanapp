using System;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;
using Precheck.Core.Protocol;

namespace Precheck.Core.Phone;

/// <summary>
/// 이어 주는 쪽(/phone-host)이 도우미에 알리는 지금 상태(spec phone-always design.md 3절, AC-19704.3): 기기 이름 · 이은 날 · 마지막 연락 · 넣는 날짜와 수 · 오류 번호뿐이다.
/// 받은 글을 그대로 두지 않는다. 정해 둔 칸만 종류 · 모양을 보고 다시 지어, 환자 글자가 카드로 지나갈 틈이 없게 한다: 아는 칸이 틀리면 E-HELPER-BAD-MESSAGE, 모르는 칸은 버린다.
/// 웹의 답 검사(src/lib/bridge/protocol.ts isHostSay)와 같은 모양이다.
/// </summary>
public sealed class HostSay
{
    /// <summary>받는 글의 끝(글자 수).</summary>
    public const int MaxLength = 4000;

    private const int Version = 1;
    private const int MaxLabel = 20;
    private const int MaxTotal = 100_000;
    private static readonly Regex CodeShape = new Regex("^E-[A-Z0-9-]{1,40}\\z", RegexOptions.CultureInvariant);

    private HostSay(JsonElement json, bool busy)
    {
        Json = json;
        IsBusy = busy;
    }

    /// <summary>정해 둔 칸만 담아 다시 지은 것. 카드(phone.host)에 그대로 준다.</summary>
    public JsonElement Json { get; }

    /// <summary>하던 일이 있나: 연결하는 중 · 넣는 중 · ERP · 자료 읽는 중.</summary>
    public bool IsBusy { get; }

    public static HostSay Read(JsonElement say)
    {
        if (say.ValueKind != JsonValueKind.Object || say.GetRawText().Length > MaxLength) throw Bad();
        if (Count(say, "v", Version) != Version) throw Bad();
        var devices = Field(say, "devices", JsonValueKind.Array);
        if (devices.GetArrayLength() > PhoneLinkStore.MaxLinks) throw Bad();
        var wait = Flag(say, "wait");
        var adding = Flag(say, "adding");
        var run = Maybe(say, "run", JsonValueKind.Object);
        var erp = Maybe(say, "erp", JsonValueKind.Object);
        var working = Flag(say, "working");
        var code = Maybe(say, "code", JsonValueKind.String) is JsonElement text ? Text(text) : null;
        if (code != null && !CodeShape.IsMatch(code)) throw Bad();

        using var buffer = new MemoryStream();
        using (var w = new Utf8JsonWriter(buffer, Envelope.WriterOptions))
        {
            w.WriteStartObject();
            w.WriteNumber("v", Version);
            w.WriteStartArray("devices");
            foreach (var device in devices.EnumerateArray()) WriteDevice(w, device);
            w.WriteEndArray();
            w.WriteBoolean("wait", wait);
            w.WriteBoolean("adding", adding);
            if (run is JsonElement batch)
            {
                w.WriteStartObject("run");
                w.WriteString("day", Day(batch, "day"));
                w.WriteNumber("total", Count(batch, "total", MaxTotal));
                w.WriteBoolean("stopping", Flag(batch, "stopping"));
                w.WriteEndObject();
            }
            else
            {
                w.WriteNull("run");
            }
            if (erp is JsonElement fill)
            {
                w.WriteStartObject("erp");
                w.WriteString("from", Day(fill, "from"));
                w.WriteString("to", Day(fill, "to"));
                w.WriteEndObject();
            }
            else
            {
                w.WriteNull("erp");
            }
            w.WriteBoolean("working", working);
            if (code == null) w.WriteNull("code"); else w.WriteString("code", code);
            w.WriteEndObject();
        }
        using var document = JsonDocument.Parse(buffer.ToArray());
        return new HostSay(document.RootElement.Clone(), wait || adding || working || run.HasValue || erp.HasValue);
    }

    private static void WriteDevice(Utf8JsonWriter w, JsonElement device)
    {
        if (device.ValueKind != JsonValueKind.Object) throw Bad();
        var link = Text(Field(device, "link", JsonValueKind.String));
        if (!PhoneKeys.IsLink(link)) throw Bad();
        var label = Text(Field(device, "label", JsonValueKind.String));
        if (label.Length == 0 || label.Length > MaxLabel || label.Any(char.IsControl)) throw Bad();
        w.WriteStartObject();
        w.WriteString("link", link);
        w.WriteString("label", label);
        w.WriteString("pairedAt", Time(Field(device, "pairedAt", JsonValueKind.String)));
        if (Maybe(device, "seen", JsonValueKind.String) is JsonElement seen) w.WriteString("seen", Time(seen)); else w.WriteNull("seen");
        w.WriteEndObject();
    }

    private static JsonElement Field(JsonElement from, string name, JsonValueKind kind) =>
        from.TryGetProperty(name, out var value) && value.ValueKind == kind ? value : throw Bad();

    /// <summary>null이면 null. 칸이 없거나 종류가 다르면 틀린 글이다.</summary>
    private static JsonElement? Maybe(JsonElement from, string name, JsonValueKind kind)
    {
        if (!from.TryGetProperty(name, out var value)) throw Bad();
        if (value.ValueKind == JsonValueKind.Null) return null;
        return value.ValueKind == kind ? value : throw Bad();
    }

    private static bool Flag(JsonElement from, string name)
    {
        if (!from.TryGetProperty(name, out var value)) throw Bad();
        return value.ValueKind == JsonValueKind.True || (value.ValueKind == JsonValueKind.False ? false : throw Bad());
    }

    private static int Count(JsonElement from, string name, int max) =>
        Field(from, name, JsonValueKind.Number).TryGetInt32(out var number) && number >= 0 && number <= max ? number : throw Bad();

    private static string Text(JsonElement value) => Envelope.TryGetString(value, out var text) ? text : throw Bad();

    private static string Day(JsonElement from, string name)
    {
        var day = Text(Field(from, name, JsonValueKind.String));
        return FieldSpec.TryParseDate(day, out _) ? day : throw Bad();
    }

    private static string Time(JsonElement value)
    {
        var time = Text(value);
        return time.Length == 24 && DateTime.TryParseExact(time, "yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture, DateTimeStyles.None, out _) ? time : throw Bad();
    }

    private static HelperException Bad() => new HelperException(ErrorCodes.BadMessage);
}
