using System.Collections.Generic;
using System.Text;
using Precheck.Core.Protocol;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Direct;

/// <summary>hello 답: 창구 모드는 세 칸, 네이티브는 지금 두 칸 그대로(design.md 4.1 Hello, AC-10801.7).</summary>
public class HelloDirectTests
{
    private static readonly CommandTable Table = CommandTable.LoadEmbedded();

    private static byte[] HelloReply(Dispatcher dispatcher, string id = "h-1")
    {
        var sink = new ListSink();
        dispatcher.Handle(Encoding.UTF8.GetBytes(Requests.Envelope("hello", "{}", id)), sink);
        return Assert.Single(sink.Messages);
    }

    [Fact(DisplayName = "AC-10801.7 창구 모드 hello의 data는 정확히 {helperVersion, protocol, link:'direct'} 차례 그대로")]
    public void DirectHelloHasThreeFields()
    {
        var dispatcher = new Dispatcher(Table);
        Precheck.Core.Protocol.Hello.Register(dispatcher, Table, HelloMode.Direct);

        var reply = HelloReply(dispatcher);

        Assert.Equal(
            "{\"v\":1,\"id\":\"h-1\",\"type\":\"result\",\"data\":{\"helperVersion\":\"" + HelperVersion.Value
            + "\",\"protocol\":" + Table.Protocol + ",\"link\":\"direct\"}}",
            Encoding.UTF8.GetString(reply));
        Assert.Equal("direct", Precheck.Core.Protocol.Hello.DirectLink);
    }

    [Fact(DisplayName = "AC-10801.7 네이티브 hello는 지금과 바이트까지 같다(두 칸 {helperVersion, protocol}, link 없음)")]
    public void NativeHelloUnchanged()
    {
        var expected = Envelope.Result("h-1", new { helperVersion = HelperVersion.Value, protocol = Table.Protocol });

        var twoArgs = new Dispatcher(Table);
        Precheck.Core.Protocol.Hello.Register(twoArgs, Table);
        Assert.Equal(expected, HelloReply(twoArgs));
        Assert.Equal(
            "{\"v\":1,\"id\":\"h-1\",\"type\":\"result\",\"data\":{\"helperVersion\":\"" + HelperVersion.Value + "\",\"protocol\":" + Table.Protocol + "}}",
            Encoding.UTF8.GetString(HelloReply(twoArgs)));

        var named = new Dispatcher(Table);
        Precheck.Core.Protocol.Hello.Register(named, Table, HelloMode.Native);
        Assert.Equal(expected, HelloReply(named));
    }

    [Fact(DisplayName = "AC-10801.7 hello를 받을 때마다 답을 보낸 뒤 onHello를 한 번 부른다(새 판 확인 등이 붙는 자리)")]
    public void OnHelloRunsAfterReply()
    {
        var dispatcher = new Dispatcher(Table);
        var sink = new ListSink();
        var seen = new List<int>();
        Precheck.Core.Protocol.Hello.Register(dispatcher, Table, HelloMode.Direct, () => seen.Add(sink.Messages.Count));

        dispatcher.Handle(Encoding.UTF8.GetBytes(Requests.Envelope("hello", "{}", "h-1")), sink);
        dispatcher.Handle(Encoding.UTF8.GetBytes(Requests.Envelope("hello", "{}", "h-2")), sink);

        Assert.Equal(new[] { 1, 2 }, seen);
    }

    [Fact(DisplayName = "AC-10801.7 hello 모양이 틀리면(args에 칸) onHello를 부르지 않고 E-HELPER-BAD-MESSAGE")]
    public void BadHelloDoesNotCallHook()
    {
        var dispatcher = new Dispatcher(Table);
        var calls = 0;
        Precheck.Core.Protocol.Hello.Register(dispatcher, Table, HelloMode.Direct, () => calls++);

        var sink = new ListSink();
        dispatcher.Handle(Encoding.UTF8.GetBytes(Requests.Envelope("hello", "{\"x\":1}", "h-1")), sink);

        Assert.Equal(0, calls);
        Assert.Equal("E-HELPER-BAD-MESSAGE", Assert.Single(sink.Replies).GetProperty("code").GetString());
    }
}
