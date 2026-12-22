using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.AccessControl;
using ErpAuto.Core.Contracts;

namespace ErpAuto.Agent;

/// <summary>번호만 싣는 일꾼 실패(글 · 경로 · 예외 글 없음, AC-17012.5)</summary>
public sealed class AgentException : Exception
{
    public AgentException(string code) : base(code) { Code = code; }
    public string Code { get; }
}

/// <summary>받는 폴더 칸 하나의 보안 글 검사(AC-17012.2). 주인이 정한 SID이고 Users · Everyone 등에 쓰기 권한이 없어야 한다</summary>
public static class FolderRules
{
    public const string Administrators = "S-1-5-32-544";
    public const string System = "S-1-5-18";

    /// <summary>넓은 무리: Users · Authenticated Users · Everyone · INTERACTIVE · Guests</summary>
    private static readonly string[] Wide = { "S-1-5-32-545", "S-1-5-11", "S-1-1-0", "S-1-5-4", "S-1-5-32-546" };

    /// <summary>쓰기로 보는 권한: 데이터 쓰기 · 덧붙이기(하위 폴더 만들기) · 확장 특성 · 하위 지우기 · 특성 · 지우기 · 권한 · 주인 · 일반 모두/쓰기 · 최대</summary>
    private const int WriteMask = 0x2 | 0x4 | 0x10 | 0x40 | 0x100 | 0x10000 | 0x40000 | 0x80000 | 0x10000000 | 0x40000000 | 0x02000000;

    /// <summary>SDDL 글(주인 · DACL)을 보고 문제면 `E-AUTO-FOLDER`, 아니면 null</summary>
    public static string? SddlProblem(string sddl, IReadOnlyCollection<string> owners) => Problem(sddl, owners, true);

    internal static string? Problem(string sddl, IReadOnlyCollection<string> owners, bool checkWrite)
    {
        RawSecurityDescriptor sd;
        try
        {
            sd = new RawSecurityDescriptor(sddl);
        }
        catch (ArgumentException)
        {
            return AutoErrors.Folder;
        }
        catch (FormatException)
        {
            return AutoErrors.Folder;
        }
        if (sd.Owner == null || !owners.Contains(sd.Owner.Value)) return AutoErrors.Folder;
        if (!checkWrite) return null;
        if (sd.DiscretionaryAcl == null) return AutoErrors.Folder;
        foreach (GenericAce ace in sd.DiscretionaryAcl)
        {
            if (ace.AceType != AceType.AccessAllowed && ace.AceType != AceType.AccessAllowedObject && ace.AceType != AceType.AccessAllowedCallback) continue;
            if ((ace.AceFlags & AceFlags.InheritOnly) != 0) continue;
            if (ace is not KnownAce known) return AutoErrors.Folder;
            if (Wide.Contains(known.SecurityIdentifier.Value) && (known.AccessMask & WriteMask) != 0) return AutoErrors.Folder;
        }
        return null;
    }
}

/// <summary>
/// 받는 폴더 줄(design.md 1절 · AC-17012.2 · 3): 바탕(`%ProgramData%`) → `Seoseungkwan` → `ErpAuto` → `out` → 회차 폴더.
/// 칸마다 다시 지점이 아니고 주인이 정한 SID이며 Users 쓰기가 없을 때만 만들고 지운다. 시험은 같은 프로세스에서 내 권한 임시 폴더로 바꿔 넣는다
/// </summary>
public sealed class RunFolders
{
    private readonly string[] _segments;
    private readonly IReadOnlyCollection<string> _owners;

    public RunFolders(string baseDir, IReadOnlyList<string> segments, IReadOnlyCollection<string> owners)
    {
        Base = Path.GetFullPath(baseDir).TrimEnd(Path.DirectorySeparatorChar);
        _segments = segments.ToArray();
        _owners = owners;
        Out = Path.Combine(new[] { Base }.Concat(_segments).ToArray());
    }

    public static RunFolders Default() => new RunFolders(
        Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
        new[] { "Seoseungkwan", "ErpAuto", "out" },
        new[] { FolderRules.Administrators, FolderRules.System });

    public string Base { get; }
    public string Out { get; }

    private static string Sddl(string dir) =>
        Directory.GetAccessControl(dir, AccessControlSections.Owner | AccessControlSections.Access)
            .GetSecurityDescriptorSddlForm(AccessControlSections.Owner | AccessControlSections.Access);

    private static bool IsReparse(string path) => (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0;

    /// <summary>칸 하나: 있고 · 폴더이고 · 다시 지점이 아니고 · 보안 글이 맞음. 바탕(`%ProgramData%`)은 Users가 하위 폴더를 만들 수 있는 자리라 주인만 본다</summary>
    private string? SegmentProblem(string dir, bool checkWrite)
    {
        try
        {
            if (!Directory.Exists(dir) || IsReparse(dir)) return AutoErrors.Folder;
            return FolderRules.Problem(Sddl(dir), _owners, checkWrite);
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException || e is InvalidOperationException || e is SystemException)
        {
            return AutoErrors.Folder;
        }
    }

    /// <summary>바탕부터 <paramref name="path"/>(받는 폴더 줄 안)까지 칸마다 검사. 문제면 `E-AUTO-FOLDER`</summary>
    public string? Problem(string path)
    {
        var full = Path.GetFullPath(path).TrimEnd(Path.DirectorySeparatorChar);
        if (!full.StartsWith(Base + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) return AutoErrors.Folder;
        var problem = SegmentProblem(Base, false);
        if (problem != null) return problem;
        var at = Base;
        foreach (var part in full.Substring(Base.Length + 1).Split(Path.DirectorySeparatorChar))
        {
            at = Path.Combine(at, part);
            problem = SegmentProblem(at, true);
            if (problem != null) return problem;
        }
        return null;
    }

    private void Fail(string? problem)
    {
        if (problem != null) throw new AgentException(problem);
    }

    /// <summary>줄의 칸을 하나씩 보고(없으면 만들고 다시 봄) 새 회차 폴더를 만든다. 다시 지점이 있으면 그 안으로 들어가지 않는다</summary>
    public RunFolder Create()
    {
        Fail(SegmentProblem(Base, false));
        var at = Base;
        foreach (var part in _segments)
        {
            at = Path.Combine(at, part);
            if (!Directory.Exists(at) && !File.Exists(at)) Directory.CreateDirectory(at);
            Fail(SegmentProblem(at, true));
        }
        var run = Path.Combine(Out, Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(run);
        Fail(Problem(run));
        return new RunFolder(this, run);
    }

    /// <summary>켤 때 · 끝날 때: `out` 안 남은 회차 폴더를 지운다. 줄이 맞지 않으면 아무것도 지우지 않고 `E-AUTO-FOLDER`. 못 지운 수를 돌려준다</summary>
    public int CleanLeftovers()
    {
        if (!Directory.Exists(Out)) return 0;
        Fail(Problem(Out));
        var failed = 0;
        foreach (var entry in Directory.GetFileSystemEntries(Out)) failed += Delete(entry);
        return failed;
    }

    internal int Remove(string run)
    {
        if (!Directory.Exists(run) && !File.Exists(run)) return 0;
        Fail(Problem(Out));
        return Delete(run);
    }

    /// <summary>`out` 안에 속이 남은(0바이트보다 큰) 파일이 있나(AC-17012.6). 다시 지점은 따라가지 않는다. 줄이 맞지 않으면 보지 않는다</summary>
    public bool HasRows() => Directory.Exists(Out) && Problem(Out) == null && HasRows(Out);

    internal static bool HasRows(string path)
    {
        try
        {
            var attrs = File.GetAttributes(path);
            if ((attrs & FileAttributes.ReparsePoint) != 0) return false;
            if ((attrs & FileAttributes.Directory) != 0) return Directory.GetFileSystemEntries(path).Any(HasRows);
            return new FileInfo(path).Length > 0;
        }
        catch (FileNotFoundException) { return false; }
        catch (DirectoryNotFoundException) { return false; }
        catch (IOException) { return true; }
        catch (UnauthorizedAccessException) { return true; }
    }

    /// <summary>못 지우는 파일의 속을 0바이트로(다른 프로그램이 잡고 있어도 함께 쓰기를 허락하면 된다). 부르는 곳이 다시 지점이 아님을 먼저 본다</summary>
    private static void Empty(string file)
    {
        try
        {
            using var stream = new FileStream(file, FileMode.Open, FileAccess.Write, FileShare.ReadWrite | FileShare.Delete);
            stream.SetLength(0);
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    /// <summary>한셀 · 엑셀이 놓을 때까지 다시 지우는 한도</summary>
    internal static readonly TimeSpan DeleteWait = TimeSpan.FromSeconds(5);

    /// <summary>지우기(못 지우면 그 자리에서 비움)를 5초까지 되풀이. 못 지운 수</summary>
    internal static int DeleteFor(Func<int> delete)
    {
        var clock = System.Diagnostics.Stopwatch.StartNew();
        for (;;)
        {
            var failed = delete();
            if (failed == 0 || clock.Elapsed >= DeleteWait) return failed;
            System.Threading.Thread.Sleep(200);
        }
    }

    /// <summary>지우기: 다시 지점은 그 링크만 지우고 따라 들어가지 않는다. 못 지우는 파일은 속을 비운다. 못 지운 수</summary>
    internal static int Delete(string path)
    {
        FileAttributes attrs;
        try
        {
            attrs = File.GetAttributes(path);
        }
        catch (FileNotFoundException) { return 0; }
        catch (DirectoryNotFoundException) { return 0; }
        var failed = 0;
        try
        {
            if ((attrs & FileAttributes.ReparsePoint) != 0)
            {
                if ((attrs & FileAttributes.Directory) != 0) Directory.Delete(path, false);
                else File.Delete(path);
                return 0;
            }
            if ((attrs & FileAttributes.Directory) != 0)
            {
                foreach (var entry in Directory.GetFileSystemEntries(path)) failed += Delete(entry);
                Directory.Delete(path, false);
                return failed;
            }
            if ((attrs & FileAttributes.ReadOnly) != 0) File.SetAttributes(path, FileAttributes.Normal);
            try
            {
                File.Delete(path);
            }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
            {
                Empty(path);
                return 1;
            }
            return 0;
        }
        catch (IOException) { return failed + 1; }
        catch (UnauthorizedAccessException) { return failed + 1; }
    }
}

/// <summary>회차 폴더 하나. 파일은 읽은 바로 뒤 지우고(AC-17012.3), 끝나면(실패 포함) 폴더째 지운다</summary>
public sealed class RunFolder : IDisposable
{
    public const long MaxFile = 64L * 1024 * 1024;
    private readonly RunFolders _owner;
    private bool _gone;

    internal RunFolder(RunFolders owner, string path)
    {
        _owner = owner;
        Path = path;
    }

    public string Path { get; }

    /// <summary>못 지운 파일 수(수만 기록)</summary>
    public int Failed { get; private set; }

    /// <summary>마지막으로 읽은 파일을 다른 프로그램이 쓰기로 잡고 있었나(덜 쓰인 파일일 수 있음, AC-17011.18)</summary>
    public bool Shared { get; private set; }

    /// <summary>
    /// 회차 폴더 바로 안 파일만 읽고 바로 지운다. 밖 파일 · 다시 지점은 `E-AUTO-FOLDER`(밖 파일은 건드리지 않음).
    /// 한셀 등이 잡고 있어도 함께 읽고, 못 지우면 비운 뒤 5초 다시 지우며, 그래도 속이 남으면 `E-AUTO-UIS-LEFT`(AC-17012.6)
    /// </summary>
    public byte[] ReadAndDelete(string file)
    {
        var full = System.IO.Path.GetFullPath(file);
        if (!string.Equals(System.IO.Path.GetDirectoryName(full), Path, StringComparison.OrdinalIgnoreCase)) throw new AgentException(AutoErrors.Folder);
        FileAttributes attrs;
        try
        {
            attrs = File.GetAttributes(full);
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { throw new AgentException(AutoErrors.UisRead); }
        if ((attrs & (FileAttributes.ReparsePoint | FileAttributes.Directory)) != 0)
        {
            Failed += RunFolders.Delete(full);
            throw new AgentException(AutoErrors.Folder);
        }
        byte[]? bytes = null;
        var code = AutoErrors.UisRead;
        try
        {
            if (new FileInfo(full).Length > MaxFile) code = AutoErrors.UisFormat;
            else bytes = ReadShared(full);
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { }
        finally
        {
            Failed += RunFolders.DeleteFor(() => RunFolders.Delete(full));
        }
        if (RunFolders.HasRows(full)) throw new AgentException(AutoErrors.UisLeft);
        return bytes ?? throw new AgentException(code);
    }

    /// <summary>
    /// 저장하다 멈춘 보고서가 남긴 파일을 다음 보고서 전에 지운다(AC-17012.6). 5초까지 지우고 비워도 속이 남으면 `E-AUTO-UIS-LEFT`
    /// </summary>
    public void Sweep()
    {
        if (!Directory.Exists(Path)) return;
        foreach (var entry in Directory.GetFileSystemEntries(Path)) Failed += RunFolders.DeleteFor(() => RunFolders.Delete(entry));
        if (RunFolders.HasRows(Path)) throw new AgentException(AutoErrors.UisLeft);
    }

    private byte[] ReadShared(string full)
    {
        Shared = false;
        try
        {
            return File.ReadAllBytes(full);
        }
        catch (IOException)
        {
            Shared = true;
            using var stream = new FileStream(full, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using var copy = new MemoryStream();
            stream.CopyTo(copy);
            return copy.ToArray();
        }
    }

    public void Dispose()
    {
        if (_gone) return;
        _gone = true;
        try
        {
            Failed += RunFolders.DeleteFor(() => _owner.Remove(Path));
        }
        catch (AgentException)
        {
            Failed++;
        }
    }
}
