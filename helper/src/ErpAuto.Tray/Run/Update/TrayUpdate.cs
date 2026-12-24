using System;
using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using ErpAuto.Core.Contracts;
using Precheck.Core.Update;
using Precheck.Windows.Update;

namespace ErpAuto.Tray.Run.Update;

/// <summary>새 판 받기가 부리는 것들(시험은 가짜를 넣는다)</summary>
public sealed class TrayUpdateParts
{
    public string Current { get; set; } = TrayState.ProductVersion;
    /// <summary>`%LOCALAPPDATA%\Seoseungkwan\ErpAuto`: 새 판 상태 · 준비 신호 · 해 본 판</summary>
    public string DataDir { get; set; } = "";
    /// <summary>설치 폴더의 app. 읽기만 한다(일꾼이 새 판을 풀어 둔 자리가 남았나)</summary>
    public string AppDir { get; set; } = AppDomain.CurrentDomain.BaseDirectory;
    /// <summary>없으면 진짜 HTTPS(허용 host 넷만)</summary>
    public IUpdateTransport? Transport { get; set; }
    public RSAParameters Key { get; set; } = UpdateKey.PublicKey();
    public Func<DateTimeOffset> Now { get; set; } = () => DateTimeOffset.UtcNow;
    public RunQueue Queue { get; set; } = null!;
    /// <summary>웹앱 · 설정 창이 쓰는 중이 아닌가(AC-18116.6)</summary>
    public Func<bool> Free { get; set; } = () => true;
    /// <summary>로그인해 둔 ERP 창이 열려 있나(새 판으로 바꾸면 닫힌다)</summary>
    public Func<bool> ErpOpen { get; set; } = () => false;
    /// <summary>일꾼에게 넘기기(판 · 해시 · 서명 · zip). 받았으면 null, 아니면 까닭 번호</summary>
    public Func<string, string, string, byte[], string?> Hand { get; set; } = (_, _, _, _) => AutoErrors.Agent;
    /// <summary>폰을 이어 주는 브라우저를 곱게 닫는다(spec phone-erp-uis AC-20002.6). 하던 일이 있거나 안 닫히면 거짓</summary>
    public Func<bool> Pause { get; set; } = () => true;
    /// <summary>못 넘겼다: 닫은 브라우저를 다시 켠다</summary>
    public Action Resume { get; set; } = () => { };
    /// <summary>이 트레이를 끝낸다(일꾼이 기다렸다 바꾸고 다시 켠다)</summary>
    public Action Exit { get; set; } = () => { };
    /// <summary>회차 스레드가 집기를 기다리는 때. 넘으면 다음에</summary>
    public TimeSpan StartWait { get; set; } = TimeSpan.FromSeconds(5);
}

/// <summary>
/// 저절로 새 판(spec uis-helper REQ-18116): 알아보기 차례(켜진 지 2분 · 5분마다 · 창구 hello, 서명 · 해시 확인, 세 번 떨어지면 1시간 건너뛰기)는
/// 비트 도우미의 <see cref="UpdateAgent"/> 그대로고 이름표만 <see cref="UpdateProduct.Uis"/>다. 바꾸기는 관리자 폴더라 트레이가 못 하고
/// 높은 권한 일꾼에게 넘긴 뒤 끝난다. 사이트에 알림 파일이 없으면(404, 첫 릴리스 전) 조용히 다음 때를 기다린다
/// </summary>
public sealed class TrayUpdate : IDisposable
{
    /// <summary>웹앱이 붙어만 있고 이만큼 상태 읽기 말고 명령이 없으면 바꿔도 된다(AC-18116.6)</summary>
    public static readonly TimeSpan QuietWeb = TimeSpan.FromMinutes(5);
    /// <summary>일꾼이 새 판을 풀어 두는 자리(ErpAuto.Agent UpdateSwap.StagingFolder와 같음)</summary>
    public const string StagingFolder = "update";
    internal const string TriedFile = "update-tried.txt";
    /// <summary>ERP 창이 열려 있던 채로 넘긴 때. 새로 켜진 트레이가 한 번 읽고 지운다</summary>
    private const string ErpFile = "update-erp.txt";
    /// <summary>이보다 오래된 것은 그 넘기기의 것이 아니다</summary>
    private static readonly TimeSpan ErpMarkLife = TimeSpan.FromMinutes(10);
    /// <summary>일꾼이 이만큼 안 켜지면 하루 쉰다(끝없이 되풀이하지 않게). 시계는 1분마다 깨므로 해 보는 사이를 띄운다</summary>
    private const int AgentTries = 3;
    private static readonly TimeSpan AgentWait = TimeSpan.FromMinutes(10);
    /// <summary>해 본 판 파일의 꼬리: 아직 일꾼의 답을 듣기 앞이다</summary>
    private const string Handing = "?";

    private readonly TrayUpdateParts parts;
    private readonly UpdateAgent agent;
    /// <summary>넘겼는데 이 판이 다시 켜졌음 = 되돌아온 판. 다시 받지 않는다(AC-18116.4)</summary>
    private readonly string? tried;
    /// <summary>확인을 지난 zip(일꾼이 스스로 다시 보게 통째로 넘김)</summary>
    private byte[]? zip;
    private volatile bool applying;
    /// <summary>넘기려 했는데 일꾼이 안 켜진 수와 마지막 때</summary>
    private int silent;
    private DateTimeOffset silentAt;

    public TrayUpdate(TrayUpdateParts parts)
    {
        this.parts = parts ?? throw new ArgumentNullException(nameof(parts));
        tried = ReadTried();
        var download = new UpdateDownloader(parts.Transport ?? new UpdateHttpTransport("UisHelper/" + parts.Current), UpdateProduct.Uis);
        var state = new UpdateStateFile(parts.DataDir);
        agent = new UpdateAgent(new UpdateAgentParts
        {
            CurrentVersion = parts.Current,
            Product = UpdateProduct.Uis,
            Refused = version => version == tried,
            Now = parts.Now,
            LoadState = state.Load,
            SaveState = state.Save,
            FetchManifest = download.Manifest,
            FetchZip = manifest => zip = download.Zip(manifest),
            PublicKey = parts.Key,
            Apply = (manifest, _) => Apply(manifest),
            Exit = parts.Exit,
        }, parts.Now());
    }

    /// <summary>새 판으로 바꾸는 중(uis.state의 update.applying)</summary>
    public bool Applying => applying;

    public void Start() => agent.Start();

    /// <summary>웹앱이 붙음: 마지막 확인이 1분 넘었으면 뒤에서 본다</summary>
    public void OnHello() => agent.OnHello();

    public UpdateStep RunOnce() => agent.RunOnce(UpdateCheckReason.Timer);

    public void Dispose() => agent.Dispose();

    // ---- 넘기기 ----

    private ApplyOutcome Apply(UpdateManifest manifest)
    {
        var bytes = zip;
        if (bytes == null) return ApplyOutcome.RolledBack;
        if (!parts.Free() || (silent > 0 && (parts.Now() - silentAt).Duration() < AgentWait)) return ApplyOutcome.Busy;
        string? code = AutoErrors.Agent;
        applying = true;
        var done = new ManualResetEventSlim(false);
        // 회차 스레드에서 한다: 도는 회차 · 불러오기가 있으면 시작하지 않고, 넘기는 동안 다른 회차도 시작하지 않는다(AC-18116.3)
        var began = parts.Queue.TryStart(engine =>
        {
            try
            {
                // 이 트레이가 끝나면 ERP 창도 닫힌다: 로그인이 풀려 오늘 저절로 회차를 놓치지 않게, 닫아도 될 때만(AC-18116.3)
                if (parts.ErpOpen() && !engine.MayCloseErp())
                {
                    code = AutoErrors.Busy;
                    return;
                }
                engine.RunUpdate(() =>
                {
                    // 새 도우미가 같은 자리로 켜므로 폰을 이어 주는 브라우저가 먼저 끝나 있어야 한다
                    if (!parts.Pause())
                    {
                        code = AutoErrors.Busy;
                        return;
                    }
                    try
                    {
                        code = Hand(manifest, bytes);
                        if (code == null) parts.Queue.Close();
                    }
                    finally
                    {
                        if (code != null) parts.Resume();
                    }
                });
            }
            finally { done.Set(); }
        }, parts.StartWait);
        if (began) done.Wait();
        if (began && code == null) return ApplyOutcome.Ready;
        applying = false;
        // 일하는 중이면 1분, 일꾼이 안 켜졌으면 10분 뒤 다시. 받아 보고 거절했거나 일꾼이 내리 안 켜지면 하루 건너뛴다
        if (!began || code == AutoErrors.Busy) return ApplyOutcome.Busy;
        silentAt = parts.Now();
        if (code == AutoErrors.Agent && ++silent < AgentTries) return ApplyOutcome.Busy;
        silent = 0;
        zip = null;
        return ApplyOutcome.RolledBack;
    }

    private string? Hand(UpdateManifest manifest, byte[] bytes)
    {
        try
        {
            // 넘기기 앞에 적어 본다. 일꾼이 받은 뒤에는 꼬리를 뗀다: 이 판이 다시 켜졌는데 그 글이 남아 있으면 되돌아온 것이다
            File.Delete(ReadyFile.PathIn(parts.DataDir, manifest.Version));
            Directory.CreateDirectory(parts.DataDir);
            WriteTried(manifest.Version + Handing);
            if (parts.ErpOpen()) File.WriteAllText(ErpPath(parts.DataDir), parts.Now().ToString("o", CultureInfo.InvariantCulture));
            else Forget(ErpPath(parts.DataDir));
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
        {
            // 적지 못하면 되돌아왔을 때 끝없이 다시 받게 되므로 넘기지 않는다
            return AutoErrors.Agent;
        }
        var code = parts.Hand(manifest.Version, manifest.Sha256, manifest.Signature, bytes);
        if (code != null)
        {
            Forget(TriedPath);
            Forget(ErpPath(parts.DataDir));
            return code;
        }
        try { WriteTried(manifest.Version); }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { }
        return null;
    }

    // ---- 자료 폴더의 작은 파일들 ----

    private string TriedPath => Path.Combine(parts.DataDir, TriedFile);

    private void WriteTried(string text) => File.WriteAllText(TriedPath, text, new UTF8Encoding(false));

    /// <summary>넘겨서 바꿔 봤는데 앞 판이 다시 켜진 판. 없으면 null</summary>
    private string? ReadTried()
    {
        try
        {
            var info = new FileInfo(TriedPath);
            if (!info.Exists) return null;
            var text = info.Length <= 32 ? File.ReadAllText(TriedPath) : "";
            if (SemVer.TryParse(text, out var version) && SemVer.TryParse(parts.Current, out var now))
            {
                // 그 판(이나 더 새 판)으로 켜졌다: 준비 신호를 쓰기 앞에 죽으면 앞 판으로 돌아가므로, 지우기는 SayReady가 한다
                if (version <= now) return null;
                // 가는 도중에 PC가 꺼져 푼 파일이 그대로면 새 판이 켜져 보지도 못한 것이다
                if (!HalfSwap.Mixed(parts.AppDir)) return text;
            }
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
        {
            return null;
        }
        // 바꿔 보지 못했다(답을 듣기 앞이면 판으로 읽히지 않는다) → 다시 받아도 된다
        Forget(TriedPath);
        return null;
    }

    /// <summary>켜진 트레이가 창구까지 연 뒤 부른다(AC-18116.4): 일꾼이 기다리는 이 판의 준비 신호. 다른 판의 것과, 이 판까지의 '해 본 판'은 지운다</summary>
    public static void SayReady(string dataDir, string version)
    {
        try
        {
            Directory.CreateDirectory(dataDir);
            var mine = ReadyFile.PathIn(dataDir, version);
            foreach (var file in Directory.GetFiles(dataDir, ReadyFile.Pattern))
            {
                if (!string.Equals(file, mine, StringComparison.OrdinalIgnoreCase)) Forget(file);
            }
            File.WriteAllText(mine, "");
            var tried = Path.Combine(dataDir, TriedFile);
            if (File.Exists(tried) && SemVer.TryParse(File.ReadAllText(tried), out var last) && SemVer.TryParse(version, out var now) && last <= now) Forget(tried);
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { }
    }

    private static string ErpPath(string dataDir) => Path.Combine(dataDir, ErpFile);

    /// <summary>방금 새 판으로 바뀌었고(또는 되돌아왔고) 그때 ERP 창이 열려 있었나. 한 번만 참이다</summary>
    public static bool TakeErpMark(string dataDir, DateTimeOffset now)
    {
        var file = ErpPath(dataDir);
        try
        {
            return File.Exists(file) && DateTimeOffset.TryParse(File.ReadAllText(file), CultureInfo.InvariantCulture, DateTimeStyles.None, out var at)
                && (now - at).Duration() <= ErpMarkLife;
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
        {
            return false;
        }
        finally
        {
            Forget(file);
        }
    }

    private static void Forget(string file)
    {
        try { File.Delete(file); }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { }
    }
}
