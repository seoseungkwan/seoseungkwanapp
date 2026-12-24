using System;
using System.IO;
using System.Text.Json;
using Precheck.Core.Bit;
using Precheck.Core.Revisit;
using Precheck.Core.Store;

namespace Precheck.Core.Phone;

/// <summary>켬 표시 파일을 읽은 결과.</summary>
public enum PhoneHostSaved
{
    /// <summary>파일이 없다(켠 적이 없다).</summary>
    None,

    Off,
    On,

    /// <summary>파일은 있는데 읽을 수 없다. 켜져 있었는지 모르니 켜지 않되 전용 자리도 지우지 않는다.</summary>
    Broken,
}

/// <summary>늘 연결의 켬 표시(spec phone-always AC-19701.6). 켠 브라우저 종류를 함께 적어 그 뒤로 계속 그 브라우저를 쓴다. 로그인 정보는 없다.</summary>
public sealed class PhoneHostState
{
    public static readonly PhoneHostState Missing = new PhoneHostState(PhoneHostSaved.None, null);
    public static readonly PhoneHostState TurnedOff = new PhoneHostState(PhoneHostSaved.Off, null);
    public static readonly PhoneHostState Unreadable = new PhoneHostState(PhoneHostSaved.Broken, null);

    private PhoneHostState(PhoneHostSaved saved, string? browser)
    {
        Saved = saved;
        Browser = browser;
    }

    public PhoneHostSaved Saved { get; }

    /// <summary>켠 브라우저(chrome · edge). 켜져 있을 때만 있다.</summary>
    public string? Browser { get; }

    public static PhoneHostState TurnedOn(string browser) => new PhoneHostState(PhoneHostSaved.On, browser ?? throw new ArgumentNullException(nameof(browser)));
}

/// <summary><c>data\phone-always.dat</c>. 다른 저장 파일과 같은 틀(RevisitFile, DPAPI). 읽지 못하면 · 쓰지 못하면 E-STORE-FAILED.</summary>
public sealed class PhoneHostStateStore
{
    public const string FileName = "phone-always.dat";

    private const int Version = 1;
    private const long MaxBytes = 64 * 1024;

    private readonly RevisitFile file;

    public PhoneHostStateStore(string directory, IProtector protector) => file = new RevisitFile(directory, FileName, protector, MaxBytes);

    public PhoneHostState Load() => file.Load(Parse) ?? (File.Exists(file.FilePath) ? PhoneHostState.Unreadable : PhoneHostState.Missing);

    /// <summary>켜짐 · 꺼짐만 적는다.</summary>
    public void Save(PhoneHostState state)
    {
        if (state == null) throw new ArgumentNullException(nameof(state));
        if (state.Saved != PhoneHostSaved.On && state.Saved != PhoneHostSaved.Off) throw new ArgumentException("켜짐 · 꺼짐만 적는다", nameof(state));
        var clear = JsonSerializer.SerializeToUtf8Bytes(new { v = Version, on = state.Saved == PhoneHostSaved.On, browser = state.Browser ?? "" });
        if (!file.TrySave(clear)) throw new BitException(BitErrors.StoreFailed);
    }

    private static PhoneHostState? Parse(JsonElement root)
    {
        if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("v", out var v) || v.ValueKind != JsonValueKind.Number || !v.TryGetInt32(out var version) || version != Version) return null;
        if (!root.TryGetProperty("on", out var on)) return null;
        if (on.ValueKind == JsonValueKind.False) return PhoneHostState.TurnedOff;
        return on.ValueKind == JsonValueKind.True && RevisitFile.Text(root, "browser", out var browser) && browser.Length > 0 ? PhoneHostState.TurnedOn(browser) : null;
    }
}
