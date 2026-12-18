using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using Precheck.Core.Registration;
using Precheck.Core.Revisit;

namespace Precheck.Core.Kakao;

/// <summary>
/// 카톡알림 아홉 일(spec kakao-alimtalk REQ-11313~11315·11325, design.md 3-5·3-8, 환자에게 보내기 patient는 kakao-fu-send REQ-15003). contact.targets kind `kakao`(TASK-6)가 Run을 부르고
/// 받은 JSON 글을 조각(Chunker.Send)으로 답한다. 답에는 가린 번호·이름(people)·숫자·번호(code)뿐이고 열쇠·전체 전화번호는 없다.
/// 틀린 ask는 E-HELPER-BAD-MESSAGE, 비트·저장 오류는 지금 번호 그대로 던지고, 열쇠·돈·한도 거절은 code 칸으로 준다.
/// </summary>
public static class KakaoCommands
{
    public const string Kind = "kakao";

    /// <summary>ask 하나를 하고 답 JSON {v:1, kind:'kakao', do, …}을 준다.</summary>
    public static string Run(KakaoServices services, JsonElement ask)
    {
        if (services == null) throw new ArgumentNullException(nameof(services));
        var read = KakaoAsk.Read(ask);
        switch (read.Do)
        {
            case KakaoAsk.Status: return Reply(read.Do, w => LinkState(w, services, services.Keys.Load(), null));
            case KakaoAsk.Link: return Link(services);
            case KakaoAsk.Ping: return Ping(services);
            case KakaoAsk.Lookup:
            case KakaoAsk.People: return People(services, read);
            case KakaoAsk.Keep: return Keep(services, read);
            case KakaoAsk.Talks: return Talks(services);
            case KakaoAsk.Token:
                var key = services.Keys.Load();
                if (key == null) throw new KakaoException(KakaoErrors.NoKey);
                using (var mac = new System.Security.Cryptography.HMACSHA256(Encoding.UTF8.GetBytes(key.Secret)))
                {
                    var bytes = mac.ComputeHash(Encoding.UTF8.GetBytes("nmedi/direct/v1:" + read.Phone));
                    var token = string.Concat(bytes.Take(12).Select(b => b.ToString("x2", System.Globalization.CultureInfo.InvariantCulture)));
                    return Reply(read.Do, w => w.WriteString("token", token));
                }
            case KakaoAsk.Direct:
            case KakaoAsk.Patient: return Sent(read, KakaoLive.Run(services, read));
            default: return Sent(read, KakaoSend.Run(services, read));
        }
    }

    // ── 열쇠 ───────────────────────────────────────────────────

    /// <summary>열쇠 넣기 창(10분). [저장]이고 모양이 맞을 때만 쓴다. 취소·시간 넘음·시험 없는 결과는 saved:false이고 있던 열쇠 그대로.</summary>
    private static string Link(KakaoServices services)
    {
        var result = services.Window.Show(credentials => Test(services, credentials), KakaoPrompt.Timeout);
        var old = services.Keys.Load();
        var saved = false;
        if (result != null && result.Saved && result.TestedAt.HasValue)
        {
            var key = new KakaoKey
            {
                ApiKey = result.ApiKey ?? "",
                Secret = result.Secret ?? "",
                Sender = result.Sender ?? "",
                Test = result.Test ?? "",
                PcTag = old != null ? old.PcTag : services.NewPcTag(),
                TestedAt = RevisitCommands.TimeText(result.TestedAt.Value),
            };
            if (KakaoKeyStore.IsValid(key))
            {
                services.Keys.Save(key);
                old = key;
                saved = true;
            }
        }
        return Reply(KakaoAsk.Link, w => LinkState(w, services, old, saved));
    }

    private static KakaoTestResult Test(KakaoServices services, SolapiCredentials credentials)
    {
        try
        {
            return KakaoTestResult.Success(services.Clock.Now, services.Api.Balance(credentials));
        }
        catch (KakaoException e)
        {
            return KakaoTestResult.Failure(e.Code);
        }
    }

    private static void LinkState(Utf8JsonWriter w, KakaoServices services, KakaoKey? key, bool? saved)
    {
        w.WriteBoolean("linked", key != null);
        if (saved.HasValue) w.WriteBoolean("saved", saved.Value);
        w.WriteString("pcTag", key?.PcTag);
        // 카톡만 보내는 열쇠는 보내는 번호가 비어 있다
        w.WriteString("sender", key == null || key.Sender == "" ? null : KakaoPhones.Mask(key.Sender));
        w.WriteString("test", key == null ? null : KakaoPhones.Mask(key.Test));
        w.WriteNumber("sentToday", KakaoSend.CountToday(services));
    }

    /// <summary>저장된 열쇠로 남은 돈을 읽어 본다(문자는 보내지 않음). 남은 돈은 답에 싣지 않는다.</summary>
    private static string Ping(KakaoServices services)
    {
        var key = services.Keys.Load();
        var result = key == null ? KakaoTestResult.Failure(KakaoErrors.NoKey) : Test(services, key.Credentials);
        return Reply(KakaoAsk.Ping, w =>
        {
            w.WriteBoolean("ok", result.Ok);
            w.WriteString("code", result.Code);
        });
    }

    // ── 가린 번호 ───────────────────────────────────────────────

    /// <summary>
    /// 물은 차트마다 한 줄 [차트번호, 이름, 가린 번호, 종류]. 비트에 없는 차트는 이름 빈 글 · 종류 n. 예약은 신환 번호가 있는 것만 [예약 id, 가린 번호].
    /// 차트가 없어도 비트 등록을 먼저 본다(AC-11314.3).
    /// </summary>
    private static string People(KakaoServices services, KakaoAsk ask)
    {
        var charts = ask.Charts;
        if (ask.Do == KakaoAsk.Lookup)
        {
            var today = services.Bit.Today().Date;
            using (var doc = JsonDocument.Parse(Precheck.Core.Calendar.CalendarTargets.Find(services.Bit, today, today, ask.Name)))
                charts = doc.RootElement.GetProperty("rows").EnumerateArray().Select(row => row[0].GetString()!).ToArray();
        }
        Dictionary<string, KakaoPerson> people;
        using (var hospital = HospitalGate.Open(services.Bit))
        {
            people = KakaoSql.Read(hospital.Db, charts);
        }
        var kept = KeptPhones(services);
        return Reply(ask.Do, w =>
        {
            w.WriteStartArray("people");
            foreach (var chart in charts)
            {
                // 차트번호가 휴대폰 꼴이면(잘못 적힌 예약) 웹이 답을 통째로 버리므로 그 줄만 뺀다
                if (KakaoPhones.HasFullPhone(chart)) continue;
                people.TryGetValue(chart, out var person);
                var (mask, kind) = KakaoPhones.Describe(person?.Mobile, person?.Home);
                Row(w, chart, KakaoPhones.ShownName(person?.Name), mask, kind);
            }
            w.WriteEndArray();
            w.WriteStartArray("kept");
            foreach (var appt in ask.Appts)
            {
                if (kept.TryGetValue(appt, out var phone)) Row(w, appt, KakaoPhones.Mask(phone));
            }
            w.WriteEndArray();
        });
    }

    /// <summary>90일 안의 신환 번호. 지난 번호가 파일에 남아 있으면 지운다(잠금을 못 잡으면 다음에).</summary>
    private static Dictionary<string, string> KeptPhones(KakaoServices services)
    {
        var kept = services.Phones.Load(services.Today, out var expired);
        if (expired)
        {
            using (var held = services.WorkLock.TryEnter(KakaoSend.LockWait))
            {
                if (held != null) services.Phones.Save(services.Phones.Load(services.Today, out _));
            }
        }
        var found = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var line in kept) found[line.Appt] = line.Phone;
        return found;
    }

    /// <summary>신환 예약의 휴대폰을 이 PC에 두거나(null이면) 지운다. 다른 도우미가 잠금을 쥐고 있으면 ok:false.</summary>
    private static string Keep(KakaoServices services, KakaoAsk ask)
    {
        var ok = false;
        using (var held = services.WorkLock.TryEnter(KakaoSend.LockWait))
        {
            if (held != null)
            {
                var lines = services.Phones.Load(services.Today, out _).Where(line => line.Appt != ask.Appt).ToList();
                if (ask.Phone != null) lines.Add(new KakaoKeptPhone(ask.Appt, ask.Phone, KakaoFile.Day(services.Today)));
                services.Phones.Save(lines);
                ok = true;
            }
        }
        return Reply(KakaoAsk.Keep, w => w.WriteBoolean("ok", ok));
    }

    // ── 솔라피 채널 · 문구 ───────────────────────────────────────

    /// <summary>저장된 열쇠로 채널과 문구를 읽기만 한다. 열쇠가 없거나 둘 중 하나라도 못 읽으면 code와 빈 목록 둘.</summary>
    private static string Talks(KakaoServices services)
    {
        IReadOnlyList<SolapiChannel> channels = new SolapiChannel[0];
        IReadOnlyList<SolapiTemplate> templates = new SolapiTemplate[0];
        string? code = null;
        try
        {
            var key = services.Keys.Load() ?? throw new KakaoException(KakaoErrors.NoKey);
            var found = services.Api.Channels(key.Credentials);
            templates = services.Api.Templates(key.Credentials);
            channels = found;
        }
        catch (KakaoException e)
        {
            code = e.Code;
        }
        return Reply(KakaoAsk.Talks, w =>
        {
            w.WriteString("code", code);
            w.WriteStartArray("channels");
            foreach (var channel in channels) Row(w, channel.Id, channel.Name, channel.SearchId);
            w.WriteEndArray();
            w.WriteStartArray("templates");
            foreach (var template in templates)
            {
                w.WriteStartObject();
                w.WriteString("id", template.Id);
                w.WriteString("channel", template.Channel);
                w.WriteString("name", template.Name);
                w.WriteString("state", template.State);
                w.WriteString("content", template.Content);
                w.WriteString("title", template.Title);
                w.WriteString("sub", template.Sub);
                w.WriteEndObject();
            }
            w.WriteEndArray();
        });
    }

    // ── 시험 문자 · 시험 카톡 · 환자에게 ────────────────────────────────────

    private static string Sent(KakaoAsk ask, KakaoSendResult result) => Reply(ask.Do, w =>
    {
        w.WriteBoolean("sent", result.Sent);
        w.WriteBoolean("arrived", result.Arrived);
        w.WriteString("type", result.Type);
        w.WriteString("code", result.Code);
    });

    // ── 답 글 ──────────────────────────────────────────────────

    private static void Row(Utf8JsonWriter w, params string[] cells)
    {
        w.WriteStartArray();
        foreach (var cell in cells) w.WriteStringValue(cell);
        w.WriteEndArray();
    }

    private static string Reply(string what, Action<Utf8JsonWriter> cells)
    {
        using (var buffer = new MemoryStream())
        {
            using (var w = new Utf8JsonWriter(buffer, RevisitFile.WriterOptions))
            {
                w.WriteStartObject();
                w.WriteNumber("v", 1);
                w.WriteString("kind", Kind);
                w.WriteString("do", what);
                cells(w);
                w.WriteEndObject();
            }
            return Encoding.UTF8.GetString(buffer.ToArray());
        }
    }
}
