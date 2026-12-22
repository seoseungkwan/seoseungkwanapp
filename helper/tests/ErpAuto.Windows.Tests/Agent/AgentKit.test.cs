using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using System.Threading;
using ErpAuto.Agent;
using ErpAuto.Fstat;
using ErpAuto.Uis;

namespace ErpAuto.Windows.Tests.Agent;

// spec erp-auto TASK-5 시험 도움: 가짜 운전기 · 가짜 읽기 · 내 권한 임시 받는 폴더
internal static class AgentKit
{
    public const string Day = "2026-12-18";
    public const string Today = "2026-12-19";

    /// <summary>가짜 환자 글(어떤 관 답에도 나오면 안 됨, AC-17003.3)</summary>
    public static readonly string[] FakeTexts = { "김가짜환자", "010-9876-5432", "A-12345", "800101-1234567", "가짜시 가짜로 1" };

    public static readonly string Me = WindowsIdentity.GetCurrent().User!.Value;

    /// <summary>내가 새로 만드는 폴더의 주인. 보통은 나지만, 관리자 권한으로 돌면(GitHub 윈도우) 윈도우가 Administrators로 적는다</summary>
    private static readonly string Maker = WindowsIdentity.GetCurrent().Owner!.Value;

    public static ErpUisRead Income() => new IncomeRead(Day, 100000, 80000, 60000, 40000, 20000, 3, 7, 10, 30000, 10000, new string[0]);
    public static ErpUisRead Rx() => new RxRead(Day, new[] { new RxLine("MM001", "물리치료", 2, 5000), new RxLine("AA222", "주사", 1.5, 3000) }, 8000, new string[0]);
    public static ErpUisRead Visits(int people = 10, int fresh = 2) => new VisitsRead(Day, people, fresh, new string[0]);
    public static ErpUisRead VisitPatients(int rows, int fresh = 2) => new VisitPatientsRead(Day, rows, fresh, new AgeBand[0], 0, new string[0]);
    public static ErpUisRead Rsv(int total = 5, int visited = 4) => new RsvRead(Day, total, visited, new string[0]);
    public static ErpUisRead RsvPatients(int rows, int visited = 4) => new RsvPatientsRead(Day, rows, visited, rows, new string[0]);

    /// <summary>가짜 엑셀 한 장: 가짜 환자 글 + 읽은 것 JSON. 가짜 읽기만 뒤쪽을 본다</summary>
    public static byte[] FakeFile(ErpUisRead read) =>
        Encoding.UTF8.GetBytes(string.Join(" ", FakeTexts) + "\n" + read.ToJson().ToJsonString());

    /// <summary>가짜 읽기(같은 프로세스 바꿔 넣기): 가짜 엑셀 뒤쪽 JSON → 읽은 것. 진짜는 UisErpRead.ReadFor</summary>
    public static ErpUisFile FakeReader(byte[] bytes, string day)
    {
        var text = Encoding.UTF8.GetString(bytes);
        var json = text.Substring(text.IndexOf('\n') + 1);
        using var doc = JsonDocument.Parse(json);
        var read = ErpUisRead.FromJson(doc.RootElement);
        return read.Date == day ? ErpUisFile.OfRead(read) : ErpUisFile.Refused("E-AUTO-UIS-WRONG-DAY", read.Kind, null);
    }

    /// <summary>자료 불러오기로 받은 엑셀 흉내(진짜 읽기로 읽힘): [조회일]과 가짜 환자 줄 하나</summary>
    public static byte[] SheetFile(string from, string to, string header = "차트번호|수진자명|주민등록번호|신규환자") =>
        FakeTable.Book(new[] { $"[조회일] {from} ~ {to}" }, header, new[] { string.Join("|", "1", FakeTexts[0], FakeTexts[3], "신규") });

    public static string NewTemp()
    {
        var path = Path.Combine(Path.GetTempPath(), "erpauto-agent-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(path);
        return path;
    }

    /// <summary>내 권한 임시 받는 폴더 줄(바탕 = 임시 폴더, 주인 = 새 폴더에 적히는 주인)</summary>
    public static RunFolders Folders(string baseDir) => new RunFolders(baseDir, new[] { "Seoseungkwan", "ErpAuto", "out" }, new[] { Maker });

    public static void Junction(string link, string target)
    {
        var p = Process.Start(new ProcessStartInfo("cmd.exe", "/c mklink /J \"" + link + "\" \"" + target + "\"")
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        })!;
        p.WaitForExit(10000);
        if (!Directory.Exists(link)) throw new InvalidOperationException("junction");
    }

    public static void Wipe(string path)
    {
        try { if (Directory.Exists(path)) Directory.Delete(path, true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }

    public static string Root()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null && !Directory.Exists(Path.Combine(dir.FullName, "helper", "src", "ErpAuto.Agent"))) dir = dir.Parent;
        return dir?.FullName ?? throw new DirectoryNotFoundException("repo");
    }

    public static string AgentSource() =>
        string.Join("\n", Directory.GetFiles(Path.Combine(Root(), "helper", "src", "ErpAuto.Agent"), "*.cs", SearchOption.AllDirectories)
            .Where(f => f.IndexOf(Path.DirectorySeparatorChar + "obj" + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) < 0
                && f.IndexOf(Path.DirectorySeparatorChar + "bin" + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) < 0)
            .Select(File.ReadAllText));
}

/// <summary>가짜 운전기: 보고서마다 내놓을 읽은 것 줄(첫 것 = Export, 다음 것 = PickRow 0, 1, …)</summary>
internal sealed class FakeDriver : IFstatDriver
{
    private readonly Dictionary<int, Queue<ErpUisRead?>> _plan = new();
    private long _lastInput;

    public List<(int Report, int Row)> Picks { get; } = new();
    public List<(int Report, string Date)> Exports { get; } = new();
    public ConcurrentBag<string> Written { get; } = new();
    public Dictionary<int, string> Fail { get; } = new();
    /// <summary>보고서 → 운전기가 선 단계 이름</summary>
    public Dictionary<int, string> Step { get; } = new();
    /// <summary>보고서 → 실패하기 전에 회차 폴더에 남기는 파일(운전기가 못 지움)을 잡는 나눔. null이면 아무도 안 잡음</summary>
    public Dictionary<int, FileShare?> LeaveBehind { get; } = new();
    /// <summary>날마다 실패(보고서와 상관없이). 값 = 번호</summary>
    public Dictionary<string, string> FailOn { get; } = new();
    /// <summary>저장한 파일을 이 나눔으로 잡고 있는다(한셀 흉내). null이면 안 잡음</summary>
    public FileShare? Hold { get; set; }
    public ConcurrentBag<FileStream> Held { get; } = new();
    /// <summary>파일 뒤에 붙일 글 대신 이 바이트(덜 쓰인 HTML 흉내)</summary>
    public byte[]? Bytes { get; set; }
    /// <summary>이 보고서에서 멈추기를 기다린다(관 끊김 시험)</summary>
    public int BlockOn { get; set; }
    public ManualResetEventSlim Blocking { get; } = new(false);
    public bool SawCancel { get; private set; }
    public Exception? Throw { get; set; }

    public FakeDriver()
    {
        Plan(1, AgentKit.Income());
        Plan(2, AgentKit.Rx());
        Plan(3, AgentKit.Visits());
        Plan(4, AgentKit.VisitPatients(10));
        Plan(5, AgentKit.Rsv());
        Plan(6, AgentKit.RsvPatients(5));
    }

    public FakeDriver Plan(int report, params ErpUisRead?[] reads)
    {
        _plan[report] = new Queue<ErpUisRead?>(reads);
        return this;
    }

    public FstatCheck Check() => new FstatCheck("running", "6.0.0.9", true);

    public string Export(int report, string date, string folder, CancellationToken cancel)
    {
        lock (Exports) Exports.Add((report, date));
        if (Throw != null) throw Throw;
        if (report == BlockOn)
        {
            Blocking.Set();
            cancel.WaitHandle.WaitOne(20000);
        }
        if (cancel.IsCancellationRequested) { SawCancel = true; throw new FstatException(FstatCodes.Cancelled); }
        if (FailOn.TryGetValue(date, out var dayCode)) throw new FstatException(dayCode);
        if (Fail.TryGetValue(report, out var code))
        {
            if (LeaveBehind.TryGetValue(report, out var share))
            {
                var file = Path.Combine(folder, Guid.NewGuid().ToString("N") + ".xls");
                File.WriteAllBytes(file, AgentKit.FakeFile(AgentKit.Income()));
                if (share != null) Held.Add(new FileStream(file, FileMode.Open, FileAccess.ReadWrite, share.Value));
                Written.Add(file);
            }
            var stopped = new FstatException(code);
            if (Step.TryGetValue(report, out var step)) typeof(FstatException).GetProperty(nameof(FstatException.Step))!.SetValue(stopped, step);
            throw stopped;
        }
        return Next(report, folder);
    }

    public List<(string From, string To, TimeSpan Limit, TimeSpan Settle)> Spans { get; } = new();
    /// <summary>기간 검색(codes-year)에서 낼 실패: (시작, 끝) → 번호. null이면 됨</summary>
    public Func<string, string, string?> SpanFail { get; set; } = (_, _) => null;
    /// <summary>실패할 때 운전기가 선 단계 이름</summary>
    public string? SpanStep { get; set; }
    /// <summary>실패하기 전에 회차 폴더에 남기는 파일</summary>
    public bool SpanLeaves { get; set; }
    /// <summary>기간마다 표의 코드 줄</summary>
    public Func<string, string, RxLine[]> SpanRows { get; set; } = (_, _) => new[] { new RxLine("MM001", "물리치료", 2, 5000) };

    public string ExportSpan(string from, string to, string folder, TimeSpan limit, TimeSpan settle, CancellationToken cancel)
    {
        lock (Spans) Spans.Add((from, to, limit, settle));
        if (cancel.IsCancellationRequested) throw new FstatException(FstatCodes.Cancelled);
        if (SpanFail(from, to) is string code)
        {
            if (SpanLeaves) File.WriteAllBytes(Path.Combine(folder, Guid.NewGuid().ToString("N") + ".xls"), AgentKit.FakeFile(AgentKit.Rx()));
            var stopped = new FstatException(code);
            if (SpanStep != null) typeof(FstatException).GetProperty(nameof(FstatException.Step))!.SetValue(stopped, SpanStep);
            throw stopped;
        }
        var path = Path.Combine(folder, Guid.NewGuid().ToString("N") + ".xls");
        File.WriteAllBytes(path, AgentKit.FakeFile(new RxRead(to, SpanRows(from, to), null, new string[0])));
        Written.Add(path);
        return path;
    }

    public string? PickRow(int report, int row, string folder, CancellationToken cancel)
    {
        lock (Picks) Picks.Add((report, row));
        if (!_plan.TryGetValue(report, out var q) || q.Count == 0) return null;
        _lastInput = 1_700_000_000_000 + row;
        InputSent?.Invoke(_lastInput);
        return Next(report, folder);
    }

    /// <summary>검색 없이 다시 받은 위쪽 표(보고서 번호)</summary>
    public List<int> Agains { get; } = new();
    /// <summary>다시 받을 때 바뀌어 있을 위쪽 표. 없으면 앞에 받은 것 그대로</summary>
    public Dictionary<int, ErpUisRead> Changed { get; } = new();
    private readonly Dictionary<int, ErpUisRead> _last = new();
    /// <summary>다시 받기에서 낼 번호</summary>
    public string? AgainFail { get; set; }

    public string Again(int report, string folder, CancellationToken cancel)
    {
        lock (Agains) Agains.Add(report);
        if (AgainFail is string code) throw new FstatException(code);
        Plan(report, Changed.TryGetValue(report, out var now) ? now : _last[report]);
        return Next(report, folder);
    }

    private string Next(int report, string folder)
    {
        var read = _plan[report].Dequeue() ?? throw new FstatException(FstatCodes.Save);
        _last[report] = read;
        var path = Path.Combine(folder, Guid.NewGuid().ToString("N") + ".xls");
        File.WriteAllBytes(path, Bytes ?? AgentKit.FakeFile(read));
        if (Hold != null) Held.Add(new FileStream(path, FileMode.Open, Hold == FileShare.Read ? FileAccess.Read : FileAccess.ReadWrite, Hold.Value));
        Written.Add(path);
        return path;
    }

    // 규칙이 있는 회차(REQ-17024)는 FakeTable이 흉내 낸다
    public int RxVisible(CancellationToken cancel) => throw new NotSupportedException();
    public bool RxClick(int slot, CancellationToken cancel) => throw new NotSupportedException();
    public bool RxScroll(RxMove move, CancellationToken cancel) => throw new NotSupportedException();
    public string RxExport(bool patients, string folder, CancellationToken cancel) => throw new NotSupportedException();

    // ---- 자료 불러오기(spec uis-helper TASK-2) ----

    /// <summary>받은 부탁 그대로: "보고서 표 시작~끝"</summary>
    public List<string> Sheets { get; } = new();
    public List<TimeSpan> SheetLimits { get; } = new();
    /// <summary>표마다 엑셀 바이트</summary>
    public Func<string, bool, string, string, byte[]> SheetBook { get; set; } = (_, _, from, to) => AgentKit.SheetFile(from, to);
    /// <summary>표 하나 받기에서 낼 번호 · 단계. 던지기 전에 환자 글이 든 파일을 남긴다</summary>
    public string? SheetFail { get; set; }
    public string? SheetStep { get; set; }
    /// <summary>표 하나 받기에서 멈추기를 기다린다</summary>
    public bool SheetBlocks { get; set; }
    /// <summary>검색이 도는 사이(시험이 사람 입력을 넣는 자리)</summary>
    public Action? Searching { get; set; }
    /// <summary>저장까지 누른 표 수</summary>
    public int Pressed { get; private set; }
    public Func<bool>? Interrupted { get; set; }

    /// <summary>진짜 운전기처럼 누르기 바로 앞에 사람이 쓰는지 본다</summary>
    private void Look()
    {
        if (Interrupted?.Invoke() == true) throw new FstatException(FstatCodes.Cancelled);
    }

    public string Sheet(string report, bool lower, string from, string to, string folder, TimeSpan limit, CancellationToken cancel)
    {
        Look();
        lock (Sheets) Sheets.Add($"{report} {(lower ? "lower" : "upper")} {from}~{to}");
        SheetLimits.Add(limit);
        var path = Path.Combine(folder, Guid.NewGuid().ToString("N") + ".xls");
        if (Throw != null || SheetFail != null || SheetBlocks) File.WriteAllText(path, string.Join(" ", AgentKit.FakeTexts));
        if (Throw != null) throw Throw;
        if (SheetBlocks)
        {
            Blocking.Set();
            cancel.WaitHandle.WaitOne(20000);
        }
        if (cancel.IsCancellationRequested) { SawCancel = true; throw new FstatException(FstatCodes.Cancelled); }
        if (SheetFail != null)
        {
            var stopped = new FstatException(SheetFail);
            typeof(FstatException).GetProperty(nameof(FstatException.Step))!.SetValue(stopped, SheetStep);
            throw stopped;
        }
        Searching?.Invoke();
        Look();
        Pressed++;
        return Save(path, SheetBook(report, lower, from, to));
    }

    /// <summary>위 표 줄을 누른 부탁: "보고서 줄 시작~끝"</summary>
    public List<string> SheetRows { get; } = new();
    /// <summary>누른 줄의 아래 표. null = 누를 조건이 안 맞음</summary>
    public Func<int, byte[]?> RowBook { get; set; } = _ => null;

    public string? SheetRow(string report, int row, string from, string to, string folder, CancellationToken cancel)
    {
        lock (SheetRows) SheetRows.Add($"{report} {row} {from}~{to}");
        if (RowBook(row) is not byte[] book) return null;
        _lastInput = 1_700_000_000_000 + row;
        InputSent?.Invoke(_lastInput);
        return Save(Path.Combine(folder, Guid.NewGuid().ToString("N") + ".xls"), book);
    }

    public string SheetSlip(bool patients, string folder, CancellationToken cancel) => throw new NotSupportedException();

    private string Save(string path, byte[] bytes)
    {
        File.WriteAllBytes(path, bytes);
        if (Hold != null) Held.Add(new FileStream(path, FileMode.Open, Hold == FileShare.Read ? FileAccess.Read : FileAccess.ReadWrite, Hold.Value));
        Written.Add(path);
        return path;
    }

    public long LastInputAt => Interlocked.Read(ref _lastInput);

    /// <summary>우리가 넣은 입력</summary>
    public void Sent(long at)
    {
        _lastInput = at;
        InputSent?.Invoke(at);
    }

    public event Action<long>? InputSent;
}
