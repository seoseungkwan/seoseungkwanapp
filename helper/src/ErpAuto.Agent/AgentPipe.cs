using System;
using System.ComponentModel;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

namespace ErpAuto.Agent;

/// <summary>
/// 일꾼 관(design.md 4절 · AC-17003.6): 이름 `seoseungkwan-erpauto-agent-&lt;사용자 SID&gt;-&lt;세션&gt;`, FILE_FLAG_FIRST_PIPE_INSTANCE ·
/// 손님 하나(인스턴스 1) · PIPE_REJECT_REMOTE_CLIENTS, 보안 글은 그 사용자만 읽기 · 쓰기 · NETWORK 거절 · 무결성 보통
/// </summary>
public static class AgentPipe
{
    private const uint PIPE_ACCESS_DUPLEX = 0x00000003;
    private const uint FILE_FLAG_FIRST_PIPE_INSTANCE = 0x00080000;
    private const uint FILE_FLAG_OVERLAPPED = 0x40000000;
    private const uint PIPE_TYPE_BYTE = 0x00000000;
    private const uint PIPE_WAIT = 0x00000000;
    private const uint PIPE_REJECT_REMOTE_CLIENTS = 0x00000008;
    private const int Buffer = 64 * 1024;

    public static string NameFor(string userSid, int session) => "seoseungkwan-erpauto-agent-" + userSid + "-" + session;

    /// <summary>NETWORK 거절 · 그 사용자 읽기 · 쓰기 · 무결성 보통(보통 권한 트레이가 열 수 있게, 높은 권한이 만든 것도 보통으로)</summary>
    public static string Sddl(string userSid) => "D:P(D;;GA;;;NU)(A;;GRGW;;;" + userSid + ")S:(ML;;NW;;;ME)";

    /// <summary>관 서버 하나를 만든다. 같은 이름이 이미 있으면(다른 일꾼 · 가로채기) IOException</summary>
    public static NamedPipeServerStream Create(string name, string userSid)
    {
        if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(Sddl(userSid), 1, out var sd, IntPtr.Zero))
            throw new IOException("sd", new Win32Exception(Marshal.GetLastWin32Error()));
        try
        {
            var sa = new SECURITY_ATTRIBUTES { nLength = Marshal.SizeOf(typeof(SECURITY_ATTRIBUTES)), lpSecurityDescriptor = sd, bInheritHandle = 0 };
            var handle = CreateNamedPipeW(@"\\.\pipe\" + name,
                PIPE_ACCESS_DUPLEX | FILE_FLAG_FIRST_PIPE_INSTANCE | FILE_FLAG_OVERLAPPED,
                PIPE_TYPE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
                1, Buffer, Buffer, 0, ref sa);
            if (handle.IsInvalid)
            {
                var error = Marshal.GetLastWin32Error();
                handle.Dispose();
                throw new IOException("pipe", new Win32Exception(error));
            }
            return new NamedPipeServerStream(PipeDirection.InOut, true, false, handle);
        }
        finally
        {
            LocalFree(sd);
        }
    }

    /// <summary>붙은 손님의 exe 전체 경로 · 세션 · 프로세스 번호(모르면 null · -1 · 0)</summary>
    public static (string? Exe, int Session, int Pid) Client(NamedPipeServerStream pipe)
    {
        if (!GetNamedPipeClientProcessId(pipe.SafePipeHandle, out var pid)) return (null, -1, 0);
        var session = ProcessIdToSessionId(pid, out var s) ? (int)s : -1;
        return (ImageOf(pid), session, (int)pid);
    }

    /// <summary>프로세스의 exe 전체 경로. 모르면 null</summary>
    internal static string? ImageOf(uint pid)
    {
        var process = OpenProcess(0x1000, false, pid);
        if (process == IntPtr.Zero) return null;
        try
        {
            var text = new StringBuilder(1024);
            var size = text.Capacity;
            return QueryFullProcessImageNameW(process, 0, text, ref size) ? text.ToString() : null;
        }
        finally
        {
            CloseHandle(process);
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct SECURITY_ATTRIBUTES
    {
        public int nLength;
        public IntPtr lpSecurityDescriptor;
        public int bInheritHandle;
    }

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern SafePipeHandle CreateNamedPipeW(string name, uint openMode, uint pipeMode, uint maxInstances, uint outBuffer, uint inBuffer, uint timeout, ref SECURITY_ATTRIBUTES sa);

    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool ConvertStringSecurityDescriptorToSecurityDescriptorW(string sddl, uint revision, out IntPtr sd, IntPtr size);

    [DllImport("kernel32.dll")]
    private static extern IntPtr LocalFree(IntPtr mem);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetNamedPipeClientProcessId(SafePipeHandle pipe, out uint pid);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool ProcessIdToSessionId(uint pid, out uint session);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool QueryFullProcessImageNameW(IntPtr process, uint flags, StringBuilder name, ref int size);

    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);
}

/// <summary>상대 확인(AC-17003.5 일꾼 쪽): 붙은 쪽이 설치 폴더의 `ErpAuto.exe`이고 같은 세션일 때만</summary>
public static class PeerRule
{
    public const string TrayExe = "ErpAuto.exe";

    public static bool Ok(string? clientExe, int clientSession, string appDir, int mySession)
    {
        if (string.IsNullOrEmpty(clientExe) || clientSession < 0 || clientSession != mySession) return false;
        if (clientExe!.IndexOf("..", StringComparison.Ordinal) >= 0) return false;
        try
        {
            var want = Path.Combine(Path.GetFullPath(appDir).TrimEnd(Path.DirectorySeparatorChar), TrayExe);
            return string.Equals(Path.GetFullPath(clientExe), want, StringComparison.OrdinalIgnoreCase);
        }
        catch (Exception e) when (e is ArgumentException || e is NotSupportedException || e is PathTooLongException)
        {
            return false;
        }
    }
}
