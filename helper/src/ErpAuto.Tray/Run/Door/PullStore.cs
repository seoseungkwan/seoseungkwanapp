using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using ErpAuto.Core.Contracts;
using Precheck.Core.Protocol;
using Precheck.Core.Store;

namespace ErpAuto.Tray.Run.Door;

/// <summary>창구가 웹에 돌려주는 번호. 글은 웹 lib/errors.ts에 있다</summary>
public static class DoorErrors
{
    public const string OtherClinic = "E-UIS-OTHER-CLINIC";
    public const string NotPaired = "E-UIS-NOT-PAIRED";
    /// <summary>이 PC 파일을 못 읽음 · 못 씀 · 못 풂</summary>
    public const string Store = "E-UIS-STORE";
    /// <summary>닫힌 불러오기에 부탁함</summary>
    public const string Pull = "E-UIS-PULL";
}

/// <summary>
/// 이 PC에 둔 불러온 자료와 병원 짝(spec uis-helper REQ-18102 · 18106, design.md 2.4): `store\&lt;이름&gt;.dat` · `store\pair.dat`.
/// 잠그기는 DPAPI(지금 윈도 사용자, 열쇠 글 <see cref="Entropy"/>). 잠그기 전 바이트는 메모리에만 있고, 예외 글에는 번호뿐이다
/// </summary>
public sealed class PullStore
{
    public const string Entropy = "uis-helper-store-1";
    /// <summary>이름 하나의 한도(잠그기 전)</summary>
    public const int MaxBytes = 64 * 1024 * 1024;

    private const string PairName = "pair", QuietName = "quiet", Ext = ".dat", TempExt = ".tmp";
    private static readonly Regex Name = new(@"^(?:m-\d{4}-(?:0[1-9]|1[0-2])|people|rsv|marks|index)\z", RegexOptions.CultureInvariant);
    private static readonly Regex Hash = new(@"^[0-9a-f]{64}\z", RegexOptions.CultureInvariant);

    private readonly string dir;
    private readonly IProtector protector;
    private readonly int maxBytes;
    private readonly object gate = new();

    // 모으는 중인 이름 하나(보내는 쪽은 한 이름을 차례로 다 보낸다)
    private string? saving;
    private int nextPart, allParts;
    private string carry = "";
    private MemoryStream? body;

    public PullStore(string dir, IProtector protector, int maxBytes = MaxBytes)
    {
        this.dir = dir ?? throw new ArgumentNullException(nameof(dir));
        this.protector = protector ?? throw new ArgumentNullException(nameof(protector));
        this.maxBytes = maxBytes;
    }

    /// <summary>[병원 연결 지우기]마다 하나씩 는다. 그 앞에 맺은 연결은 짝부터 다시 맺는다</summary>
    public int Stamp { get; private set; }

    /// <summary>
    /// 짝을 확인한 때의 도장이 그대로일 때만 쓴다: 확인한 바로 뒤에 [병원 연결 지우기]를 눌러도 하던 저장이 뒤늦게 남지 않는다(AC-18102.4)
    /// </summary>
    internal T While<T>(int stamp, Func<T> write)
    {
        lock (gate) return stamp == Stamp ? write() : throw Fail(DoorErrors.NotPaired);
    }

    /// <summary>올리기 열쇠 · 저절로 연 기록도 여기 둔다: <see cref="Clear"/>가 함께 지운다(AC-18118.7)</summary>
    public string Folder => dir;

    private string PathOf(string name) => Path.Combine(dir, name + Ext);

    private static HelperException Fail(string code) => new(code);

    private static string Known(string name) => name != null && Name.IsMatch(name) ? name : throw Fail(AutoErrors.PipeBad);

    // ---- 자료 ----

    /// <summary>조각 하나(base64 글자). 마지막까지 왔으면 잠가 쓰고 참. 차례가 틀리면 모으던 것을 버린다(앞 파일은 그대로)</summary>
    public bool Save(string name, int part, int parts, string data)
    {
        Known(name);
        lock (gate)
        {
            if (part == 0)
            {
                DropParts();
                saving = name;
                allParts = parts;
                body = new MemoryStream();
            }
            if (body == null || saving != name || part != nextPart || parts != allParts || part >= parts)
            {
                DropParts();
                throw Fail(AutoErrors.PipeBad);
            }
            nextPart++;
            try
            {
                // 조각이 네 글자로 안 나뉠 수 있다: 남는 글자는 다음 조각 앞에 붙인다
                var text = carry + data;
                var whole = nextPart == parts ? text.Length : text.Length / 4 * 4;
                carry = text.Substring(whole);
                var bytes = Convert.FromBase64String(text.Substring(0, whole));
                if (body.Length + bytes.Length > maxBytes) throw Fail(DoorErrors.Store);
                body.Write(bytes, 0, bytes.Length);
                if (nextPart < parts) return false;
                Write(name, body.ToArray());
                DropParts();
                return true;
            }
            catch (FormatException)
            {
                DropParts();
                throw Fail(AutoErrors.PipeBad);
            }
            catch (HelperException)
            {
                DropParts();
                throw;
            }
        }
    }

    /// <summary>모으던 조각을 버린다(연결이 끝남 · 다른 이름이 옴)</summary>
    public void DropParts()
    {
        lock (gate)
        {
            saving = null;
            body = null;
            carry = "";
            nextPart = 0;
            allParts = 0;
        }
    }

    /// <summary>없으면 null, 못 풀면 E-UIS-STORE</summary>
    public byte[]? Load(string name) => Read(Known(name));

    /// <summary>이름 · 잠근 파일의 크기 · 저장 때(이름 차례)</summary>
    public IReadOnlyList<(string Name, long Bytes, DateTimeOffset At)> List()
    {
        lock (gate)
        {
            if (!Directory.Exists(dir)) return Array.Empty<(string, long, DateTimeOffset)>();
            return new DirectoryInfo(dir).GetFiles("*" + Ext)
                .Select(f => (Name: Path.GetFileNameWithoutExtension(f.Name), File: f))
                .Where(f => Name.IsMatch(f.Name))
                .OrderBy(f => f.Name, StringComparer.Ordinal)
                .Select(f => (f.Name, f.File.Length, new DateTimeOffset(f.File.LastWriteTime)))
                .ToList();
        }
    }

    // ---- 짝 · 저절로 올리기 표시 ----

    /// <summary>짝을 맺은 병원 값. 없으면 null, 파일은 있는데 못 풀면 E-UIS-STORE(다른 병원인지 모르므로 새로 맺지 않는다)</summary>
    public string? Clinic
    {
        get
        {
            if (Read(PairName) is not byte[] bytes) return null;
            var text = Encoding.ASCII.GetString(bytes);
            return Hash.IsMatch(text) ? text : throw Fail(DoorErrors.Store);
        }
    }

    public bool HasPair => File.Exists(PathOf(PairName));

    public void Pair(string clinic)
    {
        if (clinic == null || !Hash.IsMatch(clinic)) throw Fail(AutoErrors.PipeBad);
        lock (gate) Write(PairName, Encoding.ASCII.GetBytes(clinic));
    }

    /// <summary>버튼으로 자료 불러오기를 마지막으로 끝낸 날(yyyy-MM-dd). 한 번도 없으면 null(AC-18118.5)</summary>
    public string? QuietDone
    {
        get
        {
            try
            {
                var text = Read(QuietName) is byte[] bytes ? Encoding.ASCII.GetString(bytes) : null;
                return Ymd.IsValid(text) ? text : null;
            }
            catch (HelperException)
            {
                return null;
            }
        }
        set
        {
            lock (gate) Write(QuietName, Encoding.ASCII.GetBytes(value ?? throw new ArgumentNullException(nameof(value))));
        }
    }

    /// <summary>
    /// [병원 연결 지우기](AC-18102.4): 이 폴더의 자료를 모두 지우고 짝은 맨 뒤에 지운다. 하나라도 못 지우면 거짓이고 짝이 남아
    /// 다른 병원이 남은 자료를 보지 못한다
    /// </summary>
    public bool Clear()
    {
        lock (gate)
        {
            Stamp++;
            DropParts();
            try
            {
                if (!Directory.Exists(dir)) return true;
                foreach (var file in Directory.GetFiles(dir).OrderBy(f => string.Equals(f, PathOf(PairName), StringComparison.OrdinalIgnoreCase))) File.Delete(file);
                return true;
            }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
            {
                return false;
            }
        }
    }

    // ---- 파일 ----

    private byte[]? Read(string name)
    {
        lock (gate)
        {
            try
            {
                var path = PathOf(name);
                return File.Exists(path) ? protector.Unprotect(File.ReadAllBytes(path)) : null;
            }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException || e is CryptographicException)
            {
                throw Fail(DoorErrors.Store);
            }
        }
    }

    /// <summary>잠가서 임시 파일에 다 쓴 뒤 바꿔치기. 못 쓰면 앞 파일이 그대로다</summary>
    private void Write(string name, byte[] plain)
    {
        var path = PathOf(name);
        var temp = path + TempExt;
        try
        {
            var bytes = protector.Protect(plain);
            Directory.CreateDirectory(dir);
            using (var file = new FileStream(temp, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                file.Write(bytes, 0, bytes.Length);
                file.Flush(true);
            }
            if (File.Exists(path)) File.Replace(temp, path, null);
            else File.Move(temp, path);
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException || e is CryptographicException)
        {
            try { File.Delete(temp); }
            catch (Exception d) when (d is IOException || d is UnauthorizedAccessException) { }
            throw Fail(DoorErrors.Store);
        }
    }
}
