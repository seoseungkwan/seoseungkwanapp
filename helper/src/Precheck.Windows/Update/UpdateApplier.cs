using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using Precheck.Core.Update;
using Precheck.Windows.Serve;

namespace Precheck.Windows.Update;

/// <summary>바꾸기 한 번의 끝.</summary>
public enum ApplyOutcome
{
    /// <summary>웹 연결이 있거나 도우미가 일하는 중이라 바꾸지 않았다(1분 뒤 다시, AC-10810.1). 파일은 그대로다.</summary>
    Busy,

    /// <summary>새 도우미가 준비됨 신호를 줬다. 이 도우미는 끝난다(AC-10810.2).</summary>
    Ready,

    /// <summary>실패해 되돌리고 창구를 다시 열었다. 그 판은 24시간 건너뛴다(AC-10810.3).</summary>
    RolledBack,

    /// <summary>되돌렸지만 하나만 잠금을 다시 잡지 못했다(다른 창구 모드 도우미가 있다). 이 도우미는 끝난다.</summary>
    Lost,
}

/// <summary>바꾸기가 쓰는 창구 · 잠금 · 켜기(design.md 7.3). 도우미(UpdateLoop)는 진짜를, 시험은 가짜를 넣는다.</summary>
public sealed class UpdateApplyParts
{
    /// <summary>붙은 웹 연결이 있나(DirectServer.HasActiveSession).</summary>
    public Func<bool> HasActiveSession { get; set; } = () => true;

    /// <summary>일 잠금(Local\SeoseungkwanPrecheckHelper.Work)을 기다리지 않고 잡는다. 못 잡으면 null. 같은 스레드에서 놓는다.</summary>
    public Func<IDisposable?> TryWorkLock { get; set; } = () => null;

    /// <summary>
    /// 폰을 이어 주는 전용 브라우저를 닫고 끝날 때까지 기다린다(spec phone-always AC-19703.5): 새 도우미가 같은 자리로 켜므로 먼저 끝나 있어야 한다.
    /// 하던 일이 있거나 안 닫히면 false(바꾸지 않는다). 없는 쪽은 늘 true다.
    /// </summary>
    public Func<bool> PauseHost { get; set; } = () => true;

    /// <summary>PauseHost로 닫은 것을 다시 켜게 한다(바꾸지 않았거나 되돌린 뒤).</summary>
    public Action ResumeHost { get; set; } = () => { };

    /// <summary>창구 닫기(새 연결을 받지 않음, DirectServer.Stop).</summary>
    public Action StopListening { get; set; } = () => { };

    /// <summary>창구 다시 열기(DirectServer.Start).</summary>
    public Action StartListening { get; set; } = () => { };

    /// <summary>창구 모드 하나만 잠금 놓기(ServeLockSlot.Release).</summary>
    public Action ReleaseServeLock { get; set; } = () => { };

    /// <summary>하나만 잠금 다시 잡기(ServeLockSlot.Reacquire). 못 잡으면 false.</summary>
    public Func<bool> ReacquireServeLock { get; set; } = () => false;

    /// <summary>새 도우미 켜기(UpdateProcess.Start). 못 켜면 null.</summary>
    public Func<ProcessStartInfo, IUpdateProcess?> Launch { get; set; } = _ => null;

    /// <summary>새 준비됨 이벤트(ReadySignal.CreateNew).</summary>
    public Func<ReadySignal> NewReadySignal { get; set; } = ReadySignal.CreateNew;

    /// <summary>새 도우미의 준비됨 신호를 기다리는 한도(30초).</summary>
    public TimeSpan ReadyTimeout { get; set; } = UpdateApplier.DefaultReadyTimeout;

    /// <summary>기록: (명령 이름, 오류 번호)만.</summary>
    public Action<string?, string?>? Log { get; set; }
}

/// <summary>
/// 검사를 지난 새 판으로 바꾸기(spec helper-direct AC-10810.1~.4, design.md 7.3):
/// 1. 붙은 웹 연결이 없고 일 잠금을 바로 잡을 수 있을 때만(아니면 Busy). 일 잠금은 끝날 때까지 쥔다.
/// 2. 받은 파일을 <c>&lt;설치 폴더&gt;\update\&lt;판&gt;\</c>에 푼다.
/// 3. 폰을 이어 주는 전용 브라우저를 닫고(일하는 중이면 Busy) 창구를 닫는다(그 사이 연결이 붙었으면 다시 열고 Busy).
/// 4. 하나만 잠금을 놓고, 바뀔 파일마다 <c>X</c> → <c>X.old</c>(돌아가는 exe · dll도 이름 바꾸기는 된다), 푼 새 파일을 <c>X</c>로 복사.
/// 5. 새 도우미를 창 없이 <c>--serve --after-update &lt;옛 판&gt; --ready &lt;이벤트&gt;</c>로 켠다.
/// 6. 30초 안에 준비됨이면 Ready(옛 도우미가 끝나고, 새 도우미가 1분 뒤 *.old · update\를 지운다).
/// 7. 실패(풀기 · 이름 바꾸기 · 복사 · 켜기 실패, 신호 없음, 새 도우미가 먼저 끝남) → 새 도우미를 끄고 *.old를 되돌리고 update\를 지우고
///    하나만 잠금 · 창구를 다시 잡는다(RolledBack). 바꾸기는 설치 폴더 바로 아래 받은 이름의 파일과 update\만 건드린다(data\ · logs\ · 밖은 아님, AC-10810.4).
/// </summary>
public sealed class UpdateApplier
{
    public const string ExeName = "PrecheckHelper.exe";
    public const string StagingFolder = "update";
    public const string OldSuffix = ".old";

    public static readonly TimeSpan DefaultReadyTimeout = TimeSpan.FromSeconds(30);

    private static readonly TimeSpan KillWait = TimeSpan.FromSeconds(10);
    private static readonly TimeSpan ReadySlice = TimeSpan.FromMilliseconds(100);

    private readonly IUpdateFiles files;
    private readonly UpdateApplyParts parts;

    public UpdateApplier(string installDirectory, IUpdateFiles files, UpdateApplyParts parts)
    {
        if (string.IsNullOrEmpty(installDirectory) || !Path.IsPathRooted(installDirectory))
        {
            throw new ArgumentException("설치 폴더는 절대 경로다", nameof(installDirectory));
        }
        InstallDirectory = Path.GetFullPath(installDirectory).TrimEnd('\\');
        this.files = files ?? throw new ArgumentNullException(nameof(files));
        this.parts = parts ?? throw new ArgumentNullException(nameof(parts));
    }

    public string InstallDirectory { get; }

    private string Staging => Path.Combine(InstallDirectory, StagingFolder);

    /// <summary>바꾸기 한 번. currentVersion = 지금 판(새 도우미의 --after-update), newVersion = 받은 판(풀 폴더 이름).</summary>
    public ApplyOutcome Apply(string currentVersion, string newVersion, IReadOnlyList<PackageFile> package)
    {
        if (!ValidInput(currentVersion, newVersion, package))
        {
            Log(UpdateRunErrors.Apply);
            return ApplyOutcome.RolledBack;
        }

        if (parts.HasActiveSession()) return ApplyOutcome.Busy;
        var work = parts.TryWorkLock();
        if (work == null) return ApplyOutcome.Busy;
        try
        {
            return ApplyHoldingWork(currentVersion, newVersion, package);
        }
        finally
        {
            work.Dispose();
        }
    }

    private ApplyOutcome ApplyHoldingWork(string currentVersion, string newVersion, IReadOnlyList<PackageFile> package)
    {
        // 2. 풀기 — 아직 아무것도 바꾸지 않았다
        var staged = Path.Combine(Staging, newVersion);
        ReadySignal ready;
        try
        {
            files.DeleteDirectory(Staging);
            files.CreateDirectory(staged);
            foreach (var file in package) files.WriteAllBytes(Path.Combine(staged, file.Name), file.Bytes);
            ready = parts.NewReadySignal();
        }
        catch (Exception)
        {
            // 예외 글은 쓰지 않는다. 바꾼 파일이 없으니 update\만 치운다
            Log(UpdateRunErrors.Apply);
            RemoveStaging();
            return ApplyOutcome.RolledBack;
        }

        using (ready)
        {
            // 3. 폰을 이어 주는 브라우저 닫기 → 창구 닫기. 그 사이 붙은 연결이 있으면 바꾸지 않는다
            if (!parts.PauseHost())
            {
                RemoveStaging();
                return ApplyOutcome.Busy;
            }
            parts.StopListening();
            if (parts.HasActiveSession())
            {
                parts.StartListening();
                parts.ResumeHost();
                RemoveStaging();
                return ApplyOutcome.Busy;
            }

            // 4~6. 새 도우미가 하나만 잠금을 잡을 수 있게 먼저 놓는다
            parts.ReleaseServeLock();
            var swapped = new List<Swap>();
            IUpdateProcess? process = null;
            string failure;
            try
            {
                foreach (var file in package)
                {
                    var target = Path.Combine(InstallDirectory, file.Name);
                    var old = target + OldSuffix;
                    files.DeleteFile(old);
                    var existed = files.FileExists(target);
                    if (existed) files.Move(target, old);
                    swapped.Add(new Swap(target, old, existed));
                    files.Copy(Path.Combine(staged, file.Name), target);
                }

                var exe = Path.Combine(InstallDirectory, ExeName);
                process = parts.Launch(HiddenStart.Info(exe, new[]
                {
                    ServeArgs.ServeFlag, ServeArgs.AfterUpdateFlag, currentVersion, ServeArgs.ReadyFlag, ready.Name,
                }));
                if (process == null)
                {
                    failure = UpdateRunErrors.Apply;
                }
                else if (WaitReady(ready, process))
                {
                    process.Dispose();
                    return ApplyOutcome.Ready;
                }
                else
                {
                    failure = UpdateRunErrors.Ready;
                }
            }
            catch (Exception)
            {
                // 어떤 실패든 되돌린다(반쯤 바꾼 채로 두지 않는다). 예외 글은 쓰지 않는다
                failure = UpdateRunErrors.Apply;
            }

            // 7. 되돌리기
            Log(failure);
            if (process != null)
            {
                process.Kill();
                process.WaitForExit(KillWait);
                process.Dispose();
            }
            var restored = Restore(swapped);
            RemoveStaging();
            if (!parts.ReacquireServeLock())
            {
                Log(UpdateRunErrors.Rollback);
                return ApplyOutcome.Lost;
            }
            if (!restored) Log(UpdateRunErrors.Rollback);
            parts.StartListening();
            parts.ResumeHost();
            return ApplyOutcome.RolledBack;
        }
    }

    /// <summary>신호가 오거나, 새 도우미가 먼저 끝나거나, 한도가 지날 때까지.</summary>
    private bool WaitReady(ReadySignal ready, IUpdateProcess process)
    {
        var watch = Stopwatch.StartNew();
        while (true)
        {
            var left = parts.ReadyTimeout - watch.Elapsed;
            if (left <= TimeSpan.Zero) return ready.Wait(TimeSpan.Zero);
            if (ready.Wait(left < ReadySlice ? left : ReadySlice)) return true;
            if (process.HasExited) return ready.Wait(TimeSpan.Zero);
        }
    }

    /// <summary>바꾼 차례를 거꾸로: 새로 넣은(또는 반쯤 쓴) X를 지우고, X.old가 있었으면 X로 되돌린다. 다 되면 true.</summary>
    private bool Restore(List<Swap> swapped)
    {
        var ok = true;
        for (var i = swapped.Count - 1; i >= 0; i--)
        {
            var swap = swapped[i];
            try
            {
                files.DeleteFile(swap.Target);
                if (swap.HadOld) files.Move(swap.Old, swap.Target);
            }
            catch (Exception)
            {
                ok = false;
            }
        }
        return ok;
    }

    private void RemoveStaging()
    {
        try
        {
            files.DeleteDirectory(Staging);
        }
        catch (Exception)
        {
            // 남은 update\는 다음 바꾸기나 새 도우미가 지운다
        }
    }

    /// <summary>판 둘은 X.Y.Z, 파일 이름은 설치 폴더 바로 아래 이름(경로 · 금지 글자 없음, 겹치지 않음), PrecheckHelper.exe가 있어야 한다.</summary>
    private static bool ValidInput(string currentVersion, string newVersion, IReadOnlyList<PackageFile>? package)
    {
        if (!SemVer.TryParse(currentVersion, out _) || !SemVer.TryParse(newVersion, out _)) return false;
        if (package == null || package.Count == 0) return false;
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var file in package)
        {
            var name = file?.Name;
            if (file == null || file.Bytes == null || string.IsNullOrEmpty(name)) return false;
            if (name!.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || name == "." || name == "..") return false;
            if (!string.Equals(Path.GetFileName(name), name, StringComparison.Ordinal)) return false;
            if (!names.Add(name)) return false;
        }
        return names.Contains(ExeName) && package.All(f => !f.Name.EndsWith(OldSuffix, StringComparison.OrdinalIgnoreCase));
    }

    private void Log(string code) => parts.Log?.Invoke(null, code);

    private sealed class Swap
    {
        public Swap(string target, string old, bool hadOld)
        {
            Target = target;
            Old = old;
            HadOld = hadOld;
        }

        public string Target { get; }

        public string Old { get; }

        public bool HadOld { get; }
    }
}
