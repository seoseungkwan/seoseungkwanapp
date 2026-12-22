namespace Precheck.Core.Quiet;

/// <summary>
/// 올리기 열쇠를 읽을 수 있는 때(spec quiet-upload AC-18203.3): 창구 모드 도우미가 스스로 켠 조용한 올리기가 도는 동안만 열린다.
/// 네이티브 모드(확장 길)에서는 아무도 열지 않아 늘 닫혀 있다. 여러 스레드(시계 · 연결)가 함께 본다.
/// </summary>
public sealed class QuietGate
{
    private volatile bool open;
    private volatile bool wasRead;
    private volatile bool done;

    public bool IsOpen => open;

    /// <summary>연 뒤 열쇠를 읽어 갔나(조용한 쪽이 살아 있다는 표시, AC-18206.6).</summary>
    public bool WasRead => wasRead;

    /// <summary>연 뒤 쪽이 끝까지 했다고 알렸나(AC-18203.7). 문을 닫아도 남고, 다시 열면 지워진다.</summary>
    public bool IsDone => done;

    public void Open()
    {
        wasRead = false;
        done = false;
        open = true;
    }

    public void Close() => open = false;

    /// <summary>읽어도 되면 읽었다고 적고 true.</summary>
    public bool TryRead()
    {
        if (!open) return false;
        wasRead = true;
        return true;
    }

    /// <summary>끝까지 했다고 적는다. 닫혀 있으면(사람이 온 뒤) 듣지 않는다.</summary>
    public void MarkDone()
    {
        if (open) done = true;
    }
}
