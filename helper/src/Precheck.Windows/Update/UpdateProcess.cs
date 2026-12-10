using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;

namespace Precheck.Windows.Update;

/// <summary>바꾸기가 켠 새 도우미 프로세스(design.md 7.3 5·7). 시험은 가짜를 넣는다.</summary>
public interface IUpdateProcess : IDisposable
{
    bool HasExited { get; }

    /// <summary>끈다. 이미 끝났거나 끌 수 없으면 아무것도 하지 않는다(던지지 않음).</summary>
    void Kill();

    /// <summary>끝날 때까지 기다린다. 끝났으면 true.</summary>
    bool WaitForExit(TimeSpan timeout);
}

/// <summary>진짜 프로세스(System.Diagnostics.Process). 켜기는 <c>HiddenStart.Info</c>(창 없음)로 만든 설정을 받는다.</summary>
public sealed class UpdateProcess : IUpdateProcess
{
    private readonly Process process;

    private UpdateProcess(Process process)
    {
        this.process = process;
    }

    /// <summary>켠다. 켜지 못하면 null.</summary>
    public static IUpdateProcess? Start(ProcessStartInfo info)
    {
        if (info == null) throw new ArgumentNullException(nameof(info));
        try
        {
            var process = Process.Start(info);
            return process == null ? null : new UpdateProcess(process);
        }
        catch (Exception e) when (e is Win32Exception || e is InvalidOperationException || e is FileNotFoundException || e is ObjectDisposedException)
        {
            return null;
        }
    }

    public bool HasExited
    {
        get
        {
            try
            {
                return process.HasExited;
            }
            catch (Exception e) when (e is InvalidOperationException || e is Win32Exception)
            {
                return true;
            }
        }
    }

    public void Kill()
    {
        try
        {
            if (!process.HasExited) process.Kill();
        }
        catch (Exception e) when (e is InvalidOperationException || e is Win32Exception || e is NotSupportedException)
        {
            // 이미 끝났거나 끌 수 없다. 기다리기가 알려 준다
        }
    }

    public bool WaitForExit(TimeSpan timeout)
    {
        try
        {
            return process.WaitForExit((int)Math.Max(0, Math.Min(int.MaxValue, timeout.TotalMilliseconds)));
        }
        catch (Exception e) when (e is InvalidOperationException || e is Win32Exception || e is SystemException)
        {
            return true;
        }
    }

    public void Dispose() => process.Dispose();
}
