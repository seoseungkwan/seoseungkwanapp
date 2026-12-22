using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using Precheck.Core.Erp;
using Xunit;

namespace Precheck.Core.Tests.Erp;

/// <summary>
/// ERP 화면에 넣을 글(spec erp-tab AC-11416.4 · AC-11418.2, design.md 6-2): 실은 erp-fill.js 글 + 한 줄(쪽지를 글자 값으로 싸서 부르기).
/// 감싸개(erp-window.dotnet.test.ts)가 여기서 쓴 글을 Node로 돌려 같은 쪽지가 나오는지 다시 본다.
/// </summary>
public class FillScriptTests
{
    private const string Head = "sskErpFillStart(JSON.parse(\"";
    private const string Tail = "\"), globalThis.sskErpFill)";

    /// <summary>글에서 쪽지 글자 값(따옴표 안)을 꺼낸다.</summary>
    private static string Literal(string script)
    {
        var line = script.Split('\n').Single(l => l.StartsWith(Head, StringComparison.Ordinal));
        Assert.EndsWith(Tail, line);
        return line.Substring(Head.Length, line.Length - Head.Length - Tail.Length);
    }

    [Fact(DisplayName = "AC-11418.2 도우미 안에 erp-fill.js가 저장소 파일 글자 그대로 실려 있다")]
    public void Embedded()
    {
        var program = FillScript.Load();
        Assert.Contains("var sskErpFillStart = (() => {", program);
        Assert.Contains("sskErpFillStart = sskErpFillStart.sskErpFillStart;", program);
        Assert.Contains("https://erp.minesolution.com/h/closing", program);
        // 감싸개가 저장소 파일과 견준다
        File.WriteAllText(Path.Combine(AppContext.BaseDirectory, "erp-fill-embedded.out.js"), program, new UTF8Encoding(false));
    }

    [Fact(DisplayName = "AC-11416.4 넣는 글 = ERP 주소가 아니면 첫 줄에서 끝 + erp-fill.js 그대로 + 쪽지를 싸서 부르는 한 줄")]
    public void Shape()
    {
        var job = FillJobCheck.Read(Jobs.Json())!;
        var script = FillScript.Build(job);

        Assert.StartsWith("if (location.origin === \"https://erp.minesolution.com\") ", script);
        Assert.Contains(FillScript.Load(), script);
        Assert.Equal(job, JsonSerializer.Deserialize<string>("\"" + Literal(script) + "\""));
        Assert.Equal("https://erp.minesolution.com/h/closing", FillScript.ClosingUrl);
        Assert.Equal("sskErpFill", FillScript.BindingName);
    }

    [Fact(DisplayName = "AC-11416.4 쪽지 글자 값은 따옴표 · 역슬래시 · 줄 나눔 글자(U+2028 · U+2029) · </script · <!--가 있어도 글 밖으로 나가지 않는다")]
    public void Quoting()
    {
        const string Nasty = "\\\"a\\\\b</script><!--\\u2028\\u2029'`${x}😀\\\");alert(1)//";
        var job = FillJobCheck.Read(Jobs.Json(hospital: Nasty))!;
        Assert.NotNull(job);
        var literal = Literal(FillScript.Build(job));

        Assert.DoesNotContain("<", literal);
        Assert.DoesNotContain("\u2028", literal);
        Assert.DoesNotContain("\u2029", literal);
        Assert.DoesNotContain("\"", literal.Replace("\\\"", ""));
        Assert.Equal(job, JsonSerializer.Deserialize<string>("\"" + literal + "\""));

        // 감싸개가 Node로 돌려 본다: 진짜 프로그램 대신 받은 것을 남기는 작은 글
        const string Probe = "function sskErpFillStart(job, channel) { globalThis.got = { job, channel } }";
        File.WriteAllText(Path.Combine(AppContext.BaseDirectory, "erp-fill-script.out.js"),
            FillScript.Build(job, Probe, FillScript.Origin), new UTF8Encoding(false));
        File.WriteAllText(Path.Combine(AppContext.BaseDirectory, "erp-fill-script.out.json"), job, new UTF8Encoding(false));
        File.WriteAllText(Path.Combine(AppContext.BaseDirectory, "erp-fill-whole.out.js"), FillScript.Build(job), new UTF8Encoding(false));
    }
    [Fact(DisplayName = "AC-17013.1 옵션 없는 Build(job)은 지금 글자 그대로이고, auto 옵션이면 부르는 줄에 셋째 인자 {auto, skipConfirmed}만 붙는다")]
    public void AutoOptions()
    {
        var job = FillJobCheck.Read(Jobs.Json())!;
        var plain = FillScript.Build(job);
        Assert.Equal(plain, FillScript.Build(job, (FillOptions?)null));
        Assert.Equal(plain, FillScript.Build(job, FillScript.Load(), FillScript.Origin, null));

        var auto = FillScript.Build(job, new FillOptions { Auto = true, SkipConfirmed = true });
        var line = auto.Split('\n').Single(l => l.StartsWith(Head, StringComparison.Ordinal));
        Assert.EndsWith("\"), globalThis.sskErpFill, {\"auto\":true,\"skipConfirmed\":true})", line);
        Assert.Equal(plain.Replace("globalThis.sskErpFill)", "globalThis.sskErpFill, {\"auto\":true,\"skipConfirmed\":true})"), auto);

        var noSkip = FillScript.Build(job, "function sskErpFillStart() {}", FillScript.Origin, new FillOptions { Auto = true });
        Assert.Contains("globalThis.sskErpFill, {\"auto\":true,\"skipConfirmed\":false})", noSkip);
    }
}
