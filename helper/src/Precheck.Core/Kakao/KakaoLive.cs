using System;
using System.Collections.Generic;
using System.Linq;
using Precheck.Core.Registration;

namespace Precheck.Core.Kakao;

/// <summary>
/// 환자에게 알림톡 한 통(spec kakao-fu-send REQ-15003, design.md 3절). 사람이 명단에서 체크하고 확인 창에서 누른 한 분마다 한 번 불린다.
/// 차례: 열쇠 → 밤 · 같은 줄 번호 · 하루 1000통 → 비트에서 이름 · 휴대폰 → 잠금 안에서 다시 보고 줄 번호를 먼저 적음 → POST 한 번 → 20초까지 도착 보기.
/// patient는 비트에서 읽고 direct만 직접 입력한 번호를 쓴다. 이름 · 번호는 답 · 예외 · 파일에 싣지 않는다.
/// 시험 문자 · 시험 카톡(KakaoSend)과 길 · 파일 · 하루 셈이 따로다. 비트 · 저장 오류는 그 번호 그대로 던진다.
/// </summary>
public static class KakaoLive
{
    /// <summary>이 PC에서 하루(한국 날짜)에 환자에게 보낼 수 있는 수. 실패한 것도 센다. 의원 한도는 서버(kakao_send_claim)가 더 좁게 막는다.</summary>
    public const int DayLimit = 1000;

    /// <summary>한국 시각 21:00부터 08:00까지는 보내지 않는다.</summary>
    private const int NightFrom = 21;
    private const int NightTo = 8;

    public static KakaoSendResult Run(KakaoServices services, KakaoAsk ask)
    {
        if (services == null) throw new ArgumentNullException(nameof(services));
        if (ask == null) throw new ArgumentNullException(nameof(ask));
        if (ask.Do != KakaoAsk.Patient && ask.Do != KakaoAsk.Direct) throw new ArgumentException("patient/direct", nameof(ask));

        var key = services.Keys.Load();
        if (key == null) return Stopped(KakaoErrors.NoKey);
        // 비트 읽기가 느릴 수 있어 잠금 밖에서 읽는다. 보내지 않을 줄이면 비트를 읽지 않도록 먼저 한 번 본다
        var stop = Blocked(services, ask.Id);
        if (stop != null) return Stopped(stop);
        var (name, phone) = ask.Do == KakaoAsk.Direct ? (ask.Name!, ask.Phone) : PersonOf(services, ask.Chart!);
        if (name.Length == 0 || phone == null) return Stopped(KakaoErrors.Phone);
        var vars = ask.Vars.Select(v => new KeyValuePair<string, string>(v.Key, KakaoText.Fill(v.Value, name))).ToList();

        stop = Record(services, ask.Id);
        if (stop != null) return Stopped(stop);
        var outcome = services.Api.SendTalk(key, phone, ask.Channel, ask.Template, vars);
        return new KakaoSendResult { Sent = outcome.Sent, Arrived = outcome.Arrived, Type = KakaoText.Ata, Code = CodeOf(outcome) };
    }

    /// <summary>
    /// 갔는지 모르면 늘 E-KAKAO-NET(서버가 '확인 못 함'으로 적어 다시 못 보낸다). POST 전에 문구를 읽다 끊긴 것은 안 나간 것이라 E-KAKAO-FAILED다(AC-15003.6).
    /// </summary>
    private static string? CodeOf(SolapiOutcome outcome)
    {
        if (outcome.Unsure) return KakaoErrors.Net;
        return outcome.Code == KakaoErrors.Net ? KakaoErrors.Failed : outcome.Code;
    }

    /// <summary>비트의 이름(가리지 않음)과 휴대폰. 휴대폰 꼴이 없거나 같은 차트에 다른 사람이 섞여 있으면(AC-15003.7) null. 비트가 안 열리면 그 오류를 던진다.</summary>
    private static (string Name, string? Phone) PersonOf(KakaoServices services, string chart)
    {
        using (var hospital = HospitalGate.Open(services.Bit))
        {
            return KakaoSql.Read(hospital.Db, new[] { chart }).TryGetValue(chart, out var person) && !person.Mixed
                ? (KakaoPhones.ShownName(person.Name), KakaoPhones.MobileOf(person.Mobile, person.Home))
                : ("", null);
        }
    }

    /// <summary>밤이면 NIGHT, 같은 줄이면 AGAIN, 오늘 1000통이면 LIMIT, 보내도 되면 null.</summary>
    private static string? Blocked(KakaoServices services, string id)
    {
        var now = services.KoreaNow;
        if (now.Hour >= NightFrom || now.Hour < NightTo) return KakaoErrors.Night;
        var lines = services.Live.Load();
        if (lines.Any(line => line.Id == id)) return KakaoErrors.Again;
        var today = KakaoFile.Day(now.Date);
        return lines.Count(line => line.Day == today) >= DayLimit ? KakaoErrors.Limit : null;
    }

    /// <summary>잠금 안에서 다시 보고 줄 번호를 적는다. 적지 못하면 예외(E-STORE-FAILED)라 보내지 않는다.</summary>
    private static string? Record(KakaoServices services, string id)
    {
        using (var held = services.WorkLock.TryEnter(KakaoSend.LockWait))
        {
            if (held == null) return KakaoErrors.Failed;
            var stop = Blocked(services, id);
            if (stop != null) return stop;
            var today = services.Today;
            services.Live.Save(services.Live.Load().Concat(new[] { new KakaoSentLine(id, KakaoFile.Day(today)) }), today);
            return null;
        }
    }

    private static KakaoSendResult Stopped(string code) => new KakaoSendResult { Code = code };
}
