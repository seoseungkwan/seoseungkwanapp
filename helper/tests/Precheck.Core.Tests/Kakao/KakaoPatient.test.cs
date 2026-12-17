using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Precheck.Core.Kakao;
using Precheck.Core.Protocol;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Kakao;

/// <summary>
/// 환자에게 알림톡 한 통(patient)(spec kakao-fu-send REQ-15003, design.md 3절). 가짜 솔라피 · 가짜 비트만, 이름 · 번호는 모두 지어낸 것이다.
/// </summary>
public class KakaoPatientTests
{
    private const string Name = "박가상";
    private const string Phone = "01077778888";

    private static KakaoRig Ready(string? name = Name, string? mobile = "010-7777-8888", string? home = "051-777-8888") =>
        new KakaoRig().Linked().Person("2204", name, mobile, home);

    private static string Ask(string id = KakaoFake.Id, string chart = "2204", string more = "") => KakaoRig.PatientAsk(id, chart, more);

    [Fact]
    public void DirectUsesLiveGuards()
    {
        using var rig = new KakaoRig().Linked();
        var ask = Ask().Replace("\"patient\"", "\"direct\"").Replace("\"chart\":\"2204\"", "\"name\":\"" + Name + "\",\"phone\":\"" + Phone + "\"");
        At(rig, 21, 5);
        Assert.Equal(KakaoErrors.Night, rig.Run(ask).GetProperty("code").GetString());
        At(rig, 10, 0);
        Assert.True(rig.Run(ask).GetProperty("sent").GetBoolean());
        Assert.Equal(Phone, rig.Posted.GetProperty("to").GetString());
        Assert.Equal(KakaoErrors.Again, rig.Run(ask).GetProperty("code").GetString());
        Assert.Single(rig.Solapi.Posts);
    }

    private static void Same(JsonElement reply, bool sent, bool arrived, string? type, string? code)
    {
        Assert.Equal(new[] { "v", "kind", "do", "sent", "arrived", "type", "code" }, Json.Keys(reply));
        Assert.Equal("patient", reply.GetProperty("do").GetString());
        Assert.Equal((sent, arrived, type, code),
            (reply.GetProperty("sent").GetBoolean(), reply.GetProperty("arrived").GetBoolean(), reply.GetProperty("type").GetString(), reply.GetProperty("code").GetString()));
    }

    private static void At(KakaoRig rig, int hour, int minute, int second = 0) =>
        rig.Clock.Now = new DateTimeOffset(2026, 10, 30, hour, minute, second, TimeSpan.FromHours(9));

    // ── AC-15003.1 ─────────────────────────────────────────────

    [Fact(DisplayName = "AC-15003.1 patient: 비트에서 읽은 그 차트의 휴대폰으로 알림톡 한 통만, {환자명}은 가리지 않은 이름, 문자로 대신 보내기 끔")]
    public void SendsToBitPhone()
    {
        using var rig = Ready().Person("2205", "남다른", "01011112222");
        Same(rig.Run(Ask()), true, true, "ATA", null);
        Assert.Equal("{\"messages\":[{\"to\":\"" + Phone + "\",\"type\":\"ATA\",\"kakaoOptions\":{\"pfId\":\"" + KakaoFake.Channel + "\",\"templateId\":\"" + KakaoFake.Template
            + "\",\"variables\":{\"#{이름}\":\"" + Name + "\",\"#{예약일시}\":\"12월 14일(월) 오전 10:30\"},\"disableSms\":true}}],\"allowDuplicates\":false,\"strict\":true}", rig.Solapi.Posts.Single().Body);
        Assert.Equal(new[] { "GET", "POST", "GET" }, rig.Solapi.Calls.Select(c => c.Method));
    }

    [Fact(DisplayName = "AC-15003.1 휴대폰 칸이 비었거나 휴대폰 꼴이 아니면 집 전화 칸의 휴대폰 꼴을 쓴다, 보내는 번호 없는 열쇠로도 간다")]
    public void FallsBackToHome()
    {
        foreach (var mobile in new[] { null, "", "051-777-8888" })
        {
            using var rig = new KakaoRig().TalkOnly().Person("2204", Name, mobile, "010 7777 8888");
            Same(rig.Run(Ask()), true, true, "ATA", null);
            Assert.Equal(Phone, rig.Posted.GetProperty("to").GetString());
        }
    }

    [Theory(DisplayName = "AC-15003.1 patient에 이름 · 번호 · 글 칸이 오면 모르는 칸이라 거절하고 비트 · 솔라피를 부르지 않는다")]
    [InlineData("name", "\"박가상\"")]
    [InlineData("to", "\"01011112222\"")]
    [InlineData("phone", "\"01011112222\"")]
    [InlineData("test", "\"01011112222\"")]
    [InlineData("from", "\"0510001105\"")]
    [InlineData("text", "\"가\"")]
    [InlineData("scheduled", "\"2026-11-01T00:00:00Z\"")]
    public void RefusesNameAndPhone(string field, string value)
    {
        using var rig = Ready();
        Assert.Equal(ErrorCodes.BadMessage, rig.Fails(Ask(more: ",\"" + field + "\":" + value)));
        Nothing(rig);
        Assert.False(rig.BitTouched);
    }

    [Fact(DisplayName = "AC-15003.1 patient는 id · chart · channel · template · vars가 모두 있고 꼴이 맞아야 한다")]
    public void NeedsEveryCell()
    {
        using var rig = Ready();
        foreach (var (from, to) in new[]
        {
            (",\"chart\":\"2204\"", ""), (",\"chart\":\"2204\"", ",\"chart\":null"), ("\"2204\"", "\"22a\""), ("\"2204\"", "\"12345678901\""),
            ("\"id\":\"" + KakaoFake.Id + "\",", ""), (KakaoFake.Id, "1"), (KakaoFake.Channel, ""), (KakaoFake.Template, "a&b"), (KakaoRig.TalkVars, "null"),
        })
        {
            Assert.NotEqual(Ask(), Ask().Replace(from, to));
            Assert.Equal(ErrorCodes.BadMessage, rig.Fails(Ask().Replace(from, to)));
        }
        Nothing(rig);
    }

    [Fact(DisplayName = "AC-15003.1 답 · 예외 · 저장 파일에 이름 · 번호 · 차트번호가 없다(되는 길 · 거절 · 끊김 · 저장 실패)")]
    public void NothingLeaks()
    {
        using var rig = Ready();
        rig.Run(Ask());
        rig.Run(Ask());
        foreach (var reply in new[] { FakeSolapi.Refused("3104"), FakeSolapi.Error(500, Phone), FakeSolapi.Cut })
        {
            rig.Solapi.PostScript.Enqueue(reply);
            rig.Run(Ask(KakaoFake.IdOf(10 + rig.Solapi.Posts.Count)));
        }
        var file = rig.FileOf(rig.Live.FilePath).GetRawText();
        Assert.Equal("{\"v\":1,\"sent\":[[\"" + KakaoFake.Id + "\",\"20261030\"],[\"" + KakaoFake.IdOf(11) + "\",\"20261030\"],[\"" + KakaoFake.IdOf(12) + "\",\"20261030\"],[\""
            + KakaoFake.IdOf(13) + "\",\"20261030\"]]}", file);
        Assert.DoesNotContain(KakaoFake.Id, Encoding.UTF8.GetString(File.ReadAllBytes(rig.Live.FilePath)));
        File.Delete(rig.Live.FilePath);
        File.Delete(rig.Live.FilePath + ".bak");
        Directory.CreateDirectory(rig.Live.FilePath);
        var posts = rig.Solapi.Posts.Count;
        Assert.Equal("E-STORE-FAILED", rig.Fails(Ask(KakaoFake.IdOf(1))));
        Assert.Equal(posts, rig.Solapi.Posts.Count);
        var everything = rig.Everything.ToString();
        foreach (var hidden in new[] { Name, "박○상", Phone, "8888", "2204", KakaoFake.Test, KakaoFake.ApiKey, KakaoFake.Secret }) Assert.DoesNotContain(hidden, everything);
    }

    [Fact(DisplayName = "AC-15003.1 시험 길(send · talk)은 차트번호가 와도 저장된 시험 번호로만, 가린 이름으로 간다 — 환자 번호는 patient에서만")]
    public void TestLanesStayOnTestNumber()
    {
        using var rig = Ready();
        rig.Send(KakaoFake.IdOf(1), who: ",\"chart\":\"2204\"");
        rig.Talk(KakaoFake.IdOf(2), who: ",\"chart\":\"2204\"");
        Assert.Equal(2, rig.Solapi.Posts.Count);
        Assert.All(rig.Solapi.Posts, post =>
        {
            Assert.Equal(KakaoFake.Test, Json.Parse(post.Body!).GetProperty("messages")[0].GetProperty("to").GetString());
            Assert.DoesNotContain(Phone, post.Body);
            Assert.DoesNotContain(Name, post.Body);
        });
        rig.Run(Ask(KakaoFake.IdOf(3)));
        Assert.Equal(Phone, rig.Posted.GetProperty("to").GetString());
    }

    [Fact(DisplayName = "AC-15003.1 소스: 시험 길은 key.Test만 넘기고, 비트에서 읽은 번호를 넘기는 자리는 KakaoLive 한 곳이다")]
    public void SourceKeepsLanesApart()
    {
        var sources = Directory.GetFiles(Repo.PathOf("helper", "src"), "*.cs", SearchOption.AllDirectories)
            .Where(f => !Regex.IsMatch(f, @"[\\/](bin|obj)[\\/]")).ToDictionary(f => Path.GetFileName(f) + "|" + f, f => File.ReadAllText(f, Encoding.UTF8));
        string[] Calls(string pattern) => sources.SelectMany(s => Regex.Matches(s.Value, pattern).Cast<Match>().Select(m => s.Key.Split('|')[0] + ":" + m.Value)).OrderBy(x => x, StringComparer.Ordinal).ToArray();
        Assert.Equal(new[] { "KakaoLive.cs:.SendTalk(key, phone,", "KakaoSend.cs:.SendTalk(key, key.Test," }, Calls(@"\.SendTalk\([^,]*,[^,]*,"));
        Assert.Equal(new[] { "SolapiApi.cs:return Post(key, key.Test,", "SolapiApi.cs:return Post(key, to," }, Calls(@"return Post\([^,]*,[^,]*,"));
        Assert.Equal(new[] { "KakaoCommands.cs:KakaoLive.Run(" }, Calls(@"KakaoLive\.Run\("));
        Assert.DoesNotContain("MobileOf(", sources.Single(s => s.Key.StartsWith("KakaoSend.cs|", StringComparison.Ordinal)).Value);
    }

    // ── AC-15003.2 ─────────────────────────────────────────────

    [Theory(DisplayName = "AC-15003.2 비트에 그 차트 · 이름 · 휴대폰이 없으면 솔라피를 부르지 않고 E-KAKAO-PHONE(줄 번호도 안 적음)")]
    [InlineData("9999", "박가상", "01077778888", null)]
    [InlineData("2204", null, "01077778888", null)]
    [InlineData("2204", "  ", "01077778888", null)]
    [InlineData("2204", "박가상", null, null)]
    [InlineData("2204", "박가상", "", "051-777-8888")]
    [InlineData("2204", "박가상", "010-7777", null)]
    [InlineData("2204", "박가상", "010-7777-8888 010-1111-2222", null)]
    public void NoPhone(string chart, string? name, string? mobile, string? home)
    {
        using var rig = Ready(name, mobile, home);
        Same(rig.Run(Ask(chart: chart)), false, false, null, "E-KAKAO-PHONE");
        Nothing(rig);
    }

    [Fact(DisplayName = "AC-15003.2 비트가 안 열리면(등록 안 됨) 그 번호이고 솔라피를 부르지 않는다, 열쇠가 없으면 비트도 안 읽고 E-KAKAO-NOKEY")]
    public void BitClosed()
    {
        using (var rig = new KakaoRig(registered: false).Linked())
        {
            Assert.Equal("E-BIT-NOT-REGISTERED", rig.Fails(Ask()));
            Nothing(rig);
        }
        using (var rig = new KakaoRig())
        {
            Same(rig.Run(Ask()), false, false, null, "E-KAKAO-NOKEY");
            Assert.False(rig.BitTouched);
            Nothing(rig);
        }
    }

    // ── AC-15003.3 ─────────────────────────────────────────────

    [Theory(DisplayName = "AC-15003.3 한국 시각 21:00~08:00에는 비트 · 솔라피를 부르지 않고 E-KAKAO-NIGHT")]
    [InlineData(20, 59, false)]
    [InlineData(21, 0, true)]
    [InlineData(23, 59, true)]
    [InlineData(0, 0, true)]
    [InlineData(7, 59, true)]
    [InlineData(8, 0, false)]
    public void Night(int hour, int minute, bool blocked)
    {
        foreach (var offset in new[] { 9, 0, -8 })
        {
            using var rig = Ready();
            At(rig, hour, minute);
            // PC 시간대가 달라도 한국 시각으로 본다
            rig.Clock.Now = rig.Clock.Now.ToOffset(TimeSpan.FromHours(offset));
            var reply = rig.Run(Ask());
            if (!blocked)
            {
                Same(reply, true, true, "ATA", null);
                continue;
            }
            Same(reply, false, false, null, "E-KAKAO-NIGHT");
            Assert.False(rig.BitTouched);
            Nothing(rig);
        }
    }

    [Fact(DisplayName = "AC-15003.3 비트를 읽는 사이 밤 9시가 되면 보내지 않는다, 시험 카톡은 밤에도 그대로 간다")]
    public void NightFallsWhileReading()
    {
        using var rig = Ready();
        At(rig, 20, 59, 59);
        rig.Bit.Session.Answer(KakaoSql.PeopleSql, _ =>
        {
            rig.Clock.Advance(TimeSpan.FromSeconds(2));
            return rig.People.ToArray();
        });
        Same(rig.Run(Ask()), false, false, null, "E-KAKAO-NIGHT");
        Nothing(rig);
        Assert.Equal(KakaoFake.Test, Sent(rig, () => rig.Talk()));
    }

    private static string Sent(KakaoRig rig, Func<JsonElement> send)
    {
        Assert.True(send().GetProperty("sent").GetBoolean());
        return rig.Posted.GetProperty("to").GetString()!;
    }

    [Fact(DisplayName = "AC-15003.3 줄 번호는 POST 전에 kakao-live.dat에 적고, 끊기거나 거절돼도 다시 보내지 않으며 같은 줄은 E-KAKAO-AGAIN이다")]
    public void RecordsBeforePostOnce()
    {
        using var rig = Ready();
        var recorded = false;
        rig.Solapi.OnPost = () => recorded = rig.FileOf(rig.Live.FilePath).GetRawText().Contains(KakaoFake.Id);
        rig.Solapi.PostScript.Enqueue(FakeSolapi.Cut);
        Same(rig.Run(Ask()), false, false, "ATA", "E-KAKAO-NET");
        Assert.True(recorded);
        Assert.Equal("kakao-live.dat", Path.GetFileName(rig.Live.FilePath));
        var calls = rig.Solapi.Calls.Count;
        var read = rig.Bit.Session.Sqls.Count();
        Same(rig.Run(Ask(KakaoFake.Id.ToUpperInvariant())), false, false, null, "E-KAKAO-AGAIN");
        Assert.Equal((calls, read), (rig.Solapi.Calls.Count, rig.Bit.Session.Sqls.Count()));
        Assert.Single(rig.Solapi.Posts);
    }

    [Fact(DisplayName = "AC-15003.3 다른 도우미가 잠금을 쥐고 있으면 보내지 않는다(E-KAKAO-FAILED)")]
    public void LockHeld()
    {
        using var rig = Ready();
        rig.Lock.Free = false;
        Same(rig.Run(Ask()), false, false, null, "E-KAKAO-FAILED");
        Nothing(rig);
    }

    [Fact(DisplayName = "AC-15003.3 하루 1000통이면 E-KAKAO-LIMIT, 다음 날 다시 된다. 시험 카톡의 10건과 따로 센다")]
    public void ThousandADay()
    {
        using var rig = Ready();
        rig.Live.Save(Enumerable.Range(1, 999).Select(n => new KakaoSentLine(KakaoFake.IdOf(n), "20261030")), new DateTime(2026, 10, 30));
        Same(rig.Run(Ask(KakaoFake.IdOf(1000))), true, true, "ATA", null);
        var calls = rig.Solapi.Calls.Count;
        Same(rig.Run(Ask(KakaoFake.IdOf(1001))), false, false, null, "E-KAKAO-LIMIT");
        Assert.Equal(calls, rig.Solapi.Calls.Count);

        Assert.Equal(0, rig.Run("{\"do\":\"status\"}").GetProperty("sentToday").GetInt32());
        for (var n = 1; n <= 10; n++) rig.Talk(KakaoFake.IdOf(2000 + n));
        Assert.Equal("E-KAKAO-LIMIT", rig.Talk(KakaoFake.IdOf(2011)).GetProperty("code").GetString());
        rig.NextDay();
        Same(rig.Run(Ask(KakaoFake.IdOf(1001))), true, true, "ATA", null);
    }

    [Fact(DisplayName = "AC-15003.3 kakao-live.dat는 7일치만 남고, 하루 1000통씩 꽉 차도 512KB 안에 든다")]
    public void KeepsSevenDays()
    {
        using var rig = Ready();
        var today = new DateTime(2026, 10, 30);
        rig.Live.Save(Enumerable.Range(0, 9).SelectMany(d => Enumerable.Range(0, 1000)
            .Select(n => new KakaoSentLine(KakaoFake.IdOf(d * 1000 + n), today.AddDays(-d).ToString("yyyyMMdd")))), today);
        var kept = rig.Live.Load();
        Assert.Equal(8000, kept.Count);
        Assert.Equal("20261023", kept.Min(line => line.Day));
        Assert.Equal(512 * 1024, KakaoLiveStore.MaxBytes);
        Assert.Equal("Kakao.live.v1", Encoding.UTF8.GetString(KakaoLiveStore.EntropyBytes));
    }

    // ── AC-15003.4 ─────────────────────────────────────────────

    [Theory(DisplayName = "AC-15003.4 솔라피 3104 · 3107은 E-KAKAO-NOTALK, 3010은 E-KAKAO-PHONE, 3108은 E-KAKAO-NIGHT(등록 때 · 도착 볼 때 · HTTP 거절 같음)")]
    [InlineData("3104", "E-KAKAO-NOTALK")]
    [InlineData("3107", "E-KAKAO-NOTALK")]
    [InlineData("3010", "E-KAKAO-PHONE")]
    [InlineData("3108", "E-KAKAO-NIGHT")]
    [InlineData("3105", "E-KAKAO-TALK")]
    public void StatusCodes(string solapi, string code)
    {
        using var rig = Ready();
        rig.Solapi.PostScript.Enqueue(FakeSolapi.Refused(solapi));
        Same(rig.Run(Ask(KakaoFake.IdOf(1))), false, false, "ATA", code);
        rig.Solapi.ListScript.Enqueue(FakeSolapi.Message(solapi));
        Same(rig.Run(Ask(KakaoFake.IdOf(2))), false, false, "ATA", code);
        rig.Solapi.PostScript.Enqueue(FakeSolapi.Error(400, solapi));
        Same(rig.Run(Ask(KakaoFake.IdOf(3))), false, false, "ATA", code);
    }

    // ── AC-15003.6 ─────────────────────────────────────────────

    /// <summary>POST를 보낸 뒤 갔는지 알 수 없는 답(글 = 까닭). 시험 길의 번호는 전과 같다.</summary>
    public static IEnumerable<object?[]> Unclear()
    {
        yield return new object?[] { "5xx", 500, "{\"errorCode\":\"InternalError\"}" };
        yield return new object?[] { "5xx인데 거절 번호가 적힘", 503, "{\"errorCode\":\"1030\"}" };
        yield return new object?[] { "넘겨주기", 302, "" };
        yield return new object?[] { "빈 2xx", 200, "" };
        yield return new object?[] { "못 읽는 2xx", 200, "<html>" };
        yield return new object?[] { "묶음 번호 없음", 200, "{\"groupInfo\":{},\"failedMessageList\":[]}" };
        yield return new object?[] { "묶음 칸 없음", 200, "{\"failedMessageList\":[]}" };
        yield return new object?[] { "묶음 번호 꼴이 다름", 200, "{\"groupInfo\":{\"groupId\":\"../x\"}}" };
        yield return new object?[] { "거절 줄에 문서에 없는 번호", 200, FakeSolapi.Refused("9999").Body };
        yield return new object?[] { "거절 줄에 번호 없음", 200, "{\"failedMessageList\":[{}]}" };
    }

    [Theory(DisplayName = "AC-15003.6 POST한 뒤 5xx · 못 읽는 2xx · 묶음 번호 없음 · 문서에 없는 번호는 E-KAKAO-NET(보냈는지 모름)이고 다시 보내지 않는다, 시험 카톡은 전처럼 E-KAKAO-FAILED")]
    [MemberData(nameof(Unclear))]
    public void UnclearAfterPost(string why, int status, string? body)
    {
        Assert.NotEmpty(why);
        using var rig = Ready();
        rig.Solapi.PostScript.Enqueue(FakeSolapi.Reply(status, body));
        Same(rig.Run(Ask()), false, false, "ATA", "E-KAKAO-NET");
        Assert.Single(rig.Solapi.Posts);
        Same(rig.Run(Ask()), false, false, null, "E-KAKAO-AGAIN");
        Assert.Single(rig.Solapi.Posts);

        rig.Solapi.PostScript.Enqueue(FakeSolapi.Reply(status, body));
        Assert.Equal("E-KAKAO-FAILED", rig.Talk().GetProperty("code").GetString());
    }

    [Theory(DisplayName = "AC-15003.6 도착을 볼 때 문서에 없는 번호 · 솔라피도 모른다는 번호(3014 · 3048)는 E-KAKAO-NET, 시험 카톡은 전처럼 E-KAKAO-FAILED")]
    [InlineData("9999")]
    [InlineData("5000")]
    [InlineData("가")]
    [InlineData("")]
    [InlineData("3014")]
    [InlineData("3048")]
    public void UnknownStatusAfterPost(string solapi)
    {
        using var rig = Ready();
        rig.Solapi.ListScript.Enqueue(FakeSolapi.Message(solapi));
        Same(rig.Run(Ask()), false, false, "ATA", "E-KAKAO-NET");
        rig.Solapi.ListScript.Enqueue(FakeSolapi.Message(solapi));
        Assert.Equal("E-KAKAO-FAILED", rig.Talk().GetProperty("code").GetString());
    }

    [Theory(DisplayName = "AC-15003.6 문서에 있는 거절 번호는 등록 때 · 도착 볼 때 모두 실패 그대로다")]
    [InlineData("1011", "E-KAKAO-FAILED")]
    [InlineData("1030", "E-KAKAO-MONEY")]
    [InlineData("1042", "E-KAKAO-TALK")]
    [InlineData("1061", "E-KAKAO-FAILED")]
    [InlineData("2230", "E-KAKAO-MONEY")]
    [InlineData("3031", "E-KAKAO-FAILED")]
    [InlineData("3104", "E-KAKAO-NOTALK")]
    public void KnownRefusals(string solapi, string code)
    {
        using var rig = Ready();
        rig.Solapi.PostScript.Enqueue(FakeSolapi.Refused(solapi));
        Same(rig.Run(Ask(KakaoFake.IdOf(1))), false, false, "ATA", code);
        rig.Solapi.ListScript.Enqueue(FakeSolapi.Message(solapi));
        Same(rig.Run(Ask(KakaoFake.IdOf(2))), false, false, "ATA", code);
    }

    [Theory(DisplayName = "AC-15003.6 4xx는 모르는 글이어도 실패다")]
    [InlineData(400, "ValidationError", "E-KAKAO-FAILED")]
    [InlineData(400, "9999", "E-KAKAO-FAILED")]
    [InlineData(403, "InvalidAPIKey", "E-KAKAO-KEY")]
    [InlineData(429, "TooManyRequests", "E-KAKAO-FAILED")]
    public void RefusedByHttp(int status, string error, string code)
    {
        using var rig = Ready();
        rig.Solapi.PostScript.Enqueue(FakeSolapi.Error(status, error));
        Same(rig.Run(Ask()), false, false, "ATA", code);
    }

    [Fact(DisplayName = "AC-15003.6 POST 전 문구 읽기가 끊기거나 5xx면 안 나간 것이라 E-KAKAO-FAILED, POST가 끊기면 E-KAKAO-NET이다. 시험 카톡은 둘 다 전 그대로")]
    public void CutBeforeAndAfterPost()
    {
        using var rig = Ready();
        foreach (var (reply, test) in new[] { (FakeSolapi.Cut, "E-KAKAO-NET"), (FakeSolapi.Error(500, "InternalError"), "E-KAKAO-FAILED"), (FakeSolapi.Reply(200, "<html>"), "E-KAKAO-FAILED") })
        {
            rig.Solapi.TemplateScript.Enqueue(reply);
            Same(rig.Run(Ask(KakaoFake.IdOf(rig.Solapi.Calls.Count + 1))), false, false, "ATA", "E-KAKAO-FAILED");
            rig.Solapi.TemplateScript.Enqueue(reply);
            Assert.Equal(test, rig.Talk(KakaoFake.IdOf(rig.Solapi.Calls.Count + 1)).GetProperty("code").GetString());
        }
        Assert.Empty(rig.Solapi.Posts);

        rig.Solapi.PostScript.Enqueue(FakeSolapi.Cut);
        Same(rig.Run(Ask(KakaoFake.IdOf(90))), false, false, "ATA", "E-KAKAO-NET");
        rig.Solapi.PostScript.Enqueue(FakeSolapi.Cut);
        Assert.Equal("E-KAKAO-NET", rig.Talk(KakaoFake.IdOf(91)).GetProperty("code").GetString());
    }

    // ── AC-15003.7 ─────────────────────────────────────────────

    [Theory(DisplayName = "AC-15003.7 같은 차트번호가 여러 줄이고 이름이나 휴대폰이 서로 다르면 솔라피를 부르지 않고 E-KAKAO-PHONE이다")]
    [InlineData("남다른", "010-7777-8888")]
    [InlineData("박가상", "010-1111-2222")]
    [InlineData("박가상", null)]
    [InlineData(null, "010-7777-8888")]
    public void SameChartDifferentPeople(string? name, string? mobile)
    {
        foreach (var otherFirst in new[] { false, true })
        {
            using var rig = new KakaoRig().Linked();
            if (otherFirst) rig.Person("2204", name, mobile);
            rig.Person("2204", Name, "010-7777-8888");
            if (!otherFirst) rig.Person("2204", name, mobile);
            rig.Person("2204", Name, "010-7777-8888");
            Same(rig.Run(Ask()), false, false, null, "E-KAKAO-PHONE");
            Nothing(rig);
        }
    }

    [Fact(DisplayName = "AC-15003.7 줄이 여럿이어도 이름과 휴대폰이 같으면 보낸다, 시험 길 · 번호 보기는 전처럼 첫 줄을 쓴다")]
    public void SameChartSamePerson()
    {
        using (var rig = Ready().Person("2204", Name + " ", "01077778888"))
        {
            Same(rig.Run(Ask()), true, true, "ATA", null);
            Assert.Equal(Phone, rig.Posted.GetProperty("to").GetString());
        }
        using (var rig = Ready().Person("2204", "남다른", "010-1111-2222"))
        {
            var people = rig.Run("{\"do\":\"people\",\"charts\":[\"2204\"],\"appts\":[]}").GetProperty("people");
            Assert.Equal("[[\"2204\",\"" + Name + "\",\"010-****-8888\",\"m\"]]", people.GetRawText());
            rig.Talk(who: ",\"chart\":\"2204\"");
            Assert.Contains("박○상", rig.Solapi.Posts.Single().Body);
        }
    }

    /// <summary>솔라피를 부르지 않았고 보낸 줄 파일도 없다.</summary>
    private static void Nothing(KakaoRig rig)
    {
        Assert.Empty(rig.Solapi.Calls);
        Assert.False(File.Exists(rig.Live.FilePath));
        Assert.False(File.Exists(rig.Sent.FilePath));
    }
}
