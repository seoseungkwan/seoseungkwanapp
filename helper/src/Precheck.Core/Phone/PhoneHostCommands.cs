using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using Precheck.Core.Protocol;

namespace Precheck.Core.Phone;

/// <summary>카드(phone.host)에 주는 phase(spec phone-always design.md 3절).</summary>
public static class PhoneHostPhase
{
    public const string Off = "off";

    /// <summary>로그인할 창을 열었거나 여는 중.</summary>
    public const string Login = "login";

    /// <summary>화면 없는 쪽을 켜는 중(켬 · 새벽 새로 켜기 · 처음 죽은 뒤).</summary>
    public const string Starting = "starting";

    public const string Up = "up";

    /// <summary>로그인이 필요하거나 이어 주는 쪽이 멈췄다.</summary>
    public const string Lost = "lost";
}

/// <summary>phone.host의 답.</summary>
public sealed class PhoneHostView
{
    public PhoneHostView(bool on, string phase, HostSay? say, int? age, string? code)
    {
        On = on;
        Phase = phase ?? throw new ArgumentNullException(nameof(phase));
        Say = say;
        Age = age;
        Code = code;
    }

    public bool On { get; }
    public string Phase { get; }

    /// <summary>이어 주는 쪽의 마지막 알림. 없으면 null.</summary>
    public HostSay? Say { get; }

    /// <summary>그 알림을 받은 지 지난 초.</summary>
    public int? Age { get; }

    /// <summary>늘 연결을 켜지 못한 까닭(E-PHONE-HOST) 또는 null.</summary>
    public string? Code { get; }
}

/// <summary>이어 주는 쪽에 시키는 일 하나.</summary>
public sealed class HostOrder
{
    public const string Pair = "pair";
    public const string CancelPair = "cancelPair";
    public const string Unpair = "unpair";
    public const string Stop = "stop";
    public const string Close = "close";
    public const string SignOut = "signOut";

    public HostOrder(string kind, string? link = null)
    {
        Kind = kind ?? throw new ArgumentNullException(nameof(kind));
        if ((kind == Unpair) != (link != null)) throw new ArgumentException("짝 번호는 끊기에만 있다", nameof(link));
        Link = link;
    }

    public string Kind { get; }
    public string? Link { get; }
}

/// <summary>phone.hostSay의 답: 보이는 창으로 열었나와 시킨 일(차례대로, 한 번만).</summary>
public sealed class PhoneHostReply
{
    public PhoneHostReply(bool window, IReadOnlyList<HostOrder> orders)
    {
        Window = window;
        Orders = orders ?? throw new ArgumentNullException(nameof(orders));
    }

    public bool Window { get; }
    public IReadOnlyList<HostOrder> Orders { get; }
}

/// <summary>늘 연결을 맡은 쪽(Precheck.Windows PhoneHostAgent). 시험은 가짜를 넣는다.</summary>
public interface IPhoneHost
{
    /// <summary>카드가 시킨 일(state · on · login · cancelLogin · close · pair · cancelPair · unpair · stop)을 하고 지금 상태를 준다.</summary>
    PhoneHostView Do(string what, string? link);

    /// <summary>폰 자리 seat의 쪽이 알린 것을 받고 시킨 일을 준다.</summary>
    PhoneHostReply Say(object seat, bool loggedIn, HostSay say);

    /// <summary>그 폰 자리가 지금 짝을 지어도 되나. 거짓이면 떠 있는 짝 숫자 창을 닫는다(카드의 [취소] · 끄는 중 · 옛 브라우저).</summary>
    bool MayPair(object seat);

    /// <summary>카드의 [멈추기]를 눌렀고 그 자리의 쪽은 아직 못 받았나: 넣는 동안 쪽은 다음 소식을 보내지 못하므로 도는 묶음이 바로 본다(AC-19704.2).</summary>
    bool MustStop(object seat);
}

/// <summary>
/// phone.host(사람 자리에서만) · phone.hostSay(폰 자리에서만) 처리기(spec phone-always AC-19704.3). 둘 다 환자 자료가 아니고 답은 result 하나다.
/// 확장으로 이은 도우미(네이티브 모드)는 전용 브라우저를 켜지 않으므로 host가 null이고 두 명령 다 모르는 명령으로 답한다.
/// </summary>
public static class PhoneHostCommands
{
    public const string HostName = "phone.host";
    public const string SayName = "phone.hostSay";

    /// <param name="seat">이 연결이 앉은 폰 자리의 표(HostSignal.PhoneSeat). 사람 자리면 null.</param>
    public static void Register(Dispatcher dispatcher, IPhoneHost? host, object? seat)
    {
        if (dispatcher == null) throw new ArgumentNullException(nameof(dispatcher));

        dispatcher.Register(HostName, (request, sink) =>
        {
            if (host == null) throw new HelperException(ErrorCodes.UnknownCommand);
            if (seat != null) throw new HelperException(ErrorCodes.Rejected);
            var what = Text(request.Args, "do");
            var link = request.Args.TryGetProperty("link", out _) ? Text(request.Args, "link") : null;
            if (what == HostOrder.Unpair && !PhoneKeys.IsLink(link)) throw new HelperException(ErrorCodes.BadMessage);
            var view = host.Do(what, what == HostOrder.Unpair ? link : null);
            sink.Send(Envelope.Result(request.Id, new { on = view.On, phase = view.Phase, say = view.Say?.Json, age = view.Age, code = view.Code }));
        });
        dispatcher.Register(SayName, (request, sink) =>
        {
            if (host == null) throw new HelperException(ErrorCodes.UnknownCommand);
            if (seat == null) throw new HelperException(ErrorCodes.Rejected);
            var say = HostSay.Read(request.Args.GetProperty("say"));
            var reply = host.Say(seat, Text(request.Args, "login") == "ok", say);
            sink.Send(Envelope.Result(request.Id, new Dictionary<string, object>
            {
                ["window"] = reply.Window,
                ["do"] = reply.Orders.Select(order => order.Link == null ? (object)new { k = order.Kind } : new { k = order.Kind, link = order.Link }).ToList(),
            }));
        });
    }

    private static string Text(JsonElement args, string name) =>
        args.TryGetProperty(name, out var value) && Envelope.TryGetString(value, out var text) ? text : throw new HelperException(ErrorCodes.BadMessage);
}
