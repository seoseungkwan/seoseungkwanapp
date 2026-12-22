using System;
using System.Collections.Generic;
using System.Linq;

namespace Precheck.Core.Input;

/// <summary>
/// 창 안 칸의 이름 기억(memo-input-speed REQ-18306). 이름 하나를 묻는 데 몇 ms가 들어, 칸 409개인 외래진료실을 볼 때마다 다 물으면 한 번에 1.8초다.
/// 한 번 물은 이름을 기억하고 새로 생긴 칸과 찾는 칸에게만 묻는다. 찾은 칸은 늘 이름을 다시 확인하고, 하나라도 어긋나면 기억을 버리고 모두 다시 묻는다.
/// 묶음마다 하나를 쓴다. 칸 글(환자 값)은 다루지 않는다.
/// </summary>
public sealed class ControlNames
{
    private readonly Func<long, string?> read;
    private readonly Func<long, bool> isForms;
    private readonly Func<long, bool> isVisible;
    private readonly Dictionary<long, Dictionary<long, string>> windows = new Dictionary<long, Dictionary<long, string>>();

    /// <summary>창마다, 앞서 이름을 댔는데 지금은 못 읽는 칸 → 그 이름. 다시 이름을 대거나 사라질 때까지 둔다.</summary>
    private readonly Dictionary<long, Dictionary<long, string>> lostIn = new Dictionary<long, Dictionary<long, string>>();

    /// <param name="read">칸에게 이름을 묻는다. 못 읽으면 null.</param>
    /// <param name="isForms">비트가 만든 칸(윈폼)인가. 이런 칸이 숫자를 주면 제 이름이 아니다.</param>
    /// <param name="isVisible">지금 보이는 칸인가.</param>
    public ControlNames(Func<long, string?> read, Func<long, bool> isForms, Func<long, bool> isVisible)
    {
        this.read = read ?? throw new ArgumentNullException(nameof(read));
        this.isForms = isForms ?? throw new ArgumentNullException(nameof(isForms));
        this.isVisible = isVisible ?? throw new ArgumentNullException(nameof(isVisible));
    }

    /// <param name="children">지금 그 창에 있는 칸 전부(창의 차례).</param>
    /// <returns>찾는 이름마다 그 칸들, 창의 차례대로. 없거나 확실하지 않으면 빈 목록이다.</returns>
    public IReadOnlyDictionary<string, List<long>> Find(long root, IReadOnlyList<long> children, params string[] ids)
    {
        if (children == null) throw new ArgumentNullException(nameof(children));
        if (ids == null) throw new ArgumentNullException(nameof(ids));

        if (!windows.TryGetValue(root, out var known)) windows[root] = known = new Dictionary<long, string>();
        if (!lostIn.TryGetValue(root, out var lost)) lostIn[root] = lost = new Dictionary<long, string>();
        var here = new HashSet<long>(children);
        foreach (var gone in known.Keys.Where(handle => !here.Contains(handle)).ToList()) known.Remove(gone);
        foreach (var gone in lost.Keys.Where(handle => !here.Contains(handle)).ToList()) lost.Remove(gone);

        var wanted = new HashSet<string>(ids, StringComparer.Ordinal);
        var before = known.Where(pair => wanted.Contains(pair.Value)).ToList();
        var found = Look(known, children, ids, out var skipped, out var sure);
        if (!sure && skipped)
        {
            known.Clear();
            found = Look(known, children, ids, out _, out _);
        }
        foreach (var pair in before) lost[pair.Key] = pair.Value;
        foreach (var named in lost.Keys.Where(known.ContainsKey).ToList()) lost.Remove(named);
        // 앞서 이 이름이던 칸을 이제 못 읽는다: 같은 이름의 숨은 칸만 남아 그것을 고르면 옛 진료일을 읽거나 옛 메모 칸에 쓴다
        foreach (var pair in lost)
        {
            if (found.TryGetValue(pair.Value, out var list) && (isVisible(pair.Key) || !list.Any(isVisible))) list.Clear();
        }
        return found;
    }

    /// <param name="skipped">기억만 믿고 묻지 않은 칸이 있다.</param>
    /// <param name="sure">찾는 이름마다 칸이 있고, 기억으로 찾은 칸은 다시 물어도 그 이름이며, 그 가운데 보이는 칸이 있다.</param>
    private Dictionary<string, List<long>> Look(Dictionary<long, string> known, IReadOnlyList<long> children, string[] ids, out bool skipped, out bool sure)
    {
        var found = ids.ToDictionary(id => id, _ => new List<long>(), StringComparer.Ordinal);
        skipped = false;
        sure = true;
        foreach (var child in children)
        {
            var remembered = known.TryGetValue(child, out var name);
            if (remembered && !found.ContainsKey(name!))
            {
                skipped = true;
                continue;
            }
            var answer = read(child);
            if (remembered && !string.Equals(answer, name, StringComparison.Ordinal))
            {
                sure = false;
                known.Remove(child);
            }
            if (answer == null) continue;
            if (Keeps(child, answer)) known[child] = answer;
            if (found.TryGetValue(answer, out var list)) list.Add(child);
        }
        if (found.Values.Any(list => !list.Any(isVisible))) sure = false;
        return found;
    }

    /// <summary>비트가 바쁘면 이름 대신 빈 글이나 칸 번호가 온다. 그 답을 기억하면 그 칸을 묶음 끝까지 못 찾는다.</summary>
    private bool Keeps(long child, string name) => name.Length > 0 && !(name.All(c => c >= '0' && c <= '9') && isForms(child));
}
