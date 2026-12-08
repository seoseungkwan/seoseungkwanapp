using System;
using System.Linq;
using Precheck.Core.Bit;
using Precheck.Core.Claim;
using Precheck.Core.Tests.Bit;
using Xunit;

namespace Precheck.Core.Tests.Claim;

/// <summary>
/// AC-008.1 병원 처방 목록(원본 PrescriptionCatalog·LaCatalog): 오늘 유효한 병원 등록 처방코드와 비트 LA 신경차단술 코드.
/// 원본 검사·분류 규칙 그대로. 단 claim-code-chars REQ-10201: 코드 글자에 '!'를 받고, 틀린 줄·겹치는 다른 정의는 멈추지 않고 뺀다. 코드·이름은 가짜다.
/// </summary>
public class CatalogReadTests
{
    private static readonly DateTime Today = new DateTime(2026, 10, 30);

    private static object?[] Rx(string code, string name = "가짜약", string standard = "", string type = "I", string division = "3", string? item = null) =>
        new object?[] { code, name, standard, type, division, item };

    private static string[] Codes(params object?[][] rows) =>
        CatalogRead.Prescriptions(new FakeDb().Answer(Sql.PrescriptionCatalogSql, _ => rows), Today).Select(c => c.Code).ToArray();

    [Theory(DisplayName = "AC-008.1 처방 분류(원본 Classify): S 묶음·약(3·4·5)·재료(8)·검사(09)·시술(04~08)·그 밖")]
    [InlineData("S", "1", "040001", "other")]
    [InlineData("X", "1", "040001", "unknown")]
    [InlineData("I", "3", "", "drug")]
    [InlineData("P", "5", "", "drug")]
    [InlineData("P", "8", "", "other")]
    [InlineData("P", "6", "040001", "unknown")]
    [InlineData("P", "1", "04001", "unknown")]
    [InlineData("P", "2", "090001", "lab")]
    [InlineData("I", "1", "080001", "procedure")]
    [InlineData("P", "1", "010001", "other")]
    public void Classify(string type, string division, string item, string kind)
    {
        Assert.Equal(kind, CatalogRead.Classify(type, division, item));
    }

    [Fact(DisplayName = "AC-008.1 병원 처방 목록: 같은 정의가 겹치면 한 번만, 빈 표준코드 허용, @today는 오늘 yyyyMMdd, 시간 제한 25초")]
    public void Prescriptions()
    {
        var db = new FakeDb().Answer(Sql.PrescriptionCatalogSql, _ => new[]
        {
            new object?[] { "LA221", "신경차단술(가짜)", "LA221", "P", "1", "040001" },
            new object?[] { "LA221", "신경차단술(가짜)", "LA221", "P", "1", "040001" },    // 같은 정의가 또(유효 기간이 겹침)
            new object?[] { "643301234", "가짜정", "", "I", "3", null },
        });

        var codes = CatalogRead.Prescriptions(db, Today);

        Assert.Equal(new[] { "LA221", "643301234" }, codes.Select(c => c.Code));
        Assert.Equal("procedure", codes[0].Kind);
        Assert.Equal("LA221", codes[0].StandardCode);
        Assert.Equal("drug", codes[1].Kind);
        Assert.Equal("", codes[1].StandardCode);
        var call = Assert.Single(db.Calls);
        Assert.Equal("20261030", call.Args["@today"]);
        Assert.Equal(TimeSpan.FromSeconds(25), call.Timeout);
    }

    [Fact(DisplayName = "AC-10201.1 느낌표로 시작하는 처방 코드(!아클펜)·표준코드의 느낌표를 받는다")]
    public void AcceptsExclamationCodes()
    {
        var db = new FakeDb().Answer(Sql.PrescriptionCatalogSql, _ => new[]
        {
            Rx("!아클펜", "아클펜정(가짜)"),
            Rx("!에페신SR75", "에페신서방정(가짜)", "!643301234"),
            Rx("LA221", "신경차단술(가짜)", "LA221", "P", "1", "040001"),
        });

        var codes = CatalogRead.Prescriptions(db, Today);

        Assert.Equal(new[] { "!아클펜", "!에페신SR75", "LA221" }, codes.Select(c => c.Code));
        Assert.Equal("아클펜정(가짜)", codes[0].Name);
        Assert.Equal("drug", codes[0].Kind);
        Assert.Equal("!643301234", codes[1].StandardCode);
    }

    [Theory(DisplayName = "AC-10201.1 받는 기호는 공백 ! . _ + - * ( ) , / — 그 밖 기호·40자 넘음·막힌 이름 셋은 받지 않는다")]
    [InlineData("A !._+-*(),/B", true)]
    [InlineData("!", true)]
    [InlineData("LA#221", false)]
    [InlineData("LA221?", false)]
    [InlineData("LA221'", false)]
    [InlineData("__proto__", false)]
    [InlineData("Constructor", false)]
    [InlineData("prototype", false)]
    public void CodeCharacters(string code, bool accepted)
    {
        var codes = Codes(Rx(code), Rx("OK1"));
        Assert.Equal(accepted ? new[] { code, "OK1" } : new[] { "OK1" }, codes);
    }

    [Fact(DisplayName = "AC-10201.1 코드 40자는 받고 41자는 받지 않는다")]
    public void CodeLength()
    {
        var forty = new string('A', 40);
        Assert.Equal(new[] { forty, "OK1" }, Codes(Rx(forty), Rx(new string('B', 41)), Rx("OK1")));
    }

    public static TheoryData<string> BadCodes => new TheoryData<string> { "LA#1", "__proto__", new string('C', 41), "LA221\u0001" };

    [Theory(DisplayName = "AC-10201.2 코드 글자가 틀린 줄 하나는 그 줄만 빠지고 바른 줄은 원래 차례로 모두 읽힌다(멈추지 않음)")]
    [MemberData(nameof(BadCodes))]
    public void SkipsBadCodeRow(string bad)
    {
        Assert.Equal(new[] { "A1", "B2", "C3" }, Codes(Rx("A1"), Rx("B2"), Rx(bad), Rx("C3")));
    }

    [Fact(DisplayName = "AC-10201.3 같은 코드의 다른 정의(이름·표준코드·종류·대소문자)는 그 코드만 통째로 빠지고 다른 코드는 원래 차례로 읽힌다")]
    public void DropsAmbiguousCode()
    {
        Assert.Equal(new[] { "B2", "C3" }, Codes(Rx("A1", "가"), Rx("B2"), Rx("A1", "나"), Rx("C3")));                  // 이름
        Assert.Equal(new[] { "B2" }, Codes(Rx("A1", standard: "S1"), Rx("B2"), Rx("A1", standard: "S2")));               // 표준코드
        Assert.Equal(new[] { "B2" }, Codes(Rx("A1"), Rx("B2"), Rx("A1", type: "P", division: "1", item: "040001")));      // 종류
        Assert.Equal(new[] { "B2" }, Codes(Rx("a1"), Rx("B2"), Rx("A1")));                                                 // 코드 글자 대소문자
        Assert.Equal(new[] { "B2" }, Codes(Rx("A1", "가"), Rx("B2"), Rx("A1", "가"), Rx("A1", "나")));                   // 같은 정의 둘 뒤 다른 정의
    }

    public static TheoryData<object?[], string> BadDefinitions => new TheoryData<object?[], string>
    {
        { Rx("A1", "이름\u0001"), "이름에 제어 문자" },
        { Rx("A1", new string('가', 121)), "이름 120자 넘음" },
        { Rx("A1", standard: "S#1"), "표준코드 글자" },
        { Rx("A1", standard: new string('S', 41)), "표준코드 41자" },
    };

    [Theory(DisplayName = "AC-10201.3 코드는 바르고 이름·표준코드가 틀린 줄이 있으면 같은 코드의 바른 줄이 앞에 있든 뒤에 있든 그 코드는 빠진다(정의를 고르지 않음)")]
    [MemberData(nameof(BadDefinitions))]
    public void DropsCodeWithBadDefinition(object?[] bad, string why)
    {
        Assert.Equal(new[] { "B2" }, Codes(bad, Rx("B2")));
        Assert.Equal(new[] { "B2" }, Codes(Rx("A1"), Rx("B2"), bad));
        Assert.Equal(new[] { "B2" }, Codes(bad, Rx("B2"), Rx("A1")));
        Assert.False(string.IsNullOrEmpty(why));
    }

    [Fact(DisplayName = "AC-10201.3 이름 120자는 받는다")]
    public void NameLength()
    {
        Assert.Equal(new[] { "A1", "B2" }, Codes(Rx("A1", new string('가', 120)), Rx("B2")));
    }

    public static System.Collections.Generic.IEnumerable<object?[]> EmptyCatalogs()
    {
        yield return new object?[] { new object?[0][] };                                                  // 빈 목록
        yield return new object?[] { new[] { Rx("LA#1"), Rx("__proto__") } };                             // 다 틀린 코드
        yield return new object?[] { new[] { Rx("A1", "가"), Rx("A1", "나") } };                         // 다 겹치는 다른 정의
        yield return new object?[] { new[] { Rx("A1", "이름\u0001"), Rx("A1") } };                       // 다 이름 틀림
    }

    [Theory(DisplayName = "AC-10201.4 빼고 남은 처방이 0개면 지금처럼 E-BIT-READ-FAILED")]
    [MemberData(nameof(EmptyCatalogs))]
    public void EmptyCatalogFails(object?[][] rows)
    {
        var db = new FakeDb().Answer(Sql.PrescriptionCatalogSql, _ => rows);
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => CatalogRead.Prescriptions(db, Today)).Code);
    }

    [Fact(DisplayName = "AC-10201.4 바른 처방 코드가 12,000개면 읽고 12,001개면 지금처럼 E-BIT-READ-FAILED(틀린 줄은 세지 않음)")]
    public void PrescriptionLimit()
    {
        object?[][] Many(int count) => Enumerable.Range(1, count).Select(i => Rx("C" + i)).Concat(new[] { Rx("LA#1") }).ToArray();
        Assert.Equal(CatalogRead.MaximumPrescriptions, CatalogRead.Prescriptions(new FakeDb().Answer(Sql.PrescriptionCatalogSql, _ => Many(12000)), Today).Count);
        var over = new FakeDb().Answer(Sql.PrescriptionCatalogSql, _ => Many(12001));
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => CatalogRead.Prescriptions(over, Today)).Code);
    }

    [Fact(DisplayName = "AC-008.1 LA 코드 목록: @prefix LA[0-9]%, 코드마다 첫 줄(지금 유효한 것)만, 이름에 '신경'·'차단'이 함께 있는 것만, 시간 제한 20초")]
    public void La()
    {
        var db = new FakeDb().Answer(Sql.LaCatalogSql, _ => new[]
        {
            new object?[] { "la221 ", "요추 신경 차단술(가짜)", true },
            new object?[] { "LA221", "옛 이름 신경차단(가짜)", false },
            new object?[] { "LA300", "관절 주사(가짜)", true },
            new object?[] { "LA400", "경막외 신경차단술(가짜)", false },
        });

        var codes = CatalogRead.La(db, Today);

        Assert.Equal(new[] { "LA221", "LA400" }, codes.Select(c => c.Code));
        Assert.Equal("요추 신경 차단술(가짜)", codes[0].Name);
        Assert.True(codes[0].Active);
        Assert.False(codes[1].Active);
        var call = Assert.Single(db.Calls);
        Assert.Equal("20261030", call.Args["@today"]);
        Assert.Equal("LA[0-9]%", call.Args["@prefix"]);
        Assert.Equal(TimeSpan.FromSeconds(20), call.Timeout);
    }

    public static TheoryData<object?[], string> BadLaRows => new TheoryData<object?[], string>
    {
        { new object?[] { "LA221", "신경\u0001차단", true }, "이름에 제어 문자" },
        { new object?[] { "LA221", "신경차단" + new string('가', 117), true }, "이름 120자 넘음" },
        { new object?[] { "LA221#", "신경차단(가짜)", true }, "코드 모양" },
        { new object?[] { "LA" + new string('1', 39), "신경차단(가짜)", true }, "코드 41자" },
        { new object?[] { "LA221", "신경차단(가짜)", "예" }, "'지금 유효'를 참/거짓으로 못 읽음" },
        { new object?[] { "LA221", "신경차단(가짜)", new object() }, "'지금 유효' 칸이 다른 모양" },
    };

    [Theory(DisplayName = "AC-10201.5 LA 줄의 코드 모양·이름·'지금 유효' 칸이 틀리면 그 줄만 빠지고 다른 줄은 지금 규칙대로 읽힌다(멈추지 않음)")]
    [MemberData(nameof(BadLaRows))]
    public void SkipsBadLaRow(object?[] bad, string why)
    {
        var db = new FakeDb().Answer(Sql.LaCatalogSql, _ => new[]
        {
            new object?[] { "LA100", "요추 신경차단술(가짜)", true },
            bad,
            new object?[] { "LA300", "관절 주사(가짜)", true },
            new object?[] { "LA400", "경막외 신경차단술(가짜)", false },
        });

        var codes = CatalogRead.La(db, Today);

        Assert.Equal(new[] { "LA100", "LA400" }, codes.Select(c => c.Code));
        Assert.False(string.IsNullOrEmpty(why));
    }

    [Fact(DisplayName = "AC-10201.5 코드마다 첫 줄만 보므로 첫 줄이 틀린 LA 코드는 둘째 줄이 바르더라도 빠진다")]
    public void LaFirstRowDecides()
    {
        var db = new FakeDb().Answer(Sql.LaCatalogSql, _ => new[]
        {
            new object?[] { "LA221", "신경\u0001차단", true },
            new object?[] { "LA221", "요추 신경차단술(가짜)", true },
            new object?[] { "LA400", "경막외 신경차단술(가짜)", "예" },
            new object?[] { "LA400", "경막외 신경차단술(가짜)", false },
            new object?[] { "LA500", "경추 신경차단술(가짜)", true },
        });

        Assert.Equal(new[] { "LA500" }, CatalogRead.La(db, Today).Select(c => c.Code));
    }

    [Fact(DisplayName = "AC-10201.5 바른 LA 신경차단 코드가 10,000개면 읽고 10,001개면 지금처럼 E-BIT-READ-FAILED")]
    public void LaLimit()
    {
        object?[][] Many(int count) => Enumerable.Range(1, count).Select(i => new object?[] { "LA" + i, "신경차단술(가짜)", true }).ToArray();
        Assert.Equal(CatalogRead.MaximumLa, CatalogRead.La(new FakeDb().Answer(Sql.LaCatalogSql, _ => Many(10000)), Today).Count);
        var over = new FakeDb().Answer(Sql.LaCatalogSql, _ => Many(10001));
        Assert.Equal("E-BIT-READ-FAILED", Assert.Throws<BitException>(() => CatalogRead.La(over, Today)).Code);

        // 10,001번째 줄이 '지금 유효'를 못 읽는 줄이면 바른 줄이 아니므로 한도에 들지 않고 그 줄만 빠진다
        var badLast = new FakeDb().Answer(Sql.LaCatalogSql, _ => Many(10000).Concat(new[] { new object?[] { "LA99999", "신경차단술(가짜)", "예" } }).ToArray());
        Assert.Equal(CatalogRead.MaximumLa, CatalogRead.La(badLast, Today).Count);
    }
}
