using System;

namespace Precheck.Core.Protocol;

/// <summary>hello 답 모양을 고르는 도우미 모드(helper-direct design.md 4.1).</summary>
public enum HelloMode
{
    /// <summary>크롬이 켠 네이티브 메시징: {helperVersion, protocol}. 확장이 제 칸을 더해 웹에 넘긴다.</summary>
    Native,

    /// <summary>바로 잇기 창구(--serve): {helperVersion, protocol, link:"direct"} (AC-10801.7).</summary>
    Direct,
}

/// <summary>hello → result {helperVersion, protocol} (AC-001.4). 웹이 청구 화면을 열 때마다 버전을 맞춘다(design.md 4-4).</summary>
public static class Hello
{
    public const string Name = "hello";

    /// <summary>창구 모드 hello의 link 값. 웹은 이 값으로 바로 잇기 모양(세 칸)을 알아본다(AC-10806.2).</summary>
    public const string DirectLink = "direct";

    /// <summary>네이티브 모드. 답은 지금과 바이트까지 같다.</summary>
    public static void Register(Dispatcher dispatcher, CommandTable table) => Register(dispatcher, table, HelloMode.Native);

    /// <summary>
    /// 모드에 맞는 hello를 붙인다. onHello는 hello 답을 보낸 뒤 매번 한 번 부른다(창구 모드의 새 판 확인 등이 붙는 자리,
    /// AC-10808.1). 오래 걸리는 일은 부르는 쪽이 뒤로 넘기고, 던지지 않아야 한다(던지면 명령이 죽은 것으로 본다).
    /// version은 답할 판이다(없으면 비트 도우미 판). 의사랑 도우미만 제 판을 준다(uis-helper AC-18101.3).
    /// </summary>
    public static void Register(Dispatcher dispatcher, CommandTable table, HelloMode mode, Action? onHello = null, string? version = null)
    {
        if (dispatcher == null) throw new ArgumentNullException(nameof(dispatcher));
        if (table == null) throw new ArgumentNullException(nameof(table));

        var protocol = table.Protocol;
        var helperVersion = version ?? HelperVersion.Value;
        object data = mode == HelloMode.Direct
            ? new { helperVersion, protocol, link = DirectLink }
            : new { helperVersion, protocol };
        dispatcher.Register(Name, (request, sink) =>
        {
            sink.Send(Envelope.Result(request.Id, data));
            onHello?.Invoke();
        });
    }
}
