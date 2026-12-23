using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using Precheck.Core.Bit;
using Precheck.Core.Input;
using Precheck.Core.Phone;
using Precheck.Core.Tests.Bit;
using Precheck.Core.Tests.Input;
using Xunit;

namespace Precheck.Core.Tests.Phone;

/// <summary>폰이 서명한 승인 하나(design.md 2-5).</summary>
internal sealed class Approval
{
    public Approval(string link, long at, string nonce, string sig, IReadOnlyList<string> all)
    {
        Link = link;
        At = at;
        Nonce = nonce;
        Sig = sig;
        All = all;
    }

    public string Link { get; }
    public long At { get; }
    public string Nonce { get; }
    public string Sig { get; }
    public IReadOnlyList<string> All { get; }
}

/// <summary>bit.input 처리기(진짜 작업 저장 · 비교, WiringRig) + 짝 저장 파일 + 폰 서명기 + 시계.</summary>
internal sealed class RemoteRig : IDisposable
{
    public const string Link = PhoneCryptoTests.Link;
    public const long Start = 1766400000000;

    private int nonces;

    public RemoteRig()
    {
        Now = DateTimeOffset.FromUnixTimeMilliseconds(Start);
        Phone.Links.Save(new PhoneLink(Link, Signer.PublicKey, "Android 폰", Now.AddDays(-1), Synthetic.Institution));
        Approvals = NewApprovals();
        Input.Phone = Approvals;
        // 비트 내원 줄(차트번호 · 내원일 · 보험): 적어 둔 내원번호는 그 줄, 아니면 보낸 줄 그대로인 맞는 내원이다
        Input.Bit.Session.Answer(Sql.ExtraVisitSql, args =>
        {
            var visit = ((string)args["@visit"]!).TrimStart();
            VisitReads.Add(visit);
            if (BitVisits.TryGetValue(visit, out var row)) return row == null ? new List<object?[]>() : new List<object?[]> { row };
            return Input.Current.Where(item => item.VisitKey == visit).Take(1)
                .Select(item => new object?[] { item.Chart, item.Date.Replace("-", ""), "00" }).ToList();
        });
    }

    /// <summary>폰 묶음 사람: 내원 열쇠가 비트 내원번호 모양(숫자)이다. 차트번호 · 이름 · 날짜 · 메모는 Sample.Item(n)과 같다.</summary>
    public static InputItem Person(int n, string? memo = null) =>
        Sample.Item(n, memo: memo, visitKey: (700000 + n).ToString(CultureInfo.InvariantCulture));

    public static List<InputItem> People(int count) => Enumerable.Range(1, count).Select(n => Person(n)).ToList();

    /// <summary>내원번호 → 비트에서 읽힐 내원 줄(차트번호, yyyyMMdd, 보험). null이면 줄이 없다. 적지 않은 내원번호는 보낸 줄과 맞는 내원이다.</summary>
    public Dictionary<string, object?[]?> BitVisits { get; } = new Dictionary<string, object?[]?>(StringComparer.Ordinal);

    /// <summary>내원 확인 SQL(Sql.ExtraVisitSql)이 받은 내원번호(앞 빈칸 뗀 것).</summary>
    public List<string> VisitReads { get; } = new List<string>();

    public WiringRig Input { get; } = new WiringRig();
    public PhoneRig Phone { get; } = new PhoneRig();
    public PhoneSigner Signer { get; } = PhoneSigner.Create();
    public DateTimeOffset Now { get; set; }
    public RemoteApprovals Approvals { get; private set; }

    /// <summary>프로세스를 새로 띄운 것과 같다: 메모리의 승인은 잊고 파일의 마지막 승인 때만 남는다.</summary>
    public void Restart()
    {
        Approvals = NewApprovals();
        Input.Phone = Approvals;
    }

    private RemoteApprovals NewApprovals() => new RemoteApprovals(Phone.Links, () => Now);

    public string NextNonce() => Convert.ToBase64String(BitConverter.GetBytes((long)++nonces).Concat(new byte[8]).ToArray());

    public Approval Approve(IEnumerable<InputItem> everyone, long? at = null, string? nonce = null, string institution = Synthetic.Institution, string link = Link, PhoneSigner? signer = null)
    {
        var all = everyone.Select(ItemHash.Pair).ToList();
        var when = at ?? Now.ToUnixTimeMilliseconds();
        var once = nonce ?? NextNonce();
        return new Approval(link, when, once, (signer ?? Signer).Approve(link, institution, when, once, all), all);
    }

    /// <summary>폰 묶음 하나를 보낸다. edit로 줄 칸을 더할 수 있다(replaces 등).</summary>
    public List<JsonElement> Send(Approval approval, int from, int of, IReadOnlyList<InputItem> items, Action<Dictionary<string, object?>>? edit = null, string? link = null)
    {
        Input.EditPayload = fields =>
        {
            fields["remote"] = new Dictionary<string, object?>
            {
                ["link"] = link ?? approval.Link,
                ["at"] = approval.At.ToString(CultureInfo.InvariantCulture),
                ["nonce"] = approval.Nonce,
                ["sig"] = approval.Sig,
                ["all"] = approval.All,
                ["from"] = from,
                ["of"] = of,
            };
            edit?.Invoke(fields);
        };
        return Input.Send(items, null);
    }

    public static string? ErrorOf(List<JsonElement> replies)
    {
        if (replies.Count != 1 || replies[0].GetProperty("type").GetString() != "error") return null;
        return replies[0].GetProperty("code").GetString();
    }

    public void Dispose()
    {
        Signer.Dispose();
        Phone.Dispose();
        Input.Dispose();
    }
}

/// <summary>진행 창 가짜: 숫자를 적고, Pressed면 [멈추기]를 누른 것이다.</summary>
internal sealed class RecordingWindow : IProgressWindow
{
    public bool Pressed { get; set; }
    public List<(int Done, int Total)> Updates { get; } = new List<(int Done, int Total)>();
    public int Disposed { get; private set; }
    public bool StopPressed => Pressed;
    public void Update(int done, int total) => Updates.Add((done, total));
    public void Dispose() => Disposed++;
}

/// <summary>입력 기록에 '확인할 수 없는 기록'이 있다고 답하는 기록(AC-035.9): 그 묶음은 확인 창이 꼭 필요하다(MustAsk).</summary>
internal sealed class AckJournal : IBatchJournal
{
    private readonly IBatchJournal inner;

    public AckJournal(IBatchJournal inner) => this.inner = inner;

    public JournalScan Scan() => new JournalScan(inner.Scan().Stuck, new[] { new string('a', 64) });
    public void SaveAcks(IReadOnlyList<string> hashes) => inner.SaveAcks(hashes);
    public void Mark(InputItem item, JournalState state) => inner.Mark(item, state);
    public JournalState? LastState(InputItem item) => inner.LastState(item);
    public void SaveOriginal(InputItem item, string text) => inner.SaveOriginal(item, text);
    public void SaveNoteOriginal(InputItem item, string code, string text) => inner.SaveNoteOriginal(item, code, text);
    public string? LastOriginal(InputItem item) => inner.LastOriginal(item);
    public void SaveResults(InputOutcome outcome) => inner.SaveResults(outcome);
}

/// <summary>입력 결과를 저장하지 못하는 기록(E-STORE-FAILED): 묶음은 finished인 채 번호가 붙는다(InputCommands WithCode).</summary>
internal sealed class ResultsFailJournal : IBatchJournal
{
    private readonly IBatchJournal inner;

    public ResultsFailJournal(IBatchJournal inner) => this.inner = inner;

    public JournalScan Scan() => inner.Scan();
    public void SaveAcks(IReadOnlyList<string> hashes) => inner.SaveAcks(hashes);
    public void Mark(InputItem item, JournalState state) => inner.Mark(item, state);
    public JournalState? LastState(InputItem item) => inner.LastState(item);
    public void SaveOriginal(InputItem item, string text) => inner.SaveOriginal(item, text);
    public void SaveNoteOriginal(InputItem item, string code, string text) => inner.SaveNoteOriginal(item, code, text);
    public string? LastOriginal(InputItem item) => inner.LastOriginal(item);
    public void SaveResults(InputOutcome outcome) => throw new BitException(BitErrors.StoreFailed);
}

public class PhoneInputTests
{
    private static void NobodyOpened(RemoteRig rig)
    {
        Assert.Equal(0, rig.Input.Ui.Opens);
        Assert.Empty(rig.Input.Ui.Written);
        Assert.Empty(rig.Input.Confirm.Shown);
        Assert.DoesNotContain("ui", rig.Input.Steps);
    }

    // ---- AC-19110.1 서명 · 짝 ------------------------------------------------------------------------------

    [Fact(DisplayName = "AC-19110.1 AC-19110.4 맞는 폰 묶음은 저장된 짝의 서명 열쇠로 확인한 뒤 PC 확인 창 없이 넣는다")]
    public void ValidBatchRuns()
    {
        using var rig = new RemoteRig();
        var items = RemoteRig.People(2);
        var replies = rig.Send(rig.Approve(items), 0, 2, items);
        var result = WiringRig.Result(replies);
        Assert.Equal("finished", result.GetProperty("status").GetString());
        Assert.Empty(rig.Input.Confirm.Shown);
        foreach (var item in items)
        {
            Assert.Equal(("완료", "입력"), WiringRig.Row(result, item.VisitKey));
            Assert.Equal(item.Memo, rig.Input.Ui.Bit[item.Chart]);
        }
    }

    [Fact(DisplayName = "AC-19110.1 서명이 틀리면(다른 기관기호 · 다른 짝 id · 다른 열쇠 · 고친 서명) 아무도 열지 않고 E-PHONE-SIGN이다")]
    public void WrongSignatureRefused()
    {
        var items = RemoteRig.People(1);
        using (var rig = new RemoteRig())
        {
            Assert.Equal("E-PHONE-SIGN", RemoteRig.ErrorOf(rig.Send(rig.Approve(items, institution: Synthetic.OtherInstitution), 0, 1, items)));
            NobodyOpened(rig);
            Assert.DoesNotContain("visits", rig.Input.Steps);
        }
        using (var rig = new RemoteRig())
        {
            var other = rig.Approve(items, link: "11111111-2222-4333-8444-555555555555");
            Assert.Equal("E-PHONE-SIGN", RemoteRig.ErrorOf(rig.Send(other, 0, 1, items, link: RemoteRig.Link)));
            NobodyOpened(rig);
        }
        using (var rig = new RemoteRig())
        using (var stranger = PhoneSigner.Create())
        {
            Assert.Equal("E-PHONE-SIGN", RemoteRig.ErrorOf(rig.Send(rig.Approve(items, signer: stranger), 0, 1, items)));
            NobodyOpened(rig);
        }
        using (var rig = new RemoteRig())
        {
            var good = rig.Approve(items);
            var bytes = Convert.FromBase64String(good.Sig);
            bytes[0] ^= 1;
            var broken = new Approval(good.Link, good.At, good.Nonce, Convert.ToBase64String(bytes), good.All);
            Assert.Equal("E-PHONE-SIGN", RemoteRig.ErrorOf(rig.Send(broken, 0, 1, items)));
            NobodyOpened(rig);
            // 틀린 승인은 마지막 승인 때를 남기지 않는다: 맞는 승인은 그대로 받는다
            Assert.Null(rig.Phone.Links.Find(RemoteRig.Link)!.LastAt);
            Assert.Equal("finished", WiringRig.Result(rig.Send(good, 0, 1, items)).GetProperty("status").GetString());
        }
    }

    [Fact(DisplayName = "AC-19110.1 짝이 없으면(모르는 짝 id · 끊은 짝 · 승인 검사 없음) 아무도 열지 않고 E-PHONE-NOT-PAIRED다")]
    public void UnknownLinkNotPaired()
    {
        var items = RemoteRig.People(1);
        using (var rig = new RemoteRig())
        {
            const string unknown = "11111111-2222-4333-8444-555555555555";
            Assert.Equal("E-PHONE-NOT-PAIRED", RemoteRig.ErrorOf(rig.Send(rig.Approve(items, link: unknown), 0, 1, items)));
            NobodyOpened(rig);
        }
        using (var rig = new RemoteRig())
        {
            rig.Phone.Links.Remove(RemoteRig.Link);
            Assert.Equal("E-PHONE-NOT-PAIRED", RemoteRig.ErrorOf(rig.Send(rig.Approve(items), 0, 1, items)));
            NobodyOpened(rig);
        }
        using (var rig = new RemoteRig())
        {
            rig.Input.Phone = null;
            Assert.Equal("E-PHONE-NOT-PAIRED", RemoteRig.ErrorOf(rig.Send(rig.Approve(items), 0, 1, items)));
            NobodyOpened(rig);
        }
    }

    // ---- AC-19105.5 다른 병원으로 다시 등록한 뒤의 옛 짝 ---------------------------------------------------

    [Fact(DisplayName = "AC-19105.5 짝지은 때의 기관기호가 지금 등록과 다른 짝의 원격 승인은 서명이 맞아도 아무도 열지 않고 E-PHONE-NOT-PAIRED이며 그 짝을 지운다")]
    public void OtherInstitutionLinkRefusedAndRemoved()
    {
        var items = RemoteRig.People(1);
        using var rig = new RemoteRig();
        rig.Phone.WriteRows(PhoneRig.Row(RemoteRig.Link, rig.Signer.PublicKey, Synthetic.OtherInstitution));
        Assert.Contains(RemoteRig.Link, rig.Phone.ReadRows(), StringComparison.Ordinal);

        // 폰은 지금 등록(bit.check)의 기관기호로 서명한다: 서명은 맞지만 그 짝은 다른 병원에서 지었다
        Assert.Equal("E-PHONE-NOT-PAIRED", RemoteRig.ErrorOf(rig.Send(rig.Approve(items), 0, 1, items)));
        NobodyOpened(rig);
        Assert.DoesNotContain("visits", rig.Input.Steps);
        // 짝 파일에서 지웠다(숨긴 것이 아님): 다시 읽어도 없다
        Assert.DoesNotContain(RemoteRig.Link, rig.Phone.ReadRows(), StringComparison.Ordinal);
        Assert.Empty(new PhoneLinkStore(rig.Phone.Folder, new FakeProtector()).Load());

        // 짝지은 병원의 기관기호로 서명해 와도 이제 짝이 없다
        Assert.Equal("E-PHONE-NOT-PAIRED", RemoteRig.ErrorOf(rig.Send(rig.Approve(items, institution: Synthetic.OtherInstitution), 0, 1, items)));
        NobodyOpened(rig);
    }

    [Fact(DisplayName = "AC-19105.5 짝 파일의 옛 판 줄(기관기호 칸 없음)은 짝이 없는 것이라 원격 승인은 아무도 열지 않고 E-PHONE-NOT-PAIRED다")]
    public void OldRowRemoteNotPaired()
    {
        var items = RemoteRig.People(1);
        using var rig = new RemoteRig();
        rig.Phone.WriteRows(PhoneRig.Row(RemoteRig.Link, rig.Signer.PublicKey, null));
        Assert.Equal("E-PHONE-NOT-PAIRED", RemoteRig.ErrorOf(rig.Send(rig.Approve(items), 0, 1, items)));
        NobodyOpened(rig);
        Assert.DoesNotContain("visits", rig.Input.Steps);
    }

    // ---- AC-19110.2 때 · 다시 쓰기 -----------------------------------------------------------------------

    [Fact(DisplayName = "AC-19110.2 새 승인의 때가 PC 시계와 10분 넘게 다르면(앞 · 뒤) E-PHONE-SIGN이고, 10분까지는 받는다")]
    public void StaleApprovalRefused()
    {
        var items = RemoteRig.People(1);
        using (var rig = new RemoteRig())
        {
            var approval = rig.Approve(items);
            rig.Now = rig.Now.AddMinutes(10).AddMilliseconds(1);
            Assert.Equal("E-PHONE-SIGN", RemoteRig.ErrorOf(rig.Send(approval, 0, 1, items)));
            NobodyOpened(rig);
        }
        using (var rig = new RemoteRig())
        {
            var future = rig.Approve(items, at: rig.Now.AddMinutes(11).ToUnixTimeMilliseconds());
            Assert.Equal("E-PHONE-SIGN", RemoteRig.ErrorOf(rig.Send(future, 0, 1, items)));
            NobodyOpened(rig);
        }
        using (var rig = new RemoteRig())
        {
            var approval = rig.Approve(items);
            rig.Now = rig.Now.AddMinutes(10);
            Assert.Equal("finished", WiringRig.Result(rig.Send(approval, 0, 1, items)).GetProperty("status").GetString());
        }
    }

    [Fact(DisplayName = "AC-19110.2 받은 승인 때를 짝 파일에 남기고, 그 짝에서 앞서 받은 때보다 이르거나 같은 새 승인은 E-PHONE-SIGN이다(도우미를 다시 켜도)")]
    public void OlderThanLastRefused()
    {
        using var rig = new RemoteRig();
        var first = RemoteRig.People(1);
        var approval = rig.Approve(first);
        Assert.Equal("finished", WiringRig.Result(rig.Send(approval, 0, 1, first)).GetProperty("status").GetString());
        Assert.Equal(approval.At, rig.Phone.Links.Find(RemoteRig.Link)!.LastAt);

        var next = new[] { RemoteRig.Person(2) };
        Assert.Equal("E-PHONE-SIGN", RemoteRig.ErrorOf(rig.Send(rig.Approve(next, at: approval.At), 0, 1, next)));
        Assert.Equal("E-PHONE-SIGN", RemoteRig.ErrorOf(rig.Send(rig.Approve(next, at: approval.At - 1), 0, 1, next)));
        Assert.False(rig.Input.Ui.Bit.ContainsKey(next[0].Chart));

        rig.Restart();
        Assert.Equal("E-PHONE-SIGN", RemoteRig.ErrorOf(rig.Send(approval, 0, 1, first)));
        Assert.Equal("E-PHONE-SIGN", RemoteRig.ErrorOf(rig.Send(rig.Approve(next, at: approval.At), 0, 1, next)));

        var later = rig.Approve(next, at: approval.At + 1);
        Assert.Equal("finished", WiringRig.Result(rig.Send(later, 0, 1, next)).GetProperty("status").GetString());
        Assert.Equal(later.At, rig.Phone.Links.Find(RemoteRig.Link)!.LastAt);
    }

    [Fact(DisplayName = "AC-19110.2 같은 승인의 다음 묶음은 10분이 지나도 받되, 이미 넣으러 받은 사람을 또 받으면 아무도 열지 않고 E-PHONE-SIGN이다")]
    public void SameApprovalNextChunks()
    {
        using var rig = new RemoteRig();
        var everyone = RemoteRig.People(4);
        var approval = rig.Approve(everyone);
        var first = everyone.Take(2).ToList();
        var second = everyone.Skip(2).ToList();

        Assert.Equal("finished", WiringRig.Result(rig.Send(approval, 0, 4, first)).GetProperty("status").GetString());
        rig.Now = rig.Now.AddMinutes(15);
        Assert.Equal("finished", WiringRig.Result(rig.Send(approval, 2, 4, second)).GetProperty("status").GetString());
        Assert.Equal(4, rig.Input.Ui.Opens);

        Assert.Equal("E-PHONE-SIGN", RemoteRig.ErrorOf(rig.Send(approval, 0, 4, first)));
        Assert.Equal("E-PHONE-SIGN", RemoteRig.ErrorOf(rig.Send(approval, 2, 4, new[] { everyone[3] })));
        Assert.Equal(4, rig.Input.Ui.Opens);
        Assert.Empty(rig.Input.Confirm.Shown);
    }

    // ---- AC-19110.3 목록 · 줄 칸 --------------------------------------------------------------------------

    [Fact(DisplayName = "AC-19110.3 묶음의 사람의 (내원 열쇠 해시, 내용 해시)가 승인 목록에 없으면(폰에서 본 뒤 바뀜) 아무도 열지 않고 E-PHONE-SIGN이다")]
    public void NotInApprovalRefused()
    {
        using var rig = new RemoteRig();
        var seen = RemoteRig.Person(1);
        var changed = RemoteRig.Person(1, memo: "PC에서 고친 메모");
        var stranger = RemoteRig.Person(2);
        // 승인 목록은 두 사람(of ≤ all 수를 지키려고): seen과 묶음에 오지 않는 다른 한 사람
        var approval = rig.Approve(new[] { seen, RemoteRig.Person(3) });
        Assert.Equal("E-PHONE-SIGN", RemoteRig.ErrorOf(rig.Send(approval, 0, 2, new[] { changed })));
        Assert.Equal("E-PHONE-SIGN", RemoteRig.ErrorOf(rig.Send(approval, 0, 2, new[] { seen, stranger })));
        NobodyOpened(rig);
        Assert.Equal("finished", WiringRig.Result(rig.Send(approval, 0, 1, new[] { seen })).GetProperty("status").GetString());
    }

    [Theory(DisplayName = "AC-19110.3 승인한 글과 다른 replaces · appends(승인 뒤 더한 것 포함)가 오면 아무도 열지 않고 E-PHONE-SIGN이다")]
    [InlineData("replaces")]
    [InlineData("appends")]
    public void UnapprovedSeenRefused(string field)
    {
        using var rig = new RemoteRig();
        var plain = RemoteRig.Person(1);
        var seen = Seen(2, field, Box);
        rig.Input.Ui.Bit[plain.Chart] = Box;
        rig.Input.Ui.Bit[seen.Chart] = Box;
        foreach (var (item, text) in new[] { (plain, Box), (seen, "다른 글") })
        {
            var replies = rig.Send(rig.Approve(new[] { item }), 0, 1, new[] { item }, SeenField(field, text));
            Assert.Equal("E-PHONE-SIGN", RemoteRig.ErrorOf(replies));
        }
        NobodyOpened(rig);
        Assert.Null(rig.Phone.Links.Find(RemoteRig.Link)!.LastAt);
    }

    private const string Box = "직원이 넣은 다른 메모";

    private static InputItem Seen(int n, string field, string text)
    {
        var made = RemoteRig.Person(n);
        return new InputItem(made.VisitKey, made.Chart, made.Name, made.Date, made.Memo, replaces: field == "replaces" ? text : null, appends: field == "appends" ? text : null);
    }

    /// <summary>모든 줄의 그 칸을 text로 둔다(WiringRig.Request는 replaces까지만 쓴다).</summary>
    private static Action<Dictionary<string, object?>> SeenField(string field, string text) => fields =>
    {
        foreach (var row in (List<Dictionary<string, object>>)fields["items"]!) row[field] = text;
    };

    [Theory(DisplayName = "AC-19110.4 승인한 비트 글과 칸 글이 같으면 PC 확인 창 없이 바꾸거나(기존 메모 덮어씀) 뒤에 붙이고, 원래 메모를 달 파일에 남긴다")]
    [InlineData("replaces")]
    [InlineData("appends")]
    public void ApprovedSeenIsWritten(string field)
    {
        using var rig = new RemoteRig();
        var item = Seen(1, field, Box);
        rig.Input.Ui.Bit[item.Chart] = Box;

        var result = WiringRig.Result(rig.Send(rig.Approve(new[] { item }), 0, 1, new[] { item }, SeenField(field, Box)));

        Assert.Equal("finished", result.GetProperty("status").GetString());
        Assert.Equal("완료", WiringRig.Row(result, item.VisitKey).Item1);
        Assert.Equal(field == "replaces" ? item.Memo : Box + "\r\n" + item.Memo, rig.Input.Ui.Bit[item.Chart]);
        var kept = rig.Input.Files.Inside(Precheck.Core.Tests.Store.StoreRig.MonthFile).GetProperty("originals").GetProperty(item.VisitKey);
        Assert.Equal(Box, Assert.Single(kept.EnumerateArray().ToList()).GetString());
        Assert.Empty(rig.Input.Confirm.Shown);
        Assert.False(rig.Input.NoAsk.IsOn);
    }

    [Theory(DisplayName = "AC-19110.4 승인한 뒤 비트 글이 또 바뀌었으면 바꾸지도 붙이지도 않고 건너뛴다")]
    [InlineData("replaces")]
    [InlineData("appends")]
    public void ChangedSinceApprovalIsSkipped(string field)
    {
        using var rig = new RemoteRig();
        var item = Seen(1, field, Box);
        rig.Input.Ui.Bit[item.Chart] = "그새 또 고친 메모";

        var result = WiringRig.Result(rig.Send(rig.Approve(new[] { item }), 0, 1, new[] { item }, SeenField(field, Box)));

        Assert.Equal("건너뜀", WiringRig.Row(result, item.VisitKey).Item1);
        Assert.Equal("그새 또 고친 메모", rig.Input.Ui.Bit[item.Chart]);
    }

    [Theory(DisplayName = "AC-19110.3 폰 묶음에 checkedByHand가 있으면 아무도 열지 않고 E-HELPER-BAD-MESSAGE다")]
    [InlineData("checkedByHand")]
    public void PcOnlyFieldsRefused(string field)
    {
        using var rig = new RemoteRig();
        var items = RemoteRig.People(1);
        var approval = rig.Approve(items);
        var replies = rig.Send(approval, 0, 1, items, fields =>
        {
            var rows = (List<Dictionary<string, object>>)fields["items"]!;
            rows[0][field] = true;
        });
        Assert.Equal("E-HELPER-BAD-MESSAGE", RemoteRig.ErrorOf(replies));
        NobodyOpened(rig);
        Assert.Null(rig.Phone.Links.Find(RemoteRig.Link)!.LastAt);
    }

    [Theory(DisplayName = "AC-19110.3 from · of · all이 묶음과 맞지 않으면(from + 사람 수 > of, of > all 수, 모양 틀림) E-HELPER-BAD-MESSAGE다")]
    [InlineData(1, 1)]
    [InlineData(0, 3)]
    [InlineData(-1, 2)]
    [InlineData(0, 0)]
    public void ChunkNumbersRefused(int from, int of)
    {
        using var rig = new RemoteRig();
        var items = RemoteRig.People(2);
        Assert.Equal("E-HELPER-BAD-MESSAGE", RemoteRig.ErrorOf(rig.Send(rig.Approve(items), from, of, items)));
        NobodyOpened(rig);
    }

    [Theory(DisplayName = "AC-19110.3 remote 칸 모양이 틀리면(명령 표) E-HELPER-BAD-MESSAGE다")]
    [InlineData("at", "12a")]
    [InlineData("at", "")]
    [InlineData("nonce", "short")]
    [InlineData("sig", "AAAA")]
    [InlineData("link", "6F1C2D3E-4A5B-4C6D-8E7F-90A1B2C3D4E5")]
    [InlineData("all", "x")]
    [InlineData("extra", "x")]
    public void RemoteShapeRefused(string field, string value)
    {
        using var rig = new RemoteRig();
        var items = RemoteRig.People(1);
        var replies = rig.Send(rig.Approve(items), 0, 1, items, fields =>
        {
            var remote = (Dictionary<string, object?>)fields["remote"]!;
            remote[field] = field == "all" ? new[] { value } : (object)value;
        });
        Assert.Equal("E-HELPER-BAD-MESSAGE", RemoteRig.ErrorOf(replies));
        NobodyOpened(rig);
    }

    // ---- AC-19110.4 묻지 않기 ----------------------------------------------------------------------------

    [Fact(DisplayName = "AC-19110.4 이 도우미에 켜진 '이제부터 묻지 않기'를 폰 묶음은 쓰지 않는다: 비트에 다른 메모가 있는 사람은 바꾸지 않고 건너뛴다")]
    public void NoAskIgnored()
    {
        using var rig = new RemoteRig();
        rig.Input.NoAsk.TurnOn();
        var other = RemoteRig.Person(1);
        var empty = RemoteRig.Person(2);
        rig.Input.Ui.Bit[other.Chart] = "직원이 넣은 다른 메모";
        var items = new[] { other, empty };

        var result = WiringRig.Result(rig.Send(rig.Approve(items), 0, 2, items));

        Assert.Equal("finished", result.GetProperty("status").GetString());
        Assert.Equal(("건너뜀", "이미 있음"), WiringRig.Row(result, other.VisitKey));
        Assert.Equal("직원이 넣은 다른 메모", rig.Input.Ui.Bit[other.Chart]);
        Assert.Equal(("완료", "입력"), WiringRig.Row(result, empty.VisitKey));
        Assert.Empty(rig.Input.Confirm.Shown);
        Assert.True(rig.Input.NoAsk.IsOn);
    }

    [Fact(DisplayName = "AC-19110.4 폰 묶음은 묻지 않기를 켜지 않는다(창이 없어 체크도 없다)")]
    public void NeverTurnsOnNoAsk()
    {
        using var rig = new RemoteRig();
        rig.Input.Confirm.Tick = true;
        var items = RemoteRig.People(2);
        WiringRig.Result(rig.Send(rig.Approve(items), 0, 2, items));
        Assert.False(rig.Input.NoAsk.IsOn);
        Assert.Empty(rig.Input.Confirm.Shown);

        // 같은 프로세스의 다음 PC 묶음은 지금처럼 확인 창을 띄운다
        rig.Input.EditPayload = null;
        rig.Input.Run(Sample.Item(3));
        Assert.Single(rig.Input.Confirm.Shown);
    }

    // ---- AC-19110.5 확인 창이 꼭 필요한 묶음 ---------------------------------------------------------------

    [Fact(DisplayName = "AC-19110.5 확인 창이 꼭 필요한 묶음(MustAsk: 확인할 수 없는 입력 기록)이면 창을 띄우지 않고 아무도 열지 않고 stopped · E-PHONE-NEED-PC다")]
    public void MustAskStopsNeedPc()
    {
        using var rig = new RemoteRig();
        rig.Input.WrapJournal = journal => new AckJournal(journal);
        var items = RemoteRig.People(2);

        var result = WiringRig.Result(rig.Send(rig.Approve(items), 0, 2, items));

        Assert.Equal("stopped", result.GetProperty("status").GetString());
        Assert.Equal("E-PHONE-NEED-PC", result.GetProperty("code").GetString());
        Assert.Equal("E-PHONE-NEED-PC", PhoneErrors.NeedPc);
        Assert.Empty(rig.Input.Confirm.Shown);
        Assert.Equal(0, rig.Input.Ui.Opens);
        Assert.Equal(0, rig.Input.UiOpened);
        Assert.Equal(0, rig.Input.ProgressOpened);
        Assert.Empty(rig.Input.Ui.Written);
    }

    // ---- AC-19110.6 진행 창 · AC-19111.3 멈추기 -------------------------------------------------------------

    [Fact(DisplayName = "AC-19110.6 폰 묶음의 진행 창은 \"폰에서 청구메모를 넣는 중이에요 ({from+done}/{of}명)\" · 손대지 말라는 줄이고 숫자는 폰 묶음 전체로 센다(웹 진행은 묶음 안 숫자 그대로)")]
    public void PhoneProgressWindow()
    {
        Assert.Equal("폰에서 청구메모를 넣는 중이에요 (3/12명)", PhonePrompt.Progress(3, 12));
        Assert.Equal("끝날 때까지 이 PC의 마우스 · 키보드를 쓰지 말아 주세요.", PhonePrompt.ProgressNote);
        Assert.Equal("멈추기", PhonePrompt.Stop);

        using var rig = new RemoteRig();
        var window = new RecordingWindow();
        var opened = new List<int>();
        rig.Input.PhoneProgress = of => { opened.Add(of); return window; };
        var everyone = RemoteRig.People(5);
        var chunk = everyone.Skip(2).ToList();

        var replies = rig.Send(rig.Approve(everyone), 2, 5, chunk);

        Assert.Equal("finished", WiringRig.Result(replies).GetProperty("status").GetString());
        Assert.Equal(new[] { 5 }, opened);
        Assert.Equal(new[] { (2, 5), (3, 5), (4, 5), (5, 5) }, window.Updates);
        Assert.Equal(1, window.Disposed);
        var progress = replies.Where(reply => reply.GetProperty("type").GetString() == "progress")
            .Select(reply => (reply.GetProperty("done").GetInt32(), reply.GetProperty("total").GetInt32())).ToList();
        Assert.Equal(new[] { (0, 3), (1, 3), (2, 3), (3, 3) }, progress);
    }

    [Fact(DisplayName = "AC-19110.6 PC 묶음(remote 없음)은 지금 진행 창을 쓰고 폰 진행 창을 띄우지 않는다")]
    public void PcBatchUsesNormalWindow()
    {
        using var rig = new RemoteRig();
        var opened = 0;
        rig.Input.PhoneProgress = _ => { opened++; return new RecordingWindow(); };
        rig.Input.EditPayload = null;
        var (_, result) = rig.Input.Run(Sample.Item(1));
        Assert.Equal("finished", result.GetProperty("status").GetString());
        Assert.Equal(0, opened);
        Assert.Equal(1, rig.Input.ProgressOpened);
    }

    [Fact(DisplayName = "AC-19111.3 도우미 진행 창 [멈추기]면 지금처럼 지금 사람까지 하고 그 묶음이 멈춘다(stopped)")]
    public void StopButtonStopsChunk()
    {
        using var rig = new RemoteRig();
        var window = new RecordingWindow();
        rig.Input.PhoneProgress = _ => window;
        rig.Input.Ui.OnCall = (call, _) =>
        {
            if (call == "save") window.Pressed = true;
        };
        var items = RemoteRig.People(3);

        var result = WiringRig.Result(rig.Send(rig.Approve(items), 0, 3, items));

        Assert.Equal("stopped", result.GetProperty("status").GetString());
        Assert.Equal(1, rig.Input.Ui.Saves);
        Assert.Equal(("완료", "입력"), WiringRig.Row(result, items[0].VisitKey));
        Assert.Equal(new[] { (0, 3), (1, 3) }, window.Updates);
    }

    // ---- fix-round1 H1 · AC-19111.3 묶음 끝의 멈추기 ------------------------------------------------------------

    [Fact(DisplayName = "AC-19111.3 폰 묶음(7명 중 첫 5명)의 마지막 사람을 저장하는 동안 도우미 [멈추기]를 누르면 남은 사람이 있어 그 묶음은 stopped다(다음 묶음이 가지 않게)")]
    public void StopDuringLastPersonOfChunk()
    {
        using var rig = new RemoteRig();
        var window = new RecordingWindow();
        rig.Input.PhoneProgress = _ => window;
        rig.Input.Ui.OnCall = (call, number) =>
        {
            if (call == "save" && number == 5) window.Pressed = true;
        };
        var everyone = RemoteRig.People(7);
        var first = everyone.Take(5).ToList();

        var result = WiringRig.Result(rig.Send(rig.Approve(everyone), 0, 7, first));

        Assert.Equal("stopped", result.GetProperty("status").GetString());
        Assert.Equal("E-INPUT-STOPPED", result.GetProperty("code").GetString());
        Assert.Equal(5, rig.Input.Ui.Saves);
        foreach (var item in first) Assert.Equal(("완료", "입력"), WiringRig.Row(result, item.VisitKey));
    }

    [Fact(DisplayName = "AC-19111.3 마지막 묶음의 마지막 사람을 저장하는 동안 누른 [멈추기]는 남은 사람이 없어 finished 그대로다")]
    public void StopDuringLastPersonOfLastChunk()
    {
        using var rig = new RemoteRig();
        var everyone = RemoteRig.People(7);
        var approval = rig.Approve(everyone);
        Assert.Equal("finished", WiringRig.Result(rig.Send(approval, 0, 7, everyone.Take(5).ToList())).GetProperty("status").GetString());

        var window = new RecordingWindow();
        rig.Input.PhoneProgress = _ => window;
        rig.Input.Ui.OnCall = (call, number) =>
        {
            if (call == "save" && number == 7) window.Pressed = true;
        };
        var result = WiringRig.Result(rig.Send(approval, 5, 7, everyone.Skip(5).ToList()));

        Assert.Equal("finished", result.GetProperty("status").GetString());
        Assert.Equal(7, rig.Input.Ui.Saves);
    }

    // ---- fix-round1 H2 · AC-19110.2 멈춘 · 실패한 승인 닫기 -----------------------------------------------------

    [Fact(DisplayName = "AC-19110.2 묶음이 멈추면(7명 중 첫 묶음 5명) 그 승인을 닫는다: 같은 승인으로 나머지 2명을 보내면 아무도 열지 않고 E-PHONE-SIGN이다")]
    public void StoppedApprovalClosed()
    {
        using var rig = new RemoteRig();
        var window = new RecordingWindow();
        rig.Input.PhoneProgress = _ => window;
        // 넷째 사람을 저장하는 동안 [멈추기]: 다섯째는 열지 않고 묶음이 멈춘다
        rig.Input.Ui.OnCall = (call, number) =>
        {
            if (call == "save" && number == 4) window.Pressed = true;
        };
        var everyone = RemoteRig.People(7);
        var approval = rig.Approve(everyone);
        Assert.Equal("stopped", WiringRig.Result(rig.Send(approval, 0, 7, everyone.Take(5).ToList())).GetProperty("status").GetString());
        var opens = rig.Input.Ui.Opens;
        rig.Input.PhoneProgress = null;
        rig.Input.Ui.OnCall = null;
        var rest = everyone.Skip(5).ToList();

        Assert.Equal("E-PHONE-SIGN", RemoteRig.ErrorOf(rig.Send(approval, 5, 7, rest)));
        Assert.Equal("E-PHONE-SIGN", RemoteRig.ErrorOf(rig.Send(approval, 0, 2, rest)));
        Assert.Equal(opens, rig.Input.Ui.Opens);
        foreach (var item in rest) Assert.False(rig.Input.Ui.Bit.ContainsKey(item.Chart));
    }

    [Fact(DisplayName = "AC-19110.2 묶음이 실패로 끝나면(입력 결과 저장 실패 E-STORE-FAILED · 입력 기록을 열지 못함) 그 승인을 닫는다: 같은 승인의 다음 묶음은 E-PHONE-SIGN이다")]
    public void FailedApprovalClosed()
    {
        var everyone = RemoteRig.People(7);
        using (var rig = new RemoteRig())
        {
            var approval = rig.Approve(everyone);
            rig.Input.WrapJournal = journal => new ResultsFailJournal(journal);
            var first = WiringRig.Result(rig.Send(approval, 0, 7, everyone.Take(5).ToList()));
            Assert.Equal("finished", first.GetProperty("status").GetString());
            Assert.Equal("E-STORE-FAILED", first.GetProperty("code").GetString());

            rig.Input.WrapJournal = null;
            Assert.Equal("E-PHONE-SIGN", RemoteRig.ErrorOf(rig.Send(approval, 5, 7, everyone.Skip(5).ToList())));
            Assert.Equal(5, rig.Input.Ui.Opens);
        }
        using (var rig = new RemoteRig())
        {
            var approval = rig.Approve(everyone);
            rig.Input.WrapJournal = _ => throw new BitException(BitErrors.StoreFailed);
            Assert.Equal("E-STORE-FAILED", RemoteRig.ErrorOf(rig.Send(approval, 0, 7, everyone.Take(5).ToList())));

            rig.Input.WrapJournal = null;
            Assert.Equal("E-PHONE-SIGN", RemoteRig.ErrorOf(rig.Send(approval, 5, 7, everyone.Skip(5).ToList())));
            Assert.Equal(0, rig.Input.Ui.Opens);
        }
    }

    [Fact(DisplayName = "AC-19110.2 같은 승인은 바로 다음 묶음(from = 앞서 받은 사람 수)만 받는다: 다른 자리로 남은 사람을 보내면 E-PHONE-SIGN이고, 틀린 묶음은 승인을 바꾸지 않는다")]
    public void SameApprovalOnlyNextChunk()
    {
        using var rig = new RemoteRig();
        var everyone = RemoteRig.People(7);
        var approval = rig.Approve(everyone);
        var rest = everyone.Skip(5).ToList();
        Assert.Equal("finished", WiringRig.Result(rig.Send(approval, 0, 7, everyone.Take(5).ToList())).GetProperty("status").GetString());

        Assert.Equal("E-PHONE-SIGN", RemoteRig.ErrorOf(rig.Send(approval, 0, 2, rest)));
        Assert.Equal("E-PHONE-SIGN", RemoteRig.ErrorOf(rig.Send(approval, 3, 7, rest)));
        foreach (var item in rest) Assert.False(rig.Input.Ui.Bit.ContainsKey(item.Chart));

        Assert.Equal("finished", WiringRig.Result(rig.Send(approval, 5, 7, rest)).GetProperty("status").GetString());
        Assert.Equal(7, rig.Input.Ui.Opens);
    }

    // ---- fix-round1 H4 · AC-19110.3 승인한 내원과 여는 차트 -----------------------------------------------------

    [Fact(DisplayName = "AC-19110.3 폰 묶음의 사람은 내원번호가 비트에서 그 차트 · 날짜의 내원일 때만 연다: 다른 차트 · 다른 날 · 없는 내원 · 내원번호 모양 아님이면 열지 않고 확인 필요(차트를 열지 못함 · PC에서 확인)다")]
    public void RemoteVisitMustMatchChart()
    {
        using var rig = new RemoteRig();
        var good = RemoteRig.Person(1);
        var otherChart = RemoteRig.Person(2);
        var otherDay = RemoteRig.Person(3);
        var missing = RemoteRig.Person(4);
        var odd = Sample.Item(5, visitKey: "v5");
        rig.BitVisits[otherChart.VisitKey] = new object?[] { "900099", otherChart.Date.Replace("-", ""), "00" };
        rig.BitVisits[otherDay.VisitKey] = new object?[] { otherDay.Chart, "20261026", "00" };
        rig.BitVisits[missing.VisitKey] = null;
        var items = new[] { good, otherChart, otherDay, missing, odd };

        var result = WiringRig.Result(rig.Send(rig.Approve(items), 0, 5, items));

        Assert.Equal("finished", result.GetProperty("status").GetString());
        Assert.Equal(("완료", "입력"), WiringRig.Row(result, good.VisitKey));
        foreach (var item in new[] { otherChart, otherDay, missing, odd })
        {
            Assert.Equal(("확인 필요", "차트를 열지 못함 · PC에서 확인"), WiringRig.Row(result, item.VisitKey));
            Assert.False(rig.Input.Ui.Bit.ContainsKey(item.Chart));
        }
        Assert.Equal(1, rig.Input.Ui.Opens);
        Assert.NotEmpty(rig.Input.Ui.Written);
        Assert.All(rig.Input.Ui.Written, text => Assert.Equal(good.Memo, text));
        Assert.Contains(otherChart.VisitKey, rig.VisitReads);
        Assert.DoesNotContain("v5", rig.VisitReads);
    }

    [Fact(DisplayName = "AC-19110.3 폰 묶음의 내원을 비트에서 읽지 못하면(확인할 수 없음) 아무도 열지 않고 모두 확인 필요(차트를 열지 못함 · PC에서 확인)다")]
    public void RemoteVisitUnreadable()
    {
        using var rig = new RemoteRig();
        rig.Input.Bit.Session.Fail(Sql.ExtraVisitSql, BitErrors.ReadFailed);
        var items = RemoteRig.People(2);

        var result = WiringRig.Result(rig.Send(rig.Approve(items), 0, 2, items));

        Assert.Equal("finished", result.GetProperty("status").GetString());
        foreach (var item in items) Assert.Equal(("확인 필요", "차트를 열지 못함 · PC에서 확인"), WiringRig.Row(result, item.VisitKey));
        Assert.Equal(0, rig.Input.Ui.Opens);
        Assert.Empty(rig.Input.Ui.Written);
    }

    [Fact(DisplayName = "AC-19110.3 PC 묶음(remote 없음 · PC 확인 창 길)은 내원 확인을 하지 않고 지금처럼 연다")]
    public void PcBatchSkipsVisitCheck()
    {
        using var rig = new RemoteRig();
        var item = RemoteRig.Person(1);
        rig.BitVisits[item.VisitKey] = null;
        rig.Input.EditPayload = null;

        var (_, result) = rig.Input.Run(item);

        Assert.Equal(("완료", "입력"), WiringRig.Row(result, item.VisitKey));
        Assert.Single(rig.Input.Confirm.Shown);
        Assert.Empty(rig.VisitReads);
    }
}
