using System;
using System.Collections.Generic;
using System.Linq;
using Precheck.Core.Protocol;
using Precheck.Core.Registration;

namespace Precheck.Core.Kakao;

/// <summary>send · talk 답의 네 칸(design.md 3-5·3-8).</summary>
public sealed class KakaoSendResult
{
    public bool Sent { get; set; }

    public bool Arrived { get; set; }

    /// <summary>SMS · LMS · ATA. 솔라피를 부르기 전에 멈췄으면 null.</summary>
    public string? Type { get; set; }

    public string? Code { get; set; }
}

/// <summary>
/// 시험 문자 · 시험 카톡 한 건(spec kakao-alimtalk AC-11312.3·11312.4·11313.3~11313.5·11325.2·11325.3·11325.5, design.md 3-6·3-8).
/// 차례: 열쇠 → 같은 줄 번호 → 오늘 10건 → 이름 채우고 가림 → 줄 번호를 먼저 적음 → (카톡은 문구를 다시 읽고) POST 한 번 → 20초까지 도착 보기.
/// 문자와 카톡은 하루 셈 · 줄 번호를 함께 쓴다. 줄 번호를 적은 뒤라 문구가 안 맞아 안 보낸 카톡도 하루 셈에 든다(실패한 문자와 같다).
/// 받는 번호는 늘 저장된 시험 번호다. 환자 번호(비트·신환 번호)는 이 길에서 읽지 않는다(환자에게 보내기는 KakaoLive).
/// </summary>
public static class KakaoSend
{
    /// <summary>이 PC에서 하루(한국 날짜)에 보낼 수 있는 시험 문자 + 시험 카톡. 실패한 것도 센다.</summary>
    public const int DayLimit = 10;

    internal static readonly TimeSpan LockWait = TimeSpan.FromSeconds(5);

    public static KakaoSendResult Run(KakaoServices services, KakaoAsk ask)
    {
        if (services == null) throw new ArgumentNullException(nameof(services));
        if (ask == null) throw new ArgumentNullException(nameof(ask));

        var key = services.Keys.Load();
        if (key == null) return Stopped(KakaoErrors.NoKey);
        var talk = ask.Do == KakaoAsk.Talk;
        // 카톡만 보내는 열쇠로는 문자를 못 보낸다. 줄 번호를 적기 전이라 하루 셈에 안 든다
        if (!talk && key.Sender == "") return Stopped(KakaoErrors.Template);
        // 비트 읽기가 느릴 수 있어 이름은 잠금 밖에서 채운다. 이미 보낸 줄·한도면 비트를 읽지 않도록 먼저 한 번 본다
        var stop = Blocked(services, ask.Id);
        if (stop != null) return Stopped(stop);
        var name = NameOf(services, ask);
        var text = KakaoText.Fill(ask.Text, name);
        var vars = ask.Vars.Select(v => new KeyValuePair<string, string>(v.Key, KakaoText.Fill(v.Value, name))).ToList();
        var type = talk ? KakaoText.Ata : KakaoText.TypeOf(text);

        stop = Record(services, ask.Id);
        if (stop != null) return Stopped(stop);
        var outcome = talk ? services.Api.SendTalk(key, key.Test, ask.Channel, ask.Template, vars) : services.Api.SendTest(key, text, type);
        return new KakaoSendResult { Sent = outcome.Sent, Arrived = outcome.Arrived, Type = type, Code = outcome.Code };
    }

    /// <summary>오늘 보낸(보내기를 시작한) 수.</summary>
    public static int CountToday(KakaoServices services)
    {
        var today = KakaoFile.Day(services.Today);
        return services.Sent.Load().Count(line => line.Day == today);
    }

    /// <summary>같은 줄이면 AGAIN, 오늘 10건이면 LIMIT, 보내도 되면 null.</summary>
    private static string? Blocked(KakaoServices services, string id)
    {
        if (services.Sent.Load().Any(line => line.Id == id)) return KakaoErrors.Again;
        return CountToday(services) >= DayLimit ? KakaoErrors.Limit : null;
    }

    /// <summary>잠금 안에서 다시 보고 줄 번호를 적는다. 적지 못하면 예외(E-STORE-FAILED)라 보내지 않는다.</summary>
    private static string? Record(KakaoServices services, string id)
    {
        using (var held = services.WorkLock.TryEnter(LockWait))
        {
            if (held == null) return KakaoErrors.Failed;
            var stop = Blocked(services, id);
            if (stop != null) return stop;
            var today = services.Today;
            services.Sent.Save(services.Sent.Load().Concat(new[] { new KakaoSentLine(id, KakaoFile.Day(today)) }), today);
            return null;
        }
    }

    /// <summary>`{환자명}`에 넣을 가린 이름. 이름이 오면 그것, 차트번호만 오면 비트에서 읽고, 못 찾거나 비트가 안 되면 `○○`(시험 문자는 간다).</summary>
    private static string NameOf(KakaoServices services, KakaoAsk ask)
    {
        if (ask.Name != null) return KakaoPhones.MaskName(ask.Name);
        if (ask.Chart == null || !ask.Vars.Select(v => v.Value).Concat(new[] { ask.Text }).Any(text => text.Contains(KakaoText.NameSlot))) return KakaoPhones.NoName;
        try
        {
            using (var hospital = HospitalGate.Open(services.Bit))
            {
                return KakaoPhones.MaskName(KakaoSql.Read(hospital.Db, new[] { ask.Chart }).TryGetValue(ask.Chart, out var person) ? person.Name : null);
            }
        }
        catch (HelperException)
        {
            return KakaoPhones.NoName;
        }
    }

    private static KakaoSendResult Stopped(string code) => new KakaoSendResult { Code = code };
}
