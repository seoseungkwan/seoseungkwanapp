using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using Precheck.Core.Protocol;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Kakao;

/// <summary>
/// 채널 · 문구 읽기(talks)와 시험 알림톡(talk)(spec kakao-alimtalk REQ-11325, design.md 3-8). 가짜 솔라피만, 값은 모두 지어낸 것이다.
/// </summary>
public class KakaoTalkTests
{
    private const string ChannelsUrl = "https://api.solapi.com/kakao/v2/channels?limit=100";
    private const string TemplatesUrl = "https://api.solapi.com/kakao/v2/templates?limit=100";
    private const string OneTemplateUrl = "https://api.solapi.com/kakao/v2/templates?templateId=" + KakaoFake.Template + "&limit=1";

    // ── AC-11325.1 talks ───────────────────────────────────────

    private static JsonElement Talks(KakaoRig rig)
    {
        var reply = rig.Run("{\"do\":\"talks\"}");
        Assert.Equal(new[] { "v", "kind", "do", "code", "channels", "templates" }, Json.Keys(reply));
        Assert.Equal((1, "kakao", "talks"), (reply.GetProperty("v").GetInt32(), reply.GetProperty("kind").GetString(), reply.GetProperty("do").GetString()));
        Assert.Empty(rig.Solapi.Posts);
        return reply;
    }

    private static void NoLists(JsonElement reply, string code)
    {
        Assert.Equal(code, reply.GetProperty("code").GetString());
        Assert.Equal(0, reply.GetProperty("channels").GetArrayLength());
        Assert.Equal(0, reply.GetProperty("templates").GetArrayLength());
    }

    private static List<JsonElement> TemplatesOf(JsonElement reply)
    {
        Assert.Equal(JsonValueKind.Null, reply.GetProperty("code").ValueKind);
        return reply.GetProperty("templates").EnumerateArray().ToList();
    }

    private static JsonElement OnlyTemplate(params (string Cell, object? Value)[] cells)
    {
        using var rig = new KakaoRig().Linked();
        rig.Solapi.TemplateScript.Enqueue(FakeSolapi.Templates(FakeSolapi.Template(cells)));
        return Assert.Single(TemplatesOf(Talks(rig)));
    }

    [Fact(DisplayName = "AC-11325.1 talks: 저장된 열쇠로 채널 [번호, 이름, 검색용 아이디]와 문구 {번호, 채널, 이름, 상태, 글, 제목 둘}을 읽기만 해 준다")]
    public void TalksReadsChannelsAndTemplates()
    {
        using var rig = new KakaoRig().Linked();
        rig.Solapi.ChannelScript.Enqueue(FakeSolapi.Channels(FakeSolapi.Channel(("channelName", "가상정형외과")), FakeSolapi.Channel(("channelId", "KA01PF_second-1"))));
        var reply = Talks(rig);

        Assert.Equal(JsonValueKind.Null, reply.GetProperty("code").ValueKind);
        Assert.Equal("[[\"" + KakaoFake.Channel + "\",\"가상정형외과\",\"@가상의원\"],[\"KA01PF_second-1\",\"@가상의원\",\"@가상의원\"]]", reply.GetProperty("channels").GetRawText());
        Assert.Equal("[{\"id\":\"" + KakaoFake.Template + "\",\"channel\":\"" + KakaoFake.Channel + "\",\"name\":\"예약 전날 안내\",\"state\":\"ok\",\"content\":"
            + "\"#{이름}님, 가상의원 예약은 #{예약일시}예요.\\n못 오시면 전화해 주세요.\",\"title\":null,\"sub\":null}]", reply.GetProperty("templates").GetRawText());

        Assert.Equal(new[] { ("GET", ChannelsUrl), ("GET", TemplatesUrl) }, rig.Solapi.Calls.Select(c => (c.Method, c.Url)));
        Assert.All(rig.Solapi.Calls, c => Assert.Null(c.Body));
        Assert.False(rig.BitTouched);
        Assert.False(File.Exists(rig.Sent.FilePath));
    }

    [Fact(DisplayName = "AC-11325.1 talks 답에 열쇠 · 남은 돈 · 채널 관리자 번호 · 발신 프로필 열쇠 · 계정 번호 · 심사 글이 없다")]
    public void TalksReplyHoldsNothingElse()
    {
        using var rig = new KakaoRig().Linked();
        var text = Talks(rig).GetRawText();
        foreach (var hidden in new[] { KakaoFake.ApiKey, KakaoFake.Secret, KakaoFake.Sender, KakaoFake.Test, KakaoFake.ChannelPhone, KakaoFake.SenderKey, "12345678901234", "가짜", "24000", "phone", "balance" })
        {
            Assert.DoesNotContain(hidden, text);
        }
    }

    [Theory(DisplayName = "AC-11325.1 문구 상태: APPROVED ok · PENDING·INSPECTING wait · REJECTED reject, 숨김 · 그림 · 목록 강조 · 모르는 상태 · 빈 이름이나 글은 off")]
    [InlineData("status", "APPROVED", "ok")]
    [InlineData("status", "PENDING", "wait")]
    [InlineData("status", "INSPECTING", "wait")]
    [InlineData("status", "REJECTED", "reject")]
    [InlineData("status", "approved", "off")]
    [InlineData("status", "DORMANT", "off")]
    [InlineData("status", null, "off")]
    [InlineData("status", 1, "off")]
    [InlineData("isHidden", true, "off")]
    [InlineData("emphasizeType", "IMAGE", "off")]
    [InlineData("emphasizeType", "ITEM_LIST", "off")]
    [InlineData("emphasizeType", null, "ok")]
    [InlineData("name", "", "off")]
    [InlineData("name", null, "off")]
    [InlineData("content", "", "off")]
    [InlineData("content", null, "off")]
    [InlineData("content", "빈칸이 없는 글", "ok")]
    [InlineData("buttons", null, "ok")]
    public void States(string cell, object? value, string state)
    {
        var template = OnlyTemplate((cell, value));
        Assert.Equal(new[] { "id", "channel", "name", "state", "content", "title", "sub" }, Json.Keys(template));
        Assert.Equal(state, template.GetProperty("state").GetString());
        Assert.Equal(cell == "name" ? "" : "예약 전날 안내", template.GetProperty("name").GetString());
    }

    [Fact(DisplayName = "AC-11325.1 글은 1,000자까지 ok, 넘으면 off(글은 1,000자까지만 준다)")]
    public void LongContentIsOff()
    {
        var fits = OnlyTemplate(("content", new string('가', 1000)));
        Assert.Equal(("ok", 1000), (fits.GetProperty("state").GetString(), fits.GetProperty("content").GetString()!.Length));
        var over = OnlyTemplate(("content", new string('가', 1001)));
        Assert.Equal(("off", 1000), (over.GetProperty("state").GetString(), over.GetProperty("content").GetString()!.Length));
    }

    [Fact(DisplayName = "AC-11325.1 제목 둘은 강조 종류가 TEXT일 때만 준다")]
    public void TitlesOnlyWithText()
    {
        var shown = OnlyTemplate(("emphasizeType", "TEXT"), ("emphasizeTitle", "내일 오시는 날이에요"), ("emphasizeSubtitle", "가상의원"));
        Assert.Equal(("ok", "내일 오시는 날이에요", "가상의원"), (shown.GetProperty("state").GetString(), shown.GetProperty("title").GetString(), shown.GetProperty("sub").GetString()));
        var none = OnlyTemplate(("emphasizeType", "NONE"), ("emphasizeTitle", "안 쓰는 제목"), ("emphasizeSubtitle", "안 씀"));
        Assert.Equal((JsonValueKind.Null, JsonValueKind.Null), (none.GetProperty("title").ValueKind, none.GetProperty("sub").ValueKind));
    }

    [Theory(DisplayName = "AC-11325.1 보낼 수 없는 빈칸(이름에 점 · 빈 이름 · 50자 넘음, 글에는 없고 제목에만 있는 빈칸)이 든 통과 문구는 off다 — 골라도 늘 거절될 문구라서")]
    [InlineData("#{예약.일시}에 오세요", null, "off")]
    [InlineData("#{}에 오세요", null, "off")]
    [InlineData("#{ }에 오세요", null, "off")]
    [InlineData("#{가나다라마바사아자차가나다라마바사아자차가나다라마바사아자차가나다라마바사아자차가나다라마바사아자차가}님", null, "off")]
    [InlineData("#{이름}님", "#{날짜} 예약", "off")]
    [InlineData("#{이름}님", "#{이름}님 예약", "ok")]
    [InlineData("#{1}님 #{2}", null, "ok")]
    public void BlanksThatCannotBeFilled(string content, string? title, string state)
    {
        var template = OnlyTemplate(("content", content), ("emphasizeType", title == null ? "NONE" : "TEXT"), ("emphasizeTitle", title));
        Assert.Equal(state, template.GetProperty("state").GetString());
    }

    [Fact(DisplayName = "AC-11325.1 문구는 100개씩 2쪽, 200개까지만 읽는다. 다음 쪽 열쇠가 주소에 쓸 수 없는 꼴이면 첫 쪽까지만")]
    public void TwoPages()
    {
        Dictionary<string, object?>[] Page(int from, int count) => Enumerable.Range(from, count).Select(n => FakeSolapi.Template(("templateId", "KA01TP_" + n))).ToArray();
        using (var rig = new KakaoRig().Linked())
        {
            rig.Solapi.TemplateScript.Enqueue(FakeSolapi.Page("templateList", "KA01TP_100", Page(1, 100)));
            rig.Solapi.TemplateScript.Enqueue(FakeSolapi.Page("templateList", "KA01TP_220", Page(101, 120)));
            var templates = TemplatesOf(Talks(rig));
            Assert.Equal(200, templates.Count);
            Assert.Equal("KA01TP_200", templates[199].GetProperty("id").GetString());
            Assert.Equal(new[] { ChannelsUrl, TemplatesUrl, TemplatesUrl + "&startKey=KA01TP_100" }, rig.Solapi.Calls.Select(c => c.Url));
        }
        foreach (var next in new[] { "", "../x", "a&status=APPROVED", "키" })
        {
            using var rig = new KakaoRig().Linked();
            rig.Solapi.TemplateScript.Enqueue(FakeSolapi.Page("templateList", next, Page(1, 3)));
            Assert.Equal(3, TemplatesOf(Talks(rig)).Count);
            Assert.Equal(2, rig.Solapi.Calls.Count);
        }
    }

    [Fact(DisplayName = "AC-11325.1 번호 꼴이 틀린 채널 · 문구, 채널 번호가 없는(채널 묶음) 문구는 그 줄만 뺀다")]
    public void OddLinesAreSkipped()
    {
        using var rig = new KakaoRig().Linked();
        rig.Solapi.ChannelScript.Enqueue(FakeSolapi.Channels(FakeSolapi.Channel(("channelId", "가상")), FakeSolapi.Channel(("channelId", null)), FakeSolapi.Channel()));
        rig.Solapi.TemplateScript.Enqueue(FakeSolapi.Templates(
            FakeSolapi.Template(("templateId", "a&b")), FakeSolapi.Template(("templateId", 7)), FakeSolapi.Template(("channelId", null), ("channelGroupId", "KA01GI1")), FakeSolapi.Template()));
        var reply = Talks(rig);
        Assert.Equal(1, reply.GetProperty("channels").GetArrayLength());
        Assert.Equal(KakaoFake.Template, Assert.Single(TemplatesOf(reply)).GetProperty("id").GetString());
    }

    [Fact(DisplayName = "AC-11325.1 열쇠가 없으면 E-KAKAO-NOKEY와 빈 목록 둘이고 솔라피를 부르지 않는다")]
    public void TalksWithoutKey()
    {
        using var rig = new KakaoRig();
        NoLists(Talks(rig), "E-KAKAO-NOKEY");
        Assert.Empty(rig.Solapi.Calls);
    }

    [Fact(DisplayName = "AC-11325.1 솔라피 거절 · 끊김 · 읽을 수 없는 답이면(채널이든 문구든) 번호와 빈 목록 둘")]
    public void TalksRefused()
    {
        var cases = new (SolapiReply Reply, string Code)[]
        {
            (() => FakeSolapi.Error(403, "Forbidden"), "E-KAKAO-KEY"),
            (() => FakeSolapi.Error(500, "InternalError"), "E-KAKAO-FAILED"),
            (() => FakeSolapi.Cut, "E-KAKAO-NET"),
            (() => FakeSolapi.Reply(200, "<html>"), "E-KAKAO-FAILED"),
            (() => FakeSolapi.Reply(200, "{\"channelList\":{},\"templateList\":7}"), "E-KAKAO-FAILED"),
        };
        foreach (var (reply, code) in cases)
        {
            using var rig = new KakaoRig().Linked();
            rig.Solapi.ChannelScript.Enqueue(reply());
            NoLists(Talks(rig), code);
            rig.Solapi.TemplateScript.Enqueue(reply());
            NoLists(Talks(rig), code);
        }
    }

    private delegate Precheck.Core.Kakao.SolapiHttpReply SolapiReply();

    // ── AC-11325.2 talk ask ────────────────────────────────────

    private static string Vars(params (string Name, string Value)[] vars) => JsonSerializer.Serialize(vars.Select(v => new[] { v.Name, v.Value }));

    private static void Same(JsonElement reply, bool sent, bool arrived, string? type, string? code)
    {
        Assert.Equal(new[] { "v", "kind", "do", "sent", "arrived", "type", "code" }, Json.Keys(reply));
        Assert.Equal("talk", reply.GetProperty("do").GetString());
        Assert.Equal((sent, arrived, type, code),
            (reply.GetProperty("sent").GetBoolean(), reply.GetProperty("arrived").GetBoolean(), reply.GetProperty("type").GetString(), reply.GetProperty("code").GetString()));
    }

    [Theory(DisplayName = "AC-11325.2 talk에 받는 번호 · 보내는 번호 · 글 · 예약 시각 칸이 어떤 이름으로 와도 거절하고 아무 데도 보내지 않는다")]
    [InlineData("to", "\"01011112222\"")]
    [InlineData("phone", "\"01011112222\"")]
    [InlineData("test", "\"01011112222\"")]
    [InlineData("receiver", "\"01011112222\"")]
    [InlineData("from", "\"0510001105\"")]
    [InlineData("text", "\"가\"")]
    [InlineData("buttons", "[]")]
    [InlineData("disableSms", "false")]
    [InlineData("scheduled", "\"2026-11-01T00:00:00Z\"")]
    [InlineData("appt", "\"" + KakaoFake.Appt + "\"")]
    public void NoReceiverField(string field, string value)
    {
        using var rig = new KakaoRig().Linked();
        Assert.Equal(ErrorCodes.BadMessage, rig.Fails(KakaoRig.TalkAsk(who: ",\"" + field + "\":" + value)));
        Assert.Empty(rig.Solapi.Calls);
        Assert.False(File.Exists(rig.Sent.FilePath));
    }

    public static IEnumerable<object[]> BadTalks()
    {
        string With(string from, string to) => KakaoRig.TalkAsk().Replace(from, to);
        yield return new object[] { With("\"channel\":\"" + KakaoFake.Channel + "\",", "") };
        yield return new object[] { With(KakaoFake.Channel, "") };
        yield return new object[] { With(KakaoFake.Channel, "KA01/../x") };
        yield return new object[] { With(KakaoFake.Template, "KA01&limit=2") };
        yield return new object[] { With(KakaoFake.Template, new string('a', 65)) };
        yield return new object[] { With(KakaoFake.Id, "1") };
        yield return new object[] { KakaoRig.TalkAsk(who: ",\"name\":\"김하늘\",\"chart\":\"2204\"") };
        foreach (var vars in new[]
        {
            "null", "{\"이름\":\"가\"}", "[\"이름\"]", "[[\"이름\"]]", "[[\"이름\",\"가\",\"나\"]]", "[[\"이름\",1]]", "[[\"이름\",null]]",
            Vars(("이름", "가"), ("이름", "나")), Vars(("", "가")), Vars((" ", "가")), Vars((new string('가', 51), "가")),
            Vars(("#이름", "가")), Vars(("{이름", "가")), Vars(("이름}", "가")), Vars(("이.름", "가")), Vars(("이\n름", "가")),
            Vars(("이름", "")), Vars(("이름", new string('가', 201))), Vars(("이름", "가\n나")), Vars(("이름", "가\t나")), Vars(("이름", "가\0나")),
            "[[\"이름\",\"\\ud800\"]]",
            Vars(Enumerable.Range(1, 21).Select(n => ("칸" + n, "가")).ToArray()),
        })
        {
            yield return new object[] { KakaoRig.TalkAsk(vars: vars) };
        }
    }

    [Theory(DisplayName = "AC-11325.2 talk 칸이 모자라거나 번호 꼴 · 빈칸 짝(20개, 이름 1~50자 · #{}.없음 · 안 겹침, 값 1~200자 한 줄)이 틀리면 E-HELPER-BAD-MESSAGE")]
    [MemberData(nameof(BadTalks))]
    public void RefusesBadTalk(string ask)
    {
        using var rig = new KakaoRig().Linked();
        Assert.Equal(ErrorCodes.BadMessage, rig.Fails(ask));
        Assert.Empty(rig.Solapi.Calls);
        Assert.False(File.Exists(rig.Sent.FilePath));
    }

    [Fact(DisplayName = "AC-11325.2 talks에는 칸이 없고(있으면 거절), talk 빈칸은 20개 · 이름 50자 · 값 200자까지 받는다")]
    public void TalkLimits()
    {
        using var rig = new KakaoRig().Linked();
        Assert.Equal(ErrorCodes.BadMessage, rig.Fails("{\"do\":\"talks\",\"channel\":\"" + KakaoFake.Channel + "\"}"));

        var names = Enumerable.Range(1, 20).Select(n => (n + new string('가', 50)).Substring(0, 50)).ToArray();
        rig.Solapi.TemplateScript.Enqueue(FakeSolapi.Templates(FakeSolapi.Template(("content", string.Concat(names.Select(n => "#{" + n + "}"))))));
        // 글이 1,000자를 넘으면 off라 이름이 긴 문구는 거절된다: 여기서는 ask를 받는지만 본다
        Same(rig.Talk(vars: Vars(names.Select(n => (n, new string('나', 200))).ToArray())), false, false, "ATA", "E-KAKAO-TEMPLATE");
    }

    // ── AC-11325.2 보내기 ──────────────────────────────────────

    [Fact(DisplayName = "AC-11325.2 talk: 문구를 다시 읽고 알림톡 한 통을 저장된 시험 번호로만 보낸다 — 몸통은 정해 둔 칸뿐(from · text 없음, 문자로 대신 보내기 끔)")]
    public void SendsOneTalk()
    {
        using var rig = new KakaoRig().Linked();
        Same(rig.Talk(), true, true, "ATA", null);

        Assert.Equal(new[]
        {
            ("GET", OneTemplateUrl),
            ("POST", "https://api.solapi.com/messages/v4/send-many/detail"),
            ("GET", "https://api.solapi.com/messages/v4/list?groupId=" + KakaoFake.Group + "&limit=1"),
        }, rig.Solapi.Calls.Select(c => (c.Method, c.Url)));
        Assert.Equal("{\"messages\":[{\"to\":\"" + KakaoFake.Test + "\",\"type\":\"ATA\",\"kakaoOptions\":{\"pfId\":\"" + KakaoFake.Channel + "\",\"templateId\":\"" + KakaoFake.Template
            + "\",\"variables\":{\"#{이름}\":\"김○늘\",\"#{예약일시}\":\"12월 14일(월) 오전 10:30\"},\"disableSms\":true}}],\"allowDuplicates\":false,\"strict\":true}", rig.Solapi.Posts.Single().Body);
        Assert.Equal("application/json; charset=utf-8", rig.Solapi.Posts.Single().Headers["Content-Type"]);
        Assert.False(rig.BitTouched);
    }

    [Fact(DisplayName = "AC-11325.2 강조 제목(TEXT)은 빈칸을 채워 넣고, 단추는 문구에 있던 글자 칸만 그대로 옮긴다")]
    public void TitleAndButtons()
    {
        using var rig = new KakaoRig().Linked();
        rig.Solapi.TemplateScript.Enqueue(FakeSolapi.Templates(FakeSolapi.Template(
            ("emphasizeType", "TEXT"), ("emphasizeTitle", "#{이름}님 #{예약일시}"), ("emphasizeSubtitle", "가상의원"),
            ("buttons", new object[]
            {
                new Dictionary<string, object?>
                {
                    ["buttonName"] = "오시는 길", ["buttonType"] = "WL", ["linkMo"] = "https://example.test/#{이름}", ["linkPc"] = null, ["linkAnd"] = 7,
                    ["chatExtra"] = "가짜", ["targetOut"] = false,
                },
                new Dictionary<string, object?> { ["buttonName"] = "채널 추가", ["buttonType"] = "AC" },
            }))));
        // 값 안의 #{예약일시}는 글자 그대로 둔다(한 번만 채움)
        Same(rig.Talk(vars: Vars(("예약일시", "내일"), ("이름", "#{예약일시}"))), true, true, "ATA", null);
        var options = rig.Posted.GetProperty("kakaoOptions");
        Assert.Equal(new[] { "pfId", "templateId", "variables", "disableSms", "title", "buttons" }, Json.Keys(options));
        Assert.Equal("#{예약일시}님 내일", options.GetProperty("title").GetString());
        Assert.Equal("[{\"buttonName\":\"오시는 길\",\"buttonType\":\"WL\",\"linkMo\":\"https://example.test/#{이름}\"},{\"buttonName\":\"채널 추가\",\"buttonType\":\"AC\"}]",
            options.GetProperty("buttons").GetRawText());
        Assert.True(options.GetProperty("disableSms").GetBoolean());
    }

    [Fact(DisplayName = "AC-11325.2 값의 {환자명}은 가운데를 가린 이름으로 채운다: 이름이 오면 그것, 차트번호만 오면 비트에서, 못 찾거나 비트가 안 되면 ○○")]
    public void FillsMaskedName()
    {
        string NameSent(KakaoRig rig) => rig.Posted.GetProperty("kakaoOptions").GetProperty("variables").GetProperty("#{이름}").GetString()!;
        using (var rig = new KakaoRig().Linked().Person("2204", "박가상", "01077778888"))
        {
            rig.Talk(who: ",\"chart\":\"2204\"");
            Assert.Equal("박○상", NameSent(rig));
            rig.Talk(KakaoFake.IdOf(1), who: ",\"chart\":\"9999\"");
            Assert.Equal("○○", NameSent(rig));
            rig.Talk(KakaoFake.IdOf(2), "[[\"이름\",\"{환자명}님({환자명})\"],[\"예약일시\",\"내일\"]]");
            Assert.Equal("김○늘님(김○늘)", NameSent(rig));
            rig.Talk(KakaoFake.IdOf(3), who: "");
            Assert.Equal("○○", NameSent(rig));
            Assert.All(rig.Solapi.Posts, post => Assert.Equal(KakaoFake.Test, Json.Parse(post.Body!).GetProperty("messages")[0].GetProperty("to").GetString()));
            Assert.All(rig.Solapi.Posts, post => Assert.DoesNotContain("박가상", post.Body));
        }
        using (var rig = new KakaoRig(registered: false).Linked())
        {
            Same(rig.Talk(who: ",\"chart\":\"2204\""), true, true, "ATA", null);
            Assert.Equal("○○", NameSent(rig));
        }
        using (var rig = new KakaoRig().Linked())
        {
            rig.Talk(vars: Vars(("이름", "시험"), ("예약일시", "내일")), who: ",\"chart\":\"2204\"");
            Assert.False(rig.BitTouched);
        }
    }

    public static IEnumerable<object[]> NotSendable()
    {
        var changed = new (string, object?)[][]
        {
            new (string, object?)[] { ("status", "INSPECTING") },
            new (string, object?)[] { ("status", "REJECTED") },
            new (string, object?)[] { ("isHidden", true) },
            new (string, object?)[] { ("emphasizeType", "IMAGE") },
            new (string, object?)[] { ("channelId", "KA01PF_other") },
            new (string, object?)[] { ("channelId", null) },
            new (string, object?)[] { ("templateId", "KA01TP_other") },
            new (string, object?)[] { ("content", "#{이름}님, 안녕하세요") },
            new (string, object?)[] { ("content", "#{이름}님 #{예약일시} #{진료항목}") },
            new (string, object?)[] { ("content", "#{이름 }님 #{예약일시}") },
            new (string, object?)[] { ("content", "빈칸이 없는 글") },
        };
        foreach (var cells in changed) yield return new object[] { FakeSolapi.Templates(FakeSolapi.Template(cells)).Body! };
        yield return new object[] { FakeSolapi.Templates().Body! };
    }

    [Theory(DisplayName = "AC-11325.2 보내기 바로 전에 다시 읽은 문구가 통과가 아니거나 채널이 다르거나 빈칸이 보낼 값과 꼭 같지 않으면 보내지 않고 E-KAKAO-TEMPLATE")]
    [MemberData(nameof(NotSendable))]
    public void RefusesChangedTemplate(string body)
    {
        using var rig = new KakaoRig().Linked();
        rig.Solapi.TemplateScript.Enqueue(FakeSolapi.Reply(200, body));
        Same(rig.Talk(), false, false, "ATA", "E-KAKAO-TEMPLATE");
        Assert.Empty(rig.Solapi.Posts);
        Assert.Single(rig.Solapi.Calls);
    }

    [Fact(DisplayName = "AC-11325.2 문구를 다시 읽지 못하면(거절 · 끊김 · 읽을 수 없는 답) 보내지 않고 그 번호")]
    public void TemplateReadFails()
    {
        using var rig = new KakaoRig().Linked();
        foreach (var (reply, code) in new[] { (FakeSolapi.Error(403, "Forbidden"), "E-KAKAO-KEY"), (FakeSolapi.Cut, "E-KAKAO-NET"), (FakeSolapi.Reply(200, "x"), "E-KAKAO-FAILED") })
        {
            rig.Solapi.TemplateScript.Enqueue(reply);
            Same(rig.Talk(KakaoFake.IdOf(rig.Solapi.Calls.Count)), false, false, "ATA", code);
        }
        Assert.Empty(rig.Solapi.Posts);
    }

    [Fact(DisplayName = "AC-11325.2 빈칸이 없는 문구는 빈 짝으로 보낸다(variables는 빈 객체)")]
    public void NoBlanks()
    {
        using var rig = new KakaoRig().Linked();
        rig.Solapi.TemplateScript.Enqueue(FakeSolapi.Templates(FakeSolapi.Template(("content", "빈칸이 없는 글"))));
        Same(rig.Talk(vars: "[]", who: ""), true, true, "ATA", null);
        Assert.Equal("{}", rig.Posted.GetProperty("kakaoOptions").GetProperty("variables").GetRawText());
    }

    // ── AC-11325.3 문자와 같은 셈 ──────────────────────────────

    [Fact(DisplayName = "AC-11325.3 하루 10건은 문자와 카톡을 더한 수다: 11번째는 어느 쪽이든 E-KAKAO-LIMIT이고 솔라피를 부르지 않는다")]
    public void SharesTenADay()
    {
        using var rig = new KakaoRig().Linked();
        for (var n = 1; n <= 10; n++)
        {
            if (n % 2 == 0) rig.Send(KakaoFake.IdOf(n));
            else Same(rig.Talk(KakaoFake.IdOf(n)), true, true, "ATA", null);
        }
        Assert.Equal(10, rig.Run("{\"do\":\"status\"}").GetProperty("sentToday").GetInt32());
        var calls = rig.Solapi.Calls.Count;
        Same(rig.Talk(KakaoFake.IdOf(11)), false, false, null, "E-KAKAO-LIMIT");
        Assert.Equal("E-KAKAO-LIMIT", rig.Send(KakaoFake.IdOf(12)).GetProperty("code").GetString());
        Assert.Equal(calls, rig.Solapi.Calls.Count);
        rig.NextDay();
        Same(rig.Talk(KakaoFake.IdOf(11)), true, true, "ATA", null);
    }

    [Fact(DisplayName = "AC-11325.3 문자로 보낸 줄 번호는 카톡으로도, 카톡으로 보낸 줄 번호는 문자로도 다시 가지 않는다(E-KAKAO-AGAIN)")]
    public void SharesLineNumbers()
    {
        using var rig = new KakaoRig().Linked();
        rig.Send(KakaoFake.IdOf(1));
        Same(rig.Talk(KakaoFake.IdOf(1)), false, false, null, "E-KAKAO-AGAIN");
        rig.Talk(KakaoFake.Appt);
        Assert.Equal("E-KAKAO-AGAIN", rig.Send(KakaoFake.Appt).GetProperty("code").GetString());
        Same(rig.Talk(KakaoFake.Appt.ToUpperInvariant()), false, false, null, "E-KAKAO-AGAIN");
        Assert.Equal(2, rig.Solapi.Posts.Count);
    }

    [Fact(DisplayName = "AC-11325.3 줄 번호는 보내기 전에 적고, POST가 끊기거나 거절돼도 다시 보내지 않는다")]
    public void RecordsBeforePostOnce()
    {
        using var rig = new KakaoRig().Linked();
        var recorded = false;
        rig.Solapi.OnPost = () => recorded = rig.FileOf(rig.Sent.FilePath).GetRawText().Contains(KakaoFake.Id);
        rig.Solapi.PostScript.Enqueue(FakeSolapi.Cut);
        Same(rig.Talk(), false, false, "ATA", "E-KAKAO-NET");
        Assert.True(recorded);
        Same(rig.Talk(), false, false, null, "E-KAKAO-AGAIN");
        rig.Solapi.PostScript.Enqueue(FakeSolapi.Error(500, "InternalError"));
        Same(rig.Talk(KakaoFake.IdOf(1)), false, false, "ATA", "E-KAKAO-FAILED");
        Assert.Equal(2, rig.Solapi.Posts.Count);
    }

    [Fact(DisplayName = "AC-11325.3 적지 못하거나(저장 실패) 다른 도우미가 잠금을 쥐면 보내지 않는다, 열쇠가 없으면 E-KAKAO-NOKEY")]
    public void NoRecordNoTalk()
    {
        using (var rig = new KakaoRig().Linked())
        {
            rig.Lock.Free = false;
            Same(rig.Talk(), false, false, null, "E-KAKAO-FAILED");
            rig.Lock.Free = true;
            Directory.CreateDirectory(rig.Sent.FilePath);
            Assert.Equal("E-STORE-FAILED", rig.Fails(KakaoRig.TalkAsk()));
            Assert.Empty(rig.Solapi.Calls);
        }
        using (var rig = new KakaoRig())
        {
            Same(rig.Talk(), false, false, null, "E-KAKAO-NOKEY");
            Assert.Empty(rig.Solapi.Calls);
            Assert.False(File.Exists(rig.Sent.FilePath));
        }
    }

    // ── AC-11325.5 거절 번호 · 보내는 번호 없는 열쇠 ────────────

    [Theory(DisplayName = "AC-11325.5 카톡 거절 번호 → 문구 안 맞음 · 채널 문제는 E-KAKAO-TALK, 카톡을 안 쓰는 번호 E-KAKAO-NOTALK · 없는 번호 E-KAKAO-PHONE · 밤 E-KAKAO-NIGHT(kakao-fu-send AC-15003.4), 나머지는 있던 번호(등록 때 · 도착 볼 때 · HTTP 거절 같음)")]
    [InlineData("1041", "E-KAKAO-TALK")]
    [InlineData("1042", "E-KAKAO-TALK")]
    [InlineData("1043", "E-KAKAO-TALK")]
    [InlineData("1046", "E-KAKAO-TALK")]
    [InlineData("1055", "E-KAKAO-TALK")]
    [InlineData("1057", "E-KAKAO-TALK")]
    [InlineData("1059", "E-KAKAO-TALK")]
    [InlineData("3101", "E-KAKAO-TALK")]
    [InlineData("3103", "E-KAKAO-TALK")]
    [InlineData("3104", "E-KAKAO-NOTALK")]
    [InlineData("3105", "E-KAKAO-TALK")]
    [InlineData("3106", "E-KAKAO-TALK")]
    [InlineData("3107", "E-KAKAO-NOTALK")]
    [InlineData("3108", "E-KAKAO-NIGHT")]
    [InlineData("3010", "E-KAKAO-PHONE")]
    [InlineData("1030", "E-KAKAO-MONEY")]
    [InlineData("1062", "E-KAKAO-SENDER")]
    [InlineData("1020", "E-KAKAO-KEY")]
    [InlineData("9999", "E-KAKAO-FAILED")]
    public void StatusCodes(string solapi, string code)
    {
        using var rig = new KakaoRig().Linked();
        rig.Solapi.PostScript.Enqueue(FakeSolapi.Refused(solapi));
        Same(rig.Talk(KakaoFake.IdOf(1)), false, false, "ATA", code);
        rig.Solapi.ListScript.Enqueue(FakeSolapi.Message(solapi));
        Same(rig.Talk(KakaoFake.IdOf(2)), false, false, "ATA", code);
        rig.Solapi.PostScript.Enqueue(FakeSolapi.Error(400, solapi));
        Same(rig.Talk(KakaoFake.IdOf(3)), false, false, "ATA", code);
    }

    [Fact(DisplayName = "AC-11325.5 보내는 번호 없는 열쇠: talk는 되고, send는 보내지 않고(하루 셈 · 줄 번호에도 안 남음) E-KAKAO-TEMPLATE")]
    public void TalkOnlyKey()
    {
        using var rig = new KakaoRig().TalkOnly();
        var refused = rig.Send();
        Assert.Equal((false, false, null, "E-KAKAO-TEMPLATE"), (refused.GetProperty("sent").GetBoolean(), refused.GetProperty("arrived").GetBoolean(),
            refused.GetProperty("type").GetString(), refused.GetProperty("code").GetString()));
        Assert.Empty(rig.Solapi.Calls);
        Assert.False(File.Exists(rig.Sent.FilePath));
        Same(rig.Talk(), true, true, "ATA", null);
        Assert.Equal(1, rig.Run("{\"do\":\"status\"}").GetProperty("sentToday").GetInt32());
    }
}
