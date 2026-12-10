using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;

namespace Precheck.Windows.Serve;

/// <summary>
/// 창구 모드가 죽어 숨긴 새 도우미를 켤 수 있는 한도(helper-direct design.md 4.2): 한 시간에 3번. 넘으면 다음 로그인까지 쉰다.
/// 세는 곳은 도우미 저장 폴더(data\)의 작은 글 파일 하나: 켠 시각(UTC Ticks)만 한 줄씩. 환자 자료·이름은 없다.
/// 파일이 없거나 깨진 줄은 빈 것으로 본다. 쓰지 못하면 켜지 않는다(세지 못한 채 끝없이 켜지 않게).
/// </summary>
public sealed class RestartBudget
{
    public const int MaxPerHour = 3;
    public const string FileName = "serve-restarts.txt";

    private static readonly TimeSpan Window = TimeSpan.FromHours(1);
    private static readonly UTF8Encoding Utf8 = new UTF8Encoding(false);

    private readonly string file;
    private readonly Func<DateTime> utcNow;

    public RestartBudget(string file, Func<DateTime> utcNow)
    {
        this.file = file ?? throw new ArgumentNullException(nameof(file));
        this.utcNow = utcNow ?? throw new ArgumentNullException(nameof(utcNow));
    }

    /// <summary>한도 안이면 지금을 적고 true. 한도를 넘었거나 적지 못하면 false.</summary>
    public bool TryTake()
    {
        var now = utcNow().Ticks;
        var recent = Read().Where(at => at > now - Window.Ticks && at <= now + Window.Ticks).ToList();
        if (recent.Count >= MaxPerHour) return false;
        recent.Add(now);
        try
        {
            var folder = Path.GetDirectoryName(file);
            if (!string.IsNullOrEmpty(folder)) Directory.CreateDirectory(folder);
            var temp = file + ".tmp";
            File.WriteAllText(temp, string.Join("\n", recent.Select(at => at.ToString(CultureInfo.InvariantCulture))) + "\n", Utf8);
            if (File.Exists(file)) File.Delete(file);
            File.Move(temp, file);
            return true;
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException || e is NotSupportedException || e is ArgumentException)
        {
            return false;
        }
    }

    private IEnumerable<long> Read()
    {
        string text;
        try
        {
            text = File.ReadAllText(file, Utf8);
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException || e is NotSupportedException || e is ArgumentException)
        {
            yield break;
        }
        foreach (var line in text.Split('\n'))
        {
            if (long.TryParse(line.Trim(), NumberStyles.None, CultureInfo.InvariantCulture, out var at) && at > 0) yield return at;
        }
    }
}
