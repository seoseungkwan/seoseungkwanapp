using System;
using System.IO;
using System.Linq;
using System.Threading;

namespace ErpAuto.Tray.Run.Update;

/// <summary>
/// 새 판의 파일을 가는 도중에 PC가 꺼졌다 켜진 트레이(spec uis-helper AC-18116.4). 앱 폴더에 두 판의 파일이 섞여 있어, 다른 DLL의 것을
/// 하나라도 쓰기 앞에(Program.Main 맨 앞) 일꾼을 켜 앞 판으로 되돌리게 하고 그동안 기다린다. 그래서 여기는 윈도 기본 것만 쓴다
/// </summary>
public static class HalfSwap
{
    private static readonly TimeSpan Beat = TimeSpan.FromMilliseconds(100), StartAgain = TimeSpan.FromSeconds(5);

    /// <summary>섞인 것이 없으면 바로 참. wait 안에 일꾼이 못 치웠으면 거짓이고, 그래도 트레이는 켠다</summary>
    public static bool Mend(string appDir, string dataDir, Action startAgent, TimeSpan wait)
    {
        if (!Mixed(appDir)) return true;
        // 새 판이 켜져 보지도 못했다: 되돌아온 판으로 세지 않는다
        try { File.Delete(Path.Combine(dataDir, TrayUpdate.TriedFile)); }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { }
        var start = TimeSpan.Zero;
        for (var gone = TimeSpan.Zero; gone < wait; gone += Beat)
        {
            if (gone >= start)
            {
                startAgent();
                start = gone + StartAgain;
            }
            if (!Mixed(appDir)) return true;
            Thread.Sleep(Beat);
        }
        return !Mixed(appDir);
    }

    /// <summary>일꾼이 풀어 둔 새 파일이 남아 있나(되돌리며 치운 .bad는 뺀다)</summary>
    internal static bool Mixed(string appDir)
    {
        try
        {
            var staging = Path.Combine(appDir, TrayUpdate.StagingFolder);
            return Directory.Exists(staging) && Directory.GetFiles(staging).Any(file => !file.EndsWith(".bad", StringComparison.OrdinalIgnoreCase));
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
        {
            return false;
        }
    }
}
