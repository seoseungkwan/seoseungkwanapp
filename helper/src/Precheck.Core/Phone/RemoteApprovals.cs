using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using Precheck.Core.Input;
using Precheck.Core.Protocol;

namespace Precheck.Core.Phone;

/// <summary>
/// bit.input의 선택 칸 remote(spec phone-memo design.md 6-1): 폰이 서명한 승인과 이 묶음의 자리.
/// all = 폰에서 켠 사람의 짝 글 전부(서명 대상), from = 이 묶음 앞에 보낸 사람 수, of = 폰 묶음 전체 사람 수.
/// </summary>
public sealed class RemoteRequest
{
    public RemoteRequest(string link, string at, string nonce, string sig, IReadOnlyList<string> all, int from, int of)
    {
        Link = link;
        At = at;
        Nonce = nonce;
        Sig = sig;
        All = all;
        From = from;
        Of = of;
    }

    public string Link { get; }

    /// <summary>폰 시계 ms 정수 글자(서명 글에 그대로 든다).</summary>
    public string At { get; }

    public string Nonce { get; }
    public string Sig { get; }
    public IReadOnlyList<string> All { get; }
    public int From { get; }
    public int Of { get; }

    /// <summary>payload의 remote 칸을 읽는다. 없으면 null. 모양은 명령 표가 이미 봤고, 여기서는 꺼낼 수 없으면 E-HELPER-BAD-MESSAGE다.</summary>
    public static RemoteRequest? Read(JsonElement args, string requestId)
    {
        if (args.ValueKind != JsonValueKind.Object || !args.TryGetProperty("remote", out var remote)) return null;
        if (remote.ValueKind != JsonValueKind.Object) throw new ProtocolException(ErrorCodes.BadMessage, requestId);
        var all = new List<string>();
        if (!remote.TryGetProperty("all", out var array) || array.ValueKind != JsonValueKind.Array) throw new ProtocolException(ErrorCodes.BadMessage, requestId);
        foreach (var pair in array.EnumerateArray())
        {
            if (!Envelope.TryGetString(pair, out var text)) throw new ProtocolException(ErrorCodes.BadMessage, requestId);
            all.Add(text);
        }
        return new RemoteRequest(Text(remote, "link", requestId), Text(remote, "at", requestId), Text(remote, "nonce", requestId), Text(remote, "sig", requestId),
            all, Number(remote, "from", requestId), Number(remote, "of", requestId));
    }

    private static string Text(JsonElement obj, string name, string requestId) =>
        obj.TryGetProperty(name, out var value) && Envelope.TryGetString(value, out var text) ? text : throw new ProtocolException(ErrorCodes.BadMessage, requestId);

    private static int Number(JsonElement obj, string name, string requestId) =>
        obj.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out var number)
            ? number
            : throw new ProtocolException(ErrorCodes.BadMessage, requestId);
}

/// <summary>
/// 폰 묶음 승인 검사(spec phone-memo REQ-19110, design.md 2-5 · 6-2)와 ERP 채우기 승인 검사(CheckErp, spec phone-erp AC-19403.4). 도우미 프로세스마다 하나다(창구 모드는 연결이 바뀌어도 같은 것).
/// - 짝: 저장된 짝(PhoneLinkStore)이 없으면 E-PHONE-NOT-PAIRED. 짝지은 때의 기관기호가 지금 등록(institution)과 다르면(다른 병원으로 다시 등록함)
///   서명을 보기 전에 그 짝을 지우고 E-PHONE-NOT-PAIRED다(AC-19105.5).
/// - 서명: 저장된 서명 열쇠로 (짝 id · 등록 기관기호 · at · nonce · all)을 확인한다. 틀리면 E-PHONE-SIGN.
/// - 때: 새 승인(at · nonce가 지금 승인과 다름)은 PC 시계와 10분 안이고 그 짝에서 앞서 받은 승인 때(파일 · 메모리)보다 늦어야 한다.
///   같은 승인의 다음 묶음은 때를 다시 보지 않고 받는다(프로세스 메모리에 있는 동안만). 바로 다음 묶음(from = 이미 받은 사람 수)이고 승인이 닫히지 않았을 때만이다:
///   처리기는 묶음이 멈추거나 · 실패하거나 · 마지막 묶음이면 Close로 닫는다. 닫힌 승인 · 다른 자리의 묶음은 새 승인으로 보아 때에서 막힌다(E-PHONE-SIGN).
/// - 목록 · 다시 쓰기: 묶음의 사람마다 짝 글이 all에 있어야 하고, 같은 승인으로 이미 받은 사람(내원 열쇠 해시)을 또 받지 않는다.
/// 모두 맞을 때만 받은 사람과 승인 때를 남긴다(승인 때는 파일에도). 하나라도 틀리면 아무것도 남기지 않는다.
/// </summary>
public sealed class RemoteApprovals
{
    /// <summary>새 승인의 때와 PC 시계가 다를 수 있는 끝(AC-19110.2).</summary>
    public static readonly TimeSpan MaxSkew = TimeSpan.FromMinutes(10);

    private readonly PhoneLinkStore links;
    private readonly Func<DateTimeOffset> now;
    private readonly object gate = new object();
    private readonly Dictionary<string, Current> current = new Dictionary<string, Current>(StringComparer.Ordinal);

    public RemoteApprovals(PhoneLinkStore links, Func<DateTimeOffset>? now = null)
    {
        this.links = links ?? throw new ArgumentNullException(nameof(links));
        this.now = now ?? (() => DateTimeOffset.UtcNow);
    }

    /// <summary>
    /// 폰 묶음 줄 칸 검사(AC-19110.3): PC에서만 정하는 칸(checkedByHand)이 있거나 묶음 자리가 맞지 않으면 E-HELPER-BAD-MESSAGE.
    /// replaces · appends는 내용 해시(ItemHash)에 들어 승인 목록과 맞춰 본다: 폰에서 본 비트 글일 때만 받는다.
    /// 잠금 · 등록 확인보다 먼저 부른다.
    /// </summary>
    public static void CheckItems(RemoteRequest remote, IReadOnlyList<InputItem> items)
    {
        if (remote == null) throw new ArgumentNullException(nameof(remote));
        if (items == null) throw new ArgumentNullException(nameof(items));
        if (items.Any(item => item.CheckedByHand)) throw new HelperException(ErrorCodes.BadMessage);
        if (remote.From < 0 || remote.Of < 1 || remote.Of > remote.All.Count || remote.From + items.Count > remote.Of) throw new HelperException(ErrorCodes.BadMessage);
    }

    /// <summary>
    /// 승인을 확인하고 받는다. institution은 이 PC 등록 기관기호다(처리기가 등록 확인 관문 HospitalGate에서 읽어 비트와 맞춰 본 등록, bit.check와 같은 등록 파일).
    /// 아무도 열기 전에 부른다.
    /// </summary>
    public void Check(RemoteRequest remote, string institution, IReadOnlyList<InputItem> items)
    {
        CheckItems(remote, items);
        if (institution == null) throw new ArgumentNullException(nameof(institution));
        if (!long.TryParse(remote.At, NumberStyles.None, CultureInfo.InvariantCulture, out var at)) throw new HelperException(ErrorCodes.BadMessage);

        lock (gate)
        {
            var link = Paired(remote.Link, institution);
            var text = RemoteSignature.Text(link.Link, institution, remote.At, remote.Nonce, remote.All);
            if (!RemoteSignature.Verify(link.SignKey, text, remote.Sig)) throw new HelperException(PhoneErrors.Sign);

            current.TryGetValue(link.Link, out var held);
            var same = held != null && !held.Closed && held.At == at && string.Equals(held.Nonce, remote.Nonce, StringComparison.Ordinal) && string.Equals(held.Text, text, StringComparison.Ordinal)
                && string.Equals(held.SignKey, link.SignKey, StringComparison.Ordinal) && remote.From == held.Accepted.Count;
            if (!same) RequireFresh(link, held, at);

            var all = new HashSet<string>(remote.All, StringComparer.Ordinal);
            var accepted = same ? held!.Accepted : new HashSet<string>(StringComparer.Ordinal);
            var people = new HashSet<string>(StringComparer.Ordinal);
            foreach (var item in items)
            {
                var pair = ItemHash.Pair(item);
                var person = pair.Substring(0, 64);
                if (!all.Contains(pair) || accepted.Contains(person) || !people.Add(person)) throw new HelperException(PhoneErrors.Sign);
            }

            if (!same)
            {
                // 파일에 먼저 남긴다: 남기지 못하면(E-STORE-FAILED) 이 승인으로 아무도 열지 않는다
                links.MarkApproved(link.Link, at);
                held = new Current(at, remote.Nonce, text, link.SignKey, accepted);
                current[link.Link] = held;
            }
            foreach (var person in people) accepted.Add(person);
        }
    }

    /// <summary>
    /// ERP 채우기 승인(spec phone-erp AC-19403.4)을 확인하고 받는다. 짝 · 병원 · 때는 청구메모와 같은 규칙이고(때 칸도 하나라 서로 늦어지기만 한다), 서명 글의 머리가 달라
    /// 서로 바꿔 쓸 수 없다. 승인 하나는 쪽지 하나 · 한 번이다. 진행 중인 청구메모 묶음은 건드리지 않는다.
    /// </summary>
    /// <param name="link">짝 id.</param>
    /// <param name="at">폰 시계 ms 정수 글자.</param>
    /// <param name="nonce">한 번 값.</param>
    /// <param name="sig">폰 서명.</param>
    /// <param name="jobText">폰이 보고 서명한 쪽지 글. 받은 글자 그대로여야 한다(다시 쓴 글이 아니다).</param>
    /// <param name="institution">이 PC 등록 기관기호.</param>
    /// <param name="ready">다 맞은 뒤, 때를 파일에 남기기 바로 앞에 부른다. 던지면 이 승인을 쓰지 않은 것으로 둔다(창이 바쁨 등).</param>
    public void CheckErp(string link, string at, string nonce, string sig, string jobText, string institution, Action? ready = null)
    {
        if (institution == null) throw new ArgumentNullException(nameof(institution));
        if (!long.TryParse(at, NumberStyles.None, CultureInfo.InvariantCulture, out var when)) throw new HelperException(ErrorCodes.BadMessage);

        lock (gate)
        {
            var pair = Paired(link, institution);
            if (!RemoteSignature.Verify(pair.SignKey, RemoteSignature.ErpText(pair.Link, institution, at, nonce, jobText), sig)) throw new HelperException(PhoneErrors.Sign);
            current.TryGetValue(pair.Link, out var held);
            RequireFresh(pair, held, when);
            ready?.Invoke();
            // 창을 열기 전에 파일에 남긴다: 남기지 못하면(E-STORE-FAILED · 그새 끊은 짝) 열지 않는다
            if (!links.MarkApproved(pair.Link, when)) throw new HelperException(PhoneErrors.NotPaired);
        }
    }

    /// <summary>저장된 짝(gate 안에서 부른다). 없으면 E-PHONE-NOT-PAIRED.</summary>
    private PhoneLink Paired(string id, string institution)
    {
        var link = links.Find(id) ?? throw new HelperException(PhoneErrors.NotPaired);
        if (link.BelongsTo(institution)) return link;
        // 옛 등록(다른 병원)에서 지은 짝: 이 등록으로는 받지 않고 지운다(AC-19105.5). 이미 쓸 수 없는 짝이라 서명을 보지 않는다
        Forget(link.Link);
        throw new HelperException(PhoneErrors.NotPaired);
    }

    /// <summary>새 승인의 때(gate 안에서 부른다): PC 시계와 10분 안이고 그 짝에서 앞서 받은 승인 때(파일 · 메모리)보다 늦다. 아니면 E-PHONE-SIGN.</summary>
    private void RequireFresh(PhoneLink link, Current? held, long at)
    {
        var skew = Math.Abs(now().ToUnixTimeMilliseconds() - at);
        if (skew > (long)MaxSkew.TotalMilliseconds) throw new HelperException(PhoneErrors.Sign);
        var last = Math.Max(link.LastAt ?? long.MinValue, held != null && held.SignKey == link.SignKey ? held.At : long.MinValue);
        if (at <= last) throw new HelperException(PhoneErrors.Sign);
    }

    /// <summary>
    /// 받은 승인을 닫는다(AC-19110.2 · AC-19111.3): 처리기가 Check를 지난 묶음이 멈췄거나 · 실패했거나 · 마지막 묶음이었을 때 부른다.
    /// 닫힌 승인으로는 더 받지 않는다(그 때는 그대로 남아 새 승인은 이보다 늦어야 한다). 그 짝에 다른 승인이 들어와 있으면 그대로 둔다.
    /// </summary>
    public void Close(RemoteRequest remote)
    {
        if (remote == null) throw new ArgumentNullException(nameof(remote));
        if (!long.TryParse(remote.At, NumberStyles.None, CultureInfo.InvariantCulture, out var at)) return;
        lock (gate)
        {
            if (current.TryGetValue(remote.Link, out var held) && held.At == at && string.Equals(held.Nonce, remote.Nonce, StringComparison.Ordinal)) held.Closed = true;
        }
    }

    /// <summary>짝과 그 짝의 승인 상태를 지운다(gate 안에서 부른다). 파일에서 지우지 못해도(E-STORE-FAILED) 그 짝은 기관기호가 달라 계속 거절된다.</summary>
    private void Forget(string link)
    {
        current.Remove(link);
        try
        {
            links.Remove(link);
        }
        catch (HelperException)
        {
            // 거절은 그대로다: 다음 승인 때 다시 지워 본다
        }
    }

    private sealed class Current
    {
        public Current(long at, string nonce, string text, string signKey, HashSet<string> accepted)
        {
            At = at;
            Nonce = nonce;
            Text = text;
            SignKey = signKey;
            Accepted = accepted;
        }

        public long At { get; }
        public string Nonce { get; }
        public string Text { get; }
        public string SignKey { get; }
        public HashSet<string> Accepted { get; }

        /// <summary>묶음이 멈추거나 · 실패하거나 · 다 끝나 이 승인으로 더 받지 않는다.</summary>
        public bool Closed { get; set; }
    }
}
