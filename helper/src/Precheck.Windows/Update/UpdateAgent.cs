using System;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Threading;
using Precheck.Core.Update;

namespace Precheck.Windows.Update;

/// <summary>알아보기 한 번의 끝.</summary>
public enum UpdateStep
{
    /// <summary>앞 일이 아직 돌고 있어 이번은 넘겼다.</summary>
    Running,

    /// <summary>알아볼 때가 아니고 쥐고 있는 새 판도 없다.</summary>
    NotDue,

    /// <summary>알림 파일 · zip을 못 받았거나 검사에서 떨어졌다(기록에 번호).</summary>
    Failed,

    /// <summary>알림 파일 판이 지금 판보다 높지 않다.</summary>
    NoUpdate,

    /// <summary>그 판은 건너뛰는 중이다(세 번 떨어짐 · 되돌림, 24시간).</summary>
    Skipped,

    /// <summary>새 판을 쥐고 있지만 지금은 바꿀 수 없다(1분 뒤 다시).</summary>
    Busy,

    /// <summary>새 도우미가 준비됐다. 이 도우미는 끝난다.</summary>
    Updated,

    /// <summary>바꾸다 되돌렸다. 그 판은 24시간 건너뛴다.</summary>
    RolledBack,

    /// <summary>되돌렸지만 창구 모드를 다시 맡지 못했다. 이 도우미는 끝난다.</summary>
    Lost,
}

/// <summary>알아보기가 쓰는 부품(design.md 7.2). 도우미(UpdateLoop)는 진짜를, 시험은 가짜를 넣는다.</summary>
public sealed class UpdateAgentParts
{
    /// <summary>지금 도우미 판(HelperVersion.Value).</summary>
    public string CurrentVersion { get; set; } = "";

    /// <summary>어느 도우미의 새 판인가(처음 값 = 비트 도우미).</summary>
    public UpdateProduct Product { get; set; } = UpdateProduct.Bit;

    /// <summary>다시 받지 않을 판인가(의사랑 도우미: 바꾸다 되돌아온 판). 참이면 받지 않고 Skipped.</summary>
    public Func<string, bool> Refused { get; set; } = _ => false;

    /// <summary>지금 시각(UTC).</summary>
    public Func<DateTimeOffset> Now { get; set; } = () => DateTimeOffset.UtcNow;

    /// <summary>상태 읽기(UpdateStateFile.Load).</summary>
    public Func<UpdateState> LoadState { get; set; } = () => UpdateState.Load(null);

    /// <summary>상태 쓰기(UpdateStateFile.Save). 못 쓰면 false.</summary>
    public Func<UpdateState, bool> SaveState { get; set; } = _ => false;

    /// <summary>알림 파일 바이트(UpdateDownloader.Manifest). 실패면 UpdateFetchException.</summary>
    public Func<byte[]> FetchManifest { get; set; } = () => throw new UpdateFetchException(UpdateRunErrors.Net);

    /// <summary>zip 바이트(UpdateDownloader.Zip). 실패면 UpdateFetchException.</summary>
    public Func<UpdateManifest, byte[]> FetchZip { get; set; } = _ => throw new UpdateFetchException(UpdateRunErrors.Net);

    /// <summary>서명 확인 공개 열쇠(UpdateKey.PublicKey()).</summary>
    public RSAParameters PublicKey { get; set; }

    /// <summary>바꾸기(UpdateApplier.Apply).</summary>
    public Func<UpdateManifest, IReadOnlyList<PackageFile>, ApplyOutcome> Apply { get; set; } = (_, _) => ApplyOutcome.Busy;

    /// <summary>이 도우미 끝내기(새 도우미가 준비됨 · 창구를 다시 못 맡음).</summary>
    public Action Exit { get; set; } = () => { };

    /// <summary>기록: (명령 이름, 오류 번호)만.</summary>
    public Action<string?, string?>? Log { get; set; }
}

/// <summary>
/// 새 판 알아보기 차례(spec helper-direct AC-10808.1, design.md 7.2·7.3). 시계는 켜진 지 2분에 처음 깨고 그 뒤 1분마다 깬다:
/// 깰 때마다 상태(UpdateState.ShouldCheck)가 '켜진 지 2분 · 그 뒤 5분마다'로 알아볼지 정하고, 쥐고 있는 새 판이 있으면 바꾸기를 다시 해 본다
/// (바쁘면 1분 뒤, AC-10810.1 — 다시 받지 않는다). hello 때는 <see cref="OnHello"/>가 뒤 스레드로 넘겨 hello를 막지 않고, 마지막 확인이
/// 1분 넘었을 때만 읽는다. 한 번에 하나만 돈다. 새 판: 알림 파일 → 판 비교 → 건너뛰기 → zip → 해시 · 서명 · 항목 검사(떨어지면 실패 수, 세 번이면 1시간)
/// → 바꾸기. 되돌렸으면 24시간 건너뛰고(AC-10810.3), 새 도우미가 준비됐거나 창구를 다시 못 맡았으면 이 도우미를 끝낸다.
/// 기록에는 오류 번호만 남긴다. 어떤 예외도 밖으로 던지지 않는다(창구를 죽이지 않는다).
/// </summary>
public sealed class UpdateAgent : IDisposable
{
    /// <summary>켜진 뒤 처음 깨기까지(2분).</summary>
    public static TimeSpan FirstDelay => UpdateState.FirstDelay;

    /// <summary>그 뒤 깨는 간격 = 바쁠 때 다시 보는 간격(1분).</summary>
    public static readonly TimeSpan Tick = TimeSpan.FromMinutes(1);

    private readonly UpdateAgentParts parts;
    private readonly DateTimeOffset startedAt;
    private readonly object gate = new object();
    private Timer? timer;
    private Pending? pending;
    private string? lastCheckError;
    private int helloQueued;
    private volatile bool finished;

    public UpdateAgent(UpdateAgentParts parts, DateTimeOffset startedAt)
    {
        this.parts = parts ?? throw new ArgumentNullException(nameof(parts));
        this.startedAt = startedAt;
    }

    /// <summary>검사를 지나 바꾸기를 기다리는 새 판이 있나.</summary>
    public bool HasPending
    {
        get
        {
            lock (gate) return pending != null;
        }
    }

    /// <summary>시계를 켠다: 2분 뒤 처음, 그 뒤 1분마다.</summary>
    public void Start() => Start(FirstDelay, Tick);

    /// <summary>시계를 켠다(시험은 짧은 간격).</summary>
    public void Start(TimeSpan first, TimeSpan every)
    {
        var created = new Timer(_ => RunOnce(UpdateCheckReason.Timer), null, Timeout.Infinite, Timeout.Infinite);
        var previous = Interlocked.Exchange(ref timer, created);
        previous?.Dispose();
        created.Change(first, every);
    }

    /// <summary>창구 hello 뒤(AC-10808.1). 바로 돌아온다: 뒤 스레드 하나에 넘겼으면 true, 이미 도는 중이거나 끝난 도우미면 false.</summary>
    public bool OnHello()
    {
        if (finished) return false;
        if (Interlocked.CompareExchange(ref helloQueued, 1, 0) != 0) return false;
        try
        {
            ThreadPool.QueueUserWorkItem(_ =>
            {
                try
                {
                    RunOnce(UpdateCheckReason.Hello);
                }
                finally
                {
                    Volatile.Write(ref helloQueued, 0);
                }
            });
            return true;
        }
        catch (Exception)
        {
            Volatile.Write(ref helloQueued, 0);
            return false;
        }
    }

    /// <summary>알아보기 · 바꾸기 한 번(시계 · hello가 부른다). 앞 일이 돌고 있으면 바로 Running.</summary>
    public UpdateStep RunOnce(UpdateCheckReason reason)
    {
        if (!Monitor.TryEnter(gate)) return UpdateStep.Running;
        try
        {
            if (finished) return UpdateStep.NotDue;
            return Step(reason);
        }
        catch (Exception)
        {
            // 예외 글은 쓰지 않는다. 창구는 그대로 돈다
            Log(UpdateRunErrors.Failed);
            return UpdateStep.Failed;
        }
        finally
        {
            Monitor.Exit(gate);
        }
    }

    private UpdateStep Step(UpdateCheckReason reason)
    {
        var now = parts.Now();
        var state = parts.LoadState();
        var step = state.ShouldCheck(now, reason, startedAt) ? Check(state, now) : UpdateStep.NotDue;
        return pending != null ? TryApply(state) : step;
    }

    /// <summary>알림 파일을 읽고 새 판이면 받아 검사한다. 통과하면 pending에 둔다.</summary>
    private UpdateStep Check(UpdateState state, DateTimeOffset now)
    {
        state.MarkChecked(now);
        Save(state);

        UpdateManifest? manifest;
        try
        {
            manifest = UpdateManifest.Parse(parts.FetchManifest(), parts.Product);
        }
        catch (UpdateFetchException e)
        {
            return CheckFailed(e.Code);
        }
        if (manifest == null)
        {
            return CheckFailed(UpdateErrors.Manifest);
        }
        lastCheckError = null;

        if (!manifest.IsNewerThan(parts.CurrentVersion))
        {
            // 알림 파일이 내려갔으면 쥐고 있던 판도 놓는다(옛 판으로 내려가지 않는다)
            pending = null;
            return UpdateStep.NoUpdate;
        }
        if (pending != null && pending.Manifest.Version == manifest.Version) return UpdateStep.Busy;
        if (state.IsSkipped(manifest.Version, now) || parts.Refused(manifest.Version)) return UpdateStep.Skipped;

        byte[] zip;
        try
        {
            zip = parts.FetchZip(manifest);
        }
        catch (UpdateFetchException e)
        {
            return Failed(state, manifest.Version, now, e.Code);
        }
        var result = PackageCheck.Verify(zip, manifest, parts.PublicKey, parts.Product);
        if (!result.Ok) return Failed(state, manifest.Version, now, result.Code ?? UpdateErrors.Zip);

        pending = new Pending(manifest, result.Files);
        return UpdateStep.Busy;
    }

    /// <summary>알림 파일을 못 읽음. 5분마다 되풀이되므로 같은 까닭이 잇달으면 처음 한 번만 남긴다(다른 기록이 밀려나지 않게, AC-10809.4).</summary>
    private UpdateStep CheckFailed(string code)
    {
        if (code != lastCheckError) Log(code);
        lastCheckError = code;
        return UpdateStep.Failed;
    }

    /// <summary>받기 · 검사에서 떨어짐(AC-10809.4): 실패 수를 세고(세 번이면 1시간 건너뛰기) 번호만 남긴다.</summary>
    private UpdateStep Failed(UpdateState state, string version, DateTimeOffset now, string code)
    {
        state.RecordFailure(version, now);
        Save(state);
        Log(code);
        return UpdateStep.Failed;
    }

    private UpdateStep TryApply(UpdateState state)
    {
        var candidate = pending!;
        var version = candidate.Manifest.Version;
        if (state.IsSkipped(version, parts.Now()))
        {
            pending = null;
            return UpdateStep.Skipped;
        }

        switch (parts.Apply(candidate.Manifest, candidate.Files))
        {
            case ApplyOutcome.Busy:
                return UpdateStep.Busy;
            case ApplyOutcome.Ready:
                pending = null;
                Finish();
                return UpdateStep.Updated;
            case ApplyOutcome.Lost:
                pending = null;
                SkipDay(state, version);
                Finish();
                return UpdateStep.Lost;
            default:
                pending = null;
                SkipDay(state, version);
                return UpdateStep.RolledBack;
        }
    }

    /// <summary>바꾸기 실패 한 번이면 그 판을 24시간 건너뛴다(AC-10810.3).</summary>
    private void SkipDay(UpdateState state, string version)
    {
        state.SkipFor(version, parts.Now(), UpdateState.SkipSpan);
        Save(state);
    }

    private void Finish()
    {
        finished = true;
        Interlocked.Exchange(ref timer, null)?.Dispose();
        parts.Exit();
    }

    private void Save(UpdateState state)
    {
        if (!parts.SaveState(state)) Log(UpdateRunErrors.State);
    }

    private void Log(string code) => parts.Log?.Invoke(null, code);

    public void Dispose()
    {
        finished = true;
        Interlocked.Exchange(ref timer, null)?.Dispose();
    }

    private sealed class Pending
    {
        public Pending(UpdateManifest manifest, IReadOnlyList<PackageFile> files)
        {
            Manifest = manifest;
            Files = files;
        }

        public UpdateManifest Manifest { get; }

        public IReadOnlyList<PackageFile> Files { get; }
    }
}
