using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using Precheck.Core.Bit;
using Precheck.Core.Protocol;
using Precheck.Core.Revisit;
using Precheck.Core.Tests.Bit;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Revisit;

/// <summary>
/// 개인정보 울타리(spec revisit-sync AC-9711.4 SQL·AC-9713.5 기록 줄·AC-9719.3 그 PC에 남는 것). 가짜 값만 쓴다.
/// </summary>
public class RevisitPrivacyTests
{
    private const string OtherName = "가상환자02";
    private const string OtherMobile = "01080005678";
    private const string OtherRrn7 = "8505052";

    // ── SQL 글자 ───────────────────────────────────────────────

    [Fact(DisplayName = "AC-9711.4 RevisitSql: 주민번호는 LEFT(b.PbsResNum,7) 꼴로만 읽고 주소·집 전화·메모 칸이 없다")]
    public void SqlReadsOnlyFirstSeven()
    {
        Assert.Equal(2, RevisitSql.All.Count);
        foreach (var sql in RevisitSql.All)
        {
            var all = Regex.Matches(sql, "PbsResNum").Count;
            var masked = Regex.Matches(sql, @"LEFT\(b\.PbsResNum, ?7\)").Count;
            Assert.Equal(all, masked);
            foreach (var banned in new[] { "PhnNum", "Adr", "Addr", "Zip", "Cmt", "Mem", "Eml", "Mail" }) Assert.DoesNotContain(banned, sql);
            Assert.DoesNotContain("\r", sql);
        }
        Assert.Single(Regex.Matches(RevisitSql.ChartsSql, @"LEFT\(b\.PbsResNum, ?7\)"));
        Assert.DoesNotContain("PbsResNum", RevisitSql.VisitsSql);
        Assert.Contains("PbsCelPhn", RevisitSql.ChartsSql);
    }

    [Fact(DisplayName = "AC-9711.9 Charts는 비트 차트번호(char 14 오른쪽 맞춤, 앞 빈칸)를 LTRIM(RTRIM())으로 떼어 차트 칸과 견준다 — 그냥 b.PbsChtNum IN (…)·빈 차트 RTRIM만 거르기는 없다, 마지막 접수 잇기 c.OcmChtNum=b.PbsChtNum은 그대로")]
    public void ChartsMatchTrimmedChartNumbers()
    {
        var sql = RevisitSql.ChartsSql;
        Assert.Single(Regex.Matches(sql, @"LTRIM\(RTRIM\(b\.PbsChtNum\)\) IN \("));
        Assert.Contains("WHERE LTRIM(RTRIM(b.PbsChtNum))<>'' AND LTRIM(RTRIM(b.PbsChtNum)) IN (", sql);
        Assert.DoesNotMatch(@"(?<!LTRIM\(RTRIM\()b\.PbsChtNum\)? IN \(", sql);
        Assert.DoesNotContain("WHERE RTRIM(b.PbsChtNum)<>''", sql);
        Assert.Contains("c.OcmChtNum=b.PbsChtNum", sql);
        Assert.Equal(RevisitSql.ChartSlots + 2, RevisitSql.ParametersOf(sql).Count);
    }

    [Fact(DisplayName = "AC-9711.4 RevisitSql 허용 목록: SELECT 하나·쓰기 낱말 없음·정해 둔 매개변수(글자·길이)만, 다른 글자는 E-BIT-READ-FAILED")]
    public void SqlAllowList()
    {
        Assert.Equal(new[] { "@from", "@toNext", "@hospital" }, RevisitSql.ParametersOf(RevisitSql.VisitsSql).Select(p => p.Name).ToArray());
        var charts = RevisitSql.ParametersOf(RevisitSql.ChartsSql).Select(p => p.Name).ToList();
        Assert.Equal(102, charts.Count);
        Assert.Equal("@c00", charts[0]);
        Assert.Equal("@c99", charts[99]);
        Assert.Equal(new[] { "@until", "@hospital" }, charts.Skip(100).ToArray());
        Assert.True(RevisitSql.IsAllowed(RevisitSql.ChartsSql));
        Assert.False(RevisitSql.IsAllowed(RevisitSql.ChartsSql + " "));
        Assert.False(RevisitSql.IsAllowed(null));

        var good = new Dictionary<string, object?> { ["@from"] = "202610290000", ["@toNext"] = "202610310000", ["@hospital"] = Synthetic.Scope };
        RevisitSql.Require(RevisitSql.VisitsSql, good);
        foreach (var bad in new[]
        {
            new Dictionary<string, object?> { ["@from"] = "202610290000", ["@toNext"] = "202610310000" },
            new Dictionary<string, object?> { ["@from"] = "2026102900000", ["@toNext"] = "202610310000", ["@hospital"] = Synthetic.Scope },
            new Dictionary<string, object?> { ["@from"] = 20261029, ["@toNext"] = "202610310000", ["@hospital"] = Synthetic.Scope },
            new Dictionary<string, object?> { ["@from"] = "202610290000", ["@toNext"] = "202610310000", ["@hospital"] = Synthetic.Scope, ["@x"] = "1" },
        })
        {
            Assert.Equal(BitErrors.ReadFailed, Assert.Throws<BitException>(() => RevisitSql.Require(RevisitSql.VisitsSql, bad)).Code);
        }
        Assert.Throws<BitException>(() => RevisitSql.Require("SELECT 1", new Dictionary<string, object?>()));
    }

    // ── AC-9713.5 기록 줄 ──────────────────────────────────────

    [Fact(DisplayName = "AC-9713.5 기록 줄에는 명령 이름·오류 번호만(이름·전화·주민번호·차트번호·꼬리표·열쇠·토큰·리비짓 답 몸통 없음)")]
    public void LogHasNamesAndCodesOnly()
    {
        using var rig = new RevisitRig();
        rig.People.Add(RevisitFake.Person("1001"));
        rig.People.Add(RevisitFake.Person("1002", name: OtherName, mobile: OtherMobile, rrn7: OtherRrn7));
        rig.Send(RevisitCommands.Status, "{}");
        rig.Send(RevisitCommands.Link, "{}");
        rig.Send(RevisitCommands.Ping, "{}");
        rig.Push(RevisitRig.Payload("open", "2026-10-29", "2026-10-30", true, new[] { "정기주사" }, "{\"1001\":[0]}"));
        rig.Push(RevisitRig.Payload("open", "2026-10-29", "2026-10-30", false, new[] { "정기주사" }, "{\"1001\":[0]}"));
        rig.Server.PostScript.Enqueue(FakeRevisitServer.Reply(400, "{\"message\":\"가상환자01 010-9000-1234 FAKE-TOKEN-9\"}"));
        rig.People.Add(RevisitFake.Person("1003"));
        rig.PushError(RevisitRig.Payload());

        var names = new HashSet<string?> { RevisitCommands.Status, RevisitCommands.Link, RevisitCommands.Ping, RevisitCommands.Push };
        Assert.Equal(6, rig.Log.Count);
        foreach (var (name, code) in rig.Log)
        {
            Assert.Contains(name, names);
            Assert.True(code == null || ErrorCodes.IsCode(code), code);
        }
        Assert.Equal("E-REVISIT-FAILED", rig.Log.Last().Code);
    }

    [Fact(DisplayName = "AC-9713.5 웹으로 가는 답(status·link·ping·push 조각·오류)에는 이름·전화·주민번호·차트번호·꼬리표·열쇠·토큰이 없다")]
    public void RepliesCarryNumbersOnly()
    {
        using var rig = new RevisitRig();
        rig.People.Add(RevisitFake.Person("100123"));
        rig.People.Add(RevisitFake.Person("100456", name: OtherName, mobile: "", rrn7: OtherRrn7));
        rig.Send(RevisitCommands.Link, "{}");
        rig.Send(RevisitCommands.Status, "{}");
        rig.Send(RevisitCommands.Ping, "{}");
        rig.Push(RevisitRig.Payload("open", "2026-10-29", "2026-10-30", false, new[] { "정기주사" }, "{\"100123\":[0]}"));
        rig.Server.FinalStatus = "failed";
        rig.People.Add(RevisitFake.Person("100789"));
        rig.PushError(RevisitRig.Payload());

        var text = rig.AllReplies.ToString();
        foreach (var secret in new[]
        {
            RevisitFake.Name, OtherName, RevisitFake.Mobile, "010-9000-1234", OtherMobile, RevisitFake.Rrn7, "900101-1", OtherRrn7,
            "100123", "100456", "100789", "정기주사", RevisitFake.ClientId, RevisitFake.Secret, "FAKE-TOKEN", "job-",
        })
        {
            Assert.DoesNotContain(secret, text);
        }
    }

    [Fact(DisplayName = "AC-9713.5 리비짓 오류·예외 글에는 번호만(답 몸통·주소·토큰 없음)")]
    public void ExceptionsCarryCodesOnly()
    {
        var clock = new FakeRevisitClock();
        var server = new FakeRevisitServer(clock);
        var api = new RevisitApi(server, clock, new FakeRevisitDelay(clock));
        server.PostScript.Enqueue(FakeRevisitServer.Reply(409, "{\"message\":\"가상환자01\"}"));
        var e = Assert.Throws<RevisitException>(() => api.Submit(RevisitFake.Credentials, "{\"users\":[]}", "ssk-x-1"));
        Assert.Equal("E-REVISIT-FAILED", e.Message);
        Assert.Null(e.InnerException);
        Assert.Equal("E-REVISIT-FAILED", e.ToString().Split(new[] { '\r', '\n' })[0].Split(':').Last().Trim());
    }

    // ── AC-9719.3 그 PC에 남는 것 ──────────────────────────────

    [Fact(DisplayName = "AC-9719.3 넣기가 끝나면 그 PC에 새로 남는 것은 revisit-sent.dat(차트번호·마지막 내원일·꼬리표·보낸 날·보냄/못 보냄)뿐")]
    public void OnlySentRecordStays()
    {
        using var rig = new RevisitRig().Linked();
        var before = Directory.GetFiles(rig.Bit.Folder).Select(Path.GetFileName).ToList();
        rig.People.Add(RevisitFake.Person("1001"));
        rig.People.Add(RevisitFake.Person("1002", name: OtherName, mobile: "", rrn7: OtherRrn7));
        rig.Push(RevisitRig.Payload("open", "2026-10-29", "2026-10-30", false, new[] { "정기주사" }, "{\"1001\":[0]}"));
        rig.People.Add(RevisitFake.Person("1003"));
        rig.Push(RevisitRig.Payload());

        var added = Directory.GetFiles(rig.Bit.Folder).Select(Path.GetFileName).Except(before).OrderBy(n => n).ToArray();
        Assert.Equal(new[] { "revisit-sent.dat", "revisit-sent.dat.bak" }, added);

        var file = rig.SentFile();
        Assert.Equal(new[] { "v", "hospital", "charts" }, Json.Keys(file));
        foreach (var entry in file.GetProperty("charts").EnumerateObject())
        {
            Assert.Matches(new Regex(@"^[0-9]{1,20}\z"), entry.Name);
            Assert.Equal(new[] { "d", "t", "s", "k" }, Json.Keys(entry.Value));
        }
        var clear = file.GetRawText();
        foreach (var secret in new[] { RevisitFake.Name, OtherName, RevisitFake.Mobile, "010-9000", RevisitFake.Rrn7, OtherRrn7, "900101", "1990-01-01", "19900101", RevisitFake.Secret })
        {
            Assert.DoesNotContain(secret, clear);
        }
        Assert.DoesNotContain("정기주사", Encoding.UTF8.GetString(File.ReadAllBytes(rig.Sent.FilePath)));
    }

    [Fact(DisplayName = "AC-9719.3 revisit-sent.dat은 16MB 이하: 넘으면 가장 오래 보낸 것부터 지운다")]
    public void SentStoreSizeLimit()
    {
        using var rig = new RevisitRig();
        Assert.Equal(16 * 1024 * 1024, RevisitSentStore.DefaultMaxBytes);
        var store = new RevisitSentStore(rig.Bit.Folder, rig.Bit.Protector, 4096);
        var sent = new RevisitSent { Hospital = RevisitFake.Hospital };
        for (var i = 0; i < 200; i++)
        {
            var day = new DateTime(2026, 1, 1).AddDays(i).ToString("yyyyMMdd");
            sent.Charts[(5000 + i).ToString()] = new RevisitSentEntry { Day = day, Sent = day, Ok = i % 2 == 0, Tags = new List<string> { "F/U" } };
        }
        store.Save(sent);
        Assert.True(new FileInfo(store.FilePath).Length <= 4096);
        var kept = store.Load();
        Assert.Equal(RevisitFake.Hospital, kept.Hospital);
        Assert.InRange(kept.Charts.Count, 10, 199);
        Assert.Contains("5199", kept.Charts.Keys);
        Assert.DoesNotContain("5000", kept.Charts.Keys);
        var oldestKept = kept.Charts.Values.Min(v => v.Sent);
        Assert.All(sent.Charts.Where(p => !kept.Charts.ContainsKey(p.Key)), p => Assert.True(string.CompareOrdinal(p.Value.Sent, oldestKept) <= 0));
    }

    [Fact(DisplayName = "AC-9719.3 revisit-sent.dat이 깨졌으면 빈 기록으로 보고(이름을 바꿔 둠) 도우미가 죽지 않는다")]
    public void SentStoreBroken()
    {
        using var rig = new RevisitRig().Linked();
        Directory.CreateDirectory(rig.Bit.Folder);
        File.WriteAllBytes(rig.Sent.FilePath, Encoding.ASCII.GetBytes("PRECHECK-STORE-1\nnot json"));
        var empty = rig.Sent.Load();
        Assert.Null(empty.Hospital);
        Assert.Empty(empty.Charts);
        rig.People.Add(RevisitFake.Person("1001"));
        Assert.Equal(1, rig.Push(RevisitRig.Payload()).GetProperty("created").GetInt32());
        Assert.Contains(Directory.GetFiles(rig.Bit.Folder), f => Path.GetFileName(f).StartsWith("revisit-sent.dat.broken", StringComparison.Ordinal));
    }
}
