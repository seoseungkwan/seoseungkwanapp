using System.IO;
using System.Linq;
using System.Text.Json;
using Precheck.Core.Kakao;
using Precheck.Core.Protocol;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Kakao;

/// <summary>ask 검사(spec kakao-alimtalk AC-11315.2·11313.3·11325.2, design.md 3-5·3-8): do 아홉(4차에 talks · talk, kakao-fu-send에 patient), 칸이 정확할 때만.</summary>
public class KakaoAskTests
{
    private const string Id = KakaoFake.Id;
    private const string Appt = KakaoFake.Appt;

    [Theory(DisplayName = "AC-11315.2 ask.do 아홉(4차에 talks · talk, AC-15003.1 patient)은 칸이 정확히 맞으면 받는다")]
    [InlineData("{\"do\":\"status\"}", "status")]
    [InlineData("{\"v\":1,\"do\":\"status\"}", "status")]
    [InlineData("{\"do\":\"link\"}", "link")]
    [InlineData("{\"do\":\"ping\"}", "ping")]
    [InlineData("{\"do\":\"talks\"}", "talks")]
    [InlineData("{\"v\":1,\"do\":\"talk\",\"id\":\"" + Id + "\",\"channel\":\"" + KakaoFake.Channel + "\",\"template\":\"" + KakaoFake.Template + "\",\"vars\":[]}", "talk")]
    [InlineData("{\"do\":\"patient\",\"id\":\"" + Id + "\",\"chart\":\"2204\",\"channel\":\"" + KakaoFake.Channel + "\",\"template\":\"" + KakaoFake.Template + "\",\"vars\":[]}", "patient")]
    [InlineData("{\"do\":\"people\",\"charts\":[],\"appts\":[]}", "people")]
    [InlineData("{\"do\":\"people\",\"charts\":[\"2204\",\"2204\",\"1\"],\"appts\":[\"" + Appt + "\"]}", "people")]
    [InlineData("{\"do\":\"keep\",\"appt\":\"" + Appt + "\",\"phone\":\"01012345678\"}", "keep")]
    [InlineData("{\"do\":\"keep\",\"appt\":\"" + Appt + "\",\"phone\":\"0111234567\"}", "keep")]
    [InlineData("{\"do\":\"keep\",\"appt\":\"" + Appt + "\",\"phone\":null}", "keep")]
    [InlineData("{\"do\":\"send\",\"id\":\"" + Id + "\",\"text\":\"안녕하세요\\n{환자명}님\"}", "send")]
    [InlineData("{\"do\":\"send\",\"id\":\"" + Id + "\",\"text\":\"가\",\"name\":\"김하늘\"}", "send")]
    [InlineData("{\"do\":\"send\",\"id\":\"" + Id + "\",\"text\":\"가\",\"chart\":\"2204\"}", "send")]
    public void Accepts(string ask, string what)
    {
        Assert.Equal(what, KakaoAsk.Read(Json.Parse(ask)).Do);
    }

    [Theory(DisplayName = "AC-11315.2 do가 아홉 밖 · 칸이 모자람 · 모르는 칸 · 틀린 꼴이면 E-HELPER-BAD-MESSAGE")]
    [InlineData("null")]
    [InlineData("[]")]
    [InlineData("\"status\"")]
    [InlineData("{}")]
    [InlineData("{\"do\":1}")]
    [InlineData("{\"do\":\"Status\"}")]
    [InlineData("{\"do\":\"balance\"}")]
    [InlineData("{\"do\":\"live\"}")]
    [InlineData("{\"do\":\"Talk\"}")]
    [InlineData("{\"do\":\"talk\"}")]
    [InlineData("{\"do\":\"patient\"}")]
    [InlineData("{\"do\":\"status\",\"do\":\"status\"}")]
    [InlineData("{\"v\":2,\"do\":\"status\"}")]
    [InlineData("{\"v\":\"1\",\"do\":\"status\"}")]
    [InlineData("{\"do\":\"status\",\"x\":1}")]
    [InlineData("{\"do\":\"link\",\"apiKey\":\"a\"}")]
    [InlineData("{\"do\":\"link\",\"test\":\"01012345678\"}")]
    [InlineData("{\"do\":\"people\",\"charts\":[]}")]
    [InlineData("{\"do\":\"people\",\"charts\":[\"22a\"],\"appts\":[]}")]
    [InlineData("{\"do\":\"people\",\"charts\":[\"\"],\"appts\":[]}")]
    [InlineData("{\"do\":\"people\",\"charts\":[\"12345678901\"],\"appts\":[]}")]
    [InlineData("{\"do\":\"people\",\"charts\":[2204],\"appts\":[]}")]
    [InlineData("{\"do\":\"people\",\"charts\":[],\"appts\":[\"1\"]}")]
    [InlineData("{\"do\":\"keep\",\"appt\":\"" + Appt + "\"}")]
    [InlineData("{\"do\":\"keep\",\"appt\":\"" + Appt + "\",\"phone\":\"0510001105\"}")]
    [InlineData("{\"do\":\"keep\",\"appt\":\"" + Appt + "\",\"phone\":\"010-1234-5678\"}")]
    [InlineData("{\"do\":\"keep\",\"appt\":\"" + Appt + "\",\"phone\":\"010123456789\"}")]
    [InlineData("{\"do\":\"keep\",\"appt\":\"" + Appt + "\",\"phone\":\"\"}")]
    [InlineData("{\"do\":\"keep\",\"appt\":\"x\",\"phone\":null}")]
    [InlineData("{\"do\":\"send\",\"id\":\"" + Id + "\"}")]
    [InlineData("{\"do\":\"send\",\"id\":\"1\",\"text\":\"가\"}")]
    [InlineData("{\"do\":\"send\",\"id\":\"" + Id + "\",\"text\":\"\"}")]
    [InlineData("{\"do\":\"send\",\"id\":\"" + Id + "\",\"text\":\" \\n \"}")]
    [InlineData("{\"do\":\"send\",\"id\":\"" + Id + "\",\"text\":\"가\\u0000나\"}")]
    [InlineData("{\"do\":\"send\",\"id\":\"" + Id + "\",\"text\":\"\\ud800\"}")]
    [InlineData("{\"do\":\"send\",\"id\":\"" + Id + "\",\"text\":\"가\",\"name\":\"\"}")]
    [InlineData("{\"do\":\"send\",\"id\":\"" + Id + "\",\"text\":\"가\",\"name\":\"가나다라마바사아자차가나다라마바사아자차가\"}")]
    [InlineData("{\"do\":\"send\",\"id\":\"" + Id + "\",\"text\":\"가\",\"chart\":\"22-04\"}")]
    [InlineData("{\"do\":\"send\",\"id\":\"" + Id + "\",\"text\":\"가\",\"name\":\"김하늘\",\"chart\":\"2204\"}")]
    public void Refuses(string ask)
    {
        var e = Assert.ThrowsAny<HelperException>(() => KakaoAsk.Read(Json.Parse(ask)));
        Assert.Equal(ErrorCodes.BadMessage, e.Code);
    }

    [Fact(DisplayName = "AC-11315.2 people은 차트·예약 100개까지, send 글은 1,200자까지")]
    public void Limits()
    {
        string People(int charts, int appts) => "{\"do\":\"people\",\"charts\":" + JsonSerializer.Serialize(Enumerable.Range(1, charts).Select(n => n.ToString()))
            + ",\"appts\":" + JsonSerializer.Serialize(Enumerable.Range(1, appts).Select(KakaoFake.IdOf)) + "}";
        string Send(int length) => "{\"do\":\"send\",\"id\":\"" + Id + "\",\"text\":\"" + new string('가', length) + "\"}";

        Assert.Equal(100, KakaoAsk.Read(Json.Parse(People(100, 100))).Charts.Count);
        Assert.Equal(1200, KakaoAsk.Read(Json.Parse(Send(1200))).Text.Length);
        foreach (var ask in new[] { People(101, 0), People(0, 101), Send(1201) })
        {
            Assert.Equal(ErrorCodes.BadMessage, Assert.ThrowsAny<HelperException>(() => KakaoAsk.Read(Json.Parse(ask))).Code);
        }
    }

    [Theory(DisplayName = "AC-11313.3 send에 받는 번호·보내는 번호·알림톡·예약 시각 칸이 있으면 거절하고 아무 데도 보내지 않는다")]
    [InlineData("to", "\"01011112222\"")]
    [InlineData("phone", "\"01011112222\"")]
    [InlineData("test", "\"01011112222\"")]
    [InlineData("from", "\"0510001105\"")]
    [InlineData("type", "\"ATA\"")]
    [InlineData("messages", "[{\"to\":\"01011112222\"}]")]
    [InlineData("kakaoOptions", "{}")]
    [InlineData("scheduledDate", "\"2026-11-01T00:00:00Z\"")]
    public void NoReceiverField(string field, string value)
    {
        using var rig = new KakaoRig().Linked();
        Assert.Equal(ErrorCodes.BadMessage, rig.Fails("{\"do\":\"send\",\"id\":\"" + Id + "\",\"text\":\"가\",\"" + field + "\":" + value + "}"));
        Assert.Empty(rig.Solapi.Calls);
        Assert.False(File.Exists(rig.Sent.FilePath));
    }
}
