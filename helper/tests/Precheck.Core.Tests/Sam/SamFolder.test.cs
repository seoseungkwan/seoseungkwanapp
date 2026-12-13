using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using Precheck.Core.Protocol;
using Precheck.Core.Sam;
using Precheck.Core.Tests.Contact.Read;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Sam;

/// <summary>
/// spec sam-check REQ-13007: 도우미가 심평원 송신 프로그램 폴더에서 청구 파일을 찾고(sam.latest) 고른 하나를 읽는다.
/// 임시 폴더의 가짜 파일만 쓴다(기관기호 99999999, 이름 '가상환자NN'). 진짜 폴더 · 비트에 닿지 않는다.
/// </summary>
public sealed class SamFolderTests : IDisposable
{
    private const string Institution = "99999999";
    private static readonly DateTime Noon = new DateTime(2026, 12, 2, 12, 0, 0);

    private readonly string top = Path.Combine(Path.GetTempPath(), "sam-" + Guid.NewGuid().ToString("N"));

    private string In => Path.Combine(top, "HIRA", "DDMD", "sam", "in");

    public SamFolderTests() => Directory.CreateDirectory(In);

    private readonly List<string> links = new List<string>();

    public void Dispose()
    {
        foreach (var link in links) Directory.Delete(link); // 연결만 지운다(가리키는 폴더는 그대로)
        Directory.Delete(top, true);
    }

    // 머리줄: 실제 파일에서 본 자리(앞 6~8바이트 + 청구번호 10 + 서식 4 + 기관기호 8 + 7바이트 + 연월 6 + 명세서 수 6)
    private static byte[] Claim(string form, string month, int claims, int size = 400, string bill = "2026120001") =>
        Encoding.ASCII.GetBytes(((form == "C010" ? "020020  " : "090090") + bill + form + Institution + (form == "C010" ? "18 01 2" : "14 01 2")
            + month + claims.ToString().PadLeft(6) + "     8789740").PadRight(size));

    private string Put(string relative, byte[] bytes, DateTime? at = null)
    {
        var path = Path.Combine(In, relative.Replace('/', Path.DirectorySeparatorChar));
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllBytes(path, bytes);
        File.SetLastWriteTime(path, at ?? Noon);
        return path;
    }

    private List<JsonElement> Send(string args, params string[] roots)
    {
        var dispatcher = new Dispatcher(CommandTable.LoadEmbedded());
        SamCommands.Register(dispatcher, () => roots.Length > 0 ? roots : new[] { In });
        var sink = new ListSink();
        dispatcher.Handle(Encoding.UTF8.GetBytes(Requests.Envelope("sam.latest", args, ContactRig.Id)), sink);
        return sink.Replies;
    }

    private JsonElement List() => Replies.JoinJson(Send("{}"));

    private static string[] Rows(JsonElement list) => list.GetProperty("files").EnumerateArray().Select(f => string.Join(" ",
        f.GetProperty("place").GetString(), f.GetProperty("form").GetString(), f.GetProperty("month").GetString(),
        f.GetProperty("claims").ValueKind == JsonValueKind.Null ? "?" : f.GetProperty("claims").GetInt32().ToString(), f.GetProperty("at").GetString())).ToArray();

    private static string ErrorOf(List<JsonElement> replies)
    {
        var only = Assert.Single(replies);
        Assert.Equal("error", only.GetProperty("type").GetString());
        return only.GetProperty("code").GetString()!;
    }

    // ── AC-13007.1 찾기 ───────────

    [Fact(DisplayName = "AC-13007.1 안 보낸 것 · 보낸 것 · 보관된 것으로 나눠 종류 · 진료한 달 · 명세서 수 · 만든 때를 새것부터 낸다")]
    public void ListsByPlace()
    {
        Put("2026120001.GHP", Claim("H010", "202612", 1552), Noon.AddDays(10));
        Put("2026120003.CAR", Claim("C010", "202612", 31), Noon.AddDays(10).AddMinutes(1));
        Put("backup/202612/DMDAaI0QGiv/2026120002.GHP", Claim("H011", "202611", 216), Noon);
        Put("backup/202611/DMDAaH0aaaa/2026110001.GHP", Claim("H010", "202610", 71), Noon.AddMonths(-1));
        Put("SAMbackup/202612/2026120009.GHP", Claim("H010", "202611", 9), Noon.AddHours(-1));

        var list = List();
        Assert.Equal(1, list.GetProperty("v").GetInt32());
        Assert.True(list.GetProperty("found").GetBoolean());
        Assert.Equal(new[]
        {
            "new C010 202612 31 2026-12-12T12:01",
            "new H010 202612 1552 2026-12-12T12:00",
            "sent H011 202611 216 2026-12-02T12:00",
            "kept H010 202611 9 2026-12-02T11:00",
            "sent H010 202610 71 2026-11-02T12:00",
        }, Rows(list));
    }

    [Fact(DisplayName = "AC-13007.1 이름 · 확장자가 아니라 앞 80바이트로 가린다: 다른 글 파일 · 빈 파일 · 모르는 서식은 빠진다")]
    public void ReadsHeadNotName()
    {
        Put("EncResult.txt", Encoding.ASCII.GetBytes("OK"));
        Put("빈파일.GHP", new byte[0]);
        Put("2026120004.GHP", Claim("H099", "202612", 3));
        Put("확장자없음", Claim("H010", "202612", 5));

        Assert.Equal(new[] { "new H010 202612 5 2026-12-02T12:00" }, Rows(List()));
    }

    [Fact(DisplayName = "AC-13007.1 머리줄에 달이나 명세서 수가 없으면 모름(null)으로 낸다")]
    public void UnknownMonthAndCount()
    {
        Put("2026120001.GHP", Encoding.ASCII.GetBytes("0900902026120001H010" + Institution));

        var file = List().GetProperty("files")[0];
        Assert.Equal(JsonValueKind.Null, file.GetProperty("month").ValueKind);
        Assert.Equal(JsonValueKind.Null, file.GetProperty("claims").ValueKind);
    }

    [Fact(DisplayName = "AC-13007.1 안 보낸 것은 20개까지, 나머지는 새것부터 60개까지만 낸다")]
    public void Caps()
    {
        for (var i = 0; i < 25; i++) Put("new" + i + ".GHP", Claim("H010", "202612", i + 1), Noon.AddMinutes(i));
        for (var i = 0; i < 70; i++) Put("backup/2026" + (i % 12 + 1).ToString("00") + "/DMD" + i + "/a.GHP", Claim("H010", "202611", i + 1), Noon.AddDays(-i));

        var rows = Rows(List());
        Assert.Equal(20, rows.Count(r => r.StartsWith("new ", StringComparison.Ordinal)));
        Assert.Equal(60, rows.Count(r => r.StartsWith("sent ", StringComparison.Ordinal)));
        Assert.Contains("new H010 202612 25 2026-12-02T12:24", rows);
        Assert.Contains("sent H010 202611 1 2026-12-02T12:00", rows);
    }

    [Fact(DisplayName = "AC-13007.1 답에 파일 주소 · 파일 이름 · 기관기호 · 환자 글자가 없다")]
    public void NothingPrivate()
    {
        Put("backup/202612/DMDAaI0QGiv/2026120002.GHP", Claim("H011", "202611", 216).Concat(Encoding.UTF8.GetBytes(Fake.Name)).ToArray());

        var text = Replies.Join(Send("{}"));
        foreach (var word in new[] { Institution, "2026120002", "DMDAaI0QGiv", "HIRA", "GHP", Fake.Name, top }) Assert.DoesNotContain(word, text);
        Assert.Equal(new[] { "id", "place", "form", "month", "claims", "at" }, Json.Keys(Json.Parse(text).GetProperty("files")[0]));
    }

    // ── AC-13007.2 잠긴 파일 ───────────

    [Fact(DisplayName = "AC-13007.2 원본 폴더가 없거나 빈 잠긴 전송본만 때를 낸다. 열지 않는다")]
    public void LockedOnly()
    {
        Put("backup/202612/" + Institution + "DMDAaI0QGiv.enc", new byte[] { 1 });
        Put("backup/202612/DMDAaI0QGiv/2026120002.GHP", Claim("H011", "202611", 216));
        var locked = Put("backup/202612/" + Institution + "DMDAaI0POSi.enc", Claim("H010", "202611", 1552), Noon.AddMinutes(5));
        Put("backup/202612/" + Institution + "DMDAaBWEy7V.enc", new byte[] { 1 }, Noon.AddMinutes(-5));
        Directory.CreateDirectory(Path.Combine(In, "backup", "202612", "DMDAaBWEy7V"));

        using (new FileStream(locked, FileMode.Open, FileAccess.Read, FileShare.None)) // 열려고 하면 실패하게 막아 둔다
        {
            var list = List();
            Assert.Equal(new[] { "sent H011 202611 216 2026-12-02T12:00" }, Rows(list));
            Assert.Equal(new[] { "2026-12-02T12:05", "2026-12-02T11:55" }, list.GetProperty("locked").EnumerateArray().Select(e => e.GetString()));
        }
    }

    // ── AC-13007.3 하나 읽기 ───────────

    private string IdOf(int index = 0) => List().GetProperty("files")[index].GetProperty("id").GetString()!;

    [Fact(DisplayName = "AC-13007.3 고른 번호의 파일 하나를 바이트 그대로 조각으로 보낸다(1MB가 넘어도)")]
    public void ReadsPicked()
    {
        var bytes = Claim("H010", "202612", 1552, 1_600_000);
        bytes[500] = 0xb0;
        bytes[501] = 0xfe;
        bytes[502] = 0xff;
        Put("2026120001.GHP", bytes);

        var id = IdOf();
        Assert.Matches("^[0-9a-f]{16}$", id);
        var replies = Send("{\"pick\":\"" + id + "\"}");
        Assert.True(replies.Count > 3);
        var file = Replies.JoinJson(replies);
        Assert.Equal(new[] { "v", "data" }, Json.Keys(file));
        Assert.Equal(bytes, Convert.FromBase64String(file.GetProperty("data").GetString()!));
    }

    [Fact(DisplayName = "AC-13007.3 다른 프로그램이 쓰려고 연 파일도 읽고, 읽은 뒤 파일은 그대로다")]
    public void SharesWithWriter()
    {
        var path = Put("2026120001.GHP", Claim("H010", "202612", 3));
        using (new FileStream(path, FileMode.Open, FileAccess.ReadWrite, FileShare.ReadWrite | FileShare.Delete))
        {
            Assert.Equal("end", Send("{\"pick\":\"" + IdOf() + "\"}").Last().GetProperty("type").GetString());
        }
        Assert.Equal(Claim("H010", "202612", 3), File.ReadAllBytes(path));
        Assert.Equal(Noon, File.GetLastWriteTime(path));
    }

    [Fact(DisplayName = "AC-13007.3 목록에 없는 번호 · 옮겨진 파일 · 청구 파일이 아니게 된 파일은 E-SAM-GONE, 32MB를 넘으면 E-SAM-TOO-BIG")]
    public void Refuses()
    {
        var path = Put("2026120001.GHP", Claim("H010", "202612", 3));
        var id = IdOf();
        Assert.Equal("E-SAM-GONE", ErrorOf(Send("{\"pick\":\"0123456789abcdef\"}")));

        using (var file = new FileStream(path, FileMode.Open, FileAccess.Write, FileShare.ReadWrite)) file.SetLength(SamFolder.MaxBytes + 1);
        Assert.Equal("E-SAM-TOO-BIG", ErrorOf(Send("{\"pick\":\"" + id + "\"}")));

        File.WriteAllText(path, "다른 글");
        Assert.Equal("E-SAM-GONE", ErrorOf(Send("{\"pick\":\"" + id + "\"}")));

        File.Delete(path);
        Assert.Equal("E-SAM-GONE", ErrorOf(Send("{\"pick\":\"" + id + "\"}")));
    }

    [Fact(DisplayName = "AC-13007.3 다른 프로그램이 혼자 쥐고 있어 못 읽으면 E-SAM-FAILED다(자리에 없는 것과 다르다)")]
    public void HeldByOther()
    {
        var path = Put("2026120001.GHP", Claim("H010", "202612", 3));
        var id = IdOf();
        using (new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.None)) Assert.Equal("E-SAM-FAILED", ErrorOf(Send("{\"pick\":\"" + id + "\"}")));
        Assert.Equal("end", Send("{\"pick\":\"" + id + "\"}").Last().GetProperty("type").GetString());
    }

    [Theory(DisplayName = "AC-13007.3 웹이 주소를 줄 길이 없다: 모르는 칸 · 번호 모양이 아닌 pick은 E-HELPER-BAD-MESSAGE")]
    [InlineData("{\"path\":\"C:\\\\\"}")]
    [InlineData("{\"pick\":\"..\\\\..\\\\x\"}")]
    [InlineData("{\"pick\":\"0123456789ABCDEF\"}")]
    [InlineData("{\"pick\":\"\"}")]
    [InlineData("{\"pick\":null}")]
    [InlineData("{\"pick\":[\"0123456789abcdef\"]}")]
    public void NoPathFromWeb(string args) => Assert.Equal("E-HELPER-BAD-MESSAGE", ErrorOf(Send(args)));

    [Fact(DisplayName = "AC-13007.3 폴더 밖을 가리키는 연결(정션 · 링크)은 따라가지 않는다")]
    public void IgnoresLinks()
    {
        var outside = Path.Combine(top, "밖");
        Directory.CreateDirectory(outside);
        File.WriteAllBytes(Path.Combine(outside, "a.GHP"), Claim("H010", "202612", 7));
        Directory.CreateDirectory(Path.Combine(In, "backup", "202612"));
        Link(Path.Combine(In, "backup", "202612", "DMDlink"), outside);
        Link(Path.Combine(In, "SAMbackup"), outside);

        Assert.Empty(Rows(List()));
    }

    private void Link(string from, string to)
    {
        var windows = Path.DirectorySeparatorChar == '\\';
        var info = windows
            ? new ProcessStartInfo("cmd.exe", "/c mklink /J \"" + from + "\" \"" + to + "\"")
            : new ProcessStartInfo("ln", "-s \"" + to + "\" \"" + from + "\"");
        info.UseShellExecute = false;
        info.CreateNoWindow = true;
        info.RedirectStandardOutput = true;
        using var process = Process.Start(info)!;
        process.WaitForExit();
        Assert.True(Directory.Exists(from));
        links.Add(from);
    }

    // ── AC-13007.4 폴더 없음 ───────────

    [Fact(DisplayName = "AC-13007.4 비트 · 등록 없이 답하고, 폴더가 없으면 found false, 폴더가 비면 found true에 빈 목록")]
    public void NoFolder()
    {
        var none = Replies.JoinJson(Send("{}", Path.Combine(top, "없음")));
        Assert.False(none.GetProperty("found").GetBoolean());
        Assert.Equal(0, none.GetProperty("files").GetArrayLength());

        var empty = List();
        Assert.True(empty.GetProperty("found").GetBoolean());
        Assert.Equal(0, empty.GetProperty("files").GetArrayLength());
        Assert.Equal(0, empty.GetProperty("locked").GetArrayLength());
    }

    [Fact(DisplayName = "AC-13007.4 찾는 자리는 고정 디스크마다 HIRA\\DDMD\\sam\\in 하나다")]
    public void Roots()
    {
        var tail = Path.Combine("HIRA", "DDMD", "sam", "in");
        Assert.All(SamFolder.Roots(), root => Assert.EndsWith(tail, root, StringComparison.Ordinal));
    }
}
