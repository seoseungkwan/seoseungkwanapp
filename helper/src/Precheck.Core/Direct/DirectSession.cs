using System;
using System.IO;
using Precheck.Core.Protocol;

namespace Precheck.Core.Direct;

/// <summary>창구가 쓰는 오류 번호. 문구는 웹 lib/errors.ts 한 곳에 있다.</summary>
public static class DirectErrors
{
    /// <summary>이미 붙은 연결이 있다(AC-10801.5). 확장이 두 번째 페이지에 보내는 것과 같은 번호·같은 뜻이다.</summary>
    public const string Busy = "E-BRIDGE-BUSY";
}

/// <summary>창구 연결 하나가 어떻게 끝났나.</summary>
public enum SessionEnd
{
    /// <summary>손잡기에서 막혔다(400·403, 또는 머리 전에 끊김). 명령은 하나도 받지 않았다.</summary>
    Rejected,

    /// <summary>이미 붙은 연결이 있어 E-BRIDGE-BUSY를 보내고 1013으로 닫았다.</summary>
    Busy,

    /// <summary>상대가 닫았거나 흐름이 끝났거나 프레임 규칙 어김으로 닫았다.</summary>
    Closed,

    /// <summary>처리기가 뜻밖의 예외로 죽어 1011로 닫았다. 부르는 쪽(창구 모드)은 새 도우미를 켜고 끝난다(design.md 4.2).</summary>
    Crashed,
}

/// <summary>
/// 바로 잇기 창구 연결 하나 (helper-direct design.md 4.1, AC-10801.2·.3·.5·.6).
/// 손잡기 → (바쁘면 E-BRIDGE-BUSY 오류 하나 + 1013 닫기) → 글 메시지마다 dispatcher.Handle(바이트, WsSink).
/// 네이티브 모드(MessageLoop)와 같은 명령 표·같은 검사·같은 답을 쓰고, 바뀌는 것은 나르는 틀뿐이다.
/// 기록(log)에는 명령 이름과 오류 번호만 넘긴다(요청 머리·글은 남기지 않는다).
/// </summary>
public static class DirectSession
{
    /// <summary>
    /// 연결 하나를 끝까지 돈다. isBusy는 손잡기를 지난 뒤 꼭 한 번만 부른다(참이면 바쁨으로 닫는다). 부르는 쪽은 여기서
    /// 붙은 연결 자리를 잡아도 된다(손잡기에서 막힌 연결은 자리를 잡지 않는다). 흐름을 닫는 것은 부르는 쪽이다.
    /// </summary>
    public static SessionEnd Run(Stream stream, CommandTable table, Dispatcher dispatcher, Action<string?, string?>? log, Func<bool> isBusy)
    {
        if (stream == null) throw new ArgumentNullException(nameof(stream));
        if (table == null) throw new ArgumentNullException(nameof(table));
        if (dispatcher == null) throw new ArgumentNullException(nameof(dispatcher));
        if (isBusy == null) throw new ArgumentNullException(nameof(isBusy));

        if (!Handshake(stream, table))
        {
            log?.Invoke(null, ErrorCodes.Rejected);
            return SessionEnd.Rejected;
        }

        var connection = new WsConnection(stream);
        if (isBusy())
        {
            connection.SendText(Envelope.Error("", DirectErrors.Busy));
            connection.Close(WsFrames.CloseTryAgainLater);
            log?.Invoke(null, DirectErrors.Busy);
            return SessionEnd.Busy;
        }

        var sink = new WsSink(connection);
        try
        {
            while (true)
            {
                var message = connection.ReadText();
                if (message == null) break;
                dispatcher.Handle(message, sink);
            }
        }
        catch (ReplyGoneException)
        {
            // 명령 도중 연결이 끊겼다(AC-10801.8): 다시 켜지 않고 자리를 놓는다. 기록은 Dispatcher가 명령 이름과 남겼다
            return SessionEnd.Closed;
        }
        catch (CommandCrashedException)
        {
            // Dispatcher가 명령 이름과 함께 이미 기록했다
            connection.Close(WsFrames.CloseInternalError);
            return SessionEnd.Crashed;
        }
        catch (Exception)
        {
            // 예외의 글은 쓰지 않는다
            log?.Invoke(null, ErrorCodes.Disconnected);
            connection.Close(WsFrames.CloseInternalError);
            return SessionEnd.Crashed;
        }

        var end = connection.End;
        if (end == WsEnd.ProtocolError || end == WsEnd.Unsupported || end == WsEnd.TooBig)
        {
            log?.Invoke(null, ErrorCodes.BadMessage);
        }
        return SessionEnd.Closed;
    }

    /// <summary>머리를 읽고 101·400·403을 쓴다. 101을 썼으면 true. 읽기가 깨지면 false(쓸 것도 없다).</summary>
    private static bool Handshake(Stream stream, CommandTable table)
    {
        HandshakeResult result;
        try
        {
            result = WsHandshake.Read(stream, table);
        }
        catch (IOException)
        {
            return false;
        }
        catch (ObjectDisposedException)
        {
            return false;
        }

        try
        {
            var response = WsHandshake.Response(result);
            stream.Write(response, 0, response.Length);
            stream.Flush();
        }
        catch (IOException)
        {
            return false;
        }
        catch (ObjectDisposedException)
        {
            return false;
        }
        return result.Ok;
    }
}
