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
/// 울타리(spec kakao-alimtalk AC-11313.1 열쇠·번호가 답·예외에 없음 · AC-11320.4 환자 번호로 보내는 길·알림톡·예약발송 없음). 가짜 값만 쓴다.
/// </summary>
public class KakaoPrivacyTests
{
    private static readonly string[] Secrets = { KakaoFake.ApiKey, KakaoFake.Secret, KakaoFake.Sender, KakaoFake.Test, "01077778888", "0517778888", "01055556666" };

    [Fact(DisplayName = "AC-11313.1 여섯 일의 모든 답·예외 글에 열쇠·비밀 열쇠·전체 전화번호·솔라피 답 글이 없다(되는 길·거절·끊김·저장 실패)")]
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
        rig.Fails("{\"do\":\"send\",\"id\":\"" + KakaoFake.Id + "\",\"text\":\"가\",\"to\":\"01077778888\"}");
        rig.Fails("{\"do\":\"keep\",\"appt\":\"x\",\"phone\":\"01055556666\"}");
        File.Delete(rig.Sent.FilePath);
        Directory.CreateDirectory(rig.Sent.FilePath);
        rig.Fails("{\"do\":\"send\",\"id\":\"" + KakaoFake.Id + "\",\"text\":\"가\"}");

        var everything = rig.Everything.ToString();
        Assert.Contains("E-STORE-FAILED", everything);
        Assert.Contains("E-KAKAO-SENDER", everything);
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

    [Fact(DisplayName = "AC-11320.4 저장 파일 셋: 열쇠·신환 번호·보낸 줄은 암호화해 쓰고 환자 이름·차트번호·문구는 어디에도 쓰지 않는다")]
    public void FilesHoldNoPatientText()
    {
        using var rig = new KakaoRig().Linked().Person("2204", "박가상", "01077778888");
        rig.Run("{\"do\":\"keep\",\"appt\":\"" + KakaoFake.Appt + "\",\"phone\":\"01055556666\"}");
        rig.Run("{\"do\":\"people\",\"charts\":[\"2204\"],\"appts\":[]}");
        rig.Send(who: ",\"chart\":\"2204\"");
        var files = Directory.GetFiles(rig.Bit.Folder, "kakao-*").Select(Path.GetFileName).OrderBy(x => x, StringComparer.Ordinal).ToArray();
        Assert.Equal(new[] { "kakao-key.dat", "kakao-phones.dat", "kakao-sent.dat" }, files);
        foreach (var path in new[] { rig.Keys.FilePath, rig.Phones.FilePath, rig.Sent.FilePath })
        {
            var raw = Encoding.UTF8.GetString(File.ReadAllBytes(path));
            foreach (var secret in Secrets) Assert.DoesNotContain(secret, raw);
            var clear = rig.FileOf(path).GetRawText();
            foreach (var patient in new[] { "박가상", "박○상", "2204", "01077778888", "가상의원" }) Assert.DoesNotContain(patient, clear);
        }
    }

    [Fact(DisplayName = "AC-11320.4 도우미 소스에 알림톡·솔라피 예약발송 글자가 없고, 받는 번호를 적는 자리는 저장된 시험 번호 한 곳뿐이다")]
    public void SourceHasNoPatientSending()
    {
        // 낱말을 이어 만든다(이 시험 파일이 찾기에 걸리지 않게)
        var banned = new[] { "kakao" + "Options", "scheduled" + "Date" };
        var files = Directory.GetFiles(Repo.PathOf("helper", "src"), "*.cs", SearchOption.AllDirectories)
            .Where(f => !Regex.IsMatch(f, @"[\\/](bin|obj)[\\/]")).ToList();
        Assert.True(files.Count > 50);
        foreach (var file in files)
        {
            var source = File.ReadAllText(file, Encoding.UTF8);
            foreach (var word in banned) Assert.False(source.IndexOf(word, StringComparison.OrdinalIgnoreCase) >= 0, Path.GetFileName(file) + "에 " + word);
        }

        var kakao = files.Where(f => f.Replace('\\', '/').Contains("/Precheck.Core/Kakao/")).Select(f => File.ReadAllText(f, Encoding.UTF8)).ToList();
        Assert.NotEmpty(kakao);
        var all = string.Join("\n", kakao);
        Assert.Single(Regex.Matches(all, "\"to\""));
        Assert.Single(Regex.Matches(all, "WriteString\\(\"to\", key\\.Test\\)"));
        Assert.Single(Regex.Matches(all, "Exchange\\([^\n]*\"POST\""));
        Assert.Single(Regex.Matches(all, "\\.Send\\(new SolapiHttpRequest\\("));
    }

    [Fact(DisplayName = "AC-11320.4 SolapiApi가 밖에 내준 보내기는 SendTest 하나이고 받는 번호를 받는 칸이 없다")]
    public void ApiHasNoReceiver()
    {
        var methods = typeof(SolapiApi).GetMethods().Where(m => m.DeclaringType == typeof(SolapiApi)).ToList();
        Assert.Equal(new[] { "Balance", "SendTest" }, methods.Select(m => m.Name).OrderBy(x => x, StringComparer.Ordinal).ToArray());
        Assert.Equal(new[] { typeof(KakaoKey), typeof(string), typeof(string) }, methods.Single(m => m.Name == "SendTest").GetParameters().Select(p => p.ParameterType).ToArray());
        Assert.Equal(new[] { "key", "text", "type" }, methods.Single(m => m.Name == "SendTest").GetParameters().Select(p => p.Name).ToArray());
    }
}
