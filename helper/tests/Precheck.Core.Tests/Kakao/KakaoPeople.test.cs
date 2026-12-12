using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Precheck.Core.Bit;
using Precheck.Core.Kakao;
using Xunit;

namespace Precheck.Core.Tests.Kakao;

/// <summary>가린 번호 · 신환 번호(spec kakao-alimtalk REQ-11314, design.md 3-5·3-6). 이름·번호·차트번호는 모두 지어낸 것이다.</summary>
public class KakaoPeopleTests
{
    private const string Appt = KakaoFake.Appt;

    private static string Ask(string[] charts, params string[] appts) =>
        "{\"do\":\"people\",\"charts\":" + JsonSerializer.Serialize(charts) + ",\"appts\":" + JsonSerializer.Serialize(appts) + "}";

    private static string Keep(string appt, string? phone) =>
        "{\"do\":\"keep\",\"appt\":\"" + appt + "\",\"phone\":" + (phone == null ? "null" : "\"" + phone + "\"") + "}";

    private static string[] Lines(JsonElement list) =>
        list.EnumerateArray().Select(line => string.Join("|", line.EnumerateArray().Select(cell => cell.GetString()))).ToArray();

    // ── AC-11314.1 가린 번호 · 종류 ─────────────────────────────

    [Theory(DisplayName = "AC-11314.1 가린 꼴과 종류: 휴대폰 m · 휴대폰 아님 t · 없음 n, 휴대폰 칸이 비고 집 전화 칸이 휴대폰이면 m")]
    [InlineData("010-9000-1234", null, "010-****-1234", "m")]
    [InlineData("01090001234", "0510001105", "010-****-1234", "m")]
    [InlineData("011-900-1234", null, "011-***-1234", "m")]
    [InlineData(null, "010 9000 1234", "010-****-1234", "m")]
    [InlineData("051-000-1105", "010-9000-1234", "010-****-1234", "m")]
    [InlineData("+82 10-9000-1234", null, "010-****-1234", "m")]
    [InlineData("０１０９０００１２３４", null, "010-****-1234", "m")]
    [InlineData(null, "051-000-1105", "051-***-1105", "t")]
    [InlineData("051-000-1105", "", "051-***-1105", "t")]
    [InlineData(null, "02-000-1105", "02-***-1105", "t")]
    [InlineData(null, "02-0000-1105", "02-****-1105", "t")]
    [InlineData(null, "070-0000-1105", "070-****-1105", "t")]
    [InlineData(null, "000-1105", "00-***-1105", "t")]
    [InlineData(null, "1588-0000", "15-****-0000", "t")]
    [InlineData(null, "051-000-1105/051-000-1106", "051-****-1106", "t")]
    [InlineData(null, null, "", "n")]
    [InlineData("", "  ", "", "n")]
    [InlineData("없음", "1234", "", "n")]
    [InlineData("010-", null, "", "n")]
    public void MasksAndKinds(string? mobile, string? home, string mask, string kind)
    {
        Assert.Equal((mask, kind), KakaoPhones.Describe(mobile, home));
        // 웹 답 검사(lib/kakao/reply)가 받는 가린 꼴
        if (kind != "n") Assert.Matches("^[0-9]{2,4}-\\*{3,4}-[0-9]{4}\\z", mask);
    }

    [Fact(DisplayName = "AC-11314.1 people은 물은 차트마다 한 줄 [차트번호, 이름, 가린 번호, 종류](같은 차트 한 번, 비트에 없으면 이름 빈 글·n)")]
    public void PeopleLines()
    {
        using var rig = new KakaoRig().Person("2204", "김하늘", "010-9000-1234").Person("17", "박가상", null, "051-000-1105").Person("300", "이가상", null);
        var reply = rig.Run(Ask(new[] { "300", "2204", "17", "2204", "9999" }));
        Assert.Equal(new[] { "v", "kind", "do", "people", "kept" }, Protocol.Json.Keys(reply));
        Assert.Equal(new[] { "300|이가상||n", "2204|김하늘|010-****-1234|m", "17|박가상|051-***-1105|t", "9999|||n" }, Lines(reply.GetProperty("people")));
        Assert.Empty(Lines(reply.GetProperty("kept")));
        Assert.Empty(rig.Solapi.Calls);
    }

    [Fact(DisplayName = "AC-11314.1 전체 번호는 답에 없다: 이름·차트 칸에 휴대폰 꼴이 있어도 새지 않고 다른 줄은 그대로 온다")]
    public void NoFullNumbers()
    {
        using var rig = new KakaoRig()
            .Person("1", "김하늘010-9000-1234", "010-9000-1234")
            .Person("2", "박가상(０１０ ９０００ ５６７８)", "010-9000-5678", "051-000-1105")
            .Person("0190001234", "이가상", "010-9000-9999")
            .Person("3", "가상의원3번환자", "010-9000-1111")
            .Person("4", new string('가', 60), null);
        var reply = rig.Run(Ask(new[] { "1", "2", "0190001234", "3", "4" }));
        Assert.Equal(new[] { "1|김하늘|010-****-1234|m", "2|박가상|010-****-5678|m", "3|가상의원3번환자|010-****-1111|m", "4|" + new string('가', 40) + "||n" },
            Lines(reply.GetProperty("people")));
        Assert.DoesNotMatch("01[0-9]{8,9}", Regex.Replace(rig.Everything.ToString().Normalize(NormalizationForm.FormKC), "[-\\s]", ""));
    }

    [Fact(DisplayName = "AC-11314.1 차트 100개를 한 번에 읽고(@c00~@c99, 남는 칸은 빈 글) 비트 앞 빈칸 차트번호도 맞는다")]
    public void HundredSlots()
    {
        using var rig = new KakaoRig().Person("100", "백가상", "01090001234");
        Assert.Equal(new[] { "1|||n", "100|백가상|010-****-1234|m" },
            Lines(rig.Run(Ask(Enumerable.Range(1, 100).Select(n => n.ToString()).ToArray())).GetProperty("people")).Where(l => l.StartsWith("1|") || l.StartsWith("100|")).ToArray());
        rig.Run(Ask(new[] { "100" }));
        var queries = rig.Bit.Session.Calls.Where(q => q.Sql == KakaoSql.PeopleSql).ToList();
        Assert.Equal(2, queries.Count);
        Assert.All(queries, q => Assert.Equal(100, q.Args.Count));
        Assert.Equal("100", queries[1].Args["@c00"]);
        Assert.Equal("", queries[1].Args["@c01"]);
        Assert.Equal("", queries[1].Args["@c99"]);
    }

    [Fact(DisplayName = "AC-11314.1 KakaoSql은 읽기(SELECT) 하나뿐: 차트번호·이름·휴대폰·집 전화만, 앞 빈칸은 LTRIM(RTRIM()), 글자·매개변수가 다르면 막는다")]
    public void SqlReadsOnly()
    {
        var sql = Assert.Single(KakaoSql.All);
        Assert.Equal(KakaoSql.PeopleSql, sql);
        Assert.StartsWith("SELECT ", sql);
        Assert.DoesNotMatch("(?i)\\b(INSERT|UPDATE|DELETE|MERGE|EXEC|INTO|DROP|ALTER|CREATE)\\b|;|--|\r", sql);
        Assert.Contains("LTRIM(RTRIM(b.PbsChtNum)) IN (@c00,@c01,", sql);
        Assert.Equal(new[] { "PbsCelPhn", "PbsChtNum", "PbsInf", "PbsPatNam", "PbsPhnNum" },
            Regex.Matches(sql, "Pbs[A-Za-z]+").Cast<Match>().Select(m => m.Value).Distinct().OrderBy(x => x, StringComparer.Ordinal).ToArray());

        var declared = KakaoSql.ParametersOf(sql);
        Assert.Equal(Enumerable.Range(0, 100).Select(n => "@c" + n.ToString("00")), declared.Select(p => p.Name));
        Assert.True(KakaoSql.IsAllowed(sql));
        Assert.False(KakaoSql.IsAllowed(sql + " "));
        Assert.False(KakaoSql.IsAllowed(null));

        Dictionary<string, object?> Args() => declared.ToDictionary(p => p.Name, _ => (object?)"");
        KakaoSql.Require(sql, Args());
        var few = Args();
        few.Remove("@c99");
        var number = Args();
        number["@c00"] = 2204;
        var wide = Args();
        wide["@c00"] = new string('1', 21);
        foreach (var bad in new[] { few, number, wide }) Assert.Equal(BitErrors.ReadFailed, Assert.Throws<BitException>(() => KakaoSql.Require(sql, bad)).Code);
        Assert.Throws<BitException>(() => KakaoSql.Require("SELECT 1", Args()));
        Assert.Throws<BitException>(() => KakaoSql.ParametersOf("SELECT 1"));
    }

    // ── AC-11314.2 신환 번호 ────────────────────────────────────

    [Fact(DisplayName = "AC-11314.2 keep은 kakao-phones.dat(암호화)에 예약 id → 번호·넣은 날로 남고 people이 그 예약의 가린 번호를 준다, null이면 지운다")]
    public void KeepsPhones()
    {
        using var rig = new KakaoRig();
        var reply = rig.Run(Keep(Appt, "01090001234"));
        Assert.Equal(new[] { "v", "kind", "do", "ok" }, Protocol.Json.Keys(reply));
        Assert.True(reply.GetProperty("ok").GetBoolean());
        Assert.Equal("kakao-phones.dat", Path.GetFileName(rig.Phones.FilePath));
        Assert.Equal("{\"v\":1,\"phones\":[[\"" + Appt + "\",\"01090001234\",\"20261030\"]]}", rig.FileOf(rig.Phones.FilePath).GetRawText());

        rig.Run(Keep(KakaoFake.IdOf(1).ToUpperInvariant(), "0119001234"));
        Assert.Equal(new[] { KakaoFake.IdOf(1) + "|011-***-1234", Appt + "|010-****-1234" },
            Lines(rig.Run(Ask(new string[0], KakaoFake.IdOf(1), Appt, KakaoFake.IdOf(2), Appt)).GetProperty("kept")));

        rig.Run(Keep(Appt, "01090005678"));
        Assert.Equal(new[] { Appt + "|010-****-5678" }, Lines(rig.Run(Ask(new string[0], Appt)).GetProperty("kept")));
        Assert.True(rig.Run(Keep(Appt, null)).GetProperty("ok").GetBoolean());
        Assert.True(rig.Run(Keep(Appt, null)).GetProperty("ok").GetBoolean());
        Assert.Empty(Lines(rig.Run(Ask(new string[0], Appt)).GetProperty("kept")));
        Assert.DoesNotContain("01090005678", rig.FileOf(rig.Phones.FilePath).GetRawText());
    }

    [Fact(DisplayName = "AC-11314.2 넣은 지 90일이 지난 번호는 people이 주지 않고 파일에서도 지운다")]
    public void NinetyDays()
    {
        using var rig = new KakaoRig();
        rig.Run(Keep(Appt, "01090001234"));
        rig.NextDay(1);
        rig.Run(Keep(KakaoFake.IdOf(1), "01090005678"));
        rig.NextDay(89);
        Assert.Equal(2, Lines(rig.Run(Ask(new string[0], Appt, KakaoFake.IdOf(1))).GetProperty("kept")).Length);
        rig.NextDay(1);
        Assert.Equal(new[] { KakaoFake.IdOf(1) + "|010-****-5678" }, Lines(rig.Run(Ask(new string[0], Appt, KakaoFake.IdOf(1))).GetProperty("kept")));
        Assert.DoesNotContain("01090001234", rig.FileOf(rig.Phones.FilePath).GetRawText());
        rig.NextDay(1);
        rig.Run(Keep(KakaoFake.IdOf(2), "01090009999"));
        Assert.Equal("{\"v\":1,\"phones\":[[\"" + KakaoFake.IdOf(2) + "\",\"01090009999\",\"20270130\"]]}", rig.FileOf(rig.Phones.FilePath).GetRawText());
    }

    [Fact(DisplayName = "AC-11314.2 다른 도우미가 잠금을 쥐고 있으면 적지 않고 {ok:false}")]
    public void KeepLocked()
    {
        using var rig = new KakaoRig();
        rig.Lock.Free = false;
        Assert.False(rig.Run(Keep(Appt, "01090001234")).GetProperty("ok").GetBoolean());
        Assert.False(File.Exists(rig.Phones.FilePath));
    }

    // ── AC-11314.3 등록 안 된 PC ────────────────────────────────

    [Fact(DisplayName = "AC-11314.3 비트 등록이 안 된 PC: people은 차트가 없어도 E-BIT-NOT-REGISTERED, status·link·keep은 비트 없이 된다")]
    public void NotRegistered()
    {
        using var rig = new KakaoRig(registered: false);
        Assert.Equal("E-BIT-NOT-REGISTERED", rig.Fails(Ask(new[] { "2204" })));
        Assert.Equal("E-BIT-NOT-REGISTERED", rig.Fails(Ask(new string[0], Appt)));
        Assert.True(rig.Run("{\"do\":\"link\"}").GetProperty("saved").GetBoolean());
        Assert.True(rig.Run("{\"do\":\"status\"}").GetProperty("linked").GetBoolean());
        Assert.True(rig.Run(Keep(Appt, "01090001234")).GetProperty("ok").GetBoolean());
        Assert.False(rig.BitTouched);
    }
}
