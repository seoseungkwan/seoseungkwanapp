using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Precheck.Core.Bit;
using Precheck.Core.Protocol;
using Precheck.Core.Quiet;
using Precheck.Core.Tests.Bit;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Quiet;

/// <summary>REQ-18203(spec quiet-upload) 올리기 열쇠 맡기 · 묻기 · 읽기. 열쇠는 지어낸 값이다.</summary>
public class UploadKeysTests
{
    private static readonly CommandTable Table = CommandTable.LoadEmbedded();
    private static readonly string Key = string.Concat(Enumerable.Repeat("5e", 32));

    private sealed class Pc : System.IDisposable
    {
        public Pc()
        {
            Rig = new Rig().Registered();
            Keys = new UploadKeyStore(Rig.Folder, Rig.Protector, Gate);
            Services = new BitServices(Rig.Locator, Rig.Connector, Rig.Login, Rig.Confirm, Rig.Store, () => Rig.Today, uploadKeys: Keys);
        }

        public Rig Rig { get; }
        public QuietGate Gate { get; } = new QuietGate();
        public UploadKeyStore Keys { get; }
        public BitServices Services { get; }
        public List<string> Log { get; } = new List<string>();
        public string File => Path.Combine(Rig.Folder, UploadKeyStore.FileName);

        public JsonElement Ask(string args)
        {
            var dispatcher = new Dispatcher(Table, (cmd, code) => Log.Add(cmd + "|" + code));
            BitCommands.Register(dispatcher, Services);
            var sink = new ListSink();
            dispatcher.Handle(Encoding.UTF8.GetBytes(Requests.Envelope("bit.check", args, id: "k-1")), sink);
            return Assert.Single(sink.Replies);
        }

        public string? Answer(string ask) => Ask("{\"uploadKey\":\"" + ask + "\"}").GetProperty("data").GetProperty("uploadKey").GetString();

        public void Dispose() => Rig.Dispose();
    }

    private static string Sha(string text)
    {
        using var sha = SHA256.Create();
        return string.Concat(sha.ComputeHash(Encoding.UTF8.GetBytes(text)).Select(b => b.ToString("x2")));
    }

    [Fact(DisplayName = "AC-18203.1 64자리 16진수를 맡기면 잠가 저장하고 답에는 SHA-256만 준다. 새 열쇠를 맡기면 바뀐다")]
    public void SavesProtected()
    {
        using var pc = new Pc();
        Assert.False(pc.Keys.HasKey);
        Assert.Equal(Sha(Key), pc.Answer(Key));
        Assert.True(pc.Keys.HasKey);
        var bytes = Encoding.ASCII.GetString(File.ReadAllBytes(pc.File));
        Assert.DoesNotContain(Key, bytes);
        Assert.Equal(Sha(Key), new UploadKeyStore(pc.Rig.Folder, pc.Rig.Protector, pc.Gate).Answer("state"));
        var next = new string('0', 64);
        Assert.Equal(Sha(next), pc.Answer(next));
        Assert.Equal(Sha(next), pc.Answer("state"));
    }

    [Theory(DisplayName = "AC-18203.1 다른 모양은 거절하고 아무것도 저장하지 않는다")]
    [InlineData("\"\"")]
    [InlineData("\"5E5E\"")]
    [InlineData("\"READ\"")]
    [InlineData("null")]
    [InlineData("true")]
    public void RefusesOtherShapes(string value)
    {
        using var pc = new Pc();
        Assert.Equal("error", pc.Ask("{\"uploadKey\":" + value + "}").GetProperty("type").GetString());
        Assert.False(File.Exists(pc.File));
    }

    [Fact(DisplayName = "AC-18203.2 state는 저장된 열쇠의 SHA-256(없거나 못 풀면 빈 글자)만 주고, 칸을 보내지 않으면 답이 지금과 같다")]
    public void StateGivesHashOnly()
    {
        using var pc = new Pc();
        Assert.Equal("", pc.Answer("state"));
        pc.Answer(Key);
        Assert.Equal(Sha(Key), pc.Answer("state"));
        var plain = pc.Ask("{}").GetProperty("data");
        Assert.Equal(new[] { "steps", "registered", "institutionCode" }, plain.EnumerateObject().Select(p => p.Name));
        File.WriteAllBytes(pc.File, Encoding.ASCII.GetBytes("broken"));
        Assert.Equal("", pc.Answer("state"));
        Assert.False(pc.Keys.HasKey);
    }

    [Fact(DisplayName = "AC-18203.3 read는 도우미가 켠 조용한 올리기가 도는 동안만 열쇠를 준다. 열쇠 자리가 없는 도우미는 늘 빈 글자다")]
    public void ReadsOnlyWhileQuietRuns()
    {
        using var pc = new Pc();
        pc.Answer(Key);
        Assert.Equal("", pc.Answer("read"));
        Assert.False(pc.Gate.WasRead);
        pc.Gate.Open();
        Assert.Equal(Key, pc.Answer("read"));
        Assert.True(pc.Gate.WasRead);
        pc.Gate.Close();
        Assert.Equal("", pc.Answer("read"));
        pc.Gate.Open();
        Assert.False(pc.Gate.WasRead);

        var result = BitCheck.Run(pc.Rig.Services, "read");
        Assert.Equal("", result.UploadKey);
    }

    [Fact(DisplayName = "AC-18203.4 열쇠는 기록과 오류 답에 없다(저장 실패 때도)")]
    public void KeyIsNotLogged()
    {
        using var pc = new Pc();
        pc.Answer(Key);
        pc.Gate.Open();
        pc.Answer("read");
        // 저장 자리에 같은 이름의 폴더가 있어 쓰지 못한다
        File.Delete(pc.File);
        Directory.CreateDirectory(pc.File);
        var failed = pc.Ask("{\"uploadKey\":\"" + Key + "\"}");
        Assert.Equal("error", failed.GetProperty("type").GetString());
        Assert.DoesNotContain(Key, failed.GetRawText());
        Assert.DoesNotContain(pc.Log, line => line.Contains(Key) || line.Contains(Sha(Key)));
    }
}
