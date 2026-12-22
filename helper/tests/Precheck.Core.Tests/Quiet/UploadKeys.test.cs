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
            Keys = Store(quietLink: false);
        }

        public Rig Rig { get; }
        public QuietGate Gate { get; } = new QuietGate();
        public UploadKeyStore Keys { get; }
        public List<string> Log { get; } = new List<string>();
        public string File => Path.Combine(Rig.Folder, UploadKeyStore.FileName);

        public UploadKeyStore Store(bool quietLink) => new UploadKeyStore(Rig.Folder, Rig.Protector, Gate, quietLink);

        /// <param name="quiet">도우미가 켠 조용한 브라우저의 연결인가(창구가 가린다).</param>
        public JsonElement Ask(string args, bool quiet = false)
        {
            var dispatcher = new Dispatcher(Table, (cmd, code) => Log.Add(cmd + "|" + code));
            BitCommands.Register(dispatcher, new BitServices(Rig.Locator, Rig.Connector, Rig.Login, Rig.Confirm, Rig.Store, () => Rig.Today, uploadKeys: Store(quiet)));
            var sink = new ListSink();
            dispatcher.Handle(Encoding.UTF8.GetBytes(Requests.Envelope("bit.check", args, id: "k-1")), sink);
            return Assert.Single(sink.Replies);
        }

        public string? Answer(string ask, bool quiet = false) => Ask("{\"uploadKey\":\"" + ask + "\"}", quiet).GetProperty("data").GetProperty("uploadKey").GetString();

        public bool HasKey => Keys.Has(Synthetic.ProfileId);

        /// <summary>저장 파일을 이 글로 바꾼다(다른 저장 파일과 같은 틀로 잠가서).</summary>
        public void WriteFile(string json) =>
            System.IO.File.WriteAllBytes(File, Encoding.ASCII.GetBytes("PRECHECK-STORE-1\n").Concat(Rig.Protector.Protect(Encoding.UTF8.GetBytes(json))).ToArray());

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
        Assert.False(pc.HasKey);
        Assert.Equal(Sha(Key), pc.Answer(Key));
        Assert.True(pc.HasKey);
        var bytes = Encoding.ASCII.GetString(File.ReadAllBytes(pc.File));
        Assert.DoesNotContain(Key, bytes);
        Assert.Equal(Sha(Key), pc.Store(quietLink: false).Answer("state", Synthetic.ProfileId));
        var next = new string('0', 64);
        Assert.Equal(Sha(next), pc.Answer(next));
        Assert.Equal(Sha(next), pc.Answer("state"));
    }

    [Theory(DisplayName = "AC-18203.1 다른 모양은 거절하고 아무것도 저장하지 않는다")]
    [InlineData("\"\"")]
    [InlineData("\"5E5E\"")]
    [InlineData("\"READ\"")]
    [InlineData("\"Done\"")]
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
        Assert.False(pc.HasKey);
    }

    [Fact(DisplayName = "AC-18203.3 read는 도우미가 켠 조용한 올리기가 도는 동안만 열쇠를 준다. 열쇠 자리가 없는 도우미는 늘 빈 글자다")]
    public void ReadsOnlyWhileQuietRuns()
    {
        using var pc = new Pc();
        pc.Answer(Key);
        Assert.Equal("", pc.Answer("read", quiet: true));
        Assert.False(pc.Gate.WasRead);
        pc.Gate.Open();
        Assert.Equal(Key, pc.Answer("read", quiet: true));
        Assert.True(pc.Gate.WasRead);
        pc.Gate.Close();
        Assert.Equal("", pc.Answer("read", quiet: true));
        pc.Gate.Open();
        Assert.False(pc.Gate.WasRead);

        var result = BitCheck.Run(pc.Rig.Services, "read");
        Assert.Equal("", result.UploadKey);
    }

    [Fact(DisplayName = "AC-18203.3 문이 열린 동안에도 보통 연결(도우미가 켠 브라우저로 가리지 못한 연결 포함)이 read를 보내면 빈 글자이고, 조용한 쪽이 읽은 것으로 치지 않는다")]
    public void OtherLinksNeverReadTheKey()
    {
        using var pc = new Pc();
        pc.Answer(Key);
        pc.Gate.Open();
        Assert.Equal("", pc.Answer("read"));
        Assert.False(pc.Gate.WasRead);
        Assert.Equal(Key, pc.Answer("read", quiet: true));
    }

    [Fact(DisplayName = "AC-18203.3 AC-18207.6 이 등록의 열쇠가 없으면 도우미가 켠 브라우저의 read에만 none이다(병원 알아보기를 시작하라는 뜻). 보통 연결 · 닫힌 문 · 등록 없음은 빈 글자다")]
    public void TellsTheQuietLinkThereIsNoKey()
    {
        using var pc = new Pc();
        Assert.Equal("", pc.Answer("read", quiet: true));
        pc.Gate.Open();
        Assert.Equal("", pc.Answer("read"));
        Assert.Equal("none", pc.Answer("read", quiet: true));
        Assert.True(pc.Gate.WasRead);
        // 알아본 뒤 같은 연결이 맡기면 그다음부터 그 열쇠다
        Assert.Equal(Sha(Key), pc.Answer(Key, quiet: true));
        Assert.Equal(Key, pc.Answer("read", quiet: true));

        using var rig = new Rig();
        var gate = new QuietGate();
        gate.Open();
        Assert.Equal("", new UploadKeyStore(rig.Folder, rig.Protector, gate, quietLink: true).Answer("read", null));
    }

    [Fact(DisplayName = "AC-18203.7 done은 문이 열린 동안 조용한 연결이 보낼 때만 끝까지 했다고 적고, 답은 늘 빈 글자다. 다시 열면 지워진다")]
    public void DoneOnlyFromTheQuietLink()
    {
        using var pc = new Pc();
        pc.Answer(Key);
        Assert.Equal("", pc.Answer("done", quiet: true));
        Assert.False(pc.Gate.IsDone);
        pc.Gate.Open();
        Assert.Equal("", pc.Answer("done"));
        Assert.False(pc.Gate.IsDone);
        Assert.Equal("", pc.Answer("done", quiet: true));
        Assert.True(pc.Gate.IsDone);
        // 문을 닫아도 남아 있어 도우미가 볼 수 있다
        pc.Gate.Close();
        Assert.True(pc.Gate.IsDone);
        pc.Gate.Open();
        Assert.False(pc.Gate.IsDone);
        Assert.Equal(Sha(Key), pc.Answer("state"));
    }

    [Fact(DisplayName = "AC-18203.6 등록이 바뀌거나 없어지면 옛 열쇠는 없는 것이다(state는 빈 글자 · read는 none, 준비 안 됨). 새로 맡기면 새 등록의 것이 된다")]
    public void BoundToRegistration()
    {
        using var pc = new Pc();
        pc.Answer(Key);
        var other = new string('b', 32);
        pc.Rig.Store.Save(Synthetic.Registration(profileId: other));
        pc.Gate.Open();
        Assert.Equal("", pc.Answer("state"));
        Assert.Equal("none", pc.Answer("read", quiet: true));
        Assert.False(pc.Keys.Has(other));
        Assert.False(pc.Keys.Has(null));

        var next = new string('7', 64);
        Assert.Equal(Sha(next), pc.Answer(next));
        Assert.Equal(next, pc.Answer("read", quiet: true));
        Assert.True(pc.Keys.Has(other));
    }

    [Fact(DisplayName = "AC-18203.6 등록이 없는 PC에는 열쇠를 맡지 않는다. 어느 등록의 것인지 적히지 않은 파일도 없는 열쇠다")]
    public void NeedsRegistration()
    {
        using var rig = new Rig();
        var keys = new UploadKeyStore(rig.Folder, rig.Protector, new QuietGate(), quietLink: false);
        Assert.Equal("", keys.Answer(Key, null));
        Assert.False(File.Exists(Path.Combine(rig.Folder, UploadKeyStore.FileName)));

        using var pc = new Pc();
        pc.Answer(Key);
        pc.WriteFile("{\"v\":1,\"key\":\"" + Key + "\"}");
        Assert.False(pc.HasKey);
        Assert.Equal("", pc.Answer("state"));
        pc.WriteFile("{\"v\":1,\"key\":\"" + Key + "\",\"owner\":\"" + Synthetic.ProfileId + "\"}");
        Assert.True(pc.HasKey);
    }

    [Fact(DisplayName = "AC-18203.4 열쇠는 기록과 오류 답에 없다(저장 실패 때도)")]
    public void KeyIsNotLogged()
    {
        using var pc = new Pc();
        pc.Answer(Key);
        pc.Gate.Open();
        pc.Answer("read", quiet: true);
        // 저장 자리에 같은 이름의 폴더가 있어 쓰지 못한다
        File.Delete(pc.File);
        Directory.CreateDirectory(pc.File);
        var failed = pc.Ask("{\"uploadKey\":\"" + Key + "\"}");
        Assert.Equal("error", failed.GetProperty("type").GetString());
        Assert.DoesNotContain(Key, failed.GetRawText());
        Assert.DoesNotContain(pc.Log, line => line.Contains(Key) || line.Contains(Sha(Key)));
    }
}
