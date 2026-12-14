using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using Precheck.Core.Kakao;
using Precheck.Core.Protocol;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Kakao;

/// <summary>
/// 울타리(spec kakao-alimtalk AC-11313.1 열쇠·번호가 답·예외에 없음 · AC-11320.4 예약발송 없음, 환자 번호로 보내는 길은 patient 하나뿐 — kakao-fu-send REQ-15003). 가짜 값만 쓴다.
/// </summary>
public class KakaoPrivacyTests
{
    private static readonly string[] Secrets = { KakaoFake.ApiKey, KakaoFake.Secret, KakaoFake.Sender, KakaoFake.Test, "01077778888", "0517778888", "01055556666", KakaoFake.ChannelPhone, KakaoFake.SenderKey };

    [Fact(DisplayName = "AC-11313.1 AC-11325.1 여덟 일의 모든 답·예외 글에 열쇠·비밀 열쇠·전체 전화번호·솔라피 답 글이 없다(되는 길·거절·끊김·저장 실패)")]
    public void NothingLeaks()
    {
        using var rig = new KakaoRig().Person("2204", "박가상", "01077778888", "0517778888");
        rig.Run("{\"do\":\"link\"}");
        rig.Run("{\"do\":\"status\"}");
        rig.Run("{\"do\":\"ping\"}");
        rig.Run("{\"do\":\"keep\",\"appt\":\"" + KakaoFake.Appt + "\",\"phone\":\"01055556666\"}");
        rig.Run("{\"do\":\"people\",\"charts\":[\"2204\"],\"appts\":[\"" + KakaoFake.Appt + "\"]}");
        rig.Send(KakaoFake.IdOf(1));
        rig.Send(KakaoFake.IdOf(1));
        foreach (var reply in new[] { FakeSolapi.Refused("1062"), FakeSolapi.Error(403, "InvalidAPIKey"), FakeSolapi.Error(500, KakaoFake.Secret), FakeSolapi.Cut })
        {
            rig.Solapi.PostScript.Enqueue(reply);
            rig.Send(KakaoFake.IdOf(10 + rig.Solapi.Posts.Count), who: ",\"chart\":\"2204\"");
        }
        rig.Solapi.BalanceScript.Enqueue(FakeSolapi.Error(403, "SignatureDoesNotMatch"));
        rig.Run("{\"do\":\"ping\"}");
        rig.Run("{\"do\":\"talks\"}");
        rig.Solapi.ChannelScript.Enqueue(FakeSolapi.Error(403, "Forbidden"));
        rig.Run("{\"do\":\"talks\"}");
        rig.Talk(KakaoFake.IdOf(2), who: ",\"chart\":\"2204\"");
        rig.Solapi.PostScript.Enqueue(FakeSolapi.Refused("3105"));
        rig.Talk(KakaoFake.IdOf(3));
        rig.Fails(KakaoRig.TalkAsk(who: ",\"to\":\"01077778888\""));
        rig.Fails("{\"do\":\"send\",\"id\":\"" + KakaoFake.Id + "\",\"text\":\"가\",\"to\":\"01077778888\"}");
        rig.Fails("{\"do\":\"keep\",\"appt\":\"x\",\"phone\":\"01055556666\"}");
        File.Delete(rig.Sent.FilePath);
        Directory.CreateDirectory(rig.Sent.FilePath);
        rig.Fails("{\"do\":\"send\",\"id\":\"" + KakaoFake.Id + "\",\"text\":\"가\"}");

        var everything = rig.Everything.ToString();
        Assert.Contains("E-STORE-FAILED", everything);
        Assert.Contains("E-KAKAO-SENDER", everything);
        Assert.Contains("E-KAKAO-TALK", everything);
        foreach (var secret in Secrets) Assert.DoesNotContain(secret, everything);
        Assert.DoesNotContain("가짜", everything);
        // 이 PC 표시(무작위 16진)는 숫자가 이어질 수 있어 빼고 본다
        Assert.DoesNotMatch("01[0-9]{8,9}", Regex.Replace(everything.Replace(KakaoFake.PcTag, ""), "[-\\s]", ""));
    }

    [Fact(DisplayName = "AC-11313.1 예외 글에는 번호만 있다")]
    public void ExceptionHoldsCodeOnly()
    {
        var e = new KakaoException(KakaoErrors.Key);
        Assert.IsAssignableFrom<HelperException>(e);
        Assert.Equal("E-KAKAO-KEY", e.Message);
        Assert.Equal(new[] { "E-KAKAO-NOKEY", "E-KAKAO-KEY", "E-KAKAO-MONEY", "E-KAKAO-SENDER", "E-KAKAO-NET", "E-KAKAO-FAILED", "E-KAKAO-LIMIT", "E-KAKAO-AGAIN" },
            new[] { KakaoErrors.NoKey, KakaoErrors.Key, KakaoErrors.Money, KakaoErrors.Sender, KakaoErrors.Net, KakaoErrors.Failed, KakaoErrors.Limit, KakaoErrors.Again });
    }

    [Fact(DisplayName = "AC-11325.5 AC-15003.4 새 번호는 E-KAKAO-TALK · TEMPLATE와 환자에게 보내기의 NIGHT · NOTALK · PHONE이고 있던 여덟은 그대로다")]
    public void NewCodes()
    {
        var codes = typeof(KakaoErrors).GetFields().Select(f => (string)f.GetValue(null)!).OrderBy(x => x, StringComparer.Ordinal).ToArray();
        Assert.Equal(new[] { "E-KAKAO-AGAIN", "E-KAKAO-FAILED", "E-KAKAO-KEY", "E-KAKAO-LIMIT", "E-KAKAO-MONEY", "E-KAKAO-NET", "E-KAKAO-NIGHT", "E-KAKAO-NOKEY", "E-KAKAO-NOTALK", "E-KAKAO-PHONE", "E-KAKAO-SENDER", "E-KAKAO-TALK", "E-KAKAO-TEMPLATE" }, codes);
    }

    [Fact(DisplayName = "AC-11320.4 저장 파일 셋: 열쇠·신환 번호·보낸 줄은 암호화해 쓰고 환자 이름·차트번호·문구는 어디에도 쓰지 않는다")]
    public void FilesHoldNoPatientText()
    {
        using var rig = new KakaoRig().Linked().Person("2204", "박가상", "01077778888");
        rig.Run("{\"do\":\"keep\",\"appt\":\"" + KakaoFake.Appt + "\",\"phone\":\"01055556666\"}");
        rig.Run("{\"do\":\"people\",\"charts\":[\"2204\"],\"appts\":[]}");
        rig.Send(who: ",\"chart\":\"2204\"");
        rig.Run("{\"do\":\"talks\"}");
        rig.Talk(KakaoFake.IdOf(1), who: ",\"chart\":\"2204\"");
        var files = Directory.GetFiles(rig.Bit.Folder, "kakao-*").Select(Path.GetFileName).OrderBy(x => x, StringComparer.Ordinal).ToArray();
        // .bak = 두 번째로 쓸 때 저장 틀이 남기는 바로 앞 판(같은 암호)
        Assert.Equal(new[] { "kakao-key.dat", "kakao-phones.dat", "kakao-sent.dat", "kakao-sent.dat.bak" }, files);
        foreach (var path in new[] { rig.Keys.FilePath, rig.Phones.FilePath, rig.Sent.FilePath, rig.Sent.FilePath + ".bak" })
        {
            var raw = Encoding.UTF8.GetString(File.ReadAllBytes(path));
            foreach (var secret in Secrets) Assert.DoesNotContain(secret, raw);
            var clear = rig.FileOf(path).GetRawText();
            foreach (var patient in new[] { "박가상", "박○상", "2204", "01077778888", "가상의원", KakaoFake.Channel, KakaoFake.Template, "12월 14일" }) Assert.DoesNotContain(patient, clear);
        }
    }

    [Fact(DisplayName = "AC-11320.4 도우미 소스에 솔라피 예약발송 글자가 없고, 알림톡 칸은 SolapiApi 한 곳, 받는 번호를 적는 자리는 한 곳뿐이며 시험 길은 저장된 시험 번호만 넘긴다(환자 번호는 patient = KakaoLive만, AC-15003.1)")]
    public void SourceHasOneReceiverLane()
    {
        // 낱말을 이어 만든다(이 시험 파일이 찾기에 걸리지 않게)
        var banned = new[] { "scheduled" + "Date" };
        var talkCell = "kakao" + "Options";
        var files = Directory.GetFiles(Repo.PathOf("helper", "src"), "*.cs", SearchOption.AllDirectories)
            .Where(f => !Regex.IsMatch(f, @"[\\/](bin|obj)[\\/]")).ToList();
        Assert.True(files.Count > 50);
        foreach (var file in files)
        {
            var source = File.ReadAllText(file, Encoding.UTF8);
            foreach (var word in banned) Assert.False(source.IndexOf(word, StringComparison.OrdinalIgnoreCase) >= 0, Path.GetFileName(file) + "에 " + word);
            Assert.Equal(Path.GetFileName(file) == "SolapiApi.cs" ? 1 : 0, Regex.Matches(source, talkCell, RegexOptions.IgnoreCase).Count);
        }

        var kakao = files.Where(f => f.Replace('\\', '/').Contains("/Precheck.Core/Kakao/")).Select(f => File.ReadAllText(f, Encoding.UTF8)).ToList();
        Assert.NotEmpty(kakao);
        var all = string.Join("\n", kakao);
        Assert.Single(Regex.Matches(all, "\"to\""));
        Assert.Single(Regex.Matches(all, "WriteString\\(\"to\", to\\)"));
        Assert.Single(Regex.Matches(all, "return Post\\(key, key\\.Test,"));
        Assert.Single(Regex.Matches(all, "\\.SendTalk\\(key, key\\.Test,"));
        // 비트 번호를 넘기는 자리는 KakaoLive 하나(KakaoPatient.test.cs가 파일까지 본다)
        Assert.Equal(2, Regex.Matches(all, "\\.SendTalk\\(").Count);
        Assert.Single(Regex.Matches(all, "Exchange\\([^\n]*\"POST\""));
        // 문자로 대신 보내기는 늘 끔
        Assert.Single(Regex.Matches(all, "\"disable" + "Sms\", true\\)"));
        Assert.Single(Regex.Matches(all, "\"disable" + "Sms\""));
        Assert.Single(Regex.Matches(all, "\\.Send\\(new SolapiHttpRequest\\("));
    }

    [Fact(DisplayName = "AC-11320.4 AC-11325.2 SolapiApi가 밖에 내준 보내기는 SendTest · SendTalk 둘이고, 시험 문자에는 받는 번호 칸이 없으며 SendTalk에만 있다(시험 카톡은 시험 번호를 넘김, AC-15003.1)")]
    public void ApiReceivers()
    {
        var methods = typeof(SolapiApi).GetMethods().Where(m => m.DeclaringType == typeof(SolapiApi)).ToList();
        Assert.Equal(new[] { "Balance", "Channels", "SendTalk", "SendTest", "Templates" }, methods.Select(m => m.Name).OrderBy(x => x, StringComparer.Ordinal).ToArray());
        Assert.Equal(new[] { "key", "to", "channelId", "templateId", "vars" }, methods.Single(m => m.Name == "SendTalk").GetParameters().Select(p => p.Name).ToArray());
        Assert.Equal(typeof(KakaoKey), methods.Single(m => m.Name == "SendTalk").GetParameters()[0].ParameterType);
        Assert.Equal(new[] { typeof(KakaoKey), typeof(string), typeof(string) }, methods.Single(m => m.Name == "SendTest").GetParameters().Select(p => p.ParameterType).ToArray());
        Assert.Equal(new[] { "key", "text", "type" }, methods.Single(m => m.Name == "SendTest").GetParameters().Select(p => p.Name).ToArray());
    }
}
