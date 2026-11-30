using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using Precheck.Core.Protocol;
using Precheck.Core.Revisit;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Revisit;

/// <summary>
/// 리비짓 열쇠(spec revisit-sync AC-9713.2~9713.4, design.md 4-6·9절): 병원 번호 읽기·창 논리(RevisitKeyForm)·revisit-key.dat·
/// revisit.link·revisit.status·revisit.ping. 열쇠 값은 모두 지어낸 것이다.
/// </summary>
public class RevisitKeyTests
{
    private static readonly Regex TimeShape = new Regex(@"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\+09:00\z");

    // ── AC-9713.2 병원 번호 · 창 논리 ───────────────────────────

    [Theory(DisplayName = "AC-9713.2 병원 번호는 Client ID ^hospital-([1-9][0-9]{0,9})- 의 숫자(int 안), 아니면 못 읽음")]
    [InlineData("hospital-4321-FAKEclient", 4321)]
    [InlineData("hospital-1-x", 1)]
    [InlineData("hospital-2147483647-x", 2147483647)]
    [InlineData("hospital-2147483648-x", null)]
    [InlineData("hospital-12345678901-x", null)]
    [InlineData("hospital-0-x", null)]
    [InlineData("hospital-0123-x", null)]
    [InlineData("hospital-4321", null)]
    [InlineData("Hospital-4321-x", null)]
    [InlineData("clinic-4321-x", null)]
    [InlineData("", null)]
    [InlineData(null, null)]
    public void HospitalFromClientId(string? clientId, int? hospital)
    {
        Assert.Equal(hospital, RevisitKeyForm.HospitalOf(clientId));
    }

    [Fact(DisplayName = "AC-9713.2 창: Client ID에서 번호를 읽으면 그 줄, 못 읽으면 9절 글과 숫자 칸으로 직접 넣는다")]
    public void HospitalLine()
    {
        var form = new RevisitKeyForm();
        form.SetClientId(" " + RevisitFake.ClientId + "\r\n");
        Assert.Equal(RevisitFake.ClientId, form.ClientId);
        Assert.Equal(4321, form.Hospital);
        Assert.Equal("리비짓 병원 번호: 4321 (Client ID에서 읽었어요)", form.HospitalLine);

        form.SetClientId("FAKE-no-number");
        Assert.Null(form.Hospital);
        Assert.Equal("리비짓 병원 번호: (Client ID에서 읽지 못했어요)", form.HospitalLine);
        form.SetSecret(RevisitFake.Secret);
        Assert.False(form.CanTest);

        form.SetHospitalText("12a");
        Assert.Null(form.Hospital);
        form.SetHospitalText("0");
        Assert.Null(form.Hospital);
        form.SetHospitalText("777");
        Assert.Equal(777, form.Hospital);
        Assert.Equal("리비짓 병원 번호: 777", form.HospitalLine);
        Assert.True(form.CanTest);
    }

    [Fact(DisplayName = "AC-9713.2 칸 값(아이디·비밀·번호)을 바꾸면 시험 결과가 지워져 [저장]이 다시 막힌다")]
    public void EditClearsTest()
    {
        var at = RevisitFake.Start;
        Func<RevisitCredentials, RevisitTestResult> ok = _ => RevisitTestResult.Success(at);
        var form = new RevisitKeyForm();
        Assert.Equal("아직 시험하지 않았어요. 시험이 되어야 저장할 수 있어요.", form.StatusLine);
        Assert.False(form.CanSave);

        foreach (var edit in new Action[]
        {
            () => form.SetClientId(RevisitFake.ClientId + "x"),
            () => form.SetSecret(RevisitFake.Secret + "x"),
            () => form.SetHospitalText("4322"),
        })
        {
            form.SetClientId(RevisitFake.ClientId);
            form.SetSecret(RevisitFake.Secret);
            Assert.True(form.Test(ok).Ok);
            Assert.True(form.CanSave);
            Assert.Equal("✓ 연결됐어요 — 리비짓이 열쇠와 이 의원 인터넷 주소를 받았어요 (09:00)", form.StatusLine);
            edit();
            Assert.False(form.CanSave);
            Assert.Null(form.Result);
            Assert.Throws<InvalidOperationException>(() => form.Save());
        }
    }

    [Fact(DisplayName = "AC-9713.2 시험 실패 글(9절)은 번호마다, 틀린 칸(빈 비밀·빈칸·너무 김)이면 시험하지 않는다")]
    public void TestFailures()
    {
        var form = new RevisitKeyForm();
        form.SetClientId(RevisitFake.ClientId);
        form.SetSecret(RevisitFake.Secret);
        var texts = new[]
        {
            ("E-REVISIT-KEY", "✗ 리비짓이 열쇠를 받지 않았어요. Client ID · Client Secret을 다시 붙여 넣어 주세요."),
            ("E-REVISIT-IP", "✗ 리비짓이 이 의원 인터넷 주소를 막았어요. 리비짓 허용 IP에 이 의원 주소를 더해 주세요."),
            ("E-REVISIT-HOSPITAL", "✗ 이 병원 번호로 들어갈 수 없어요. 번호를 확인해 주세요."),
            ("E-REVISIT-NET", "✗ 리비짓에 닿지 못했어요. 인터넷 연결을 보고 다시 눌러 주세요."),
            ("E-REVISIT-BUSY", "✗ 리비짓에 닿지 못했어요. 인터넷 연결을 보고 다시 눌러 주세요."),
        };
        foreach (var (code, text) in texts)
        {
            var result = form.Test(_ => RevisitTestResult.Failure(code));
            Assert.False(result.Ok);
            Assert.Equal(code, result.Code);
            Assert.Equal(text, form.StatusLine);
            Assert.False(form.CanSave);
        }

        var calls = 0;
        foreach (var secret in new[] { "", "FAKE secret", new string('s', RevisitKeyForm.MaxSecret + 1) })
        {
            form.SetSecret(secret);
            Assert.False(form.CanTest);
            Assert.Equal("E-REVISIT-KEY", form.Test(_ => { calls++; return RevisitTestResult.Success(RevisitFake.Start); }).Code);
        }
        Assert.Equal(0, calls);
        Assert.Equal("리비짓 열쇠 넣기 — 서승관 비트 도우미", RevisitPrompt.Title);
        Assert.Equal(TimeSpan.FromMinutes(10), RevisitPrompt.Timeout);
    }

    // ── AC-9713.3 revisit.link · revisit-key.dat ─────────────────

    [Fact(DisplayName = "AC-9713.3 [저장]: revisit-key.dat(머리 PRECHECK-STORE-1 + 암호화 {v, clientId, secret, hospital, pcTag, testedAt})에 쓰고 답은 {v:1, saved:true, hospital, pcTag, testedAt}")]
    public void LinkSaves()
    {
        using var rig = new RevisitRig();
        var data = rig.Result(RevisitCommands.Link);

        Assert.Equal(new[] { "v", "saved", "hospital", "pcTag", "testedAt" }, Json.Keys(data));
        Assert.True(data.GetProperty("saved").GetBoolean());
        Assert.Equal(4321, data.GetProperty("hospital").GetInt32());
        Assert.Equal(RevisitFake.PcTag, data.GetProperty("pcTag").GetString());
        Assert.Equal("2026-10-30T09:00:00+09:00", data.GetProperty("testedAt").GetString());
        Assert.Equal(TimeSpan.FromMinutes(10), rig.Window.Timeouts.Single());
        Assert.True(rig.Window.Tests.Single().Ok);

        Assert.Equal("revisit-key.dat", Path.GetFileName(rig.Keys.FilePath));
        Assert.Equal(rig.Bit.Folder, Path.GetDirectoryName(rig.Keys.FilePath));
        var raw = File.ReadAllBytes(rig.Keys.FilePath);
        Assert.True(raw.Length <= RevisitKeyStore.MaxBytes);
        Assert.Equal("PRECHECK-STORE-1\n", Encoding.ASCII.GetString(raw, 0, 17));
        Assert.DoesNotContain(RevisitFake.Secret, Encoding.UTF8.GetString(raw));
        var file = Json.Parse(rig.Bit.Protector.Unprotect(raw.Skip(17).ToArray()));
        Assert.Equal(new[] { "v", "clientId", "secret", "hospital", "pcTag", "testedAt" }, Json.Keys(file));
        Assert.Equal(RevisitFake.ClientId, file.GetProperty("clientId").GetString());
        Assert.Equal(RevisitFake.Secret, file.GetProperty("secret").GetString());
        Assert.Equal("Revisit.key.v1", RevisitKeyStore.Entropy);
        Assert.Equal("Revisit.sent.v1", RevisitSentStore.Entropy);

        // 연결 시험은 리비짓에 닿아만 본다(환자 안 보냄)
        Assert.Empty(rig.Server.PostCalls);
        Assert.Single(rig.Server.GetCalls);
        Assert.False(rig.BitTouched);
    }

    [Fact(DisplayName = "AC-9713.3 pcTag는 이 PC에 없을 때만 새 무작위 16자리 16진수, 있으면 그대로")]
    public void PcTagKept()
    {
        using var rig = new RevisitRig().Linked(pcTag: RevisitFake.OtherPcTag);
        var data = rig.Result(RevisitCommands.Link);
        Assert.Equal(RevisitFake.OtherPcTag, data.GetProperty("pcTag").GetString());
        Assert.Equal(RevisitFake.OtherPcTag, rig.Keys.Load()!.PcTag);

        var tag = RevisitKeyStore.NewPcTag();
        Assert.Matches(new Regex(@"^[0-9a-f]{16}\z"), tag);
        Assert.NotEqual(tag, RevisitKeyStore.NewPcTag());
    }

    [Theory(DisplayName = "AC-9713.3 [취소]·창 닫기·10분·시험 실패는 {v:1, saved:false}이고 아무것도 바꾸지 않는다")]
    [InlineData("cancel")]
    [InlineData("fail")]
    [InlineData("empty")]
    public void LinkCancelled(string how)
    {
        using var rig = new RevisitRig().Linked(hospital: 1234);
        var before = File.ReadAllBytes(rig.Keys.FilePath);
        if (how == "cancel") rig.Window.Answer = _ => RevisitWindowResult.Cancelled;
        if (how == "fail") rig.Server.TokenScript.Enqueue(FakeRevisitServer.Reply(401));
        if (how == "empty") rig.Window.Answer = _ => new RevisitWindowResult { Saved = true, ClientId = "", Secret = RevisitFake.Secret, Hospital = 4321, TestedAt = RevisitFake.Start };

        var data = rig.Result(RevisitCommands.Link);
        Assert.Equal(new[] { "v", "saved" }, Json.Keys(data));
        Assert.False(data.GetProperty("saved").GetBoolean());
        Assert.Equal(before, File.ReadAllBytes(rig.Keys.FilePath));
    }

    [Fact(DisplayName = "AC-9713.3 열쇠 파일: 깨졌거나 4KB를 넘으면 없음으로 보고 이름을 바꿔 둔다, 열쇠는 메모리 값과 같게 다시 읽힌다")]
    public void KeyFileRobust()
    {
        using var rig = new RevisitRig();
        Assert.Null(rig.Keys.Load());
        rig.Keys.Save(RevisitFake.Key());
        var loaded = rig.Keys.Load()!;
        Assert.Equal(RevisitFake.ClientId, loaded.ClientId);
        Assert.Equal(RevisitFake.Secret, loaded.Secret);
        Assert.Equal(RevisitFake.Hospital, loaded.Hospital);
        Assert.Equal(RevisitFake.PcTag, loaded.PcTag);
        Assert.Equal(RevisitFake.TestedAt, loaded.TestedAt);

        File.WriteAllBytes(rig.Keys.FilePath, Encoding.ASCII.GetBytes("PRECHECK-STORE-1\nbroken"));
        Assert.Null(rig.Keys.Load());
        File.WriteAllBytes(rig.Keys.FilePath, new byte[RevisitKeyStore.MaxBytes + 1]);
        Assert.Null(rig.Keys.Load());
        rig.Keys.Save(RevisitFake.Key());
        Assert.NotNull(rig.Keys.Load());
        Assert.Contains(Directory.GetFiles(rig.Bit.Folder), f => Path.GetFileName(f).StartsWith("revisit-key.dat.broken", StringComparison.Ordinal));
    }

    // ── AC-9713.4 revisit.status · revisit.ping ─────────────────

    [Fact(DisplayName = "AC-9713.4 revisit.status는 {v:1, hasKey, hospital, pcTag, testedAt}만(열쇠가 없으면 false·null), 비트·리비짓을 건드리지 않음")]
    public void Status()
    {
        using var rig = new RevisitRig();
        var none = rig.Result(RevisitCommands.Status);
        Assert.Equal(new[] { "v", "hasKey", "hospital", "pcTag", "testedAt" }, Json.Keys(none));
        Assert.Equal(1, none.GetProperty("v").GetInt32());
        Assert.False(none.GetProperty("hasKey").GetBoolean());
        Assert.Equal(System.Text.Json.JsonValueKind.Null, none.GetProperty("hospital").ValueKind);
        Assert.Equal(System.Text.Json.JsonValueKind.Null, none.GetProperty("pcTag").ValueKind);
        Assert.Equal(System.Text.Json.JsonValueKind.Null, none.GetProperty("testedAt").ValueKind);

        rig.Linked();
        var some = rig.Result(RevisitCommands.Status);
        Assert.True(some.GetProperty("hasKey").GetBoolean());
        Assert.Equal(4321, some.GetProperty("hospital").GetInt32());
        Assert.Equal(RevisitFake.PcTag, some.GetProperty("pcTag").GetString());
        Assert.Equal(RevisitFake.TestedAt, some.GetProperty("testedAt").GetString());
        Assert.Empty(rig.Server.Calls);
        Assert.False(rig.BitTouched);
    }

    [Theory(DisplayName = "AC-9713.4 revisit.ping: 저장된 열쇠로 토큰 → 그 병원 없는 job GET이 200·404면 {v:1, ok:true, hospital, testedAt}(시험 때 바꿈), 환자 안 보냄")]
    [InlineData(404)]
    [InlineData(200)]
    public void PingOk(int status)
    {
        using var rig = new RevisitRig().Linked();
        rig.Server.PingStatus = status;
        rig.Clock.Advance(TimeSpan.FromMinutes(5) + TimeSpan.FromSeconds(7));
        var data = rig.Result(RevisitCommands.Ping);

        Assert.Equal(new[] { "v", "ok", "hospital", "testedAt" }, Json.Keys(data));
        Assert.True(data.GetProperty("ok").GetBoolean());
        Assert.Equal(4321, data.GetProperty("hospital").GetInt32());
        var testedAt = data.GetProperty("testedAt").GetString()!;
        Assert.Equal("2026-10-30T09:05:07+09:00", testedAt);
        Assert.Matches(TimeShape, testedAt);
        Assert.True(testedAt.Length <= 30);
        Assert.Equal(testedAt, rig.Keys.Load()!.TestedAt);
        Assert.Empty(rig.Server.PostCalls);
        Assert.Equal(RevisitUrls.Ping(4321), rig.Server.GetCalls.Single().Url);
        Assert.False(rig.BitTouched);
    }

    [Fact(DisplayName = "AC-9713.4 revisit.ping 오류: 403 E-REVISIT-HOSPITAL · 토큰 401 E-REVISIT-KEY · 토큰 403 E-REVISIT-IP · 열쇠 없음 E-REVISIT-NOKEY, 시험 때는 그대로")]
    public void PingErrors()
    {
        using var rig = new RevisitRig();
        Assert.Equal("E-REVISIT-NOKEY", rig.Error(RevisitCommands.Ping));
        Assert.Empty(rig.Server.Calls);

        rig.Linked();
        rig.Server.PingStatus = 403;
        Assert.Equal("E-REVISIT-HOSPITAL", rig.Error(RevisitCommands.Ping));
        rig.Server.TokenScript.Enqueue(FakeRevisitServer.Reply(401));
        Assert.Equal("E-REVISIT-KEY", rig.Error(RevisitCommands.Ping));
        rig.Server.TokenScript.Enqueue(FakeRevisitServer.Reply(403));
        Assert.Equal("E-REVISIT-IP", rig.Error(RevisitCommands.Ping));
        Assert.Equal(RevisitFake.TestedAt, rig.Keys.Load()!.TestedAt);
        Assert.Empty(rig.Server.PostCalls);
    }

    [Fact(DisplayName = "AC-9713.4 웹으로 가는 시각(testedAt)은 yyyy-MM-ddTHH:mm:ss+09:00(30자 이하) 한국 시각")]
    public void TimeText()
    {
        Assert.Equal("2026-12-01T14:21:05+09:00", RevisitCommands.TimeText(new DateTimeOffset(2026, 12, 1, 5, 21, 5, 999, TimeSpan.Zero)));
        Assert.Equal("2026-12-01T14:21:05+09:00", RevisitCommands.TimeText(new DateTimeOffset(2026, 12, 1, 14, 21, 5, TimeSpan.FromHours(9))));
    }
}
