using System;
using System.IO;

namespace ErpAuto.Core.Tests;

/// <summary>시험마다 쓰고 지우는 내 권한 임시 폴더</summary>
public sealed class TestDir : IDisposable
{
    public string Path { get; } = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "erpauto-core-" + Guid.NewGuid().ToString("N"));

    public TestDir() => Directory.CreateDirectory(Path);

    public string File(string name) => System.IO.Path.Combine(Path, name);

    public void Dispose()
    {
        try { Directory.Delete(Path, true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }
}
