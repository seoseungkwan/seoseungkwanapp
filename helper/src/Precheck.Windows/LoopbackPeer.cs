using System;
using System.ComponentModel;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Principal;

namespace Precheck.Windows;

/// <summary>
/// 창구에 붙은 프로그램이 도우미와 같은 윈도 사용자인가(helper-direct design.md 4.2, AC-10801.4, 한 PC 여러 계정).
/// TCP 표(GetExtendedTcpTable, AF_INET, TCP_TABLE_OWNER_PID_CONNECTIONS)에서 상대 끝 줄(127.0.0.1:상대 번호 → 127.0.0.1:창구 번호)의 PID를 찾고
/// OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION) → OpenProcessToken → 토큰 사용자 SID가 이 프로세스 SID와 같은지 본다.
/// 못 찾거나 못 열거나 어디서든 실패하면 거절이다(닫힌 쪽이 안전).
/// </summary>
public static class LoopbackPeer
{
    private const int AfInet = 2;
    private const int TcpTableOwnerPidConnections = 4;
    private const uint NoError = 0;
    private const uint InsufficientBuffer = 122;
    private const int RowSize = 24;
    private const uint ProcessQueryLimitedInformation = 0x1000;
    private const uint TokenQuery = 0x0008;
    private const int TokenUserClass = 1;

    [DllImport("iphlpapi.dll", SetLastError = true)]
    private static extern uint GetExtendedTcpTable(IntPtr table, ref int size, bool order, int family, int tableClass, uint reserved);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint access, bool inherit, int processId);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool GetTokenInformation(IntPtr token, int infoClass, IntPtr info, int length, out int returned);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr handle);

    /// <summary>창구가 받은 연결(서버 쪽 TcpClient)의 상대가 같은 윈도 사용자면 true. 던지지 않는다.</summary>
    public static bool SameUser(TcpClient client)
    {
        try
        {
            return ProcessOf(client) is int pid && IsSameUser(pid);
        }
        catch (Exception e) when (e is InvalidOperationException || e is Win32Exception)
        {
            return false;
        }
    }

    /// <summary>창구가 받은 연결의 상대 프로그램 번호(PID). 이 PC 안 연결이 아니거나 찾지 못하면 null. 던지지 않는다.</summary>
    public static int? ProcessOf(TcpClient client)
    {
        try
        {
            if (client?.Client == null) return null;
            if (!(client.Client.LocalEndPoint is IPEndPoint server) || !(client.Client.RemoteEndPoint is IPEndPoint peer)) return null;
            if (peer.AddressFamily != AddressFamily.InterNetwork || !IPAddress.IsLoopback(peer.Address)) return null;
            // 상대 프로세스의 줄: 그쪽 끝(127.0.0.1:상대 번호)이 로컬, 창구 끝이 원격
            return OwnerOf(peer, server);
        }
        catch (Exception e) when (e is SocketException || e is ObjectDisposedException || e is InvalidOperationException || e is Win32Exception)
        {
            return null;
        }
    }

    /// <summary>IPv4 TCP 표에서 로컬 끝이 local, 원격 끝이 remote인 줄의 PID. 없으면 null.</summary>
    public static int? OwnerOf(IPEndPoint local, IPEndPoint remote)
    {
        if (local == null) throw new ArgumentNullException(nameof(local));
        if (remote == null) throw new ArgumentNullException(nameof(remote));
        if (local.AddressFamily != AddressFamily.InterNetwork || remote.AddressFamily != AddressFamily.InterNetwork) return null;

        var localAddr = AddressValue(local.Address);
        var remoteAddr = AddressValue(remote.Address);
        var size = 0;
        for (var attempt = 0; attempt < 5; attempt++)
        {
            var buffer = size > 0 ? Marshal.AllocHGlobal(size) : IntPtr.Zero;
            try
            {
                var result = GetExtendedTcpTable(buffer, ref size, false, AfInet, TcpTableOwnerPidConnections, 0);
                if (result == InsufficientBuffer) continue;
                if (result != NoError || buffer == IntPtr.Zero) return null;

                var count = Marshal.ReadInt32(buffer);
                for (var i = 0; i < count; i++)
                {
                    var row = 4 + i * RowSize;
                    if (row + RowSize > size) break;
                    var rowLocalAddr = (uint)Marshal.ReadInt32(buffer, row + 4);
                    var rowLocalPort = PortValue(Marshal.ReadInt32(buffer, row + 8));
                    var rowRemoteAddr = (uint)Marshal.ReadInt32(buffer, row + 12);
                    var rowRemotePort = PortValue(Marshal.ReadInt32(buffer, row + 16));
                    if (rowLocalAddr == localAddr && rowLocalPort == local.Port && rowRemoteAddr == remoteAddr && rowRemotePort == remote.Port)
                    {
                        return Marshal.ReadInt32(buffer, row + 20);
                    }
                }
                return null;
            }
            finally
            {
                if (buffer != IntPtr.Zero) Marshal.FreeHGlobal(buffer);
            }
        }
        return null;
    }

    /// <summary>그 PID 프로세스 토큰의 사용자 SID가 이 프로세스와 같은가. 못 열면 false.</summary>
    public static bool IsSameUser(int processId)
    {
        if (processId <= 0) return false;
        using var current = WindowsIdentity.GetCurrent();
        var mine = current.User;
        if (mine == null) return false;

        var process = OpenProcess(ProcessQueryLimitedInformation, false, processId);
        if (process == IntPtr.Zero) return false;
        try
        {
            if (!OpenProcessToken(process, TokenQuery, out var token)) return false;
            try
            {
                var owner = TokenUser(token);
                return owner != null && owner.Equals(mine);
            }
            finally
            {
                CloseHandle(token);
            }
        }
        finally
        {
            CloseHandle(process);
        }
    }

    private static SecurityIdentifier? TokenUser(IntPtr token)
    {
        GetTokenInformation(token, TokenUserClass, IntPtr.Zero, 0, out var length);
        if (length <= 0) return null;
        var buffer = Marshal.AllocHGlobal(length);
        try
        {
            if (!GetTokenInformation(token, TokenUserClass, buffer, length, out _)) return null;
            // TOKEN_USER { SID_AND_ATTRIBUTES User { PSID Sid; DWORD Attributes } }
            var sid = Marshal.ReadIntPtr(buffer);
            return sid == IntPtr.Zero ? null : new SecurityIdentifier(sid);
        }
        finally
        {
            Marshal.FreeHGlobal(buffer);
        }
    }

    /// <summary>표의 주소 칸은 네트워크 바이트 차례 그대로의 DWORD다.</summary>
    private static uint AddressValue(IPAddress address) => BitConverter.ToUInt32(address.GetAddressBytes(), 0);

    /// <summary>표의 번호 칸은 아래 16비트에 네트워크 바이트 차례로 든다.</summary>
    private static int PortValue(int raw) => ((raw & 0xFF) << 8) | ((raw >> 8) & 0xFF);
}
