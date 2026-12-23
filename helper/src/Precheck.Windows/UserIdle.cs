using System;
using System.Runtime.InteropServices;

namespace Precheck.Windows;

/// <summary>
/// 그 PC의 마지막 마우스 · 키보드에서 지난 초(spec phone-memo AC-19105.3 · AC-19116.6). 폰의 자동 승인이 비트를 쓰는 사람을 막지 않게 하려고 본다.
/// 무엇을 눌렀는지는 읽지 않는다(때만). 도우미가 넣으며 움직인 마우스 · 키보드도 쓴 것으로 센다.
/// </summary>
public static class UserIdle
{
    /// <summary>못 재면 null: 모르면 쓰는 중으로 본다.</summary>
    public static int? Seconds()
    {
        var info = new LastInputInfo { Size = (uint)Marshal.SizeOf(typeof(LastInputInfo)) };
        if (!GetLastInputInfo(ref info)) return null;
        // 둘 다 켜진 뒤 ms(32비트, 49일마다 0부터)라 넘쳐도 빼기가 맞는다
        return (int)(unchecked((uint)Environment.TickCount - info.Time) / 1000);
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct LastInputInfo
    {
        public uint Size;
        public uint Time;
    }

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetLastInputInfo(ref LastInputInfo info);
}
