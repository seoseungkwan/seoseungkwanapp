using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Precheck.Core.Kakao;
using Precheck.Core.Revisit;
using Precheck.Windows;
using Xunit;

namespace Precheck.Windows.Tests.Kakao;

/// <summary>
/// 솔라피 열쇠 넣기 창(spec kakao-alimtalk TASK-9, AC-11313.1 — 띄우지 않고 만든 컨트롤만 본다)과 저장 파일 셋의 실제 DPAPI 왕복(AC-11308.4).
/// 열쇠·번호는 지어낸 것이다. 창을 실제로 띄워 누르는 것은 의원 비트 PC 시험이다.
/// </summary>
public class KakaoKeyWindowTests
{
    private const string ApiKey = "FAKEKEYFAKEKEY01";
    private const string Secret = "FAKEsecretFAKEsecretFAKEsecret01";
    private const string Sender = "0510001105";
    private const string TestNumber = "01090001234";

    private static readonly DateTimeOffset Now = new DateTimeOffset(2026, 10, 30, 14, 21, 0, TimeSpan.FromHours(9));

    // ── AC-11308.4 저장 파일 셋 실제 DPAPI ─────────────────────

    private static void InFolder(Action<string> work)
    {
        var folder = Path.Combine(Path.GetTempPath(), "precheck-kakao-" + Guid.NewGuid().ToString("N"));
        try
        {
            work(folder);
        }
        finally
        {
            if (Directory.Exists(folder)) Directory.Delete(folder, true);
        }
    }

    private static void NothingReadable(string path, params string[] secrets)
    {
        var bytes = File.ReadAllBytes(path);
        Assert.StartsWith("PRECHECK-STORE-1\n", Encoding.ASCII.GetString(bytes), StringComparison.Ordinal);
        foreach (var secret in secrets)
        {
            Assert.DoesNotContain(secret, Encoding.UTF8.GetString(bytes), StringComparison.Ordinal);
            Assert.DoesNotContain(secret, Encoding.Unicode.GetString(bytes), StringComparison.Ordinal);
        }
    }

    [Fact(DisplayName = "AC-11308.4 kakao-key.dat: 실제 DPAPI(CurrentUser + entropy Kakao.key.v1)로 왕복, 파일에 열쇠·번호가 보이지 않고 다른 entropy(보낸 줄·리비짓·도우미 저장)로는 열쇠 없음")]
    public void KeyFileRoundTrip() => InFolder(folder =>
    {
        var store = new KakaoKeyStore(folder, new DpapiProtector(KakaoKeyStore.EntropyBytes));
        store.Save(new KakaoKey { ApiKey = ApiKey, Secret = Secret, Sender = Sender, Test = TestNumber, PcTag = "0123456789abcdef", TestedAt = "2026-10-29T18:00:00+09:00" });

        var back = new KakaoKeyStore(folder, new DpapiProtector(KakaoKeyStore.EntropyBytes)).Load();
        Assert.NotNull(back);
        Assert.Equal(new[] { ApiKey, Secret, Sender, TestNumber, "0123456789abcdef", "2026-10-29T18:00:00+09:00" },
            new[] { back!.ApiKey, back.Secret, back.Sender, back.Test, back.PcTag, back.TestedAt });

        Assert.Equal(Path.Combine(folder, "kakao-key.dat"), store.FilePath);
        NothingReadable(store.FilePath, ApiKey, Secret, Sender, TestNumber);
        foreach (var other in new[] { new DpapiProtector(KakaoSentStore.EntropyBytes), new DpapiProtector(RevisitKeyStore.EntropyBytes), new DpapiProtector() })
        {
            Assert.Null(new KakaoKeyStore(folder, other).Load());
        }
    });

    [Fact(DisplayName = "AC-11308.4 AC-15003.3 kakao-sent.dat · kakao-phones.dat · kakao-live.dat: 실제 DPAPI(entropy Kakao.sent.v1 · Kakao.phones.v1 · Kakao.live.v1)로 왕복, 신환 번호와 줄 번호가 파일에 보이지 않는다")]
    public void SentAndPhonesRoundTrip() => InFolder(folder =>
    {
        const string Id = "11111111-2222-4333-8444-555555555555";
        const string Phone = "01055556666";
        var today = new DateTime(2026, 10, 30);
        var sent = new KakaoSentStore(folder, new DpapiProtector(KakaoSentStore.EntropyBytes));
        sent.Save(new[] { new KakaoSentLine(Id, "20261030") }, today);
        var phones = new KakaoPhoneStore(folder, new DpapiProtector(KakaoPhoneStore.EntropyBytes));
        phones.Save(new[] { new KakaoKeptPhone(Id, Phone, "20261030") });
        var live = new KakaoLiveStore(folder, new DpapiProtector(KakaoLiveStore.EntropyBytes));
        live.Save(new[] { new KakaoSentLine(Id, "20261030") }, today);

        Assert.Equal(Id, Assert.Single(new KakaoSentStore(folder, new DpapiProtector(KakaoSentStore.EntropyBytes)).Load()).Id);
        Assert.Equal(Phone, Assert.Single(new KakaoPhoneStore(folder, new DpapiProtector(KakaoPhoneStore.EntropyBytes)).Load(today, out _)).Phone);
        Assert.Equal(Path.Combine(folder, "kakao-sent.dat"), sent.FilePath);
        Assert.Equal(Path.Combine(folder, "kakao-phones.dat"), phones.FilePath);
        Assert.Equal(Id, Assert.Single(new KakaoLiveStore(folder, new DpapiProtector(KakaoLiveStore.EntropyBytes)).Load()).Id);
        Assert.Equal(Path.Combine(folder, "kakao-live.dat"), live.FilePath);
        NothingReadable(sent.FilePath, Id);
        NothingReadable(live.FilePath, Id);
        NothingReadable(phones.FilePath, Id, Phone);
    });

    // ── AC-11313.1 열쇠 창 ────────────────────────────────────

    private static string AllText(Control root) => string.Join("\n", new[] { root.Text }.Concat(root.Controls.Cast<Control>().Select(AllText)));

    /// <summary>창을 만든다(띄우지 않음). 시험은 이 스레드에서 바로 돈다(held가 있으면 모아 둔다).</summary>
    private static KakaoKeyDialog Dialog(Func<SolapiCredentials, KakaoTestResult> test, List<Action>? held = null) =>
        new KakaoKeyDialog(test, TimeSpan.FromMinutes(10), held == null ? work => work() : (Action<Action>)(work => held.Add(work)));

    private static KakaoTestResult Ok(SolapiCredentials _) => KakaoTestResult.Success(Now, 24000m);

    private static KakaoKeyDialog Fill(KakaoKeyDialog dialog)
    {
        dialog.ApiKeyBox.Text = ApiKey;
        dialog.SecretBox.Text = Secret;
        dialog.SenderBox.Text = "051-000-1105";
        dialog.NumberBox.Text = "010-9000-1234";
        return dialog;
    }

    [Fact(DisplayName = "AC-11313.1 창: 제목 · 너비 600 · 맑은 고딕 · 맨 위, 글은 KakaoPrompt 그대로, 칸 넷(비밀 열쇠 칸만 가림 + [보기]), [시험] [저장](막힘) [취소](기본 단추)")]
    public void Builds()
    {
        using var dialog = Dialog(Ok);

        Assert.Equal("솔라피 열쇠 넣기 — 서승관 비트 도우미", dialog.Text);
        Assert.True(dialog.TopMost);
        Assert.Equal(600, dialog.Width);
        Assert.Contains(dialog.Font.Name, new[] { KakaoPrompt.Font, "Malgun Gothic" });

        var text = AllText(dialog);
        foreach (var copy in new[] { KakaoPrompt.Intro, KakaoPrompt.ApiKeyLabel, KakaoPrompt.SecretLabel, KakaoPrompt.SenderLabel, KakaoPrompt.TestLabel, KakaoPrompt.Untested, KakaoPrompt.Note })
        {
            Assert.Contains(copy, text);
        }

        Assert.True(dialog.SecretBox.UseSystemPasswordChar);
        Assert.False(dialog.ApiKeyBox.UseSystemPasswordChar);
        Assert.Equal("보기", dialog.Reveal.Text);
        Assert.Equal("시험", dialog.Test.Text);
        Assert.Equal("저장", dialog.Save.Text);
        Assert.Equal("취소", dialog.Cancel.Text);
        Assert.False(dialog.Save.Enabled);
        Assert.Same(dialog.Cancel, dialog.CancelButton);
        Assert.Same(dialog.Cancel, dialog.ActiveControl);
        Assert.Null(dialog.AcceptButton);
        Assert.Equal(DialogResult.Cancel, dialog.Cancel.DialogResult);
        Assert.Equal(DialogResult.None, dialog.Save.DialogResult);
        Assert.False(dialog.Result.Saved);
    }

    [Fact(DisplayName = "AC-11313.1 창 손잡이를 만들어도(띄우기 바로 전과 같음) 너비 600 그대로이고 높이는 내용만큼(납작하게 줄지 않음), 칸과 단추가 모두 창 안에 든다")]
    public void HandleKeepsSize()
    {
        var (size, right) = Sta.Run(() =>
        {
            using var dialog = Fill(Dialog(Ok));
            _ = dialog.Handle;
            dialog.PerformLayout();
            var controls = new Control[] { dialog.ApiKeyBox, dialog.SecretBox, dialog.Reveal, dialog.SenderBox, dialog.NumberBox, dialog.Test, dialog.Status, dialog.Save, dialog.Cancel };
            return (dialog.Size, controls.Max(control => dialog.PointToClient(control.PointToScreen(new Point(control.Width, 0))).X) - dialog.ClientSize.Width);
        });

        Assert.Equal(600, size.Width);
        Assert.True(size.Height > 350, "높이 " + size.Height);
        Assert.True(right <= 0, "창 밖으로 " + right);
    }

    [Fact(DisplayName = "AC-11313.1 [보기]/[숨기기]: 비밀 열쇠 칸 가림을 바꾸고 단추 글이 바뀐다(값은 그대로)")]
    public void RevealToggles()
    {
        using var dialog = Fill(Dialog(Ok));

        dialog.ToggleSecret();
        Assert.False(dialog.SecretBox.UseSystemPasswordChar);
        Assert.Equal("숨기기", dialog.Reveal.Text);

        dialog.ToggleSecret();
        Assert.True(dialog.SecretBox.UseSystemPasswordChar);
        Assert.Equal("보기", dialog.Reveal.Text);
        Assert.Equal(Secret, dialog.SecretBox.Text);
    }

    [Fact(DisplayName = "AC-11313.1 시험 전 [저장] 막힘 → [시험]이 되면 열림·`✓ … 남은 돈 24,000원 (14:21)` → 칸 넷 가운데 무엇이든 바꾸면 다시 막힘·시험 전 글")]
    public void SaveNeedsTest()
    {
        var calls = new List<SolapiCredentials>();
        using var dialog = Dialog(c =>
        {
            calls.Add(c);
            return Ok(c);
        });
        Fill(dialog);
        Assert.False(dialog.Save.Enabled);
        Assert.Equal(KakaoPrompt.Untested, dialog.Status.Text);

        dialog.RunTest();
        var call = Assert.Single(calls);
        Assert.Equal(ApiKey, call.ApiKey);
        Assert.Equal(Secret, call.Secret);
        Assert.True(dialog.Save.Enabled);
        Assert.Equal("✓ 솔라피에 연결됐어요 — 남은 돈 24,000원 (14:21)", dialog.Status.Text);

        foreach (var box in new[] { dialog.ApiKeyBox, dialog.SecretBox, dialog.SenderBox, dialog.NumberBox })
        {
            Fill(dialog).RunTest();
            Assert.True(dialog.Save.Enabled);
            box.Text += "5";
            Assert.False(dialog.Save.Enabled);
            Assert.Equal(KakaoPrompt.Untested, dialog.Status.Text);
            dialog.SaveKey();
            Assert.False(dialog.Result.Saved);
        }
    }

    [Theory(DisplayName = "AC-11313.1 시험 실패 글은 창 안에만 보이고 [저장]은 막힌 채")]
    [InlineData("E-KAKAO-KEY", "✗ 솔라피가 열쇠를 받지 않았어요. 열쇠 두 개를 다시 붙여 넣고, 솔라피에서 허용 IP와 열쇠 권한을 봐 주세요.")]
    [InlineData("E-KAKAO-NET", "✗ 솔라피에 닿지 못했어요. 인터넷 연결을 보고 다시 눌러 주세요.")]
    [InlineData("E-KAKAO-FAILED", "✗ 솔라피가 답을 제대로 주지 않았어요. 이 PC 시계가 맞는지 보고 잠시 뒤 다시 눌러 주세요.")]
    public void FailureLines(string code, string line)
    {
        using var dialog = Fill(Dialog(_ => KakaoTestResult.Failure(code)));

        dialog.RunTest();

        Assert.Equal(line, dialog.Status.Text);
        Assert.False(dialog.Save.Enabled);
        dialog.SaveKey();
        Assert.False(dialog.Result.Saved);
        Assert.Equal(DialogResult.None, dialog.DialogResult);
    }

    [Theory(DisplayName = "AC-11313.1 칸이 틀리면(빈 비밀 열쇠·휴대폰 아닌 시험 번호·꼴이 틀린 보내는 번호) 시험 함수를 부르지 않고 칸을 바르게 채워 달라는 글")]
    [InlineData("", "0510001105", "01090001234")]
    [InlineData(Secret, "0510001105", "0517778888")]
    [InlineData(Secret, "12", "01090001234")]
    [InlineData(Secret, "", "")]
    public void InvalidFieldsDoNotCallTest(string secret, string sender, string number)
    {
        var calls = 0;
        using var dialog = Dialog(c =>
        {
            calls++;
            return Ok(c);
        });
        dialog.ApiKeyBox.Text = ApiKey;
        dialog.SecretBox.Text = secret;
        dialog.SenderBox.Text = sender;
        dialog.NumberBox.Text = number;

        dialog.RunTest();

        Assert.Equal(0, calls);
        Assert.False(dialog.Testing);
        Assert.Equal(KakaoPrompt.Incomplete, dialog.Status.Text);
        Assert.False(dialog.Save.Enabled);
    }

    [Fact(DisplayName = "AC-11313.1 [저장]: 시험이 된 칸 값(앞뒤 빈칸·줄표 뺀 열쇠·번호, 시험 때)으로 saved 결과, 창은 OK로 닫힌다")]
    public void SaveReturnsTestedValues()
    {
        using var dialog = Fill(Dialog(Ok));
        dialog.ApiKeyBox.Text = "  " + ApiKey + " ";
        dialog.RunTest();

        dialog.SaveKey();

        Assert.Equal(DialogResult.OK, dialog.DialogResult);
        Assert.True(dialog.Result.Saved);
        Assert.Equal(new[] { ApiKey, Secret, Sender, TestNumber }, new[] { dialog.Result.ApiKey, dialog.Result.Secret, dialog.Result.Sender, dialog.Result.Test });
        Assert.Equal(Now, dialog.Result.TestedAt);
    }

    [Fact(DisplayName = "AC-11323.2 보내는 번호 칸을 비운 채 [시험] · [저장]하면 카톡만 보내는 열쇠(보내는 번호 빈 글)로 saved, 칸 이름과 안내 글이 그것을 알려 준다")]
    public void SaveWithoutSender()
    {
        using var dialog = Fill(Dialog(Ok));
        dialog.SenderBox.Text = "";
        Assert.Contains("보내는 번호 (문자까지 보낼 때만)", AllText(dialog));
        Assert.Contains("카톡만 보낼 열쇠면 보내는 번호를 비워 두세요.", AllText(dialog));

        dialog.RunTest();
        Assert.True(dialog.Save.Enabled);
        dialog.SaveKey();

        Assert.True(dialog.Result.Saved);
        Assert.Equal(new[] { "", TestNumber }, new[] { dialog.Result.Sender, dialog.Result.Test });
    }

    [Fact(DisplayName = "AC-11313.1 시험 중에는 `시험 중…`·칸과 단추가 잠기고 10분 시계가 멈추며, 끝나면 다시 열리고 시계가 다시 센다")]
    public void TestingLocksFields()
    {
        var held = new List<Action>();
        using var dialog = Dialog(Ok, held);
        dialog.Arm();
        Assert.True(dialog.Idle.Enabled);
        Fill(dialog);

        dialog.RunTest();

        var locked = new Control[] { dialog.ApiKeyBox, dialog.SecretBox, dialog.SenderBox, dialog.NumberBox, dialog.Test, dialog.Save };
        Assert.True(dialog.Testing);
        Assert.Equal(KakaoPrompt.Testing, dialog.Status.Text);
        Assert.All(locked, control => Assert.False(control.Enabled));
        Assert.True(dialog.Cancel.Enabled);
        Assert.False(dialog.Idle.Enabled);
        dialog.RunTest();
        Assert.Single(held);

        held[0]();

        Assert.False(dialog.Testing);
        Assert.All(locked, control => Assert.True(control.Enabled));
        Assert.True(dialog.Idle.Enabled);
    }

    [Fact(DisplayName = "AC-11313.1 시험 함수가 던져도 창이 죽지 않고 실패 글(그 밖), [저장] 막힘")]
    public void ThrowingTestIsFailure()
    {
        using var dialog = Fill(Dialog(_ => throw new InvalidOperationException("가상 고장")));

        dialog.RunTest();

        Assert.False(dialog.Testing);
        Assert.Equal(KakaoPrompt.TestLine(KakaoTestResult.Failure(KakaoErrors.Failed)), dialog.Status.Text);
        Assert.False(dialog.Save.Enabled);
    }

    [Fact(DisplayName = "AC-11313.1 10분 동안 아무것도 안 하면 닫힘: 시계 간격은 넘겨받은 시간, 다 되면 [취소]와 같음(saved 거짓)")]
    public void IdleClosesAsCancel()
    {
        using var dialog = new KakaoKeyDialog(Ok, KakaoPrompt.Timeout, work => work());
        Assert.Equal(600_000, dialog.Idle.Interval);
        Assert.False(dialog.Idle.Enabled);
        dialog.Arm();
        Fill(dialog).RunTest();
        Assert.True(dialog.Idle.Enabled);

        dialog.TimeUp();

        Assert.False(dialog.Idle.Enabled);
        Assert.Equal(DialogResult.Cancel, dialog.DialogResult);
        Assert.False(dialog.Result.Saved);
        Assert.Null(dialog.Result.Secret);
    }

    [Fact(DisplayName = "AC-11313.1 KakaoKeyWindow는 IKakaoKeyWindow: 시간이 0이면 창을 띄우지 않고 Cancelled")]
    public void ZeroTimeoutIsCancelled()
    {
        IKakaoKeyWindow window = new KakaoKeyWindow();
        var calls = 0;
        var result = window.Show(c =>
        {
            calls++;
            return Ok(c);
        }, TimeSpan.Zero);

        Assert.False(result.Saved);
        Assert.Null(result.Secret);
        Assert.Equal(0, calls);
    }

    [Fact(DisplayName = "AC-11313.1 창은 한 번에 하나: 이미 떠 있으면(이름 붙은 잠금을 다른 쪽이 쥠) 두 번째 부르기는 창 없이 Cancelled, 리비짓 열쇠 창 잠금과는 따로다")]
    public void SecondWindowIsCancelled()
    {
        Assert.NotEqual(RevisitKeyWindow.OpenLockName, KakaoKeyWindow.OpenLockName);
        using var open = new Mutex(false, KakaoKeyWindow.OpenLockName);
        Assert.True(open.WaitOne(0));
        try
        {
            // 잠금은 이 스레드가 쥐었다(Mutex는 쥔 스레드에서 다시 잡히므로 다른 스레드에서 부른다)
            KakaoWindowResult? result = null;
            var other = new Thread(() => result = new KakaoKeyWindow().Show(Ok, TimeSpan.FromSeconds(30))) { IsBackground = true };
            other.Start();
            Assert.True(other.Join(TimeSpan.FromSeconds(10)), "두 번째 창이 떴다");
            Assert.NotNull(result);
            Assert.False(result!.Saved);
        }
        finally
        {
            open.ReleaseMutex();
        }
    }
}
