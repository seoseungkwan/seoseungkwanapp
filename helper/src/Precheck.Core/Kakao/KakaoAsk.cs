using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;
using Precheck.Core.Protocol;

namespace Precheck.Core.Kakao;

/// <summary>
/// contact.targets kind `kakao`의 `ask`(spec kakao-alimtalk AC-11315.2, design.md 3-5·3-8). do 여덟이고 칸이 정확히 맞을 때만 읽고,
/// 모르는 칸·모자란 칸·겹친 칸·틀린 꼴은 E-HELPER-BAD-MESSAGE다. send·talk에는 받는 번호 칸이 없다 — 어떤 이름으로 와도 모르는 칸이라 거절된다(AC-11313.3·11325.2).
/// `v`는 없어도 되고, 있으면 1이어야 한다.
/// </summary>
public sealed class KakaoAsk
{
    public const string Status = "status";
    public const string Link = "link";
    public const string Ping = "ping";
    public const string People = "people";
    public const string Keep = "keep";
    public const string Send = "send";
    public const string Talks = "talks";
    public const string Talk = "talk";

    /// <summary>환자에게 알림톡 한 통(spec kakao-fu-send). 받는 번호 · 이름 칸은 없다: 도우미가 비트에서 읽는다.</summary>
    public const string Direct = "direct";
    public const string Lookup = "lookup";
    public const string Token = "token";
    public const string Patient = "patient";

    public const int MaxList = 100;
    public const int MaxText = 1200;
    public const int MaxName = 20;
    public const int MaxValue = 200;

    private static readonly Dictionary<string, (string[] Needed, string[] Optional)> Fields =
        new Dictionary<string, (string[] Needed, string[] Optional)>(StringComparer.Ordinal)
        {
            [Status] = (new string[0], new string[0]),
            [Link] = (new string[0], new string[0]),
            [Ping] = (new string[0], new string[0]),
            [People] = (new[] { "charts", "appts" }, new string[0]),
            [Keep] = (new[] { "appt", "phone" }, new string[0]),
            [Send] = (new[] { "id", "text" }, new[] { "name", "chart" }),
            [Talks] = (new string[0], new string[0]),
            [Talk] = (new[] { "id", "channel", "template", "vars" }, new[] { "name", "chart" }),
            [Lookup] = (new[] { "q" }, new string[0]),
            [Token] = (new[] { "phone" }, new string[0]),
            [Direct] = (new[] { "id", "name", "phone", "channel", "template", "vars" }, new string[0]),
            [Patient] = (new[] { "id", "chart", "channel", "template", "vars" }, new string[0]),
        };

    private static readonly Regex UuidShape = new Regex("^[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}\\z", RegexOptions.CultureInvariant);
    private static readonly Regex ChartShape = new Regex("^[0-9]{1,10}\\z", RegexOptions.CultureInvariant);

    private KakaoAsk(string what) { Do = what; }

    public string Do { get; }

    /// <summary>people: 차트번호(겹친 것은 하나로).</summary>
    public IReadOnlyList<string> Charts { get; private set; } = new string[0];

    /// <summary>people: 예약 id(소문자, 겹친 것은 하나로).</summary>
    public IReadOnlyList<string> Appts { get; private set; } = new string[0];

    /// <summary>keep: 예약 id(소문자).</summary>
    public string Appt { get; private set; } = "";

    /// <summary>keep: 휴대폰(숫자만). null이면 지우기.</summary>
    public string? Phone { get; private set; }

    /// <summary>send · talk · patient: 줄 번호(소문자).</summary>
    public string Id { get; private set; } = "";

    /// <summary>send: `{환자명}`이 남아 있는 글.</summary>
    public string Text { get; private set; } = "";

    /// <summary>talk · patient: 솔라피 채널 번호.</summary>
    public string Channel { get; private set; } = "";

    /// <summary>talk · patient: 솔라피 문구 번호.</summary>
    public string Template { get; private set; } = "";

    /// <summary>talk · patient: [솔라피 빈칸 이름(`#{ }` 뺀 글), 값]. 값에 `{환자명}`이 남아 있을 수 있다.</summary>
    public IReadOnlyList<KeyValuePair<string, string>> Vars { get; private set; } = new KeyValuePair<string, string>[0];

    /// <summary>send · talk: 환자 이름 또는 차트번호(많아야 하나). patient는 늘 차트번호만.</summary>
    public string? Name { get; private set; }

    public string? Chart { get; private set; }

    public static KakaoAsk Read(JsonElement ask)
    {
        if (ask.ValueKind != JsonValueKind.Object) throw Bad();
        var cells = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        foreach (var cell in ask.EnumerateObject())
        {
            if (cells.ContainsKey(cell.Name)) throw Bad();
            cells.Add(cell.Name, cell.Value);
        }
        if (cells.TryGetValue("v", out var v))
        {
            if (v.ValueKind != JsonValueKind.Number || !v.TryGetInt32(out var version) || version != 1) throw Bad();
            cells.Remove("v");
        }
        if (!cells.TryGetValue("do", out var what) || !Envelope.TryGetString(what, out var name) || !Fields.TryGetValue(name, out var fields)) throw Bad();
        cells.Remove("do");
        if (fields.Needed.Any(key => !cells.ContainsKey(key)) || cells.Keys.Any(key => !fields.Needed.Contains(key) && !fields.Optional.Contains(key))) throw Bad();

        var read = new KakaoAsk(name);
        switch (name)
        {
            case Lookup:
                read.Name = Written(cells["q"], MaxName, false);
                break;
            case Token:
                read.Phone = MobileOf(cells["phone"]);
                break;
            case People:
                read.Charts = List(cells["charts"], ChartShape);
                read.Appts = List(cells["appts"], UuidShape).Select(Lower).Distinct(StringComparer.Ordinal).ToList();
                break;
            case Keep:
                read.Appt = Lower(Shaped(cells["appt"], UuidShape));
                read.Phone = cells["phone"].ValueKind == JsonValueKind.Null ? null : MobileOf(cells["phone"]);
                break;
            case Send:
                read.Text = BodyOf(cells["text"]);
                read.SetLine(cells);
                break;
            case Talk:
            case Direct:
            case Patient:
                if (name == Direct) read.Phone = MobileOf(cells["phone"]);
                read.Channel = IdOf(cells["channel"]);
                read.Template = IdOf(cells["template"]);
                read.Vars = VarsOf(cells["vars"]);
                read.SetLine(cells);
                break;
        }
        return read;
    }

    /// <summary>send · talk · patient가 함께 쓰는 칸: 줄 번호와 이름|차트번호(많아야 하나).</summary>
    private void SetLine(Dictionary<string, JsonElement> cells)
    {
        Id = Lower(Shaped(cells["id"], UuidShape));
        if (cells.ContainsKey("name") && cells.ContainsKey("chart")) throw Bad();
        if (cells.TryGetValue("name", out var person)) Name = Written(person, MaxName, false);
        if (cells.TryGetValue("chart", out var chart)) Chart = Shaped(chart, ChartShape);
    }

    private static ProtocolException Bad() => new ProtocolException(ErrorCodes.BadMessage);

    private static string Lower(string uuid) => uuid.ToLowerInvariant();

    private static string Shaped(JsonElement value, Regex shape) =>
        Envelope.TryGetString(value, out var text) && shape.IsMatch(text) ? text : throw Bad();

    private static string MobileOf(JsonElement value) =>
        Envelope.TryGetString(value, out var text) && KakaoPhones.IsMobile(text) ? text : throw Bad();

    /// <summary>솔라피 채널 · 문구 번호.</summary>
    private static string IdOf(JsonElement value) =>
        Envelope.TryGetString(value, out var text) && SolapiUrls.IsId(text) ? text : throw Bad();

    /// <summary>[빈칸 이름, 값] 짝 20개까지. 이름은 겹치지 않고, 값은 1~200자 한 줄.</summary>
    private static List<KeyValuePair<string, string>> VarsOf(JsonElement value)
    {
        if (value.ValueKind != JsonValueKind.Array || value.GetArrayLength() > KakaoText.MaxBlanks) throw Bad();
        var vars = new List<KeyValuePair<string, string>>();
        foreach (var pair in value.EnumerateArray())
        {
            if (pair.ValueKind != JsonValueKind.Array || pair.GetArrayLength() != 2) throw Bad();
            if (!Envelope.TryGetString(pair[0], out var name) || !KakaoText.IsBlankName(name) || vars.Any(v => v.Key == name)) throw Bad();
            vars.Add(new KeyValuePair<string, string>(name, Written(pair[1], MaxValue, false)));
        }
        return vars;
    }

    private static List<string> List(JsonElement value, Regex shape)
    {
        if (value.ValueKind != JsonValueKind.Array || value.GetArrayLength() > MaxList) throw Bad();
        return value.EnumerateArray().Select(item => Shaped(item, shape)).Distinct(StringComparer.Ordinal).ToList();
    }

    /// <summary>줄바꿈을 LF로 맞추기 전 길이로 1,200자까지.</summary>
    private static string BodyOf(JsonElement value) => KakaoText.Lines(Written(value, MaxText, true));

    /// <summary>빈 글이 아니고 max자 이하, 짝 없는 대리쌍·제어 글자가 없는 글(문자 글은 줄바꿈·탭만 받는다).</summary>
    private static string Written(JsonElement value, int max, bool lines)
    {
        if (!Envelope.TryGetString(value, out var text) || text.Length > max || !FieldSpec.IsWellFormedUtf16(text) || text.Trim().Length == 0) throw Bad();
        if (text.Any(c => char.IsControl(c) && !(lines && (c == '\n' || c == '\r' || c == '\t')))) throw Bad();
        return text;
    }
}
