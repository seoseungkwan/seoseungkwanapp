using System;
using System.Text.Json.Nodes;
using ErpAuto.Core.Contracts;
using Precheck.Core.Input;
using Precheck.Core.Phone;
using Precheck.Core.Protocol;

namespace ErpAuto.Tray.Run.Door;

/// <summary>
/// 폰 자리 하나의 명령들(spec phone-erp-uis AC-20002.1, design.md 2절): 도우미가 켠 브라우저의 /uis-phone이 붙는 자리.
/// hello · uis.pair와 <see cref="Only"/>만 받고 그 밖은 모두 거절한다. 사람 자리의 '쓰는 중' · 모으던 저장 조각은 건드리지 않는다.
/// 폰 짝 · 늘 연결 명령은 비트 도우미의 것(PhoneCommands · PhoneHostCommands)을 그대로 붙인다
/// </summary>
internal sealed class PhoneSeat
{
    /// <summary>폰 자리에서만 되는 명령</summary>
    public static readonly string[] Only =
    {
        PhoneCommands.PairName, PhoneCommands.OffName, PhoneCommands.LinksName, PhoneHostCommands.SayName,
        "uis.phone.nums", "uis.phone.state", "uis.phone.sheet", "uis.phone.drop", "uis.phone.stop", "uis.phone.fill",
    };

    private static readonly JsonObject Nothing = new();

    private readonly DoorParts parts;
    private readonly Dispatcher dispatcher;
    private readonly PhoneErp phone;
    private readonly PhoneLinkStore links;
    private readonly IPhoneHost host;
    private readonly object seat;
    private readonly HostSignal signal;
    /// <summary>이 연결이 못 쓰는 까닭. null = 이 PC의 짝과 같은 병원</summary>
    private string? refusal = DoorErrors.NotPaired;
    private int stamp;

    public PhoneSeat(DoorParts parts, Dispatcher dispatcher, PhoneErp phone, PhoneLinkStore links, IPhoneHost host, object seat, HostSignal signal)
    {
        this.parts = parts;
        this.dispatcher = dispatcher;
        this.phone = phone;
        this.links = links;
        this.host = host;
        this.seat = seat;
        this.signal = signal;
    }

    /// <summary>이 자리에서 안 되는 명령</summary>
    public static void Refuse(Dispatcher dispatcher, string name) => dispatcher.Register(name, (_, _) => throw new HelperException(ErrorCodes.Rejected));

    public void Register(CommandTable table)
    {
        foreach (var name in table.Names) Refuse(dispatcher, name);
        Hello.Register(dispatcher, table, HelloMode.Direct, version: TrayState.ProductVersion);
        dispatcher.Register("uis.pair", (r, sink) =>
        {
            Compare(Text(r, "clinic"));
            sink.Send(Envelope.Result(r.Id, new JsonObject { ["paired"] = true }));
        });
        PhoneCommands.Register(dispatcher, new PhoneServices(links, parts.PairWindow, () =>
        {
            Check();
            return phone.Institution;
        }, MustClosePairing, () => parts.Now()));
        PhoneHostCommands.Register(dispatcher, host, seat);

        On("uis.phone.nums", r => new JsonObject { ["id"] = phone.Nums(Text(r, "from"), Text(r, "to"), Text(r, "hospital")) });
        On("uis.phone.state", _ => phone.State());
        On("uis.phone.sheet", r => phone.SheetOf(Text(r, "id")));
        On("uis.phone.drop", r => { phone.Drop(Text(r, "id")); return Nothing; });
        On("uis.phone.stop", r => { phone.Stop(Text(r, "id")); return Nothing; });
        On("uis.phone.fill", r =>
        {
            phone.Fill(Text(r, "h"), Text(r, "link"), Text(r, "at"), Text(r, "nonce"), Text(r, "sig"));
            return new JsonObject { ["started"] = true };
        });
    }

    /// <summary>이미 맺은 병원과 견주기만 한다: 없으면 새로 짓지 않고, 다르면 거절한다(AC-20001.5)</summary>
    private void Compare(string clinic)
    {
        stamp = parts.Store.Stamp;
        refusal = parts.Store.Clinic == clinic ? null : DoorErrors.OtherClinic;
        if (refusal != null) throw new HelperException(refusal);
    }

    private void Check()
    {
        if (refusal == null && stamp != parts.Store.Stamp) refusal = DoorErrors.NotPaired;
        if (refusal != null) throw new HelperException(refusal);
    }

    /// <summary>짝 숫자 창을 닫을 때인가: 연결이 끊겼거나, 카드에서 [취소] · [늘 연결 끄기]를 눌렀거나, [병원 연결 지우기]를 했다</summary>
    private bool MustClosePairing() => signal.StdinClosed || signal.ConnectionLost || !host.MayPair(seat) || stamp != parts.Store.Stamp;

    private void On(string cmd, Func<Request, JsonObject> run) => dispatcher.Register(cmd, (r, sink) =>
    {
        Check();
        sink.Send(Envelope.Result(r.Id, run(r)));
    });

    private static string Text(Request r, string name) => r.Args.GetProperty(name).GetString()!;
}

/// <summary>사람 자리의 [폰으로 ERP 채우기] 카드가 부르는 늘 연결. 끄면 폰이 시킨 것도 멈추고 받은 숫자를 잊는다(AC-20001.4)</summary>
internal sealed class PhoneCard : IPhoneHost
{
    private readonly IPhoneHost host;
    private readonly PhoneErp phone;

    public PhoneCard(IPhoneHost host, PhoneErp phone)
    {
        this.host = host;
        this.phone = phone;
    }

    /// <summary>시키기 앞에 부른다(그 연결이 짝을 맺었나). 아니면 던진다</summary>
    public Action<string> Asked { get; set; } = _ => { };

    public PhoneHostView Do(string what, string? link)
    {
        Asked(what);
        var view = host.Do(what, link);
        if (what == "close") phone.Forget();
        return view;
    }

    public PhoneHostReply Say(object seat, bool loggedIn, HostSay say) => host.Say(seat, loggedIn, say);

    public bool MayPair(object seat) => host.MayPair(seat);

    public bool MustStop(object seat) => host.MustStop(seat);
}
