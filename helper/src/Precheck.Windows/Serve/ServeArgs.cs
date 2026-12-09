using System;
using System.Text.RegularExpressions;

namespace Precheck.Windows.Serve;

/// <summary>
/// 창구 모드 인자(helper-direct design.md 4.2·7.3): 첫 인자가 정확히 --serve. 그 뒤로 새 판 바꾸기(TASK-9)가 쓰는
/// --after-update &lt;옛 판 X.Y.Z&gt;와 --ready &lt;이벤트 이름&gt;이 올 수 있다(순서 상관없음, 각 한 번). 그 밖의 인자는 받지 않는다.
/// 크롬은 첫 인자로 호출 origin(chrome-extension://…/)을 넘기므로 네이티브 모드와 섞이지 않는다.
/// </summary>
public sealed class ServeArgs
{
    public const string ServeFlag = "--serve";
    public const string AfterUpdateFlag = "--after-update";
    public const string ReadyFlag = "--ready";

    private static readonly Regex VersionShape = new Regex(@"^[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}\z", RegexOptions.CultureInvariant);
    private static readonly Regex ReadyShape = new Regex(@"^[A-Za-z0-9_.\\-]{1,200}\z", RegexOptions.CultureInvariant);

    private ServeArgs(string? afterUpdate, string? ready)
    {
        AfterUpdate = afterUpdate;
        Ready = ready;
    }

    /// <summary>새 판으로 바꾼 뒤 켜졌으면 옛 판(X.Y.Z). 아니면 null.</summary>
    public string? AfterUpdate { get; }

    /// <summary>창구를 잡은 뒤 켤 '준비됨' 이벤트 이름. 아니면 null.</summary>
    public string? Ready { get; }

    public static bool IsServe(string[]? args) => args != null && args.Length > 0 && string.Equals(args[0], ServeFlag, StringComparison.Ordinal);

    /// <summary>틀린 모양이면 null.</summary>
    public static ServeArgs? Parse(string[]? args)
    {
        if (!IsServe(args)) return null;
        string? afterUpdate = null;
        string? ready = null;
        for (var i = 1; i < args!.Length; i += 2)
        {
            if (i + 1 >= args.Length) return null;
            var value = args[i + 1];
            switch (args[i])
            {
                case AfterUpdateFlag:
                    if (afterUpdate != null || !VersionShape.IsMatch(value)) return null;
                    afterUpdate = value;
                    break;
                case ReadyFlag:
                    if (ready != null || !ReadyShape.IsMatch(value)) return null;
                    ready = value;
                    break;
                default:
                    return null;
            }
        }
        return new ServeArgs(afterUpdate, ready);
    }
}
