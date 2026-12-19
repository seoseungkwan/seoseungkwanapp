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

    public AgentReply Call(AgentCommand command, string? date, Action<AgentReply>? progress)
    {
        Calls.Add((command, date));
        if (command == AgentCommand.Export && Awake != null) HeldDuringExport = Awake.Held;
        progress?.Invoke(new AgentReply { IsProgress = true, Done = 1, Total = 6, Report = 1 });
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
    public string? OpenError;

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
        return Reports.Count > 0 ? Reports.Dequeue() : null;
    }

    public void Drop()
    {
        Drops++;
        Order.Add("drop");
    }

    public bool? OnErp() => Tab;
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
    public void WriteText(string name, string text) => Texts[name] = text;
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

    /// <summary>2026-12-19(토) 19:31 KST, 켜짐 · 첫 [지금 채우기] 끝남 · 마지막 입력 5분 전</summary>
    public Rig(DateTimeOffset? now = null)
    {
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
            Agent = Agent,
            Erp = Erp,
            Store = Store,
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
