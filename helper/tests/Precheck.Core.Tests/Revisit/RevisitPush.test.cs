using System;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;
using Precheck.Core.Revisit;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Revisit;

/// <summary>
/// revisit.push 한 번 = 한 묶음(spec revisit-sync AC-9711.3·9711.5·9711.7, design.md 4-1·4-4·4-5): 비트 사람 줄 → 리비짓 칸 → 묶음 하나 →
/// 숫자만 조각 답 · 그 PC 보낸 기록. 가짜 비트·가짜 리비짓만 쓴다.
/// </summary>
public class RevisitPushTests
{
    private static readonly string[] ReplyKeys =
        { "v", "dry", "picked", "visit", "tagOnly", "sent", "created", "updated", "same", "noPhone", "rejected", "duplicate", "left", "more" };

    private static int N(JsonElement reply, string name) => reply.GetProperty(name).GetInt32();

    [Fact(DisplayName = "AC-9711.3 dry 아님: 후보 앞 묶음 하나를 보내고 숫자만 {v, dry:false, picked, visit, tagOnly, sent, created, updated, same, noPhone, rejected, duplicate, left, more}")]
    public void OneBatchNumbersOnly()
    {
        using var rig = new RevisitRig().Linked();
        rig.People.Add(RevisitFake.Person("1001"));
        rig.People.Add(RevisitFake.Person("1002", mobile: ""));
        rig.People.Add(RevisitFake.Person("1003", rrn7: "900101-"));
        rig.People.Add(RevisitFake.Person("77"), null);

        var reply = rig.Push(RevisitRig.Payload("open", "2026-10-29", "2026-10-30", false, new[] { "F/U" }, "{\"77\":[0]}"));

        Assert.Equal(ReplyKeys, Json.Keys(reply));
        Assert.Equal(1, N(reply, "v"));
        Assert.False(reply.GetProperty("dry").GetBoolean());
        Assert.Equal(4, N(reply, "picked"));
        Assert.Equal(3, N(reply, "visit"));
        Assert.Equal(1, N(reply, "tagOnly"));
        Assert.Equal(4, N(reply, "sent"));
        Assert.Equal(2, N(reply, "created"));
        Assert.Equal(0, N(reply, "updated"));
        Assert.Equal(0, N(reply, "same"));
        Assert.Equal(1, N(reply, "noPhone"));
        Assert.Equal(1, N(reply, "rejected"));
        Assert.Equal(0, N(reply, "duplicate"));
        Assert.Equal(0, N(reply, "left"));
        Assert.False(reply.GetProperty("more").GetBoolean());

        var users = rig.Server.PostedUsers;
        Assert.Equal(new[] { "77", "1001" }, users.Select(u => u.GetProperty("chartNumber").GetString()).ToArray());
        Assert.Equal("[\"F/U\"]", users[0].GetProperty("tagNames").GetRawText());
        Assert.False(users[1].TryGetProperty("tagNames", out _));
        Assert.Single(rig.Server.PostCalls);
    }

    [Fact(DisplayName = "AC-9711.3 501명이면 첫 부르기는 앞 500명(Charts는 100명씩 다섯 번)·left 1·more 참, 다음 부르기는 남은 1명·more 거짓")]
    public void FiveHundredPerCall()
    {
        using var rig = new RevisitRig().Linked();
        for (var i = 0; i < 501; i++) rig.People.Add(RevisitFake.Person((10000 + i).ToString()));

        var first = rig.Push(RevisitRig.Payload());
        Assert.Equal(500, N(first, "picked"));
        Assert.Equal(500, N(first, "sent"));
        Assert.Equal(1, N(first, "left"));
        Assert.True(first.GetProperty("more").GetBoolean());
        Assert.Equal(500, rig.Server.PostedUsers.Count);
        Assert.Equal(5, rig.ChartsReads);
        Assert.All(rig.People.ChartsArgs, a => Assert.Equal(102, a.Count));
        Assert.Equal("10000", rig.People.ChartsArgs[0]["@c00"]);
        Assert.Equal("10099", rig.People.ChartsArgs[0]["@c99"]);
        Assert.Equal("202610310000", rig.People.ChartsArgs[0]["@until"]);

        var second = rig.Push(RevisitRig.Payload());
        Assert.Equal(1, N(second, "picked"));
        Assert.Equal(0, N(second, "left"));
        Assert.False(second.GetProperty("more").GetBoolean());
        var last = rig.People.ChartsArgs.Last();
        Assert.Equal("10500", last["@c00"]);
        Assert.Equal("", last["@c01"]);
        Assert.Equal("", last["@c99"]);

        var third = rig.Push(RevisitRig.Payload());
        Assert.Equal(0, N(third, "picked"));
        Assert.Equal(2, rig.Server.PostCalls.Count);
    }

    [Fact(DisplayName = "AC-9711.3 idempotency-key는 ssk-{pcTag}-{yyyyMMddHHmmss}-{번호}-{무작위 8}(64자 이하), 묶음마다 새로")]
    public void IdempotencyKeyPerBatch()
    {
        using var rig = new RevisitRig().Linked();
        for (var i = 0; i < 501; i++) rig.People.Add(RevisitFake.Person((10000 + i).ToString()));
        rig.Push(RevisitRig.Payload());
        rig.Push(RevisitRig.Payload());

        var keys = rig.Server.PostCalls.Select(c => c.Header("idempotency-key")!).ToList();
        Assert.Equal(2, keys.Count);
        Assert.NotEqual(keys[0], keys[1]);
        foreach (var key in keys)
        {
            Assert.Matches(new Regex(@"^ssk-0123456789abcdef-20261030090[0-9]{3}-[0-9]{1,9}-[0-9a-f]{8}\z"), key);
            Assert.True(key.Length <= 64);
        }
        Assert.Equal("ssk-0123456789abcdef-20261030090000-7-0000002a", RevisitCommands.IdempotencyKey(RevisitFake.PcTag, RevisitFake.Start, 7, "0000002a"));
    }

    [Fact(DisplayName = "AC-9711.3 한 PC에서 넣기는 하나씩: 잠금을 2분 안에 못 잡으면 E-REVISIT-BUSY(비트·리비짓 안 건드림), 끝나면 잠금을 놓는다")]
    public void OneAtATime()
    {
        using var rig = new RevisitRig().Linked();
        rig.People.Add(RevisitFake.Person("1001"));
        rig.Lock.Free = false;
        Assert.Equal("E-REVISIT-BUSY", rig.PushError(RevisitRig.Payload()));
        Assert.Equal(TimeSpan.FromMinutes(2), rig.Lock.Waits.Single());
        Assert.False(rig.BitTouched);

        rig.Lock.Free = true;
        rig.Push(RevisitRig.Payload());
        Assert.Equal(0, rig.Lock.Held);
        rig.Server.PostScript.Enqueue(FakeRevisitServer.Reply(400));
        rig.People.Add(RevisitFake.Person("1002"));
        Assert.Equal("E-REVISIT-FAILED", rig.PushError(RevisitRig.Payload()));
        Assert.Equal(0, rig.Lock.Held);
    }

    [Fact(DisplayName = "AC-9711.3 열쇠가 없으면 E-REVISIT-NOKEY(비트·리비짓 안 건드림)")]
    public void NeedsKey()
    {
        using var rig = new RevisitRig();
        rig.People.Add(RevisitFake.Person("1001"));
        Assert.Equal("E-REVISIT-NOKEY", rig.PushError(RevisitRig.Payload()));
        Assert.False(rig.BitTouched);
        Assert.Empty(rig.Server.Calls);
    }

    [Fact(DisplayName = "AC-9711.3 후보가 없으면 리비짓을 부르지 않고 0·more 거짓")]
    public void NothingToSend()
    {
        using var rig = new RevisitRig().Linked();
        var reply = rig.Push(RevisitRig.Payload());
        Assert.Equal(0, N(reply, "picked"));
        Assert.False(reply.GetProperty("more").GetBoolean());
        Assert.Empty(rig.Server.Calls);
        Assert.Equal(0, rig.ChartsReads);
    }

    // ── AC-9711.5 휴대폰 없음·안 받음 ─────────────────────────────

    [Fact(DisplayName = "AC-9711.5 휴대폰 없음·안 받음은 보내지 않고 세며 기록에 '못 보냄'(그때 내원일·꼬리표)으로 적고, 다시 읽어 그대로면 다시 세지 않는다")]
    public void UnsendableCountedOnce()
    {
        using var rig = new RevisitRig().Linked();
        rig.People.Add(RevisitFake.Person("1002", mobile: ""));
        rig.People.Add(RevisitFake.Person("1003", name: ""));
        var first = rig.Push(RevisitRig.Payload());
        Assert.Equal(1, N(first, "noPhone"));
        Assert.Equal(1, N(first, "rejected"));
        Assert.Empty(rig.Server.Calls);
        var charts = rig.SentFile().GetProperty("charts");
        Assert.Equal("x", charts.GetProperty("1002").GetProperty("k").GetString());
        Assert.Equal("20261030", charts.GetProperty("1002").GetProperty("d").GetString());
        Assert.Equal("20261030", charts.GetProperty("1002").GetProperty("s").GetString());

        // 같은 날 다시 부르면 이미 본 '못 보냄'은 후보가 아니다(되풀이 없음)
        var again = rig.Push(RevisitRig.Payload());
        Assert.Equal(0, N(again, "picked"));

        // 다음 날 다시 읽어 그대로 못 보내면 세지 않고 본 날만 바꾼다
        rig.NextDay();
        rig.People.Visits.Clear();
        var next = rig.Push(RevisitRig.Payload("open", "2026-10-31", "2026-10-31"));
        Assert.Equal(2, N(next, "picked"));
        Assert.Equal(0, N(next, "sent"));
        Assert.Equal(0, N(next, "noPhone"));
        Assert.Equal(0, N(next, "rejected"));
        Assert.Equal("20261031", rig.SentFile().GetProperty("charts").GetProperty("1002").GetProperty("s").GetString());

        // 번호를 넣으면 그때 보낸다
        rig.NextDay();
        rig.People.Rows["1002"] = RevisitFake.Person("1002");
        var fixedUp = rig.Push(RevisitRig.Payload("open", "2026-11-01", "2026-11-01"));
        Assert.Equal(1, N(fixedUp, "sent"));
        Assert.Equal(1, N(fixedUp, "created"));
        Assert.Equal(0, N(fixedUp, "rejected"));
        Assert.Equal("1002", rig.Server.PostedUsers.Single().GetProperty("chartNumber").GetString());
        Assert.Equal("s", rig.SentFile().GetProperty("charts").GetProperty("1002").GetProperty("k").GetString());
    }

    [Fact(DisplayName = "AC-9711.5 '못 보냄'이어도 꼬리표가 바뀌면 다시 읽고 다시 센다")]
    public void UnsendableRecountedWhenTagsChange()
    {
        using var rig = new RevisitRig().Linked();
        rig.People.Add(RevisitFake.Person("1002", mobile: ""));
        rig.Push(RevisitRig.Payload());
        var tagged = rig.Push(RevisitRig.Payload("open", "2026-10-29", "2026-10-30", false, new[] { "F/U" }, "{\"1002\":[0]}"));
        Assert.Equal(1, N(tagged, "picked"));
        Assert.Equal(1, N(tagged, "noPhone"));
        Assert.Equal("[\"F/U\"]", rig.SentFile().GetProperty("charts").GetProperty("1002").GetProperty("t").GetRawText());
    }

    [Fact(DisplayName = "AC-9711.5 비트에 사람 줄이 없는 후보는 rejected로 세고 '못 보냄'으로 적는다")]
    public void MissingPersonRejected()
    {
        using var rig = new RevisitRig().Linked();
        var reply = rig.Push(RevisitRig.Payload("open", null, null, false, new[] { "F/U" }, "{\"404\":[0]}"));
        Assert.Equal(1, N(reply, "rejected"));
        Assert.Equal("x", rig.SentFile().GetProperty("charts").GetProperty("404").GetProperty("k").GetString());
        Assert.Empty(rig.Server.Calls);
    }

    // ── AC-9711.7 숫자 셈 · 기록 ─────────────────────────────────

    [Fact(DisplayName = "AC-9711.7 completed: created·updated·duplicate는 리비짓 값, rejected = 도우미가 뺀 수 + invalid + skipped, same = max(0, 보낸 수 − created − updated − invalid − skipped)")]
    public void CountsFromRevisit()
    {
        using var rig = new RevisitRig().Linked();
        for (var i = 1; i <= 6; i++) rig.People.Add(RevisitFake.Person("100" + i));
        rig.People.Add(RevisitFake.Person("1007", mobile: "0212345678"));
        rig.People.Add(RevisitFake.Person("1008", rrn7: ""));
        rig.Server.Counts = n => "\"createdCount\":2,\"updatedCount\":1,\"duplicateCount\":1,\"invalidCount\":1,\"skippedCount\":1";

        var reply = rig.Push(RevisitRig.Payload());
        Assert.Equal(8, N(reply, "sent"));
        Assert.Equal(2, N(reply, "created"));
        Assert.Equal(1, N(reply, "updated"));
        Assert.Equal(1, N(reply, "duplicate"));
        Assert.Equal(3, N(reply, "rejected"));
        Assert.Equal(1, N(reply, "noPhone"));
        Assert.Equal(1, N(reply, "same"));

        rig.Server.Counts = n => "\"createdCount\":5,\"updatedCount\":5,\"duplicateCount\":0,\"invalidCount\":0,\"skippedCount\":0";
        rig.People.Add(RevisitFake.Person("1009"));
        Assert.Equal(0, N(rig.Push(RevisitRig.Payload()), "same"));
    }

    [Fact(DisplayName = "AC-9711.7 묶음이 끝나면 보낸 분 모두를 '보냄'(마지막 내원일·꼬리표·보낸 날)으로 적고, 같은 날 다시 부르면 고르지 않는다")]
    public void WritesSentRecord()
    {
        using var rig = new RevisitRig().Linked();
        rig.People.Add(RevisitFake.Person("1001", visit: "202610291400"), "20261029");
        rig.Push(RevisitRig.Payload("open", "2026-10-29", "2026-10-30", false, new[] { "F/U", "정기주사" }, "{\"1001\":[0,1]}"));

        var entry = rig.SentFile().GetProperty("charts").GetProperty("1001");
        Assert.Equal("20261029", entry.GetProperty("d").GetString());
        Assert.Equal("[\"F/U\",\"정기주사\"]", entry.GetProperty("t").GetRawText());
        Assert.Equal("20261030", entry.GetProperty("s").GetString());
        Assert.Equal("s", entry.GetProperty("k").GetString());
        Assert.Equal(0, N(rig.Push(RevisitRig.Payload("open", "2026-10-29", "2026-10-30", true, new[] { "정기주사", "F/U" }, "{\"1001\":[0,1]}")), "picked"));

        // 꼬리표가 떨어지면 tagNames []로 다시 보낸다
        rig.Push(RevisitRig.Payload("open", "2026-10-29", "2026-10-30", false, new[] { "F/U" }, "{}"));
        Assert.Equal("[]", rig.Server.PostedUsers.Last().GetProperty("tagNames").GetRawText());
        Assert.Equal("[]", rig.SentFile().GetProperty("charts").GetProperty("1001").GetProperty("t").GetRawText());
    }

    [Theory(DisplayName = "AC-9711.7 묶음이 failed·시간 넘음·연결 안 됨·열쇠 오류면 기록에 적지 않는다(다음에 다시 후보)")]
    [InlineData("failed", "E-REVISIT-FAILED")]
    [InlineData("timeout", "E-REVISIT-TIMEOUT")]
    [InlineData("net", "E-REVISIT-NET")]
    [InlineData("key", "E-REVISIT-KEY")]
    public void FailureWritesNothing(string how, string code)
    {
        using var rig = new RevisitRig().Linked();
        rig.People.Add(RevisitFake.Person("1001"));
        rig.People.Add(RevisitFake.Person("1002", mobile: ""));
        if (how == "failed") rig.Server.FinalStatus = "failed";
        if (how == "timeout") rig.Server.PollsUntilDone = int.MaxValue;
        if (how == "net") for (var i = 0; i < 4; i++) rig.Server.PostScript.Enqueue(FakeRevisitServer.Cut);
        if (how == "key") rig.Server.TokenScript.Enqueue(FakeRevisitServer.Reply(401));

        Assert.Equal(code, rig.PushError(RevisitRig.Payload()));
        Assert.False(System.IO.File.Exists(rig.Sent.FilePath));
        Assert.Equal((RevisitCommands.Push, (string?)code), rig.Log.Last());

        rig.Server.FinalStatus = "completed";
        rig.Server.PollsUntilDone = 1;
        var dry = rig.Push(RevisitRig.Payload("open", "2026-10-29", "2026-10-30", true));
        Assert.Equal(2, N(dry, "picked"));
    }
}
