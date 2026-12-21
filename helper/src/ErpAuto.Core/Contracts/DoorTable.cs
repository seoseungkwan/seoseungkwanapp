using System.IO;

namespace ErpAuto.Core.Contracts;

/// <summary>의사랑 도우미 창구 명령 표(spec uis-helper design.md 2.1). 읽기 · 검사는 트레이가 Precheck.Core의 CommandTable.Parse로 한다</summary>
public static class DoorTable
{
    private const string ResourceName = "uisCommands.json";

    /// <summary>도우미 안에 실린 uisCommands.json 바이트 그대로</summary>
    public static byte[] EmbeddedBytes()
    {
        using var stream = typeof(DoorTable).Assembly.GetManifestResourceStream(ResourceName)
            ?? throw new InvalidDataException(ResourceName);
        using var buffer = new MemoryStream();
        stream.CopyTo(buffer);
        return buffer.ToArray();
    }
}
