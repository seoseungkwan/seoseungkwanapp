using System;
using System.IO;
using System.Linq;
using System.Text.Json;
using Precheck.Core.Kakao;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Kakao;

/// <summary>시험 문자 보내기(spec kakao-alimtalk AC-11312.3·11312.4·11313.3~11313.5, design.md 3-6). 가짜 솔라피만.</summary>
public class KakaoSendTests
{
    private static void Same(JsonElement reply, bool sent, bool arrived, string? type, string? code)
    {
        Assert.Equal(new[] { "v", "kind", "do", "sent", "arrived", "type", "code" }, Json.Keys(reply));
        Assert.Equal(1, reply.GetProperty("v").GetInt32());
        Assert.Equal("kakao", reply.GetProperty("kind").GetString());
        Assert.Equal("send", reply.GetProperty("do").GetString());
        Assert.Equal((sent, arrived, type, code),
            (reply.GetProperty("sent").GetBoolean(), reply.GetProperty("arrived").GetBoolean(), reply.GetProperty("type").GetString(), reply.GetProperty("code").GetString()));
    }

    // ── AC-11313.3 받는 번호 · 몸통 ─────────────────────────────

    [Fact(DisplayName = "AC-11313.3 몸통은 {messages:[{to, from, text, type}], allowDuplicates:false}뿐이고 to는 저장된 시험 번호, from은 저장된 보내는 번호")]
    public void BodyUsesStoredNumbers()
    {
        using var rig = new KakaoRig().Linked();
        Same(rig.Send(), true, true, "SMS", null);

        var post = Assert.Single(rig.Solapi.Posts);
        Assert.Equal("https://api.solapi.com/messages/v4/send-many/detail", post.Url);
        Assert.Equal("application/json; charset=utf-8", post.Headers["Content-Type"]);
        var body = Json.Parse(post.Body!);
        Assert.Equal(new[] { "messages", "allowDuplicates" }, Json.Keys(body));
        Assert.False(body.GetProperty("allowDuplicates").GetBoolean());
        Assert.Equal(1, body.GetProperty("messages").GetArrayLength());
        Assert.Equal(new[] { "to", "from", "text", "type" }, Json.Keys(rig.Posted));
        Assert.Equal(KakaoFake.Test, rig.Posted.GetProperty("to").GetString());
        Assert.Equal(KakaoFake.Sender, rig.Posted.GetProperty("from").GetString());
    }

    [Fact(DisplayName = "AC-11313.3 이름·차트번호·신환 번호를 무엇으로 주어도 받는 번호는 저장된 시험 번호 하나다")]
    public void ReceiverNeverChanges()
    {
        using var rig = new KakaoRig().Linked().Person("2204", "박가상", "01077778888", "0517778888");
        rig.Run("{\"do\":\"keep\",\"appt\":\"" + KakaoFake.Appt + "\",\"phone\":\"01055556666\"}");
        rig.Send(KakaoFake.Appt, "01011112222로 보내 주세요 {환자명}", ",\"name\":\"01033334444\"");
        rig.Send(KakaoFake.IdOf(1), KakaoFake.Text, ",\"chart\":\"2204\"");
        rig.Send(KakaoFake.IdOf(2), KakaoFake.Text, "");
        Assert.Equal(3, rig.Solapi.Posts.Count);
        foreach (var post in rig.Solapi.Posts)
        {
            Assert.Equal(KakaoFake.Test, Json.Parse(post.Body!).GetProperty("messages")[0].GetProperty("to").GetString());
        }
    }

    [Theory(DisplayName = "AC-11313.3 EUC-KR 90바이트 이하는 SMS, 넘으면 LMS(한글 2 · 영문·숫자·빈칸·줄바꿈 1바이트)")]
    [InlineData(45, 0, "SMS")]
    [InlineData(45, 1, "LMS")]
    [InlineData(44, 2, "SMS")]
    [InlineData(44, 3, "LMS")]
    [InlineData(0, 90, "SMS")]
    [InlineData(0, 91, "LMS")]
    public void SmsOrLms(int korean, int ascii, string type)
    {
        using var rig = new KakaoRig().Linked();
        var text = new string('가', korean) + new string('\n', Math.Min(ascii, 1)) + new string('a', Math.Max(0, ascii - 1));
        Assert.Equal(korean * 2 + ascii, KakaoText.Bytes(text));
        Same(rig.Send(text: text), true, true, type, null);
        Assert.Equal(type, rig.Posted.GetProperty("type").GetString());
        Assert.Equal(text, rig.Posted.GetProperty("text").GetString());
    }

    [Fact(DisplayName = "AC-11313.3 바이트는 이름을 채우고 가린 뒤의 글로 세고, CRLF는 LF 하나로 보낸다")]
    public void CountsFilledText()
    {
        using var rig = new KakaoRig().Linked();
        // {환자명} 자리에 세 글자(6바이트) + 한글 41자(82) + 줄바꿈 + a = 90
        Same(rig.Send(text: "{환자명}" + new string('가', 41) + "\r\na"), true, true, "SMS", null);
        Assert.Equal("김○늘" + new string('가', 41) + "\na", rig.Posted.GetProperty("text").GetString());
        Same(rig.Send(KakaoFake.IdOf(1), "{환자명}" + new string('가', 42) + "a"), true, true, "LMS", null);
    }

    // ── AC-11312.4 이름 가리기 ──────────────────────────────────

    [Theory(DisplayName = "AC-11312.4 환자 이름은 가운데 글자를 가린다(두 글자는 뒤 글자)")]
    [InlineData("김하늘", "김○늘")]
    [InlineData(" 김하늘 ", "김○늘")]
    [InlineData("김늘", "김○")]
    [InlineData("남궁하늘", "남○○늘")]
    [InlineData("김", "○")]
    [InlineData("Ann Lee", "A○○○○○e")]
    [InlineData("", "○○")]
    [InlineData(null, "○○")]
    public void MasksNames(string? name, string masked)
    {
        Assert.Equal(masked, KakaoPhones.MaskName(name));
    }

    [Fact(DisplayName = "AC-11312.4 이름은 도우미가 채우고 가린다: {환자명} 모두, 채운 문구 나머지는 그대로")]
    public void FillsName()
    {
        using var rig = new KakaoRig().Linked();
        rig.Send(text: "{환자명}님\n{환자명}님 예약 {예약일시}");
        Assert.Equal("김○늘님\n김○늘님 예약 {예약일시}", rig.Posted.GetProperty("text").GetString());
        Assert.False(rig.BitTouched);
    }

    [Fact(DisplayName = "AC-11312.4 차트번호만 오면 비트에서 이름을 읽어 가리고, 못 찾거나 비트가 안 되면 ○○")]
    public void NameFromBit()
    {
        using (var rig = new KakaoRig().Linked().Person("2204", "박가상", "01077778888"))
        {
            rig.Send(who: ",\"chart\":\"2204\"");
            Assert.StartsWith("박○상님", rig.Posted.GetProperty("text").GetString());
            rig.Send(KakaoFake.IdOf(1), who: ",\"chart\":\"9999\"");
            Assert.StartsWith("○○님", rig.Posted.GetProperty("text").GetString());
            rig.Send(KakaoFake.IdOf(2), who: "");
            Assert.StartsWith("○○님", rig.Posted.GetProperty("text").GetString());
        }
        using (var rig = new KakaoRig(registered: false).Linked())
        {
            Same(rig.Send(who: ",\"chart\":\"2204\""), true, true, "SMS", null);
            Assert.StartsWith("○○님", rig.Posted.GetProperty("text").GetString());
        }
    }

    [Fact(DisplayName = "AC-11312.4 이름 칸이 없는 글은 비트를 읽지 않는다")]
    public void NoNameSlotNoBit()
    {
        using var rig = new KakaoRig().Linked();
        rig.Send(text: "시험 문자예요", who: ",\"chart\":\"2204\"");
        Assert.False(rig.BitTouched);
        Assert.Equal("시험 문자예요", rig.Posted.GetProperty("text").GetString());
    }

    // ── AC-11312.3 · AC-11313.4 두 번 안 감 · 하루 10건 ─────────

    [Fact(DisplayName = "AC-11312.3 같은 줄 번호가 또 오면(대문자·다음 날도) 보내지 않고 E-KAKAO-AGAIN")]
    public void SameLineOnce()
    {
        using var rig = new KakaoRig().Linked();
        Same(rig.Send(KakaoFake.Appt), true, true, "SMS", null);
        Same(rig.Send(KakaoFake.Appt), false, false, null, "E-KAKAO-AGAIN");
        Same(rig.Send(KakaoFake.Appt.ToUpperInvariant()), false, false, null, "E-KAKAO-AGAIN");
        rig.NextDay();
        Same(rig.Send(KakaoFake.Appt), false, false, null, "E-KAKAO-AGAIN");
        Assert.Single(rig.Solapi.Posts);
    }

    [Fact(DisplayName = "AC-11313.4 줄 번호는 보내기 전에 적는다: POST를 받은 때 이미 파일에 있고, 실패·끊김이어도 같은 번호는 E-KAKAO-AGAIN")]
    public void RecordsBeforePost()
    {
        using var rig = new KakaoRig().Linked();
        var recorded = false;
        rig.Solapi.OnPost = () => recorded = rig.FileOf(rig.Sent.FilePath).GetRawText().Contains(KakaoFake.Id);
        rig.Solapi.PostScript.Enqueue(FakeSolapi.Cut);
        Same(rig.Send(), false, false, "SMS", "E-KAKAO-NET");
        Assert.True(recorded);
        Same(rig.Send(), false, false, null, "E-KAKAO-AGAIN");
        Assert.Single(rig.Solapi.Posts);
    }

    [Fact(DisplayName = "AC-11313.4 적지 못하면(저장 실패) 보내지 않는다")]
    public void NoRecordNoPost()
    {
        using var rig = new KakaoRig().Linked();
        // 파일 자리에 폴더를 만들어 쓰기가 실패하게 한다
        Directory.CreateDirectory(rig.Sent.FilePath);
        Assert.Equal("E-STORE-FAILED", rig.Fails("{\"do\":\"send\",\"id\":\"" + KakaoFake.Id + "\",\"text\":\"가\"}"));
        Assert.Empty(rig.Solapi.Posts);
        Assert.Equal(0, rig.Lock.Held);
    }

    [Fact(DisplayName = "AC-11313.4 하루(한국 날짜) 10건을 보내면 11번째는 보내지 않고 E-KAKAO-LIMIT, 실패도 세고 다음 날 다시 된다")]
    public void TenADay()
    {
        using var rig = new KakaoRig().Linked();
        for (var n = 1; n <= 10; n++)
        {
            if (n == 3) rig.Solapi.PostScript.Enqueue(FakeSolapi.Refused("1062"));
            rig.Send(KakaoFake.IdOf(n));
        }
        Assert.Equal(10, rig.Run("{\"do\":\"status\"}").GetProperty("sentToday").GetInt32());
        Same(rig.Send(KakaoFake.IdOf(11)), false, false, null, "E-KAKAO-LIMIT");
        Assert.Equal(10, rig.Solapi.Posts.Count);

        // 2026-10-30 23:59 한국까지는 같은 날, 자정이 지나면 새 날
        rig.Clock.Now = new DateTimeOffset(2026, 10, 30, 14, 59, 0, TimeSpan.Zero);
        Same(rig.Send(KakaoFake.IdOf(11)), false, false, null, "E-KAKAO-LIMIT");
        rig.Clock.Now = new DateTimeOffset(2026, 10, 30, 15, 0, 0, TimeSpan.Zero);
        Same(rig.Send(KakaoFake.IdOf(11)), true, true, "SMS", null);
        Assert.Equal(1, rig.Run("{\"do\":\"status\"}").GetProperty("sentToday").GetInt32());
        Assert.Equal(10, KakaoSend.DayLimit);
    }

    [Fact(DisplayName = "AC-11313.4 다른 도우미가 잠금을 쥐고 있으면 보내지 않고 E-KAKAO-FAILED, 줄 번호는 적지 않는다")]
    public void LockHeld()
    {
        using var rig = new KakaoRig().Linked();
        rig.Lock.Free = false;
        Same(rig.Send(), false, false, null, "E-KAKAO-FAILED");
        rig.Lock.Free = true;
        Same(rig.Send(), true, true, "SMS", null);
        Assert.Equal(0, rig.Lock.Held);
        Assert.Single(rig.Solapi.Posts);
    }

    [Fact(DisplayName = "AC-11313.4 보낸 기록 파일에는 줄 번호와 날만 있고 30일 지난 줄은 지운다")]
    public void SentFileHoldsIdsOnly()
    {
        using var rig = new KakaoRig().Linked();
        rig.Send(KakaoFake.IdOf(1));
        Assert.Equal("kakao-sent.dat", Path.GetFileName(rig.Sent.FilePath));
        Assert.Equal("{\"v\":1,\"sent\":[[\"" + KakaoFake.IdOf(1) + "\",\"20261030\"]]}", rig.FileOf(rig.Sent.FilePath).GetRawText());
        rig.NextDay(31);
        rig.Send(KakaoFake.IdOf(2));
        Assert.Equal("{\"v\":1,\"sent\":[[\"" + KakaoFake.IdOf(2) + "\",\"20261130\"]]}", rig.FileOf(rig.Sent.FilePath).GetRawText());
    }

    // ── AC-11313.5 도착 · 거절 ──────────────────────────────────

    [Fact(DisplayName = "AC-11313.5 묶음 번호로 2초마다 도착을 보고 4000이면 {sent:true, arrived:true}")]
    public void Arrives()
    {
        using var rig = new KakaoRig().Linked();
        rig.Solapi.ListScript.Enqueue(FakeSolapi.Message("2000"));
        rig.Solapi.ListScript.Enqueue(FakeSolapi.Reply(200, "{\"messageList\":{}}"));
        rig.Solapi.ListScript.Enqueue(FakeSolapi.Message("3000"));
        rig.Solapi.ListScript.Enqueue(FakeSolapi.Message("4000"));
        Same(rig.Send(), true, true, "SMS", null);
        Assert.Equal(4, rig.Solapi.Lists.Count);
        Assert.All(rig.Solapi.Lists, c => Assert.Equal("https://api.solapi.com/messages/v4/list?groupId=" + KakaoFake.Group + "&limit=1", c.Url));
        Assert.All(rig.Delay.Waits, w => Assert.Equal(TimeSpan.FromSeconds(2), w));
    }

    [Fact(DisplayName = "AC-11313.5 20초 안에 도착을 모르면(보는 길이 끊겨도) {sent:true, arrived:false}이고 다시 보내지 않는다")]
    public void ArrivalUnknown()
    {
        using var rig = new KakaoRig().Linked();
        for (var n = 0; n < 5; n++) rig.Solapi.ListScript.Enqueue(FakeSolapi.Message("3000"));
        rig.Solapi.ListScript.Enqueue(FakeSolapi.Cut);
        rig.Solapi.ListScript.Enqueue(FakeSolapi.Reply(500, "oops"));
        rig.Solapi.ListScript.Enqueue(FakeSolapi.Reply(200, "not json"));
        rig.Solapi.ListScript.Enqueue(FakeSolapi.Error(429, "TooManyRequests"));
        rig.Solapi.ListScript.Enqueue(FakeSolapi.Message(null));
        Same(rig.Send(), true, false, "SMS", null);
        Assert.Equal(10, rig.Solapi.Lists.Count);
        Assert.Equal(20, rig.Delay.Waits.Sum(w => w.TotalSeconds));
        Assert.Single(rig.Solapi.Posts);
    }

    [Theory(DisplayName = "AC-11313.5 솔라피 상태 코드 → 번호 하나(등록 때 거절·도착 볼 때 같음), 모르는 번호는 E-KAKAO-FAILED")]
    [InlineData("1030", "E-KAKAO-MONEY")]
    [InlineData("2230", "E-KAKAO-MONEY")]
    [InlineData("2025", "E-KAKAO-MONEY")]
    [InlineData("1062", "E-KAKAO-SENDER")]
    [InlineData("2062", "E-KAKAO-SENDER")]
    [InlineData("1020", "E-KAKAO-KEY")]
    [InlineData("1011", "E-KAKAO-FAILED")]
    [InlineData("3040", "E-KAKAO-FAILED")]
    [InlineData("3059", "E-KAKAO-FAILED")]
    [InlineData("9999", "E-KAKAO-FAILED")]
    [InlineData("NotEnoughBalance", "E-KAKAO-FAILED")]
    public void StatusCodes(string solapi, string code)
    {
        using var rig = new KakaoRig().Linked();
        rig.Solapi.PostScript.Enqueue(FakeSolapi.Refused(solapi));
        Same(rig.Send(), false, false, "SMS", code);
        Assert.Empty(rig.Solapi.Lists);

        rig.Solapi.ListScript.Enqueue(FakeSolapi.Message(solapi));
        Same(rig.Send(KakaoFake.IdOf(1)), false, false, "SMS", code);
        Assert.Single(rig.Solapi.Lists);
    }

    [Theory(DisplayName = "AC-11313.5 솔라피 요청 거절(HTTP) → 번호 하나, POST는 다시 하지 않는다")]
    [InlineData(403, "InvalidAPIKey", "E-KAKAO-KEY")]
    [InlineData(403, "SignatureDoesNotMatch", "E-KAKAO-KEY")]
    [InlineData(403, "Forbidden", "E-KAKAO-KEY")]
    [InlineData(401, "Unauthorized", "E-KAKAO-KEY")]
    [InlineData(403, "RequestTimeTooSkewed", "E-KAKAO-FAILED")]
    [InlineData(403, "DuplicatedSignature", "E-KAKAO-FAILED")]
    [InlineData(400, "1030", "E-KAKAO-MONEY")]
    [InlineData(400, "1062", "E-KAKAO-SENDER")]
    [InlineData(400, "QuotaExceeded", "E-KAKAO-FAILED")]
    [InlineData(429, "TooManyRequests", "E-KAKAO-FAILED")]
    [InlineData(500, "InternalError", "E-KAKAO-FAILED")]
    public void HttpErrors(int status, string solapi, string code)
    {
        using var rig = new KakaoRig().Linked();
        rig.Solapi.PostScript.Enqueue(FakeSolapi.Error(status, solapi));
        Same(rig.Send(), false, false, "SMS", code);
        Assert.Single(rig.Solapi.Calls);
    }

    [Theory(DisplayName = "AC-11313.5 읽을 수 없는 답·묶음 번호 없음·이상한 묶음 번호는 E-KAKAO-FAILED이고 도우미가 죽지 않는다")]
    [InlineData(200, null)]
    [InlineData(200, "")]
    [InlineData(200, "<html>")]
    [InlineData(200, "[]")]
    [InlineData(200, "{}")]
    [InlineData(200, "{\"groupInfo\":{\"groupId\":\"../cash/v1/balance\"},\"failedMessageList\":[]}")]
    [InlineData(200, "{\"groupInfo\":{\"groupId\":7}}")]
    [InlineData(200, "{\"groupInfo\":{\"groupId\":\"G4V1\"},\"failedMessageList\":[{}]}")]
    [InlineData(302, "")]
    [InlineData(400, "[1]")]
    public void OddReplies(int status, string? body)
    {
        using var rig = new KakaoRig().Linked();
        rig.Solapi.PostScript.Enqueue(FakeSolapi.Reply(status, body));
        Same(rig.Send(), false, false, "SMS", "E-KAKAO-FAILED");
        Assert.Empty(rig.Solapi.Lists);
    }

    [Fact(DisplayName = "AC-11313.5 이 PC에 열쇠가 없으면 E-KAKAO-NOKEY이고 줄 번호를 적지 않는다")]
    public void NoKey()
    {
        using var rig = new KakaoRig();
        Same(rig.Send(), false, false, null, "E-KAKAO-NOKEY");
        Assert.False(File.Exists(rig.Sent.FilePath));
        Assert.Empty(rig.Solapi.Calls);
    }
}
