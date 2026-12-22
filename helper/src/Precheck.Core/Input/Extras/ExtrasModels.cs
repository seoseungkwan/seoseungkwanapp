using System;
using System.Collections.Generic;

namespace Precheck.Core.Input;

/// <summary>사람이 쓴 처방 단위 특정내역 하나(dx-input REQ-18505). 글은 비트 화면에 넣고 견주기만 하며 답 · 기록에 싣지 않는다.</summary>
public sealed class NoteItem
{
    public NoteItem(string code, string text, bool ifEmpty = false)
    {
        Code = code ?? "";
        Text = text ?? "";
        IfEmpty = ifEmpty;
    }

    public string Code { get; }
    public string Text { get; }

    /// <summary>문구로 만든 글이다(AC-18506.7): 비트에 다른 글이 있으면 바꾸지 않는다. 사람이 그 글을 보지 못했다.</summary>
    public bool IfEmpty { get; }
}

public static class ExtraKinds
{
    public const string Note = "note";
    public const string Dx = "dx";
}

public static class ExtraStates
{
    /// <summary>넣었고 비트 DB에서 확인했다.</summary>
    public const string Done = "done";

    /// <summary>비트에 이미 있어 건드리지 않았다.</summary>
    public const string Already = "already";

    /// <summary>넣지 않았다. 비트 화면도 그대로다.</summary>
    public const string Skip = "skip";

    /// <summary>넣다가 멈췄거나 확인하지 못했다. 사람이 비트 화면을 봐야 한다.</summary>
    public const string Check = "check";
}

/// <summary>사람 하나의 특정내역 · 상병 결과 한 줄(AC-18509.1).</summary>
public sealed class ExtraResult
{
    public ExtraResult(string kind, string code, string state, string? reason = null)
    {
        Kind = kind;
        Code = code;
        State = state;
        Reason = reason;
    }

    public string Kind { get; }
    public string Code { get; }
    public string State { get; }
    public string? Reason { get; }
}

/// <summary>비트 처방 줄. Seq는 그 내원 안의 줄 번호(OdrSeq = PrtOdrSeq)다.</summary>
public sealed class OrderLine
{
    public OrderLine(string seq, string code)
    {
        Seq = seq;
        Code = code;
    }

    public string Seq { get; }
    public string Code { get; }
}

/// <summary>비트에 저장된 처방 단위 JX999 특정내역.</summary>
public sealed class LineNote
{
    public LineNote(string orderSeq, string text)
    {
        OrderSeq = orderSeq;
        Text = text;
    }

    public string OrderSeq { get; }
    public string Text { get; }
}

/// <summary>비트에 저장된 상병. Role 1 주상병 · 2 부상병 · 3 배제상병.</summary>
public sealed class VisitDx
{
    public VisitDx(string code, string role)
    {
        Code = code;
        Role = role;
    }

    public string Code { get; }
    public string Role { get; }
}

/// <summary>내원 하나에 지금 저장된 것(AC-18506.1). KnownDx는 넣으려는 상병 가운데 그날 비트 상병표에 있는 코드다.</summary>
public sealed class VisitExtras
{
    public VisitExtras(string insurance, IReadOnlyList<OrderLine> orders, IReadOnlyList<LineNote> notes, IReadOnlyList<VisitDx> dx, IReadOnlyList<string> knownDx)
    {
        Insurance = insurance;
        Orders = orders ?? throw new ArgumentNullException(nameof(orders));
        Notes = notes ?? throw new ArgumentNullException(nameof(notes));
        Dx = dx ?? throw new ArgumentNullException(nameof(dx));
        KnownDx = knownDx ?? throw new ArgumentNullException(nameof(knownDx));
    }

    public string Insurance { get; }
    public IReadOnlyList<OrderLine> Orders { get; }
    public IReadOnlyList<LineNote> Notes { get; }
    public IReadOnlyList<VisitDx> Dx { get; }
    public IReadOnlyList<string> KnownDx { get; }
}

/// <summary>넣기 전과 넣은 뒤에 비트 DB를 본다. 못 읽으면 null이고, 부르는 쪽은 넣지 않는다(AC-18506.1).</summary>
public interface IExtrasBit
{
    VisitExtras? Read(InputItem item);
}

public enum ExtraStepKind
{
    Done,

    /// <summary>비트 화면이 바뀌지 않았다: 그것만 건너뛰고 간다.</summary>
    Skip,

    /// <summary>비트 화면에 무엇이 남았을 수 있다: 묶음을 멈춘다.</summary>
    Stop,
}

public sealed class ExtraStep
{
    private ExtraStep(ExtraStepKind kind, string? reason)
    {
        Kind = kind;
        Reason = reason;
    }

    public static readonly ExtraStep Done = new ExtraStep(ExtraStepKind.Done, null);

    /// <summary>넣었지만 사람이 한 번 볼 것이 있다.</summary>
    public static ExtraStep DoneWith(string reason) => new ExtraStep(ExtraStepKind.Done, reason);

    public static ExtraStep Skip(string reason) => new ExtraStep(ExtraStepKind.Skip, reason);

    public static ExtraStep Stop(string reason) => new ExtraStep(ExtraStepKind.Stop, reason);

    public ExtraStepKind Kind { get; }
    public string? Reason { get; }
}

/// <summary>특정내역 창 · 상병 표 · [저장]의 화면 경계. 윈도우에서는 Precheck.Windows.ChartExtras, 시험에서는 가짜. 부르기 전에 ExtrasRunner가 환자를 다시 확인한다.</summary>
public interface IChartExtras
{
    /// <summary>비트에 특정내역 창이 떠 있는가. 읽기만 한다(AC-18507.4).</summary>
    bool NoteWindowOpen();

    /// <summary>처방 표에서 그 코드 줄을 우클릭해 특정내역 창을 열고 글을 넣어 [추가] · [종료]를 누른다(REQ-18507).</summary>
    /// <param name="samePatient">지금 화면이 그 환자 · 그 진료일인가. 창이 뜬 뒤(그동안 비트는 환자를 바꿀 수 없다)와 [추가] 바로 앞에 묻는다.</param>
    ExtraStep EnterNote(string code, string text, string? existing, Func<bool> samePatient);

    /// <summary>상병 표의 빈 줄에 코드를 차례로 친다. [저장]은 누르지 않는다(AC-18508.1).</summary>
    /// <param name="stored">비트에 저장된 상병 모두. 표가 이것과 다르면 치지 않는다.</param>
    ExtraStep TypeDx(IReadOnlyList<string> codes, IReadOnlyList<string> stored, Func<bool> samePatient);

    /// <summary>외래진료실 [저장]을 누르고 정해 둔 두 창에만 [아니요]를 누른다(AC-18508.2).</summary>
    /// <param name="samePatient">[저장] 바로 앞에 묻는다.</param>
    ExtraStep SaveChart(Func<bool> samePatient);
}

/// <summary>특정내역 · 상병도 넣을 수 있는 비트 화면(UChartAutomation).</summary>
public interface IHasChartExtras
{
    IChartExtras Extras { get; }
}
