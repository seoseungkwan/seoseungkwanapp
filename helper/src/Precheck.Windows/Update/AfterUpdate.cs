using System;
using System.Diagnostics;
using System.IO;
using System.Threading;

namespace Precheck.Windows.Update;

/// <summary>
/// 새 판으로 켜진 도우미(<c>--serve --after-update &lt;옛 판&gt; --ready &lt;이벤트&gt;</c>)가 할 일(design.md 7.3 5~6, AC-10810.2·.4):
/// 창구가 들은 뒤에야 준비됨 신호를 켜고(듣지 못하면 켜지 않아 옛 도우미가 되돌린다), 1분 뒤 설치 폴더 바로 아래의
/// <c>*.exe.old</c> · <c>*.exe.config.old</c> · <c>*.dll.old</c>와 <c>update\</c> 폴더만 지운다. data\ · logs\ · 다른 파일 · 밖은 건드리지 않는다.
/// </summary>
public static class AfterUpdate
{
    /// <summary>준비됨 신호 뒤 옛 파일을 지우기까지(옛 도우미가 끝날 틈).</summary>
    public static readonly TimeSpan CleanupDelay = TimeSpan.FromMinutes(1);

    /// <summary>창구가 들을 때까지 기다리는 한도. 옛 도우미의 30초보다 짧다.</summary>
    public static readonly TimeSpan ListenWait = TimeSpan.FromSeconds(25);

    private static readonly TimeSpan Poll = TimeSpan.FromMilliseconds(50);

    /// <summary>지울 옛 파일 끝(대소문자 무시). 바꾸기가 받는 파일(.exe · .exe.config · .dll)에 .old가 붙은 것.</summary>
    private static readonly string[] OldEndings = { ".exe.old", ".exe.config.old", ".dll.old" };

    /// <summary>창구가 들을 때까지 기다렸다가 준비됨 신호를 켠다. 켰으면 true. 한도 안에 듣지 못하거나 신호를 못 켜면 false.</summary>
    public static bool SignalWhenListening(Func<bool> isListening, string readyName, TimeSpan limit)
    {
        if (isListening == null) throw new ArgumentNullException(nameof(isListening));
        var watch = Stopwatch.StartNew();
        while (!isListening())
        {
            if (watch.Elapsed >= limit) return false;
            Thread.Sleep(Poll);
        }
        return ReadySignal.Set(readyName);
    }

    /// <summary>설치 폴더 바로 아래 옛 파일과 update\ 폴더를 지운다. 다 지웠으면 true(하나라도 못 지우면 false, 나머지는 계속 지운다).</summary>
    public static bool Cleanup(string installDirectory, IUpdateFiles files)
    {
        if (string.IsNullOrEmpty(installDirectory)) throw new ArgumentException("설치 폴더가 비었다", nameof(installDirectory));
        if (files == null) throw new ArgumentNullException(nameof(files));
        var ok = true;
        try
        {
            foreach (var name in files.FileNames(installDirectory))
            {
                if (!IsOldProgramFile(name)) continue;
                try
                {
                    files.DeleteFile(Path.Combine(installDirectory, name));
                }
                catch (Exception e) when (IsFileError(e))
                {
                    ok = false;
                }
            }
            files.DeleteDirectory(Path.Combine(installDirectory, UpdateApplier.StagingFolder));
        }
        catch (Exception e) when (IsFileError(e))
        {
            ok = false;
        }
        return ok;
    }

    private static bool IsOldProgramFile(string name)
    {
        foreach (var ending in OldEndings)
        {
            if (name.Length > ending.Length && name.EndsWith(ending, StringComparison.OrdinalIgnoreCase)) return true;
        }
        return false;
    }

    private static bool IsFileError(Exception e) =>
        e is IOException || e is UnauthorizedAccessException || e is NotSupportedException || e is ArgumentException;
}
