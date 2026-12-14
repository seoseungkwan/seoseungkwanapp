using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Precheck.Core.Bit;
using Precheck.Core.Contact;
using Precheck.Core.Kakao;
using Precheck.Core.Protocol;
using Precheck.Core.Tests.Contact.Read;
using Precheck.Core.Tests.Kakao;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Bit;

/// <summary>
/// 카톡알림 통로(spec kakao-alimtalk TASK-6, design.md 3-5): KakaoSql을 Bit/Sql.cs 허용 목록 사슬에 이어 Windows SqlBitDb(ReadOnlyGuard → Sql.ParametersOf)가
/// 돌릴 수 있게 하고, 도우미 입구(Program.cs)와 같은 표(embedded commands.json)의 contact.targets에 kind `kakao` · 선택 칸 `ask`를 잇는다.
/// 열쇠·번호·이름·차트번호는 모두 지어낸 것이다(KakaoFake). 진짜 비트·솔라피에 붙지 않는다. helper/tests/protocol.dotnet.test.ts가 감싼다.
/// </summary>
public class KakaoHelperTests
{
    private const string Period = ",\"from\":\"2026-10-30\",\"to\":\"2026-10-30\"";

    private static string Shape(IEnumerable<SqlParam> parameters) => string.Join(" ", parameters.Select(p => p.Name + ":" + p.Kind + ":" + p.Size));

    /// <summary>정해 둔 매개변수를 다 채운 값(첫 자리만 지어낸 차트번호, 나머지 빈 글).</summary>
    private static Dictionary<string, object?> Args() =>
        KakaoSql.ParametersOf(KakaoSql.PeopleSql).ToDictionary(p => p.Name, p => (object?)(p.Name == "@c00" ? "900001" : ""), StringComparer.Ordinal);

    // ── 허용 목록 사슬 ────────────────────────────────────────

    [Fact(DisplayName = "AC-11315.2 ask people이 읽는 KakaoSql 문장은 Bit/Sql.cs 사슬(Sql.IsAllowed)을 지나고, 정해 둔 매개변수와 함께만 ReadOnlyGuard를 통과한다(청구 Sql.All 밖)")]
    public void KakaoSqlPassesBitAllowList()
    {
        Assert.Equal(new[] { KakaoSql.PeopleSql }, KakaoSql.All);
        Assert.True(Sql.IsAllowed(KakaoSql.PeopleSql));
        Assert.DoesNotContain(KakaoSql.PeopleSql, Sql.All);

        ReadOnlyGuard.Require(KakaoSql.PeopleSql);
        ReadOnlyGuard.Require(KakaoSql.PeopleSql, Args());

        foreach (var change in new Action<Dictionary<string, object?>>[]
        {
            args => args["@q"] = "가상",
            args => args.Remove("@c99"),
            args => args["@c00"] = new string('9', 21),
            args => args["@c00"] = 900001,
        })
        {
            var args = Args();
            change(args);
            Assert.Equal(BitErrors.ReadFailed, Assert.Throws<BitException>(() => ReadOnlyGuard.Require(KakaoSql.PeopleSql, args)).Code);
        }
    }

    [Fact(DisplayName = "AC-11315.2 사슬의 매개변수 표(SqlBitDb가 종류·길이를 붙임)는 KakaoSql 표 그대로: @c00~@c99 VarChar 20 백 자리")]
    public void ChainParametersAreKakaoTable()
    {
        var chain = Sql.ParametersOf(KakaoSql.PeopleSql);
        Assert.Equal(KakaoSql.ChartSlots, chain.Count);
        Assert.Equal(Enumerable.Range(0, KakaoSql.ChartSlots).Select(i => KakaoSql.Slot(i) + ":VarChar:20"), chain.Select(p => p.Name + ":" + p.Kind + ":" + p.Size));
        Assert.Equal(Shape(KakaoSql.ParametersOf(KakaoSql.PeopleSql)), Shape(chain));
    }

    public static IEnumerable<object?[]> NotAllowed()
    {
        yield return new object?[] { KakaoSql.PeopleSql + " " };
        yield return new object?[] { KakaoSql.PeopleSql.Replace("\n", "\r\n") + "\r\n" };
        yield return new object?[] { KakaoSql.PeopleSql.ToLowerInvariant() };
        yield return new object?[] { KakaoSql.PeopleSql + "; DELETE FROM dbo.PbsInf" };
        yield return new object?[] { KakaoSql.PeopleSql.Replace("@c00", "'900001'") };
        yield return new object?[] { "SELECT * FROM dbo.PbsInf" };
    }

    [Theory(DisplayName = "AC-11315.2 사슬을 이은 뒤에도 허용 목록 밖 SQL(고친 글·덧붙인 글)은 E-BIT-READ-FAILED로 막힌다")]
    [MemberData(nameof(NotAllowed))]
    public void OtherTextStillRefused(string? sql)
    {
        Assert.False(Sql.IsAllowed(sql));
        Assert.Equal(BitErrors.ReadFailed, Assert.Throws<BitException>(() => ReadOnlyGuard.Require(sql!)).Code);
        Assert.Equal(BitErrors.ReadFailed, Assert.Throws<BitException>(() => Sql.ParametersOf(sql!)).Code);
    }

    // ── contact.targets kind kakao ────────────────────────────

    /// <summary>Program.cs처럼 embedded 표로 Dispatcher를 만들고 Hello·contact.targets(카톡 이음)를 붙인다(Program은 net48 exe라 여기서 부를 수 없다).</summary>
    private sealed class ProgramLike
    {
        public ProgramLike(BitServices bit, KakaoServices? kakao)
        {
            var table = CommandTable.LoadEmbedded();
            Dispatcher = new Dispatcher(table, (name, code) => Log.Add((name, code)));
            Hello.Register(Dispatcher, table);
            ContactCommands.RegisterTargets(Dispatcher, bit, kakao);
        }

        public Dispatcher Dispatcher { get; }

        public List<(string? Name, string? Code)> Log { get; } = new List<(string? Name, string? Code)>();

        public List<JsonElement> Send(string argsJson)
        {
            var sink = new ListSink();
            Dispatcher.Handle(Encoding.UTF8.GetBytes(Requests.Envelope("contact.targets", argsJson, ContactRig.Id)), sink);
            return sink.Replies;
        }

        public List<JsonElement> Ask(string ask) => Send("{\"kind\":\"kakao\"" + Period + ",\"ask\":" + ask + "}");
    }

    [Fact(DisplayName = "AC-11315.1 contact.targets {kind:kakao, ask}는 새 명령 이름 없이 embedded 표로 돌고, 아홉 일의 답 {v:1, kind:'kakao', do, …}이 조각(chunk … end)으로 나간다")]
    public void AsksAnswerInChunks()
    {
        using var rig = new KakaoRig().Person("900001", "박가상", "01077778888");
        var program = new ProgramLike(rig.Bit.Services, rig.Services);
        var asks = new (string Do, string Ask)[]
        {
            ("link", "{\"do\":\"link\"}"),
            ("status", "{\"do\":\"status\"}"),
            ("ping", "{\"do\":\"ping\"}"),
            ("keep", "{\"do\":\"keep\",\"appt\":\"" + KakaoFake.Appt + "\",\"phone\":\"01055556666\"}"),
            ("people", "{\"do\":\"people\",\"charts\":[\"900001\"],\"appts\":[\"" + KakaoFake.Appt + "\"]}"),
            ("send", "{\"do\":\"send\",\"id\":\"" + KakaoFake.Id + "\",\"text\":\"{환자명}님, 가상의원이에요.\",\"chart\":\"900001\"}"),
            ("talks", "{\"do\":\"talks\"}"),
            ("talk", KakaoRig.TalkAsk(KakaoFake.IdOf(1), who: ",\"chart\":\"900001\"")),
            ("patient", KakaoRig.PatientAsk(KakaoFake.IdOf(2), "900001")),
        };
        foreach (var (what, ask) in asks)
        {
            var answer = Replies.JoinJson(program.Ask(ask));
            Assert.Equal(1, answer.GetProperty("v").GetInt32());
            Assert.Equal("kakao", answer.GetProperty("kind").GetString());
            Assert.Equal(what, answer.GetProperty("do").GetString());
        }
        Assert.Contains(KakaoSql.PeopleSql, rig.Bit.Session.Sqls);
        // 시험 길 둘은 시험 번호로, patient만 비트에서 읽은 번호로(kakao-fu-send AC-15003.1)
        Assert.Equal(new[] { KakaoFake.Test, KakaoFake.Test, "01077778888" }, rig.Solapi.Posts.Select(post => Json.Parse(post.Body!).GetProperty("messages")[0].GetProperty("to").GetString()));
    }

    [Theory(DisplayName = "AC-11315.2 kind kakao에 ask가 없거나, 다른 kind에 ask가 오거나, ask 안쪽 칸이 틀리면 E-HELPER-BAD-MESSAGE 하나뿐이고 비트·솔라피·창을 건드리지 않는다")]
    [InlineData("{\"kind\":\"kakao\"" + Period + "}")]
    [InlineData("{\"kind\":\"kakao\"" + Period + ",\"ask\":{}}")]
    [InlineData("{\"kind\":\"kakao\"" + Period + ",\"ask\":{\"do\":\"delete\"}}")]
    [InlineData("{\"kind\":\"kakao\"" + Period + ",\"ask\":{\"do\":\"status\",\"to\":\"x\"}}")]
    [InlineData("{\"kind\":\"kakao\"" + Period + ",\"ask\":{\"do\":\"people\",\"charts\":[\"900001\"]}}")]
    [InlineData("{\"kind\":\"kakao\"" + Period + ",\"ask\":\"status\"}")]
    [InlineData("{\"kind\":\"kakao\"" + Period + ",\"ask\":null}")]
    [InlineData("{\"kind\":\"kakao\"" + Period + ",\"q\":\"가상\",\"ask\":{\"do\":\"status\"}}")]
    [InlineData("{\"kind\":\"lapsed\"" + Period + ",\"ask\":{\"do\":\"status\"}}")]
    [InlineData("{\"kind\":\"followup\"" + Period + ",\"ask\":{\"do\":\"link\"}}")]
    [InlineData("{\"kind\":\"injection\"" + Period + ",\"ask\":{\"do\":\"link\"}}")]
    [InlineData("{\"kind\":\"reservation\"" + Period + ",\"ask\":{\"do\":\"status\"}}")]
    [InlineData("{\"kind\":\"sunap\"" + Period + ",\"ask\":{\"do\":\"status\"}}")]
    [InlineData("{\"kind\":\"calday\"" + Period + ",\"ask\":{\"do\":\"status\"}}")]
    [InlineData("{\"kind\":\"lastvisit\"" + Period + ",\"ask\":{\"do\":\"status\"}}")]
    [InlineData("{\"kind\":\"calfind\"" + Period + ",\"q\":\"가상\",\"ask\":{\"do\":\"status\"}}")]
    public void AskOnlyWithKakao(string args)
    {
        using var rig = new KakaoRig().Linked();
        var program = new ProgramLike(rig.Bit.Services, rig.Services);
        Assert.Equal(ErrorCodes.BadMessage, Replies.OnlyError(program.Send(args)));
        Assert.False(rig.BitTouched);
        Assert.Empty(rig.Solapi.Calls);
        Assert.Empty(rig.Window.Timeouts);
    }

    [Fact(DisplayName = "AC-11315.1 카톡 이음이 없는 도우미 입구(kakao 없음)는 kind kakao를 E-HELPER-BAD-MESSAGE로 막고 다른 kind는 그대로 답한다")]
    public void WithoutKakaoServices()
    {
        using var rig = new KakaoRig().Linked();
        rig.Bit.Session.Answer(ListSql.LastVisitSql, _ => Array.Empty<object?[]>());
        var program = new ProgramLike(rig.Bit.Services, null);
        Assert.Equal(ErrorCodes.BadMessage, Replies.OnlyError(program.Ask("{\"do\":\"status\"}")));
        Assert.False(rig.BitTouched);
        Assert.Equal("lastvisit", Replies.JoinJson(program.Send("{\"kind\":\"lastvisit\",\"from\":\"2024-12-01\",\"to\":\"2026-10-30\"}")).GetProperty("kind").GetString());
    }

    [Fact(DisplayName = "AC-11315.1 지금 있는 kind의 답은 글자까지 그대로다: 카톡을 잇기 전과 이은 뒤의 lastvisit 답이 같고 카톡 쪽을 부르지 않는다")]
    public void OtherKindsAnswerTheSame()
    {
        using var rig = new KakaoRig().Linked();
        rig.Bit.Session.Answer(ListSql.LastVisitSql, _ => new[] { LastVisitData.Row("900001", "20261030", 1, "A49", "가짜주사약") });
        const string args = "{\"kind\":\"lastvisit\",\"from\":\"2024-12-01\",\"to\":\"2026-10-30\"}";
        var before = Replies.Join(new ProgramLike(rig.Bit.Services, null).Send(args));
        var after = Replies.Join(new ProgramLike(rig.Bit.Services, rig.Services).Send(args));
        Assert.Contains("900001", before, StringComparison.Ordinal);
        Assert.Equal(before, after);
        Assert.Empty(rig.Solapi.Calls);
    }

    [Fact(DisplayName = "AC-11315.2 kind kakao의 from·to는 명령 표가 모양만 본다(오늘이 아니어도 답이 같다 — 하루 한도는 도우미 시계로 센다), 날짜 모양이 틀리면 E-HELPER-BAD-MESSAGE")]
    public void PeriodIsOnlyShape()
    {
        using var rig = new KakaoRig().Linked();
        var program = new ProgramLike(rig.Bit.Services, rig.Services);
        var today = Replies.Join(program.Ask("{\"do\":\"status\"}"));
        Assert.Equal(today, Replies.Join(program.Send("{\"kind\":\"kakao\",\"from\":\"2026-01-01\",\"to\":\"2026-01-02\",\"ask\":{\"do\":\"status\"}}")));
        Assert.Equal(ErrorCodes.BadMessage, Replies.OnlyError(program.Send("{\"kind\":\"kakao\",\"from\":\"오늘\",\"to\":\"2026-10-30\",\"ask\":{\"do\":\"status\"}}")));
    }

    [Fact(DisplayName = "AC-11315.1 카톡 ask가 돌 때 진단 기록은 (contact.targets, 오류 번호)뿐이다: 열쇠·번호·이름·글 없음, 비트가 등록 안 됐으면 people은 그 번호로 error")]
    public void LogHasNameAndCodeOnly()
    {
        using var rig = new KakaoRig(registered: false).Linked().Person("900001", "박가상", "01077778888");
        var program = new ProgramLike(rig.Bit.Services, rig.Services);
        Replies.JoinJson(program.Ask("{\"do\":\"status\"}"));
        var code = Replies.OnlyError(program.Ask("{\"do\":\"people\",\"charts\":[\"900001\"],\"appts\":[]}"));
        program.Ask("{\"do\":\"send\",\"id\":\"" + KakaoFake.Id + "\",\"text\":\"{환자명}님\",\"name\":\"박가상\"}");
        program.Ask("{\"do\":\"keep\",\"appt\":\"x\",\"phone\":\"01055556666\"}");

        Assert.Equal(new[] { ("contact.targets", (string?)null), ("contact.targets", code), ("contact.targets", null), ("contact.targets", ErrorCodes.BadMessage) },
            program.Log.Select(entry => (entry.Name!, entry.Code)));
        Assert.All(program.Log, entry => Assert.True(entry.Code == null || Regex.IsMatch(entry.Code, "^E-[A-Z]+(-[A-Z]+)*\\z")));
    }
}
