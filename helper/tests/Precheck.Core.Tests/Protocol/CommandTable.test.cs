using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Precheck.Core.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Protocol;

public class CommandTableTests
{
    private static readonly CommandTable Table = CommandTable.LoadEmbedded();

    /// <summary>검사가 통과하면 null, 막히면 오류 번호.</summary>
    private static string? Check(string cmd, string argsJson) => Check(Table, cmd, argsJson);

    private static string? Check(CommandTable table, string cmd, string argsJson)
    {
        try
        {
            table.Validate(Requests.Make(cmd, argsJson));
            return null;
        }
        catch (ProtocolException e)
        {
            return e.Code;
        }
    }

    private static string Period(string from, string to) => "{\"from\":\"" + from + "\",\"to\":\"" + to + "\"}";

    private static string Payload(string innerJson) => "{\"payload\":" + JsonSerializer.Serialize(innerJson) + "}";

    private static string Item(string visitKey = "v-1", string chart = Fake.Chart, string name = Fake.Name,
        string date = "2026-10-01", string memo = "가짜 메모") =>
        "{\"visitKey\":" + JsonSerializer.Serialize(visitKey) + ",\"chart\":" + JsonSerializer.Serialize(chart)
        + ",\"name\":" + JsonSerializer.Serialize(name) + ",\"date\":" + JsonSerializer.Serialize(date)
        + ",\"memo\":" + JsonSerializer.Serialize(memo) + "}";

    private static string Items(params string[] items) => "{\"items\":[" + string.Join(",", items) + "]}";

    private static string ManyItems(int count) =>
        Items(Enumerable.Range(0, count).Select(i => Item(visitKey: "v-" + i)).ToArray());

    // ---- 명령 표 = src/lib/bridge/commands.json --------------------------------------------------

    [Fact(DisplayName = "AC-001.2 도우미가 싣는 명령 표는 src/lib/bridge/commands.json과 바이트까지 같다")]
    public void EmbeddedTableEqualsRepositoryFile()
    {
        var file = File.ReadAllBytes(Repo.PathOf("src", "lib", "bridge", "commands.json"));

        Assert.Equal(file, CommandTable.EmbeddedBytes());
    }

    // google-link AC-8511.1: 수납 명령 여덟(sheet.*, 모두 환자 자료 아님)을 더했다
    // revisit-sync AC-9715.1: 리비짓 명령 넷(status·link·ping은 환자 자료 아님, push는 환자 자료 보내기)을 더했다
    // erp-tab AC-11402.1: ERP 마감 명령 셋(closing.*)과 erp.open(모두 환자 자료 아님)을 더했다
    // phone-memo AC-19115.1: 폰 짝 명령 셋(phone.*)과 bit.listPeriod(모두 환자 자료 아님)를 더했다
    // phone-erp AC-19406.2: 폰에서 시킨 채우기 명령 셋(erp.fill · fillState · fillStop, 모두 환자 자료 아님)을 더했다
    // phone-always AC-19704.3: 늘 연결 명령 둘(phone.host · phone.hostSay, 모두 환자 자료 아님)을 더했다
    [Fact(DisplayName = "AC-001.2 AC-9715.1 AC-11402.1 AC-19115.1 AC-19406.2 AC-19704.3 명령 표에는 design.md 4-3의 명령 12개 + 수납 sheet.* 8개 + 리비짓 revisit.* 4개 + 마감 closing.* 3개 · erp.open + 폰 phone.* 3개 · bit.listPeriod + 폰으로 ERP 채우기 erp.fill · fillState · fillStop + 늘 연결 phone.host · phone.hostSay가 있고 환자 자료 여부가 맞다")]
    public void TableHasTwelveCommands()
    {
        var patient = new[] { "claim.month", "claim.memos", "store.load", "store.save", "bit.input", "sam.latest", "contact.targets", "stats.rows",
            "revisit.push" };
        var notPatient = new[] { "hello", "bit.check", "bit.register", "claim.dates",
            "revenue.days",
            "sheet.status", "sheet.code", "sheet.link", "sheet.import", "sheet.ping", "sheet.catalog", "sheet.months", "sheet.fill",
            "revisit.status", "revisit.link", "revisit.ping",
            "closing.codes", "closing.day", "closing.findCodes", "erp.open",
            "erp.fill", "erp.fillState", "erp.fillStop",
            "phone.pair", "phone.off", "phone.links", "phone.host", "phone.hostSay", "bit.listPeriod" };

        Assert.Equal(patient.Concat(notPatient).OrderBy(n => n, StringComparer.Ordinal),
            Table.Names.OrderBy(n => n, StringComparer.Ordinal));
        foreach (var name in patient) Assert.True(Table.IsPatient(name), name);
        foreach (var name in notPatient) Assert.False(Table.IsPatient(name), name);
        Assert.False(Table.Has("nope"));
        Assert.False(Table.IsPatient("nope"));
    }

    [Fact(DisplayName = "AC-001.2 AC-9715.1 보내는 명령은 store.save·bit.input·revisit.push 셋이고 args는 {payload} 하나다")]
    public void SendCommandsTakePayloadOnly()
    {
        var send = Table.Names.Where(Table.IsSend).OrderBy(n => n, StringComparer.Ordinal).ToArray();
        Assert.Equal(new[] { "bit.input", "revisit.push", "store.save" }, send);

        using var doc = JsonDocument.Parse(CommandTable.EmbeddedBytes());
        foreach (var name in send)
        {
            var args = doc.RootElement.GetProperty("commands").GetProperty(name).GetProperty("args");
            Assert.Equal(new[] { "payload" }, Json.Keys(args));
            Assert.Equal("payload", args.GetProperty("payload").GetProperty("type").GetString());
        }
    }

    [Fact(DisplayName = "AC-001.3 표의 protocol·hostName·origin·extensionId가 정해 둔 값이다")]
    public void TableIdentity()
    {
        Assert.Equal(1, Table.Protocol);
        Assert.Equal("com.seoseungkwan.precheck", Table.HostName);
        Assert.Equal("https://n-medi.vercel.app", Table.Origin);
        Assert.Matches("^[a-p]{32}$", Table.ExtensionId);
        // 와일드카드(*)는 표 어디에도 없다. 글자 꼴 pattern(정규식, erp-tab closing.* 코드 꼴)만 뺀다
        using var doc = JsonDocument.Parse(CommandTable.EmbeddedBytes());
        var texts = TextsOutsidePatterns(doc.RootElement).ToArray();
        Assert.Contains(Table.Origin, texts);
        Assert.Contains("closing.day", texts);
        Assert.All(texts, text => Assert.DoesNotContain("*", text));
    }

    /// <summary>표의 칸 이름과 글자 값 모두(pattern 값만 뺀다).</summary>
    private static IEnumerable<string> TextsOutsidePatterns(JsonElement element)
    {
        if (element.ValueKind == JsonValueKind.String) return new[] { element.GetString()! };
        if (element.ValueKind == JsonValueKind.Array) return element.EnumerateArray().SelectMany(TextsOutsidePatterns);
        if (element.ValueKind != JsonValueKind.Object) return Array.Empty<string>();
        return element.EnumerateObject().SelectMany(property =>
            property.Name == "pattern" && property.Value.ValueKind == JsonValueKind.String
                ? new[] { property.Name }
                : new[] { property.Name }.Concat(TextsOutsidePatterns(property.Value)));
    }

    [Fact(DisplayName = "AC-6402.1 commands.json origin은 새 주소 https://n-medi.vercel.app이고 지금 규칙(https·소문자·와일드카드 금지) 그대로 싣는다")]
    public void TableOriginIsNewAddress()
    {
        var table = CommandTable.Parse(CommandTable.EmbeddedBytes());

        Assert.Equal("https://n-medi.vercel.app", table.Origin);
        Assert.StartsWith("https://", table.Origin);
        Assert.Equal(table.Origin.ToLowerInvariant(), table.Origin);
        Assert.DoesNotContain("*", table.Origin);
    }

    // spec helper-direct: 바로 잇기 창구 주소(directUrl)와 옛 주소(oldOrigin)를 명령 표 맨 위 열쇠로 더한다(design.md 3절)
    [Fact(DisplayName = "AC-10805.3 commands.json directUrl은 ws://127.0.0.1:47613이고 도우미 표가 DirectUrl·DirectPort(47613)로 싣는다")]
    public void TableDirectUrl()
    {
        var table = CommandTable.Parse(CommandTable.EmbeddedBytes());

        Assert.Equal("ws://127.0.0.1:47613", table.DirectUrl);
        Assert.Equal(47613, table.DirectPort);

        using var doc = JsonDocument.Parse(File.ReadAllBytes(Repo.PathOf("src", "lib", "bridge", "commands.json")));
        Assert.Equal(table.DirectUrl, doc.RootElement.GetProperty("directUrl").GetString());
    }

    [Fact(DisplayName = "AC-10801.2 창구가 받는 Origin은 표의 origin(https://n-medi.vercel.app)·oldOrigin(https://seoseungkwanapp.vercel.app) 둘뿐이다")]
    public void TablePageOrigins()
    {
        var table = CommandTable.Parse(CommandTable.EmbeddedBytes());

        Assert.Equal("https://seoseungkwanapp.vercel.app", table.OldOrigin);
        Assert.Equal(new[] { "https://n-medi.vercel.app", "https://seoseungkwanapp.vercel.app" }, new[] { table.Origin, table.OldOrigin });
        Assert.NotEqual(table.Origin, table.OldOrigin);

        using var doc = JsonDocument.Parse(File.ReadAllBytes(Repo.PathOf("src", "lib", "bridge", "commands.json")));
        Assert.Equal(new[] { "protocol", "hostName", "origin", "oldOrigin", "directUrl", "extensionId", "extensionKey", "commands" },
            Json.Keys(doc.RootElement));
    }

    [Fact(DisplayName = "AC-001.3 extensionId는 extensionKey(공개키 DER)의 SHA-256 앞 32자를 a~p로 바꾼 것이다")]
    public void ExtensionIdMatchesKey()
    {
        var der = Convert.FromBase64String(Table.ExtensionKey);
        using var sha = SHA256.Create();
        var hex = BitConverter.ToString(sha.ComputeHash(der)).Replace("-", "").ToLowerInvariant().Substring(0, 32);
        var id = new string(hex.Select(c => (char)('a' + Convert.ToInt32(c.ToString(), 16))).ToArray());

        Assert.Equal(id, Table.ExtensionId);
    }

    // ---- 명령 이름 ------------------------------------------------------------------------------

    [Theory(DisplayName = "AC-001.2 표에 없는 cmd면 E-HELPER-UNKNOWN-COMMAND")]
    [InlineData("nope")]
    [InlineData("Hello")]
    [InlineData("hello ")]
    [InlineData("")]
    [InlineData(Fake.Name)]
    [InlineData("__proto__")]
    public void UnknownCommand(string cmd)
    {
        Assert.Equal("E-HELPER-UNKNOWN-COMMAND", Check(cmd, "{}"));
    }

    // ---- 칸 없음·모르는 칸 ------------------------------------------------------------------------

    [Theory(DisplayName = "AC-001.2 칸이 없는 명령은 빈 args만 받는다")]
    [InlineData("hello")]
    [InlineData("bit.check")]
    [InlineData("bit.register")]
    public void EmptyArgsCommands(string cmd)
    {
        Assert.Null(Check(cmd, "{}"));
        Assert.Equal("E-HELPER-BAD-MESSAGE", Check(cmd, "{\"x\":1}"));
        Assert.Equal("E-HELPER-BAD-MESSAGE", Check(cmd, "{\"name\":\"" + Fake.Name + "\"}"));
    }

    [Theory(DisplayName = "AC-001.2 args에 모르는 칸·같은 칸 두 번·빠진 칸이 있으면 E-HELPER-BAD-MESSAGE")]
    [InlineData("claim.month", "{\"from\":\"2026-10-01\",\"to\":\"2026-10-31\",\"chart\":\"900001\"}")]
    [InlineData("claim.month", "{\"from\":\"2026-10-01\"}")]
    [InlineData("claim.month", "{\"to\":\"2026-10-31\"}")]
    [InlineData("claim.month", "{\"from\":\"2026-10-01\",\"from\":\"2026-10-02\",\"to\":\"2026-10-31\"}")]
    [InlineData("claim.dates", "{}")]
    [InlineData("store.load", "{\"months\":[\"2026-10\"],\"extra\":true}")]
    public void UnknownOrMissingFields(string cmd, string args)
    {
        Assert.Equal("E-HELPER-BAD-MESSAGE", Check(cmd, args));
    }

    // ---- 날짜·기간 -------------------------------------------------------------------------------

    [Theory(DisplayName = "AC-001.2 날짜 칸은 YYYY-MM-DD 실제 있는 날만 받는다")]
    [InlineData("2026-02-29")]
    [InlineData("2026-13-01")]
    [InlineData("2026-10-32")]
    [InlineData("2026-1-01")]
    [InlineData("20261001")]
    [InlineData("2026-10-01T00:00:00")]
    [InlineData("2026-10-01 ")]
    [InlineData("２０２６-10-01")]
    public void RejectsBadDates(string from)
    {
        Assert.Equal("E-HELPER-BAD-MESSAGE", Check("claim.month", Period(from, "2026-10-31")));
    }

    [Theory(DisplayName = "AC-001.2 날짜 칸이 글자가 아니면(틀린 종류) E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"from\":20261001,\"to\":\"2026-10-31\"}")]
    [InlineData("{\"from\":null,\"to\":\"2026-10-31\"}")]
    [InlineData("{\"from\":[\"2026-10-01\"],\"to\":\"2026-10-31\"}")]
    public void RejectsWrongDateKinds(string args)
    {
        Assert.Equal("E-HELPER-BAD-MESSAGE", Check("claim.month", args));
    }

    [Fact(DisplayName = "AC-001.2 2024-02-29처럼 윤날은 받는다")]
    public void AcceptsLeapDay()
    {
        Assert.Null(Check("claim.month", Period("2024-02-01", "2024-02-29")));
    }

    [Theory(DisplayName = "AC-001.2 기간은 from ≤ to, 시작·끝 날을 함께 세어 명령마다 최대 날 수 이하")]
    [InlineData("claim.month", "2026-10-01", "2026-11-04", null)]                       // 35일, 달을 넘김
    [InlineData("claim.month", "2026-10-01", "2026-11-05", "E-HELPER-BAD-MESSAGE")]     // 36일
    [InlineData("claim.month", "2026-10-15", "2026-10-15", null)]                       // 하루
    [InlineData("claim.month", "2026-10-02", "2026-10-01", "E-HELPER-BAD-MESSAGE")]     // from > to
    [InlineData("claim.month", "2026-12-15", "2027-01-18", null)]                       // 해를 넘김 35일
    [InlineData("claim.dates", "2025-10-01", "2026-11-04", null)]                       // 400일
    [InlineData("claim.dates", "2025-10-01", "2026-11-05", "E-HELPER-BAD-MESSAGE")]     // 401일
    [InlineData("claim.memos", "2025-10-01", "2026-11-04", null)]
    [InlineData("claim.memos", "2025-10-01", "2026-11-05", "E-HELPER-BAD-MESSAGE")]
    [InlineData("stats.rows", "2024-09-01", "2026-11-09", null)]                        // 800일
    [InlineData("stats.rows", "2024-09-01", "2026-11-10", "E-HELPER-BAD-MESSAGE")]      // 801일
    public void PeriodLimits(string cmd, string from, string to, string? expected)
    {
        Assert.Equal(expected, Check(cmd, Period(from, to)));
    }

    [Theory(DisplayName = "AC-001.2 contact.targets는 kind(followup·injection)와 1,100일 이하 기간")]
    [InlineData("followup", "2026-07-01", "2026-10-28", null)]
    [InlineData("injection", "2023-10-26", "2026-10-29", null)]                         // 1,100일
    [InlineData("injection", "2023-10-25", "2026-10-29", "E-HELPER-BAD-MESSAGE")]       // 1,101일
    [InlineData("other", "2026-07-01", "2026-10-28", "E-HELPER-BAD-MESSAGE")]
    [InlineData("Followup", "2026-07-01", "2026-10-28", "E-HELPER-BAD-MESSAGE")]
    public void ContactTargets(string kind, string from, string to, string? expected)
    {
        var args = "{\"kind\":\"" + kind + "\",\"from\":\"" + from + "\",\"to\":\"" + to + "\"}";
        Assert.Equal(expected, Check("contact.targets", args));
    }

    [Theory(DisplayName = "AC-2801.5 contact.targets kind에 lapsed·reservation을 더했다(1,100일 한도 그대로), 글자가 다르면 E-HELPER-BAD-MESSAGE")]
    [InlineData("lapsed", "2024-10-31", "2026-09-30", null)]
    [InlineData("lapsed", "2023-10-26", "2026-10-29", null)]                            // 1,100일
    [InlineData("lapsed", "2023-10-25", "2026-10-29", "E-HELPER-BAD-MESSAGE")]          // 1,101일
    [InlineData("reservation", "2026-09-30", "2026-11-13", null)]
    [InlineData("Reservation", "2026-09-30", "2026-11-13", "E-HELPER-BAD-MESSAGE")]
    [InlineData("reservations", "2026-09-30", "2026-11-13", "E-HELPER-BAD-MESSAGE")]
    [InlineData("lapsed ", "2024-10-31", "2026-09-30", "E-HELPER-BAD-MESSAGE")]
    public void ContactTargetsListKinds(string kind, string from, string to, string? expected)
    {
        var args = "{\"kind\":\"" + kind + "\",\"from\":\"" + from + "\",\"to\":\"" + to + "\"}";
        Assert.Equal(expected, Check("contact.targets", args));
    }

    // kakao-alimtalk AC-11315.1: 카톡알림 kind kakao와 선택 칸 ask(json 객체)를 더했다(명령 이름 없음)
    [Fact(DisplayName = "AC-2801.5 AC-4902.1 AC-5903.4 AC-9715.1 commands.json의 contact.targets kind 값은 followup·injection·lapsed·reservation·sunap·calfind·calday·lastvisit·kakao 아홉이고 명령 이름은 그대로, 칸은 kind·from·to + 선택 q·ask다")]
    public void ContactTargetsKindValues()
    {
        using var doc = JsonDocument.Parse(File.ReadAllBytes(Repo.PathOf("src", "lib", "bridge", "commands.json")));
        var targets = doc.RootElement.GetProperty("commands").GetProperty("contact.targets");
        var args = targets.GetProperty("args");
        Assert.Equal(new[] { "kind", "from", "to", "q", "ask" }, args.EnumerateObject().Select(p => p.Name).ToArray());
        Assert.Equal("enum", args.GetProperty("kind").GetProperty("type").GetString());
        Assert.Equal(new[] { "followup", "injection", "lapsed", "reservation", "sunap", "calfind", "calday", "lastvisit", "kakao" }, args.GetProperty("kind").GetProperty("values").EnumerateArray().Select(v => v.GetString()).ToArray());
        Assert.True(targets.GetProperty("patient").GetBoolean());
        Assert.Equal(1100, targets.GetProperty("maxDays").GetInt32());
        Assert.True(Table.Has("contact.targets"));
        Assert.True(Table.IsPatient("contact.targets"));
    }

    [Theory(DisplayName = "AC-4902.1 contact.targets kind에 sunap을 더했다(하루 from = to, 1,100일 한도 그대로), 글자가 다르면 E-HELPER-BAD-MESSAGE")]
    [InlineData("sunap", "2026-10-30", "2026-10-30", null)]
    [InlineData("sunap", "2026-08-29", "2026-08-29", null)]
    [InlineData("Sunap", "2026-10-30", "2026-10-30", "E-HELPER-BAD-MESSAGE")]
    [InlineData("sunap ", "2026-10-30", "2026-10-30", "E-HELPER-BAD-MESSAGE")]
    [InlineData("sunap", "2026-10-31", "2026-10-30", "E-HELPER-BAD-MESSAGE")]   // from > to
    [InlineData("sunap", "2026-10-30", "2026-13-01", "E-HELPER-BAD-MESSAGE")]
    public void ContactTargetsSunapKind(string kind, string from, string to, string? expected)
    {
        var args = "{\"kind\":\"" + kind + "\",\"from\":\"" + from + "\",\"to\":\"" + to + "\"}";
        Assert.Equal(expected, Check("contact.targets", args));
    }

    [Theory(DisplayName = "AC-5903.4 contact.targets kind에 calfind·calday를 더했고 선택 칸 q는 글자 1~20자만 받는다(1,100일 한도 그대로, 글자가 다르면 E-HELPER-BAD-MESSAGE)")]
    [InlineData("{\"kind\":\"calfind\",\"from\":\"2026-10-30\",\"to\":\"2026-10-30\",\"q\":\"가상\"}", null)]
    [InlineData("{\"kind\":\"calfind\",\"from\":\"2026-10-30\",\"to\":\"2026-10-30\",\"q\":\"가상가상가상가상가상가상가상가상가상가상\"}", null)]   // 20자
    [InlineData("{\"kind\":\"calfind\",\"from\":\"2026-10-30\",\"to\":\"2026-10-30\",\"q\":\"가상가상가상가상가상가상가상가상가상가상가\"}", "E-HELPER-BAD-MESSAGE")]   // 21자
    [InlineData("{\"kind\":\"calfind\",\"from\":\"2026-10-30\",\"to\":\"2026-10-30\",\"q\":\"\"}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"kind\":\"calfind\",\"from\":\"2026-10-30\",\"to\":\"2026-10-30\",\"q\":12}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"kind\":\"calfind\",\"from\":\"2026-10-30\",\"to\":\"2026-10-30\",\"q\":null}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"kind\":\"calfind\",\"from\":\"2026-10-30\",\"to\":\"2026-10-30\"}", null)]          // q가 있어야 하는지는 처리기가 본다
    [InlineData("{\"kind\":\"calday\",\"from\":\"2026-10-26\",\"to\":\"2026-11-30\"}", null)]
    [InlineData("{\"kind\":\"calday\",\"from\":\"2026-10-26\",\"to\":\"2026-10-31\",\"q\":\"가상\"}", null)]   // q가 없어야 하는지는 처리기가 본다
    [InlineData("{\"kind\":\"Calfind\",\"from\":\"2026-10-30\",\"to\":\"2026-10-30\",\"q\":\"가상\"}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"kind\":\"calday \",\"from\":\"2026-10-26\",\"to\":\"2026-10-31\"}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"kind\":\"calday\",\"from\":\"2026-10-26\",\"to\":\"2026-10-31\",\"Q\":\"가상\"}", "E-HELPER-BAD-MESSAGE")]
    public void ContactTargetsCalendarArgs(string args, string? expected)
    {
        Assert.Equal(expected, Check("contact.targets", args));
    }

    [Theory(DisplayName = "AC-4902.5 store.save 안쪽 칸 sunap?은 객체만 받는다(명령 표 {type:'json', of:'object', optional:true})")]
    [InlineData("{\"month\":\"2026-10\",\"sunap\":{}}", null)]
    [InlineData("{\"month\":\"2026-10\",\"sunap\":{\"2026-10-30\":{\"closedAt\":\"2026-10-30T09:30:00.000Z\"}}}", null)]
    [InlineData("{\"month\":\"2026-10\",\"sunap\":[]}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"month\":\"2026-10\",\"sunap\":\"x\"}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"month\":\"2026-10\",\"sunap\":null}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"month\":\"2026-10\",\"Sunap\":{}}", "E-HELPER-BAD-MESSAGE")]
    public void StoreSaveSunapField(string inner, string? expected)
    {
        Assert.Equal(expected, Check("store.save", Payload(inner)));
    }

    [Fact(DisplayName = "AC-4902.5 commands.json store.save payload.fields의 sunap은 {type:'json', of:'object', optional:true}이고 다른 칸은 그대로다(phone-always가 visits를 더함)")]
    public void StoreSaveSunapFieldShape()
    {
        using var doc = JsonDocument.Parse(File.ReadAllBytes(Repo.PathOf("src", "lib", "bridge", "commands.json")));
        var fields = doc.RootElement.GetProperty("commands").GetProperty("store.save").GetProperty("args").GetProperty("payload").GetProperty("fields");
        Assert.Equal(new[] { "month", "drafts", "done", "journal", "sunap", "contact", "settings", "visits" }, Json.Keys(fields));
        Assert.Equal("{\"type\":\"json\",\"of\":\"object\",\"optional\":true}", fields.GetProperty("sunap").GetRawText().Replace(" ", ""));
    }

    [Fact(DisplayName = "AC-001.2 contact.targets에 kind가 없으면 E-HELPER-BAD-MESSAGE")]
    public void ContactTargetsNeedsKind()
    {
        Assert.Equal("E-HELPER-BAD-MESSAGE", Check("contact.targets", Period("2026-07-01", "2026-10-28")));
    }

    // ---- store.load ---------------------------------------------------------------------------

    [Theory(DisplayName = "AC-001.2 store.load는 months(YYYY-MM 1~24개)·settings·contact(참·거짓)만, 모두 생략 가능")]
    [InlineData("{}", null)]
    [InlineData("{\"months\":[\"2026-10\"]}", null)]
    [InlineData("{\"months\":[\"2026-10\",\"2026-09\"],\"settings\":true,\"contact\":false}", null)]
    [InlineData("{\"months\":[]}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"months\":[\"2026-13\"]}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"months\":[\"2026-1\"]}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"months\":[\"2026-10-01\"]}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"months\":\"2026-10\"}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"months\":[202610]}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"settings\":\"yes\"}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"contact\":1}", "E-HELPER-BAD-MESSAGE")]
    public void StoreLoad(string args, string? expected)
    {
        Assert.Equal(expected, Check("store.load", args));
    }

    [Fact(DisplayName = "AC-001.2 store.load months는 24개까지")]
    public void StoreLoadMonthCount()
    {
        string Months(int n) => "{\"months\":[" + string.Join(",", Enumerable.Range(0, n)
            .Select(i => "\"" + new DateTime(2024, 1, 1).AddMonths(i).ToString("yyyy-MM") + "\"")) + "]}";

        Assert.Null(Check("store.load", Months(24)));
        Assert.Equal("E-HELPER-BAD-MESSAGE", Check("store.load", Months(25)));
    }

    // ---- 보내는 명령: payload ----------------------------------------------------------------------

    [Fact(DisplayName = "AC-001.2 store.save payload를 풀어 안쪽 모양으로 검사하고 처리기에는 푼 값을 넘긴다")]
    public void StoreSavePayloadIsUnpacked()
    {
        var request = Requests.Make("store.save", Payload("{\"month\":\"2026-10\",\"drafts\":{\"v-1\":\"가짜 메모\"},\"done\":{}}"));

        Table.Validate(request);

        Assert.Equal(JsonValueKind.Object, request.Args.ValueKind);
        Assert.Equal("2026-10", request.Args.GetProperty("month").GetString());
        Assert.Equal("가짜 메모", request.Args.GetProperty("drafts").GetProperty("v-1").GetString());
        Assert.False(request.Args.TryGetProperty("payload", out _));
    }

    [Theory(DisplayName = "AC-001.2 store.save 안쪽 칸: month?·drafts?·done?·journal?·contact?·settings?")]
    [InlineData("{}", null)]
    [InlineData("{\"settings\":{\"rules\":{}}}", null)]
    [InlineData("{\"contact\":{\"x\":1},\"journal\":{\"y\":[1,2]}}", null)]
    [InlineData("{\"month\":\"2026-13\"}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"drafts\":[]}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"done\":\"x\"}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"chart\":\"900001\"}", "E-HELPER-BAD-MESSAGE")]
    public void StoreSaveInnerShape(string inner, string? expected)
    {
        Assert.Equal(expected, Check("store.save", Payload(inner)));
    }

    [Theory(DisplayName = "AC-001.2 payload가 글자가 아니거나 풀리지 않거나 객체가 아니면 E-HELPER-BAD-MESSAGE")]
    [InlineData("store.save", "{\"payload\":{\"month\":\"2026-10\"}}")]
    [InlineData("store.save", "{\"payload\":\"{\\\"month\\\":\"}")]
    [InlineData("store.save", "{\"payload\":\"not json\"}")]
    [InlineData("store.save", "{\"payload\":\"[]\"}")]
    [InlineData("store.save", "{\"payload\":\"null\"}")]
    [InlineData("store.save", "{\"payload\":\"\"}")]
    [InlineData("store.save", "{}")]
    [InlineData("store.save", "{\"payload\":\"{}\",\"month\":\"2026-10\"}")]
    [InlineData("store.save", "{\"month\":\"2026-10\"}")]
    [InlineData("bit.input", "{\"payload\":{\"items\":[]}}")]
    [InlineData("bit.input", "{\"payload\":\"{\\\"items\\\":[\"}")]
    public void BadPayload(string cmd, string args)
    {
        Assert.Equal("E-HELPER-BAD-MESSAGE", Check(cmd, args));
    }

    [Fact(DisplayName = "AC-001.2 bit.input payload의 items를 풀어 처리기에 넘긴다")]
    public void BitInputPayloadIsUnpacked()
    {
        var request = Requests.Make("bit.input", Payload(Items(Item())));

        Table.Validate(request);

        var item = request.Args.GetProperty("items")[0];
        Assert.Equal(Fake.Chart, item.GetProperty("chart").GetString());
        Assert.Equal(Fake.Name, item.GetProperty("name").GetString());
    }

    [Fact(DisplayName = "AC-001.2 bit.input 묶음은 1~500개, 500개를 넘으면 E-HELPER-BAD-MESSAGE")]
    public void BitInputBatchSize()
    {
        Assert.Null(Check("bit.input", Payload(ManyItems(500))));
        Assert.Equal("E-HELPER-BAD-MESSAGE", Check("bit.input", Payload(ManyItems(501))));
        Assert.Equal("E-HELPER-BAD-MESSAGE", Check("bit.input", Payload(Items())));
    }

    public static TheoryData<string> BadItems => new TheoryData<string>
    {
        Item(chart: "90000a"),
        Item(chart: "900001\n"),
        Item(chart: ""),
        Item(chart: new string('9', 21)),
        Item(chart: "９00001"),
        Item(name: ""),
        Item(name: new string('가', 101)),
        Item(date: "2026-02-29"),
        Item(date: "2026/10/01"),
        Item(memo: ""),
        Item(memo: new string('메', 32001)),
        Item(visitKey: ""),
        Item(visitKey: new string('k', 65)),
        "{\"visitKey\":\"v-1\",\"chart\":\"900001\",\"name\":\"가상환자01\",\"date\":\"2026-10-01\",\"memo\":\"m\",\"phone\":\"010-0000-0001\"}",
        "{\"visitKey\":\"v-1\",\"chart\":900001,\"name\":\"가상환자01\",\"date\":\"2026-10-01\",\"memo\":\"m\"}",
        "\"" + Fake.Chart + "\"",
    };

    [Theory(DisplayName = "AC-001.2 bit.input 항목 칸이 틀리면(차트번호 숫자 1~20자·이름 1~100자·날짜·메모 1~32,000자) E-HELPER-BAD-MESSAGE")]
    [MemberData(nameof(BadItems))]
    public void BitInputBadItem(string item)
    {
        Assert.Equal("E-HELPER-BAD-MESSAGE", Check("bit.input", Payload(Items(Item(visitKey: "ok"), item))));
    }

    /// <summary>메모가 이모지 중간에서 잘려 짝 없는 대리쌍 이스케이프(\ud83d)로 온 항목 JSON.</summary>
    private const string LoneSurrogateMemoItem =
        "{\"visitKey\":\"v-1\",\"chart\":\"900001\",\"name\":\"가상환자01\",\"date\":\"2026-10-01\",\"memo\":\"가짜 메모\\ud83d\"}";

    public static TheoryData<string, string> LoneSurrogateArgs => new TheoryData<string, string>
    {
        { "bit.input", Payload(Items(LoneSurrogateMemoItem)) },
        { "bit.input", "{\"payload\":\"\\ud83d\"}" },
        { "store.save", Payload("{\"month\":\"\\ud83d\"}") },
        { "store.save", Payload("{\"drafts\":{},\"\\udfff\":{}}") },
        { "claim.month", "{\"from\":\"\\ud800\",\"to\":\"2026-10-31\"}" },
        { "contact.targets", "{\"kind\":\"followup\\udfff\",\"from\":\"2026-10-01\",\"to\":\"2026-10-02\"}" },
        { "hello", "{\"\\ud800\":1}" },
    };

    [Theory(DisplayName = "AC-001.2 args·payload 글자나 칸 이름에 짝 없는 대리쌍 이스케이프가 있으면 E-HELPER-BAD-MESSAGE")]
    [MemberData(nameof(LoneSurrogateArgs))]
    public void LoneSurrogateEscapesAreBadMessage(string cmd, string args)
    {
        Assert.Equal("E-HELPER-BAD-MESSAGE", Check(cmd, args));
    }

    [Fact(DisplayName = "AC-001.2 bit.input 칸 경계값(차트 20자리·이름 100자·메모 32,000자·visitKey 64자)은 받는다")]
    public void BitInputBoundaries()
    {
        var item = Item(visitKey: new string('k', 64), chart: new string('9', 20), name: new string('가', 100),
            memo: new string('메', 32000));

        Assert.Null(Check("bit.input", Payload(Items(item))));
    }

    // ---- revisit-sync AC-9715.1 리비짓 명령 넷 · contact.targets kind lastvisit --------------------------

    private static string RevisitPayload(string run = "open", string? from = "2026-10-29", string? to = "2026-10-30", string dry = "false",
        string tagNames = "[\"F/U예정\"]", string tags = "{\"900001\":[0]}", string v = "1", string extra = "") =>
        "{\"v\":" + v + ",\"run\":\"" + run + "\""
        + (from == null ? "" : ",\"from\":\"" + from + "\"")
        + (to == null ? "" : ",\"to\":\"" + to + "\"")
        + ",\"dry\":" + dry + ",\"tagNames\":" + tagNames + ",\"tags\":" + tags + extra + "}";

    [Fact(DisplayName = "AC-9715.1 commands.json의 revisit.* 넷은 status·link·ping·push 차례로 sheet.fill 바로 뒤에 있고 design.md 3-9 글 그대로다(Revisit 시험이 쓰는 RevisitTable.Design과 같다)")]
    public void RevisitCommandsMatchDesign()
    {
        using var doc = JsonDocument.Parse(File.ReadAllBytes(Repo.PathOf("src", "lib", "bridge", "commands.json")));
        var commands = doc.RootElement.GetProperty("commands");
        var names = commands.EnumerateObject().Select(p => p.Name).ToArray();
        Assert.Equal(new[] { "revisit.status", "revisit.link", "revisit.ping", "revisit.push" }, names.Skip(Array.IndexOf(names, "sheet.fill") + 1).Take(4).ToArray());
        Assert.Equal(4, names.Count(name => name.StartsWith("revisit.", StringComparison.Ordinal)));

        using var design = JsonDocument.Parse(Precheck.Core.Tests.Revisit.RevisitTable.Design);
        Assert.Equal(new[] { "revisit.status", "revisit.link", "revisit.ping", "revisit.push" }, Json.Keys(design.RootElement));
        foreach (var spec in design.RootElement.EnumerateObject())
        {
            Assert.Equal(JsonSerializer.Serialize(spec.Value), JsonSerializer.Serialize(commands.GetProperty(spec.Name)));
        }
    }

    [Fact(DisplayName = "AC-9715.1 revisit.status·link·ping은 환자 자료 아님·보내기 아님, revisit.push는 환자 자료 보내기 명령이다(confirm은 link만, args는 payload 하나)")]
    public void RevisitCommandKinds()
    {
        foreach (var name in new[] { "revisit.status", "revisit.link", "revisit.ping" })
        {
            Assert.True(Table.Has(name), name);
            Assert.False(Table.IsPatient(name), name);
            Assert.False(Table.IsSend(name), name);
        }
        Assert.True(Table.IsPatient("revisit.push"));
        Assert.True(Table.IsSend("revisit.push"));

        using var doc = JsonDocument.Parse(CommandTable.EmbeddedBytes());
        var commands = doc.RootElement.GetProperty("commands");
        var confirm = commands.EnumerateObject()
            .Where(p => p.Name.StartsWith("revisit.", StringComparison.Ordinal) || p.Name.StartsWith("sheet.", StringComparison.Ordinal))
            .Where(p => p.Value.TryGetProperty("confirm", out var c) && c.GetBoolean())
            .Select(p => p.Name).ToArray();
        Assert.Equal(new[] { "sheet.link", "revisit.link" }, confirm);
        var fields = commands.GetProperty("revisit.push").GetProperty("args").GetProperty("payload").GetProperty("fields");
        Assert.Equal(new[] { "v", "run", "from", "to", "dry", "tagNames", "tags" }, Json.Keys(fields));
    }

    [Theory(DisplayName = "AC-9715.1 revisit.status·link·ping은 빈 args만 받는다(열쇠·병원 번호 칸 없음)")]
    [InlineData("revisit.status")]
    [InlineData("revisit.link")]
    [InlineData("revisit.ping")]
    public void RevisitSmallCommandsTakeNoArgs(string cmd)
    {
        Assert.Null(Check(cmd, "{}"));
        Assert.Equal("E-HELPER-BAD-MESSAGE", Check(cmd, "{\"clientId\":\"fake-client\"}"));
        Assert.Equal("E-HELPER-BAD-MESSAGE", Check(cmd, "{\"secret\":\"fake-secret\"}"));
        Assert.Equal("E-HELPER-BAD-MESSAGE", Check(cmd, "{\"hospital\":1234}"));
    }

    [Fact(DisplayName = "AC-9715.1 revisit.push payload를 풀어 안쪽 모양으로 검사하고 처리기에는 푼 값(v·run·from·to·dry·tagNames·tags)을 넘긴다")]
    public void RevisitPushPayloadIsUnpacked()
    {
        var request = Requests.Make("revisit.push", Payload(RevisitPayload()));

        Table.Validate(request);

        Assert.Equal(new[] { "v", "run", "from", "to", "dry", "tagNames", "tags" }, Json.Keys(request.Args));
        Assert.Equal("open", request.Args.GetProperty("run").GetString());
        Assert.Equal("F/U예정", request.Args.GetProperty("tagNames")[0].GetString());
        Assert.Equal(0, request.Args.GetProperty("tags").GetProperty("900001")[0].GetInt32());
        Assert.False(request.Args.TryGetProperty("payload", out _));
    }

    public static TheoryData<string, string?> RevisitPushPayloads => new TheoryData<string, string?>
    {
        { RevisitPayload(), null },
        { RevisitPayload(run: "first", from: "2025-12-01", to: "2026-11-30"), null },
        { RevisitPayload(run: "evening"), null },
        { RevisitPayload(run: "manual", from: null, to: null, dry: "true", tagNames: "[]", tags: "{}"), null },   // 기간 없음 · 꼬리표 없음(둘 다 있는지는 처리기가 본다)
        { RevisitPayload(tagNames: "[\"가\",\"나\",\"다\",\"라\",\"마\",\"바\",\"사\",\"아\",\"자\",\"차\"]"), null },   // 10개
        { RevisitPayload(tagNames: "[\"" + new string('가', 20) + "\"]"), null },   // 20자
        { RevisitPayload(tags: "{\"900001\":[0],\"900002\":[]}"), null },   // 값 모양은 처리기가 본다(json of object)
        { RevisitPayload(v: "2"), "E-HELPER-BAD-MESSAGE" },
        { RevisitPayload(v: "0"), "E-HELPER-BAD-MESSAGE" },
        { RevisitPayload(v: "\"1\""), "E-HELPER-BAD-MESSAGE" },
        { RevisitPayload(run: "daily"), "E-HELPER-BAD-MESSAGE" },
        { RevisitPayload(run: "Open"), "E-HELPER-BAD-MESSAGE" },
        { RevisitPayload(from: "2026-02-29"), "E-HELPER-BAD-MESSAGE" },
        { RevisitPayload(to: "20261030"), "E-HELPER-BAD-MESSAGE" },
        { RevisitPayload(dry: "\"false\""), "E-HELPER-BAD-MESSAGE" },
        { RevisitPayload(dry: "0"), "E-HELPER-BAD-MESSAGE" },
        { RevisitPayload(tagNames: "[\"F/U 예정\"]"), "E-HELPER-BAD-MESSAGE" },   // 빈칸
        { RevisitPayload(tagNames: "[\"\"]"), "E-HELPER-BAD-MESSAGE" },
        { RevisitPayload(tagNames: "[\"" + new string('가', 21) + "\"]"), "E-HELPER-BAD-MESSAGE" },
        { RevisitPayload(tagNames: "[\"가\",\"나\",\"다\",\"라\",\"마\",\"바\",\"사\",\"아\",\"자\",\"차\",\"카\"]"), "E-HELPER-BAD-MESSAGE" },   // 11개
        { RevisitPayload(tagNames: "[1]"), "E-HELPER-BAD-MESSAGE" },
        { RevisitPayload(tagNames: "\"F/U예정\""), "E-HELPER-BAD-MESSAGE" },
        { RevisitPayload(tags: "[]"), "E-HELPER-BAD-MESSAGE" },
        { RevisitPayload(tags: "null"), "E-HELPER-BAD-MESSAGE" },
        { RevisitPayload(tags: "\"900001\""), "E-HELPER-BAD-MESSAGE" },
        { RevisitPayload(extra: ",\"name\":\"" + Fake.Name + "\""), "E-HELPER-BAD-MESSAGE" },
        { RevisitPayload(extra: ",\"rrn\":\"900101-1\""), "E-HELPER-BAD-MESSAGE" },
        { "{\"run\":\"open\",\"dry\":false,\"tagNames\":[],\"tags\":{}}", "E-HELPER-BAD-MESSAGE" },   // v 없음
        { "{\"v\":1,\"dry\":false,\"tagNames\":[],\"tags\":{}}", "E-HELPER-BAD-MESSAGE" },   // run 없음
        { "{\"v\":1,\"run\":\"open\",\"tagNames\":[],\"tags\":{}}", "E-HELPER-BAD-MESSAGE" },   // dry 없음
        { "{\"v\":1,\"run\":\"open\",\"dry\":false,\"tags\":{}}", "E-HELPER-BAD-MESSAGE" },   // tagNames 없음
        { "{\"v\":1,\"run\":\"open\",\"dry\":false,\"tagNames\":[]}", "E-HELPER-BAD-MESSAGE" },   // tags 없음
    };

    [Theory(DisplayName = "AC-9715.1 revisit.push 안쪽 칸: v는 1, run은 first·open·evening·manual, from?·to?는 날짜, dry는 참거짓, tagNames는 빈칸 없는 1~20자 0~10개, tags는 객체 — 모르는 칸·빠진 칸·틀린 종류는 E-HELPER-BAD-MESSAGE")]
    [MemberData(nameof(RevisitPushPayloads))]
    public void RevisitPushInnerShape(string inner, string? expected)
    {
        Assert.Equal(expected, Check("revisit.push", Payload(inner)));
    }

    [Theory(DisplayName = "AC-9715.1 revisit.push payload가 글자가 아니거나 풀리지 않거나 객체가 아니거나 다른 칸이 있으면 E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"payload\":{\"v\":1}}")]
    [InlineData("{\"payload\":\"not json\"}")]
    [InlineData("{\"payload\":\"[]\"}")]
    [InlineData("{\"payload\":\"\"}")]
    [InlineData("{}")]
    [InlineData("{\"payload\":\"{}\",\"dry\":true}")]
    public void RevisitPushBadPayload(string args)
    {
        Assert.Equal("E-HELPER-BAD-MESSAGE", Check("revisit.push", args));
    }

    [Theory(DisplayName = "AC-9715.1 contact.targets kind에 lastvisit을 더했다(1,100일 한도 그대로), 글자가 다르면 E-HELPER-BAD-MESSAGE")]
    [InlineData("lastvisit", "2024-12-01", "2026-11-30", null)]
    [InlineData("lastvisit", "2023-10-26", "2026-10-29", null)]                         // 1,100일
    [InlineData("lastvisit", "2023-10-25", "2026-10-29", "E-HELPER-BAD-MESSAGE")]       // 1,101일
    [InlineData("lastvisit", "2026-11-30", "2026-11-29", "E-HELPER-BAD-MESSAGE")]       // from > to
    [InlineData("lastVisit", "2024-12-01", "2026-11-30", "E-HELPER-BAD-MESSAGE")]
    [InlineData("lastvisit ", "2024-12-01", "2026-11-30", "E-HELPER-BAD-MESSAGE")]
    [InlineData("last", "2024-12-01", "2026-11-30", "E-HELPER-BAD-MESSAGE")]
    public void ContactTargetsLastVisitKind(string kind, string from, string to, string? expected)
    {
        var args = "{\"kind\":\"" + kind + "\",\"from\":\"" + from + "\",\"to\":\"" + to + "\"}";
        Assert.Equal(expected, Check("contact.targets", args));
    }

    // ---- kakao-alimtalk AC-11315.1 contact.targets kind kakao · 선택 칸 ask ----------------------------

    [Theory(DisplayName = "AC-11315.1 contact.targets에 kind kakao와 선택 칸 ask(json 객체)를 더했다: 표는 ask가 객체인지만 보고(안쪽은 KakaoAsk) 글자·배열·null이면 E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"kind\":\"kakao\",\"from\":\"2026-12-12\",\"to\":\"2026-12-12\",\"ask\":{\"do\":\"status\"}}", null)]
    [InlineData("{\"kind\":\"kakao\",\"from\":\"2026-12-12\",\"to\":\"2026-12-12\",\"ask\":{}}", null)]       // 안쪽은 처리기가 본다
    [InlineData("{\"kind\":\"kakao\",\"from\":\"2026-12-12\",\"to\":\"2026-12-12\"}", null)]                    // ask가 있어야 하는지도 처리기가 본다
    [InlineData("{\"kind\":\"lapsed\",\"from\":\"2024-12-01\",\"to\":\"2026-11-30\",\"ask\":{\"do\":\"status\"}}", null)]
    [InlineData("{\"kind\":\"kakao\",\"from\":\"2026-12-12\",\"to\":\"2026-12-12\",\"ask\":\"status\"}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"kind\":\"kakao\",\"from\":\"2026-12-12\",\"to\":\"2026-12-12\",\"ask\":[{\"do\":\"status\"}]}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"kind\":\"kakao\",\"from\":\"2026-12-12\",\"to\":\"2026-12-12\",\"ask\":null}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"kind\":\"kakao\",\"from\":\"2026-12-12\",\"to\":\"2026-12-12\",\"ask\":{\"do\":\"status\"},\"ask\":{\"do\":\"link\"}}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"kind\":\"Kakao\",\"from\":\"2026-12-12\",\"to\":\"2026-12-12\",\"ask\":{\"do\":\"status\"}}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"kind\":\"kakao\",\"from\":\"2026-12-12\",\"to\":\"2026-12-12\",\"ask\":{\"do\":\"status\"},\"phone\":\"x\"}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"kind\":\"kakao\",\"ask\":{\"do\":\"status\"}}", "E-HELPER-BAD-MESSAGE")]                    // from·to는 늘 있어야 한다
    public void ContactTargetsKakaoKind(string args, string? expected)
    {
        Assert.Equal(expected, Check("contact.targets", args));
    }

    [Fact(DisplayName = "AC-11315.1 AC-19115.1 카톡 명령 이름은 없다: 명령 38개(ERP 마감 넷 · 폰 넷 · 폰으로 ERP 채우기 셋 · 늘 연결 둘을 더한 수)이고 kakao.* · solapi.*가 없다, ask는 {type:json, of:object, optional:true}")]
    public void KakaoAddsNoCommandName()
    {
        using var doc = JsonDocument.Parse(CommandTable.EmbeddedBytes());
        var names = doc.RootElement.GetProperty("commands").EnumerateObject().Select(p => p.Name).ToList();
        Assert.Equal(38, names.Count);
        Assert.DoesNotContain(names, name => name.IndexOf("kakao", StringComparison.OrdinalIgnoreCase) >= 0 || name.IndexOf("solapi", StringComparison.OrdinalIgnoreCase) >= 0);
        Assert.False(Table.Has("kakao.send"));
        var ask = doc.RootElement.GetProperty("commands").GetProperty("contact.targets").GetProperty("args").GetProperty("ask");
        Assert.Equal("{\"type\":\"json\",\"of\":\"object\",\"optional\":true}", JsonSerializer.Serialize(ask));
    }

    // ---- 칸 종류(작은 표로 시험) ---------------------------------------------------------------------

    private const string KindsTable = @"{
  ""protocol"": 1,
  ""hostName"": ""com.seoseungkwan.precheck"",
  ""origin"": ""https://seoseungkwanapp.vercel.app"",
  ""oldOrigin"": ""https://old-app.vercel.app"",
  ""directUrl"": ""ws://127.0.0.1:47613"",
  ""extensionId"": ""abcdefghijklmnopabcdefghijklmnop"",
  ""extensionKey"": ""AAAA"",
  ""commands"": {
    ""t.int"": { ""patient"": false, ""args"": { ""n"": { ""type"": ""int"", ""min"": 1, ""max"": 10 } } },
    ""t.bool"": { ""patient"": false, ""args"": { ""b"": { ""type"": ""bool"" } } },
    ""t.json"": { ""patient"": true, ""args"": { ""j"": { ""type"": ""json"" } } },
    ""t.obj"": { ""patient"": false, ""args"": { ""o"": { ""type"": ""object"", ""fields"": { ""a"": { ""type"": ""string"", ""min"": 1, ""max"": 3 }, ""b"": { ""type"": ""bool"", ""optional"": true } } } } }
  }
}";

    [Theory(DisplayName = "AC-001.2 칸 종류 int·bool·json·object를 종류와 범위로 검사한다")]
    [InlineData("t.int", "{\"n\":1}", null)]
    [InlineData("t.int", "{\"n\":10}", null)]
    [InlineData("t.int", "{\"n\":0}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("t.int", "{\"n\":11}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("t.int", "{\"n\":1.5}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("t.int", "{\"n\":\"1\"}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("t.int", "{\"n\":99999999999999999999}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("t.bool", "{\"b\":false}", null)]
    [InlineData("t.bool", "{\"b\":\"false\"}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("t.json", "{\"j\":[1,{\"x\":null}]}", null)]
    [InlineData("t.json", "{\"j\":null}", null)]
    [InlineData("t.json", "{}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("t.obj", "{\"o\":{\"a\":\"abc\"}}", null)]
    [InlineData("t.obj", "{\"o\":{\"a\":\"abc\",\"b\":true}}", null)]
    [InlineData("t.obj", "{\"o\":{\"a\":\"abcd\"}}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("t.obj", "{\"o\":{\"a\":\"a\",\"c\":1}}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("t.obj", "{\"o\":{}}", "E-HELPER-BAD-MESSAGE")]
    [InlineData("t.obj", "{\"o\":[]}", "E-HELPER-BAD-MESSAGE")]
    public void FieldKinds(string cmd, string args, string? expected)
    {
        var table = CommandTable.Parse(Encoding.UTF8.GetBytes(KindsTable));

        Assert.Equal(expected, Check(table, cmd, args));
    }

    [Theory(DisplayName = "AC-001.2 명령 표 자체가 틀리면(모르는 종류·모르는 열쇠·틀린 확장 ID·와일드카드 origin) 싣지 않는다")]
    [InlineData("\"type\": \"int\"", "\"type\": \"integer\"")]
    [InlineData("\"min\": 1, \"max\": 10", "\"min\": 1, \"max\": 10, \"step\": 2")]
    [InlineData("abcdefghijklmnopabcdefghijklmnop", "abcdefghijklmnopabcdefghijklmnoq")]
    [InlineData("https://seoseungkwanapp.vercel.app", "https://*.vercel.app")]
    [InlineData("\"patient\": false, \"args\": { \"b\"", "\"args\": { \"b\"")]
    public void RejectsBrokenTable(string find, string replace)
    {
        var broken = KindsTable.Replace(find, replace);
        Assert.NotEqual(KindsTable, broken);

        Assert.Throws<InvalidDataException>(() => CommandTable.Parse(Encoding.UTF8.GetBytes(broken)));
    }

    // ---- 바로 잇기 열쇠(directUrl·oldOrigin, spec helper-direct) ---------------------------------------

    [Theory(DisplayName = "AC-10805.3 directUrl은 ws://127.0.0.1:<1024~65535>만 받고 DirectPort로 번호를 준다")]
    [InlineData("ws://127.0.0.1:47613", 47613)]
    [InlineData("ws://127.0.0.1:1024", 1024)]
    [InlineData("ws://127.0.0.1:65535", 65535)]
    public void AcceptsDirectUrl(string url, int port)
    {
        var table = CommandTable.Parse(Encoding.UTF8.GetBytes(KindsTable.Replace("ws://127.0.0.1:47613", url)));

        Assert.Equal(url, table.DirectUrl);
        Assert.Equal(port, table.DirectPort);
        Assert.Equal("https://old-app.vercel.app", table.OldOrigin);
    }

    [Theory(DisplayName = "AC-10805.3 directUrl 모양이 틀리면(다른 주소·wss·번호 없음·범위 밖·앞 0·경로·빈칸·글자 아님) 명령 표를 싣지 않는다")]
    [InlineData("\"ws://127.0.0.1:47613\"", "\"ws://localhost:47613\"")]
    [InlineData("\"ws://127.0.0.1:47613\"", "\"ws://0.0.0.0:47613\"")]
    [InlineData("\"ws://127.0.0.1:47613\"", "\"ws://127.0.0.2:47613\"")]
    [InlineData("\"ws://127.0.0.1:47613\"", "\"ws://[::1]:47613\"")]
    [InlineData("\"ws://127.0.0.1:47613\"", "\"wss://127.0.0.1:47613\"")]
    [InlineData("\"ws://127.0.0.1:47613\"", "\"WS://127.0.0.1:47613\"")]
    [InlineData("\"ws://127.0.0.1:47613\"", "\"http://127.0.0.1:47613\"")]
    [InlineData("\"ws://127.0.0.1:47613\"", "\"ws://127.0.0.1\"")]
    [InlineData("\"ws://127.0.0.1:47613\"", "\"ws://127.0.0.1:\"")]
    [InlineData("\"ws://127.0.0.1:47613\"", "\"ws://127.0.0.1:1023\"")]
    [InlineData("\"ws://127.0.0.1:47613\"", "\"ws://127.0.0.1:80\"")]
    [InlineData("\"ws://127.0.0.1:47613\"", "\"ws://127.0.0.1:65536\"")]
    [InlineData("\"ws://127.0.0.1:47613\"", "\"ws://127.0.0.1:99999999999\"")]
    [InlineData("\"ws://127.0.0.1:47613\"", "\"ws://127.0.0.1:047613\"")]
    [InlineData("\"ws://127.0.0.1:47613\"", "\"ws://127.0.0.1:+4761\"")]
    [InlineData("\"ws://127.0.0.1:47613\"", "\"ws://127.0.0.1:47613/\"")]
    [InlineData("\"ws://127.0.0.1:47613\"", "\"ws://127.0.0.1:47613/x\"")]
    [InlineData("\"ws://127.0.0.1:47613\"", "\"ws://127.0.0.1:*\"")]
    [InlineData("\"ws://127.0.0.1:47613\"", "\"ws://127.0.0.1:47613 \"")]
    [InlineData("\"ws://127.0.0.1:47613\"", "\" ws://127.0.0.1:47613\"")]
    [InlineData("\"ws://127.0.0.1:47613\"", "\"ws://127.0.0.1:47613\\n\"")]
    [InlineData("\"ws://127.0.0.1:47613\"", "\"ws://user@127.0.0.1:47613\"")]
    [InlineData("\"ws://127.0.0.1:47613\"", "\"\"")]
    [InlineData("\"ws://127.0.0.1:47613\"", "47613")]
    [InlineData("\"ws://127.0.0.1:47613\"", "null")]
    [InlineData("\"directUrl\": \"ws://127.0.0.1:47613\",", "")]
    public void RejectsBrokenDirectUrl(string find, string replace)
    {
        var broken = KindsTable.Replace(find, replace);
        Assert.NotEqual(KindsTable, broken);

        Assert.Throws<InvalidDataException>(() => CommandTable.Parse(Encoding.UTF8.GetBytes(broken)));
    }

    [Theory(DisplayName = "AC-10801.2 oldOrigin 모양이 origin 규칙(https·소문자·와일드카드·경로·번호 없음)과 다르면 명령 표를 싣지 않는다")]
    [InlineData("\"https://old-app.vercel.app\"", "\"https://*.vercel.app\"")]
    [InlineData("\"https://old-app.vercel.app\"", "\"http://old-app.vercel.app\"")]
    [InlineData("\"https://old-app.vercel.app\"", "\"https://Old-app.vercel.app\"")]
    [InlineData("\"https://old-app.vercel.app\"", "\"https://old-app.vercel.app/\"")]
    [InlineData("\"https://old-app.vercel.app\"", "\"https://old-app.vercel.app:443\"")]
    [InlineData("\"https://old-app.vercel.app\"", "\"https://localhost\"")]
    [InlineData("\"https://old-app.vercel.app\"", "\"\"")]
    [InlineData("\"https://old-app.vercel.app\"", "[\"https://old-app.vercel.app\"]")]
    [InlineData("\"oldOrigin\": \"https://old-app.vercel.app\",", "")]
    public void RejectsBrokenOldOrigin(string find, string replace)
    {
        var broken = KindsTable.Replace(find, replace);
        Assert.NotEqual(KindsTable, broken);

        Assert.Throws<InvalidDataException>(() => CommandTable.Parse(Encoding.UTF8.GetBytes(broken)));
    }

    [Fact(DisplayName = "AC-10805.3 맨 위 열쇠는 정해 둔 여덟뿐이다(바로 잇기 열쇠를 더해도 모르는 열쇠는 그대로 막는다)")]
    public void RejectsUnknownRootKey()
    {
        var extra = KindsTable.Replace("\"directUrl\":", "\"directPort\": 47613, \"directUrl\":");
        Assert.NotEqual(KindsTable, extra);

        Assert.Throws<InvalidDataException>(() => CommandTable.Parse(Encoding.UTF8.GetBytes(extra)));
    }

    // ---- erp-tab AC-11402.1 ERP 마감 명령 셋 · erp.open (specs/erp-tab/design.md 2-2) --------------------

    private static readonly string[] ErpNames = { "closing.codes", "closing.day", "closing.findCodes", "erp.open" };

    private static string ClosingGroup(string key = "carm", string codes = "[\"CARM1\"]", string extra = "") =>
        "{\"key\":\"" + key + "\",\"codes\":" + codes + extra + "}";

    private static string ClosingArgs(params string[] groups) => "{\"date\":\"2026-11-09\",\"groups\":[" + string.Join(",", groups) + "]}";

    [Fact(DisplayName = "AC-11402.1 commands.json의 마감 명령 셋과 erp.open은 revisit.push 뒤(표 끝, 폰으로 채우기 erp.fill 셋 바로 앞)에 있고 모두 환자 자료 아님·보내기 아님·확인 창 없음이다")]
    public void ErpCommandsEndTheTable()
    {
        using var doc = JsonDocument.Parse(CommandTable.EmbeddedBytes());
        var commands = doc.RootElement.GetProperty("commands");
        var names = commands.EnumerateObject().Select(p => p.Name).ToArray();
        Assert.Equal(ErpNames, names.Skip(names.Length - 7).Take(4).ToArray());
        Assert.Equal(Array.IndexOf(names, "revisit.push") + 1, Array.IndexOf(names, "closing.codes"));
        foreach (var name in ErpNames)
        {
            Assert.True(Table.Has(name), name);
            Assert.False(Table.IsPatient(name), name);
            Assert.False(Table.IsSend(name), name);
            Assert.False(Table.NeedsConfirm(name), name);
            Assert.Equal(new[] { "patient", "args" }, Json.Keys(commands.GetProperty(name)));
        }
        Assert.Empty(Json.Keys(commands.GetProperty("closing.codes").GetProperty("args")));
        Assert.Equal(new[] { "date", "groups" }, Json.Keys(commands.GetProperty("closing.day").GetProperty("args")));
        Assert.Equal(new[] { "text" }, Json.Keys(commands.GetProperty("closing.findCodes").GetProperty("args")));
        Assert.Equal(new[] { "job" }, Json.Keys(commands.GetProperty("erp.open").GetProperty("args")));
    }

    [Fact(DisplayName = "AC-11402.1 closing.day 묶음 key 19개는 도우미 ClosingDay.GroupKeys와 차례까지 같고 한 번에 19묶음까지다")]
    public void ClosingDayKeysMatchHelper()
    {
        using var doc = JsonDocument.Parse(CommandTable.EmbeddedBytes());
        var groups = doc.RootElement.GetProperty("commands").GetProperty("closing.day").GetProperty("args").GetProperty("groups");
        var keys = groups.GetProperty("items").GetProperty("fields").GetProperty("key").GetProperty("values").EnumerateArray().Select(v => v.GetString()!).ToArray();
        Assert.Equal(Precheck.Core.Closing.ClosingDay.GroupKeys, keys);
        Assert.Equal(19, groups.GetProperty("max").GetInt32());
        Assert.Null(Check("closing.day", ClosingArgs(keys.Select(key => ClosingGroup(key)).ToArray())));
        Assert.Equal("E-HELPER-BAD-MESSAGE", Check("closing.day", ClosingArgs(keys.Concat(new[] { "carm" }).Select(key => ClosingGroup(key)).ToArray())));
    }

    [Fact(DisplayName = "AC-11402.1 맞는 인자는 지난다: 빈 묶음, 가운데 빈칸 하나인 코드, 매출 규칙 두 칸, 읽지 않을 처방(all 있음 · 없음), 찾기 글자 2~20자, erp.open job 객체")]
    public void ErpGoodArgsPass()
    {
        Assert.Null(Check("closing.codes", "{}"));
        Assert.Null(Check("closing.day", ClosingArgs()));
        Assert.Null(Check("closing.day", ClosingArgs(
            ClosingGroup(codes: "[\"CARM1\",\"PROLO C\"]", extra: ",\"amountPrefixes\":[\"LA\"],\"amountCodes\":[\"KK090\"],\"exclude\":[{\"code\":\"LA357\",\"with\":[\"LA248\"],\"all\":true}]"),
            ClosingGroup("pt", "[\"MM010\"]", ",\"exclude\":[{\"code\":\"MM010\",\"with\":[\"MM020\"]}]"))));
        foreach (var text in new[] { "ca", "도수", "PROLO C", "50%", new string('C', 20) }) Assert.Null(Check("closing.findCodes", "{\"text\":" + JsonSerializer.Serialize(text) + "}"));
        Assert.Null(Check("erp.open", "{\"job\":{\"v\":1}}"));
    }

    [Theory(DisplayName = "AC-11402.1 표 밖 인자·잘못된 코드 글자는 처리기에 닿기 전에 E-HELPER-BAD-MESSAGE")]
    [InlineData("closing.codes", "{\"date\":\"2026-11-09\"}")]
    [InlineData("closing.day", "{\"groups\":[]}")]
    [InlineData("closing.day", "{\"date\":\"2026-11-09\"}")]
    [InlineData("closing.day", "{\"date\":\"2026-11-31\",\"groups\":[]}")]
    [InlineData("closing.day", "{\"date\":\"2026-11-09\",\"groups\":[],\"chart\":\"900001\"}")]
    [InlineData("closing.day", "{\"date\":\"2026-11-09\",\"groups\":[{\"key\":\"massage\",\"codes\":[\"CARM1\"]}]}")]
    [InlineData("closing.day", "{\"date\":\"2026-11-09\",\"groups\":[{\"key\":\"carm\",\"codes\":[]}]}")]
    [InlineData("closing.day", "{\"date\":\"2026-11-09\",\"groups\":[{\"key\":\"carm\",\"codes\":[\" CARM1\"]}]}")]
    [InlineData("closing.day", "{\"date\":\"2026-11-09\",\"groups\":[{\"key\":\"carm\",\"codes\":[\"CA  RM1\"]}]}")]
    [InlineData("closing.day", "{\"date\":\"2026-11-09\",\"groups\":[{\"key\":\"carm\",\"codes\":[\"CARM1\\n\"]}]}")]
    [InlineData("closing.day", "{\"date\":\"2026-11-09\",\"groups\":[{\"key\":\"carm\",\"codes\":[\"CARM1\"],\"amountPrefixes\":[\"L A\"]}]}")]
    [InlineData("closing.findCodes", "{\"text\":\"C\"}")]
    [InlineData("closing.findCodes", "{\"text\":\" CA\"}")]
    [InlineData("closing.findCodes", "{\"text\":\"CCCCCCCCCCCCCCCCCCCCC\"}")]
    [InlineData("erp.open", "{}")]
    [InlineData("erp.open", "{\"job\":[]}")]
    [InlineData("erp.open", "{\"job\":\"{}\"}")]
    [InlineData("erp.open", "{\"job\":{},\"url\":\"https://example.test\"}")]
    public void ErpBadArgsRefused(string cmd, string args) => Assert.Equal("E-HELPER-BAD-MESSAGE", Check(cmd, args));
}
