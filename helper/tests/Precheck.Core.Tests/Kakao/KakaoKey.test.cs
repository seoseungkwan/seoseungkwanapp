using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using Precheck.Core.Kakao;
using Precheck.Core.Tests.Protocol;
using Precheck.Core.Tests.Revisit;
using Xunit;

namespace Precheck.Core.Tests.Kakao;

/// <summary>열쇠 창 논리 · kakao-key.dat · status · link(spec kakao-alimtalk AC-11313.1, design.md 3-5·3-6). 값은 모두 지어낸 것이다.</summary>
public class KakaoKeyTests
{
    private static readonly Func<SolapiCredentials, KakaoTestResult> Good = _ => KakaoTestResult.Success(RevisitFake.Start, 24000);

    private static readonly string[] LinkKeys = { "v", "kind", "do", "linked", "saved", "pcTag", "sender", "test", "sentToday" };

    private static void Same(JsonElement reply, bool linked, bool? saved)
    {
        Assert.Equal(saved.HasValue ? LinkKeys : LinkKeys.Where(k => k != "saved").ToArray(), Json.Keys(reply));
        Assert.Equal(linked, reply.GetProperty("linked").GetBoolean());
        if (saved.HasValue) Assert.Equal(saved.Value, reply.GetProperty("saved").GetBoolean());
        Assert.Equal(linked ? KakaoFake.PcTag : null, reply.GetProperty("pcTag").GetString());
        Assert.Equal(linked ? KakaoFake.SenderMask : null, reply.GetProperty("sender").GetString());
        Assert.Equal(linked ? KakaoFake.TestMask : null, reply.GetProperty("test").GetString());
        Assert.Equal(0, reply.GetProperty("sentToday").GetInt32());
    }

    // ── 창 논리 ────────────────────────────────────────────────

    [Fact(DisplayName = "AC-11313.1 창: 칸 넷(앞뒤 빈칸·줄표 뗌)을 채우고 [시험]이 된 뒤에만 [저장]된다")]
    public void SaveOnlyAfterTest()
    {
        var form = new KakaoKeyForm();
        Assert.False(form.CanTest);
        Assert.Equal(KakaoPrompt.Untested, form.StatusLine);

        form = FakeKakaoWindow.Filled();
        Assert.Equal((KakaoFake.ApiKey, KakaoFake.Secret, KakaoFake.Sender, KakaoFake.Test), (form.ApiKey, form.Secret, form.Sender, form.Test));
        Assert.True(form.CanTest);
        Assert.False(form.CanSave);
        Assert.Throws<InvalidOperationException>(() => form.Save());

        Assert.True(form.Try(Good).Ok);
        Assert.True(form.CanSave);
        Assert.Equal("✓ 솔라피에 연결됐어요 — 남은 돈 24,000원 (09:00)", form.StatusLine);
        var saved = form.Save();
        Assert.True(saved.Saved);
        Assert.Equal((KakaoFake.ApiKey, KakaoFake.Secret, KakaoFake.Sender, KakaoFake.Test), (saved.ApiKey, saved.Secret, saved.Sender, saved.Test));
        Assert.Equal(RevisitFake.Start, saved.TestedAt);
    }

    [Fact(DisplayName = "AC-11313.1 어느 칸이든 바꾸면 시험 결과가 지워져 [저장]이 다시 막힌다")]
    public void EditClearsTest()
    {
        foreach (var edit in new Action<KakaoKeyForm>[]
        {
            f => f.SetApiKey(KakaoFake.ApiKey + "x"), f => f.SetSecret(KakaoFake.Secret + "x"), f => f.SetSender("0510001106"), f => f.SetTest("01090001235"),
        })
        {
            var form = FakeKakaoWindow.Filled();
            form.Try(Good);
            Assert.True(form.CanSave);
            edit(form);
            Assert.False(form.CanSave);
            Assert.Null(form.Result);
        }
    }

    [Theory(DisplayName = "AC-11313.1 시험 번호는 휴대폰 꼴(01X 10~11자리)만, 틀리면 [시험]도 막힌다")]
    [InlineData("010-9000-1234", true)]
    [InlineData("01090001234", true)]
    [InlineData("010 9000 1234", true)]
    [InlineData("011-900-1234", true)]
    [InlineData("051-000-1105", false)]
    [InlineData("1588-0000", false)]
    [InlineData("0109000123", true)]
    [InlineData("010900012", false)]
    [InlineData("010900012345", false)]
    [InlineData("012-9000-1234", false)]
    [InlineData("+82-10-9000-1234", false)]
    [InlineData("010-9000-1234, 010-9000-1235", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void TestNumberShape(string? text, bool ok)
    {
        var form = FakeKakaoWindow.Filled();
        form.SetTest(text);
        Assert.Equal(ok, form.CanTest);
        var calls = 0;
        form.Try(c => { calls++; return Good(c); });
        Assert.Equal(ok ? 1 : 0, calls);
        Assert.Equal(ok, form.CanSave);
        if (!ok) Assert.Equal(KakaoPrompt.Incomplete, form.StatusLine);
    }

    [Theory(DisplayName = "AC-11313.1 보내는 번호는 국내 번호 꼴(비우면 카톡만, AC-11323.2), 열쇠 칸은 보이는 영문·숫자 글자만")]
    [InlineData("051-000-1105", true)]
    [InlineData("02-000-1105", true)]
    [InlineData("1588-0000", true)]
    [InlineData("010-9000-1234", true)]
    [InlineData("000-1105", false)]
    [InlineData("051-000-1105a", false)]
    [InlineData("", true)]
    [InlineData(" - ", true)]
    public void SenderShape(string text, bool ok)
    {
        var form = FakeKakaoWindow.Filled();
        form.SetSender(text);
        Assert.Equal(ok, form.CanTest);

        form = FakeKakaoWindow.Filled();
        foreach (var bad in new[] { "", "FAKE KEY", "FAKE,KEY", "열쇠", new string('A', KakaoKeyForm.MaxKey + 1) })
        {
            form.SetApiKey(bad);
            Assert.False(form.CanTest);
            form.SetApiKey(KakaoFake.ApiKey);
            form.SetSecret(bad);
            Assert.False(form.CanTest);
            form.SetSecret(KakaoFake.Secret);
            Assert.True(form.CanTest);
        }
    }

    [Fact(DisplayName = "AC-11313.1 시험 실패 글은 번호마다 다르고 열쇠·번호를 싣지 않는다, 창은 10분")]
    public void FailureLines()
    {
        var form = FakeKakaoWindow.Filled();
        var lines = new[] { "E-KAKAO-KEY", "E-KAKAO-NET", "E-KAKAO-FAILED" }.Select(code =>
        {
            Assert.False(form.Try(_ => KakaoTestResult.Failure(code)).Ok);
            Assert.False(form.CanSave);
            return form.StatusLine;
        }).ToList();
        Assert.Equal(3, lines.Distinct().Count());
        Assert.All(lines, line => Assert.StartsWith("✗ ", line));
        Assert.DoesNotContain(KakaoFake.ApiKey, string.Concat(lines));
        Assert.Equal(TimeSpan.FromMinutes(10), KakaoPrompt.Timeout);
        // 솔라피 열쇠 허용 IP(2026-11부터 문자 보내는 열쇠에 꼭 있어야 함)를 창이 알려 준다
        Assert.Contains("허용 IP", KakaoPrompt.Intro);
    }

    // ── AC-11323.2 카톡만 보내는 열쇠 ───────────────────────────

    [Fact(DisplayName = "AC-11323.2 보내는 번호를 비우고 [시험] · [저장]하면 카톡만 보내는 열쇠로 저장되고 status · link의 sender는 null이다")]
    public void TalkOnlyKeySaves()
    {
        using var rig = new KakaoRig();
        rig.Window.Answer = test =>
        {
            var form = FakeKakaoWindow.Filled();
            form.SetSender("");
            Assert.True(form.CanTest);
            Assert.False(form.CanSave);
            form.Try(test);
            return form.Save();
        };
        foreach (var reply in new[] { rig.Run("{\"do\":\"link\"}"), rig.Run("{\"do\":\"status\"}") })
        {
            Assert.True(reply.GetProperty("linked").GetBoolean());
            Assert.Equal(JsonValueKind.Null, reply.GetProperty("sender").ValueKind);
            Assert.Equal(KakaoFake.TestMask, reply.GetProperty("test").GetString());
        }
        Assert.Contains("\"sender\":\"\"", rig.FileOf(rig.Keys.FilePath).GetRawText());
        Assert.Equal("", rig.Keys.Load()!.Sender);
    }

    [Fact(DisplayName = "AC-11323.2 보내는 번호를 비워도 시험 번호는 꼭 있어야 한다(휴대폰 꼴), 글은 비워 둘 수 있음을 알려 준다")]
    public void TestNumberStillNeeded()
    {
        foreach (var number in new[] { "", "051-000-1105" })
        {
            var form = FakeKakaoWindow.Filled();
            form.SetSender("");
            form.SetTest(number);
            Assert.False(form.CanTest);
            form.Try(Good);
            Assert.False(form.CanSave);
            Assert.Equal(KakaoPrompt.Incomplete, form.StatusLine);
        }
        Assert.False(KakaoKeyStore.IsValid(new KakaoKey { ApiKey = KakaoFake.ApiKey, Secret = KakaoFake.Secret, Sender = "", Test = "", PcTag = KakaoFake.PcTag, TestedAt = "2026-10-29T18:00:00+09:00" }));
        Assert.Equal("솔라피의 API Key 화면에서 만든 열쇠 두 개와 보내는 번호 · 시험 번호를 넣어 주세요. 열쇠는 이 PC에만 잠가 두고 웹앱 · 서버로 보내지 않아요.\n"
            + "카톡만 보낼 열쇠면 보내는 번호를 비워 두세요. 문자까지 보낼 열쇠면 허용 IP에 이 PC 인터넷 주소를 꼭 넣어 주세요.", KakaoPrompt.Intro);
        Assert.Equal("보내는 번호 (문자까지 보낼 때만)", KakaoPrompt.SenderLabel);
        Assert.DoesNotContain("네 개", KakaoPrompt.Incomplete);
    }

    [Fact(DisplayName = "AC-11323.2 전에 저장한 열쇠 파일(v:1, 보내는 번호 있음)은 그대로 읽히고, 보내는 번호 칸이 없거나 꼴이 틀린 파일은 열쇠 없음이다")]
    public void OldKeyFileReads()
    {
        using var rig = new KakaoRig();
        void Write(string sender)
        {
            var clear = "{\"v\":1,\"apiKey\":\"" + KakaoFake.ApiKey + "\",\"secret\":\"" + KakaoFake.Secret + "\"," + sender + "\"test\":\"" + KakaoFake.Test
                + "\",\"pcTag\":\"" + KakaoFake.PcTag + "\",\"testedAt\":\"2026-10-29T18:00:00+09:00\"}";
            Directory.CreateDirectory(rig.Bit.Folder);
            File.WriteAllBytes(rig.Keys.FilePath, Encoding.ASCII.GetBytes("PRECHECK-STORE-1\n").Concat(rig.Bit.Protector.Protect(Encoding.UTF8.GetBytes(clear))).ToArray());
        }

        Write("\"sender\":\"" + KakaoFake.Sender + "\",");
        var old = rig.Keys.Load()!;
        Assert.Equal((KakaoFake.ApiKey, KakaoFake.Secret, KakaoFake.Sender, KakaoFake.Test, KakaoFake.PcTag), (old.ApiKey, old.Secret, old.Sender, old.Test, old.PcTag));
        Same(rig.Run("{\"do\":\"status\"}"), true, null);
        Assert.Equal("SMS", rig.Send().GetProperty("type").GetString());

        foreach (var broken in new[] { "", "\"sender\":\"12\",", "\"sender\":null," })
        {
            Write(broken);
            Assert.Null(rig.Keys.Load());
        }
    }

    // ── link · status · kakao-key.dat ──────────────────────────

    [Fact(DisplayName = "AC-11313.1 link [저장]: kakao-key.dat(머리 + 암호화)에만 쓰고 답은 가린 번호·이 PC 표시뿐이다")]
    public void LinkSaves()
    {
        using var rig = new KakaoRig(registered: false);
        Same(rig.Run("{\"do\":\"status\"}"), false, null);
        Same(rig.Run("{\"do\":\"link\"}"), true, true);
        Same(rig.Run("{\"do\":\"status\"}"), true, null);

        Assert.Equal(new[] { TimeSpan.FromMinutes(10) }, rig.Window.Timeouts);
        Assert.Equal(("GET", "https://api.solapi.com/cash/v1/balance"), (rig.Solapi.Calls.Single().Method, rig.Solapi.Calls.Single().Url));
        Assert.Equal("kakao-key.dat", Path.GetFileName(rig.Keys.FilePath));
        Assert.Equal("Kakao.key.v1", Encoding.UTF8.GetString(KakaoKeyStore.EntropyBytes));
        Assert.Equal("{\"v\":1,\"apiKey\":\"" + KakaoFake.ApiKey + "\",\"secret\":\"" + KakaoFake.Secret + "\",\"sender\":\"" + KakaoFake.Sender + "\",\"test\":\""
            + KakaoFake.Test + "\",\"pcTag\":\"" + KakaoFake.PcTag + "\",\"testedAt\":\"2026-10-30T09:00:00+09:00\"}", rig.FileOf(rig.Keys.FilePath).GetRawText());
        Assert.False(rig.BitTouched);
    }

    [Fact(DisplayName = "AC-11313.1 link [취소]·시험 실패·시험 없는 결과면 saved:false이고 있던 열쇠는 그대로다")]
    public void LinkCancelled()
    {
        using var rig = new KakaoRig();
        rig.Window.Answer = _ => KakaoWindowResult.Cancelled;
        Same(rig.Run("{\"do\":\"link\"}"), false, false);
        Assert.False(File.Exists(rig.Keys.FilePath));

        rig.Linked();
        var before = File.ReadAllBytes(rig.Keys.FilePath);
        Same(rig.Run("{\"do\":\"link\"}"), true, false);
        rig.Window.Answer = null;
        rig.Solapi.BalanceScript.Enqueue(FakeSolapi.Error(403, "InvalidAPIKey"));
        Same(rig.Run("{\"do\":\"link\"}"), true, false);
        // 창이 시험 없이·틀린 시험 번호로 저장이라 해도 쓰지 않는다
        rig.Window.Answer = _ => new KakaoWindowResult { Saved = true, ApiKey = "NEWKEY", Secret = "NEWSECRET", Sender = KakaoFake.Sender, Test = KakaoFake.Test };
        Same(rig.Run("{\"do\":\"link\"}"), true, false);
        rig.Window.Answer = _ => new KakaoWindowResult { Saved = true, ApiKey = "NEWKEY", Secret = "NEWSECRET", Sender = KakaoFake.Sender, Test = "0510001105", TestedAt = RevisitFake.Start };
        Same(rig.Run("{\"do\":\"link\"}"), true, false);
        Assert.Equal(before, File.ReadAllBytes(rig.Keys.FilePath));
    }

    [Fact(DisplayName = "AC-11313.1 [열쇠 바꾸기]는 이 PC 표시를 그대로 두고 새 값으로 보낸다")]
    public void RelinkKeepsPcTag()
    {
        using var rig = new KakaoRig();
        rig.Keys.Save(KakaoFake.Key("fedcba9876543210"));
        rig.Window.Answer = test =>
        {
            var form = FakeKakaoWindow.Filled();
            form.SetTest("010-9000-5678");
            form.Try(test);
            return form.Save();
        };
        var reply = rig.Run("{\"do\":\"link\"}");
        Assert.Equal("fedcba9876543210", reply.GetProperty("pcTag").GetString());
        Assert.Equal("010-****-5678", reply.GetProperty("test").GetString());
        rig.Send();
        Assert.Equal("01090005678", rig.Posted.GetProperty("to").GetString());
    }

    [Fact(DisplayName = "AC-11313.1 깨진·다른 PC의 열쇠 파일은 열쇠 없음으로 보고 지우지 않고 옆에 둔다")]
    public void BrokenKeyFile()
    {
        using var rig = new KakaoRig().Linked();
        File.WriteAllText(rig.Keys.FilePath, "PRECHECK-STORE-1\nnot-a-cipher");
        Same(rig.Run("{\"do\":\"status\"}"), false, null);
        Assert.False(File.Exists(rig.Keys.FilePath));
        Assert.NotEmpty(Directory.GetFiles(rig.Bit.Folder, "kakao-key.dat*"));
        Same(rig.Run("{\"do\":\"link\"}"), true, true);
    }
}
