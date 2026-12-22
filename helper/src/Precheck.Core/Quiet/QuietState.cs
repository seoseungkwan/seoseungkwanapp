using System;
using System.Globalization;
using System.Text.Json;
using Precheck.Core.Bit;
using Precheck.Core.Revisit;
using Precheck.Core.Store;

namespace Precheck.Core.Quiet;

/// <summary>
/// 조용한 올리기를 언제 몇 번 열었나(spec quiet-upload AC-18206.1 · .2). 시각은 모두 그 PC 시각이다. 바뀌지 않는 값이라 고칠 때는 새로 만든다.
/// </summary>
public sealed class QuietState
{
    public QuietState(int lateMinutes) : this(lateMinutes, null, 0, false, null)
    {
    }

    internal QuietState(int lateMinutes, DateTime? slot, int tries, bool done, DateTime? lastAt)
    {
        LateMinutes = lateMinutes;
        Slot = slot;
        Tries = tries;
        Done = done;
        LastAt = lastAt;
    }

    /// <summary>이 PC의 늦춤 분(0~14). 병원마다 같은 때에 몰리지 않게 처음에 한 번 무작위로 정한다.</summary>
    public int LateMinutes { get; }

    /// <summary>마지막으로 연 때(늦춤을 더하지 않은 정해 둔 시각).</summary>
    public DateTime? Slot { get; }

    /// <summary>그 때에 연 수.</summary>
    public int Tries { get; }

    /// <summary>그 때를 끝까지 돌았나(쪽이 알려 줌).</summary>
    public bool Done { get; }

    /// <summary>마지막으로 열었거나, 못 끝내고 멈춘 때. 도는 중에 도우미가 꺼지면 연 때가 남는다.</summary>
    public DateTime? LastAt { get; }

    /// <summary>slot을 now에 열었다. 같은 때면 수를 더하고, 다른 때면 1부터 센다.</summary>
    public QuietState Opened(DateTime slot, DateTime now) => new QuietState(LateMinutes, slot, Slot == slot ? Tries + 1 : 1, false, now);

    public QuietState Finished() => new QuietState(LateMinutes, Slot, Tries, true, LastAt);

    /// <summary>끝까지 못 하고 now에 멈췄다(비킴 · 실패).</summary>
    public QuietState Stopped(DateTime now) => new QuietState(LateMinutes, Slot, Tries, false, now);
}

/// <summary><c>data\quiet-upload.dat</c>. 다른 저장 파일과 같은 틀(RevisitFile)이고, 없거나 깨졌으면 새로 시작한다. 쓰지 못하면 E-STORE-FAILED.</summary>
public sealed class QuietStateStore
{
    public const string FileName = "quiet-upload.dat";

    private const string Time = "yyyy-MM-dd'T'HH:mm:ss";
    private const long MaxBytes = 64 * 1024;

    private readonly RevisitFile file;

    public QuietStateStore(string directory, IProtector protector) => file = new RevisitFile(directory, FileName, protector, MaxBytes);

    public QuietState Load() => file.Load(Parse) ?? new QuietState(new Random(Guid.NewGuid().GetHashCode()).Next(QuietPlan.MaxLateMinutes + 1));

    public void Save(QuietState state)
    {
        if (state == null) throw new ArgumentNullException(nameof(state));
        var clear = JsonSerializer.SerializeToUtf8Bytes(new { v = 1, late = state.LateMinutes, slot = Text(state.Slot), tries = state.Tries, done = state.Done, lastAt = Text(state.LastAt) });
        if (!file.TrySave(clear)) throw new BitException(BitErrors.StoreFailed);
    }

    private static string Text(DateTime? time) => time?.ToString(Time, CultureInfo.InvariantCulture) ?? "";

    private static QuietState? Parse(JsonElement root)
    {
        if (root.ValueKind != JsonValueKind.Object || !Number(root, "late", QuietPlan.MaxLateMinutes, out var late) || !Number(root, "tries", int.MaxValue, out var tries)) return null;
        if (!root.TryGetProperty("done", out var done) || (done.ValueKind != JsonValueKind.True && done.ValueKind != JsonValueKind.False)) return null;
        return new QuietState(late, When(root, "slot"), tries, done.GetBoolean(), When(root, "lastAt"));
    }

    private static bool Number(JsonElement root, string name, int max, out int value)
    {
        value = 0;
        return root.TryGetProperty(name, out var found) && found.ValueKind == JsonValueKind.Number && found.TryGetInt32(out value) && value >= 0 && value <= max;
    }

    private static DateTime? When(JsonElement root, string name) =>
        RevisitFile.Text(root, name, out var text) && DateTime.TryParseExact(text, Time, CultureInfo.InvariantCulture, DateTimeStyles.None, out var time) ? time : (DateTime?)null;
}
