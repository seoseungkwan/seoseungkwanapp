using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using Precheck.Core.Erp;
using Precheck.Core.Protocol;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Erp;

/// <summary>erp.open 처리기(spec erp-tab AC-11415.3 · AC-11416.1 · .2 · .5 · .8, design.md 2-2 · 6-2): 쪽지 다시 보기 → 창 열기 → 답 하나.</summary>
public class ErpCommandsTests
{
    private sealed class Opener : IErpOpener
    {
        public List<string> Jobs { get; } = new List<string>();
        public ErpOpenResult Result { get; set; } = ErpOpenResult.Opened("chrome");

        public ErpOpenResult Open(string jobJson)
        {
            Jobs.Add(jobJson);
            return Result;
        }
    }

    private static (string[] Replies, List<string> Log) Handle(IErpOpener opener, string job)
    {
        var sink = new ListSink();
        var log = new List<string>();
        var dispatcher = new Dispatcher(CommandTable.LoadEmbedded(), (name, code) => log.Add(name + " " + code));
        ErpCommands.Register(dispatcher, opener);
        dispatcher.Handle(Encoding.UTF8.GetBytes(Requests.Envelope("erp.open", "{\"job\":" + job + "}")), sink);
        return (sink.Messages.Select(Encoding.UTF8.GetString).ToArray(), log);
    }

    [Theory(DisplayName = "AC-11416.1 맞는 쪽지면 다시 쓴 JSON을 넘겨 창을 열고 {v:1, opened:true, browser} 하나로 답한다")]
    [InlineData("chrome")]
    [InlineData("edge")]
    public void Opened(string browser)
    {
        var opener = new Opener { Result = ErpOpenResult.Opened(browser) };
        var (replies, log) = Handle(opener, Jobs.Json());

        Assert.Equal(new[] { FillJobCheck.Read(Jobs.Json())! }, opener.Jobs);
        Assert.Contains("\"type\":\"result\",\"data\":{\"v\":1,\"opened\":true,\"browser\":\"" + browser + "\"}", Assert.Single(replies));
        Assert.Equal(new[] { "erp.open " }, log);
    }

    [Theory(DisplayName = "AC-11415.3 틀린 쪽지면 창을 열지 않고 E-ERP-JOB이다")]
    [InlineData("{}")]
    [InlineData("{\"v\":1}")]
    public void BadJob(string job)
    {
        var opener = new Opener();
        var (replies, log) = Handle(opener, job);

        Assert.Empty(opener.Jobs);
        Assert.Contains("\"type\":\"error\",\"code\":\"E-ERP-JOB\"", Assert.Single(replies));
        Assert.Equal(new[] { "erp.open E-ERP-JOB" }, log);
    }

    [Fact(DisplayName = "AC-11415.3 2MB를 넘는 쪽지 · 모르는 칸이 든 쪽지도 창을 열지 않는다")]
    public void TooBig()
    {
        var opener = new Opener();
        Assert.Contains("E-ERP-JOB", Handle(opener, Jobs.Json().Insert(1, new string(' ', 2 * 1024 * 1024))).Replies[0]);
        Assert.Contains("E-ERP-JOB", Handle(opener, Jobs.Json().Insert(1, "\"url\":\"https://example.test\",")).Replies[0]);
        Assert.Empty(opener.Jobs);
    }

    [Theory(DisplayName = "AC-11416.2 AC-11416.5 창을 못 열면 그 번호로 답하고, 정해 두지 않은 번호는 E-ERP-OPEN으로 바꾼다")]
    [InlineData("E-ERP-NO-BROWSER", "E-ERP-NO-BROWSER")]
    [InlineData("E-ERP-BUSY", "E-ERP-BUSY")]
    [InlineData("E-ERP-OPEN", "E-ERP-OPEN")]
    [InlineData("E-ERP-JOB", "E-ERP-JOB")]
    [InlineData("비밀 글자", "E-ERP-OPEN")]
    [InlineData("E-OTHER", "E-ERP-OPEN")]
    public void Failed(string code, string expected)
    {
        var opener = new Opener { Result = ErpOpenResult.Failed(code) };
        var (replies, log) = Handle(opener, Jobs.Json());

        Assert.Contains("\"type\":\"error\",\"code\":\"" + expected + "\"", Assert.Single(replies));
        Assert.Equal(new[] { "erp.open " + expected }, log);
    }

    [Fact(DisplayName = "AC-11416.8 답과 기록에는 쪽지의 숫자 · 병원 이름이 없다(명령 이름과 오류 번호뿐)")]
    public void NothingLeaks()
    {
        foreach (var result in new[] { ErpOpenResult.Opened("edge"), ErpOpenResult.Failed("E-ERP-OPEN") })
        {
            var (replies, log) = Handle(new Opener { Result = result }, Jobs.Json());
            var text = string.Concat(replies) + string.Concat(log) + LogLine.Format(DateTimeOffset.Now, "erp.open", result.Code);
            Assert.DoesNotContain(Jobs.Hospital, text);
            Assert.DoesNotContain("98765", text);
            Assert.DoesNotContain("minesolution", text);
        }
    }
}
