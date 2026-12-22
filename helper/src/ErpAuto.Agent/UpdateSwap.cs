using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Threading;
using ErpAuto.Core.Contracts;
using Precheck.Core.Update;

namespace ErpAuto.Agent;

/// <summary>새 판으로 바꾸기가 쓰는 자리들. 진짜는 Program이, 시험은 임시 폴더와 가짜를 넣는다</summary>
public sealed class UpdateParts
{
    /// <summary>설치 폴더의 app(관리자만 고칠 수 있음)</summary>
    public string AppDir { get; set; } = "";
    /// <summary>지금 깔린 판</summary>
    public string Installed { get; set; } = TrayState.ProductVersion;
    /// <summary>서명 공개 열쇠(비트 도우미와 같음)</summary>
    public RSAParameters Key { get; set; } = UpdateKey.PublicKey();
    /// <summary>새 판을 넘긴 트레이가 이 안에 끝났나</summary>
    public Func<TimeSpan, bool> TrayGone { get; set; } = _ => true;
    /// <summary>트레이를 그 사용자의 보통 권한으로 켠다(예약 작업)</summary>
    public Action StartTray { get; set; } = () => { };
    /// <summary>앱 폴더의 트레이를 끄고 끝날 때까지 기다린다</summary>
    public Action KillTray { get; set; } = () => { };
    /// <summary>그 판의 준비 신호가 그때(UTC) 뒤에 쓰였나</summary>
    public Func<string, DateTime, bool> Ready { get; set; } = (_, _) => false;
    /// <summary>푼 파일 하나를 제자리에(앞 파일은 .old로). 시험만 바꾼다</summary>
    public Action<string, string> Put { get; set; } = UpdateSwap.Put;
    public TimeSpan TrayWait { get; set; } = TimeSpan.FromSeconds(30);
    public TimeSpan ReadyWait { get; set; } = TimeSpan.FromSeconds(30);
    /// <summary>트레이 작업은 하나만 돌아, 앞 트레이가 막 끝나는 중이면 켜 달라는 말이 버려진다 → 이만큼 뒤 다시 부른다</summary>
    public TimeSpan StartAgain { get; set; } = TimeSpan.FromSeconds(5);
}

/// <summary>
/// 새 판으로 바꾸기(spec uis-helper REQ-18116, erp-auto AC-17018.3 · .4). 트레이의 말을 믿지 않고 <see cref="Stage"/>가 서명 · 해시 · 어느 프로그램인지 ·
/// exe 안의 판을 다시 본 뒤 앱 폴더 안에 풀어 두고, <see cref="Apply"/>가 트레이가 끝난 뒤 이름 바꾸기로 갈고 새 트레이를 켠다.
/// 준비 신호가 없으면 앞 판으로 되돌린다. 앱 폴더 말고는 쓰거나 지우지 않는다
/// </summary>
public sealed class UpdateSwap
{
    public const string StagingFolder = "update";
    private const string Old = ".old";
    private static readonly TimeSpan Beat = TimeSpan.FromMilliseconds(100);

    private readonly UpdateParts parts;
    private string? version;
    private List<string> names = new();

    public UpdateSwap(UpdateParts parts)
    {
        this.parts = parts ?? throw new ArgumentNullException(nameof(parts));
    }

    /// <summary>확인한 새 판이 풀려 있나(말하기가 끝나면 바꾼다)</summary>
    public bool Staged => version != null;

    private string Staging => Path.Combine(parts.AppDir, StagingFolder);

    // ---- 확인 ----

    /// <summary>받은 새 판을 스스로 확인해 풀어 둔다. 받으면 null, 아니면 까닭 번호(아무것도 바뀌지 않음)</summary>
    public string? Stage(AgentRequest request)
    {
        var code = Check(request, out var files);
        if (code != null) return code;
        try
        {
            code = Unpack(request.Version!, files);
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
        {
            code = AutoErrors.Agent;
        }
        if (code != null)
        {
            RemoveStaging();
            return code;
        }
        // 두 exe는 끝에: 도중에 꺼져도 앞 판의 두 exe가 켜져 되돌린다. 트레이가 바뀌었으면 다 바뀐 것이다
        names = files.Select(f => f.Name).OrderBy(n => string.Equals(n, PeerRule.TrayExe, StringComparison.OrdinalIgnoreCase) ? 2 : UpdateProduct.Uis.MainExes.Contains(n, StringComparer.OrdinalIgnoreCase) ? 1 : 0).ToList();
        version = request.Version;
        return null;
    }

    private string? Check(AgentRequest request, out IReadOnlyList<PackageFile> files)
    {
        files = Array.Empty<PackageFile>();
        byte[] zip;
        try
        {
            zip = Convert.FromBase64String(request.Zip ?? "");
        }
        catch (FormatException)
        {
            return AutoErrors.UpdateBad;
        }
        var manifest = UpdateManifest.Of(request.Version, request.Sha256, request.Sig, UpdateProduct.Uis);
        if (manifest == null) return AutoErrors.UpdateBad;
        var result = PackageCheck.Verify(zip, manifest, parts.Key, UpdateProduct.Uis);
        // 서명까지 맞았는데 속이 우리 것이 아님(비트 도우미 zip 등)
        if (!result.Ok) return result.Code == UpdateErrors.Zip ? AutoErrors.UpdateProduct : AutoErrors.UpdateBad;
        files = result.Files;
        return null;
    }

    /// <summary>풀고, exe 둘의 이름과 판을 본다: 옛 zip을 새 판이라고 보내도 속의 판으로 안다</summary>
    private string? Unpack(string to, IReadOnlyList<PackageFile> files)
    {
        RemoveStaging();
        Directory.CreateDirectory(Staging);
        foreach (var file in files)
        {
            using var into = new FileStream(Path.Combine(Staging, file.Name), FileMode.Create, FileAccess.Write, FileShare.None);
            into.Write(file.Bytes, 0, file.Bytes.Length);
            into.Flush(true); // 이름을 바꾼 뒤 PC가 꺼져도 속이 빈 파일이 남지 않게
        }
        foreach (var exe in UpdateProduct.Uis.MainExes)
        {
            AssemblyName inside;
            try
            {
                inside = AssemblyName.GetAssemblyName(Path.Combine(Staging, exe));
            }
            catch (BadImageFormatException)
            {
                return AutoErrors.UpdateProduct;
            }
            if (inside.Name != Path.GetFileNameWithoutExtension(exe)) return AutoErrors.UpdateProduct;
            if (inside.Version?.ToString(3) != to) return AutoErrors.UpdateBad;
        }
        return SemVer.TryParse(to, out var next) && SemVer.TryParse(parts.Installed, out var now) && next > now ? null : AutoErrors.UpdateOld;
    }

    // ---- 바꾸기 ----

    /// <summary>바꾼다. 새 트레이가 준비되면 참, 되돌렸으면 거짓(어느 쪽이든 트레이는 다시 켜져 있음)</summary>
    public bool Apply()
    {
        var to = version ?? throw new InvalidOperationException("확인한 새 판이 없다");
        version = null;
        // 받았다는 답을 들은 트레이는 스스로 끝난다. 안 끝나면 꺼서 두 판이 함께 돌지 않게 한다
        if (!parts.TrayGone(parts.TrayWait)) parts.KillTray();
        var swapped = new List<(string Target, bool Had)>();
        var ok = false;
        var started = false;
        try
        {
            foreach (var name in names)
            {
                var target = Path.Combine(parts.AppDir, name);
                File.Delete(target + Old);
                swapped.Add((target, File.Exists(target)));
                parts.Put(Path.Combine(Staging, name), target);
            }
            started = true;
            ok = StartNew(to);
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { }
        if (!ok)
        {
            if (started) parts.KillTray();
            // 차례를 거꾸로. 하나를 못 되돌려도 나머지는 되돌린다
            for (var i = swapped.Count - 1; i >= 0; i--) PutBack(parts.AppDir, swapped[i].Target, swapped[i].Had);
        }
        RemoveStaging();
        // 옛 파일은 두었다가 다음에 일꾼이 켜질 때 지운다(CleanUp)
        if (!ok) parts.StartTray();
        return ok;
    }

    /// <summary>파일 하나 바꾸기: 앞 파일이 있으면 한 번에 바꿔(File.Replace) 제자리가 비는 때가 없다. 돌고 있는 exe도 된다</summary>
    public static void Put(string from, string to)
    {
        if (File.Exists(to)) File.Replace(from, to, to + Old, ignoreMetadataErrors: true);
        else File.Move(from, to);
    }

    private bool StartNew(string to)
    {
        var since = DateTime.UtcNow;
        var watch = Stopwatch.StartNew();
        var again = TimeSpan.Zero;
        while (watch.Elapsed < parts.ReadyWait)
        {
            if (watch.Elapsed >= again)
            {
                parts.StartTray();
                again = watch.Elapsed + parts.StartAgain;
            }
            if (parts.Ready(to, since)) return true;
            Thread.Sleep(Beat);
        }
        return parts.Ready(to, since);
    }

    /// <summary>옛 파일을 제자리에(아직 안 바뀐 것은 그대로). 새 파일은 쓰는 중이면 지울 수 없어 푼 자리로 옮겨 둔다(그 자리는 뒤에 통째로 지움)</summary>
    private static void PutBack(string appDir, string target, bool had)
    {
        try
        {
            if (had && !File.Exists(target + Old)) return;
            if (File.Exists(target))
            {
                var aside = Path.Combine(appDir, StagingFolder, Path.GetFileName(target) + ".bad");
                Directory.CreateDirectory(Path.GetDirectoryName(aside)!);
                File.Delete(aside);
                File.Move(target, aside);
            }
            if (had) File.Move(target + Old, target);
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { }
    }

    private void RemoveStaging() => RemoveStaging(parts.AppDir);

    private static void RemoveStaging(string appDir)
    {
        try
        {
            var dir = Path.Combine(appDir, StagingFolder);
            if (Directory.Exists(dir)) Directory.Delete(dir, true);
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { }
    }

    /// <summary>쓰는 중이면 남는다 → 그다음에 일꾼이 켜질 때</summary>
    private static void RemoveOld(string file)
    {
        try { File.Delete(file); }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { }
    }

    /// <summary>
    /// 일꾼이 켜질 때: 앞 바꾸기가 남긴 것을 치운다. 바꾸는 중에 PC가 꺼졌으면(푼 파일과 옛 파일이 함께 남음) 두 판이 섞이지 않게 모두 옛것으로
    /// 되돌리고, 다 바꾼 뒤면 옛 파일만 지운다
    /// </summary>
    public static void CleanUp(string appDir)
    {
        try
        {
            var staging = Path.Combine(appDir, StagingFolder);
            var halfway = Directory.Exists(staging) && Directory.GetFiles(staging).Length > 0;
            foreach (var old in Directory.GetFiles(appDir, "*" + Old))
            {
                var target = old.Substring(0, old.Length - Old.Length);
                if (halfway || !File.Exists(target)) PutBack(appDir, target, had: true);
                else RemoveOld(old);
            }
        }
        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { }
        RemoveStaging(appDir);
    }
}
