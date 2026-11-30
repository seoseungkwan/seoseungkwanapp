using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using Precheck.Core.Revisit;
using Xunit;

namespace Precheck.Core.Tests.Revisit;

/// <summary>
/// 리비짓 칸 만들기(spec revisit-sync AC-9711.4·9711.5, design.md 4-3)와 묶음 나누기(AC-9711.6).
/// 이름·전화·주민번호는 모두 지어낸 값이다.
/// </summary>
public class RevisitFieldsTests
{
    private static RevisitPerson Person(string chart = "1001", string? name = RevisitFake.Name, string? rrn7 = RevisitFake.Rrn7, string? sex = "M",
        string? birth = "19900101", string? mobile = RevisitFake.Mobile, string? visit = "202610300910", string? insurance = "31") =>
        new RevisitPerson { Chart = chart, Name = name, Rrn7 = rrn7, Sex = sex, Birth = birth, Mobile = mobile, LastVisit = visit, Insurance = insurance };

    [Fact(DisplayName = "AC-9711.4 칸 차례 name·phone·rrn·gender·birthDate·birthYear·chartNumber·visitedAt·insurance·tagNames, 한글 그대로, 주소·메모·마케팅 동의 칸 없음")]
    public void FullUser()
    {
        var row = RevisitFields.Build(Person(name: "  가상환자01 "), new[] { "F/U", "정기주사" });
        Assert.Equal(RevisitRowState.Ready, row.State);
        Assert.Equal(
            "{\"name\":\"가상환자01\",\"phone\":\"010-9000-1234\",\"rrn\":\"900101-1******\",\"gender\":\"M\",\"birthDate\":\"1990-01-01\",\"birthYear\":1990,"
            + "\"chartNumber\":\"1001\",\"visitedAt\":\"2026-10-30T09:10:00+09:00\",\"insurance\":\"건강보험\",\"tagNames\":[\"F/U\",\"정기주사\"]}",
            row.Json);
        Assert.Equal("20261030", row.Day);
        foreach (var banned in new[] { "address", "memo", "marketingAgreedAt", "PhnNum", "home" }) Assert.DoesNotContain(banned, row.Json);
    }

    [Theory(DisplayName = "AC-9711.4 휴대폰: 숫자만 뽑아 ^01[016789][0-9]{7,8}$이면 11자리 3-4-4 · 10자리 3-3-4, 아니면 없음")]
    [InlineData("01012345678", "010-1234-5678")]
    [InlineData("010-1234-5678", "010-1234-5678")]
    [InlineData(" 010 1234 5678 ", "010-1234-5678")]
    [InlineData("0111234567", "011-123-4567")]
    [InlineData("0161234567", "016-123-4567")]
    [InlineData("01712345678", "017-1234-5678")]
    [InlineData("01812345678", "018-1234-5678")]
    [InlineData("0191234567", "019-123-4567")]
    [InlineData("01512345678", null)]
    [InlineData("0212345678", null)]
    [InlineData("010123456", null)]
    [InlineData("010123456789", null)]
    [InlineData("+821012345678", null)]
    [InlineData("", null)]
    [InlineData(null, null)]
    public void Phone(string? raw, string? expected)
    {
        Assert.Equal(expected, RevisitFields.Phone(raw));
    }

    [Theory(DisplayName = "AC-9711.4 주민번호는 앞 7자리만 YYMMDD-G****** 꼴, 숫자 7개가 아니면 없음")]
    [InlineData("9001011", "900101-1******")]
    [InlineData("0512314", "051231-4******")]
    [InlineData("900101-", null)]
    [InlineData("900101", null)]
    [InlineData("90010112", null)]
    [InlineData("９００１０１１", null)]
    [InlineData("", null)]
    [InlineData(null, null)]
    public void Rrn(string? first7, string? expected)
    {
        Assert.Equal(expected, RevisitFields.Rrn(first7));
    }

    [Theory(DisplayName = "AC-9711.4 성별: 성별 칸 M/F가 먼저, 없으면 주민번호 7번째 자리 1·3·5·7·9 → M · 2·4·6·8·0 → F")]
    [InlineData("M", "9001012", "M")]
    [InlineData("f", "9001011", "F")]
    [InlineData("", "9001011", "M")]
    [InlineData(null, "9001013", "M")]
    [InlineData("", "9001015", "M")]
    [InlineData("", "9001017", "M")]
    [InlineData("", "9001019", "M")]
    [InlineData("", "9001012", "F")]
    [InlineData("", "0501014", "F")]
    [InlineData("", "9001016", "F")]
    [InlineData("", "9001018", "F")]
    [InlineData("", "9001010", "F")]
    [InlineData("X", "900101-", null)]
    [InlineData(null, null, null)]
    public void Gender(string? sex, string? rrn7, string? expected)
    {
        Assert.Equal(expected, RevisitFields.Gender(sex, rrn7));
    }

    [Theory(DisplayName = "AC-9711.4 보험 맞춤: 11 일반 · 31 건강보험 · 51 1종 · 52 2종 · 21·22 자보 · 41~44 산재 · 38·54 NONE · 모르는 코드는 칸 없음")]
    [InlineData("11", "일반")]
    [InlineData("31", "건강보험")]
    [InlineData("51", "1종")]
    [InlineData("52", "2종")]
    [InlineData("21", "자보")]
    [InlineData("22", "자보")]
    [InlineData("41", "산재")]
    [InlineData("42", "산재")]
    [InlineData("43", "산재")]
    [InlineData("44", "산재")]
    [InlineData("38", "NONE")]
    [InlineData("54", "NONE")]
    [InlineData("45", null)]
    [InlineData("99", null)]
    [InlineData("", null)]
    [InlineData(null, null)]
    public void Insurance(string? code, string? expected)
    {
        Assert.Equal(expected, RevisitFields.Insurance(code));
        var row = RevisitFields.Build(Person(insurance: code), null);
        if (expected == null) Assert.DoesNotContain("\"insurance\"", row.Json);
        else Assert.Contains("\"insurance\":\"" + expected + "\"", row.Json);
    }

    [Theory(DisplayName = "AC-9711.4 내원 시각: 마지막 센 접수 yyyyMMddHHmm → YYYY-MM-DDTHH:mm:00+09:00, 틀리면 visitedAt 칸 없음")]
    [InlineData("202610300910", "2026-10-30T09:10:00+09:00", "20261030")]
    [InlineData("202602282359", "2026-02-28T23:59:00+09:00", "20260228")]
    [InlineData("202602300910", null, "")]
    [InlineData("20261030", null, "")]
    [InlineData("", null, "")]
    [InlineData(null, null, "")]
    public void VisitedAt(string? stamp, string? expected, string day)
    {
        Assert.Equal(expected, RevisitFields.VisitedAt(stamp));
        var row = RevisitFields.Build(Person(visit: stamp), null);
        Assert.Equal(day, row.Day);
        if (expected == null) Assert.DoesNotContain("visitedAt", row.Json);
    }

    [Theory(DisplayName = "AC-9711.4 생일: 있는 날(yyyyMMdd)이면 birthDate YYYY-MM-DD · birthYear, 아니면 두 칸 모두 없음")]
    [InlineData("19900101", "1990-01-01", 1990)]
    [InlineData("20000229", "2000-02-29", 2000)]
    [InlineData("19900230", null, null)]
    [InlineData("1990-01-01", null, null)]
    [InlineData("", null, null)]
    [InlineData(null, null, null)]
    public void Birth(string? raw, string? date, int? year)
    {
        Assert.Equal(date, RevisitFields.BirthDate(raw));
        Assert.Equal(year, RevisitFields.BirthYear(raw));
        var json = RevisitFields.Build(Person(birth: raw), null).Json!;
        Assert.Equal(date != null, json.Contains("\"birthDate\""));
        Assert.Equal(year != null, json.Contains("\"birthYear\""));
    }

    [Fact(DisplayName = "AC-9711.4 tagNames: 관리 꼬리표가 있으면 그 이름, 없으면 기록에 꼬리표가 있었을 때만 [], 둘 다 없으면 칸 없음")]
    public void TagNamesField()
    {
        Assert.Equal(new[] { "F/U" }, RevisitFields.TagField(new[] { "F/U" }, null));
        Assert.Equal(new[] { "F/U" }, RevisitFields.TagField(new[] { "F/U" }, new[] { "장기미방문" }));
        Assert.Equal(new string[0], RevisitFields.TagField(new string[0], new[] { "F/U" }));
        Assert.Null(RevisitFields.TagField(new string[0], new string[0]));
        Assert.Null(RevisitFields.TagField(new string[0], null));

        Assert.EndsWith(",\"tagNames\":[]}", RevisitFields.Build(Person(), new string[0]).Json);
        Assert.DoesNotContain("tagNames", RevisitFields.Build(Person(), null).Json);
    }

    [Theory(DisplayName = "AC-9711.5 휴대폰 번호가 아니면(빈칸 포함) noPhone, 이름이 비었거나 50자를 넘거나 주민번호 앞 7자리가 숫자 7개가 아니면 rejected")]
    [InlineData("", RevisitFake.Rrn7, RevisitFake.Name, RevisitRowState.NoPhone)]
    [InlineData("0212345678", RevisitFake.Rrn7, RevisitFake.Name, RevisitRowState.NoPhone)]
    [InlineData(RevisitFake.Mobile, "900101-", RevisitFake.Name, RevisitRowState.Rejected)]
    [InlineData(RevisitFake.Mobile, "", RevisitFake.Name, RevisitRowState.Rejected)]
    [InlineData(RevisitFake.Mobile, RevisitFake.Rrn7, "   ", RevisitRowState.Rejected)]
    [InlineData(RevisitFake.Mobile, RevisitFake.Rrn7, null, RevisitRowState.Rejected)]
    [InlineData("", "900101-", "", RevisitRowState.NoPhone)]
    public void Excluded(string mobile, string rrn7, string? name, RevisitRowState state)
    {
        var row = RevisitFields.Build(Person(mobile: mobile, rrn7: rrn7, name: name), null);
        Assert.Equal(state, row.State);
        if (state != RevisitRowState.Ready) Assert.Null(row.Json);
        Assert.Equal("20261030", row.Day);
    }

    [Fact(DisplayName = "AC-9711.5 이름은 앞뒤 빈칸을 뺀 50자까지 받고 51자면 rejected")]
    public void NameLength()
    {
        Assert.Equal(RevisitRowState.Ready, RevisitFields.Build(Person(name: " " + new string('가', 50) + " "), null).State);
        Assert.Equal(RevisitRowState.Rejected, RevisitFields.Build(Person(name: new string('가', 51)), null).State);
        Assert.Equal(50, RevisitFields.MaxName);
    }

    // ── AC-9711.6 묶음 나누기 ─────────────────────────────────

    private static string User(int bytes)
    {
        // {"name":"aaa…"} = 9 + n + 2 바이트
        return "{\"name\":\"" + new string('a', bytes - 11) + "\"}";
    }

    [Fact(DisplayName = "AC-9711.6 묶음은 앞에서부터 500명까지, 몸통 {\"users\":[…]}")]
    public void FiveHundredUsers()
    {
        var users = Enumerable.Range(0, 501).Select(i => (string?)"{\"name\":\"u" + i + "\"}").ToList();
        var packed = RevisitBatch.Pack(users);
        Assert.Equal(500, packed.Taken);
        Assert.Equal(Enumerable.Range(0, 500), packed.Included);
        Assert.StartsWith("{\"users\":[{\"name\":\"u0\"},{\"name\":\"u1\"}", packed.Body);
        Assert.EndsWith("{\"name\":\"u499\"}]}", packed.Body);
        Assert.Equal(Encoding.UTF8.GetByteCount(packed.Body), packed.Bytes);
        Assert.Equal(500, RevisitBatch.MaxUsers);
        Assert.Equal(512_000, RevisitBatch.MaxBytes);
    }

    [Fact(DisplayName = "AC-9711.6 몸통 UTF-8이 512,000바이트를 넘지 않게 담고(딱 512,000은 됨), 넘치는 분부터는 남은 후보로 둔다")]
    public void ByteLimit()
    {
        // 머리 {"users":[ 10 + 끝 ]} 2 + 쉼표 1 = 13. 두 사람 255,993 + 255,994 → 512,000
        var exact = RevisitBatch.Pack(new string?[] { User(255_993), User(255_994), User(20) });
        Assert.Equal(2, exact.Taken);
        Assert.Equal(512_000, exact.Bytes);
        Assert.Equal(512_000, Encoding.UTF8.GetByteCount(exact.Body));

        var over = RevisitBatch.Pack(new string?[] { User(255_993), User(255_995), User(20) });
        Assert.Equal(1, over.Taken);
        Assert.Equal(new[] { 0 }, over.Included);

        // 한글은 바이트로 잰다(글자 수가 아님): 한 사람 511,988바이트 + 머리·끝 12 = 512,000
        var korean = "{\"name\":\"" + new string('가', 170_659) + "\"}";
        Assert.Equal(511_988, Encoding.UTF8.GetByteCount(korean));
        Assert.Equal(1, RevisitBatch.Pack(new string?[] { korean, User(20) }).Taken);
    }

    [Fact(DisplayName = "AC-9711.6 보내지 않는 분(휴대폰 없음·안 받음)은 몸통 없이 이번 묶음에서 센다, 넘친 자리 뒤는 모두 남긴다")]
    public void UnsendableConsumedInOrder()
    {
        var packed = RevisitBatch.Pack(new string?[] { null, User(300_000), null, User(300_000), null }, RevisitBatch.MaxUsers, RevisitBatch.MaxBytes);
        Assert.Equal(3, packed.Taken);
        Assert.Equal(new[] { 1 }, packed.Included);

        var none = RevisitBatch.Pack(new string?[] { null, null });
        Assert.Equal(2, none.Taken);
        Assert.Empty(none.Included);
        Assert.Equal(0, RevisitBatch.Batches(0));
        Assert.Equal(1, RevisitBatch.Batches(500));
        Assert.Equal(2, RevisitBatch.Batches(501));
    }

    [Fact(DisplayName = "AC-9711.6 사람 수 한도는 보내는 분만 센다(못 보내는 분은 500명에 들지 않음)")]
    public void LimitCountsSentOnly()
    {
        var users = new List<string?> { null, null };
        users.AddRange(Enumerable.Range(0, 3).Select(i => (string?)"{\"name\":\"u" + i + "\"}"));
        var packed = RevisitBatch.Pack(users, 2, RevisitBatch.MaxBytes);
        Assert.Equal(4, packed.Taken);
        Assert.Equal(new[] { 2, 3 }, packed.Included);
    }
}
