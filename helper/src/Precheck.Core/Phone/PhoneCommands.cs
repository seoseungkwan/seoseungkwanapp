using System;
using System.Linq;
using System.Text.Json;
using Precheck.Core.Protocol;

namespace Precheck.Core.Phone;

/// <summary>
/// 짝 창(spec phone-memo design.md 6-3): 그 PC에 맨 위로 뜨는 창. [연결]을 눌러야만 참이고 [취소] · 창 닫기 · 시간 지남 · closeRequested면 거짓.
/// 윈도 쪽은 Precheck.Windows.PhonePairWindow.
/// </summary>
public interface IPhonePairWindow
{
    /// <param name="code">보일 짝 숫자("888 517").</param>
    /// <param name="label">폰이 알린 이름(1~20자).</param>
    bool Ask(string code, string label, TimeSpan timeout, Func<bool> closeRequested);
}

/// <summary>짝 명령 부품 한 벌. 도우미는 DPAPI 파일 · 윈도 창 · 등록 파일을, 시험은 가짜를 넣는다.</summary>
public sealed class PhoneServices
{
    /// <param name="institution">
    /// 지금 이 PC 도우미에 등록된 기관기호(spec phone-memo AC-19105.5). 등록이 없거나 읽지 못하면 null.
    /// 도우미는 bit.check · 등록 확인과 같은 등록 파일(registration.dat)을 읽는다(Precheck.Helper/Commands/HelperServices.RegisteredInstitution).
    /// </param>
    /// <param name="closeRequested">짝 창을 닫아야 하는가(도우미 연결이 끝남). 없으면 늘 거짓.</param>
    /// <param name="now">짝지은 때를 적을 시계. 없으면 지금(UTC).</param>
    public PhoneServices(PhoneLinkStore links, IPhonePairWindow window, Func<string?> institution, Func<bool>? closeRequested = null, Func<DateTimeOffset>? now = null)
    {
        Links = links ?? throw new ArgumentNullException(nameof(links));
        Window = window ?? throw new ArgumentNullException(nameof(window));
        Institution = institution ?? throw new ArgumentNullException(nameof(institution));
        CloseRequested = closeRequested ?? (() => false);
        Now = now ?? (() => DateTimeOffset.UtcNow);
    }

    public PhoneLinkStore Links { get; }
    public IPhonePairWindow Window { get; }

    /// <summary>지금 등록 기관기호를 읽는다(등록이 없으면 null). 부를 때마다 다시 읽는다.</summary>
    public Func<string?> Institution { get; }
    public Func<bool> CloseRequested { get; }
    public Func<DateTimeOffset> Now { get; }
}

/// <summary>
/// 폰 짝 명령(spec phone-memo REQ-19105, design.md 6-1 · 6-2). 모두 환자 자료가 아니고 답은 result 하나다.
/// - phone.pair: 열쇠 · PC 한 번 값 모양을 다시 보고(틀리면 창 없이 E-HELPER-BAD-MESSAGE), 이 PC에 등록이 없으면 창 없이 E-PHONE-NOT-PAIRED(AC-19105.5).
///   짝 숫자를 스스로 셈해(design.md 2-2) 창(5분)을 띄운다. [연결]이면 짝을 지금 등록 기관기호와 함께 저장하고 {paired:true}, 아니면 아무것도 저장하지 않고 {paired:false}.
/// - phone.off: 그 짝을 지운다(없어도 {ok:true}).
/// - phone.links: 지금 등록과 같은 기관기호로 지은 짝의 id · 이름 · 짝지은 때만 준다(서명 열쇠 · 승인 때 · 기관기호는 내지 않는다).
///   다른 병원으로 다시 등록했으면 옛 짝은 나오지 않는다(AC-19105.5, 지우지는 않음).
/// </summary>
public static class PhoneCommands
{
    public const string PairName = "phone.pair";
    public const string OffName = "phone.off";
    public const string LinksName = "phone.links";

    /// <summary>짝 창이 기다리는 시간.</summary>
    public static readonly TimeSpan PairTimeout = TimeSpan.FromMinutes(5);

    public static void Register(Dispatcher dispatcher, PhoneServices services)
    {
        if (dispatcher == null) throw new ArgumentNullException(nameof(dispatcher));
        if (services == null) throw new ArgumentNullException(nameof(services));
        dispatcher.Register(PairName, (request, sink) => sink.Send(Envelope.Result(request.Id, new { paired = Pair(request.Args, services) })));
        dispatcher.Register(OffName, (request, sink) =>
        {
            services.Links.Remove(Link(request.Args));
            sink.Send(Envelope.Result(request.Id, new { ok = true }));
        });
        dispatcher.Register(LinksName, (request, sink) =>
        {
            var institution = services.Institution();
            sink.Send(Envelope.Result(request.Id, new
            {
                links = services.Links.Load().Where(link => link.BelongsTo(institution))
                    .Select(link => new { link = link.Link, label = link.Label, pairedAt = link.PairedAtText }).ToList(),
            }));
        });
    }

    private static bool Pair(JsonElement args, PhoneServices services)
    {
        var link = Link(args);
        var pcKey = Key(args, "pcKey");
        var phoneKey = Key(args, "phoneKey");
        var signKey = Key(args, "signKey");
        var pcNonce = Nonce(args);
        var label = Text(args, "label");
        if (label.Length == 0 || label.Length > 20 || label.Any(char.IsControl)) throw new HelperException(ErrorCodes.BadMessage);
        // 이 PC에 등록이 없으면(기관기호 없음 포함) 짓지 않는다: 어느 병원의 짝인지 적을 수 없다(AC-19105.5)
        var institution = services.Institution();
        if (institution == null || !PhoneLink.IsInstitution(institution)) throw new HelperException(PhoneErrors.NotPaired);

        var code = PairCode.Format(PairCode.Compute(link, pcKey, phoneKey, signKey, pcNonce));
        if (!services.Window.Ask(code, label, PairTimeout, services.CloseRequested)) return false;
        // 창이 떠 있는 동안 연결이 끝났으면 [연결]을 눌렀어도 짓지 않는다(웹은 답을 받지 못해 짝을 지운다)
        if (services.CloseRequested()) return false;
        services.Links.Save(new PhoneLink(link, signKey, label, services.Now(), institution));
        return true;
    }

    private static string Link(JsonElement args)
    {
        var link = Text(args, "link");
        return PhoneKeys.IsLink(link) ? link : throw new HelperException(ErrorCodes.BadMessage);
    }

    private static string Key(JsonElement args, string name)
    {
        var key = Text(args, name);
        return PhoneKeys.IsKey(key) ? key : throw new HelperException(ErrorCodes.BadMessage);
    }

    private static string Nonce(JsonElement args)
    {
        var nonce = Text(args, "pcNonce");
        return PhoneKeys.IsNonce(nonce) ? nonce : throw new HelperException(ErrorCodes.BadMessage);
    }

    private static string Text(JsonElement args, string name) =>
        args.ValueKind == JsonValueKind.Object && args.TryGetProperty(name, out var value) && Envelope.TryGetString(value, out var text)
            ? text
            : throw new HelperException(ErrorCodes.BadMessage);
}
