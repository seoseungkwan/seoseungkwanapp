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

    /// <summary>솔라피를 부르지 않았고 보낸 줄 파일도 없다.</summary>
    private static void Nothing(KakaoRig rig)
    {
        Assert.Empty(rig.Solapi.Calls);
        Assert.False(File.Exists(rig.Live.FilePath));
        Assert.False(File.Exists(rig.Sent.FilePath));
    }
}
