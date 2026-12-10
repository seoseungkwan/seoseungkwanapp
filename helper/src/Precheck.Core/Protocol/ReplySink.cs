using System;
using System.IO;

namespace Precheck.Core.Protocol;

/// <summary>답 봉투(UTF-8 JSON 한 메시지)를 받는 곳. 도우미에서는 표준 출력 틀, 시험에서는 목록.</summary>
public interface IReplySink
{
    void Send(byte[] utf8Json);
}

/// <summary>
/// 창구 모드에서 웹 연결이 끊겨 답을 보낼 곳이 없다(helper-direct AC-10801.8). 이것을 받은 명령은 멈추고
/// 세션은 자리를 놓는다(확장 길에서 크롬이 도우미를 끄는 것과 같은 뜻). IOException이 아니다: bit.input은
/// 이것을 '닫힘'으로 보지 않고 HostSignal(30분)이 정할 때까지 이어 간다(AC-10803.1).
/// </summary>
public sealed class ReplyGoneException : Exception
{
    public ReplyGoneException() : base("답 받을 연결이 끊겼다") { }
}

/// <summary>표준 출력에 메시지 틀로만 쓴다(AC-001.6).</summary>
internal sealed class StreamSink : IReplySink
{
    private readonly Stream output;

    public StreamSink(Stream output)
    {
        this.output = output ?? throw new ArgumentNullException(nameof(output));
    }

    public void Send(byte[] utf8Json) => Framing.WriteMessage(output, utf8Json);
}
