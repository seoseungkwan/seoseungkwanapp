using System;
using System.IO;
using System.Threading;

namespace Precheck.Windows.Update;

/// <summary>
/// 새 도우미의 '준비됨' 신호(design.md 7.3 5~6): 옛 도우미가 이 윈도 세션(Local\)에 이름 있는 이벤트를 새로 만들고 그 이름을
/// <c>--ready</c>로 넘긴다. 새 도우미는 창구를 들은 뒤 <see cref="Set"/>으로 켠다. 이름은 우리 앞글자 + 새 GUID라 남의 이벤트를 켜지 않는다.
/// </summary>
public sealed class ReadySignal : IDisposable
{
    /// <summary>준비됨 이벤트 이름 앞글자. 뒤는 GUID(32자 16진).</summary>
    public const string Prefix = @"Local\SeoseungkwanPrecheckHelper.Ready.";

    private readonly EventWaitHandle handle;

    private ReadySignal(string name, EventWaitHandle handle)
    {
        Name = name;
        this.handle = handle;
    }

    public string Name { get; }

    /// <summary>꺼진 새 이벤트를 만든다(같은 이름이 이미 있으면 다른 이름으로).</summary>
    public static ReadySignal CreateNew()
    {
        for (var attempt = 0; ; attempt++)
        {
            var name = Prefix + Guid.NewGuid().ToString("N");
            var handle = new EventWaitHandle(false, EventResetMode.ManualReset, name, out var createdNew);
            if (createdNew) return new ReadySignal(name, handle);
            handle.Dispose();
            if (attempt >= 3) throw new IOException("준비됨 이벤트를 새로 만들지 못했다");
        }
    }

    /// <summary>켜질 때까지 기다린다. 켜졌으면 true.</summary>
    public bool Wait(TimeSpan timeout) => handle.WaitOne(timeout < TimeSpan.Zero ? TimeSpan.Zero : timeout);

    /// <summary>새 도우미 쪽: 옛 도우미가 만든 이벤트를 켠다. 우리 이름이 아니거나 이벤트가 없으면(옛 도우미가 이미 포기함) false.</summary>
    public static bool Set(string? name)
    {
        if (name == null || !name.StartsWith(Prefix, StringComparison.Ordinal) || name.Length != Prefix.Length + 32) return false;
        try
        {
            if (!EventWaitHandle.TryOpenExisting(name, out var existing)) return false;
            using (existing) return existing.Set();
        }
        catch (Exception e) when (e is UnauthorizedAccessException || e is IOException || e is ArgumentException || e is WaitHandleCannotBeOpenedException)
        {
            return false;
        }
    }

    public void Dispose() => handle.Dispose();
}
