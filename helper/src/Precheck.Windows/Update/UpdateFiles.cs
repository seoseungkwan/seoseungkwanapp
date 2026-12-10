using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace Precheck.Windows.Update;

/// <summary>
/// 새 판 바꾸기가 쓰는 파일 일(design.md 7.3). 도우미는 <see cref="UpdateFiles"/>(진짜 파일)를, 시험은 임시 폴더에서 진짜 파일 일을 감싸
/// 중간 실패를 일으킨다. 실패는 예외로 알린다(바꾸기가 받아 되돌린다).
/// </summary>
public interface IUpdateFiles
{
    bool FileExists(string path);

    bool DirectoryExists(string path);

    void CreateDirectory(string path);

    void WriteAllBytes(string path, byte[] bytes);

    /// <summary>이름 바꾸기(같은 폴더). 대상이 있으면 실패한다(덮어쓰지 않음). 돌고 있는 exe · 불러온 dll도 된다.</summary>
    void Move(string from, string to);

    /// <summary>복사. 대상이 있으면 실패한다(덮어쓰지 않음).</summary>
    void Copy(string from, string to);

    /// <summary>파일 지우기. 없으면 아무것도 안 함.</summary>
    void DeleteFile(string path);

    /// <summary>폴더와 안을 모두 지운다. 없으면 아무것도 안 함. 폴더가 다른 곳을 가리키는 연결(junction · symlink)이면 연결만 지운다.</summary>
    void DeleteDirectory(string path);

    /// <summary>폴더 바로 아래 파일 이름(하위 폴더는 보지 않음).</summary>
    IReadOnlyList<string> FileNames(string directory);
}

/// <summary>진짜 파일 일(System.IO).</summary>
public sealed class UpdateFiles : IUpdateFiles
{
    public bool FileExists(string path) => File.Exists(path);

    public bool DirectoryExists(string path) => Directory.Exists(path);

    public void CreateDirectory(string path) => Directory.CreateDirectory(path);

    public void WriteAllBytes(string path, byte[] bytes) => File.WriteAllBytes(path, bytes);

    public void Move(string from, string to) => File.Move(from, to);

    public void Copy(string from, string to) => File.Copy(from, to, overwrite: false);

    public void DeleteFile(string path)
    {
        if (File.Exists(path)) File.Delete(path);
    }

    public void DeleteDirectory(string path)
    {
        var info = new DirectoryInfo(path);
        if (!info.Exists) return;
        if ((info.Attributes & FileAttributes.ReparsePoint) != 0)
        {
            // 연결 자체만 지운다(가리키는 곳의 파일은 건드리지 않는다)
            Directory.Delete(path, false);
            return;
        }
        foreach (var file in info.GetFiles())
        {
            if ((file.Attributes & FileAttributes.ReadOnly) != 0) file.Attributes &= ~FileAttributes.ReadOnly;
            file.Delete();
        }
        foreach (var folder in info.GetDirectories()) DeleteDirectory(folder.FullName);
        Directory.Delete(path, false);
    }

    public IReadOnlyList<string> FileNames(string directory) =>
        Directory.Exists(directory) ? Directory.GetFiles(directory).Select(Path.GetFileName).ToList() : new List<string>();
}
