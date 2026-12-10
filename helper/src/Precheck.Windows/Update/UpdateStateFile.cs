using System;
using System.IO;
using System.Security;
using Precheck.Core.Update;

namespace Precheck.Windows.Update;

/// <summary>
/// 새 판 상태 파일 <c>data\update-state.json</c>(spec helper-direct design.md 7.2): 판 번호 · 시각 · 실패 수만(암호화 안 함).
/// 없거나 크거나 읽지 못하면 처음부터(<see cref="UpdateState.Load"/>). 쓰기는 임시 파일에 다 쓴 뒤 이름을 바꿔 넣는다. 못 쓰면 false.
/// </summary>
public sealed class UpdateStateFile
{
    public const string FileName = "update-state.json";

    public UpdateStateFile(string dataDirectory)
    {
        if (string.IsNullOrEmpty(dataDirectory)) throw new ArgumentException("data 폴더가 비었다", nameof(dataDirectory));
        FilePath = Path.Combine(dataDirectory, FileName);
    }

    public string FilePath { get; }

    public UpdateState Load()
    {
        try
        {
            var info = new FileInfo(FilePath);
            if (!info.Exists || info.Length > UpdateState.MaxBytes) return UpdateState.Load(null);
            return UpdateState.Load(File.ReadAllBytes(FilePath));
        }
        catch (Exception e) when (IsFileError(e))
        {
            return UpdateState.Load(null);
        }
    }

    public bool Save(UpdateState state)
    {
        if (state == null) throw new ArgumentNullException(nameof(state));
        var temp = FilePath + ".tmp";
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(FilePath)!);
            File.WriteAllBytes(temp, state.ToJson());
            if (File.Exists(FilePath)) File.Delete(FilePath);
            File.Move(temp, FilePath);
            return true;
        }
        catch (Exception e) when (IsFileError(e))
        {
            try
            {
                if (File.Exists(temp)) File.Delete(temp);
            }
            catch (Exception again) when (IsFileError(again))
            {
                // 남은 임시 파일은 다음 쓰기가 덮는다
            }
            return false;
        }
    }

    private static bool IsFileError(Exception e) =>
        e is IOException || e is UnauthorizedAccessException || e is NotSupportedException || e is ArgumentException || e is SecurityException;
}
