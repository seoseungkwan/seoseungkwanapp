using System;
using System.Collections.Generic;
using System.Text.Json;

namespace Precheck.Core.Store;

/// <summary>
/// 그 진료만 바꾸기(store.save의 visits, spec phone-always AC-19705.1): 청구 탭과 이어 주는 쪽이 저마다 아는 달 전체를 보내도 서로의 글을 덮지 않게 한다.
/// 목록에 있는 진료는 보낸 값으로 바꾸고 보낸 값에 없으면 지운다. 목록에 없는 진료는 저장된 그대로 두고 보낸 값을 보지 않는다.
/// 한 진료의 것 = 열쇠가 내원번호 그대로인 것과, 빈칸으로 시작하는 딸린 열쇠(' note:내원번호|처방코드' · ' dx:내원번호' · ' hand:내원번호' · ' appendedFrom:내원번호', src/types/precheck.ts).
/// </summary>
public sealed partial class WorkStore
{
    private static void WriteVisitField(Utf8JsonWriter writer, string name, JsonElement? stored, JsonElement sent, HashSet<string> visits)
    {
        var fresh = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        var order = new List<string>();
        foreach (var entry in sent.EnumerateObject())
        {
            if (!BelongsTo(entry.Name, visits)) continue;
            if (!fresh.ContainsKey(entry.Name)) order.Add(entry.Name);
            fresh[entry.Name] = entry.Value;
        }

        writer.WriteStartObject(name);
        if (stored.HasValue)
        {
            foreach (var entry in stored.Value.EnumerateObject())
            {
                if (!BelongsTo(entry.Name, visits)) entry.WriteTo(writer);
            }
        }
        foreach (var key in order)
        {
            writer.WritePropertyName(key);
            fresh[key].WriteTo(writer);
        }
        writer.WriteEndObject();
    }

    private static bool BelongsTo(string key, HashSet<string> visits)
    {
        if (visits.Contains(key)) return true;
        if (key.Length == 0 || key[0] != ' ') return false;
        var mark = key.IndexOf(':');
        if (mark < 0) return false;
        // ' note:내원번호|처방코드'는 뒤의 '|'부터 하나씩 떼어 본다(내원번호 안에 '|'가 있어도 맞게)
        for (var rest = key.Substring(mark + 1); ; rest = rest.Substring(0, rest.LastIndexOf('|')))
        {
            if (visits.Contains(rest)) return true;
            if (rest.LastIndexOf('|') < 0) return false;
        }
    }
}
