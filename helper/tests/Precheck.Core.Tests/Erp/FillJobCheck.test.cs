using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using Precheck.Core.Erp;
using Xunit;

namespace Precheck.Core.Tests.Erp;

/// <summary>
/// 채울 숫자 쪽지 다시 보기(spec erp-tab AC-11415.3, design.md 5-1). 맞는 쪽지 · 틀린 쪽지는 웹 · ERP 화면 프로그램(readFillJob)과 같은 보기 파일
/// src/lib/erp/fillJob.cases.test.json을 읽는다(시험 프로젝트에 실음). 값은 모두 지어낸 것.
/// </summary>
public class FillJobCheckTests
{
    private static readonly JsonElement Cases = LoadCases();

    private static JsonElement LoadCases()
    {
        using var stream = typeof(FillJobCheckTests).Assembly.GetManifestResourceStream("fillJob.cases.test.json")
            ?? throw new InvalidDataException("보기 파일이 시험에 실려 있지 않다");
        using var json = JsonDocument.Parse(stream);
        return json.RootElement.Clone();
    }

    private static JsonElement Parse(string json)
    {
        using var document = JsonDocument.Parse(json);
        return document.RootElement.Clone();
    }

    public static IEnumerable<object[]> Good() => Cases.GetProperty("good").EnumerateArray().Select(c => new object[] { c.GetProperty("name").GetString()! });

    public static IEnumerable<object[]> Bad() => Cases.GetProperty("bad").EnumerateArray().Select(c => new object[] { c.GetProperty("name").GetString()! });

    private static JsonElement Job(string list, string name) =>
        Cases.GetProperty(list).EnumerateArray().Single(c => c.GetProperty("name").GetString() == name).GetProperty("job");

    [Theory(DisplayName = "AC-11415.3 웹과 같은 보기 파일의 맞는 쪽지는 받아 같은 뜻의 JSON으로 다시 쓴다")]
    [MemberData(nameof(Good))]
    public void GoodJobs(string name)
    {
        var job = Job("good", name);
        var written = FillJobCheck.Read(job);

        Assert.NotNull(written);
        Assert.True(JsonElement.DeepEquals(job, Parse(written!)), written);
        Assert.Equal(written, FillJobCheck.Read(written));
    }

    [Theory(DisplayName = "AC-11415.3 웹과 같은 보기 파일의 틀린 쪽지는 받지 않는다")]
    [MemberData(nameof(Bad))]
    public void BadJobs(string name)
    {
        Assert.Null(FillJobCheck.Read(Job("bad", name)));
    }

    [Fact(DisplayName = "AC-11415.3 보기 파일에 맞는 쪽지 · 틀린 쪽지가 빠짐없이 실렸다")]
    public void CasesLoaded()
    {
        Assert.True(Good().Count() >= 6);
        Assert.True(Bad().Count() >= 40);
    }

    private static string Many(int cells, int days)
    {
        var first = new DateTime(2026, 1, 1);
        var values = string.Join(",", Enumerable.Repeat("\"1\"", cells));
        return "{\"v\":1,\"id\":\"job-1\",\"hospital\":\"샘플\",\"source\":\"bit\",\"madeAt\":1765500000000,\"cells\":["
            + string.Join(",", Enumerable.Range(0, cells).Select(i => "{\"j\":2,\"field\":\"칸" + i + "\"}")) + "],\"days\":["
            + string.Join(",", Enumerable.Range(0, days).Select(i => "{\"date\":\"" + first.AddDays(i).ToString("yyyy-MM-dd") + "\",\"zero\":false,\"values\":[" + values + "]}")) + "]}";
    }

    [Fact(DisplayName = "AC-11415.3 300칸 · 366일까지 받고 301칸 · 367일은 받지 않는다")]
    public void Counts()
    {
        Assert.NotNull(FillJobCheck.Read(Many(300, 1)));
        Assert.Null(FillJobCheck.Read(Many(301, 1)));
        Assert.NotNull(FillJobCheck.Read(Many(1, 366)));
        Assert.Null(FillJobCheck.Read(Many(1, 367)));
    }

    [Fact(DisplayName = "AC-11415.3 2MB까지만 받는다(빈칸으로 늘린 글도 센다)")]
    public void Size()
    {
        var job = Jobs.Json();
        var size = Encoding.UTF8.GetByteCount(job);
        var fits = job.Insert(1, new string(' ', FillJobCheck.MaxBytes - size));

        Assert.Equal(2 * 1024 * 1024, FillJobCheck.MaxBytes);
        Assert.NotNull(FillJobCheck.Read(fits));
        Assert.Null(FillJobCheck.Read(fits.Insert(1, " ")));
        Assert.NotNull(FillJobCheck.Read(Parse(fits)));
        Assert.Null(FillJobCheck.Read(Parse(fits.Insert(1, " "))));
    }

    [Theory(DisplayName = "AC-11415.3 JSON에서만 생기는 틀림: 같은 열쇠 두 번 · 짝 없는 대리쌍 · JSON 아님 · 빈 글")]
    [InlineData("{\"v\":1,\"v\":1,")]
    [InlineData("{\"v\":1,\"zero\":true,")]
    public void JsonOnly(string head)
    {
        var job = Jobs.Json();
        Assert.Null(FillJobCheck.Read(job.Replace("{\"v\":1,", head)));
        Assert.Null(FillJobCheck.Read(job.Replace("\"zero\":false,", "\"zero\":false,\"zero\":false,")));
        Assert.Null(FillJobCheck.Read(job.Replace(Jobs.Hospital, "\\ud83d")));
        Assert.Null(FillJobCheck.Read(job.Replace("\"v\":1", "\"\\ud83d\":1")));
        Assert.Null(FillJobCheck.Read(job + "}"));
        Assert.Null(FillJobCheck.Read(""));
        Assert.Null(FillJobCheck.Read((string?)null));
        Assert.Null(FillJobCheck.Read(default(JsonElement)));
    }

    [Fact(DisplayName = "AC-11415.3 웹 trim이 빈칸으로 보는 글자(U+FEFF · U+3000)뿐인 이름은 빈 이름이다")]
    public void BlankNames()
    {
        Assert.Null(FillJobCheck.Read(Jobs.Json(hospital: "\\ufeff")));
        Assert.Null(FillJobCheck.Read(Jobs.Json(hospital: "\\u3000\\u00a0")));
        Assert.NotNull(FillJobCheck.Read(Jobs.Json(hospital: "\\ufeff샘플")));
    }
}
