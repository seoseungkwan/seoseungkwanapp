using System;
using System.Text;
using System.Text.Json;
using Precheck.Core.Update;
using Xunit;

namespace Precheck.Core.Tests.Update;

/// <summary>
/// 새 판 상태 data\update-state.json(spec helper-direct design.md 7.2): 마지막 확인 시각, 판별 실패 수·건너뛰기 끝 시각.
/// 언제 알아볼지(AC-10808.1의 시각 규칙)·세 번 떨어지면 24시간 건너뛰기(AC-10809.4)·바꾸기 실패 한 번에 24시간(AC-10810.3).
/// 시각은 모두 손으로 넣는다(시계를 읽지 않음).
/// </summary>
public class UpdateStateTests
{
    private static readonly DateTimeOffset Start = new DateTimeOffset(2026, 12, 10, 9, 0, 0, TimeSpan.FromHours(9));

    // ── AC-10808.1 언제 알아보나 ───────────────────────────

    [Fact(DisplayName = "AC-10808.1 정한 값: 켜진 뒤 2분·6시간마다·hello는 1시간 넘었을 때")]
    public void Constants()
    {
        Assert.Equal(TimeSpan.FromMinutes(2), UpdateState.FirstDelay);
        Assert.Equal(TimeSpan.FromHours(6), UpdateState.Every);
        Assert.Equal(TimeSpan.FromHours(1), UpdateState.HelloAfter);
    }

    [Fact(DisplayName = "AC-10808.1 시계로 보기: 켜진 지 2분에 처음, 그 뒤 마지막 확인에서 6시간마다")]
    public void TimerSchedule()
    {
        var s = UpdateState.Load(null);
        Assert.False(s.ShouldCheck(Start, UpdateCheckReason.Timer, Start));
        Assert.False(s.ShouldCheck(Start.AddSeconds(119), UpdateCheckReason.Timer, Start));
        Assert.True(s.ShouldCheck(Start.AddMinutes(2), UpdateCheckReason.Timer, Start));

        s.MarkChecked(Start.AddMinutes(2));
        Assert.Equal(Start.AddMinutes(2), s.LastCheck);
        Assert.False(s.ShouldCheck(Start.AddMinutes(3), UpdateCheckReason.Timer, Start));
        Assert.False(s.ShouldCheck(Start.AddMinutes(2).AddHours(6).AddSeconds(-1), UpdateCheckReason.Timer, Start));
        Assert.True(s.ShouldCheck(Start.AddMinutes(2).AddHours(6), UpdateCheckReason.Timer, Start));
    }

    [Fact(DisplayName = "AC-10808.1 지난번 켜졌을 때 확인했어도 이번에 켜진 지 2분이면 한 번 본다(2분 전에는 안 봄)")]
    public void TimerAfterRestart()
    {
        var s = UpdateState.Load(null);
        s.MarkChecked(Start.AddMinutes(-10));
        Assert.False(s.ShouldCheck(Start.AddMinutes(1), UpdateCheckReason.Timer, Start));
        Assert.True(s.ShouldCheck(Start.AddMinutes(2), UpdateCheckReason.Timer, Start));
    }

    [Fact(DisplayName = "AC-10808.1 hello 때는 마지막 확인이 없거나 1시간 넘었을 때만(꼭 1시간은 아님)")]
    public void HelloRule()
    {
        var s = UpdateState.Load(null);
        Assert.True(s.ShouldCheck(Start, UpdateCheckReason.Hello, Start));

        s.MarkChecked(Start);
        Assert.False(s.ShouldCheck(Start.AddMinutes(59), UpdateCheckReason.Hello, Start));
        Assert.False(s.ShouldCheck(Start.AddHours(1), UpdateCheckReason.Hello, Start));
        Assert.True(s.ShouldCheck(Start.AddHours(1).AddSeconds(1), UpdateCheckReason.Hello, Start));
    }

    [Fact(DisplayName = "AC-10808.1 hello로 본 뒤에는 시계도 그 시각부터 6시간(두 번 보지 않음)")]
    public void HelloThenTimer()
    {
        var s = UpdateState.Load(null);
        Assert.True(s.ShouldCheck(Start.AddSeconds(30), UpdateCheckReason.Hello, Start));
        s.MarkChecked(Start.AddSeconds(30));
        Assert.False(s.ShouldCheck(Start.AddMinutes(2), UpdateCheckReason.Timer, Start));
        Assert.True(s.ShouldCheck(Start.AddSeconds(30).AddHours(6), UpdateCheckReason.Timer, Start));
    }

    [Fact(DisplayName = "AC-10808.1 마지막 확인이 지금보다 뒤(시계가 뒤로 감)면 지난 확인이 없는 것으로 본다")]
    public void ClockWentBack()
    {
        var s = UpdateState.Load(null);
        s.MarkChecked(Start.AddDays(30));
        Assert.True(s.ShouldCheck(Start.AddMinutes(5), UpdateCheckReason.Timer, Start));
        Assert.True(s.ShouldCheck(Start.AddMinutes(5), UpdateCheckReason.Hello, Start));
    }

    // ── AC-10809.4 세 번 떨어지면 24시간 ───────────────────────────

    [Fact(DisplayName = "AC-10809.4 한 판이 검사에서 세 번 떨어지면 그 판만 24시간 건너뛰고, 지나면 다시 세 번까지 해 본다")]
    public void ThreeFailures()
    {
        var s = UpdateState.Load(null);
        Assert.False(s.RecordFailure("0.19.1", Start));
        Assert.Equal(1, s.FailureCount("0.19.1"));
        Assert.False(s.IsSkipped("0.19.1", Start));
        Assert.False(s.RecordFailure("0.19.1", Start.AddHours(6)));
        Assert.False(s.IsSkipped("0.19.1", Start.AddHours(6)));

        var third = Start.AddHours(12);
        Assert.True(s.RecordFailure("0.19.1", third));
        Assert.True(s.IsSkipped("0.19.1", third));
        Assert.True(s.IsSkipped("0.19.1", third.AddHours(24).AddSeconds(-1)));
        Assert.False(s.IsSkipped("0.19.1", third.AddHours(24)));
        Assert.False(s.IsSkipped("0.19.2", third));
        Assert.Equal(0, s.FailureCount("0.19.1"));

        Assert.False(s.RecordFailure("0.19.1", third.AddHours(25)));
        Assert.Equal(1, s.FailureCount("0.19.1"));
    }

    [Fact(DisplayName = "AC-10809.4 판마다 따로 센다(다른 판의 실패는 섞이지 않음)·Clear는 그 판 기록을 지운다")]
    public void PerVersion()
    {
        var s = UpdateState.Load(null);
        s.RecordFailure("0.19.1", Start);
        s.RecordFailure("0.19.1", Start);
        Assert.False(s.RecordFailure("0.19.2", Start));
        Assert.Equal(2, s.FailureCount("0.19.1"));
        Assert.Equal(1, s.FailureCount("0.19.2"));

        s.Clear("0.19.1");
        Assert.Equal(0, s.FailureCount("0.19.1"));
        Assert.Equal(1, s.FailureCount("0.19.2"));
    }

    [Fact(DisplayName = "AC-10809.4 실패 수·건너뛰기·마지막 확인은 JSON으로 적고 다시 읽어도 같다")]
    public void RoundTrip()
    {
        var s = UpdateState.Load(null);
        s.MarkChecked(Start);
        s.RecordFailure("0.19.1", Start);
        s.RecordFailure("0.19.1", Start);
        s.RecordFailure("0.19.1", Start);
        s.RecordFailure("0.19.2", Start);

        var bytes = s.ToJson();
        using (var doc = JsonDocument.Parse(bytes))
        {
            Assert.Equal(JsonValueKind.Object, doc.RootElement.ValueKind);
            Assert.True(doc.RootElement.TryGetProperty("lastCheck", out _));
        }
        var text = Encoding.UTF8.GetString(bytes);
        Assert.DoesNotContain("\\u", text);

        var back = UpdateState.Load(bytes);
        Assert.Equal(Start, back.LastCheck);
        Assert.True(back.IsSkipped("0.19.1", Start.AddHours(23)));
        Assert.False(back.IsSkipped("0.19.1", Start.AddHours(24)));
        Assert.Equal(1, back.FailureCount("0.19.2"));
        Assert.Equal(bytes, back.ToJson());
    }

    [Theory(DisplayName = "AC-10809.4 상태 파일이 없거나 깨졌으면 처음부터(예외 없음, 마지막 확인·실패 없음)")]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("{")]
    [InlineData("[]")]
    [InlineData("null")]
    [InlineData("\"x\"")]
    [InlineData("{\"lastCheck\":12}")]
    [InlineData("{\"lastCheck\":\"어제\"}")]
    [InlineData("{\"failures\":[]}")]
    [InlineData("{\"failures\":{\"0.19.1\":\"2\"}}")]
    [InlineData("{\"failures\":{\"0.19.1\":-1}}")]
    [InlineData("{\"failures\":{\"0.19.1\":1.5}}")]
    [InlineData("{\"failures\":{\"v0.19.1\":1}}")]
    [InlineData("{\"skipUntil\":{\"0.19.1\":5}}")]
    [InlineData("{\"skipUntil\":{\"../x\":\"2026-12-10T00:00:00+00:00\"}}")]
    [InlineData("{\"lastCheck\":\"2026-12-10T00:00:00+00:00\",\"failures\":{\"0.19.1\":2},}")]
    public void CorruptStartsFresh(string? json)
    {
        var s = UpdateState.Load(json == null ? null : Encoding.UTF8.GetBytes(json));
        Assert.Null(s.LastCheck);
        Assert.Equal(0, s.FailureCount("0.19.1"));
        Assert.False(s.IsSkipped("0.19.1", Start));
        Assert.True(s.ShouldCheck(Start, UpdateCheckReason.Hello, Start));
    }

    [Fact(DisplayName = "AC-10809.4 64KB를 넘는 상태 파일은 읽지 않고 처음부터")]
    public void TooBig()
    {
        var json = "{\"lastCheck\":\"2026-12-10T00:00:00+00:00\"}" + new string(' ', 64 * 1024);
        var s = UpdateState.Load(Encoding.UTF8.GetBytes(json));
        Assert.Null(s.LastCheck);
    }

    [Fact(DisplayName = "AC-10809.4 모르는 칸은 넘기고 아는 칸만 읽는다(다음 판이 칸을 더해도 깨지지 않음)")]
    public void UnknownKeys()
    {
        var json = "{\"lastCheck\":\"2026-12-10T00:00:00+00:00\",\"later\":{\"a\":1},\"failures\":{\"0.19.1\":2}}";
        var s = UpdateState.Load(Encoding.UTF8.GetBytes(json));
        Assert.Equal(new DateTimeOffset(2026, 12, 10, 0, 0, 0, TimeSpan.Zero), s.LastCheck);
        Assert.Equal(2, s.FailureCount("0.19.1"));
    }

    [Fact(DisplayName = "AC-10809.4 건너뛰기 끝이 지금부터 24시간보다 멀면(시계가 뒤로 감) 건너뛰지 않는다")]
    public void SkipClockWentBack()
    {
        var s = UpdateState.Load(null);
        s.SkipFor("0.19.1", Start.AddDays(30), UpdateState.SkipSpan);
        Assert.False(s.IsSkipped("0.19.1", Start));
    }

    [Fact(DisplayName = "AC-10809.4 판 번호가 X.Y.Z가 아니면 실패를 적지 않는다(ArgumentException)")]
    public void BadVersion()
    {
        var s = UpdateState.Load(null);
        Assert.Throws<ArgumentException>(() => s.RecordFailure("0.19", Start));
        Assert.Throws<ArgumentException>(() => s.SkipFor("../x", Start, UpdateState.SkipSpan));
        Assert.False(s.IsSkipped("0.19", Start));
        Assert.Equal(0, s.FailureCount("nope"));
    }

    // ── AC-10810.3 바꾸기 실패 한 번이면 24시간 ───────────────────────────

    [Fact(DisplayName = "AC-10810.3 SkipFor(판, 지금, 24시간)이면 그 판은 바로 24시간 건너뛰고, 24시간보다 길게는 건너뛰지 않는다")]
    public void SkipFor24h()
    {
        Assert.Equal(TimeSpan.FromHours(24), UpdateState.SkipSpan);
        var s = UpdateState.Load(null);
        s.SkipFor("0.19.1", Start, UpdateState.SkipSpan);
        Assert.True(s.IsSkipped("0.19.1", Start));
        Assert.True(s.IsSkipped("0.19.1", Start.AddHours(23)));
        Assert.False(s.IsSkipped("0.19.1", Start.AddHours(24)));

        s.SkipFor("0.19.2", Start, TimeSpan.FromDays(10));
        Assert.True(s.IsSkipped("0.19.2", Start.AddHours(23)));
        Assert.False(s.IsSkipped("0.19.2", Start.AddHours(24)));

        var back = UpdateState.Load(s.ToJson());
        Assert.True(back.IsSkipped("0.19.1", Start.AddHours(1)));
    }
}
