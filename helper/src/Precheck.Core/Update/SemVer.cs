using System;
using System.Globalization;

namespace Precheck.Core.Update;

/// <summary>
/// 도우미 판 번호 X.Y.Z(spec helper-direct AC-10808.2·.3). 칸마다 ASCII 숫자(0이 아니면 0으로 시작하지 않음, 9자리까지)만 받는다.
/// 꼬리표(-beta·+abc)·빈칸·v는 받지 않는다. 비교는 칸마다 숫자로 한다(0.10.0 &gt; 0.9.9).
/// </summary>
public readonly struct SemVer : IComparable<SemVer>, IEquatable<SemVer>
{
    /// <summary>칸 하나의 자릿수 한도(int 안).</summary>
    private const int MaxDigits = 9;

    public SemVer(int major, int minor, int patch)
    {
        if (major < 0 || minor < 0 || patch < 0) throw new ArgumentOutOfRangeException(nameof(major), "판 번호는 0 이상이다");
        Major = major;
        Minor = minor;
        Patch = patch;
    }

    public int Major { get; }

    public int Minor { get; }

    public int Patch { get; }

    /// <summary>X.Y.Z 글자를 읽는다. 모양이 조금이라도 틀리면 false.</summary>
    public static bool TryParse(string? text, out SemVer version)
    {
        version = default;
        if (text == null || text.Length == 0 || text.Length > MaxDigits * 3 + 2) return false;
        var parts = text.Split('.');
        if (parts.Length != 3) return false;
        if (!TryPart(parts[0], out var major) || !TryPart(parts[1], out var minor) || !TryPart(parts[2], out var patch)) return false;
        version = new SemVer(major, minor, patch);
        return true;
    }

    private static bool TryPart(string part, out int value)
    {
        value = 0;
        if (part.Length == 0 || part.Length > MaxDigits) return false;
        if (part.Length > 1 && part[0] == '0') return false;
        foreach (var c in part)
        {
            // char.IsDigit은 다른 글자의 숫자(전각·아라비아 등)도 받으므로 ASCII만 본다
            if (c < '0' || c > '9') return false;
            value = value * 10 + (c - '0');
        }
        return true;
    }

    public static int Compare(SemVer a, SemVer b)
    {
        if (a.Major != b.Major) return a.Major.CompareTo(b.Major);
        if (a.Minor != b.Minor) return a.Minor.CompareTo(b.Minor);
        return a.Patch.CompareTo(b.Patch);
    }

    /// <summary>새 판(candidate)이 지금 판(current)보다 높은가. 둘 중 하나라도 X.Y.Z가 아니면 false(바꾸지 않는 쪽).</summary>
    public static bool IsNewer(string? candidate, string? current) =>
        TryParse(candidate, out var c) && TryParse(current, out var now) && c > now;

    public int CompareTo(SemVer other) => Compare(this, other);

    public bool Equals(SemVer other) => Compare(this, other) == 0;

    public override bool Equals(object? obj) => obj is SemVer other && Equals(other);

    public override int GetHashCode() => unchecked((Major * 397 ^ Minor) * 397 ^ Patch);

    public override string ToString() =>
        Major.ToString(CultureInfo.InvariantCulture) + "." + Minor.ToString(CultureInfo.InvariantCulture) + "." + Patch.ToString(CultureInfo.InvariantCulture);

    public static bool operator ==(SemVer a, SemVer b) => Compare(a, b) == 0;

    public static bool operator !=(SemVer a, SemVer b) => Compare(a, b) != 0;

    public static bool operator <(SemVer a, SemVer b) => Compare(a, b) < 0;

    public static bool operator >(SemVer a, SemVer b) => Compare(a, b) > 0;

    public static bool operator <=(SemVer a, SemVer b) => Compare(a, b) <= 0;

    public static bool operator >=(SemVer a, SemVer b) => Compare(a, b) >= 0;
}
