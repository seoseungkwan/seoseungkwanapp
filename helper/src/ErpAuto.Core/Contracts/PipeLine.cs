using System.IO;
using System.Text;

namespace ErpAuto.Core.Contracts;

/// <summary>
/// 관 한 줄 읽기 · 쓰기(design.md 4절): UTF-8 JSON 한 줄, 끝 `\n`. 일꾼 · 트레이 양쪽이 이것만 쓴다.
/// 한도를 넘거나 줄 중간에 끊기면 InvalidDataException(부르는 쪽이 관을 끊는다, AC-17003.7)
/// </summary>
public static class PipeLine
{
    /// <summary>규칙 340개(REQ-17024)가 든 export까지(1.0.2까지는 64KiB)</summary>
    public const int RequestMax = 256 * 1024;
    public const int UpdateMax = 64 * 1024 * 1024;
    public const int ReplyMax = 1024 * 1024;

    private static readonly UTF8Encoding Strict = new(false, true);

    /// <summary>한 줄(끝 `\n` 뺌). 깨끗한 끝(읽은 바이트 없음)이면 null</summary>
    public static string? Read(Stream stream, int max)
    {
        using var buffer = new MemoryStream();
        for (;;)
        {
            var b = stream.ReadByte();
            if (b < 0)
            {
                if (buffer.Length == 0) return null;
                throw new InvalidDataException(AutoErrors.PipeBad);
            }
            if (b == '\n') break;
            if (buffer.Length >= max) throw new InvalidDataException(AutoErrors.PipeBad);
            buffer.WriteByte((byte)b);
        }
        try
        {
            return Strict.GetString(buffer.ToArray());
        }
        catch (DecoderFallbackException)
        {
            throw new InvalidDataException(AutoErrors.PipeBad);
        }
    }

    public static void Write(Stream stream, string line)
    {
        if (line.IndexOf('\n') >= 0 || line.IndexOf('\r') >= 0) throw new InvalidDataException(AutoErrors.PipeBad);
        var bytes = Strict.GetBytes(line + "\n");
        stream.Write(bytes, 0, bytes.Length);
        stream.Flush();
    }
}
