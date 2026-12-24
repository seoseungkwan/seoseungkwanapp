using System;
using System.Collections.Generic;
using System.Linq;
using ErpAuto.Core.Contracts;
using ErpAuto.Tray.Run;
using ErpAuto.Uis;
using Precheck.Core.Erp;

namespace ErpAuto.Windows.Tests.TrayRun;

// 트레이 돌리기 시험용 가짜(spec erp-auto TASK-7): 관 · 시계 · 쉬기 · 깨움 · ERP 창 · 파일. 실제 네트워크 · 관 · 브라우저는 쓰지 않는다

internal sealed class FakeClock : IRunClock
{
    public DateTimeOffset Now { get; set; }
}

internal sealed class FakeIdle : IIdleProbe
{
    public DateTimeOffset LastInput { get; set; }
    public bool Locked { get; set; }
}

internal sealed class FakeAwake : IAwake
{
    public int Holds;
    public int Releases;
    public bool Held => Holds > Releases;
    public void Hold() => Holds++;
    public void Release() => Releases++;
}

internal sealed class FakeAgent : IAgentLink
{
    public readonly List<(AgentCommand cmd, string? date)> Calls = new();
    public Func<AgentCommand, string?, AgentReply> Answer = (_, _) => new AgentReply { Ok = false, Code = AutoErrors.Agent };
    public FakeAwake? Awake;
    public bool HeldDuringExport;

    /// <summary>export 중 보낼 progress(처음 값: 보고서 1 끝 하나)</summary>
    public List<AgentReply> Steps = new() { Step(1) };
    /// <summary>progress i를 보내기 바로 전(시험이 사람 입력 · [멈추기]를 넣는 자리)</summary>
    public Action<int>? Before;
    public int Cancels;
    /// <summary>멈추라고 했을 때 끝내는 번호</summary>
    public string CancelCode = AutoErrors.Cancelled;
    /// <summary>보낸 progress 수(마지막 export)</summary>
    public int Sent;

    public static AgentReply Step(int done, long inputAt = 0) => new() { IsProgress = true, Done = done, Total = 6, Report = done, InputAt = inputAt };

    public void Cancel() => Cancels++;

    /// <summary>마지막 export에 실린 규칙(REQ-17024)</summary>
    public IReadOnlyList<ExportRule> Rules = Array.Empty<ExportRule>();
    /// <summary>마지막 export에 실린 셀 줄(REQ-17025)</summary>
    public IReadOnlyList<ExportGroup> Treats = Array.Empty<ExportGroup>();

    /// <summary>멈추기가 늦게 닿아 다 받았다고 답하는 일꾼</summary>
    public bool LateOk;

    public AgentReply Call(AgentCommand command, string? date, Action<AgentReply>? progress, IReadOnlyList<ExportRule>? rules = null, IReadOnlyList<ExportGroup>? treats = null)
    {
        Calls.Add((command, date));
        if (command == AgentCommand.Export) Rules = rules ?? Array.Empty<ExportRule>();
        if (command == AgentCommand.Export) Treats = treats ?? Array.Empty<ExportGroup>();
        if (command == AgentCommand.Export && Awake != null) HeldDuringExport = Awake.Held;
        var cancelsBefore = Cancels;
        Sent = 0;
        for (var i = 0; i < Steps.Count; i++)
        {
            Before?.Invoke(i);
            if (!LateOk && Cancels > cancelsBefore) return new AgentReply { Ok = false, Code = CancelCode };
            progress?.Invoke(Steps[i]);
            Sent++;
            // 일꾼은 cancel을 받으면 보고서 하나 끝에서 E-AUTO-CANCELLED로 끝낸다
            if (!LateOk && Cancels > cancelsBefore) return new AgentReply { Ok = false, Code = CancelCode };
        }
        return Answer(command, date);
    }

    public int Exports => Calls.Count(c => c.cmd == AgentCommand.Export);
}

internal sealed class FakeErp : IErpPort
{
    public readonly List<(string job, FillOptions options)> Opens = new();
    public readonly List<string> Order = new();
    public readonly Queue<ErpReport?> Reports = new();
    public TimeSpan? LastWait;
    public int Drops;
    public bool? Tab;
    public string? OpenError = null;

    public string? Open(string jobJson, FillOptions options)
    {
        Opens.Add((jobJson, options));
        Order.Add("open");
        return OpenError;
    }

    public void Minimize() => Order.Add("minimize");

    public ErpReport? WaitReport(TimeSpan timeout)
    {
        LastWait = timeout;
        Order.Add("wait");
        if (Waiting != null) return Waiting();
        return Reports.Count > 0 ? Reports.Dequeue() : null;
    }

    // ---- 폰으로 채우기(spec phone-erp-uis) ----

    public event Action<FillStep>? Stepped;
    public event Action? Lost;
    public int Halts;
    public int Fronts;

    /// <summary>보고를 기다릴 때마다(걸음 · 끊김을 넣는 자리). null = 아직 보고가 없음</summary>
    public Func<ErpReport?>? Waiting;

    public void Say(int i, int of, string day, string step) => Stepped?.Invoke(FillStep.Parse($"step:{i}:{of}:{day}:{step}") ?? throw new InvalidOperationException("걸음 모양"));

    public void Cut() => Lost?.Invoke();

    /// <summary>멈추기가 ERP 화면에 닿기 앞</summary>
    public Action? Halting;

    public void Halt()
    {
        Halting?.Invoke();
        System.Threading.Interlocked.Increment(ref Halts);
    }

    public void ToFront() => Fronts++;

    public void Drop()
    {
        Drops++;
        Order.Add("drop");
    }

    public bool? OnErp()
    {
        Order.Add("on");
        return Tab;
    }

    /// <summary>열지 않고 볼 때의 답</summary>
    public Func<bool?> Look = () => null;
    public bool? Signed() => Look();
}

internal sealed class FakeStore : IRunStore
{
    public ErpAutoSettings Settings = ErpAutoSettings.Defaults();
    public ErpAutoState State = new() { Installed = "2026-12-01" };
    public readonly List<LogLine> Lines = new();
    public readonly Dictionary<string, string> Texts = new();

    public ErpAutoSettings ReadSettings() => Settings;
    public void WriteSettings(ErpAutoSettings s) => Settings = s;
    public ErpAutoState ReadState(string today) => State;
    public void WriteState(ErpAutoState st, string today) => State = st;
    public void Append(LogLine line) => Lines.Add(line);
    public IReadOnlyList<LogLine> Log => Lines;
    public string? ReadText(string name) => Texts.TryGetValue(name, out var t) ? t : null;
    /// <summary>이 이름의 파일은 쓰지 못한다(디스크 꽉 참 흉내)</summary>
    public string? CannotWrite { get; set; }
    public void WriteText(string name, string text)
    {
        if (name == CannotWrite) throw new System.IO.IOException("full");
        Texts[name] = text;
    }
}

internal static class Reads
{
    private static readonly IReadOnlyList<string> None = Array.Empty<string>();

    public static string Income(string day, long total = 7340917, long heads = 12) =>
        new IncomeRead(day, total, total, 0, total, 0, 3, 9, heads, total, 0, None).ToJson().ToJsonString();

    public static string Visits(string day, long people = 12) => new VisitsRead(day, people, 3, None).ToJson().ToJsonString();

    public static string Rx(string day, params (string code, string name, double qty, long amount)[] rows) =>
        new RxRead(day, rows.Select(r => new RxLine(r.code, r.name, r.qty, r.amount)).ToList(), rows.Sum(r => r.amount), None).ToJson().ToJsonString();

    public static AgentReply Export(params ExportFile[] files) => new() { Ok = true, Files = files };

    public static ExportFile File(int report, string? json, string? code = null) => new() { Report = report, ReadJson = json, Code = code };

    /// <summary>보통 하루: 수입 · 처방 · 내원(값 있는 칸이 있음)</summary>
    public static AgentReply Day(string day) => Export(
        File(1, Income(day)),
        File(2, Rx(day, ("MM001", "도수", 2, 100000))),
        File(3, Visits(day)));

    public static ErpReport Report(string s, int cells = 46, int failed = 0, string why = "none", int days = 1, int skipped = 0) =>
        ErpReport.Parse($"{{\"s\":\"{s}\",\"days\":{days},\"cells\":{cells},\"skipped\":{skipped},\"failed\":{failed},\"missed\":0,\"why\":\"{why}\"}}")
        ?? throw new InvalidOperationException("report 모양");
}

internal sealed class Rig
{
    public readonly FakeClock Clock = new();
    public readonly FakeIdle Idle = new();
    public readonly FakeAwake Awake = new();
    public readonly FakeAgent Agent = new();
    public readonly FakeErp Erp = new();
    public readonly FakeStore Store = new();
    public bool OwnSchedule = true;
    public readonly RunEngine Engine;
    public TrayState? Last;
    /// <summary>가짜 대신 넣은 일꾼(있을 때만)</summary>
    public readonly IAgentLink? Link;

    /// <summary>2026-12-19(토) 19:31 KST, 켜짐 · 첫 [지금 채우기] 끝남 · 마지막 입력 5분 전. agent를 주면 가짜 대신 그것(진짜 AgentClient 시험)</summary>
    public Rig(DateTimeOffset? now = null, IAgentLink? agent = null, IRunStore? store = null)
    {
        Link = agent;
        Clock.Now = now ?? new DateTimeOffset(2026, 12, 19, 19, 31, 0, TimeSpan.FromHours(9));
        Idle.LastInput = Clock.Now.AddMinutes(-5);
        Store.Settings.Auto.On = true;
        Store.Settings.Auto.Missed = false;
        Store.State.FirstNowDone = true;
        Store.State.AutoOnSince = "2026-12-01";
        Agent.Awake = Awake;
        Agent.Answer = (cmd, date) => cmd == AgentCommand.Export ? Reads.Day(date!) : new AgentReply { Ok = true };
        Engine = new RunEngine(new RunParts
        {
            Clock = Clock,
            Idle = Idle,
            Awake = Awake,
            Agent = agent ?? Agent,
            Erp = Erp,
            Store = store ?? Store,
            OwnSchedule = () => OwnSchedule,
            Random8 = () => "k3f9x2ab",
        });
        Engine.Changed += s => Last = s;
    }

    public void Later(TimeSpan by)
    {
        Clock.Now += by;
        Idle.LastInput = Clock.Now.AddMinutes(-5);
    }

    public DayState? Day(string day) => Store.State.Days.TryGetValue(day, out var d) ? d : null;
}
