using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Precheck.Core.Protocol;

namespace Precheck.Core.Sam;

/// <summary>
/// 심평원 송신 프로그램 폴더에서 청구 파일을 찾고 하나를 읽는다(spec sam-check REQ-13007, ADR-082).
/// 바로 아래 = 아직 안 보낸 파일, backup\연월\문서 = 보낸 파일, SAMbackup = 보관된 파일.
/// 읽기만 한다: 쓰기 · 지우기 · 잠그기가 없고(다른 프로그램이 쓰거나 지울 수 있게 연다), 연결(링크 · 정션)은 따라가지 않는다.
/// 웹에는 주소 · 파일 이름 · 기관기호를 주지 않고, 웹은 목록에서 받은 번호로만 고른다. 파일 안 글자는 풀지 않는다(머리 80바이트만).
/// </summary>
public static class SamFolder
{
    public const long MaxBytes = 32L * 1024 * 1024;

    public const string Gone = "E-SAM-GONE";
    public const string TooBig = "E-SAM-TOO-BIG";
    public const string Failed = "E-SAM-FAILED";

    private const int HeadBytes = 80;
    private const int MaxNew = 20;
    private const int MaxSent = 60;
    private const int MaxLocked = 20;

    // 머리줄: 청구번호 10 · 서식 4 · 기관기호 8, 그 뒤 7글자를 건너 진료 연월 6 · 명세서 수 6(오른쪽 맞춤)
    private static readonly Regex Head = new Regex("[0-9]{10}(H010|H011|C010)[0-9]{8}(?:.{7}(20[0-9]{2}(?:0[1-9]|1[0-2]))(?: *([0-9]{1,6})(?![0-9]))?)?", RegexOptions.CultureInvariant);
    // 잠긴 전송본 이름: 기관기호 8자리 + 문서 번호(= 원본 폴더 이름)
    private static readonly Regex LockedName = new Regex(@"^[0-9]{8}(.+)\.enc\z", RegexOptions.CultureInvariant | RegexOptions.IgnoreCase);

    /// <summary>찾는 자리: 고정 디스크마다 HIRA\DDMD\sam\in(송신 프로그램을 깔 때 정해지는 값).</summary>
    public static IReadOnlyList<string> Roots() => DriveInfo.GetDrives()
        .Where(drive => drive.DriveType == DriveType.Fixed)
        .Select(drive => Path.Combine(drive.RootDirectory.FullName, "HIRA", "DDMD", "sam", "in"))
        .ToList();

    /// <summary>목록 답. 폴더가 하나도 없으면 found false.</summary>
    public static string List(IReadOnlyList<string> roots)
    {
        var present = Present(roots);
        var found = Newest(Fresh(present), MaxNew).Concat(Newest(Rest(present), MaxSent)).ToList();
        var locked = present.SelectMany(Locked).OrderByDescending(at => at).Take(MaxLocked);
        using var buffer = new MemoryStream();
        using (var writer = new Utf8JsonWriter(buffer))
        {
            writer.WriteStartObject();
            writer.WriteNumber("v", 1);
            writer.WriteBoolean("found", present.Count > 0);
            writer.WriteStartArray("files");
            foreach (var file in found)
            {
                writer.WriteStartObject();
                writer.WriteString("id", file.Id);
                writer.WriteString("place", file.Place);
                writer.WriteString("form", file.Form);
                writer.WriteString("month", file.Month);
                if (file.Claims.HasValue) writer.WriteNumber("claims", file.Claims.Value);
                else writer.WriteNull("claims");
                writer.WriteString("at", Stamp(file.At));
                writer.WriteEndObject();
            }
            writer.WriteEndArray();
            writer.WriteStartArray("locked");
            foreach (var at in locked) writer.WriteStringValue(Stamp(at));
            writer.WriteEndArray();
            writer.WriteEndObject();
        }
        return Encoding.UTF8.GetString(buffer.ToArray());
    }

    /// <summary>번호의 파일 하나. 부를 때마다 폴더를 다시 훑어 그 안에서만 고르고, 청구 파일 머리가 아니면 주지 않는다.</summary>
    public static string Read(IReadOnlyList<string> roots, string id)
    {
        var present = Present(roots);
        var file = Fresh(present).Concat(Rest(present)).Select(item => item.File).FirstOrDefault(item => string.Equals(IdOf(item), id, StringComparison.Ordinal));
        if (file == null) throw new HelperException(Gone);
        try
        {
            using var stream = Open(file.FullName);
            if (stream.Length > MaxBytes) throw new HelperException(TooBig);
            using var copy = new MemoryStream((int)stream.Length);
            stream.CopyTo(copy);
            if (!HeadOf(copy.GetBuffer(), (int)Math.Min(copy.Length, HeadBytes)).Success) throw new HelperException(Gone);
            return "{\"v\":1,\"data\":\"" + Convert.ToBase64String(copy.GetBuffer(), 0, (int)copy.Length) + "\"}";
        }
        catch (Exception e) when (e is FileNotFoundException || e is DirectoryNotFoundException)
        {
            throw new HelperException(Gone);
        }
        catch (Exception e) when (IsFileError(e))
        {
            throw new HelperException(Failed);
        }
    }

    /// <summary>송신 프로그램에 올려 둔 파일(아직 안 보냄)</summary>
    private static IEnumerable<(FileInfo File, string Place)> Fresh(IEnumerable<DirectoryInfo> roots) => roots.SelectMany(root => Files(root, 0)).Select(file => (file, "new"));

    /// <summary>보낸 파일과 보관된 파일</summary>
    private static IEnumerable<(FileInfo File, string Place)> Rest(IEnumerable<DirectoryInfo> roots) => roots.SelectMany(root =>
        Files(Child(root, "backup"), 2).Select(file => (file, "sent")).Concat(Files(Child(root, "SAMbackup"), 2).Select(file => (file, "kept"))));

    /// <summary>새것부터 머리를 읽어 청구 파일만 max개까지. 나머지 파일은 열지 않는다.</summary>
    private static IEnumerable<Found> Newest(IEnumerable<(FileInfo File, string Place)> files, int max) => files
        .Where(item => item.File.Length > 0 && !item.File.Extension.Equals(".enc", StringComparison.OrdinalIgnoreCase))
        .OrderByDescending(item => item.File.LastWriteTime)
        .Select(item => Found.From(item.File, item.Place))
        .OfType<Found>()
        .Take(max);

    /// <summary>원본이 없는 잠긴 전송본의 때. 이름만 보고 열지 않는다.</summary>
    private static IEnumerable<DateTime> Locked(DirectoryInfo root)
    {
        foreach (var month in Items(Child(root, "backup")).OfType<DirectoryInfo>())
        {
            var items = Items(month);
            var documents = new HashSet<string>(items.OfType<DirectoryInfo>().Where(dir => Files(dir, 0).Any(file => file.Length > 0)).Select(dir => dir.Name), StringComparer.OrdinalIgnoreCase);
            foreach (var file in items.OfType<FileInfo>())
            {
                var name = LockedName.Match(file.Name);
                if (name.Success && !documents.Contains(name.Groups[1].Value)) yield return file.LastWriteTime;
            }
        }
    }

    private static List<DirectoryInfo> Present(IReadOnlyList<string> roots) => roots.Select(root => new DirectoryInfo(root)).Where(root => root.Exists).ToList();

    private static DirectoryInfo Child(DirectoryInfo dir, string name) => new DirectoryInfo(Path.Combine(dir.FullName, name));

    /// <summary>폴더 안 파일. depth만큼 아래 폴더까지.</summary>
    private static IEnumerable<FileInfo> Files(DirectoryInfo dir, int depth) => Items(dir).SelectMany(item =>
        item is FileInfo file ? new[] { file } : depth > 0 ? Files((DirectoryInfo)item, depth - 1) : Enumerable.Empty<FileInfo>());

    /// <summary>폴더 안의 것(연결은 뺀다). 폴더가 없거나 연결이거나 못 읽으면 빈 목록.</summary>
    private static IReadOnlyList<FileSystemInfo> Items(DirectoryInfo dir)
    {
        try
        {
            if (!dir.Exists || IsLink(dir)) return Array.Empty<FileSystemInfo>();
            return dir.GetFileSystemInfos().Where(item => !IsLink(item)).ToList();
        }
        catch (Exception e) when (IsFileError(e))
        {
            return Array.Empty<FileSystemInfo>();
        }
    }

    private static bool IsLink(FileSystemInfo item) => (item.Attributes & FileAttributes.ReparsePoint) != 0;

    private static bool IsFileError(Exception e) => e is IOException || e is UnauthorizedAccessException || e is SecurityException;

    private static FileStream Open(string path) => new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);

    private static Match HeadOf(byte[] bytes, int length) => Head.Match(Encoding.ASCII.GetString(bytes, 0, length));

    /// <summary>파일 번호: 전체 주소의 지문 앞 16자. 주소는 웹에 주지 않는다</summary>
    private static string IdOf(FileInfo file)
    {
        using var sha = SHA256.Create();
        return string.Concat(sha.ComputeHash(Encoding.UTF8.GetBytes(file.FullName.ToUpperInvariant())).Take(8).Select(b => b.ToString("x2", CultureInfo.InvariantCulture)));
    }

    private static string Stamp(DateTime at) => at.ToString("yyyy-MM-dd'T'HH:mm", CultureInfo.InvariantCulture);

    private sealed class Found
    {
        private Found(FileInfo file, string place, Match head)
        {
            Id = IdOf(file);
            At = file.LastWriteTime;
            Place = place;
            Form = head.Groups[1].Value;
            Month = head.Groups[2].Success ? head.Groups[2].Value : null;
            Claims = head.Groups[3].Success ? int.Parse(head.Groups[3].Value, CultureInfo.InvariantCulture) : (int?)null;
        }

        public string Id { get; }
        public DateTime At { get; }
        public string Place { get; }
        public string Form { get; }
        public string? Month { get; }
        public int? Claims { get; }

        /// <summary>청구 파일 머리가 아니거나 못 읽으면 null.</summary>
        public static Found? From(FileInfo file, string place)
        {
            try
            {
                var bytes = new byte[HeadBytes];
                int length;
                using (var stream = Open(file.FullName)) length = stream.Read(bytes, 0, bytes.Length);
                var head = HeadOf(bytes, length);
                return head.Success ? new Found(file, place, head) : null;
            }
            catch (Exception e) when (IsFileError(e))
            {
                return null;
            }
        }
    }
}
