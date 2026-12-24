using System;
using System.IO;
using System.Threading;
using Precheck.Core.Input;
using Precheck.Core.Protocol;
using Precheck.Core.Update;
using Precheck.Helper.Commands;
using Precheck.Windows.Erp;
using Precheck.Windows.Serve;
using Precheck.Windows.Update;

namespace Precheck.Helper.Serve;

/// <summary>
/// 창구 모드의 새 판 고리(helper-direct design.md 7.2·7.3). 차례는 Precheck.Windows/Update(UpdateAgent · UpdateApplier · AfterUpdate)가 정하고(시험함),
/// 여기서는 진짜 부품만 잇는다: 받기는 UpdateHttpTransport, 상태는 data\update-state.json, 서명은 도우미 안 공개 열쇠(UpdateKey), 바꾸기는
/// 이 exe의 폴더(설치 폴더) · 창구(DirectServer) · 일 잠금(WorkLock, 기다리지 않음) · 하나만 잠금 칸(ServeLockSlot) · 창 없는 켜기(UpdateProcess).
/// 새 도우미가 준비되면(또는 되돌린 뒤 창구를 다시 못 맡으면) 이 도우미는 끝난다. 새 판으로 켜진 도우미(--after-update)는 창구가 들은 뒤 준비됨 신호를 켜고
/// 1분 뒤 옛 파일을 지운다.
/// </summary>
internal sealed class UpdateLoop
{
    /// <summary>되돌릴 때 하나만 잠금을 다시 잡아 보는 시간(꺼진 새 도우미가 놓을 틈).</summary>
    private static readonly TimeSpan ReacquireWait = TimeSpan.FromSeconds(10);

    private readonly string exe;
    private readonly ServeArgs options;
    private readonly ServeLockSlot serveLock;
    private readonly DiagnosticLog log;
    private UpdateAgent? agent;

    public UpdateLoop(string exe, ServeArgs options, ServeLockSlot serveLock, DiagnosticLog log)
    {
        this.exe = exe ?? throw new ArgumentNullException(nameof(exe));
        this.options = options ?? throw new ArgumentNullException(nameof(options));
        this.serveLock = serveLock ?? throw new ArgumentNullException(nameof(serveLock));
        this.log = log ?? throw new ArgumentNullException(nameof(log));
    }

    /// <summary>창구 hello 뒤(AC-10808.1). 막지 않는다(뒤 스레드). 창구를 열기 전이면 아무것도 안 한다.</summary>
    public void OnHello() => Volatile.Read(ref agent)?.OnHello();

    /// <summary>창구를 연 뒤 한 번(ServeRunParts.Started). 새 판 고리가 켜지지 못해도 창구는 그대로 돈다(던지지 않고 기록만).</summary>
    public void Start(DirectServer server)
    {
        if (server == null) throw new ArgumentNullException(nameof(server));
        try
        {
            StartAgent(server);
        }
        catch (Exception)
        {
            // 예외 글은 쓰지 않는다
            log.Write(null, UpdateRunErrors.Failed);
        }
    }

    private void StartAgent(DirectServer server)
    {
        var install = Path.GetDirectoryName(exe) ?? throw new InvalidOperationException("설치 폴더를 모른다");
        if (options.AfterUpdate != null) FinishUpdate(server, install);

        var applier = new UpdateApplier(install, new UpdateFiles(), new UpdateApplyParts
        {
            // ERP 창이 열려 있으면 웹 연결이 있는 것처럼 미룬다(1분 뒤 다시). 창 맡은 도우미가 옛 exe로 돌고 있고, 바꾸면 exe가 쓰이는 중이라 실패한다(erp-tab AC-11416.7)
            // 조용한 올리기가 도는 동안도 미룬다(quiet-upload AC-18206.7)
            // 폰을 이어 주는 쪽은 늘 앉아 있어 세지 않고, 비트에 넣는 중 같은 하던 일이 있을 때만 미룬다(phone-always AC-19703.3)
            HasActiveSession = () => server.HasActiveSession || ErpWindowHost.IsOpen() || HelperServices.QuietGate.IsOpen || PhoneHostLoop.IsBusy(),
            TryWorkLock = () => WorkLock.TryAcquire(TimeSpan.Zero),
            PauseHost = PhoneHostLoop.TryPause,
            ResumeHost = PhoneHostLoop.Resume,
            StopListening = server.Stop,
            StartListening = server.Start,
            ReleaseServeLock = serveLock.Release,
            ReacquireServeLock = () => serveLock.Reacquire(ReacquireWait),
            Launch = UpdateProcess.Start,
            Log = log.Write,
        });
        var downloader = new UpdateDownloader(new UpdateHttpTransport());
        var state = new UpdateStateFile(HelperServices.DataDirectory());
        var created = new UpdateAgent(new UpdateAgentParts
        {
            CurrentVersion = HelperVersion.Value,
            Now = () => DateTimeOffset.UtcNow,
            LoadState = state.Load,
            SaveState = state.Save,
            FetchManifest = downloader.Manifest,
            FetchZip = downloader.Zip,
            PublicKey = UpdateKey.PublicKey(),
            Apply = (manifest, files) => applier.Apply(HelperVersion.Value, manifest.Version, files),
            // 새 도우미가 창구를 맡았다: 이 도우미는 끝난다(창구 · 하나만 잠금은 이미 놓았고 일 잠금은 바꾸기가 놓았다)
            Exit = () => Environment.Exit(ServeRun.ExitOk),
            Log = log.Write,
        }, DateTimeOffset.UtcNow);
        Volatile.Write(ref agent, created);
        created.Start();
    }

    /// <summary>새 판으로 켜진 도우미: 창구가 들으면 준비됨 신호(옛 도우미가 끝남), 1분 뒤 *.old · update\ 지우기. 뒤 스레드에서.</summary>
    private void FinishUpdate(DirectServer server, string install)
    {
        var ready = options.Ready;
        new Thread(() =>
        {
            try
            {
                if (ready != null && !AfterUpdate.SignalWhenListening(() => server.IsListening, ready, AfterUpdate.ListenWait))
                {
                    log.Write(null, UpdateRunErrors.Ready);
                }
                Thread.Sleep(AfterUpdate.CleanupDelay);
                if (!AfterUpdate.Cleanup(install, new UpdateFiles())) log.Write(null, UpdateRunErrors.Cleanup);
            }
            catch (Exception)
            {
                // 예외 글은 쓰지 않는다. 남은 옛 파일은 다음 바꾸기가 지운다
                log.Write(null, UpdateRunErrors.Failed);
            }
        })
        {
            IsBackground = true,
            Name = "precheck-after-update",
        }.Start();
    }
}
