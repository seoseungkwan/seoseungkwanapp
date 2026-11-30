using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using Precheck.Core.Claim;
using Precheck.Core.Registration;

namespace Precheck.Core.Revisit;

/// <summary>
/// revisit.push 한 번(spec revisit-sync AC-9711.1~9711.8, design.md 4-1·4-4·4-5):
/// payload 검사 → 열쇠 → 잠금(2분) → 보낸 기록(병원이 바뀌었으면 비움) → 기간 안 센 접수(V) → 후보 → dry면 숫자만,
/// 아니면 후보 앞 500명 사람 줄(100명씩) → 리비짓 칸 → 묶음 하나 → 끝날 때까지 상태 → 보낸 기록 → 숫자만.
/// 사람 줄·리비짓 칸은 이 부르기 안에서만 쓰고 버린다. 리비짓이 실패하면 보낸 기록에 아무것도 쓰지 않는다.
/// </summary>
public static class RevisitPush
{
    public static readonly TimeSpan LockWait = TimeSpan.FromMinutes(2);

    /// <summary>답 JSON(숫자뿐). 실패는 HelperException(번호).</summary>
    public static string Run(RevisitServices services, JsonElement args)
    {
        if (services == null) throw new ArgumentNullException(nameof(services));
        var today = services.Bit.Today().Date;
        var payload = RevisitPayload.Read(args, today);
        var key = services.Keys.Load() ?? throw new RevisitException(RevisitErrors.NoKey);

        using (services.PushLock.TryEnter(LockWait) ?? throw new RevisitException(RevisitErrors.Busy))
        {
            var sent = services.Sent.Load();
            var cleared = false;
            if (sent.Hospital != key.Hospital)
            {
                sent = new RevisitSent { Hospital = key.Hospital };
                cleared = true;
            }

            VerifiedHospital? hospital = null;
            try
            {
                var visits = new Dictionary<string, string>(StringComparer.Ordinal);
                if (payload.From.HasValue)
                {
                    hospital = HospitalGate.Open(services.Bit);
                    visits = RevisitSql.ReadVisits(hospital.Db, payload.From.Value, payload.To!.Value, hospital.Registration.Scope);
                }
                var choice = RevisitPick.Choose(payload, visits, sent, today);
                if (payload.Dry) return DryReply(choice);
                if (choice.Picked == 0)
                {
                    if (cleared) services.Sent.Save(sent);
                    return Reply(0, 0, 0, 0, new RevisitJobCounts(), 0, 0, 0);
                }

                hospital ??= HospitalGate.Open(services.Bit);
                return Send(services, key, payload, choice, sent, hospital, today);
            }
            finally
            {
                hospital?.Dispose();
            }
        }
    }

    private static string Send(RevisitServices services, RevisitKey key, RevisitPayload payload, RevisitChoice choice, RevisitSent sent,
        VerifiedHospital hospital, DateTime today)
    {
        var window = choice.Charts.Take(RevisitBatch.MaxUsers).ToList();
        var people = new Dictionary<string, RevisitPerson>(StringComparer.Ordinal);
        for (var start = 0; start < window.Count; start += RevisitSql.ChartSlots)
        {
            var part = window.Skip(start).Take(RevisitSql.ChartSlots).ToList();
            foreach (var pair in RevisitSql.ReadCharts(hospital.Db, part, today, hospital.Registration.Scope)) people[pair.Key] = pair.Value;
        }

        var rows = new List<(string Chart, RevisitRow Row, IReadOnlyList<string> Tags, bool Skip)>();
        foreach (var chart in window)
        {
            sent.Charts.TryGetValue(chart, out var record);
            var tags = payload.NamesOf(chart);
            RevisitRow row = people.TryGetValue(chart, out var person)
                ? RevisitFields.Build(person, RevisitFields.TagField(tags, record?.Tags))
                : new RevisitRow(RevisitRowState.Rejected, null, "");
            var day = LaterDay(row.Day, choice.PeriodDay(chart));
            row = new RevisitRow(row.State, row.Json, day);
            // 읽어 보니 마지막 내원일·꼬리표가 기록과 같은 '보냄'(이미 같은 날까지 보냄)이면 셈 없이 건너뛴다
            var skip = record != null && record.Ok && record.Day == day && RevisitPick.SameTags(tags, record.Tags);
            rows.Add((chart, row, tags, skip));
        }
        people.Clear();

        var packed = RevisitBatch.Pack(rows.Select(r => r.Skip || r.Row.State != RevisitRowState.Ready ? null : r.Row.Json).ToList());
        var taken = rows.Take(packed.Taken).ToList();

        var noPhone = 0;
        var rejected = 0;
        foreach (var (chart, row, tags, skip) in taken)
        {
            if (skip || row.State == RevisitRowState.Ready) continue;
            sent.Charts.TryGetValue(chart, out var record);
            // '못 보냄'을 다시 읽어 마지막 내원일·꼬리표가 그대로면 다시 세지 않는다(AC-9711.5)
            var same = record != null && !record.Ok && record.Day == row.Day && RevisitPick.SameTags(tags, record.Tags);
            if (same) continue;
            if (row.State == RevisitRowState.NoPhone) noPhone++;
            else rejected++;
        }

        var counts = new RevisitJobCounts();
        if (packed.Included.Count > 0)
        {
            var idempotencyKey = RevisitCommands.IdempotencyKey(key.PcTag, services.Clock.Now, services.NextBatchNumber(), services.Random());
            counts = services.Api.Submit(key.Credentials, packed.Body, idempotencyKey);
        }

        var stamp = ClaimText.Day(today);
        foreach (var (chart, row, tags, skip) in taken)
        {
            if (skip) continue;
            sent.Charts[chart] = new RevisitSentEntry { Day = row.Day, Tags = tags.ToList(), Sent = stamp, Ok = row.State == RevisitRowState.Ready };
        }
        services.Sent.Save(sent);

        // 건너뛴 차트(이미 같은 날·같은 꼬리표로 보냄)는 셈에 없다
        var counted = taken.Where(r => !r.Skip).ToList();
        var visit = counted.Count(r => choice.IsVisit(r.Chart));
        var posted = packed.Included.Count;
        var left = choice.Picked - packed.Taken;
        return Reply(counted.Count, visit, posted + noPhone + rejected, noPhone, counts, rejected, posted, left);
    }

    /// <summary>둘 중 늦은 날(yyyyMMdd, 빈 글은 모름).</summary>
    private static string LaterDay(string a, string b) => string.CompareOrdinal(a ?? "", b ?? "") >= 0 ? a ?? "" : b ?? "";

    private static string DryReply(RevisitChoice choice) => Write(w =>
    {
        w.WriteNumber("v", 1);
        w.WriteBoolean("dry", true);
        w.WriteNumber("picked", choice.Picked);
        w.WriteNumber("visit", choice.Visit);
        w.WriteNumber("tagOnly", choice.TagOnly);
        w.WriteNumber("batches", choice.Batches);
    });

    /// <summary>
    /// {v, dry:false, picked, visit, tagOnly, sent, created, updated, same, noPhone, rejected, duplicate, left, more}.
    /// picked·visit·tagOnly는 이번 부르기가 쓴 후보, sent = 리비짓에 보낸 수 + 센 휴대폰 없음 + 센 안 받음,
    /// rejected = 도우미가 뺀 수 + invalidCount + skippedCount, same = max(0, 보낸 수 − created − updated − invalid − skipped).
    /// </summary>
    private static string Reply(int picked, int visit, int sentCount, int noPhone, RevisitJobCounts counts, int helperRejected, int posted, int left)
    {
        var same = Math.Max(0, (long)posted - counts.Created - counts.Updated - counts.Invalid - counts.Skipped);
        var rejected = (long)helperRejected + counts.Invalid + counts.Skipped;
        return Write(w =>
        {
            w.WriteNumber("v", 1);
            w.WriteBoolean("dry", false);
            w.WriteNumber("picked", picked);
            w.WriteNumber("visit", visit);
            w.WriteNumber("tagOnly", picked - visit);
            w.WriteNumber("sent", sentCount);
            w.WriteNumber("created", counts.Created);
            w.WriteNumber("updated", counts.Updated);
            w.WriteNumber("same", same);
            w.WriteNumber("noPhone", noPhone);
            w.WriteNumber("rejected", rejected);
            w.WriteNumber("duplicate", counts.Duplicate);
            w.WriteNumber("left", left);
            w.WriteBoolean("more", left > 0);
        });
    }

    private static string Write(Action<Utf8JsonWriter> body)
    {
        var buffer = new MemoryStream();
        using (var w = new Utf8JsonWriter(buffer))
        {
            w.WriteStartObject();
            body(w);
            w.WriteEndObject();
        }
        return Encoding.UTF8.GetString(buffer.ToArray());
    }
}
