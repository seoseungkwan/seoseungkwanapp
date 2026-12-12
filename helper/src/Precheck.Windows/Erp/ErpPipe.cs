using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Threading.Tasks;
using Microsoft.Win32.SafeHandles;
using Precheck.Windows.Serve;

namespace Precheck.Windows.Erp;

/// <summary>
/// 창구 도우미와 창 맡은 도우미(--erp) 사이의 이름 있는 관(spec erp-tab AC-11416.1 · .3, design.md 6-2). 이름에 사용자 SID와 로그인 세션 번호를 넣어
/// 한 PC에 윈도 사용자가 둘이어도 부딪히지 않고, 권한은 이 사용자만(네트워크로 붙기는 막음)이며, 두 쪽 모두 상대가 이 사용자 · 이 로그인의 프로그램인지 다시 본다.
/// 글 하나는 길이 4바이트(작은 끝 먼저) + UTF-8 JSON이다.
/// </summary>
public static class ErpPipe
{
    /// <summary>글 하나의 한도. 쪽지는 2MB까지다(FillJobCheck).</summary>
    public const int MaxFrame = 4 * 1024 * 1024;

    private static readonly int Session = CurrentSession();
    private static readonly SecurityIdentifier User = CurrentUser();

    public static readonly string PipeName = "seoseungkwan-precheck-erp-" + User.Value + "-" + Session;

    /// <summary>창 맡은 도우미 하나만 잠금. 창구 잠금(SingleInstance.ServeName)과 다르다. Local이라 이 윈도 로그인 안에서만 하나다.</summary>
    public static readonly string LockName = @"Local\SeoseungkwanPrecheckHelper.Erp." + User.Value;

    /// <summary>이 사용자만. 네트워크로 들어온 로그인(S-1-5-2)은 같은 사용자여도 막는다.</summary>
    public static PipeSecurity Security()
    {
        var security = new PipeSecurity();
        security.SetAccessRuleProtection(true, false);
        security.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.NetworkSid, null), PipeAccessRights.FullControl, AccessControlType.Deny));
        security.AddAccessRule(new PipeAccessRule(User, PipeAccessRights.FullControl, AccessControlType.Allow));
        return security;
    }

    /// <summary>창 맡은 쪽의 관 하나. 물려주지 않는다.</summary>
    public static NamedPipeServerStream NewServer(string name) =>
        new NamedPipeServerStream(name, PipeDirection.InOut, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 64 * 1024, 4 * 1024, Security(), HandleInheritability.None);

    /// <summary>붙은 쪽이 이 사용자 · 이 로그인의 프로그램인가. 못 알아내면 false.</summary>
    public static bool ClientIsMine(NamedPipeServerStream server) =>
        GetNamedPipeClientProcessId(server.SafePipeHandle, out var id) && IsMine((int)id);

    /// <summary>관을 연 쪽이 이 사용자 · 이 로그인의 프로그램인가. 못 알아내면 false.</summary>
    public static bool ServerIsMine(NamedPipeClientStream client) => ServerIsMine(client, IsMine);

    /// <param name="client">붙은 관.</param>
    /// <param name="isMine">프로세스 번호 → 이 사용자 · 이 로그인의 것인가(시험은 가짜).</param>
    public static bool ServerIsMine(NamedPipeClientStream client, Func<int, bool> isMine) =>
        GetNamedPipeServerProcessId(client.SafePipeHandle, out var id) && isMine((int)id);

    /// <summary>이 프로세스가 이 윈도 사용자 · 이 로그인의 것인가.</summary>
    public static bool IsMine(int processId)
    {
        try
        {
            using var process = Process.GetProcessById(processId);
            return process.SessionId == Session && LoopbackPeer.IsSameUser(processId);
        }
        catch (Exception e) when (e is ArgumentException || e is InvalidOperationException || e is Win32Exception)
        {
            return false;
        }
    }

    /// <summary>글 하나를 쓴다. 못 쓰면 false.</summary>
    public static bool WriteFrame(PipeStream pipe, byte[] utf8Json, TimeSpan timeout)
    {
        var frame = new byte[4 + utf8Json.Length];
        for (var i = 0; i < 4; i++) frame[i] = (byte)(utf8Json.Length >> (8 * i));
        Buffer.BlockCopy(utf8Json, 0, frame, 4, utf8Json.Length);
        return Finished(() => pipe.WriteAsync(frame, 0, frame.Length), timeout);
    }

    /// <summary>글 하나를 읽는다. 끊기거나 · 너무 길거나 · 시간이 넘으면 null(관은 부르는 쪽이 닫는다).</summary>
    public static byte[]? ReadFrame(PipeStream pipe, int max, TimeSpan timeout)
    {
        var watch = Stopwatch.StartNew();
        var head = ReadExactly(pipe, 4, watch, timeout);
        if (head == null) return null;
        var length = head[0] | (head[1] << 8) | (head[2] << 16) | (head[3] << 24);
        return length < 0 || length > max ? null : ReadExactly(pipe, length, watch, timeout);
    }

    private static byte[]? ReadExactly(PipeStream pipe, int count, Stopwatch watch, TimeSpan timeout)
    {
        var buffer = new byte[count];
        var at = 0;
        while (at < count)
        {
            var left = timeout - watch.Elapsed;
            if (left <= TimeSpan.Zero) return null;
            Task<int>? reading = null;
            if (!Finished(() => reading = pipe.ReadAsync(buffer, at, count - at), left) || reading!.Result <= 0) return null;
            at += reading.Result;
        }
        return buffer;
    }

    /// <summary>시간 안에 제대로 끝났나. 넘긴 일의 뒤늦은 실패는 버린다(관을 닫으면 끝난다).</summary>
    private static bool Finished(Func<Task> start, TimeSpan timeout)
    {
        try
        {
            var task = start();
            if (task.Wait(timeout)) return true;
            task.ContinueWith(t => t.Exception, TaskContinuationOptions.OnlyOnFaulted);
            return false;
        }
        catch (Exception e) when (e is AggregateException || e is IOException || e is ObjectDisposedException || e is InvalidOperationException)
        {
            return false;
        }
    }

    private static int CurrentSession()
    {
        using var process = Process.GetCurrentProcess();
        return process.SessionId;
    }

    private static SecurityIdentifier CurrentUser()
    {
        using var identity = WindowsIdentity.GetCurrent();
        return identity.User ?? throw new InvalidOperationException("윈도 사용자를 모른다");
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetNamedPipeClientProcessId(SafePipeHandle pipe, out uint processId);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetNamedPipeServerProcessId(SafePipeHandle pipe, out uint processId);
}
