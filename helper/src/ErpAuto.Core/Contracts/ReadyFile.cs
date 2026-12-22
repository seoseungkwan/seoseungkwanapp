using System.IO;

namespace ErpAuto.Core.Contracts;

/// <summary>
/// 새 트레이의 준비 신호(spec uis-helper AC-18116.4): 자료 폴더의 빈 파일 `ready-&lt;판&gt;.txt`. 이름 있는 신호(이벤트)는 높은 권한 일꾼과 보통 권한 트레이
/// 사이에서 안 켜질 수 있어 파일로 한다. 쓰고 지우는 것은 트레이뿐이고 일꾼은 있는지만 본다
/// </summary>
public static class ReadyFile
{
    public const string Pattern = "ready-*.txt";

    public static string PathIn(string dataDir, string version) => Path.Combine(dataDir, "ready-" + version + ".txt");
}
