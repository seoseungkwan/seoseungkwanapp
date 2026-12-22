using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.Json;
using Precheck.Core.Bit;
using Precheck.Core.Input;
using Precheck.Core.Protocol;
using Precheck.Core.Tests.Bit;
using Precheck.Core.Tests.Claim;
using Precheck.Core.Tests.Protocol;
using Xunit;

namespace Precheck.Core.Tests.Input;

/// <summary>청구메모와 함께 특정내역 · 상병 넣기(dx-input REQ-18504~18509). 비트 화면과 DB는 가짜이고 환자 · 글은 모두 지어낸 값이다.</summary>
public class InputExtrasTests
{
    private const string Text = "가짜 특정내역\n둘째 줄";
    private const string Medicaid = "보호환자라 상병은 비트에서 직접 넣어 주세요";
    private const string Unreadable = "비트에서 저장된 내용을 읽지 못해 넣지 않았습니다";
    private const string NoteUnknown = "특정내역을 넣었는지 확인하지 못했습니다. 비트 화면을 확인해 주세요.";
    private const string DxUnknown = "상병을 저장했는지 확인하지 못했습니다. 비트 화면을 확인해 주세요.";

    private sealed class Clock : IWaitClock
    {
        public long NowMs { get; set; }

        public void Sleep(int ms) => NowMs += ms;
    }

    /// <summary>가짜 비트 DB: 넣은 것이 여기에 쌓인다.</summary>
    private sealed class FakeBit : IExtrasBit
    {
        public string Insurance { get; set; } = "10";
        public List<OrderLine> Orders { get; } = new List<OrderLine> { new OrderLine("1", "도수"), new OrderLine("2", "EB422") };
        public List<LineNote> Notes { get; } = new List<LineNote>();
        public List<VisitDx> Dx { get; } = new List<VisitDx> { new VisitDx("M5456", "1") };
        public HashSet<string> Known { get; } = new HashSet<string> { "M5456", "M4806", "S335" };
        public Func<int, bool>? FailAt { get; set; }
        public int Reads { get; private set; }

        public VisitExtras? Read(InputItem item)
        {
            Reads++;
            if (FailAt != null && FailAt(Reads)) return null;
            return new VisitExtras(Insurance, Orders.ToList(), Notes.ToList(), Dx.ToList(), item.Dx.Where(Known.Contains).ToList());
        }
    }

    /// <summary>가짜 특정내역 창 · 상병 표 · [저장].</summary>
    private sealed class FakeExtras : IChartExtras
    {
        private readonly FakeBit bit;
        private readonly List<string> typed = new List<string>();

        public FakeExtras(FakeBit bit) => this.bit = bit;

        public List<string> Calls { get; } = new List<string>();
        public bool Stray { get; set; }
        /// <summary>[수정]인데도 있던 줄이 남는다.</summary>
        public bool KeepsOld { get; set; }
        public bool NoteSaves { get; set; } = true;
        public bool DxSaves { get; set; } = true;
        public Func<string, ExtraStep>? OnNote { get; set; }
        public ExtraStep? OnDx { get; set; }
        public ExtraStep? OnSave { get; set; }
        public Action? AfterDx { get; set; }

        public bool NoteWindowOpen() => Stray;

        /// <summary>특정내역 창이 뜬 사이 · [저장] 바로 앞에 생기는 일.</summary>
        public Action? BeforeAdd { get; set; }
        public Action? BeforeSave { get; set; }
        public IReadOnlyList<string> Stored { get; private set; } = new List<string>();

        public ExtraStep EnterNote(string code, string text, string? existing, Func<bool> samePatient)
        {
            Calls.Add("note:" + code + (existing == null ? "" : " 있던 글 " + existing.Length + "자"));
            BeforeAdd?.Invoke();
            if (!samePatient()) return ExtraStep.Skip("넣는 사이 환자가 바뀜");
            if (OnNote != null) return OnNote(code);
            var order = bit.Orders.Single(line => string.Equals(line.Code, code, StringComparison.OrdinalIgnoreCase));
            if (NoteSaves && !KeepsOld) bit.Notes.RemoveAll(line => line.OrderSeq == order.Seq);
            if (NoteSaves) bit.Notes.Add(new LineNote(order.Seq, text.Replace("\n", "\r\n")));
            return ExtraStep.Done;
        }

        public ExtraStep TypeDx(IReadOnlyList<string> codes, IReadOnlyList<string> stored, Func<bool> samePatient)
        {
            Calls.Add("dx:" + string.Join(",", codes));
            Stored = stored;
            if (OnDx != null) return OnDx;
            typed.AddRange(codes);
            AfterDx?.Invoke();
            return ExtraStep.Done;
        }

        public ExtraStep SaveChart(Func<bool> samePatient)
        {
            BeforeSave?.Invoke();
            if (!samePatient()) return ExtraStep.Stop("넣는 사이 환자가 바뀜");
            Calls.Add("save-chart");
            if (OnSave != null) return OnSave;
            if (DxSaves) bit.Dx.AddRange(typed.Select(code => new VisitDx(code, "2")));
            return ExtraStep.Done;
        }
    }

    /// <summary>비트에 저장된 메모는 가짜 비트 칸의 글과 같다. 저장 확인은 쓰지 않는다.</summary>
    private sealed class StoredReads : IInputBit
    {
        private readonly FakeChartUi ui;

        public StoredReads(FakeChartUi ui) => this.ui = ui;

        /// <summary>DB에 저장된 글이 화면 칸과 다를 때.</summary>
        public string? Other { get; set; }

        public IReadOnlyDictionary<string, IReadOnlyList<string>>? Days(string from, string to) => null;

        public bool Saved(InputItem item, string text) => false;

        public StoredMemo? Stored(InputItem item) => new StoredMemo(Other ?? (ui.Bit.TryGetValue(item.Chart, out var memo) ? memo : ""), 1);
    }

    private sealed class Rigged
    {
        public Rigged()
        {
            Screen = new FakeExtras(Db);
            Memos = new StoredReads(Rig.Ui);
            Rig.Reads = Memos;
        }

        public RunnerRig Rig { get; } = new RunnerRig();
        public FakeBit Db { get; } = new FakeBit();
        public FakeExtras Screen { get; }
        public StoredReads Memos { get; }
        public Clock Clock { get; } = new Clock();
        public DateTime Today { get; set; } = new DateTime(2026, 11, 3);

        public InputOutcome Run(params InputItem[] items) =>
            new InputRunner(Rig.Ui, Rig.Confirm, Rig.Progress, Rig.Journal, Rig.Matcher, () => Rig.Stop, Rig.Reads, new ExtrasRunner(Screen, Db, Clock, () => Today))
                .Run(items, Sample.Registration);
    }

    private static InputItem Item(int n = 1, string? memo = null, (string Code, string Text)[]? notes = null, string[]? dx = null, bool only = false)
    {
        var made = Sample.Item(n);
        return new InputItem(made.VisitKey, made.Chart, made.Name, made.Date, only ? "" : memo ?? made.Memo, notes: notes?.Select(note => new NoteItem(note.Code, note.Text)).ToList(), dx: dx, extraOnly: only);
    }

    private static readonly (string, string)[] OneNote = { ("도수", Text) };

    private static string Lines(InputResult result) =>
        string.Join(" / ", (result.Extras ?? new List<ExtraResult>()).Select(extra => extra.Kind + " " + extra.Code + " " + extra.State + (extra.Reason == null ? "" : " " + extra.Reason)));

    // ── 묶음 모양 ───────────────────────────────────────────

    [Fact(DisplayName = "AC-18505.1 묶음 검사: 같은 코드 둘 · 긴 글 · 틀린 상병 · 빈 extraOnly는 틀린 메시지다")]
    public void BatchShapes()
    {
        void Good(InputItem item) => BatchCheck.Validate(new[] { item });
        void Bad(InputItem item) => Assert.Equal("E-HELPER-BAD-MESSAGE", Assert.ThrowsAny<HelperException>(() => BatchCheck.Validate(new[] { item })).Code);

        Good(Item(notes: OneNote, dx: new[] { "M4806" }));
        Good(Item(notes: new[] { ("eb422", new string('가', 350)) }, only: true));
        Bad(Item(notes: new[] { ("eb422", "a"), ("EB422", "b") }));
        Bad(Item(notes: new[] { ("도수", new string('가', 351)) }));
        Bad(Item(notes: new[] { ("도수", new string('가', 340) + new string('\n', 11)) }));
        Bad(Item(notes: new[] { ("도 수", "a") }));
        Bad(Item(notes: new[] { ("도수", " ") }));
        Bad(Item(notes: new[] { ("도수", "a\u0001") }));
        Bad(Item(dx: new[] { "m4806" }));
        Bad(Item(dx: new[] { "M4806", "M4806" }));
        Bad(Item(dx: new[] { "M48.06" }));
        Bad(Item(only: true));
        Bad(Item(memo: ""));
        var made = Sample.Item(1);
        Bad(new InputItem(made.VisitKey, made.Chart, made.Name, made.Date, "", replaces: "앞 글", dx: new[] { "M4806" }, extraOnly: true));
        Bad(new InputItem(made.VisitKey, made.Chart, made.Name, made.Date, "", checkedByHand: true, dx: new[] { "M4806" }, extraOnly: true));
    }

    [Fact(DisplayName = "AC-18505.1 명령 표는 notes · dx · extraOnly를 받고, 모르는 칸은 지금처럼 거절한다")]
    public void CommandTableTakesExtras()
    {
        bool Ok(string item)
        {
            var sink = new ListSink();
            var dispatcher = new Dispatcher(CommandTable.LoadEmbedded());
            var taken = false;
            dispatcher.Register("bit.input", (_, _) => taken = true);
            var inner = "{\"items\":[" + item + "]}";
            dispatcher.Handle(Encoding.UTF8.GetBytes(Requests.Envelope("bit.input", JsonSerializer.Serialize(new { payload = inner }), "req-1")), sink);
            return taken;
        }

        const string who = "\"visitKey\":\"1\",\"chart\":\"900001\",\"name\":\"가상환자01\",\"date\":\"2026-10-27\"";
        Assert.True(Ok("{" + who + ",\"memo\":\"글\"}"));
        Assert.True(Ok("{" + who + ",\"extraOnly\":true,\"notes\":[{\"code\":\"도수\",\"text\":\"글\"}],\"dx\":[\"M4806\"]}"));
        Assert.True(Ok("{" + who + ",\"memo\":\"글\",\"notes\":[{\"code\":\"도수\",\"text\":\"글\",\"ifEmpty\":true}]}"));
        Assert.False(Ok("{" + who + ",\"memo\":\"글\",\"notes\":[{\"code\":\"도수\",\"text\":\"글\",\"ifEmpty\":\"true\"}]}"));
        Assert.False(Ok("{" + who + ",\"memo\":\"글\",\"notes\":[]}"));
        Assert.False(Ok("{" + who + ",\"memo\":\"글\",\"notes\":[{\"code\":\"도 수\",\"text\":\"글\"}]}"));
        Assert.False(Ok("{" + who + ",\"memo\":\"글\",\"dx\":[\"m4806\"]}"));
        Assert.False(Ok("{" + who + ",\"memo\":\"글\",\"other\":true}"));
    }

    [Fact(DisplayName = "AC-18505.1 memo 없이 온 사람은 extraOnly일 때만 받는다. 아니면 묶음 전체가 틀린 메시지이고 아무것도 열지 않는다")]
    public void MemoIsRequiredUnlessExtraOnly()
    {
        using var rig = new WiringRig();
        rig.EditPayload = fields => ((List<Dictionary<string, object>>)fields["items"]!)[0].Remove("memo");
        var reply = Assert.Single(rig.Send(new[] { Item(notes: OneNote), Item(2) }, null));
        Assert.Equal("error", reply.GetProperty("type").GetString());
        Assert.Equal("E-HELPER-BAD-MESSAGE", reply.GetProperty("code").GetString());
        Assert.Empty(rig.Ui.Calls);
        Assert.Empty(rig.Confirm.Shown);
    }

    // ── 확인 창 ─────────────────────────────────────────────

    [Fact(DisplayName = "AC-18505.4 확인 창은 특정내역 · 상병 환자 수와 [저장] 안내만 더하고, 코드 · 글 · 상병은 싣지 않는다. 없는 묶음의 글은 그대로다")]
    public void PromptCountsOnly()
    {
        var plain = InputPrompt.Build(Sample.Items(2), Sample.Registration);
        Assert.DoesNotContain("특정내역", plain, StringComparison.Ordinal);
        Assert.DoesNotContain("상병을 넣는", plain, StringComparison.Ordinal);

        var text = InputPrompt.Build(new[] { Item(1, notes: OneNote), Item(2, notes: OneNote, dx: new[] { "M4806" }), Item(3) }, Sample.Registration);
        Assert.Contains("특정내역을 넣는 환자 2명", text, StringComparison.Ordinal);
        Assert.Contains("상병을 넣는 환자 1명", text, StringComparison.Ordinal);
        Assert.Contains("비트에 다른 특정내역이 있으면 우리 글로 바꿉니다. 원래 글은 기록에 남깁니다.", text, StringComparison.Ordinal);
        // 문구로 만든 글만 있으면 바꾸는 일이 없다(AC-18506.7)
        var one = Item(1);
        var made = InputPrompt.Build(new[] { new InputItem(one.VisitKey, one.Chart, one.Name, one.Date, one.Memo, notes: new[] { new NoteItem("도수", Text, ifEmpty: true) }) }, Sample.Registration);
        Assert.Contains("특정내역을 넣는 환자 1명", made, StringComparison.Ordinal);
        Assert.DoesNotContain("우리 글로 바꿉니다", made, StringComparison.Ordinal);
        Assert.Contains("상병을 넣는 환자는 비트의 [저장]을 누릅니다. 뒤에 뜨는 창은 저장을 묻는 창과 DUR 점검 에러만 저장하고, 나머지는 [아니요]나 [닫기]를 누릅니다.", text, StringComparison.Ordinal);
        Assert.Contains("외래진료실에 저장하지 않은 처방이 있으면 먼저 저장하거나 취소해 주세요.", text, StringComparison.Ordinal);
        foreach (var hidden in new[] { "도수", "가짜 특정내역", "M4806" }) Assert.DoesNotContain(hidden, text, StringComparison.Ordinal);

        var onlyNotes = InputPrompt.Build(new[] { Item(1, notes: OneNote) }, Sample.Registration);
        Assert.DoesNotContain("상병을 넣는", onlyNotes, StringComparison.Ordinal);
    }

    // ── 넣기 ────────────────────────────────────────────────

    [Fact(DisplayName = "AC-18508.2 비트 경고가 떠도 저장했으면 넣음이고, 사람이 볼 말을 함께 알린다")]
    public void WarnedSaveIsDoneWithReason()
    {
        var rig = new Rigged();
        rig.Screen.AfterDx = () => rig.Db.Dx.Add(new VisitDx("M4806", "2"));
        rig.Screen.OnSave = ExtraStep.DoneWith("처방을 확인해 주세요.");
        var extra = rig.Run(Item(dx: new[] { "M4806" })).Results.Single().Extras!.Single();
        Assert.Equal(ExtraStates.Done, extra.State);
        Assert.Equal("처방을 확인해 주세요.", extra.Reason);
    }

    [Fact(DisplayName = "AC-18508.2 AC-18508.3 비트 경고가 떴는데 저장을 확인하지 못하면 두 말을 함께 알린다")]
    public void WarnedButNotSeenTellsBoth()
    {
        var rig = new Rigged();
        rig.Screen.OnSave = ExtraStep.DoneWith("처방을 확인해 주세요.");
        var extra = rig.Run(Item(dx: new[] { "M4806" })).Results.Single().Extras!.Single();
        Assert.Equal(ExtraStates.Check, extra.State);
        Assert.Contains("상병을 저장했는지 확인하지 못했습니다", extra.Reason, StringComparison.Ordinal);
        Assert.Contains("처방을 확인해 주세요.", extra.Reason, StringComparison.Ordinal);
    }

    [Fact(DisplayName = "AC-18506.1 AC-18508.4 메모가 끝난 뒤 특정내역을 먼저 모두 넣고 상병을 넣어 한 번 저장한다")]
    public void MemoThenNotesThenDx()
    {
        var rig = new Rigged();
        var outcome = rig.Run(Item(notes: new[] { ("도수", Text), ("eb422", "둘째") }, dx: new[] { "M4806", "S335" }));
        Assert.Equal(InputStatus.Finished, outcome.Status);
        Assert.Equal(new[] { "note:도수", "note:eb422", "dx:M4806,S335", "save-chart" }, rig.Screen.Calls);
        var result = Assert.Single(outcome.Results);
        Assert.Equal((InputResults.Done, "입력"), (result.Result, result.Reason));
        Assert.Equal("note 도수 done / note eb422 done / dx M4806 done / dx S335 done", Lines(result));
        Assert.Equal(JournalState.Done, rig.Rig.Journal.Last("v1"));
    }

    [Fact(DisplayName = "AC-18506.1 메모가 완료로 끝나지 않았으면 특정내역 · 상병을 건드리지 않는다")]
    public void MemoNotDoneMeansNothing()
    {
        var rig = new Rigged();
        rig.Rig.Ui.Bit[Sample.Item(1).Chart] = "다른 메모";
        var result = Assert.Single(rig.Run(Item(notes: OneNote, dx: new[] { "M4806" })).Results);
        Assert.Equal((InputResults.Skipped, "이미 있음"), (result.Result, result.Reason));
        Assert.Equal("note 도수 skip 청구메모가 끝나지 않아 넣지 않았습니다 / dx M4806 skip 청구메모가 끝나지 않아 넣지 않았습니다", Lines(result));
        Assert.Empty(rig.Screen.Calls);
    }

    [Fact(DisplayName = "AC-18506.1 저장된 내용을 못 읽으면 아무것도 넣지 않고 다음 사람으로 간다")]
    public void UnreadableMeansNothing()
    {
        var rig = new Rigged();
        rig.Db.FailAt = read => read == 1;
        var outcome = rig.Run(Item(1, notes: OneNote, dx: new[] { "M4806" }), Item(2));
        Assert.Equal(InputStatus.Finished, outcome.Status);
        Assert.Equal($"note 도수 skip {Unreadable} / dx M4806 skip {Unreadable}", Lines(outcome.Results[0]));
        Assert.Empty(rig.Screen.Calls);
    }

    [Theory(DisplayName = "AC-18506.2 보험이 의료급여(51 · 52)면 특정내역은 넣고 상병은 넣지 않으며 [저장]을 누르지 않는다")]
    [InlineData("51")]
    [InlineData("52")]
    public void MedicaidGetsNotesNotDx(string insurance)
    {
        var rig = new Rigged();
        rig.Db.Insurance = insurance;
        var result = Assert.Single(rig.Run(Item(notes: OneNote, dx: new[] { "M4806" })).Results);
        Assert.Equal(InputResults.Done, result.Result);
        Assert.Equal($"note 도수 done / dx M4806 skip {Medicaid}", Lines(result));
        Assert.Equal(new[] { "note:도수" }, rig.Screen.Calls);
    }

    [Theory(DisplayName = "AC-18506.1 AC-18506.2 보험 칸이 비어 있으면 보호환자인지 알 수 없으니 넣지 않는다")]
    [InlineData("")]
    [InlineData("  ")]
    public void UnknownInsuranceGetsMemoOnly(string insurance)
    {
        var rig = new Rigged();
        rig.Db.Insurance = insurance;
        var result = Assert.Single(rig.Run(Item(notes: OneNote, dx: new[] { "M4806" })).Results);
        Assert.Equal($"note 도수 skip {Unreadable} / dx M4806 skip {Unreadable}", Lines(result));
        Assert.Empty(rig.Screen.Calls);
    }

    [Fact(DisplayName = "AC-18507.2 특정내역 창이 뜬 사이 환자가 바뀌면 화면 부품이 알 수 있게 환자 확인을 함께 넘긴다")]
    public void PatientChangedWhileNoteWindowOpen()
    {
        var rig = new Rigged();
        rig.Screen.BeforeAdd = () => rig.Rig.Ui.OpenChart = "900077";
        var result = Assert.Single(rig.Run(Item(notes: OneNote)).Results);
        Assert.Equal("note 도수 skip 넣는 사이 환자가 바뀜", Lines(result));
        Assert.Empty(rig.Db.Notes);
    }

    [Fact(DisplayName = "AC-18508.2 [저장] 바로 앞에 환자가 바뀌었으면 저장하지 않고 멈춘다")]
    public void PatientChangedBeforeSave()
    {
        var rig = new Rigged();
        rig.Screen.BeforeSave = () => rig.Rig.Ui.OpenChart = "900077";
        var outcome = rig.Run(Item(dx: new[] { "M4806" }));
        Assert.Equal(InputStatus.Stopped, outcome.Status);
        Assert.Single(rig.Db.Dx);
    }

    [Fact(DisplayName = "AC-18508.1 비트에 저장된 상병을 함께 넘겨 표와 견주게 한다")]
    public void StoredDxGoesAlong()
    {
        var rig = new Rigged();
        rig.Run(Item(dx: new[] { "M4806" }));
        Assert.Equal(new[] { "M5456" }, rig.Screen.Stored);
    }

    [Fact(DisplayName = "AC-18506.1 특정내역을 넣은 뒤 새로 읽은 것으로 다음을 정한다: 그사이 보호환자로 바뀌었으면 상병을 넣지 않는다")]
    public void LaterReadsCount()
    {
        var rig = new Rigged();
        rig.Screen.BeforeAdd = () => rig.Db.Insurance = "51";
        var result = Assert.Single(rig.Run(Item(notes: OneNote, dx: new[] { "M4806" })).Results);
        Assert.Equal($"note 도수 done / dx M4806 skip {Medicaid}", Lines(result));
        Assert.Equal(new[] { "note:도수" }, rig.Screen.Calls);
    }

    [Theory(DisplayName = "AC-18506.1 AC-18506.2 특정내역을 넣은 뒤 보험 칸이 비었거나, 처음에 보호환자였으면 뒤에 무엇으로 읽히든 상병을 넣지 않는다")]
    [InlineData("31", "", Unreadable)]
    [InlineData("31", "  ", Unreadable)]
    [InlineData("51", "", Medicaid)]
    [InlineData("52", "31", Medicaid)]
    public void InsuranceChangedWhileEntering(string before, string after, string reason)
    {
        var rig = new Rigged();
        rig.Db.Insurance = before;
        rig.Screen.BeforeAdd = () => rig.Db.Insurance = after;
        var result = Assert.Single(rig.Run(Item(notes: OneNote, dx: new[] { "M4806" })).Results);
        Assert.Equal($"note 도수 done / dx M4806 skip {reason}", Lines(result));
        Assert.Equal(new[] { "note:도수" }, rig.Screen.Calls);
    }

    [Fact(DisplayName = "AC-18506.2 특정내역 하나를 넣은 뒤 보험 칸이 비었으면 남은 특정내역도 넣지 않는다")]
    public void BlankInsuranceStopsLaterNotes()
    {
        var rig = new Rigged();
        rig.Screen.BeforeAdd = () => rig.Db.Insurance = "";
        var result = Assert.Single(rig.Run(Item(notes: new[] { ("도수", Text), ("EB422", Text) })).Results);
        Assert.Equal($"note 도수 done / note EB422 skip {Unreadable}", Lines(result));
        Assert.Equal(new[] { "note:도수" }, rig.Screen.Calls);
    }

    [Fact(DisplayName = "AC-18504.1 AC-18506.2 메모가 끝난 보호환자(extraOnly)도 특정내역을 넣고 그 환자의 완료 기록은 그대로다")]
    public void MedicaidExtraOnlyNote()
    {
        var rig = new Rigged();
        rig.Db.Insurance = "51";
        var result = Assert.Single(rig.Run(Item(notes: OneNote, only: true)).Results);
        Assert.Equal(InputResults.Done, result.Result);
        Assert.Equal("note 도수 done", Lines(result));
        Assert.Equal(new[] { "note:도수" }, rig.Screen.Calls);
        Assert.Empty(rig.Rig.Journal.Marks);
    }

    [Fact(DisplayName = "AC-18509.1 미리 빠지거나 멈춘 뒤 남은 사람의 줄에도 특정내역 · 상병을 넣지 않은 까닭이 있다")]
    public void EveryRowTellsExtras()
    {
        var rig = new Rigged();
        rig.Screen.OnNote = _ => ExtraStep.Stop("모르는 비트 창이 떠서 멈췄습니다. 비트 화면을 확인해 주세요.");
        var outcome = rig.Run(Item(1, notes: OneNote), Item(2, notes: OneNote, dx: new[] { "M4806" }));
        Assert.Equal("note 도수 skip 미처리 / dx M4806 skip 미처리", Lines(outcome.Results[1]));
    }

    [Fact(DisplayName = "AC-18506.3 처방 없음 · 두 줄 · 이미 같은 글 · 다른 글이면 화면을 건드리지 않는다")]
    public void NoteVerdicts()
    {
        string With(Action<FakeBit> setup)
        {
            var rig = new Rigged();
            setup(rig.Db);
            var line = Lines(Assert.Single(rig.Run(Item(notes: OneNote)).Results));
            Assert.Empty(rig.Screen.Calls);
            return line;
        }

        Assert.Equal("note 도수 skip 이 진료에 그 처방이 없습니다", With(db => db.Orders.RemoveAt(0)));
        Assert.Equal("note 도수 skip 같은 처방이 두 줄이라 직접 넣어 주세요", With(db => db.Orders.Add(new OrderLine("3", "도수"))));
        Assert.Equal("note 도수 already", With(db => db.Notes.Add(new LineNote("1", "가짜 특정내역\r\n둘째 줄"))));
        Assert.Equal("note 도수 skip 비트에 그 처방의 특정내역이 두 줄이라 직접 고쳐 주세요", With(db => { db.Notes.Add(new LineNote("1", "다른 글")); db.Notes.Add(new LineNote("1", "또 다른 글")); }));
    }

    [Fact(DisplayName = "AC-18506.7 비트에 다른 특정내역이 있으면 원래 글을 먼저 기록에 남기고 우리 글로 바꾼다(2026-12-22 사용자 '비트에 다른글 있어도 넣게해')")]
    public void OtherNoteIsReplaced()
    {
        var rig = new Rigged();
        rig.Db.Notes.Add(new LineNote("1", "다른 글"));
        var item = Item(notes: OneNote);
        var line = Lines(Assert.Single(rig.Run(item).Results));
        Assert.Equal("note 도수 done 비트에 있던 글을 바꿨습니다. 원래 글은 이 PC 기록에 남겼습니다", line);
        Assert.Equal(new[] { "note:도수 있던 글 4자" }, rig.Screen.Calls);
        Assert.Equal(new[] { "다른 글" }, rig.Rig.Journal.Originals[item.VisitKey + "|도수"]);
        Assert.Equal("1", Assert.Single(rig.Db.Notes).OrderSeq);
    }

    [Fact(DisplayName = "AC-18506.7 문구로 만든 글(ifEmpty)은 비트가 비어 있을 때만 넣고, 불러온 뒤 생긴 다른 글은 바꾸지 않는다")]
    public void MadeNoteNeverReplaces()
    {
        InputItem Made()
        {
            var item = Item(notes: OneNote);
            return new InputItem(item.VisitKey, item.Chart, item.Name, item.Date, item.Memo, notes: new[] { new NoteItem("도수", Text, ifEmpty: true) });
        }

        var there = new Rigged();
        there.Db.Notes.Add(new LineNote("1", "그사이 직원이 쓴 글"));
        var result = there.Run(Made());
        Assert.Equal("note 도수 skip 비트에 이미 다른 특정내역이 있어 문구로 만든 글을 넣지 않았습니다", Lines(Assert.Single(result.Results)));
        Assert.Empty(there.Screen.Calls);
        Assert.Equal("그사이 직원이 쓴 글", Assert.Single(there.Db.Notes).Text);
        Assert.DoesNotContain("그사이 직원이", result.ToJson(), StringComparison.Ordinal);

        Assert.Equal("note 도수 done", Lines(Assert.Single(new Rigged().Run(Made()).Results)));
        var same = new Rigged();
        same.Db.Notes.Add(new LineNote("1", Text));
        Assert.Equal("note 도수 already", Lines(Assert.Single(same.Run(Made()).Results)));
    }

    [Fact(DisplayName = "AC-18506.7 바꾼 뒤 끝 답에 비트에 있던 글이 없고, 있던 줄이 남아 두 줄이 되면 '넣음'이 아니라 멈춘다")]
    public void OtherNoteNotTold()
    {
        var rig = new Rigged();
        rig.Db.Notes.Add(new LineNote("1", "비밀로 둘 있던 글"));
        Assert.DoesNotContain("비밀로 둘", rig.Run(Item(notes: OneNote)).ToJson(), StringComparison.Ordinal);

        var twice = new Rigged();
        twice.Db.Notes.Add(new LineNote("1", "다른 글"));
        twice.Screen.KeepsOld = true;
        var outcome = twice.Run(Item(notes: OneNote));
        Assert.Equal("note 도수 check 특정내역을 넣었는지 확인하지 못했습니다. 비트 화면을 확인해 주세요.", Lines(Assert.Single(outcome.Results)));
        Assert.Equal(InputStatus.Stopped, outcome.Status);
    }

    [Fact(DisplayName = "AC-18506.7 원래 글을 기록에 남기지 못하면 비트를 건드리지 않는다")]
    public void OtherNoteKeptFirst()
    {
        var rig = new Rigged();
        rig.Db.Notes.Add(new LineNote("1", "다른 글"));
        rig.Rig.Journal.OriginalFailWhen = key => key.EndsWith("|도수", StringComparison.Ordinal);
        Assert.Equal("note 도수 skip 비트에 있던 글을 기록에 남기지 못해 넣지 않았습니다", Lines(Assert.Single(rig.Run(Item(notes: OneNote)).Results)));
        Assert.Empty(rig.Screen.Calls);
    }

    [Fact(DisplayName = "AC-18506.4 상병: 이미 있음 · 배제 · 없는 코드 · 오늘 진료는 넣지 않고, 넣을 것이 없으면 [저장]도 누르지 않는다")]
    public void DxVerdicts()
    {
        var rig = new Rigged();
        rig.Db.Dx.Add(new VisitDx("S335", "3"));
        var result = Assert.Single(rig.Run(Item(dx: new[] { "M5456", "S335", "Z999" })).Results);
        Assert.Equal("dx M5456 already / dx S335 skip 배제상병으로 들어 있어 넣지 않았습니다 / dx Z999 skip 비트에 없는 상병코드입니다", Lines(result));
        Assert.Empty(rig.Screen.Calls);

        var today = new Rigged { Today = new DateTime(2026, 10, 27) };
        Assert.Equal("dx M4806 skip 오늘 진료는 비트에서 직접 넣어 주세요", Lines(Assert.Single(today.Run(Item(dx: new[] { "M4806" })).Results)));
        Assert.Empty(today.Screen.Calls);
    }

    [Fact(DisplayName = "AC-18506.6 조회 모드거나 칸이 편집 불가면 넣지 않는다")]
    public void ViewModeSkips()
    {
        var rig = new Rigged();
        rig.Rig.Ui.OpensInViewMode = true;
        Assert.Equal("note 도수 skip 다른 PC에서 보는 중이라 넣지 않았습니다", Lines(Assert.Single(rig.Run(Item(notes: OneNote)).Results)));

        var locked = new Rigged();
        locked.Rig.Ui.Editable = false;
        var result = Assert.Single(locked.Run(Item(notes: OneNote, only: true)).Results);
        Assert.Equal((InputResults.Skipped, "다른 PC에서 보는 중이라 넣지 않았습니다"), (result.Result, result.Reason));
        Assert.Empty(locked.Screen.Calls);
    }

    [Fact(DisplayName = "AC-18507.3 넣은 뒤 DB에 5초 안에 같은 글이 없으면 묶음을 멈추고 상병은 넣지 않는다")]
    public void NoteNotConfirmedStops()
    {
        var rig = new Rigged();
        rig.Screen.NoteSaves = false;
        var outcome = rig.Run(Item(1, notes: OneNote, dx: new[] { "M4806" }), Item(2));
        Assert.Equal((InputStatus.Stopped, NoteUnknown), (outcome.Status, outcome.Reason));
        Assert.Equal((InputResults.Done, $"note 도수 check {NoteUnknown} / dx M4806 skip 앞에서 멈춰 넣지 않았습니다"), (outcome.Results[0].Result, Lines(outcome.Results[0])));
        Assert.Equal("미처리", outcome.Results[1].Reason);
        Assert.Equal(new[] { "note:도수" }, rig.Screen.Calls);
        Assert.InRange(rig.Clock.NowMs, 5000, 6500);
        Assert.Equal(JournalState.Done, rig.Rig.Journal.Last("v1"));
    }

    [Fact(DisplayName = "AC-18507.3 처음 몇 번 못 읽어도 5초 안에 같은 글을 보면 넣음이다")]
    public void NoteConfirmedAfterUnreadable()
    {
        var rig = new Rigged();
        rig.Db.FailAt = read => read == 2 || read == 3;
        Assert.Equal("note 도수 done", Lines(Assert.Single(rig.Run(Item(notes: OneNote)).Results)));
    }

    [Fact(DisplayName = "AC-18507.2 화면이 아무것도 안 바꾸고 못 넣었으면 그것만 건너뛰고 나머지를 넣는다. 모르는 창이면 멈춘다")]
    public void NoteStepSkipOrStop()
    {
        var skip = new Rigged();
        skip.Screen.OnNote = _ => ExtraStep.Skip("처방 표에서 그 처방을 찾지 못했습니다");
        var outcome = skip.Run(Item(notes: OneNote, dx: new[] { "M4806" }));
        Assert.Equal(InputStatus.Finished, outcome.Status);
        Assert.Equal("note 도수 skip 처방 표에서 그 처방을 찾지 못했습니다 / dx M4806 done", Lines(outcome.Results[0]));

        var stop = new Rigged();
        stop.Screen.OnNote = _ => ExtraStep.Stop("모르는 비트 창이 떠서 멈췄습니다. 비트 화면을 확인해 주세요.");
        outcome = stop.Run(Item(notes: OneNote, dx: new[] { "M4806" }));
        Assert.Equal((InputStatus.Stopped, "모르는 비트 창이 떠서 멈췄습니다. 비트 화면을 확인해 주세요."), (outcome.Status, outcome.Reason));
        Assert.Equal(new[] { "note:도수" }, stop.Screen.Calls);
    }

    [Fact(DisplayName = "AC-18507.4 묶음을 시작할 때 특정내역 창이 떠 있으면 아무도 열지 않고 멈춘다. 특정내역 · 상병이 없는 묶음은 보지 않는다")]
    public void StrayWindowStops()
    {
        var rig = new Rigged();
        rig.Screen.Stray = true;
        var outcome = rig.Run(Item(notes: OneNote));
        Assert.Equal((InputStatus.Stopped, "비트에 특정내역 창이 떠 있습니다. 그 창을 닫은 뒤 다시 눌러 주세요."), (outcome.Status, outcome.Reason));
        Assert.Equal(0, rig.Rig.Ui.Opens);

        var plain = new Rigged();
        plain.Screen.Stray = true;
        Assert.Equal(InputStatus.Finished, plain.Run(Item()).Status);
    }

    [Fact(DisplayName = "AC-18508.3 저장 뒤 10초 안에 고른 상병이 모두 안 보이면 묶음을 멈춘다")]
    public void DxNotConfirmedStops()
    {
        var rig = new Rigged();
        rig.Screen.DxSaves = false;
        var outcome = rig.Run(Item(dx: new[] { "M4806", "S335" }));
        Assert.Equal((InputStatus.Stopped, DxUnknown), (outcome.Status, outcome.Reason));
        Assert.Equal($"dx M4806 check {DxUnknown} / dx S335 check {DxUnknown}", Lines(outcome.Results[0]));
        Assert.InRange(rig.Clock.NowMs, 10000, 11500);
    }

    [Fact(DisplayName = "AC-18508.2 상병을 친 뒤 화면의 환자가 바뀌었으면 [저장]을 누르지 않고 멈춘다")]
    public void ChangedPatientIsNotSaved()
    {
        var rig = new Rigged();
        rig.Screen.AfterDx = () => rig.Rig.Ui.OpenChart = "900077";
        var outcome = rig.Run(Item(dx: new[] { "M4806" }));
        Assert.Equal(InputStatus.Stopped, outcome.Status);
        Assert.Equal(new[] { "dx:M4806" }, rig.Screen.Calls);
        Assert.StartsWith("dx M4806 check 상병을 넣은 뒤 화면이 바뀌어 저장을 누르지 않았습니다", Lines(outcome.Results[0]), StringComparison.Ordinal);
    }

    [Fact(DisplayName = "AC-18508.1 상병 표에서 멈추면 [저장]을 누르지 않는다")]
    public void DxStopIsNotSaved()
    {
        var rig = new Rigged();
        rig.Screen.OnDx = ExtraStep.Stop("상병을 넣다가 멈췄습니다. 비트 화면을 확인해 주세요.");
        var outcome = rig.Run(Item(dx: new[] { "M4806" }));
        Assert.Equal(InputStatus.Stopped, outcome.Status);
        Assert.Equal(new[] { "dx:M4806" }, rig.Screen.Calls);
    }

    [Fact(DisplayName = "AC-18506.1 메모 뒤 [멈추기]를 눌렀으면 특정내역 · 상병을 새로 시작하지 않는다")]
    public void StopRequestedBeforeExtras()
    {
        var rig = new Rigged();
        rig.Rig.Ui.AfterSave = () => rig.Rig.Stop = true;
        var outcome = rig.Run(Item(notes: OneNote, dx: new[] { "M4806" }));
        Assert.Empty(rig.Screen.Calls);
        Assert.Equal(InputResults.Done, outcome.Results[0].Result);
        Assert.Equal("note 도수 skip 멈추기를 눌러 넣지 않았습니다 / dx M4806 skip 멈추기를 눌러 넣지 않았습니다", Lines(outcome.Results[0]));
    }

    // ── 특정내역 · 상병만 넣는 사람 ─────────────────────────

    [Fact(DisplayName = "AC-18509.1 AC-18509.2 extraOnly: 메모 칸과 입력 기록을 건드리지 않고 넣은 것이 있으면 완료다")]
    public void ExtraOnlyLeavesMemoAlone()
    {
        var rig = new Rigged();
        rig.Rig.Ui.Bit[Sample.Item(1).Chart] = "비트에 있던 다른 메모";
        var outcome = rig.Run(Item(notes: OneNote, dx: new[] { "M5456" }, only: true));
        var result = Assert.Single(outcome.Results);
        Assert.Equal((InputResults.Done, "특정내역 · 상병 입력"), (result.Result, result.Reason));
        Assert.Equal("note 도수 done / dx M5456 already", Lines(result));
        Assert.Empty(rig.Rig.Journal.Marks);
        Assert.Equal((0, 0), (rig.Rig.Ui.Writes, rig.Rig.Ui.Saves));
    }

    [Fact(DisplayName = "AC-18505.2 extraOnly: 칸 글이 저장된 메모와 다르면 저장 안 된 글일 수 있어 넣지 않는다")]
    public void ExtraOnlyUnsavedMemo()
    {
        var rig = new Rigged();
        rig.Rig.Ui.Bit[Sample.Item(1).Chart] = "저장 안 된 글";
        rig.Memos.Other = "저장된 글";
        var result = Assert.Single(rig.Run(Item(notes: OneNote, dx: new[] { "M4806" }, only: true)).Results);
        Assert.Equal((InputResults.Skipped, "청구메모 칸이 저장된 메모와 달라 넣지 않았습니다. 비트 화면을 확인해 주세요."), (result.Result, result.Reason));
        Assert.Empty(rig.Screen.Calls);
        Assert.Empty(rig.Rig.Journal.Marks);
    }

    [Fact(DisplayName = "AC-18509.1 extraOnly: 모두 못 넣었으면 건너뜀과 첫 까닭이고, '연속 3명 실패'에 세지 않는다")]
    public void ExtraOnlySkipsDoNotStopBatch()
    {
        var rig = new Rigged();
        rig.Db.Insurance = "51";
        var outcome = rig.Run(Enumerable.Range(1, 4).Select(n => Item(n, dx: new[] { "M4806" }, only: true)).ToArray());
        Assert.Equal(InputStatus.Finished, outcome.Status);
        Assert.All(outcome.Results, result => Assert.Equal((InputResults.Skipped, Medicaid), (result.Result, result.Reason)));
        Assert.Empty(rig.Rig.Journal.Marks);
    }

    [Fact(DisplayName = "AC-18509.1 extraOnly에서 멈추면 그 사람은 확인 필요, 남은 사람은 미처리이고 extraOnly의 입력 기록은 없다")]
    public void ExtraOnlyStop()
    {
        var rig = new Rigged();
        rig.Screen.NoteSaves = false;
        var outcome = rig.Run(Item(1, notes: OneNote, only: true), Item(2, notes: OneNote, only: true), Item(3));
        Assert.Equal((InputResults.Check, NoteUnknown), (outcome.Results[0].Result, outcome.Results[0].Reason));
        Assert.Equal(new[] { "미처리", "미처리" }, outcome.Results.Skip(1).Select(result => result.Reason));
        Assert.Equal(new[] { "v3" }, rig.Rig.Journal.Marks.Select(mark => mark.VisitKey));
    }

    [Fact(DisplayName = "AC-18505.2 extraOnly는 메모가 없어도 빠지지 않고, 그날 내원이 여럿이거나 없으면 빠진다. 빠져도 입력 기록을 남기지 않는다")]
    public void ExtraOnlyPrepare()
    {
        using var rig = new WiringRig();
        var items = new[] { Item(1, notes: OneNote, only: true), Item(2, notes: OneNote, only: true), Item(3, notes: OneNote, only: true) };
        rig.Visits[WiringRig.Key(items[1])] = 2;
        rig.Visits[WiringRig.Key(items[2])] = 0;
        rig.Ui.Bit[items[0].Chart] = "비트에 있던 다른 메모";

        var (_, result) = rig.Run(items);

        Assert.Equal(1, rig.Ui.Opens);
        Assert.Equal((0, 0), (rig.Ui.Writes, rig.Ui.Saves));
        Assert.Equal(("건너뜀", "같은 날 내원이 여러 건이라 직접 입력해 주세요"), WiringRig.Row(result, "v2"));
        Assert.Equal(("건너뜀", "내원일 없음"), WiringRig.Row(result, "v3"));
        Assert.All(items, item => Assert.Null(rig.Reopen().LastState(item)));
    }

    [Fact(DisplayName = "AC-18505.2 쓰다 멈춘 사람이 extraOnly로 오면 아무도 열지 않고 멈춘다")]
    public void StuckExtraOnlyStops()
    {
        using var rig = new WiringRig();
        rig.Reopen().Mark(Sample.Item(1), JournalState.Writing);

        var (_, result) = rig.Run(Item(1, notes: OneNote, only: true), Item(2));

        Assert.Empty(rig.Confirm.Shown);
        Assert.Empty(rig.Ui.Calls);
        Assert.Equal("stopped", result.GetProperty("status").GetString());
        Assert.Equal("v1", Assert.Single(result.GetProperty("unconfirmed").EnumerateArray()).GetProperty("visitKey").GetString());
        Assert.Equal(JournalState.Writing, rig.Reopen().LastState(Sample.Item(1)));
    }

    // ── 답 ──────────────────────────────────────────────────

    [Fact(DisplayName = "AC-18509.1 끝 답은 그 사람 줄에만 extras를 싣고, 없는 사람의 줄은 지금 모양이다")]
    public void JsonCarriesExtras()
    {
        var rig = new Rigged();
        using var json = JsonDocument.Parse(rig.Run(Item(1, notes: OneNote, dx: new[] { "Z999" }), Item(2)).ToJson());
        var rows = json.RootElement.GetProperty("results").EnumerateArray().ToArray();
        var extras = rows[0].GetProperty("extras").EnumerateArray().ToArray();
        Assert.Equal(new[] { "kind", "code", "state" }, extras[0].EnumerateObject().Select(field => field.Name));
        Assert.Equal(("note", "도수", "done"), (extras[0].GetProperty("kind").GetString(), extras[0].GetProperty("code").GetString(), extras[0].GetProperty("state").GetString()));
        Assert.Equal(("dx", "Z999", "skip", "비트에 없는 상병코드입니다"), (extras[1].GetProperty("kind").GetString(), extras[1].GetProperty("code").GetString(), extras[1].GetProperty("state").GetString(), extras[1].GetProperty("reason").GetString()));
        Assert.Equal(new[] { "visitKey", "result", "reason" }, rows[1].EnumerateObject().Select(field => field.Name));
    }
}
