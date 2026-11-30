using System;
using System.Collections.Generic;
using System.Linq;
using Precheck.Core.Protocol;
using Precheck.Core.Revisit;
using Precheck.Core.Tests.Bit;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Revisit;

/// <summary>
/// revisit.push payload 검사와 후보 고르기(spec revisit-sync AC-9711.1·9711.2·9711.8, design.md 4-1).
/// 후보 = 기간 안 센 접수 차트(V) ∪ 꼬리표가 기록과 다른 차트(T) ∪ 다시 볼 '못 보냄' 차트(X). 차트번호는 지어낸 값이다.
/// </summary>
public class RevisitPickTests
{
    private static readonly DateTime Today = Synthetic.Today;

    private static RevisitPayload Read(string json) => RevisitPayload.Read(Json.Parse(json), Today);

    private static RevisitSentEntry Entry(string day, bool ok, string sent = "20261029", params string[] tags) =>
        new RevisitSentEntry { Day = day, Ok = ok, Sent = sent, Tags = tags.ToList() };

    // ── payload 검사 ───────────────────────────────────────────

    [Fact(DisplayName = "AC-9711.1 payload {v:1, run, from, to, dry, tagNames, tags}를 읽는다(차트마다 꼬리표 이름)")]
    public void ReadsPayload()
    {
        var p = Read(RevisitRig.Payload("first", "2025-10-31", "2026-10-30", true, new[] { "F/U", "정기주사" }, "{\"1001\":[0,1],\"77\":[1]}"));
        Assert.Equal("first", p.Run);
        Assert.Equal(new DateTime(2025, 10, 31), p.From);
        Assert.Equal(new DateTime(2026, 10, 30), p.To);
        Assert.True(p.Dry);
        Assert.Equal(new[] { "F/U", "정기주사" }, p.TagNames);
        Assert.Equal(new[] { "F/U", "정기주사" }, p.NamesOf("1001"));
        Assert.Equal(new[] { "정기주사" }, p.NamesOf("77"));
        Assert.Empty(p.NamesOf("1002"));

        var tagsOnly = Read(RevisitRig.Payload("open", null, null));
        Assert.Null(tagsOnly.From);
        Assert.Null(tagsOnly.To);
        Assert.False(tagsOnly.Dry);
    }

    [Theory(DisplayName = "AC-9711.1 payload가 틀리면 E-HELPER-BAD-MESSAGE: tags 열쇠·값 꼴, 기간(둘 다 또는 없음·from ≤ to ≤ 오늘·400일), first는 기간 필수")]
    [InlineData("open", "2026-10-29", "2026-10-30", "{\"12a\":[0]}")]
    [InlineData("open", "2026-10-29", "2026-10-30", "{\"\":[0]}")]
    [InlineData("open", "2026-10-29", "2026-10-30", "{\"123456789012345678901\":[0]}")]
    [InlineData("open", "2026-10-29", "2026-10-30", "{\"1001\":[]}")]
    [InlineData("open", "2026-10-29", "2026-10-30", "{\"1001\":[1,0]}")]
    [InlineData("open", "2026-10-29", "2026-10-30", "{\"1001\":[0,0]}")]
    [InlineData("open", "2026-10-29", "2026-10-30", "{\"1001\":[2]}")]
    [InlineData("open", "2026-10-29", "2026-10-30", "{\"1001\":[-1]}")]
    [InlineData("open", "2026-10-29", "2026-10-30", "{\"1001\":[0.5]}")]
    [InlineData("open", "2026-10-29", "2026-10-30", "{\"1001\":0}")]
    [InlineData("open", "2026-10-29", "2026-10-30", "{\"1001\":[\"0\"]}")]
    [InlineData("open", "2026-10-29", "2026-10-30", "{\"1001\":[0],\"1001\":[1]}")]
    [InlineData("open", "2026-10-29", null, "{}")]
    [InlineData("open", null, "2026-10-30", "{}")]
    [InlineData("open", "2026-10-30", "2026-10-29", "{}")]
    [InlineData("open", "2026-10-30", "2026-10-31", "{}")]
    [InlineData("open", "2025-09-24", "2026-10-30", "{}")]
    [InlineData("first", null, null, "{}")]
    public void BadPayloads(string run, string? from, string? to, string tags)
    {
        var e = Assert.ThrowsAny<HelperException>(() => Read(RevisitRig.Payload(run, from, to, false, new[] { "F/U", "정기주사" }, tags)));
        Assert.Equal(ErrorCodes.BadMessage, e.Code);
    }

    [Theory(DisplayName = "AC-9711.1 payload 칸 자체가 틀려도(모르는 칸·v·run·tagNames 꼴·같은 이름) E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"v\":2,\"run\":\"open\",\"dry\":true,\"tagNames\":[],\"tags\":{}}")]
    [InlineData("{\"v\":1,\"run\":\"later\",\"dry\":true,\"tagNames\":[],\"tags\":{}}")]
    [InlineData("{\"v\":1,\"run\":\"open\",\"dry\":true,\"tagNames\":[\"F U\"],\"tags\":{}}")]
    [InlineData("{\"v\":1,\"run\":\"open\",\"dry\":true,\"tagNames\":[\"F/U\",\"F/U\"],\"tags\":{}}")]
    [InlineData("{\"v\":1,\"run\":\"open\",\"dry\":true,\"tagNames\":[\"a\",\"b\",\"c\",\"d\",\"e\",\"f\",\"g\",\"h\",\"i\",\"j\",\"k\"],\"tags\":{}}")]
    [InlineData("{\"v\":1,\"run\":\"open\",\"dry\":true,\"tagNames\":[],\"tags\":{},\"names\":{}}")]
    [InlineData("{\"v\":1,\"run\":\"open\",\"dry\":\"yes\",\"tagNames\":[],\"tags\":{}}")]
    [InlineData("{\"v\":1,\"run\":\"open\",\"dry\":true,\"tagNames\":[],\"tags\":[]}")]
    [InlineData("[]")]
    public void BadShapes(string json)
    {
        Assert.Equal(ErrorCodes.BadMessage, Assert.ThrowsAny<HelperException>(() => Read(json)).Code);
    }

    [Fact(DisplayName = "AC-9711.1 기간은 400일(끝−시작)까지, tags 차트는 50,000개까지")]
    public void Limits()
    {
        Read(RevisitRig.Payload("open", "2025-09-25", "2026-10-30"));
        var many = "{" + string.Join(",", Enumerable.Range(1, 50_001).Select(i => "\"" + i + "\":[0]")) + "}";
        Assert.ThrowsAny<HelperException>(() => Read(RevisitRig.Payload("open", null, null, false, new[] { "F/U" }, many)));
        var enough = "{" + string.Join(",", Enumerable.Range(1, 50_000).Select(i => "\"" + i + "\":[0]")) + "}";
        Assert.Equal(50_000, Read(RevisitRig.Payload("open", null, null, false, new[] { "F/U" }, enough)).Tags.Count);
    }

    // ── 후보 고르기 ────────────────────────────────────────────

    [Fact(DisplayName = "AC-9711.1 후보 = 기간 안 온 차트 ∪ 꼬리표가 기록과 다른 차트 ∪ 다시 볼 '못 보냄' 차트, 같은 날·같은 꼬리표로 보낸 차트는 빼고 차트번호 차례(길이 → 글자)")]
    public void ChoosesCandidates()
    {
        var payload = Read(RevisitRig.Payload("open", "2026-10-29", "2026-10-30", false, new[] { "F/U", "장기미방문" },
            "{\"104\":[0],\"106\":[0],\"110\":[1],\"99\":[0,1]}"));
        var visits = new Dictionary<string, string>
        {
            ["101"] = "20261029", // 같은 날로 보냄 → 뺌
            ["102"] = "20261030", // 그 뒤 또 옴 → 넣음
            ["103"] = "20261030", // 기록 없음 → 넣음
            ["1000"] = "20261030", // 기록 없음 → 넣음(길이로 뒤)
            ["108"] = "20261030", // '못 보냄'을 오늘 이미 봄 → 뺌
        };
        var sent = new RevisitSent { Hospital = RevisitFake.Hospital };
        sent.Charts["101"] = Entry("20261029", true);
        sent.Charts["102"] = Entry("20261028", true);
        sent.Charts["105"] = Entry("20261001", true, "20261001", "F/U"); // 꼬리표가 떨어짐 → 넣음
        sent.Charts["106"] = Entry("20261001", true, "20261001", "F/U"); // 같은 꼬리표 → 뺌
        sent.Charts["107"] = Entry("20261001", false, "20261029"); // 못 보냄, 어제 봄 → 다시 봄
        sent.Charts["108"] = Entry("20261030", false, "20261030"); // 못 보냄, 오늘 봄 → 뺌
        sent.Charts["110"] = Entry("20261001", true, "20261001", "F/U"); // 꼬리표가 바뀜 → 넣음
        sent.Charts["99"] = Entry("20261001", true, "20261001", "장기미방문", "F/U"); // 차례만 다름 → 뺌

        var choice = RevisitPick.Choose(payload, visits, sent, Today);

        Assert.Equal(new[] { "102", "103", "104", "105", "107", "110", "1000" }, choice.Charts);
        Assert.Equal(7, choice.Picked);
        Assert.Equal(3, choice.Visit);
        Assert.Equal(4, choice.TagOnly);
        Assert.Equal(1, choice.Batches);
        Assert.True(choice.IsVisit("102"));
        Assert.False(choice.IsVisit("104"));
    }

    [Fact(DisplayName = "AC-9711.1 꼬리표 묶음은 차례를 보지 않고 같은지 본다, 기간이 없으면 꼬리표·못 보냄만")]
    public void TagSetsAndNoPeriod()
    {
        Assert.True(RevisitPick.SameTags(new[] { "a", "b" }, new[] { "b", "a" }));
        Assert.False(RevisitPick.SameTags(new[] { "a" }, new[] { "a", "b" }));
        Assert.True(RevisitPick.SameTags(new string[0], new string[0]));

        var payload = Read(RevisitRig.Payload("open", null, null, false, new[] { "F/U" }, "{\"5\":[0]}"));
        var sent = new RevisitSent { Hospital = RevisitFake.Hospital };
        sent.Charts["6"] = Entry("20261001", false, "20261001");
        var choice = RevisitPick.Choose(payload, new Dictionary<string, string>(), sent, Today);
        Assert.Equal(new[] { "5", "6" }, choice.Charts);
        Assert.Equal(0, choice.Visit);
        Assert.Equal(2, choice.TagOnly);
    }

    [Fact(DisplayName = "AC-9711.1 차트번호 차례: 숫자 길이가 짧은 것 먼저, 같은 길이는 글자 차례")]
    public void ChartOrder()
    {
        var charts = new List<string> { "1000", "99", "100", "9", "0999", "101" };
        charts.Sort(RevisitPick.CompareCharts);
        Assert.Equal(new[] { "9", "99", "100", "101", "0999", "1000" }, charts);
    }

    // ── dry ───────────────────────────────────────────────────

    [Fact(DisplayName = "AC-9711.2 dry: 비트 사람 줄(Charts)을 읽지 않고 리비짓을 부르지 않으며 {v:1, dry:true, picked, visit, tagOnly, batches}만")]
    public void DryCountsOnly()
    {
        using var rig = new RevisitRig().Linked();
        for (var i = 0; i < 600; i++) rig.People.Add(RevisitFake.Person((2000 + i).ToString()));
        var reply = rig.Push(RevisitRig.Payload("first", "2025-10-31", "2026-10-30", true, new[] { "F/U" }, "{\"5\":[0],\"2000\":[0]}"));

        Assert.Equal(new[] { "v", "dry", "picked", "visit", "tagOnly", "batches" }, Json.Keys(reply));
        Assert.Equal(1, reply.GetProperty("v").GetInt32());
        Assert.True(reply.GetProperty("dry").GetBoolean());
        Assert.Equal(601, reply.GetProperty("picked").GetInt32());
        Assert.Equal(600, reply.GetProperty("visit").GetInt32());
        Assert.Equal(1, reply.GetProperty("tagOnly").GetInt32());
        Assert.Equal(2, reply.GetProperty("batches").GetInt32());
        Assert.Equal(0, rig.ChartsReads);
        Assert.Equal(1, rig.VisitsReads);
        Assert.Empty(rig.Server.Calls);
        Assert.False(System.IO.File.Exists(rig.Sent.FilePath));
        Assert.Equal((RevisitCommands.Push, (string?)null), rig.Log.Last());
    }

    [Fact(DisplayName = "AC-9711.2 dry에 기간이 없으면 비트를 건드리지 않는다(꼬리표·못 보냄만 센다)")]
    public void DryWithoutPeriodSkipsBit()
    {
        using var rig = new RevisitRig().Linked();
        var reply = rig.Push(RevisitRig.Payload("open", null, null, true, new[] { "F/U" }, "{\"5\":[0]}"));
        Assert.Equal(1, reply.GetProperty("picked").GetInt32());
        Assert.Equal(0, reply.GetProperty("visit").GetInt32());
        Assert.Equal(1, reply.GetProperty("batches").GetInt32());
        Assert.False(rig.BitTouched);
    }

    [Fact(DisplayName = "AC-9711.1 틀린 payload는 열쇠·비트·리비짓을 건드리지 않고 E-HELPER-BAD-MESSAGE")]
    public void BadPayloadTouchesNothing()
    {
        using var rig = new RevisitRig();
        Assert.Equal("E-HELPER-BAD-MESSAGE", rig.PushError(RevisitRig.Payload("open", "2026-10-29", "2026-10-30", false, new[] { "F/U" }, "{\"1001\":[3]}")));
        Assert.Equal("E-HELPER-BAD-MESSAGE", rig.PushError(RevisitRig.Payload("open", "2026-10-30", "2026-10-31")));
        Assert.Equal("E-HELPER-BAD-MESSAGE", rig.PushError("{\"v\":1,\"run\":\"open\",\"dry\":true,\"tagNames\":[],\"tags\":{},\"rrn\":\"x\"}"));
        Assert.False(rig.BitTouched);
        Assert.Empty(rig.Server.Calls);
        Assert.Empty(rig.Lock.Waits);
    }

    // ── 병원 번호가 바뀐 열쇠 ─────────────────────────────────────

    [Fact(DisplayName = "AC-9711.8 보낸 기록의 병원 번호가 지금 열쇠 병원과 다르면 기록을 비우고 처음부터 고른다")]
    public void HospitalChangedClearsRecord()
    {
        using var rig = new RevisitRig().Linked();
        rig.People.Add(RevisitFake.Person("1001"), "20261030");
        var old = new RevisitSent { Hospital = 1111 };
        old.Charts["1001"] = Entry("20261030", true, "20261030");
        old.Charts["1002"] = Entry("20261001", false, "20261001");
        rig.Sent.Save(old);

        var dry = rig.Push(RevisitRig.Payload("open", "2026-10-29", "2026-10-30", true));
        Assert.Equal(1, dry.GetProperty("picked").GetInt32());

        var reply = rig.Push(RevisitRig.Payload("open", "2026-10-29", "2026-10-30"));
        Assert.Equal(1, reply.GetProperty("created").GetInt32());
        var file = rig.SentFile();
        Assert.Equal(RevisitFake.Hospital, file.GetProperty("hospital").GetInt32());
        Assert.Equal(new[] { "1001" }, Json.Keys(file.GetProperty("charts")));
    }

    [Fact(DisplayName = "AC-9711.8 같은 병원이면 기록을 그대로 써서 이미 보낸 분은 다시 고르지 않는다")]
    public void SameHospitalKeepsRecord()
    {
        using var rig = new RevisitRig().Linked();
        rig.People.Add(RevisitFake.Person("1001"), "20261030");
        var same = new RevisitSent { Hospital = RevisitFake.Hospital };
        same.Charts["1001"] = Entry("20261030", true, "20261030");
        rig.Sent.Save(same);

        var dry = rig.Push(RevisitRig.Payload("open", "2026-10-29", "2026-10-30", true));
        Assert.Equal(0, dry.GetProperty("picked").GetInt32());
        Assert.Equal(0, dry.GetProperty("batches").GetInt32());
    }
}
