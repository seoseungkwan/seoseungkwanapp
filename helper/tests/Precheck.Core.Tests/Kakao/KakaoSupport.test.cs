using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using Precheck.Core.Kakao;
using Precheck.Core.Protocol;
using Precheck.Core.Tests.Bit;
using Precheck.Core.Tests.Protocol;
using Precheck.Core.Tests.Revisit;
using Xunit;

namespace Precheck.Core.Tests.Kakao;

/// <summary>
/// 카톡알림 시험이 같이 쓰는 지어낸 값(spec kakao-alimtalk TASK-4). 열쇠·번호·이름·차트번호는 모두 지어낸 것이다.
/// 진짜 솔라피(api.solapi.com)·비트에 붙는 시험은 없다(가짜 통로 FakeSolapi·가짜 DB만).
/// </summary>
internal static class KakaoFake
{
    public const string ApiKey = "FAKEKEYFAKEKEY01";
    public const string Secret = "FAKEsecretFAKEsecretFAKEsecret01";
    public const string Sender = "0510001105";
    public const string SenderMask = "051-***-1105";
    public const string Test = "01090001234";
    public const string TestMask = "010-****-1234";
    public const string PcTag = "0123456789abcdef";
    public const string Group = "G4V20261030090000FAKEFAKEFAKEFAK";
    public const string Channel = "KA01PF26103009FAKEFAKEFAKEFAKE01";
    public const string Template = "KA01TP26103009FAKEFAKEFAKEFAKE01";

    /// <summary>솔라피가 채널에 함께 주는 채널 관리자 번호 · 발신 프로필 열쇠(답에 실리면 안 됨).</summary>
    public const string ChannelPhone = "01066667777";
    public const string SenderKey = "fakesenderkeyfakesenderkeyfake01";

    /// <summary>솔라피 문구 글(빈칸 둘).</summary>
    public const string Content = "#{이름}님, 가상의원 예약은 #{예약일시}예요.\n못 오시면 전화해 주세요.";
    public const string Id = "11111111-2222-4333-8444-555555555555";
    public const string Appt = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    public const string Text = "{환자명}님, 가상의원 예약은 내일 10:00예요.";

    public static KakaoKey Key(string pcTag = PcTag, string sender = Sender) => new KakaoKey
    {
        ApiKey = ApiKey,
        Secret = Secret,
        Sender = sender,
        Test = Test,
        PcTag = pcTag,
        TestedAt = "2026-10-29T18:00:00+09:00",
    };

    /// <summary>n번째 줄 번호(uuid).</summary>
    public static string IdOf(int n) => "11111111-2222-4333-8444-" + n.ToString("x12", CultureInfo.InvariantCulture);
}

/// <summary>가짜 솔라피(ISolapiTransport). 받은 요청을 적어 두고, 대본이 있으면 그 답을 먼저 준다.</summary>
internal sealed class FakeSolapi : ISolapiTransport
{
    /// <summary>대본에 넣으면 연결 끊김·30초 넘음(통로가 E-KAKAO-NET을 던진다).</summary>
    public static readonly SolapiHttpReply Cut = new SolapiHttpReply { Status = -1 };

    public List<SolapiHttpRequest> Calls { get; } = new List<SolapiHttpRequest>();

    public List<SolapiHttpRequest> Posts => Calls.Where(c => c.Method == "POST").ToList();

    public List<SolapiHttpRequest> Lists => Calls.Where(c => c.Url.Contains("/list?")).ToList();

    public List<SolapiHttpRequest> Balances => Calls.Where(c => c.Url.EndsWith("/balance", StringComparison.Ordinal)).ToList();

    public Queue<SolapiHttpReply> PostScript { get; } = new Queue<SolapiHttpReply>();

    public Queue<SolapiHttpReply> ListScript { get; } = new Queue<SolapiHttpReply>();

    public Queue<SolapiHttpReply> BalanceScript { get; } = new Queue<SolapiHttpReply>();

    /// <summary>채널 · 문구 읽기.</summary>
    public List<SolapiHttpRequest> TalkReads => Calls.Where(c => c.Url.Contains("/kakao/v2/")).ToList();

    public Queue<SolapiHttpReply> ChannelScript { get; } = new Queue<SolapiHttpReply>();

    public Queue<SolapiHttpReply> TemplateScript { get; } = new Queue<SolapiHttpReply>();

    /// <summary>POST를 받은 바로 그때 할 일(보낸 기록이 먼저 적혔는지 본다).</summary>
    public Action? OnPost { get; set; }

    public SolapiHttpReply Send(SolapiHttpRequest request)
    {
        Calls.Add(request);
        if (request.Method == "POST")
        {
            OnPost?.Invoke();
            return Scripted(PostScript.Count > 0 ? PostScript.Dequeue() : Accepted());
        }
        if (request.Url.Contains("/kakao/v2/channels")) return Scripted(ChannelScript.Count > 0 ? ChannelScript.Dequeue() : Channels(Channel()));
        if (request.Url.Contains("/kakao/v2/templates")) return Scripted(TemplateScript.Count > 0 ? TemplateScript.Dequeue() : Templates(Template()));
        if (request.Url.Contains("/list?")) return Scripted(ListScript.Count > 0 ? ListScript.Dequeue() : Message("4000"));
        return Scripted(BalanceScript.Count > 0 ? BalanceScript.Dequeue() : Reply(200, "{\"accountId\":\"12345678901234\",\"balance\":24000,\"point\":0}"));
    }

    public static SolapiHttpReply Reply(int status, string? body) => new SolapiHttpReply { Status = status, Body = body };

    /// <summary>받은 답(솔라피 문서 '메시지 발송' 응답 구조).</summary>
    public static SolapiHttpReply Accepted(string group = KakaoFake.Group) => Reply(200,
        "{\"groupInfo\":{\"groupId\":\"" + group + "\",\"status\":\"SENDING\",\"count\":{\"total\":1,\"registeredFailed\":0,\"registeredSuccess\":1}},\"failedMessageList\":[]}");

    /// <summary>등록 때 거절(failedMessageList). 솔라피 답에는 전체 번호와 글이 들어 있다.</summary>
    public static SolapiHttpReply Refused(string code) => Reply(200,
        "{\"groupInfo\":{\"groupId\":\"" + KakaoFake.Group + "\",\"count\":{\"total\":1,\"registeredFailed\":1,\"registeredSuccess\":0}},\"failedMessageList\":[{\"to\":\""
        + KakaoFake.Test + "\",\"from\":\"" + KakaoFake.Sender + "\",\"type\":\"SMS\",\"statusCode\":\"" + code + "\",\"statusMessage\":\"가짜 거절 " + KakaoFake.Test + "\"}]}");

    /// <summary>솔라피 문서 '메시지 목록 조회' 응답: messageList는 messageId를 열쇠로 쓰는 객체다.</summary>
    public static SolapiHttpReply Message(string? code) => Reply(200,
        "{\"startKey\":null,\"limit\":1,\"messageList\":{\"M4V20261030090000FAKEFAKEFAKEFAK\":{\"groupId\":\"" + KakaoFake.Group + "\",\"to\":\"" + KakaoFake.Test
        + "\",\"from\":\"" + KakaoFake.Sender + "\",\"status\":\"SENDING\",\"statusCode\":" + (code == null ? "null" : "\"" + code + "\"") + "}}}");

    /// <summary>솔라피 '카카오톡 채널 목록' 응답: 채널 관리자 번호 · 발신 프로필 열쇠가 함께 온다.</summary>
    public static SolapiHttpReply Channels(params Dictionary<string, object?>[] channels) => Page("channelList", null, channels);

    public static Dictionary<string, object?> Channel(params (string Cell, object? Value)[] cells) => With(new Dictionary<string, object?>
    {
        ["channelId"] = KakaoFake.Channel,
        ["accountId"] = "12345678901234",
        ["searchId"] = "@가상의원",
        ["phoneNumber"] = KakaoFake.ChannelPhone,
        ["senderKeys"] = new[] { KakaoFake.SenderKey },
        ["sharedAccountIds"] = new string[0],
        ["dateCreated"] = "2026-10-29T00:00:00.000Z",
    }, cells);

    /// <summary>솔라피 '알림톡 템플릿 목록' 응답.</summary>
    public static SolapiHttpReply Templates(params Dictionary<string, object?>[] templates) => Page("templateList", null, templates);

    public static SolapiHttpReply Page(string list, string? nextKey, params Dictionary<string, object?>[] lines) => Reply(200, JsonSerializer.Serialize(new Dictionary<string, object?>
    {
        ["limit"] = 100,
        ["startKey"] = null,
        ["nextKey"] = nextKey,
        [list] = lines,
    }));

    /// <summary>통과한 문구 하나(빈칸 둘 · 강조 없음 · 단추 없음). cells로 칸을 바꾼다.</summary>
    public static Dictionary<string, object?> Template(params (string Cell, object? Value)[] cells) => With(new Dictionary<string, object?>
    {
        ["templateId"] = KakaoFake.Template,
        ["channelId"] = KakaoFake.Channel,
        ["channelGroupId"] = null,
        ["assignType"] = "CHANNEL",
        ["accountId"] = "12345678901234",
        ["name"] = "예약 전날 안내",
        ["status"] = "APPROVED",
        ["content"] = KakaoFake.Content,
        ["messageType"] = "BA",
        ["emphasizeType"] = "NONE",
        ["emphasizeTitle"] = null,
        ["emphasizeSubtitle"] = null,
        ["isHidden"] = false,
        ["buttons"] = new object[0],
        ["comments"] = new[] { new Dictionary<string, object?> { ["isAdmin"] = true, ["memberId"] = "가짜 관리자", ["content"] = "가짜 심사 글" } },
    }, cells);

    private static Dictionary<string, object?> With(Dictionary<string, object?> line, (string Cell, object? Value)[] cells)
    {
        foreach (var (cell, value) in cells) line[cell] = value;
        return line;
    }

    public static SolapiHttpReply Error(int status, string code) => Reply(status, "{\"errorCode\":\"" + code + "\",\"errorMessage\":\"가짜 오류 " + KakaoFake.ApiKey + "\"}");

    private static SolapiHttpReply Scripted(SolapiHttpReply reply)
    {
        if (reply.Status == -1) throw new KakaoException(KakaoErrors.Net);
        return reply;
    }
}

/// <summary>가짜 열쇠 창: 정해 둔 값으로 [시험]을 눌러 되면 [저장]한다.</summary>
internal sealed class FakeKakaoWindow : IKakaoKeyWindow
{
    public Func<Func<SolapiCredentials, KakaoTestResult>, KakaoWindowResult>? Answer { get; set; }

    public List<TimeSpan> Timeouts { get; } = new List<TimeSpan>();

    public KakaoWindowResult Show(Func<SolapiCredentials, KakaoTestResult> test, TimeSpan timeout)
    {
        Timeouts.Add(timeout);
        if (Answer != null) return Answer(test);
        var form = Filled();
        form.Try(test);
        return form.CanSave ? form.Save() : KakaoWindowResult.Cancelled;
    }

    public static KakaoKeyForm Filled()
    {
        var form = new KakaoKeyForm();
        form.SetApiKey(" " + KakaoFake.ApiKey + "\r\n");
        form.SetSecret(KakaoFake.Secret);
        form.SetSender("051-000-1105");
        form.SetTest("010-9000-1234");
        return form;
    }
}

/// <summary>카톡알림 아홉 일을 가짜 비트(Rig)·가짜 저장 폴더·가짜 솔라피·가짜 창·가짜 잠금에 붙인 것. 한국 오늘은 2026-10-30.</summary>
internal sealed class KakaoRig : IDisposable
{
    private int salt;

    public KakaoRig(bool registered = true)
    {
        Bit = registered ? new Rig().Registered() : new Rig();
        Keys = new KakaoKeyStore(Bit.Folder, Bit.Protector);
        Sent = new KakaoSentStore(Bit.Folder, Bit.Protector);
        Phones = new KakaoPhoneStore(Bit.Folder, Bit.Protector);
        Live = new KakaoLiveStore(Bit.Folder, Bit.Protector);
        Delay = new FakeRevisitDelay(Clock);
        Services = new KakaoServices(Bit.Services, Keys, Sent, Phones, Live, Solapi, Window, Lock, Clock, Delay,
            newPcTag: () => KakaoFake.PcTag,
            newSalt: () => (++salt).ToString("x32", CultureInfo.InvariantCulture));
        Bit.Session.Answer(KakaoSql.PeopleSql, args =>
        {
            var wanted = args.Values.Cast<string>().Where(c => c.Length > 0).ToList();
            return People.Where(row => wanted.Contains(((string)row[0]!).Trim())).ToArray();
        });
    }

    public Rig Bit { get; }

    public KakaoKeyStore Keys { get; }

    public KakaoSentStore Sent { get; }

    public KakaoPhoneStore Phones { get; }

    public KakaoLiveStore Live { get; }

    public FakeRevisitClock Clock { get; } = new FakeRevisitClock();

    public FakeRevisitDelay Delay { get; }

    public FakeSolapi Solapi { get; } = new FakeSolapi();

    public FakeKakaoWindow Window { get; } = new FakeKakaoWindow();

    public FakeRevisitLock Lock { get; } = new FakeRevisitLock();

    public KakaoServices Services { get; }

    /// <summary>비트 사람 줄 [차트번호(char 14 오른쪽 맞춤), 이름, 휴대폰, 집 전화].</summary>
    public List<object?[]> People { get; } = new List<object?[]>();

    /// <summary>지금까지 나온 모든 답·예외 글.</summary>
    public StringBuilder Everything { get; } = new StringBuilder();

    public bool BitTouched => Bit.Locator.Calls > 0 || Bit.Connector.Opened.Count > 0;

    public KakaoRig Linked()
    {
        Keys.Save(KakaoFake.Key());
        return this;
    }

    /// <summary>보내는 번호가 빈 열쇠(카톡만 보냄).</summary>
    public KakaoRig TalkOnly()
    {
        Keys.Save(KakaoFake.Key(sender: ""));
        return this;
    }

    public KakaoRig Person(string chart, string? name, string? mobile, string? home = null)
    {
        People.Add(new object?[] { chart.PadLeft(14), name, mobile, home });
        return this;
    }

    /// <summary>ask 하나를 돌려 답 JSON을 준다.</summary>
    public JsonElement Run(string ask)
    {
        try
        {
            var text = KakaoCommands.Run(Services, Json.Parse(ask));
            Everything.Append(text).Append('\n');
            return Json.Parse(text);
        }
        catch (HelperException e)
        {
            Everything.Append(e).Append('\n');
            throw;
        }
    }

    public string Fails(string ask) => Assert.ThrowsAny<HelperException>(() => Run(ask)).Code;

    public JsonElement Send(string id = KakaoFake.Id, string text = KakaoFake.Text, string who = ",\"name\":\"김하늘\"") =>
        Run("{\"do\":\"send\",\"id\":\"" + id + "\",\"text\":" + JsonSerializer.Serialize(text) + who + "}");

    public const string TalkVars = "[[\"이름\",\"{환자명}\"],[\"예약일시\",\"12월 14일(월) 오전 10:30\"]]";

    public static string TalkAsk(string id = KakaoFake.Id, string vars = TalkVars, string who = ",\"name\":\"김하늘\"") =>
        "{\"do\":\"talk\",\"id\":\"" + id + "\",\"channel\":\"" + KakaoFake.Channel + "\",\"template\":\"" + KakaoFake.Template + "\",\"vars\":" + vars + who + "}";

    public JsonElement Talk(string id = KakaoFake.Id, string vars = TalkVars, string who = ",\"name\":\"김하늘\"") => Run(TalkAsk(id, vars, who));

    /// <summary>환자에게 보내기 ask(이름 · 번호 칸 없음).</summary>
    public static string PatientAsk(string id = KakaoFake.Id, string chart = "2204", string more = "") =>
        TalkAsk(id, TalkVars, ",\"chart\":\"" + chart + "\"" + more).Replace("\"do\":\"talk\"", "\"do\":\"patient\"");

    /// <summary>마지막 POST 몸통의 messages[0].</summary>
    public JsonElement Posted => Json.Parse(Solapi.Posts.Last().Body!).GetProperty("messages")[0];

    /// <summary>저장 파일을 풀어 JSON으로(가짜 암호화).</summary>
    public JsonElement FileOf(string path)
    {
        var data = File.ReadAllBytes(path);
        Assert.Equal("PRECHECK-STORE-1\n", Encoding.ASCII.GetString(data, 0, 17));
        return Json.Parse(Bit.Protector.Unprotect(data.Skip(17).ToArray()));
    }

    /// <summary>날을 민다(시계·비트 오늘 모두).</summary>
    public void NextDay(int days = 1)
    {
        Bit.Today = Bit.Today.AddDays(days);
        Clock.Advance(TimeSpan.FromDays(days));
    }

    public void Dispose() => Bit.Dispose();
}
